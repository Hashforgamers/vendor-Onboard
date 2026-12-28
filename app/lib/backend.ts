/** Server-only helpers for talking to hfg-onboard. Never import this from a client component. */
export const SESSION_COOKIE = 'hfg_admin_session';
export const SESSION_MAX_AGE = 12 * 60 * 60;

export function backendBase(): string {
  return (process.env.ONBOARD_BACKEND_URL || process.env.NEXT_PUBLIC_ONBOARD_BACKEND_URL || 'https://hfg-onboard.onrender.com').replace(/\/$/, '');
}

export type Member = {
  id: number;
  email: string;
  name: string;
  role: 'owner' | 'admin' | 'operations' | 'finance' | 'viewer';
  role_label: string;
  permissions: string[];
  must_change_password: boolean;
  /** null or missing: every vertical (see app/lib/areas.ts). */
  areas?: string[] | null;
};

/** Calls an /api/admin route with the server-only key and, when given, the member's session. */
export async function callBackend(path: string, init: { method?: string; body?: unknown; session?: string; ip?: string; agent?: string } = {}) {
  const key = process.env.SUPER_ADMIN_API_KEY;
  if (!key) return { status: 503, data: { success: false, message: 'Set SUPER_ADMIN_API_KEY in this deployment to the same value as hfg-onboard.' } };
  const headers = new Headers({ accept: 'application/json', 'x-admin-key': key });
  if (init.session) headers.set('x-admin-session', init.session);
  if (init.ip) headers.set('x-admin-client-ip', init.ip);
  if (init.agent) headers.set('x-admin-client-agent', init.agent.slice(0, 300));
  if (init.body !== undefined) headers.set('content-type', 'application/json');
  try {
    const response = await fetch(`${backendBase()}/api/${path.replace(/^\//, '')}`, {
      method: init.method || 'GET', headers, cache: 'no-store',
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    const text = await response.text();
    let data: any = {};
    try { data = text ? JSON.parse(text) : {}; } catch { data = { message: text.slice(0, 300) }; }
    return { status: response.status, data };
  } catch (error) {
    return { status: 502, data: { success: false, message: 'The Hash backend is not reachable. Try again in a minute.', details: error instanceof Error ? error.message : '' } };
  }
}

// Short cache so non-/admin requests don't check the session on every call.
const memberCache = new Map<string, { member: Member; until: number }>();

export async function memberForSession(session: string | undefined): Promise<Member | null> {
  if (!session) return null;
  const cached = memberCache.get(session);
  if (cached && cached.until > Date.now()) return cached.member;
  const { status, data } = await callBackend('admin/auth/me', { session });
  if (status !== 200 || !data?.user) {
    memberCache.delete(session);
    return null;
  }
  if (memberCache.size > 500) memberCache.clear();
  memberCache.set(session, { member: data.user, until: Date.now() + 60_000 });
  return data.user;
}

export function forgetSession(session: string | undefined) {
  if (session) memberCache.delete(session);
}

export function clientIp(request: Request): string {
  return (request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || '').split(',')[0].trim();
}

export function sessionCookie(value: string, maxAge = SESSION_MAX_AGE) {
  return {
    name: SESSION_COOKIE,
    value,
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict' as const,
    path: '/',
    maxAge,
  };
}

/** Writes from another site are refused (cookies alone must not authorise a change). */
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  return !origin || origin === new URL(request.url).origin;
}
