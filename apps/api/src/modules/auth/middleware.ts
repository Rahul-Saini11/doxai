import type { RequestHandler, Response } from 'express';
import type { AuthService } from './service.js';
import { AppError } from '../errors.js';

type AuthenticatedUser = Awaited<ReturnType<AuthService['authenticate']>>;
export function authenticatedUser(res: Response): AuthenticatedUser {
  const user = res.locals.user as AuthenticatedUser | undefined;
  if (!user) throw new AppError(401, 'UNAUTHORIZED');
  return user;
}
export function authenticate(auth: AuthService): RequestHandler {
  return async (req, res, next) => {
    res.locals.user = await auth.authenticate(req.get('authorization'));
    next();
  };
}
