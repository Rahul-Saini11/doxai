import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { Request, Response, RequestHandler } from 'express';
import type { ApiConfig } from '../../config/env.js';
import type { AuthCookies } from './cookies.js';
import { AppError } from '../errors.js';
const csrfSchema = z.object({
  nonce: z.string().regex(/^[a-f0-9]{64}$/),
  binding: z.string().max(128),
  expiresAt: z.number(),
});
export function createCsrf(config: ApiConfig, cookies: AuthCookies) {
  const sign = (nonce: string, binding: string) =>
    createHmac('sha256', config.AUTH_CSRF_SECRET)
      .update(nonce + '\0' + binding)
      .digest('hex');
  const binding = (req: Request) =>
    cookies.context(req)?.grantId ?? 'anonymous';
  function bootstrap(req: Request, res: Response) {
    const origin = req.get('origin');
    // Same-origin GET fetches may omit Origin. Never apply this exception to mutations.
    const sameOriginFetch =
      req.method === 'GET' &&
      config.AUTH_TRANSPORT === 'same-origin-proxy' &&
      req.get('sec-fetch-site') === 'same-origin' &&
      ['cors', 'same-origin'].includes(req.get('sec-fetch-mode') ?? '') &&
      req.get('sec-fetch-dest') === 'empty';
    if (
      origin !== undefined
        ? !config.CORS_ALLOWED_ORIGINS.includes(origin)
        : !sameOriginFetch
    )
      throw new AppError(403, 'ORIGIN_REJECTED');
    const current = cookies.open(req, 'csrf', csrfSchema);
    const bound = binding(req);
    const value =
      current && current.binding === bound && current.expiresAt > Date.now()
        ? current
        : {
            nonce: randomBytes(32).toString('hex'),
            binding: bound,
            expiresAt: Date.now() + 3600000,
          };
    res.cookie(cookies.names.csrf, cookies.seal('csrf', value), {
      ...cookies.options('csrf'),
      expires: new Date(value.expiresAt),
    });
    return { csrfToken: value.nonce + '.' + sign(value.nonce, value.binding) };
  }
  const protect: RequestHandler = (req, _res, next) => {
    cookies.read(req);
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      next();
      return;
    }
    if (!config.CORS_ALLOWED_ORIGINS.includes(req.get('origin') ?? ''))
      throw new AppError(403, 'ORIGIN_REJECTED');
    if (!req.is('application/json')) throw new AppError(415, 'JSON_REQUIRED');
    const current = cookies.open(req, 'csrf', csrfSchema);
    const header = req.get('x-csrf-token') ?? '';
    if (
      !current ||
      current.expiresAt <= Date.now() ||
      current.binding !== binding(req) ||
      !/^[a-f0-9]{64}\.[a-f0-9]{64}$/.test(header)
    )
      throw new AppError(403, 'CSRF_REJECTED');
    const expected = current.nonce + '.' + sign(current.nonce, current.binding);
    if (!timingSafeEqual(Buffer.from(expected), Buffer.from(header)))
      throw new AppError(403, 'CSRF_REJECTED');
    next();
  };
  return { bootstrap, protect };
}
