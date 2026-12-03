import { NextRequest, NextResponse } from 'next/server';
import { SESSION_COOKIE, callBackend, sessionCookie } from '../../../lib/backend';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const session = request.cookies.get(SESSION_COOKIE)?.value;
  if (!session) return NextResponse.json({ code: 'signed_out', message: 'Sign in to continue.' }, { status: 401 });
  const { status, data } = await callBackend('admin/auth/me', { session });
  if (status === 401) {
    const response = NextResponse.json({ code: 'session_expired', message: 'Your session has ended. Sign in again.' }, { status: 401 });
    response.cookies.set(sessionCookie('', 0));
    return response;
  }
  return NextResponse.json(data, { status });
}
