import { Router } from 'express';
import type { RequestHandler, ErrorRequestHandler } from 'express';
import type { AuthService } from './service.js';
import type { AuthCookies } from './cookies.js';
import type { createCsrf } from './csrf.js';
import type { RateLimiter } from '../../infrastructure/rate-limits.js';
import { AppError } from '../errors.js';
import { authenticate } from './middleware.js';
import { createAuthHandlers } from './handlers.js';
import { authSchemas, validateAuthBody } from './validation.js';
// Fixed windows; independently enforced by trusted socket IP and identifier/login context.
export const authPolicies = {
  register: { ip: 10, identity: 3, seconds: 900 },
  login: { ip: 30, identity: 10, seconds: 900 },
  verify: { ip: 30, identity: 10, seconds: 900 },
  resend: { ip: 10, identity: 3, seconds: 900 },
  forgot: { ip: 10, identity: 3, seconds: 900 },
  reset: { ip: 20, identity: 5, seconds: 900 },
  refresh: { ip: 120, identity: 20, seconds: 60 },
  logout: { ip: 60, identity: 20, seconds: 60 },
  csrf: { ip: 120, identity: 120, seconds: 60 },
} as const;
export function createAuthRouter(
  auth: AuthService,
  cookies: AuthCookies,
  csrf: ReturnType<typeof createCsrf>,
  consume: RateLimiter,
) {
  const h = createAuthHandlers(auth, cookies, csrf);
  const limit =
    (action: keyof typeof authPolicies): RequestHandler =>
    async (req, res, next) => {
      const policy = authPolicies[action];
      await consume(
        'auth-ip:' + action,
        req.ip ?? req.socket.remoteAddress ?? 'unknown',
        policy.ip,
        policy.seconds,
      );
      const input = res.locals.authInput as { email?: string } | undefined;
      const identity = input?.email ?? cookies.context(req)?.grantId;
      if (identity)
        await consume(
          'auth-identity:' + action,
          identity,
          policy.identity,
          policy.seconds,
        );
      next();
    };
  const failure: ErrorRequestHandler = (error: unknown, _req, _res, next) =>
    next(
      error instanceof AppError
        ? error
        : new AppError(503, 'AUTHENTICATION_UNAVAILABLE'),
    );
  return Router()
    .get('/csrf', limit('csrf'), h.bootstrap)
    .post(
      '/register',
      validateAuthBody(authSchemas.register),
      limit('register'),
      h.register,
    )
    .post(
      '/verify-email',
      validateAuthBody(authSchemas.verify),
      limit('verify'),
      h.verify,
    )
    .post(
      '/resend-verification',
      validateAuthBody(authSchemas.email),
      limit('resend'),
      h.resend,
    )
    .post(
      '/login',
      validateAuthBody(authSchemas.login),
      limit('login'),
      h.login,
    )
    .post(
      '/refresh',
      validateAuthBody(authSchemas.empty),
      limit('refresh'),
      h.refresh,
    )
    .post(
      '/logout',
      validateAuthBody(authSchemas.empty),
      limit('logout'),
      h.logout,
    )
    .post(
      '/forgot-password',
      validateAuthBody(authSchemas.email),
      limit('forgot'),
      h.forgot,
    )
    .post(
      '/reset-password',
      validateAuthBody(authSchemas.reset),
      limit('reset'),
      h.reset,
    )
    .get('/me', authenticate(auth, cookies), h.me)
    .use(failure);
}
