import { createHash, randomUUID } from 'node:crypto';
import type { PrismaClient } from '../../infrastructure/database/index.js';
import {
  isInvalidAccessToken,
  type VerifyAccessToken,
} from '../../infrastructure/cognito.js';
import type { ApiConfig } from '../../config/env.js';
import type { IdentityProvider } from './provider.js';
import type { AuthCookies } from './cookies.js';
import type { LoginContext, TokenEnvelope } from './validation.js';
import { AppError } from '../errors.js';
import { lockUser } from '../conversations/lifecycle.js';
export function createAuthService(
  db: PrismaClient,
  verify: VerifyAccessToken,
  provider: IdentityProvider,
  cookies: AuthCookies,
  config: ApiConfig,
) {
  const identityKey = (email: string) =>
    createHash('sha256')
      .update(config.COGNITO_USER_POOL_ID + '\0' + email)
      .digest('hex');
  async function verified(token: string) {
    try {
      return await verify(token);
    } catch (e) {
      throw new AppError(
        isInvalidAccessToken(e) ? 401 : 503,
        isInvalidAccessToken(e) ? 'ACCESS_EXPIRED' : 'VERIFICATION_UNAVAILABLE',
      );
    }
  }
  async function grant(context: LoginContext | null) {
    if (!context || context.expiresAt <= Date.now())
      throw new AppError(401, 'LOGIN_EXPIRED');
    const found = await db.authGrant.findFirst({
      where: {
        id: context.grantId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { cognitoSub: context.sub },
      },
      include: { user: true, identity: true },
    });
    if (found?.identity.resetPending)
      throw new AppError(503, 'AUTH_RECOVERY_IN_PROGRESS');
    if (!found || found.expiresAt.getTime() !== context.expiresAt)
      throw new AppError(401, 'LOGIN_EXPIRED');
    return found;
  }
  function match(context: LoginContext | null, token: TokenEnvelope | null) {
    if (
      !context ||
      !token ||
      token.grantId !== context.grantId ||
      token.sub !== context.sub ||
      token.expiresAt !== context.expiresAt
    )
      throw new AppError(401, 'LOGIN_EXPIRED');
    return token;
  }
  async function revoke(context: LoginContext | null) {
    if (context)
      await db.authGrant.updateMany({
        where: {
          id: context.grantId,
          user: { cognitoSub: context.sub },
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });
  }
  const profileView = (
    user: { id: string; name: string; email: string },
    context: LoginContext,
    exp: number,
  ) => ({
    user: { id: user.id, name: user.name, email: user.email },
    expires: new Date(context.expiresAt).toISOString(),
    accessExpiresAt: new Date(exp).toISOString(),
  });
  return {
    async register(email: string, password: string, name: string) {
      try {
        await provider.register(email, password, name);
      } catch (e) {
        if (!(e instanceof AppError && e.code === 'ACCOUNT_EXISTS')) throw e;
      }
    },
    verifyEmail: (email: string, code: string) => provider.verify(email, code),
    async resend(email: string) {
      try {
        await provider.resend(email);
      } catch (e) {
        if (!(
          e instanceof AppError &&
          ['INVALID_CREDENTIALS', 'AUTH_POLICY_REJECTED'].includes(e.code)
        ))
          throw e;
      }
    },
    async forgot(email: string) {
      try {
        await provider.forgot(email);
      } catch (e) {
        if (!(
          e instanceof AppError &&
          ['INVALID_CREDENTIALS', 'AUTH_POLICY_REJECTED'].includes(e.code)
        ))
          throw e;
      }
    },
    async authenticate(
      context: LoginContext | null,
      input: TokenEnvelope | null,
    ) {
      if (!input) throw new AppError(401, 'ACCESS_EXPIRED');
      const access = match(context, input);
      const found = await grant(context);
      const jwt = await verified(access.token);
      if (
        jwt.sub !== access.sub ||
        jwt.exp * 1000 <= Date.now() ||
        !access.tokenExpiresAt ||
        access.tokenExpiresAt !== jwt.exp * 1000
      )
        throw new AppError(401, 'UNAUTHORIZED');
      return {
        user: found.user,
        context: context!,
        accessExpiresAt: jwt.exp * 1000,
      };
    },
    async login(
      email: string,
      password: string,
      previous: LoginContext | null,
    ) {
      const key = identityKey(email);
      const prior = await db.authIdentityFence.findUnique({ where: { key } });
      if (
        prior?.resetPending &&
        Date.now() - prior.updatedAt.getTime() <
          config.AUTH_PROVIDER_TIMEOUT_MS + 30000
      )
        throw new AppError(409, 'AUTH_RECOVERY_IN_PROGRESS');
      const fence = await db.authIdentityFence.upsert({
        where: { key },
        create: { key },
        update: { updatedAt: new Date() },
      });
      if (
        fence.resetPending &&
        (!prior?.resetPending || fence.generation !== prior.generation)
      )
        throw new AppError(409, 'AUTH_RECOVERY_IN_PROGRESS');
      const result = await provider.login(email, password);
      if (
        result.ChallengeName ||
        !result.AuthenticationResult?.AccessToken ||
        !result.AuthenticationResult.RefreshToken
      )
        throw new AppError(409, 'AUTH_CHALLENGE_UNSUPPORTED');
      const access = result.AuthenticationResult.AccessToken;
      const refresh = result.AuthenticationResult.RefreshToken;
      const jwt = await verified(access);
      const profile = await provider.profile(access);
      const attributes = new Map(
        profile.UserAttributes?.map((a) => [a.Name, a.Value]),
      );
      if (
        attributes.get('sub') !== jwt.sub ||
        attributes.get('email_verified') !== 'true' ||
        attributes.get('email')?.toLowerCase() !== email
      )
        throw new AppError(401, 'UNVERIFIED_IDENTITY');
      const now = Date.now();
      const context = {
        grantId: randomUUID(),
        sub: jwt.sub,
        expiresAt:
          now +
          Math.min(
            config.AUTH_LOGIN_MAX_AGE_SECONDS,
            config.AUTH_REFRESH_MAX_AGE_SECONDS,
          ) *
            1000,
      };
      const values = cookies.prepare(context, access, refresh, jwt.exp * 1000);
      const user = await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT key FROM "AuthIdentityFence" WHERE key=${key} FOR UPDATE`;
        const current = await tx.authIdentityFence.findUniqueOrThrow({
          where: { key },
        });
        if (current.generation !== fence.generation)
          throw new AppError(409, 'CREDENTIALS_CHANGED');
        const u = await tx.user.upsert({
          where: { cognitoSub: jwt.sub },
          create: {
            cognitoSub: jwt.sub,
            email,
            name: attributes.get('name')?.slice(0, 200) || 'DoxAI user',
          },
          update: {
            email,
            name: attributes.get('name')?.slice(0, 200) || 'DoxAI user',
          },
        });
        await lockUser(tx, u.id);
        if (current.resetPending) {
          if (
            Date.now() - current.updatedAt.getTime() <
              config.AUTH_PROVIDER_TIMEOUT_MS + 30000 &&
            !prior?.resetPending
          )
            throw new AppError(409, 'AUTH_RECOVERY_IN_PROGRESS');
          await tx.authGrant.updateMany({
            where: { identityKey: key, revokedAt: null },
            data: { revokedAt: new Date() },
          });
          await tx.authIdentityFence.update({
            where: { key },
            data: { resetPending: false },
          });
        }
        if (previous)
          await tx.authGrant.updateMany({
            where: {
              id: previous.grantId,
              user: { cognitoSub: previous.sub },
              revokedAt: null,
            },
            data: { revokedAt: new Date() },
          });
        if (
          (await tx.authGrant.count({
            where: {
              userId: u.id,
              revokedAt: null,
              expiresAt: { gt: new Date() },
            },
          })) >= config.AUTH_MAX_LOGINS_PER_USER
        )
          throw new AppError(429, 'LOGIN_LIMIT');
        await tx.authGrant.create({
          data: {
            id: context.grantId,
            userId: u.id,
            identityKey: key,
            expiresAt: new Date(context.expiresAt),
          },
        });
        return u;
      });
      return {
        values,
        context,
        accessExpiresAt: jwt.exp * 1000,
        profile: profileView(user, context, jwt.exp * 1000),
      };
    },
    async refresh(context: LoginContext | null, input: TokenEnvelope | null) {
      const refresh = match(context, input);
      const found = await grant(context);
      const result = await provider.refresh(refresh.token);
      if (
        !result.AuthenticationResult?.AccessToken ||
        (result.AuthenticationResult.RefreshToken &&
          result.AuthenticationResult.RefreshToken !== refresh.token)
      )
        throw new AppError(503, 'AUTH_PROVIDER_CONFIGURATION');
      const access = result.AuthenticationResult.AccessToken;
      const jwt = await verified(access);
      if (jwt.sub !== refresh.sub) throw new AppError(401, 'UNAUTHORIZED');
      const values = cookies.prepare(
        context!,
        access,
        refresh.token,
        jwt.exp * 1000,
      );
      await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT key FROM "AuthIdentityFence" WHERE key=${found.identityKey} FOR UPDATE`;
        const identity = await tx.authIdentityFence.findUniqueOrThrow({
          where: { key: found.identityKey },
        });
        if (
          identity.resetPending ||
          identity.generation !== found.identity.generation
        )
          throw new AppError(401, 'LOGIN_EXPIRED');
        await tx.$queryRaw`SELECT id FROM "AuthGrant" WHERE id=${found.id}::uuid FOR UPDATE`;
        const current = await tx.authGrant.findUnique({
          where: { id: found.id },
        });
        if (
          !current ||
          current.revokedAt ||
          current.expiresAt.getTime() <= Date.now()
        )
          throw new AppError(401, 'LOGIN_EXPIRED');
      });
      return {
        values,
        context: context!,
        accessExpiresAt: jwt.exp * 1000,
        profile: profileView(found.user, context!, jwt.exp * 1000),
      };
    },
    revoke,
    async logout(context: LoginContext | null, input: TokenEnvelope | null) {
      let recorded = true;
      try {
        await revoke(context);
      } catch {
        recorded = false;
      }
      let providerRevocation = 'not-needed';
      if (
        context &&
        input &&
        input.grantId === context.grantId &&
        input.sub === context.sub
      ) {
        try {
          await provider.revoke(input.token);
          providerRevocation = 'complete';
        } catch {
          providerRevocation = 'unavailable';
        }
      }
      if (!recorded) throw new AppError(503, 'LOGOUT_REVOCATION_UNAVAILABLE');
      return { signedOut: true, providerRevocation };
    },
    profileView,
    async reset(email: string, code: string, password: string) {
      const key = identityKey(email);
      const started = await db.authIdentityFence.upsert({
        where: { key },
        create: { key, generation: 1, resetPending: true },
        update: { generation: { increment: 1 }, resetPending: true },
      });
      try {
        await provider.reset(email, code, password);
      } catch (error) {
        if (error instanceof AppError && error.status < 500)
          await db.authIdentityFence.updateMany({
            where: { key, generation: started.generation },
            data: { resetPending: false },
          });
        throw error;
      }
      await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT key FROM "AuthIdentityFence" WHERE key=${key} FOR UPDATE`;
        const current = await tx.authIdentityFence.findUniqueOrThrow({
          where: { key },
        });
        await tx.authIdentityFence.update({
          where: { key },
          data: {
            generation: { increment: 1 },
            resetPending:
              current.generation !== started.generation && current.resetPending,
          },
        });
        await tx.authGrant.updateMany({
          where: { identityKey: key, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      });
    },
  };
}
export type AuthService = ReturnType<typeof createAuthService>;
