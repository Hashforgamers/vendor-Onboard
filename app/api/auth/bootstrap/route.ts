import { NextRequest, NextResponse } from 'next/server';
import { authorizedAdmin } from '../../../lib/admin-auth';
import { callBackend, clientIp, sameOrigin, sessionCookie } from '../../../lib/backend';

export const dynamic = 'force-dynamic';

/**
 * Creates the first owner account. Only works while no team member exists, and only
 * with the old shared console login (SUPER_ADMIN_DASHBOARD_USERNAME / PASSWORD).
 */
export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return NextResponse.json({ message: 'Cross-origin request denied' }, { status: 403 });
  const body = await request.json().catch(() => ({}));
  let header = '';
  try { header = 'Basic ' + btoa(`${String(body.setup_username || '')}:${String(body.setup_password || '')}`); } catch { header = ''; }
  if (!(await authorizedAdmin(header))) {
    return NextResponse.json({ message: 'The setup username or password is wrong. Use the shared console login from this deployment.' }, { status: 401 });
  }
  const { status, data } = await callBackend('admin/auth/bootstrap', {
    method: 'POST',
    body: { email: String(body.email || ''), name: String(body.name || ''), password: String(body.password || '') },
    ip: clientIp(request),
  });
  if (status !== 201 || !data.token) return NextResponse.json({ message: data.message || 'Setup failed.' }, { status: status === 201 ? 502 : status });
  const response = NextResponse.json({ user: data.user }, { status: 201 });
  response.cookies.set(sessionCookie(data.token));
  return response;
}
