import { NextRequest, NextResponse } from 'next/server';
import { SESSION_COOKIE, callBackend, forgetSession, sameOrigin, sessionCookie } from '../../../lib/backend';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return NextResponse.json({ message: 'Cross-origin request denied' }, { status: 403 });
  const session = request.cookies.get(SESSION_COOKIE)?.value;
  if (session) {
    forgetSession(session);
    await callBackend('admin/auth/logout', { method: 'POST', session });
  }
  const response = NextResponse.json({ success: true });
  response.cookies.set(sessionCookie('', 0));
  return response;
}
