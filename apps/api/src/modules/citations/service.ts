import type { PrismaClient } from '../../infrastructure/database/index.js';
import {
  visibleConversation,
  assertConversation,
} from '../conversations/access.js';
import { AppError } from '../errors.js';
import type { PrivateStorage } from '../../infrastructure/storage.js';
import { lockUser, lockConversation } from '../conversations/lifecycle.js';
import { lockOwnedDocument } from '../documents/service.js';
export function createCitationService(
  db: PrismaClient,
  storage: PrivateStorage,
  ttl: number,
  consumeGrant: (userId: string) => Promise<void>,
) {
  return {
    async file(userId: string, id: string) {
      await consumeGrant(userId);
      const authorized = await db.$transaction(async (tx) => {
        await lockUser(tx, userId);
        const found = await tx.citation.findFirst({
          where: { id, message: { conversation: visibleConversation(userId) } },
          select: { message: { select: { conversationId: true } } },
        });
        if (!found) throw new AppError(404, 'NOT_FOUND');
        await lockConversation(tx, found.message.conversationId, userId);
        const citation = await tx.citation.findUniqueOrThrow({
          where: { id },
          include: {
            version: true,
            message: { include: { sources: { include: { version: true } } } },
          },
        });
        const versions = [
          citation.version,
          ...citation.message.sources.map((s) => s.version),
        ];
        for (const documentId of [
          ...new Set(versions.map((v) => v.documentId)),
        ].sort())
          await lockOwnedDocument(tx, documentId, userId);
        for (const versionId of [...new Set(versions.map((v) => v.id))].sort())
          await tx.$queryRaw`SELECT id FROM "DocumentVersion" WHERE id=${versionId}::uuid FOR UPDATE`;
        const active = await tx.documentVersion.count({
          where: {
            id: { in: [...new Set(versions.map((v) => v.id))] },
            status: 'READY',
            document: { userId, deletedAt: null },
          },
        });
        const documents = await tx.document.findMany({
          where: {
            id: { in: versions.map((v) => v.documentId) },
            userId,
            deletedAt: null,
          },
          select: { id: true, activeVersionId: true },
        });
        const current = await tx.citation.findUnique({
          where: { id },
          select: {
            sourceAvailable: true,
            chunkId: true,
            message: { select: { status: true } },
          },
        });
        if (
          !current?.sourceAvailable ||
          !current.chunkId ||
          current.message.status !== 'ANSWERED' ||
          active !== new Set(versions.map((v) => v.id)).size ||
          versions.some(
            (v) =>
              !documents.some(
                (d) => d.id === v.documentId && d.activeVersionId === v.id,
              ),
          )
        )
          throw new AppError(409, 'SOURCE_UNAVAILABLE');
        return {
          key: citation.version.storageKey,
          storageVersionId: citation.version.storageVersionId,
          versionId: citation.versionId,
          at: new Date(),
        };
      });
      try {
        const url = await storage.downloadGrant(
          authorized.key,
          authorized.storageVersionId,
          authorized.at,
        );
        const expiresAt = new Date(authorized.at.getTime() + ttl * 1000);
        if (Date.now() >= expiresAt.getTime()) throw new Error('EXPIRED');
        return {
          url,
          expiresAt: expiresAt.toISOString(),
          versionId: authorized.versionId,
        };
      } catch {
        throw new AppError(503, 'STORAGE_UNAVAILABLE');
      }
    },
    async get(userId: string, id: string) {
      const citation = await db.citation.findFirst({
        where: {
          id,
          message: { conversation: visibleConversation(userId) },
          version: { document: { userId, deletedAt: null } },
        },
        include: {
          message: {
            select: {
              status: true,
              conversationId: true,
              sources: {
                include: {
                  version: {
                    include: {
                      document: {
                        select: {
                          activeVersionId: true,
                          deletedAt: true,
                          userId: true,
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          version: {
            include: {
              document: {
                select: {
                  id: true,
                  activeVersionId: true,
                  deletedAt: true,
                  userId: true,
                },
              },
            },
          },
        },
      });
      if (!citation) throw new AppError(404, 'NOT_FOUND');
      const active =
        !citation.version.document.deletedAt &&
        citation.version.document.userId === userId &&
        citation.version.document.activeVersionId === citation.versionId &&
        citation.version.status === 'READY';
      const stale = citation.message.sources.some(
        (source) =>
          source.version.document.deletedAt ||
          source.version.document.userId !== userId ||
          source.version.document.activeVersionId !== source.versionId ||
          source.version.status !== 'READY',
      );
      await assertConversation(db, userId, citation.message.conversationId);
      return {
        id: citation.id,
        messageId: citation.messageId,
        citationIndex: citation.citationIndex,
        documentId: citation.version.documentId,
        versionId: citation.versionId,
        documentName: citation.documentName,
        versionNumber: citation.versionNumber,
        pageNumber: citation.pageNumber,
        quote: citation.quote,
        sourceAvailable:
          citation.sourceAvailable &&
          citation.chunkId !== null &&
          active &&
          !stale &&
          citation.message.status === 'ANSWERED',
      };
    },
  };
}
export type CitationService = ReturnType<typeof createCitationService>;
