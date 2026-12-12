import { randomUUID, createHash } from 'node:crypto';
import type { PrismaClient } from '../../infrastructure/database/index.js';
import type { ChatConfig } from '../../config/chat.js';
import { createEmbeddings } from '../../rag/embeddings.js';
import { createRetriever } from '../../rag/retriever.js';
import { rankChunks } from '../../rag/ranker.js';
import { buildContext, createGenerator } from '../../rag/generator.js';
import {
  insufficientEvidence,
  validateAnswer,
  type ValidatedAnswer,
  type SourceChunk,
} from '../../rag/validator.js';
import { AppError } from '../errors.js';
import { assertConversation, messageViews } from '../conversations/access.js';
import { lockUser, lockConversation } from '../conversations/lifecycle.js';
import { loadHistory } from './history.js';
import type { TurnInput } from './validation.js';

type Scope = { documentId: string; versionId: string }[];
export function createChatService(
  db: PrismaClient,
  config: ChatConfig,
  consumeChat: (userId: string) => Promise<void>,
) {
  const embed = createEmbeddings(config, config.AI_CALL_TIMEOUT_MS);
  const retrieve = createRetriever(db, config);
  const generate = createGenerator(config);
  async function fail(
    userId: string,
    conversationId: string,
    attempt: string,
    assistantId: string,
    userMessageId: string,
    code: string,
  ) {
    await db.$transaction(async (tx) => {
      await lockUser(tx, userId);
      const conversation = await tx.conversation.findFirst({
        where: { id: conversationId, userId },
        select: { id: true },
      });
      if (!conversation) return;
      const locked = await lockConversation(tx, conversationId, userId);
      if (locked.turnAttemptId !== attempt) return;
      await tx.message.updateMany({
        where: {
          id: { in: [assistantId, userMessageId] },
          conversationId,
          status: 'PENDING',
        },
        data: { status: 'FAILED', errorCode: code },
      });
      await tx.conversation.update({
        where: { id: conversationId },
        data: { turnAttemptId: null, turnLeaseExpiresAt: null },
      });
    });
  }
  return {
    async answer(
      userId: string,
      conversationId: string,
      input: TurnInput,
      callerSignal: AbortSignal,
    ) {
      await consumeChat(userId);
      const signal = AbortSignal.any([
        callerSignal,
        AbortSignal.timeout(config.CHAT_TIMEOUT_MS),
      ]);
      const hash = createHash('sha256')
        .update(
          JSON.stringify({
            question: input.question,
            documentIds: input.documentIds
              ? [...input.documentIds].sort()
              : null,
          }),
        )
        .digest('hex');
      const attempt = randomUUID();
      const begun = await db.$transaction(async (tx) => {
        await lockUser(tx, userId);
        await tx.$executeRaw`INSERT INTO "WorkerLease" (id,owner,"expiresAt") VALUES ('chat-admission','admission',NOW()) ON CONFLICT DO NOTHING`;
        await tx.$queryRaw`SELECT id FROM "WorkerLease" WHERE id='chat-admission' FOR UPDATE`;
        const conversation = await lockConversation(tx, conversationId, userId);
        await assertConversation(tx, userId, conversationId);
        const existing = await tx.message.findUnique({
          where: {
            conversationId_requestId: {
              conversationId,
              requestId: input.requestId,
            },
          },
        });
        if (existing) {
          if (existing.requestHash !== hash)
            throw new AppError(409, 'IDEMPOTENCY_CONFLICT');
          if (existing.status === 'PENDING') {
            if (
              conversation.turnLeaseExpiresAt &&
              conversation.turnLeaseExpiresAt > new Date()
            )
              throw new AppError(409, 'REQUEST_IN_PROGRESS');
            await tx.message.updateMany({
              where: {
                id: {
                  in: [
                    existing.id,
                    ...(existing.userMessageId ? [existing.userMessageId] : []),
                  ],
                },
                status: 'PENDING',
              },
              data: { status: 'FAILED', errorCode: 'TURN_EXPIRED' },
            });
            await tx.conversation.update({
              where: { id: conversationId },
              data: { turnAttemptId: null, turnLeaseExpiresAt: null },
            });
          }
          return { kind: 'existing' as const, messageId: existing.id };
        }
        if (
          conversation.turnLeaseExpiresAt &&
          conversation.turnLeaseExpiresAt > new Date()
        )
          throw new AppError(409, 'CONVERSATION_BUSY');
        const now = new Date();
        await tx.workerLease.deleteMany({
          where: {
            id: { startsWith: 'chat-attempt:' },
            expiresAt: { lte: now },
          },
        });
        const [active, mine] = await Promise.all([
          tx.workerLease.count({
            where: {
              id: { startsWith: 'chat-attempt:' },
              expiresAt: { gt: now },
            },
          }),
          tx.workerLease.count({
            where: {
              id: { startsWith: 'chat-attempt:' },
              owner: userId,
              expiresAt: { gt: now },
            },
          }),
        ]);
        if (
          active >= config.MAX_CONCURRENT_CHATS ||
          mine >= config.MAX_CONCURRENT_CHATS_PER_USER
        )
          throw new AppError(429, 'CHAT_BUSY');
        if (conversation.nextTurn >= config.MAX_TURNS_PER_CONVERSATION)
          throw new AppError(429, 'CONVERSATION_FULL');
        const documents = await tx.document.findMany({
          where: {
            userId,
            deletedAt: null,
            ...(input.documentIds ? { id: { in: input.documentIds } } : {}),
          },
          include: { activeVersion: { select: { id: true, status: true } } },
          take: 50,
        });
        if (input.documentIds && documents.length !== input.documentIds.length)
          throw new AppError(404, 'NOT_FOUND');
        if (
          input.documentIds &&
          documents.some(
            (document) => document.activeVersion?.status !== 'READY',
          )
        )
          throw new AppError(409, 'DOCUMENT_NOT_READY');
        const scope: Scope = documents
          .filter((document) => document.activeVersion?.status === 'READY')
          .map((document) => ({
            documentId: document.id,
            versionId: document.activeVersion!.id,
          }));
        if (scope.length && config.OPENAI_API_KEY.startsWith('REPLACE_'))
          throw new AppError(503, 'AI_NOT_CONFIGURED');
        if (scope.length) {
          // UTF-8 byte limits conservatively bound input tokens without tokenizing on the API loop.
          // Reserve two model calls (including schema/protocol overhead) plus one query embedding.
          const reserved =
            2 *
              (config.CHAT_MAX_INPUT_BYTES +
                config.CHAT_MAX_OUTPUT_TOKENS +
                4096) +
            config.CHAT_MAX_QUERY_BYTES +
            1024;
          const day = new Date();
          day.setUTCHours(0, 0, 0, 0);
          const budget = await tx.chatBudget.upsert({
            where: { userId_day: { userId, day } },
            create: { userId, day, tokens: 0 },
            update: {},
          });
          if (budget.tokens + reserved > config.CHAT_TOKENS_PER_USER_DAY)
            throw new AppError(429, 'CHAT_DAILY_LIMIT');
          await tx.chatBudget.update({
            where: { userId_day: { userId, day } },
            data: { tokens: { increment: reserved } },
          });
        }
        await tx.message.updateMany({
          where: { conversationId, status: 'PENDING' },
          data: { status: 'FAILED', errorCode: 'TURN_EXPIRED' },
        });
        const turnNumber = conversation.nextTurn + 1;
        const userMessage = await tx.message.create({
          data: {
            conversationId,
            role: 'USER',
            content: input.question,
            status: 'PENDING',
            turnNumber,
            position: 0,
          },
        });
        const assistant = await tx.message.create({
          data: {
            conversationId,
            role: 'ASSISTANT',
            content: '',
            status: 'PENDING',
            turnNumber,
            position: 1,
            requestId: input.requestId,
            requestHash: hash,
            userMessageId: userMessage.id,
          },
        });
        // Capacity survives conversation deletion until this bounded provider request finishes.
        await tx.workerLease.create({
          data: {
            id: `chat-attempt:${attempt}`,
            owner: userId,
            expiresAt: new Date(Date.now() + config.CHAT_TIMEOUT_MS + 10000),
          },
        });
        await tx.conversation.update({
          where: { id: conversationId },
          data: {
            nextTurn: turnNumber,
            turnAttemptId: attempt,
            turnLeaseExpiresAt: new Date(
              Date.now() + config.CHAT_TIMEOUT_MS + 10000,
            ),
          },
        });
        return {
          kind: 'started' as const,
          assistantId: assistant.id,
          userMessageId: userMessage.id,
          scope,
        };
      });
      if (begun.kind === 'existing') {
        const [message] = await messageViews(db, userId, [begun.messageId]);
        if (!message) throw new AppError(404, 'NOT_FOUND');
        if (message.status === 'OUTDATED')
          throw new AppError(409, 'SOURCE_CHANGED');
        return { message, replayed: true };
      }
      try {
        signal.throwIfAborted();
        const versions = begun.scope.map((document) => document.versionId);
        const history = await loadHistory(
          db,
          userId,
          conversationId,
          config,
          input.documentIds ? versions : undefined,
        );
        const inherited = [
          ...new Set(history.flatMap((turn) => turn.versionIds)),
        ];
        let sources: SourceChunk[] = [];
        let answer: ValidatedAnswer = insufficientEvidence();
        if (versions.length) {
          if (config.OPENAI_API_KEY.startsWith('REPLACE_'))
            throw new AppError(503, 'AI_NOT_CONFIGURED');
          let query = input.question;
          for (const turn of [...history].reverse()) {
            const candidate = turn.question + '\n' + query;
            if (Buffer.byteLength(candidate) > config.CHAT_MAX_QUERY_BYTES)
              break;
            query = candidate;
          }
          let embedding: number[];
          try {
            const result = await embed([query], signal);
            embedding = result[0]!;
          } catch {
            throw new AppError(
              503,
              signal.aborted ? 'CHAT_INTERRUPTED' : 'AI_UNAVAILABLE',
            );
          }
          const matches = await retrieve(userId, versions, query, embedding);
          const ranked = rankChunks(
            [matches.semantic, matches.keyword],
            config.CONTEXT_TOP_K,
          );
          const context = buildContext(input.question, history, ranked, config);
          sources = context.sources;
          answer = await generate(context, signal);
        }
        signal.throwIfAborted();
        const dependencyIds = [
          ...new Set([
            ...inherited,
            ...sources.map((source) => source.versionId),
          ]),
        ];
        const checkedIds = [...new Set([...versions, ...dependencyIds])];
        await db.$transaction(async (tx) => {
          await lockUser(tx, userId);
          const conversation = await lockConversation(
            tx,
            conversationId,
            userId,
          );
          await assertConversation(tx, userId, conversationId);
          if (
            conversation.turnAttemptId !== attempt ||
            !conversation.turnLeaseExpiresAt ||
            conversation.turnLeaseExpiresAt <= new Date() ||
            signal.aborted
          )
            throw new AppError(409, 'STALE_TURN');
          const refs = await tx.documentVersion.findMany({
            where: { id: { in: checkedIds } },
            select: { id: true, documentId: true },
          });
          if (refs.length !== checkedIds.length)
            throw new AppError(409, 'SOURCE_CHANGED');
          const documentIds = [
            ...new Set(refs.map((version) => version.documentId)),
          ].sort();
          for (const documentId of documentIds)
            await tx.$queryRaw`SELECT id FROM "Document" WHERE id=${documentId}::uuid FOR UPDATE`;
          for (const versionId of [...checkedIds].sort())
            await tx.$queryRaw`SELECT id FROM "DocumentVersion" WHERE id=${versionId}::uuid FOR UPDATE`;
          const current = await tx.documentVersion.findMany({
            where: { id: { in: checkedIds } },
            include: { document: true },
          });
          if (
            current.length !== checkedIds.length ||
            current.some(
              (version) =>
                version.document.userId !== userId ||
                version.document.deletedAt ||
                version.document.activeVersionId !== version.id ||
                version.status !== 'READY',
            )
          )
            throw new AppError(409, 'SOURCE_CHANGED');
          if (
            begun.scope.some(
              (expected) =>
                !current.some(
                  (version) =>
                    version.id === expected.versionId &&
                    version.documentId === expected.documentId,
                ),
            )
          )
            throw new AppError(409, 'SOURCE_CHANGED');
          const chunks = await tx.documentChunk.findMany({
            where: { id: { in: sources.map((source) => source.id) } },
            select: {
              id: true,
              versionId: true,
              pageNumber: true,
              content: true,
            },
          });
          if (
            chunks.length !== sources.length ||
            sources.some(
              (source) =>
                !chunks.some(
                  (chunk) =>
                    chunk.id === source.id &&
                    chunk.versionId === source.versionId &&
                    chunk.pageNumber === source.pageNumber &&
                    chunk.content === source.content,
                ),
            )
          )
            throw new AppError(409, 'SOURCE_CHANGED');
          const validated = validateAnswer(answer, sources);
          if (!validated) throw new AppError(409, 'INVALID_ANSWER');
          const pending = await tx.message.findFirst({
            where: {
              id: begun.assistantId,
              conversationId,
              status: 'PENDING',
              userMessageId: begun.userMessageId,
            },
          });
          if (!pending) throw new AppError(409, 'STALE_TURN');
          await tx.message.update({
            where: { id: begun.assistantId },
            data: {
              content: validated.answer,
              status: validated.status,
              errorCode: null,
            },
          });
          await tx.message.update({
            where: { id: begun.userMessageId },
            data: { status: validated.status, errorCode: null },
          });
          if (dependencyIds.length)
            await tx.messageSource.createMany({
              data: [begun.assistantId, begun.userMessageId].flatMap(
                (messageId) =>
                  dependencyIds.map((versionId) => ({ messageId, versionId })),
              ),
            });
          for (const citation of validated.citations) {
            const source = sources.find(
              (source) => source.sourceId === citation.sourceId,
            )!;
            const version = current.find(
              (version) => version.id === source.versionId,
            )!;
            await tx.citation.create({
              data: {
                messageId: begun.assistantId,
                chunkId: source.id,
                citationIndex: Number(citation.sourceId.slice(1)),
                versionId: source.versionId,
                documentName: version.document.name,
                versionNumber: version.versionNumber,
                pageNumber: source.pageNumber,
                quote: citation.quote,
                sourceAvailable: true,
              },
            });
          }
          await tx.conversation.update({
            where: { id: conversationId },
            data: { turnAttemptId: null, turnLeaseExpiresAt: null },
          });
        });
        const [message] = await messageViews(db, userId, [begun.assistantId]);
        if (!message) throw new AppError(404, 'NOT_FOUND');
        if (message.status === 'OUTDATED')
          throw new AppError(409, 'SOURCE_CHANGED');
        return { message, replayed: false };
      } catch (error) {
        const known =
          error instanceof AppError
            ? error
            : new AppError(
                503,
                signal.aborted ? 'CHAT_INTERRUPTED' : 'CHAT_UNAVAILABLE',
              );
        await fail(
          userId,
          conversationId,
          attempt,
          begun.assistantId,
          begun.userMessageId,
          known.code,
        ).catch(() => {});
        throw known;
      } finally {
        await db.workerLease
          .deleteMany({
            where: { id: `chat-attempt:${attempt}`, owner: userId },
          })
          .catch(() => {});
      }
    },
  };
}
export type ChatService = ReturnType<typeof createChatService>;
