import { Worker, UnrecoverableError } from 'bullmq';
import { hostname } from 'node:os';
import { pino } from 'pino';
import { z } from 'zod';
import { parseWorkerEnv } from '../config/ingestion.js';
import { createDatabase } from '../infrastructure/database/index.js';
import { createPrivateStorage } from '../infrastructure/storage.js';
import {
  createIngestionQueue,
  INGESTION_QUEUE,
  queueConnection,
} from '../queues/ingestion.js';
import { createIngestionProcessor } from './ingestion.js';
import { createReconciler } from './reconciler.js';
import { IngestionError } from '../rag/types.js';

async function main() {
  const config = parseWorkerEnv(process.env);
  const logger = pino({
    level: config.LOG_LEVEL,
    base: { service: 'doxai-worker' },
  });
  const db = createDatabase(config.DATABASE_URL);
  await db.$queryRaw`SELECT id FROM "DocumentChunk" LIMIT 1`;
  const queue = createIngestionQueue(config.REDIS_URL, config.MAX_JOB_ATTEMPTS);
  const storage = createPrivateStorage(config);
  const stop = new AbortController();
  const processVersion = createIngestionProcessor(db, storage, config);
  const reconcile = createReconciler(db, storage, queue, config);
  const worker = new Worker(
    INGESTION_QUEUE,
    async (job) => {
      const parsed = z
        .object({ versionId: z.uuid() })
        .strict()
        .safeParse(job.data);
      if (!parsed.success) throw new UnrecoverableError('INVALID_JOB');
      try {
        await processVersion(parsed.data.versionId, stop.signal);
      } catch (error) {
        const code =
          error instanceof IngestionError
            ? error.code
            : 'INGESTION_UNAVAILABLE';
        logger.warn({ code }, 'Ingestion attempt failed');
        if (error instanceof IngestionError && error.permanent)
          throw new UnrecoverableError(code);
        throw new Error(code);
      }
    },
    {
      connection: queueConnection(config.REDIS_URL, true),
      concurrency: config.WORKER_CONCURRENCY,
      lockDuration: 60000,
      maxStalledCount: 2,
    },
  );
  worker.on('error', () =>
    logger.warn({ code: 'QUEUE_UNAVAILABLE' }, 'Worker dependency unavailable'),
  );
  let sweep: Promise<void> | undefined;
  let healthProbe: Promise<void> | undefined;
  const reconcileTick = () => {
    if (sweep || stop.signal.aborted) return;
    sweep = reconcile(stop.signal)
      .catch(() =>
        logger.warn(
          { code: 'RECONCILE_UNAVAILABLE' },
          'Reconciliation deferred',
        ),
      )
      .finally(() => {
        sweep = undefined;
      });
  };
  // Liveness probes do not wait for a bounded but potentially long S3 cleanup batch.
  const healthTick = () => {
    if (healthProbe || stop.signal.aborted) return;
    healthProbe = queue.queue
      .getJobCounts('waiting')
      .then(async () => {
        if (stop.signal.aborted) return;
        await db.workerLease.upsert({
          where: { id: `ingestion-worker-health:${hostname()}` },
          create: {
            id: `ingestion-worker-health:${hostname()}`,
            owner: 'healthy',
            expiresAt: new Date(Date.now() + config.RECONCILE_INTERVAL_MS * 4),
          },
          update: {
            expiresAt: new Date(Date.now() + config.RECONCILE_INTERVAL_MS * 4),
          },
        });
      })
      .catch(() =>
        logger.warn(
          { code: 'HEALTH_UNAVAILABLE' },
          'Worker dependency unavailable',
        ),
      )
      .finally(() => {
        healthProbe = undefined;
      });
  };
  const timer = setInterval(reconcileTick, config.RECONCILE_INTERVAL_MS);
  const healthTimer = setInterval(healthTick, config.RECONCILE_INTERVAL_MS);
  healthTick();
  reconcileTick();
  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    clearInterval(timer);
    clearInterval(healthTimer);
    stop.abort();
    const deadline = setTimeout(() => process.exit(1), 30000);
    deadline.unref();
    await worker.close();
    await Promise.all([sweep, healthProbe]);
    await queue.close();
    await db.$disconnect();
    clearTimeout(deadline);
    logger.info('Worker stopped');
  };
  process.once('SIGINT', () => {
    void shutdown().catch(() => process.exit(1));
  });
  process.once('SIGTERM', () => {
    void shutdown().catch(() => process.exit(1));
  });
  logger.info('Ingestion worker started');
}
void main().catch(() => {
  process.stderr.write(
    'Worker startup failed: check dependencies and environment configuration.\n',
  );
  process.exit(1);
});
