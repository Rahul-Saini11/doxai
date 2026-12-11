import { describe, expect, it } from 'vitest';
import { parseApiEnv } from '../src/config/env.js';

const valid = {
  DATABASE_URL: 'postgresql://user:password@localhost:5432/doxai',
  REDIS_URL: 'redis://localhost:6379',
  CORS_ALLOWED_ORIGINS: 'http://localhost:3000',
};

describe('API environment boundary', () => {
  it('requires only Phase 1 configuration and normalizes explicit origins', () => {
    const result = parseApiEnv({
      ...valid,
      CORS_ALLOWED_ORIGINS: 'http://localhost:3000, https://doxai.example',
    });
    expect(result.PORT).toBe(4000);
    expect(result.CORS_ALLOWED_ORIGINS).toEqual([
      'http://localhost:3000',
      'https://doxai.example',
    ]);
  });
  it.each([
    { DATABASE_URL: undefined },
    { DATABASE_URL: 'https://localhost' },
    { REDIS_URL: 'https://localhost' },
    { PORT: '0' },
    { PORT: '65536' },
    { DEPENDENCY_TIMEOUT_MS: '0' },
    { SHUTDOWN_TIMEOUT_MS: '999' },
    { CORS_ALLOWED_ORIGINS: '*' },
    { CORS_ALLOWED_ORIGINS: 'https://example.com/path' },
    { CORS_ALLOWED_ORIGINS: '' },
    { NODE_ENV: 'unknown' },
  ])('rejects invalid configuration %j', (override) => {
    expect(() => parseApiEnv({ ...valid, ...override })).toThrow(
      'Invalid API environment fields',
    );
  });
  it('does not include secret input values in validation errors', () => {
    expect(() =>
      parseApiEnv({
        ...valid,
        DATABASE_URL: 'https://user:super-secret@localhost',
      }),
    ).toThrow('Invalid API environment fields: DATABASE_URL');
  });
});
