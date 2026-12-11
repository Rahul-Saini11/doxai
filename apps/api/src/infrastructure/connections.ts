import pg from 'pg';
import { Redis } from 'ioredis';
import type { ApiConfig } from '../config/env.js';

export interface DependencyProbes {
  postgres: () => Promise<void>;
  redis: () => Promise<void>;
}

export function createConnections(config: ApiConfig) {
  const postgres = new pg.Pool({
    connectionString: config.DATABASE_URL,
    max: 5,
    connectionTimeoutMillis: config.DEPENDENCY_TIMEOUT_MS,
    query_timeout: config.DEPENDENCY_TIMEOUT_MS,
    statement_timeout: config.DEPENDENCY_TIMEOUT_MS,
  });
  const redis = new Redis(config.REDIS_URL, {
    lazyConnect: true,
    enableOfflineQueue: false,
    connectTimeout: config.DEPENDENCY_TIMEOUT_MS,
    commandTimeout: config.DEPENDENCY_TIMEOUT_MS,
    maxRetriesPerRequest: 1,
    retryStrategy: (attempt) => Math.min(attempt * 100, 2000),
  });
  // Expected dependency outages are reported through sanitized readiness checks.
  // Pool/client event errors must be handled without logging credentials or raw errors.
  postgres.on('error', () => {});
  redis.on('error', () => {});

  return {
    async connect() {
      await redis.connect();
    },
    probes: {
      async postgres() {
        const result = await postgres.query<{ enabled: boolean }>(
          "SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') AS enabled",
        );
        if (!result.rows[0]?.enabled)
          throw new Error('Database foundation migration missing');
      },
      async redis() {
        if ((await redis.ping()) !== 'PONG')
          throw new Error('Redis unavailable');
      },
    } satisfies DependencyProbes,
    async consumeLimit(key: string, limit: number, seconds: number) {
      const count = await redis.eval(
        "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end; return n",
        1,
        key,
        seconds,
      );
      return Number(count) <= limit;
    },
    async close() {
      redis.disconnect();
      await postgres.end();
    },
  };
}
