import { NextResponse, type NextRequest } from 'next/server';
// Transport filtering only: Express owns authentication and cookie encryption.
export function proxy(request: NextRequest) {
  if (
    request.nextUrl.pathname === '/api/v1' ||
    request.nextUrl.pathname.startsWith('/api/v1/')
  ) {
    const headers = new Headers(request.headers);
    const incoming = headers.get('cookie') ?? '';
    if (Buffer.byteLength(incoming) > 14000)
      return NextResponse.json(
        { error: { code: 'COOKIES_TOO_LARGE' } },
        { status: 431, headers: { 'Cache-Control': 'private, no-store' } },
      );
    // Do not send unrelated Vercel/platform cookies to the EC2 upstream.
    const cookies = incoming
      .split(';')
      .filter((part) =>
        /^(?:__Host-doxai_(?:access|context|csrf)|__Secure-doxai_refresh|doxai_(?:access|refresh|context|csrf))=/.test(
          part.trim(),
        ),
      )
      .join(';');
    if (cookies) headers.set('cookie', cookies);
    else headers.delete('cookie');
    headers.delete('authorization');
    return NextResponse.next({ request: { headers } });
  }
  const response = NextResponse.next();
  const header = request.headers.get('cookie') ?? '';
  if (header.length <= 16000)
    for (const part of header.split(';').slice(0, 40)) {
      const name = part.slice(0, part.indexOf('=')).trim();
      if (
        /^(?:(?:__Secure-|__Host-)?authjs\.[a-zA-Z0-9_.-]{1,80}|(?:__Host-)?doxai-csrf)$/.test(
          name,
        )
      )
        response.cookies.set(name, '', {
          path: '/',
          maxAge: 0,
          httpOnly: true,
          secure: name.startsWith('__'),
          sameSite: 'lax',
        });
    }
  return response;
}
export const config = {
  matcher: [
    '/',
    '/auth',
    '/dashboard',
    '/documents',
    '/chat/:path*',
    '/api/v1/:path*',
  ],
};
