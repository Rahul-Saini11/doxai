import { createHmac } from 'node:crypto';
import type { PrismaClient } from './database/index.js';
import { AppError } from '../modules/errors.js';
export function createRateLimiter(db: PrismaClient, secret: string) {
  return async (
    purpose: string,
    identity: string,
    limit: number,
    seconds: number,
  ) => {
    const key = createHmac('sha256', secret)
      .update(purpose + '\0' + identity)
      .digest('hex');
    const now = Date.now();
    const start = new Date(Math.floor(now / (seconds * 1000)) * seconds * 1000);
    const expires = new Date(start.getTime() + seconds * 1000);
    try {
      const rows = await db.$queryRaw<
        { count: number }[]
      >`INSERT INTO "RateLimitBucket" (key,"windowStart","expiresAt",count) VALUES (${key},${start},${expires},1) ON CONFLICT (key,"windowStart") DO UPDATE SET count="RateLimitBucket".count+1 WHERE "RateLimitBucket".count<${limit} RETURNING count`;
      if (!rows.length) throw new AppError(429, 'RATE_LIMITED');
    } catch (error) {
      throw error instanceof AppError
        ? error
        : new AppError(503, 'RATE_LIMIT_UNAVAILABLE');
    }
  };
}
export type RateLimiter = ReturnType<typeof createRateLimiter>;
