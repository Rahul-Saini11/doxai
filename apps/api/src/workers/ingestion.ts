import { randomUUID, createHash } from 'node:crypto';
import { Prisma, type PrismaClient } from '../infrastructure/database/index.js';
import type { PrivateStorage } from '../infrastructure/storage.js';
import type { WorkerConfig } from '../config/ingestion.js';
import { parsePdf } from '../rag/parser.js';
import { createEmbeddings } from '../rag/embeddings.js';
import { IngestionError, type Chunk } from '../rag/types.js';

type Transaction = Prisma.TransactionClient;
export async function lockVersion(tx: Transaction, versionId: string) {
  const reference = await tx.documentVersion.findUnique({
    where: { id: versionId },
    select: { documentId: true },
  });
  if (!reference) return null;
  await tx.$queryRaw`SELECT id FROM "Document" WHERE id=${reference.documentId}::uuid FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM "DocumentVersion" WHERE id=${versionId}::uuid FOR UPDATE`;
  return tx.documentVersion.findUnique({
    where: { id: versionId },
    include: { document: true },
  });
}
export function ownsAttempt(
  version: Awaited<ReturnType<typeof lockVersion>>,
  attempt: string,
) {
  return (
    !!version &&
    !version.document.deletedAt &&
    version.document.latestVersionId === version.id &&
    version.status === 'PROCESSING' &&
    version.ingestionAttemptId === attempt &&
    !!version.processingLeaseExpiresAt &&
    version.processingLeaseExpiresAt > new Date()
  );
}
export function createIngestionProcessor(
  db: PrismaClient,
  storage: PrivateStorage,
  config: WorkerConfig,
) {
  const embed = createEmbeddings(config);
  return async (versionId: string, shutdown: AbortSignal) => {
    const attempt = randomUUID();
    const claimed = await db.$transaction(async (tx) => {
      const version = await lockVersion(tx, versionId);
      if (
        !version ||
        version.document.deletedAt ||
        version.document.latestVersionId !== version.id ||
        version.status === 'READY' ||
        version.status === 'SUPERSEDED' ||
        version.status === 'FAILED'
      )
        return null;
      if (
        version.status === 'PROCESSING' &&
        version.processingLeaseExpiresAt &&
        version.processingLeaseExpiresAt > new Date()
      )
        return null;
      if (version.ingestionRuns >= config.MAX_JOB_ATTEMPTS) {
        await tx.documentVersion.update({
          where: { id: versionId },
          data: {
            status: 'FAILED',
            errorMessage: 'INGESTION_ATTEMPTS_EXHAUSTED',
            ingestionAttemptId: null,
            processingLeaseExpiresAt: null,
          },
        });
        return null;
      }
      await tx.ingestionChunk.deleteMany({ where: { versionId } });
      return tx.documentVersion.update({
        where: { id: versionId },
        data: {
          status: 'PROCESSING',
          ingestionAttemptId: attempt,
          ingestionRuns: { increment: 1 },
          errorMessage: null,
          processingLeaseExpiresAt: new Date(
            Date.now() + config.INGESTION_LEASE_SECONDS * 1000,
          ),
        },
        include: { document: true },
      });
    });
    if (!claimed) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([
      shutdown,
      controller.signal,
      AbortSignal.timeout(config.INGESTION_TIMEOUT_MS),
    ]);
    let renewing = false;
    const heartbeat = setInterval(
      () => {
        if (renewing) return;
        renewing = true;
        void db.documentVersion
          .updateMany({
            where: {
              id: versionId,
              ingestionAttemptId: attempt,
              status: 'PROCESSING',
              processingLeaseExpiresAt: { gt: new Date() },
              document: { deletedAt: null, latestVersionId: versionId },
            },
            data: {
              processingLeaseExpiresAt: new Date(
                Date.now() + config.INGESTION_LEASE_SECONDS * 1000,
              ),
            },
          })
          .then((result) => {
            if (result.count !== 1) controller.abort();
          })
          .catch(() => controller.abort())
          .finally(() => {
            renewing = false;
          });
      },
      Math.floor((config.INGESTION_LEASE_SECONDS * 1000) / 3),
    );
    heartbeat.unref();
    try {
      const bytes = await storage.read(
        claimed.storageKey,
        claimed.storageVersionId,
        config.MAX_FILE_SIZE_BYTES,
        AbortSignal.any([signal, AbortSignal.timeout(30000)]),
      );
      if (
        bytes.length !== claimed.fileSize ||
        createHash('sha256').update(bytes).digest('hex') !== claimed.fileHash ||
        !bytes.subarray(0, 5).equals(Buffer.from('%PDF-'))
      )
        throw new IngestionError('INVALID_PDF_BYTES');
      const pdf = await parsePdf(bytes, config, signal);
      const chunks = pdf.chunks;
      const tokens = chunks.reduce((sum, chunk) => sum + chunk.tokenCount, 0);
      // Reserve the full provider token cost before external requests; failed calls remain charged.
      await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "User" WHERE id=${claimed.document.userId}::uuid FOR UPDATE`;
        if (!ownsAttempt(await lockVersion(tx, versionId), attempt))
          throw new IngestionError('STALE_ATTEMPT');
        const day = new Date();
        day.setUTCHours(0, 0, 0, 0);
        const budget = await tx.ingestionBudget.upsert({
          where: { userId_day: { userId: claimed.document.userId, day } },
          create: { userId: claimed.document.userId, day, tokens: 0 },
          update: {},
        });
        if (budget.tokens + tokens > config.MAX_EMBEDDING_TOKENS_PER_USER_DAY)
          throw new IngestionError('EMBEDDING_DAILY_LIMIT');
        await tx.ingestionBudget.update({
          where: { userId_day: { userId: claimed.document.userId, day } },
          data: { tokens: { increment: tokens } },
        });
      });
      for (
        let start = 0;
        start < chunks.length;
        start += config.EMBEDDING_BATCH_SIZE
      ) {
        signal.throwIfAborted();
        const batch = chunks.slice(start, start + config.EMBEDDING_BATCH_SIZE);
        const vectors = await embed(
          batch.map((chunk) => chunk.content),
          signal,
        );
        await db.$transaction(async (tx) => {
          if (!ownsAttempt(await lockVersion(tx, versionId), attempt))
            throw new IngestionError('STALE_ATTEMPT');
          const values = batch.map(
            (chunk: Chunk, index: number) =>
              Prisma.sql`(${versionId}::uuid,${attempt}::uuid,${chunk.chunkIndex},${chunk.pageNumber},${chunk.content},${chunk.tokenCount},${JSON.stringify(vectors[index])}::vector,${JSON.stringify(chunk.metadata)}::jsonb)`,
          );
          await tx.$executeRaw(
            Prisma.sql`INSERT INTO "IngestionChunk" ("versionId","attemptId","chunkIndex","pageNumber",content,"tokenCount",embedding,metadata) VALUES ${Prisma.join(values)}`,
          );
        });
      }
      signal.throwIfAborted();
      await db.$transaction(async (tx) => {
        if (!ownsAttempt(await lockVersion(tx, versionId), attempt))
          throw new IngestionError('STALE_ATTEMPT');
        const count = await tx.ingestionChunk.count({
          where: { versionId, attemptId: attempt },
        });
        if (count !== chunks.length)
          throw new IngestionError('INCOMPLETE_INGESTION');
        await tx.documentChunk.deleteMany({ where: { versionId } });
        await tx.$executeRaw`INSERT INTO "DocumentChunk" (id,"versionId","chunkIndex","pageNumber",content,"tokenCount",embedding,metadata) SELECT gen_random_uuid(),"versionId","chunkIndex","pageNumber",content,"tokenCount",embedding,metadata FROM "IngestionChunk" WHERE "versionId"=${versionId}::uuid AND "attemptId"=${attempt}::uuid`;
        await tx.documentVersion.updateMany({
          where: {
            documentId: claimed.documentId,
            id: { not: versionId },
            status: 'READY',
          },
          data: { status: 'SUPERSEDED' },
        });
        await tx.documentVersion.update({
          where: { id: versionId },
          data: {
            status: 'READY',
            pageCount: pdf.pageCount,
            errorMessage: null,
            ingestionAttemptId: null,
            processingLeaseExpiresAt: null,
          },
        });
        await tx.document.update({
          where: { id: claimed.documentId },
          data: { activeVersionId: versionId },
        });
        await tx.ingestionChunk.deleteMany({ where: { versionId } });
      });
    } catch (error) {
      const failure =
        error instanceof IngestionError
          ? error
          : new IngestionError(
              signal.aborted
                ? 'INGESTION_INTERRUPTED'
                : 'INGESTION_UNAVAILABLE',
              false,
            );
      await db.$transaction(async (tx) => {
        const current = await lockVersion(tx, versionId);
        if (
          current?.ingestionAttemptId === attempt &&
          current.status === 'PROCESSING'
        ) {
          const superseded =
            current.document.deletedAt ||
            current.document.latestVersionId !== versionId;
          const terminal =
            superseded ||
            failure.permanent ||
            current.ingestionRuns >= config.MAX_JOB_ATTEMPTS;
          await tx.documentVersion.update({
            where: { id: versionId },
            data: {
              status: superseded
                ? 'SUPERSEDED'
                : terminal
                  ? 'FAILED'
                  : 'PENDING',
              errorMessage: failure.code,
              ingestionAttemptId: null,
              processingLeaseExpiresAt: null,
            },
          });
        }
        await tx.ingestionChunk.deleteMany({
          where: { versionId, attemptId: attempt },
        });
      });
      throw failure;
    } finally {
      clearInterval(heartbeat);
      controller.abort();
    }
  };
}
