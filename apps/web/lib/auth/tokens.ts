import { z } from 'zod';
import type { AuthEnvironment } from './config';

export interface ProviderToken {
  sub: string;
  name: string;
  email: string;
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: number;
  sessionExpiresAt: number;
  authError?: 'REFRESH_UNAVAILABLE' | undefined;
}
const responseSchema = z.object({
  access_token: z.string().min(1).max(6000),
  expires_in: z.number().int().min(1).max(86400),
  refresh_token: z.string().min(1).max(6000).optional(),
  token_type: z.string().regex(/^Bearer$/i),
});
export async function refreshProviderToken(
  token: ProviderToken,
  config: AuthEnvironment,
  fetcher: typeof fetch = fetch,
  now = Date.now(),
): Promise<ProviderToken | null> {
  if (token.sessionExpiresAt <= now) return null;
  if (token.accessExpiresAt > now + 60000) return token;
  try {
    const response = await fetcher(`${config.COGNITO_DOMAIN}/oauth2/token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization: `Basic ${Buffer.from(`${config.AUTH_COGNITO_ID}:${config.AUTH_COGNITO_SECRET}`).toString('base64')}`,
      },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: token.refreshToken,
      }),
      signal: AbortSignal.timeout(3000),
      redirect: 'error',
      cache: 'no-store',
    });
    if (response.status === 400) {
      const body: unknown = await response.json();
      if (
        z.object({ error: z.literal('invalid_grant') }).safeParse(body).success
      )
        return null;
    }
    if (!response.ok) throw new Error('Refresh unavailable');
    const data = responseSchema.parse(await response.json());
    return {
      sub: token.sub,
      name: token.name,
      email: token.email,
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? token.refreshToken,
      accessExpiresAt: now + data.expires_in * 1000,
      sessionExpiresAt: token.sessionExpiresAt,
    };
  } catch {
    return { ...token, authError: 'REFRESH_UNAVAILABLE' };
  }
}
export async function revokeProviderToken(
  refreshToken: string,
  config: AuthEnvironment,
  fetcher: typeof fetch = fetch,
) {
  const response = await fetcher(`${config.COGNITO_DOMAIN}/oauth2/revoke`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Basic ${Buffer.from(`${config.AUTH_COGNITO_ID}:${config.AUTH_COGNITO_SECRET}`).toString('base64')}`,
    },
    body: new URLSearchParams({
      token: refreshToken,
      client_id: config.AUTH_COGNITO_ID,
    }),
    signal: AbortSignal.timeout(3000),
    redirect: 'error',
    cache: 'no-store',
  });
  if (!response.ok) throw new Error('REVOCATION_UNAVAILABLE');
}
