import NextAuth, { type NextAuthConfig } from 'next-auth';
import Cognito from 'next-auth/providers/cognito';
import type { JWT } from 'next-auth/jwt';
import { z } from 'zod';
import { SESSION_MAX_AGE, type AuthEnvironment } from './config';
import {
  refreshProviderToken,
  revokeProviderToken,
  type ProviderToken,
} from './tokens';

const tokenSchema = z.object({
  sub: z.string().min(1),
  name: z.string().max(200),
  email: z.email(),
  accessToken: z.string().min(1).max(6000),
  refreshToken: z.string().min(1).max(6000),
  accessExpiresAt: z.number().finite(),
  sessionExpiresAt: z.number().finite(),
  authError: z.literal('REFRESH_UNAVAILABLE').optional(),
});
export function logoutUrl(config: AuthEnvironment) {
  const url = new URL('/logout', config.COGNITO_DOMAIN);
  url.search = new URLSearchParams({
    client_id: config.AUTH_COGNITO_ID,
    logout_uri: config.WEB_URL,
  }).toString();
  return url.toString();
}
export function buildAuthConfig(
  config: AuthEnvironment,
  options: {
    signingOut?: boolean;
    fetcher?: typeof fetch;
    onToken?: (token: ProviderToken | null) => void;
    onRevokeError?: () => void;
  } = {},
): NextAuthConfig {
  const fetcher = options.fetcher ?? fetch;
  return {
    secret: config.AUTH_SECRET,
    trustHost: true,
    basePath: '/api/auth',
    useSecureCookies: config.secure,
    session: { strategy: 'jwt', maxAge: SESSION_MAX_AGE },
    providers: [
      Cognito({
        clientId: config.AUTH_COGNITO_ID,
        clientSecret: config.AUTH_COGNITO_SECRET,
        issuer: config.AUTH_COGNITO_ISSUER,
        checks: ['pkce', 'state', 'nonce'],
        authorization: { params: { scope: 'openid email profile' } },
      }),
    ],
    logger: {
      error: () => {
        console.error('Authentication operation failed');
      },
      warn: () => {},
      debug: () => {},
    },
    callbacks: {
      async jwt({ token, account, profile }) {
        let current: ProviderToken | null;
        if (account) {
          const verified = z
            .object({
              sub: z.string().min(1),
              email: z.email(),
              email_verified: z.union([z.literal(true), z.literal('true')]),
              name: z.string().max(200).optional(),
            })
            .safeParse(profile);
          const now = Date.now();
          current =
            verified.success &&
            account.access_token &&
            account.refresh_token &&
            account.expires_at
              ? {
                  sub: verified.data.sub,
                  email: verified.data.email,
                  name: verified.data.name ?? 'DoxAI user',
                  accessToken: account.access_token,
                  refreshToken: account.refresh_token,
                  accessExpiresAt: account.expires_at * 1000,
                  sessionExpiresAt: now + SESSION_MAX_AGE * 1000,
                }
              : null;
        } else {
          const parsed = tokenSchema.safeParse(token);
          current = parsed.success
            ? await refreshProviderToken(parsed.data, config, fetcher)
            : null;
        }
        // Bound the encrypted/chunked cookie footprint, independent of provider token sizes.
        if (current && Buffer.byteLength(JSON.stringify(current)) > 7000)
          current = null;
        options.onToken?.(current);
        return current as JWT | null;
      },
      async session({ session, token }) {
        const parsed = tokenSchema.parse(token);
        return {
          user: { name: parsed.name, email: parsed.email },
          expires: new Date(
            Math.min(
              new Date(session.expires).getTime(),
              parsed.sessionExpiresAt,
            ),
          ).toISOString(),
          ...(parsed.authError ? { authError: parsed.authError } : {}),
        };
      },
      async redirect({ url }) {
        // Only an explicit sign-out POST may leave the application for Cognito logout.
        return options.signingOut && url === logoutUrl(config)
          ? url
          : config.WEB_URL;
      },
    },
    events: {
      async signOut(message) {
        if (!('token' in message)) return;
        const parsed = tokenSchema.safeParse(message.token);
        if (!parsed.success) return;
        try {
          await revokeProviderToken(parsed.data.refreshToken, config, fetcher);
        } catch {
          options.onRevokeError?.();
          console.error(
            'Provider revocation unavailable; local session cleared',
          );
        }
      },
    },
  };
}
export function createAuthRuntime(
  config: AuthEnvironment,
  options: Parameters<typeof buildAuthConfig>[1] = {},
) {
  return NextAuth(buildAuthConfig(config, options));
}
