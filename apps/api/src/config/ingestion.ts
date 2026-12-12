import { z } from 'zod';

export const ingestionLimits = z.object({
  MAX_PENDING_INGESTIONS: z.coerce.number().int().min(1).max(1000).default(100),
  MAX_PENDING_INGESTIONS_PER_USER: z.coerce
    .number()
    .int()
    .min(1)
    .max(50)
    .default(5),
  UPLOAD_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).max(60).default(10),
  MAX_JOB_ATTEMPTS: z.coerce.number().int().min(1).max(5).default(3),
});
// The splitter reserves tokens for Unicode-safe boundaries inside each window.
export const CHUNK_BOUNDARY_RESERVE = 8;
export const chunkingLimits = z
  .object({
    MAX_DOCUMENT_TOKENS: z.coerce
      .number()
      .int()
      .min(600)
      .max(200000)
      .default(100000),
    MAX_CHUNKS_PER_DOCUMENT: z.coerce
      .number()
      .int()
      .min(1)
      .max(2000)
      .default(500),
    CHUNK_SIZE: z.coerce.number().int().min(100).max(1000).default(600),
    CHUNK_OVERLAP: z.coerce.number().int().min(0).max(200).default(100),
  })
  .refine((c) => c.CHUNK_OVERLAP < c.CHUNK_SIZE - CHUNK_BOUNDARY_RESERVE, {
    path: ['CHUNK_OVERLAP'],
    message: 'Overlap must be smaller than the effective chunk window',
  });
export type ChunkConfig = z.infer<typeof chunkingLimits>;
const workerSchema = chunkingLimits.safeExtend({
  ...ingestionLimits.shape,
  DATABASE_URL: z.url(),
  REDIS_URL: z.url(),
  AWS_REGION: z.string().min(1),
  AWS_S3_BUCKET: z.string().min(1),
  OPENAI_API_KEY: z.string().min(1).default('REPLACE_WITH_OPENAI_API_KEY'),
  OPENAI_EMBEDDING_MODEL: z
    .literal('text-embedding-3-small')
    .default('text-embedding-3-small'),
  MAX_FILE_SIZE_BYTES: z.coerce
    .number()
    .int()
    .min(1)
    .max(25000000)
    .default(25000000),
  MAX_PDF_PAGES: z.coerce.number().int().min(1).max(300).default(300),
  MAX_EXTRACTED_CHARACTERS: z.coerce
    .number()
    .int()
    .min(1000)
    .max(4000000)
    .default(2000000),
  MAX_EMBEDDING_TOKENS_PER_USER_DAY: z.coerce
    .number()
    .int()
    .min(600)
    .max(1000000)
    .default(200000),
  EMBEDDING_BATCH_SIZE: z.coerce.number().int().min(1).max(32).default(32),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(4).default(1),
  PDF_PARSE_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(1000)
    .max(60000)
    .default(30000),
  PDF_PARSE_MEMORY_MB: z.coerce.number().int().min(128).max(512).default(256),
  INGESTION_LEASE_SECONDS: z.coerce.number().int().min(30).max(300).default(60),
  INGESTION_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(60000)
    .max(600000)
    .default(300000),
  RECONCILE_INTERVAL_MS: z.coerce
    .number()
    .int()
    .min(5000)
    .max(60000)
    .default(15000),
  LOG_LEVEL: z
    .enum(['silent', 'fatal', 'error', 'warn', 'info', 'debug', 'trace'])
    .default('info'),
});
export function parseWorkerEnv(env: Record<string, string | undefined>) {
  const parsed = workerSchema.safeParse(env);
  if (!parsed.success)
    throw new Error(
      'Invalid worker environment fields: ' +
        [
          ...new Set(
            parsed.error.issues.map((i) => String(i.path[0] ?? 'chunk limits')),
          ),
        ].join(', '),
    );
  for (const [key, protocols] of [
    ['DATABASE_URL', ['postgresql:', 'postgres:']],
    ['REDIS_URL', ['redis:', 'rediss:']],
  ] as const) {
    if (
      !(protocols as readonly string[]).includes(
        new URL(parsed.data[key]).protocol,
      )
    )
      throw new Error('Invalid worker connection configuration');
  }
  return parsed.data;
}
export type WorkerConfig = ReturnType<typeof parseWorkerEnv>;
