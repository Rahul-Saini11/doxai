import type { RequestHandler, Response } from 'express';
import type { AuthService } from './service.js';
import type { AuthCookies } from './cookies.js';
import { AppError } from '../errors.js';
type Authentication = Awaited<ReturnType<AuthService['authenticate']>>;
export function authenticatedUser(res: Response): Authentication['user'] {
  const user = res.locals.user as Authentication['user'] | undefined;
  if (!user) throw new AppError(401, 'UNAUTHORIZED');
  return user;
}
export function authenticate(
  auth: AuthService,
  cookies: AuthCookies,
): RequestHandler {
  return async (req, res, next) => {
    let result: Awaited<ReturnType<AuthService['authenticate']>>;
    try {
      result = await auth.authenticate(
        cookies.context(req),
        cookies.token(req, 'access'),
      );
    } catch (error) {
      throw error instanceof AppError
        ? error
        : new AppError(503, 'AUTHENTICATION_UNAVAILABLE');
    }
    res.locals.user = result.user;
    res.locals.authentication = result;
    next();
  };
}
