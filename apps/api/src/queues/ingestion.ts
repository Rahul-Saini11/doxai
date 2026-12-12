import { Queue } from 'bullmq';
export const INGESTION_QUEUE = 'document-ingestion';
export interface IngestionJob {
  versionId: string;
}
export function queueConnection(url: string, worker = false) {
  return {
    url,
    maxRetriesPerRequest: worker ? null : 1,
    enableOfflineQueue: worker,
    connectTimeout: 2000,
    ...(!worker ? { commandTimeout: 3000 } : {}),
  };
}
export function createIngestionQueue(url: string, attempts: number) {
  const queue = new Queue<IngestionJob>(INGESTION_QUEUE, {
    connection: queueConnection(url),
    defaultJobOptions: {
      attempts,
      backoff: { type: 'exponential', delay: 2000 },
      removeOnComplete: { age: 86400, count: 1000 },
      removeOnFail: { age: 604800, count: 1000 },
      stackTraceLimit: 0,
    },
  });
  queue.on('error', () => {});
  return {
    async probe(timeoutMs: number) {
      const backend = queue.getBackend();
      if (backend.connection.status !== 'ready')
        throw new Error('QUEUE_UNAVAILABLE');
      const client = await backend.client;
      if (client.status !== 'ready') throw new Error('QUEUE_UNAVAILABLE');
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          queue.getJobCounts('waiting'),
          new Promise<never>((_resolve, reject) => {
            timer = setTimeout(
              () => reject(new Error('QUEUE_UNAVAILABLE')),
              timeoutMs,
            );
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
    },
    async ensure(versionId: string) {
      const job = await queue.getJob(versionId);
      if (job) {
        const state = await job.getState();
        if (state === 'failed' || state === 'completed')
          await job.retry(state, {
            resetAttemptsMade: true,
            resetAttemptsStarted: true,
          });
      } else await queue.add('ingest', { versionId }, { jobId: versionId });
    },
    close: () => queue.close(),
    queue,
  };
}
export type IngestionQueue = ReturnType<typeof createIngestionQueue>;
