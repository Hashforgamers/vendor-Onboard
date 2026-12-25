'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ExternalLink, FileSignature, RefreshCcw, Search } from 'lucide-react';
import { useMember } from './ui';
import { ContractsPanel, TeamPanel, PartnerOption } from './partner-contracts';

// Live view of marketplace partners from the Medusa backend behind partners.hashforgamers.com.
// Data and actions go through /api/marketplace/partners (server-side, internal key).

export const PARTNER_CONSOLE_URL = (process.env.NEXT_PUBLIC_PARTNER_PORTAL_URL || 'https://partners.hashforgamers.com').replace(/\/$/, '');

type Partner = {
  id: string;
  name: string;
  status: 'active' | 'suspended';
  commission_bps: number;
  payment_mode: 'hash_collects' | 'vendor_direct';
  created_at: string;
  legal_name?: string | null;
  phone?: string | null;
  city?: string | null;
  owner_email?: string | null;
  members: number;
  bank_added: boolean;
  bank_verified: boolean;
  listings_approved: number;
  listings_pending: number;
  listings_rejected: number;
  paid_orders: number;
  net_captured_paise: number;
  business_details?: Record<string, string> | null;
};

async function call<T>(init?: RequestInit): Promise<T> {
  const res = await fetch('/api/marketplace/partners', { ...init, cache: 'no-store' });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { message: text.slice(0, 300) }; }
  if (!res.ok && res.status === 401 && (data.code === 'signed_out' || data.code === 'session_expired') && typeof window !== 'undefined') {
    window.location.href = `/login?next=${encodeURIComponent(window.location.pathname + window.location.hash)}`;
  }
  if (!res.ok) throw Object.assign(new Error(String(data.message || data.error || `Request failed (${res.status})`)), { setup: Boolean(data.setup_required) || res.status === 503 });
  return data as T;
}

const inr = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
const fssaiExpired = (day: string) => new Date(`${day}T23:59:59+05:30`) < new Date();
const modeLabel = (m: Partner['payment_mode']) => (m === 'hash_collects' ? 'Hash collects' : 'Partner direct');

type Tab = 'partners' | 'contracts' | 'team';
const CONTRACT_WRITERS = ['owner', 'admin', 'operations'];

export default function MarketplacePartners() {
  const { member } = useMember();
  const canWrite = Boolean(member && CONTRACT_WRITERS.includes(member.role));
  const [tab, setTab] = useState<Tab>(() => (typeof window !== 'undefined' && /contracts/.test(window.location.hash) ? 'contracts' : 'partners'));
  const [contractFor, setContractFor] = useState<PartnerOption | null>(null);
  const clearContractFor = useCallback(() => setContractFor(null), []);
  const [rows, setRows] = useState<Partner[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [setupNeeded, setSetupNeeded] = useState(false);
  const [message, setMessage] = useState('');
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { const data = await call<{ partners: Partner[] }>(); setRows(data.partners || []); setSetupNeeded(false); }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to load partners.'); setSetupNeeded(Boolean((e as { setup?: boolean }).setup)); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => [r.name, r.legal_name, r.owner_email, r.city, r.phone].some((v) => v?.toLowerCase().includes(q)));
  }, [rows, query]);

  const stats = useMemo(() => ({
    total: rows.length,
    active: rows.filter((r) => r.status === 'active').length,
    pending: rows.reduce((n, r) => n + r.listings_pending, 0),
    bank: rows.filter((r) => r.status === 'active' && !r.bank_verified).length,
  }), [rows]);

  const setStatus = async (row: Partner, status: Partner['status']) => {
    if (status === 'suspended' && !window.confirm(`Suspend ${row.name}? Their listings disappear from the storefront and they cannot use the partner console.`)) return;
    setBusyId(row.id); setError(''); setMessage('');
    try { await call({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'set_status', vendor_id: row.id, status }) }); setMessage(`${row.name} is now ${status}.`); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to update partner.'); }
    finally { setBusyId(''); }
  };


  return (
    <section className="page-stack">
      <div className="hero-row compact-hero">
        <div>
          <h1>Partners</h1>
          <p>Marketplace partners from <a href={PARTNER_CONSOLE_URL} target="_blank" rel="noreferrer">{PARTNER_CONSOLE_URL.replace(/^https?:\/\//, '')}</a>. Partners manage listings, orders and payouts there.</p>
        </div>
        <div className="inline-actions">
          <button onClick={() => void load()} disabled={loading}><RefreshCcw size={15} /> Refresh</button>
          <a className="partner-console-link" href={PARTNER_CONSOLE_URL} target="_blank" rel="noreferrer"><ExternalLink size={15} /> Open partner console</a>
        </div>
      </div>

      <div className="partner-tabs" role="tablist">
        {([['partners', 'Partners'], ['contracts', 'Contracts'], ['team', 'Hash team']] as Array<[Tab, string]>).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>

      {tab === 'contracts' ? <ContractsPanel partners={rows} prefill={contractFor} onPrefillUsed={clearContractFor} canWrite={canWrite} onPartnersChanged={load} /> : null}
      {tab === 'team' ? <TeamPanel canWrite={canWrite} /> : null}

      {tab === 'partners' ? <>
      {message ? <div className="action-notice good">{message}</div> : null}
      {error ? <div className="action-notice bad">{error}</div> : null}
      {setupNeeded ? <div className="action-notice">The live partner list needs the marketplace link set up once: add <code>MEDUSA_BACKEND_URL</code> and <code>MEDUSA_INTERNAL_API_KEY</code> to this Vercel project and <code>HASH_INTERNAL_API_KEY</code> (same value) to the marketplace backend on Render. Until then, use the partner console button above.</div> : null}

      <div className="partner-stats">
        <div><span>Partners</span><strong>{stats.total}</strong></div>
        <div><span>Active</span><strong>{stats.active}</strong></div>
        <a href="#products" className={stats.pending ? 'stat-link warn' : 'stat-link'}><span>Products awaiting review</span><strong>{stats.pending}</strong></a>
        <div><span>Active without verified bank</span><strong>{stats.bank}</strong></div>
      </div>

      <section className="e2e-card onboard-note">
        <div>
          <h3>Onboard a partner</h3>
          <p>New partners join the marketplace through a signed contract. Draft the contract in the Contracts tab; when the partner e-signs, their partner login is created from the contract terms and emailed to them with a link to the partner dashboard.</p>
        </div>
        {canWrite ? <button className="action-button primary compact" onClick={() => setTab('contracts')}><FileSignature size={15} /> Go to contracts</button> : null}
      </section>

      <div className="form-grid-compact partner-search"><label><span><Search size={13} /> Search partners</span><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, email or city" /></label></div>

      <div className="ops-table marketplace-partners-table">
        <div className="ops-head"><span>Partner</span><span>Status</span><span>Terms</span><span>Listings</span><span>Bank</span><span>Sales</span><span>Actions</span></div>
        {loading && !rows.length ? <div className="empty-state">Loading partners…</div> : null}
        {!loading && !filtered.length && !error ? <div className="empty-state">{rows.length ? 'No partners match.' : 'No partners yet. Partners appear here once their contract is signed.'}</div> : null}
        {filtered.map((row) => (
          <div className="ops-row" key={row.id}>
            <div><strong>{row.name}</strong><small>{row.owner_email || 'No owner login'}{row.city ? ` · ${row.city}` : ''}</small>{row.business_details?.fssai_expiry ? <small className={fssaiExpired(row.business_details.fssai_expiry) ? 'warn-text' : ''}>FSSAI licence {fssaiExpired(row.business_details.fssai_expiry) ? 'expired' : 'valid until'} {row.business_details.fssai_expiry}</small> : null}</div>
            <span className={`status-pill ${row.status === 'active' ? 'good' : 'bad'}`}>{row.status}</span>
            <span>{(row.commission_bps / 100).toFixed(row.commission_bps % 100 ? 2 : 0)}% · {modeLabel(row.payment_mode)}</span>
            <span>{row.listings_approved} live{row.listings_pending ? <> · <b className="warn-text">{row.listings_pending} to review</b></> : null}</span>
            <span className={`status-pill ${row.bank_verified ? 'good' : row.bank_added ? 'warn' : 'bad'}`}>{row.bank_verified ? 'Verified' : row.bank_added ? 'Unverified' : 'Missing'}</span>
            <span>{row.paid_orders} orders · {inr(row.net_captured_paise)}</span>
            <div className="inline-actions">
              {canWrite ? <button onClick={() => { setContractFor(row); setTab('contracts'); }} title="Draft a pilot agreement for this partner"><FileSignature size={14} /> Contract</button> : null}
              {row.status === 'active'
                ? <button className="danger" disabled={busyId === row.id} onClick={() => void setStatus(row, 'suspended')}>Suspend</button>
                : <button disabled={busyId === row.id} onClick={() => void setStatus(row, 'active')}>Activate</button>}
            </div>
          </div>
        ))}
      </div>
      <p className="muted-note">Product approvals are in Products. Bank verification, orders and payouts are handled in the partner console as a Hash super admin.</p>

      </> : null}
    </section>
  );
}
