import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { parseApiEnv } from '../src/config/env.js';
import type { DependencyProbes } from '../src/infrastructure/connections.js';

const config = parseApiEnv({
  DATABASE_URL: 'postgresql://user:secret@localhost/doxai',
  REDIS_URL: 'redis://localhost:6379',
  CORS_ALLOWED_ORIGINS: 'http://localhost:3000',
});
const healthy: DependencyProbes = {
  postgres: async () => {},
  redis: async () => {},
};
const failing = async () => {
  throw new Error('password=DO_NOT_LEAK');
};

describe('health endpoints', () => {
  it('keeps liveness independent of failed dependencies', async () => {
    const response = await request(
      createApp(config, { postgres: failing, redis: failing }),
    ).get('/api/v1/health');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok', service: 'doxai-api' });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['x-powered-by']).toBeUndefined();
    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });
  it('reports ready only when both services respond', async () => {
    const response = await request(createApp(config, healthy)).get(
      '/api/v1/ready',
    );
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      status: 'ready',
      checks: { postgres: 'up', redis: 'up' },
    });
  });
  it.each(['postgres', 'redis'] as const)(
    'fails readiness without exposing %s error details',
    async (dependency) => {
      const response = await request(
        createApp(config, { ...healthy, [dependency]: failing }),
      ).get('/api/v1/ready');
      expect(response.status).toBe(503);
      expect(response.body.status).toBe('not_ready');
      expect(response.body.checks[dependency]).toBe('down');
      expect(response.text).not.toContain('DO_NOT_LEAK');
    },
  );
  it('reports unready during shutdown even with healthy dependencies', async () => {
    expect(
      (
        await request(createApp(config, healthy, () => true)).get(
          '/api/v1/ready',
        )
      ).status,
    ).toBe(503);
  });
  it('permits only configured CORS origins', async () => {
    const app = createApp(config, healthy);
    const allowed = await request(app)
      .get('/api/v1/health')
      .set('Origin', 'http://localhost:3000');
    const denied = await request(app)
      .get('/api/v1/health')
      .set('Origin', 'https://untrusted.example');
    expect(allowed.headers['access-control-allow-origin']).toBe(
      'http://localhost:3000',
    );
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
  });
  it('does not expose unimplemented application routes', async () => {
    const response = await request(createApp(config, healthy)).get(
      '/api/v1/documents',
    );
    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: { code: 'NOT_FOUND' } });
  });
});
