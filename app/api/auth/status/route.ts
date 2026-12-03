import { NextResponse } from 'next/server';
import { callBackend } from '../../../lib/backend';

export const dynamic = 'force-dynamic';

/** Tells the sign-in page whether the first owner still has to be created. */
export async function GET() {
  const { status, data } = await callBackend('admin/auth/status');
  if (status !== 200) return NextResponse.json({ needs_bootstrap: false, message: data.message || 'Backend unavailable' }, { status });
  return NextResponse.json({ needs_bootstrap: Boolean(data.needs_bootstrap) });
}
