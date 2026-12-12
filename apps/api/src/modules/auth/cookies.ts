import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { Request, Response, CookieOptions } from 'express';
import { z } from 'zod';
import type { ApiConfig } from '../../config/env.js';
import { AppError } from '../errors.js';
import {
  envelopeSchema,
  tokenEnvelopeSchema,
  type LoginContext,
  type TokenEnvelope,
} from './validation.js';
export function createAuthCookies(config: ApiConfig) {
  const secure = new URL(config.API_ORIGIN).protocol === 'https:';
  const names = {
    access: secure ? '__Host-doxai_access' : 'doxai_access',
    refresh: secure ? '__Secure-doxai_refresh' : 'doxai_refresh',
    context: secure ? '__Host-doxai_context' : 'doxai_context',
    csrf: secure ? '__Host-doxai_csrf' : 'doxai_csrf',
  };
  const key = Buffer.from(config.AUTH_COOKIE_SECRET, 'base64');
  const options = (purpose: keyof typeof names): CookieOptions => ({
    secure,
    httpOnly: true,
    sameSite: 'lax',
    path: purpose === 'refresh' ? '/api/v1/auth' : '/',
  });
  function read(req: Request) {
    const header = req.get('cookie') ?? '';
    if (Buffer.byteLength(header) > 14000)
      throw new AppError(431, 'COOKIES_TOO_LARGE');
    const result = new Map<string, string>();
    for (const part of header.split(';')) {
      const index = part.indexOf('=');
      if (index < 1) continue;
      const name = part.slice(0, index).trim();
      const value = part.slice(index + 1).trim();
      if (Object.values(names).includes(name)) {
        if (result.has(name) || value.length > 3800)
          throw new AppError(400, 'INVALID_COOKIES');
        result.set(name, value);
      }
    }
    return result;
  }
  function seal(purpose: string, input: unknown) {
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, nonce);
    cipher.setAAD(Buffer.from('doxai:' + purpose));
    return Buffer.concat([
      nonce,
      cipher.update(JSON.stringify(input), 'utf8'),
      cipher.final(),
      cipher.getAuthTag(),
    ]).toString('base64url');
  }
  function open<T>(
    req: Request,
    purpose: keyof typeof names,
    schema: z.ZodType<T>,
  ): T | null {
    const value = read(req).get(names[purpose]);
    if (!value) return null;
    try {
      if (!/^[A-Za-z0-9_-]+$/.test(value)) return null;
      const bytes = Buffer.from(value, 'base64url');
      if (bytes.length < 29) return null;
      const decipher = createDecipheriv(
        'aes-256-gcm',
        key,
        bytes.subarray(0, 12),
      );
      decipher.setAAD(Buffer.from('doxai:' + purpose));
      decipher.setAuthTag(bytes.subarray(-16));
      return schema.parse(
        JSON.parse(
          Buffer.concat([
            decipher.update(bytes.subarray(12, -16)),
            decipher.final(),
          ]).toString('utf8'),
        ),
      );
    } catch {
      return null;
    }
  }
  function context(req: Request): LoginContext | null {
    return open(req, 'context', envelopeSchema);
  }
  function token(
    req: Request,
    purpose: 'access' | 'refresh',
  ): TokenEnvelope | null {
    return open(req, purpose, tokenEnvelopeSchema);
  }
  function prepare(
    context: LoginContext,
    access: string,
    refresh: string,
    accessExpiresAt: number,
  ) {
    const values = {
      context: seal('context', context),
      access: seal('access', {
        ...context,
        token: access,
        tokenExpiresAt: accessExpiresAt,
      }),
      refresh: seal('refresh', { ...context, token: refresh }),
    };
    if (
      Object.entries(values).some(
        ([name, value]) =>
          Buffer.byteLength(names[name as keyof typeof names] + '=' + value) +
            150 >
          4096,
      ) ||
      Object.values(values).reduce((sum, v) => sum + v.length, 0) > 12000
    )
      throw new AppError(503, 'PROVIDER_COOKIES_TOO_LARGE');
    return values;
  }
  function issue(
    res: Response,
    values: ReturnType<typeof prepare>,
    expiresAt: number,
    accessExpiresAt: number,
  ) {
    for (const purpose of ['context', 'access', 'refresh'] as const)
      res.cookie(names[purpose], values[purpose], {
        ...options(purpose),
        expires: new Date(
          purpose === 'access'
            ? Math.min(accessExpiresAt, expiresAt)
            : expiresAt,
        ),
      });
    res.clearCookie(names.csrf, options('csrf'));
  }
  function clear(res: Response) {
    for (const purpose of Object.keys(names) as (keyof typeof names)[])
      res.clearCookie(names[purpose], options(purpose));
  }
  return {
    names,
    options,
    read,
    seal,
    open,
    context,
    token,
    prepare,
    issue,
    clear,
  };
}
export type AuthCookies = ReturnType<typeof createAuthCookies>;
