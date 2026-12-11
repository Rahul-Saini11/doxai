import { createAuthRuntime } from '../../../../lib/auth/runtime';
import { parseAuthEnv } from '../../../../lib/auth/config';
import {
  noStore,
  rejectOversizedCookies,
  trustedAuthRequest,
} from '../../../../lib/auth/request';

async function handle(request: Request) {
  const rejected = rejectOversizedCookies(request);
  if (rejected) return noStore(rejected);
  const config = parseAuthEnv(process.env);
  if (
    request.method === 'POST' &&
    request.headers.get('origin') !== config.WEB_URL
  )
    return noStore(
      Response.json({ error: { code: 'CSRF_REJECTED' } }, { status: 403 }),
    );
  try {
    const trusted = await trustedAuthRequest(request, config);
    const handler = createAuthRuntime(config, {
      signingOut:
        request.method === 'POST' &&
        trusted.nextUrl.pathname === '/api/auth/signout',
    }).handlers;
    return noStore(
      await (request.method === 'GET'
        ? handler.GET(trusted)
        : handler.POST(trusted)),
    );
  } catch (error) {
    if (error instanceof Error && error.message === 'BODY_TOO_LARGE')
      return noStore(
        Response.json(
          { error: { code: 'REQUEST_TOO_LARGE' } },
          { status: 413 },
        ),
      );
    return noStore(
      Response.json(
        { error: { code: 'AUTHENTICATION_UNAVAILABLE' } },
        { status: 503 },
      ),
    );
  }
}
export const GET = handle;
export const POST = handle;
