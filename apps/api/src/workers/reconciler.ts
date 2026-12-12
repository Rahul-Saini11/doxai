import { cleanAuthMetadata } from './auth-maintenance.js';
import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '../infrastructure/database/index.js';
import type { PrivateStorage } from '../infrastructure/storage.js';
import type { IngestionQueue } from '../queues/ingestion.js';
import type { WorkerConfig } from '../config/ingestion.js';
import { createUploadFinalizer } from '../modules/documents/uploads.js';
import { lockVersion } from './ingestion.js';

export function createReconciler(
  db: PrismaClient,
  storage: PrivateStorage,
  queue: IngestionQueue,
  config: WorkerConfig,
) {
  // Finalization uses only storage limits, not verifier/API secrets.
  const finalize = createUploadFinalizer(db, storage);
  return async (signal: AbortSignal) => {
    const owner = randomUUID();
    const leased =
      await db.$executeRaw`INSERT INTO "WorkerLease" (id,owner,"expiresAt") VALUES ('ingestion-reconciler',${owner},NOW()+INTERVAL '60 seconds') ON CONFLICT (id) DO UPDATE SET owner=EXCLUDED.owner,"expiresAt"=EXCLUDED."expiresAt" WHERE "WorkerLease"."expiresAt"<NOW()`;
    if (!leased) return;
    let valid = true;
    let renewing = false;
    const heartbeat = setInterval(() => {
      if (renewing) return;
      renewing = true;
      void db.workerLease
        .updateMany({
          where: {
            id: 'ingestion-reconciler',
            owner,
            expiresAt: { gt: new Date() },
          },
          data: { expiresAt: new Date(Date.now() + 60000) },
        })
        .then((result) => {
          if (!result.count) valid = false;
        })
        .catch(() => {
          valid = false;
        })
        .finally(() => {
          renewing = false;
        });
    }, 15000);
    heartbeat.unref();
    const stopped = () => !valid || signal.aborted;
    try {
      await cleanAuthMetadata(db);
      const expired = await db.documentVersion.findMany({
        where: {
          status: 'PROCESSING',
          processingLeaseExpiresAt: { lt: new Date() },
        },
        select: { id: true },
        orderBy: { processingLeaseExpiresAt: 'asc' },
        take: 20,
      });
      for (const entry of expired) {
        if (stopped()) return;
        await db.$transaction(async (tx) => {
          const version = await lockVersion(tx, entry.id);
          if (
            !version ||
            version.status !== 'PROCESSING' ||
            (version.processingLeaseExpiresAt &&
              version.processingLeaseExpiresAt > new Date())
          )
            return;
          const stale =
            version.document.deletedAt ||
            version.document.latestVersionId !== version.id;
          await tx.documentVersion.update({
            where: { id: version.id },
            data: {
              status: stale
                ? 'SUPERSEDED'
                : version.ingestionRuns >= config.MAX_JOB_ATTEMPTS
                  ? 'FAILED'
                  : 'PENDING',
              errorMessage: stale ? 'SOURCE_UNAVAILABLE' : 'WORKER_INTERRUPTED',
              ingestionAttemptId: null,
              processingLeaseExpiresAt: null,
            },
          });
          await tx.ingestionChunk.deleteMany({
            where: { versionId: version.id },
          });
        });
      }
      const pending = await db.documentVersion.findMany({
        where: { status: 'PENDING', document: { deletedAt: null } },
        select: { id: true, document: { select: { latestVersionId: true } } },
        orderBy: { createdAt: 'asc' },
        take: 100,
      });
      for (const version of pending) {
        if (stopped()) return;
        if (version.document.latestVersionId === version.id)
          await queue.ensure(version.id);
        else
          await db.documentVersion.updateMany({
            where: { id: version.id, status: 'PENDING' },
            data: { status: 'SUPERSEDED', errorMessage: 'SOURCE_UNAVAILABLE' },
          });
      }
      const intents = await db.uploadIntent.findMany({
        where: {
          OR: [
            {
              status: 'FINALIZING',
              OR: [
                { leaseExpiresAt: { lt: new Date() } },
                { leaseExpiresAt: null },
              ],
            },
            { status: 'ISSUED', expiresAt: { lt: new Date() } },
          ],
        },
        orderBy: { updatedAt: 'asc' },
        take: 20,
      });
      for (const intent of intents) {
        if (stopped()) return;
        if (
          intent.status === 'FINALIZING' &&
          intent.cleanupAfter > new Date() &&
          (intent.sourceETag || intent.expiresAt > new Date())
        ) {
          try {
            const result = await finalize(intent.userId, intent.id);
            if (result.versionId) await queue.ensure(result.versionId);
            continue;
          } catch {
            /* Retain keys and bounded retry/cleanup inventory. */
          }
        }
        await db.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM "User" WHERE id=${intent.userId}::uuid FOR UPDATE`;
          if (intent.documentId)
            await tx.$queryRaw`SELECT id FROM "Document" WHERE id=${intent.documentId}::uuid FOR UPDATE`;
          await tx.uploadIntent.updateMany({
            where: {
              id: intent.id,
              status: { in: ['ISSUED', 'FINALIZING'] },
              expiresAt: { lt: new Date() },
              OR: [
                { leaseExpiresAt: null },
                { leaseExpiresAt: { lt: new Date() } },
              ],
            },
            data: {
              status: 'EXPIRED',
              leaseExpiresAt: null,
              finalizeAttemptId: null,
            },
          });
        });
      }
      const cleanup = await db.uploadIntent.findMany({
        where: {
          cleanupAfter: { lte: new Date() },
          nextCleanupAt: { lte: new Date() },
          status: { in: ['COMPLETED', 'EXPIRED', 'FAILED', 'CANCELLED'] },
        },
        orderBy: { nextCleanupAt: 'asc' },
        take: 20,
      });
      for (const intent of cleanup) {
        if (stopped()) return;
        // Keep terminal inventory permanently: delayed S3 writes and replayed grants are swept again.
        await db.uploadIntent.updateMany({
          where: { id: intent.id, status: intent.status },
          data: { nextCleanupAt: new Date(Date.now() + 300000) },
        });
        try {
          await storage.cleanup(intent.stagingKey);
          if (intent.status !== 'COMPLETED')
            await storage.cleanup(intent.canonicalKey);
          else if (intent.canonicalStorageVersionId)
            await storage.cleanup(
              intent.canonicalKey,
              intent.canonicalStorageVersionId,
            );
        } catch {
          // Keep failed cleanup visible without letting an S3 outage stop database/queue recovery.
          await db.uploadIntent.update({
            where: { id: intent.id },
            data: { cleanupErrorCode: 'STORAGE_CLEANUP_UNAVAILABLE' },
          });
          continue;
        }
        await db.uploadIntent.update({
          where: { id: intent.id },
          data: { cleanupErrorCode: null },
        });
      }
      // Remove staging left by failed/superseded attempts without touching the current attempt.
      await db.$executeRaw`DELETE FROM "IngestionChunk" c WHERE NOT EXISTS (SELECT 1 FROM "DocumentVersion" v JOIN "Document" d ON d.id=v."documentId" WHERE v.id=c."versionId" AND v."ingestionAttemptId"=c."attemptId" AND v.status='PROCESSING' AND v."processingLeaseExpiresAt">NOW() AND d."deletedAt" IS NULL AND d."latestVersionId"=v.id)`;
    } finally {
      clearInterval(heartbeat);
      await db.workerLease.deleteMany({
        where: { id: 'ingestion-reconciler', owner },
      });
    }
  };
}
