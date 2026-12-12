import type { PrismaClient } from '../infrastructure/database/index.js';
export async function cleanAuthMetadata(db: PrismaClient) {
  await db.$executeRaw`DELETE FROM "RateLimitBucket" WHERE (key,"windowStart") IN (SELECT key,"windowStart" FROM "RateLimitBucket" WHERE "expiresAt"<NOW() ORDER BY "expiresAt" LIMIT 1000)`;
  await db.$executeRaw`DELETE FROM "AuthGrant" WHERE id IN (SELECT id FROM "AuthGrant" WHERE "expiresAt"<NOW()-INTERVAL '1 day' ORDER BY "expiresAt" LIMIT 500)`;
  await db.$executeRaw`DELETE FROM "AuthIdentityFence" WHERE key IN (SELECT f.key FROM "AuthIdentityFence" f WHERE f."updatedAt"<NOW()-INTERVAL '1 day' AND NOT EXISTS(SELECT 1 FROM "AuthGrant" g WHERE g."identityKey"=f.key) ORDER BY f."updatedAt" LIMIT 500)`;
}
