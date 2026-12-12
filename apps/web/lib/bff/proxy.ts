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
const reads = new RegExp(
  `^(auth/me|documents|documents/${uuid}(/(file|status|versions))?|uploads/${uuid}|conversations|conversations/${uuid}/messages|citations/${uuid})$`,
);
const writes = new RegExp(
  `^(documents|documents/${uuid}/(versions|retry)|uploads/${uuid}/complete|conversations|conversations/${uuid}/messages)$`,
);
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
  const incoming = new URL(request.url);
  const messagePath = new RegExp(`^conversations/${uuid}/messages$`);
  const queryAllowed =
    request.method === 'GET' &&
    messagePath.test(route) &&
    [...incoming.searchParams.keys()].every((key) => key === 'before') &&
    incoming.searchParams.getAll('before').length === 1 &&
    new RegExp(`^${uuid}$`).test(incoming.searchParams.get('before') ?? '');
  const deletion =
    request.method === 'DELETE' &&
    new RegExp(`^conversations/${uuid}$`).test(route);
  if (
    !(
      (request.method === 'GET' && reads.test(route)) ||
      (request.method === 'POST' && writes.test(route)) ||
      deletion
    ) ||
    (incoming.search && !queryAllowed)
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
      let body: string | undefined;
      if (request.method === 'POST' || request.method === 'DELETE') {
        if (
          !request.headers
            .get('content-type')
            ?.split(';')[0]
            ?.trim()
            .match(/^application\/json$/i)
        )
          return noStore(
            copySessionCookies(
              session,
              Response.json(
                { error: { code: 'JSON_REQUIRED' } },
                { status: 415 },
              ),
            ),
          );
        try {
          body = await boundedBody(request);
        } catch {
          return noStore(
            copySessionCookies(
              session,
              Response.json(
                { error: { code: 'REQUEST_TOO_LARGE' } },
                { status: 413 },
              ),
            ),
          );
        }
      }
      const upstreamUrl = new URL(`/api/v1/${route}`, apiUrl);
      if (queryAllowed) upstreamUrl.search = incoming.search;
      const upstream = await fetcher(upstreamUrl, {
        method: request.method,
        ...(body !== undefined ? { body } : {}),
        headers: {
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          Authorization: `Bearer ${resolved.accessToken}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.any([
          request.signal,
          AbortSignal.timeout(
            request.method === 'POST' && messagePath.test(route)
              ? 55000
              : 20000,
          ),
        ]),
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
