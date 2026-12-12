import type { Prisma } from '../../infrastructure/database/index.js';
import type { ApiConfig } from '../../config/env.js';
import { AppError } from '../errors.js';

// Call after locking the user and before document rows; serializes global backlog admission.
export async function admitIngestion(
  tx: Prisma.TransactionClient,
  userId: string,
  config: Pick<
    ApiConfig,
    'MAX_PENDING_INGESTIONS' | 'MAX_PENDING_INGESTIONS_PER_USER'
  >,
) {
  await tx.$executeRaw`INSERT INTO "WorkerLease" (id, owner, "expiresAt") VALUES ('ingestion-admission','admission',NOW()) ON CONFLICT DO NOTHING`;
  await tx.$queryRaw`SELECT id FROM "WorkerLease" WHERE id = 'ingestion-admission' FOR UPDATE`;
  const [counts] = await tx.$queryRaw<
    { total: number; mine: number }[]
  >`SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE "userId"=${userId}::uuid)::int AS mine FROM (
    SELECT d."userId" FROM "DocumentVersion" v JOIN "Document" d ON d.id=v."documentId" WHERE v.status IN ('PENDING','PROCESSING') AND d."deletedAt" IS NULL
    UNION ALL SELECT "userId" FROM "UploadIntent" WHERE (status='ISSUED' AND "expiresAt">NOW()) OR status='FINALIZING'
  ) pending`;
  if (!counts) throw new AppError(503, 'INGESTION_UNAVAILABLE');
  if (counts.total >= config.MAX_PENDING_INGESTIONS)
    throw new AppError(503, 'INGESTION_BACKLOG_FULL');
  if (counts.mine >= config.MAX_PENDING_INGESTIONS_PER_USER)
    throw new AppError(429, 'INGESTION_LIMIT');
}
