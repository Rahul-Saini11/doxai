import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createConnections } from '../src/infrastructure/connections.js';
import { parseApiEnv } from '../src/config/env.js';
import { createApp } from '../src/app.js';

// Deliberately no fallback/mock: this suite must fail when real services are unavailable.
const config = parseApiEnv({
  ...process.env,
  CORS_ALLOWED_ORIGINS: 'http://localhost:3000',
});
const connections = createConnections(config);
beforeAll(async () => {
  await connections.connect();
});
afterAll(async () => {
  await connections.close();
});

describe('real PostgreSQL/pgvector and Redis', () => {
  it('requires the vector extension and a live Redis PONG', async () => {
    await expect(connections.probes.postgres()).resolves.toBeUndefined();
    await expect(connections.probes.redis()).resolves.toBeUndefined();
    const response = await request(createApp(config, connections.probes)).get(
      '/api/v1/ready',
    );
    expect(response.status).toBe(200);
    expect(response.body.checks).toEqual({ postgres: 'up', redis: 'up' });
  });
  it('fails closed for unreachable services', async () => {
    const unavailable = createConnections({
      ...config,
      DATABASE_URL: 'postgresql://invalid:secret@127.0.0.1:1/none',
      REDIS_URL: 'redis://127.0.0.1:1',
      DEPENDENCY_TIMEOUT_MS: 150,
    });
    try {
      const response = await request(createApp(config, unavailable.probes)).get(
        '/api/v1/ready',
      );
      expect(response.status).toBe(503);
      expect(response.body.checks).toEqual({ postgres: 'down', redis: 'down' });
      expect(response.text).not.toContain('secret');
    } finally {
      await unavailable.close();
    }
  });
});
