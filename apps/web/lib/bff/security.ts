import { timingSafeEqual } from 'node:crypto';

export function csrfCookieName(secure: boolean) {
  return secure ? '__Host-doxai.csrf' : 'doxai.csrf';
}
export function validateMutation(
  request: Request,
  origin: string,
  secure: boolean,
) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return true;
  if (request.headers.get('origin') !== origin) return false;
  const site = request.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin') return false;
  const header = request.headers.get('x-csrf-token') ?? '';
  const cookie =
    (request.headers.get('cookie') ?? '')
      .split(';')
      .map((v) => v.trim())
      .find((v) => v.startsWith(`${csrfCookieName(secure)}=`))
      ?.split('=')[1] ?? '';
  if (!/^[a-f0-9]{64}$/.test(header) || !/^[a-f0-9]{64}$/.test(cookie))
    return false;
  return timingSafeEqual(Buffer.from(header), Buffer.from(cookie));
}
