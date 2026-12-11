import { describe, expect, it } from 'vitest';
import { parseWebEnv } from './env';

describe('web environment boundary', () => {
  it('requires no backend or future authentication secrets', () => {
    expect(parseWebEnv({ API_URL: 'http://localhost:4000' })).toEqual({
      NODE_ENV: 'development',
      API_URL: 'http://localhost:4000',
    });
  });
  it.each([undefined, '', 'file:///etc/passwd', 'not-a-url'])(
    'rejects invalid API URL %s',
    (API_URL) => {
      expect(() => parseWebEnv({ API_URL })).toThrow('Invalid web environment');
    },
  );
});
