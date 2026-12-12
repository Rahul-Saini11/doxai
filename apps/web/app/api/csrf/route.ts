import { randomBytes } from 'node:crypto';
import { parseAuthEnv } from '../../../lib/auth/config';
import { csrfCookieName } from '../../../lib/bff/security';
import { noStore } from '../../../lib/auth/request';

export function GET(request: Request) {
  const config = parseAuthEnv(process.env);
  const origin = request.headers.get('origin');
  if (
    (origin && origin !== config.WEB_URL) ||
    request.headers.get('sec-fetch-site') === 'cross-site'
  )
    return noStore(new Response(null, { status: 403 }));
  const name = csrfCookieName(config.secure);
  const existing = (request.headers.get('cookie') ?? '')
    .split(';')
    .map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith(`${name}=`))
    ?.slice(name.length + 1);
  if (existing && /^[a-f0-9]{64}$/.test(existing))
    return noStore(Response.json({ csrfToken: existing }));
  const token = randomBytes(32).toString('hex');
  const response = Response.json({ csrfToken: token });
  response.headers.append(
    'Set-Cookie',
    `${csrfCookieName(config.secure)}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=3600${config.secure ? '; Secure' : ''}`,
  );
  return noStore(response);
}
