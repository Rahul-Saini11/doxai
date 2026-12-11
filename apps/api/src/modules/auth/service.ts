import type { PrismaClient } from '../../infrastructure/database/index.js';
import {
  isInvalidAccessToken,
  type VerifyAccessToken,
} from '../../infrastructure/cognito.js';
import { parseBearerToken, parseVerifiedProfile } from './validation.js';
import { AppError } from '../errors.js';

export function createAuthService(
  db: PrismaClient,
  verify: VerifyAccessToken,
  domain: string,
  fetcher: typeof fetch = fetch,
) {
  return {
    async authenticate(header: string | undefined) {
      const token = parseBearerToken(header);
      let identity: { sub: string };
      try {
        identity = await verify(token);
      } catch (error) {
        if (isInvalidAccessToken(error))
          throw new AppError(401, 'UNAUTHORIZED');
        throw new AppError(503, 'VERIFICATION_UNAVAILABLE');
      }
      const existing = await db.user.findUnique({
        where: { cognitoSub: identity.sub },
      });
      if (existing) return existing;
      let profile: ReturnType<typeof parseVerifiedProfile>;
      try {
        const response = await fetcher(`${domain}/oauth2/userInfo`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(2000),
          redirect: 'error',
        });
        if (!response.ok) throw new Error('Identity unavailable');
        profile = parseVerifiedProfile(await response.json());
      } catch {
        throw new AppError(503, 'IDENTITY_UNAVAILABLE');
      }
      if (profile.sub !== identity.sub) throw new AppError(401, 'UNAUTHORIZED');
      return db.user.upsert({
        where: { cognitoSub: identity.sub },
        update: {},
        create: {
          cognitoSub: identity.sub,
          email: profile.email,
          name: profile.name ?? 'DoxAI user',
        },
      });
    },
  };
}
export type AuthService = ReturnType<typeof createAuthService>;
