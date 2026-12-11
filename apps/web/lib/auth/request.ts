import { NextRequest } from 'next/server';
import type { AuthEnvironment } from './config';
import { MAX_COOKIE_BYTES } from './config';

export function rejectOversizedCookies(request: Request): Response | null {
  return Buffer.byteLength(request.headers.get('cookie') ?? '') >
    MAX_COOKIE_BYTES
    ? Response.json({ error: { code: 'HEADERS_TOO_LARGE' } }, { status: 431 })
    : null;
}
export async function boundedBody(
  request: Pick<Request, 'body'>,
  limit = 16384,
): Promise<string> {
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > limit) throw new Error('BODY_TOO_LARGE');
      chunks.push(next.value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return Buffer.concat(chunks).toString('utf8');
}
export async function trustedAuthRequest(
  request: Request,
  config: AuthEnvironment,
  actionPath?: string,
) {
  const incoming = new URL(request.url);
  const url = new URL(
    actionPath ?? `${incoming.pathname}${incoming.search}`,
    config.WEB_URL,
  );
  if (
    url.pathname === '/api/auth/signin' ||
    url.pathname.startsWith('/api/auth/signin/')
  ) {
    url.searchParams.set('callbackUrl', config.WEB_URL);
  }
  if (url.pathname === '/api/auth/signout') {
    const logout = new URL('/logout', config.COGNITO_DOMAIN);
    logout.search = new URLSearchParams({
      client_id: config.AUTH_COGNITO_ID,
      logout_uri: config.WEB_URL,
    }).toString();
    url.searchParams.set('callbackUrl', logout.toString());
  }
  const headers = new Headers();
  for (const key of ['cookie', 'content-type', 'x-auth-return-redirect']) {
    const value = request.headers.get(key);
    if (value) headers.set(key, value);
  }
  headers.set('host', new URL(config.WEB_URL).host);
  return new NextRequest(url, {
    method: actionPath ? 'GET' : request.method,
    headers,
    ...(!actionPath && request.method !== 'GET'
      ? { body: await boundedBody(request) }
      : {}),
  });
}
export function noStore(response: Response) {
  response.headers.set('Cache-Control', 'private, no-store');
  response.headers.set('Referrer-Policy', 'no-referrer');
  return response;
}
export function copySessionCookies(from: Response, to: Response) {
  for (const cookie of from.headers.getSetCookie())
    to.headers.append('Set-Cookie', cookie);
  return to;
}
