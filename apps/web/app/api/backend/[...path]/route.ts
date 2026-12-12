import { proxyBackend } from '../../../../lib/bff/proxy';
import { parseAuthEnv } from '../../../../lib/auth/config';
import { parseWebEnv } from '../../../../lib/env';

async function handle(
  request: Request,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  return proxyBackend(
    request,
    path,
    parseAuthEnv(process.env),
    parseWebEnv(process.env).API_URL,
  );
}
export const GET = handle;
export const POST = handle;
export const DELETE = handle;
export const PUT = handle;
export const PATCH = handle;

export const maxDuration = 60;
