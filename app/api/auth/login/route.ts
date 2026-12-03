import { NextRequest, NextResponse } from 'next/server';
import { callBackend, clientIp, sameOrigin, sessionCookie } from '../../../lib/backend';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return NextResponse.json({ message: 'Cross-origin sign-in denied' }, { status: 403 });
  const body = await request.json().catch(() => ({}));
  const { status, data } = await callBackend('admin/auth/login', {
    method: 'POST',
    body: { email: String(body.email || ''), password: String(body.password || '') },
    ip: clientIp(request),
    agent: request.headers.get('user-agent') || '',
  });
  if (status !== 200 || !data.token) {
    return NextResponse.json({ message: data.message || 'Sign-in failed.' }, { status: status === 200 ? 502 : status });
  }
  const response = NextResponse.json({ user: data.user, expires_at: data.expires_at });
  response.cookies.set(sessionCookie(data.token));
  return response;
}
