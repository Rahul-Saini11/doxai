import { NextResponse, type NextRequest } from 'next/server';
// Cutover cleanup only: never decrypt credentials, authenticate or forward API traffic.
export function proxy(request: NextRequest) {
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
  matcher: ['/', '/auth', '/dashboard', '/documents', '/chat/:path*'],
};
