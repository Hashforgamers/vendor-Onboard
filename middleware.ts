import { NextRequest, NextResponse } from 'next/server';

const SESSION_COOKIE = 'hfg_admin_session';
const PUBLIC_PATHS = ['/login', '/api/auth/'];

/** Everything except the sign-in page needs a session cookie. hfg-onboard checks the session itself. */
export function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (PUBLIC_PATHS.some((path) => pathname === path || pathname.startsWith(path))) return NextResponse.next();
  if (request.cookies.get(SESSION_COOKIE)?.value) return NextResponse.next();
  if (pathname.startsWith('/api/')) {
    return NextResponse.json({ code: 'signed_out', error: 'Sign in to the Hash console to continue.' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  }
  const url = request.nextUrl.clone();
  url.pathname = '/login';
  url.search = pathname === '/' ? '' : `?next=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(url);
}

export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|svg|jpg|woff2)$).*)'] };
