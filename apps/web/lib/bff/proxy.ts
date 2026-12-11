import type { AuthEnvironment } from '../auth/config';
import { createAuthRuntime } from '../auth/runtime';
import type { ProviderToken } from '../auth/tokens';
import {
  boundedBody,
  copySessionCookies,
  noStore,
  rejectOversizedCookies,
  trustedAuthRequest,
} from '../auth/request';
import { validateMutation } from './security';

const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const allowed = new RegExp(`^(auth/me|documents|documents/${uuid}(/file)?)$`);
export async function proxyBackend(
  request: Request,
  path: string[],
  config: AuthEnvironment,
  apiUrl: string,
  fetcher: typeof fetch = fetch,
) {
  const oversized = rejectOversizedCookies(request);
  if (oversized) return noStore(oversized);
  if (!validateMutation(request, config.WEB_URL, config.secure))
    return noStore(
      Response.json({ error: { code: 'CSRF_REJECTED' } }, { status: 403 }),
    );
  const route = path.join('/');
  if (
    request.method !== 'GET' ||
    !allowed.test(route) ||
    new URL(request.url).search
  )
    return noStore(
      Response.json({ error: { code: 'NOT_FOUND' } }, { status: 404 }),
    );
  let token: ProviderToken | null = null;
  const runtime = createAuthRuntime(config, {
    fetcher,
    onToken: (value) => {
      token = value;
    },
  });
  const session = await runtime.handlers.GET(
    await trustedAuthRequest(request, config, '/api/auth/session'),
  );
  // Capture only inside this request's JWT callback. Never add provider tokens to session JSON.
  const publicSession: unknown = await session.json();
  const sessionValid =
    typeof publicSession === 'object' &&
    publicSession !== null &&
    'user' in publicSession;
  const resolved = token as ProviderToken | null;
  let response: Response;
  if (!session.ok || !sessionValid || !resolved)
    response = Response.json(
      { error: { code: 'UNAUTHORIZED' } },
      { status: 401 },
    );
  else if (resolved.authError || resolved.accessExpiresAt <= Date.now())
    response = Response.json(
      { error: { code: 'AUTHENTICATION_UNAVAILABLE' } },
      { status: 503 },
    );
  else {
    try {
      const upstream = await fetcher(new URL(`/api/v1/${route}`, apiUrl), {
        headers: {
          Authorization: `Bearer ${resolved.accessToken}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(10000),
        cache: 'no-store',
        redirect: 'error',
      });
      const text = await boundedBody(upstream, 131072);
      if (
        Buffer.byteLength(text) > 131072 ||
        !upstream.headers.get('content-type')?.includes('application/json')
      )
        throw new Error('Invalid API response');
      response = new Response(text, {
        status: upstream.status,
        headers: { 'Content-Type': 'application/json' },
      });
    } catch {
      response = Response.json(
        { error: { code: 'API_UNAVAILABLE' } },
        { status: 503 },
      );
    }
  }
  return noStore(copySessionCookies(session, response));
}
