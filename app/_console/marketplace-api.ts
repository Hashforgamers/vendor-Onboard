/** Calls the marketplace backend through /api/marketplace (server-side, internal key). `setup` marks a missing backend link. */
export async function marketplaceRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/marketplace/${path}`, { ...init, cache: 'no-store' });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { message: text.slice(0, 300) }; }
  if (res.status === 401 && (data.code === 'signed_out' || data.code === 'session_expired')) {
    window.location.href = `/login?next=${encodeURIComponent(window.location.pathname + window.location.hash)}`;
  }
  if (!res.ok) {
    const message = res.status === 404 && !data.type ? 'The marketplace backend does not have this yet. Deploy hash-medusa first.' : String(data.message || data.error || `Request failed (${res.status})`);
    throw Object.assign(new Error(message), { setup: Boolean(data.setup_required) || res.status === 503 });
  }
  return data as T;
}

export const marketplacePost = <T = { result: { message?: string } }>(path: string, body: Record<string, unknown>) =>
  marketplaceRequest<T>(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** The FSSAI licence a partner uploaded last. It counts for listings once Hash approves it. */
export type PartnerLicence = { id: string; fssai_license: string; fssai_expiry: string; filename: string; status: 'pending' | 'approved' | 'rejected'; note: string; uploaded_at: string; reviewed_at?: string | null; reviewed_by?: string | null };

/** The partner list of an older backend has no effective terms; the plain commission is then right. */
export type Partner = {
  id: string;
  name: string;
  status: 'active' | 'suspended';
  commission_bps: number;
  effective_commission_bps?: number;
  terms_phase?: string;
  payment_mode: 'hash_collects' | 'vendor_direct';
  created_at: string;
  legal_name?: string | null;
  phone?: string | null;
  city?: string | null;
  owner_email?: string | null;
  members: number;
  bank_added: boolean;
  bank_verified: boolean;
  licence?: PartnerLicence | null;
  listings_approved: number;
  listings_pending: number;
  listings_rejected: number;
  paid_orders: number;
  net_captured_paise: number;
  business_details?: Record<string, string> | null;
};
