import pg from 'pg';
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
  // Expected dependency outages are reported through sanitized readiness checks.
  // Pool/client event errors must be handled without logging credentials or raw errors.
  postgres.on('error', () => {});

  return {
    async connect() {
      await postgres.query('SELECT 1');
    },
    probes: {
      async postgres() {
        const result = await postgres.query<{ enabled: boolean }>(
          "SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') AS enabled",
        );
        if (!result.rows[0]?.enabled)
          throw new Error('Database foundation migration missing');
      },
    } satisfies Omit<DependencyProbes, 'redis'>,
    async close() {
      await postgres.end();
    },
  };
}
