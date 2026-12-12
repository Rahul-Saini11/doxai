import type { RequestHandler } from 'express';
import type { AuthService } from './service.js';
import type { AuthCookies } from './cookies.js';
import type { createCsrf } from './csrf.js';
import { AppError } from '../errors.js';
import type { Credentials } from './validation.js';
export function createAuthHandlers(
  auth: AuthService,
  cookies: AuthCookies,
  csrf: ReturnType<typeof createCsrf>,
) {
  const input = (res: Parameters<RequestHandler>[1]) =>
    res.locals.authInput as Credentials & { name: string; code: string };
  const register: RequestHandler = async (_req, res) => {
    const body = input(res);
    await auth.register(body.email, body.password, body.name);
    res.status(202).json({ status: 'VERIFICATION_REQUIRED' });
  };
  const verify: RequestHandler = async (_req, res) => {
    const body = input(res);
    await auth.verifyEmail(body.email, body.code);
    res.json({ status: 'VERIFIED' });
  };
  const resend: RequestHandler = async (_req, res) => {
    await auth.resend(input(res).email);
    res.status(202).json({ status: 'CODE_REQUESTED' });
  };
  const login: RequestHandler = async (req, res) => {
    const body = input(res);
    const result = await auth.login(
      body.email,
      body.password,
      cookies.context(req),
    );
    cookies.issue(
      res,
      result.values,
      result.context.expiresAt,
      result.accessExpiresAt,
    );
    res.json(result.profile);
  };
  const refresh: RequestHandler = async (req, res) => {
    const context = cookies.context(req);
    try {
      const result = await auth.refresh(context, cookies.token(req, 'refresh'));
      cookies.issue(
        res,
        result.values,
        result.context.expiresAt,
        result.accessExpiresAt,
      );
      res.json(result.profile);
    } catch (e) {
      if (e instanceof AppError && e.status === 401) {
        cookies.clear(res);
        await auth.revoke(context);
      }
      throw e;
    }
  };
  const clearLogout: RequestHandler = async (req, res) => {
    const context = cookies.context(req);
    const refresh = cookies.token(req, 'refresh');
    cookies.clear(res);
    try {
      res.json(await auth.logout(context, refresh));
    } catch {
      res.status(503).json({
        error: { code: 'LOGOUT_REVOCATION_UNAVAILABLE' },
        signedOut: true,
      });
    }
  };
  const me: RequestHandler = (_req, res) => {
    const value = res.locals.authentication as Awaited<
      ReturnType<AuthService['authenticate']>
    >;
    res.json(
      auth.profileView(value.user, value.context, value.accessExpiresAt),
    );
  };
  const bootstrap: RequestHandler = (req, res) => {
    res.json(csrf.bootstrap(req, res));
  };
  const forgot: RequestHandler = async (_req, res) => {
    await auth.forgot(input(res).email);
    res.status(202).json({ status: 'CODE_REQUESTED' });
  };
  const reset: RequestHandler = async (_req, res) => {
    const body = input(res);
    await auth.reset(body.email, body.code, body.password);
    cookies.clear(res);
    res.json({ status: 'PASSWORD_RESET' });
  };
  return {
    register,
    verify,
    resend,
    login,
    refresh,
    logout: clearLogout,
    me,
    bootstrap,
    forgot,
    reset,
  };
}
