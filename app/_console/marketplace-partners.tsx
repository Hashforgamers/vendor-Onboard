'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { FileSignature, RefreshCcw } from 'lucide-react';
import { marketplaceRequest, type Partner } from './marketplace-api';
import { PartnerDrawer } from './partner-drawer';
import { licenceState, modeLabel, percent } from './partner-terms';
import { EmptyState, Notice, PageHeader, Pill, SearchField, SkeletonRows, Tabs, useMember } from './ui';
import { ContractsPanel, TeamPanel, PartnerOption } from './partner-contracts';

// Live view of marketplace partners from the Medusa backend behind partners.hashforgamers.com.
// Data and actions go through /api/marketplace/partners (server-side, internal key).

export const PARTNER_CONSOLE_URL = (process.env.NEXT_PUBLIC_PARTNER_PORTAL_URL || 'https://partners.hashforgamers.com').replace(/\/$/, '');

const inr = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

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
  const [openId, setOpenId] = useState('');
  const closeDrawer = useCallback(() => setOpenId(''), []);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { const data = await marketplaceRequest<{ partners: Partner[] }>('partners'); setRows(data.partners || []); setSetupNeeded(false); }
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
    active: rows.filter((r) => r.status === 'active').length,
    bank: rows.filter((r) => r.status === 'active' && !r.bank_verified).length,
    licence: rows.filter((r) => r.status === 'active' && licenceState(r.business_details?.fssai_expiry)).length,
  }), [rows]);

  const opened = rows.find((r) => r.id === openId);

  return (
    <div className="cx-stack">
      <PageHeader title="Partners" actions={<>
        <button className="cx-button ghost" onClick={() => void load()} disabled={loading}><RefreshCcw size={15} className={loading ? 'spin' : ''} /> Refresh</button>
        {canWrite && tab === 'partners' ? <button className="cx-button primary" onClick={() => setTab('contracts')} title="Partners join with a signed contract. Their login is made from it."><FileSignature size={15} /> Add partner</button> : null}
      </>} />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'partners', label: 'Partners' }, { id: 'contracts', label: 'Contracts' }, { id: 'team', label: 'Hash team' }]} />

      {tab === 'contracts' ? <ContractsPanel partners={rows} prefill={contractFor} onPrefillUsed={clearContractFor} canWrite={canWrite} onPartnersChanged={load} /> : null}
      {tab === 'team' ? <TeamPanel canWrite={canWrite} /> : null}

      {tab === 'partners' ? <>
      <Notice tone="good" onClose={() => setMessage('')}>{message}</Notice>
      <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
      {setupNeeded ? <div className="action-notice">The live partner list needs the marketplace link set up once: add <code>MEDUSA_BACKEND_URL</code> and <code>MEDUSA_INTERNAL_API_KEY</code> to this Vercel project and <code>HASH_INTERNAL_API_KEY</code> (same value) to the marketplace backend on Render. Until then, use the partner console button above.</div> : null}

      <div className="cx-toolbar">
        <SearchField value={query} onChange={setQuery} placeholder="Name, email or city" />
        <span className="cx-muted">{stats.active} active{stats.bank ? `, ${stats.bank} without a checked bank account` : ''}{stats.licence ? `, ${stats.licence} with a food licence ending soon` : ''}</span>
      </div>
      <section className="cx-card flush"><div className="cx-table">
        <div className="cx-tr head cols-mk-partner"><span>Partner</span><span>Status</span><span>Terms</span><span>Products</span><span>Bank account</span><span>Sales</span><span /></div>
        {loading && !rows.length ? <SkeletonRows rows={5} columns={6} /> : null}
        {!loading && !filtered.length && !error ? <EmptyState title={rows.length ? 'No partners match' : 'No partners yet'}>{rows.length ? 'Try another name, email or city.' : 'Partners appear here once their contract is signed.'}</EmptyState> : null}
        {filtered.map((row) => {
          const licence = licenceState(row.business_details?.fssai_expiry);
          return (
            <div className="cx-tr keep-last cols-mk-partner" key={row.id}>
              <span className="cx-cell-main"><strong>{row.name}</strong><small>{row.owner_email || 'No owner login'}{row.city ? `, ${row.city}` : ''}</small>{licence ? <small className="mk-warn">Food licence {licence === 'expired' ? 'ended' : 'ends'} {row.business_details?.fssai_expiry}</small> : null}</span>
              <span><Pill tone={row.status === 'active' ? 'good' : 'bad'}>{row.status}</Pill></span>
              <span className="cx-cell-main"><span>{percent(row.effective_commission_bps ?? row.commission_bps)}</span><small>{modeLabel(row.payment_mode)}</small></span>
              <span className="cx-cell-main"><span>{row.listings_approved} live</span>{row.listings_pending ? <small className="mk-warn">{row.listings_pending} to review</small> : null}{row.licence?.status === 'pending' ? <small className="mk-warn">Food licence to review</small> : null}</span>
              <span><Pill tone={row.bank_verified ? 'good' : row.bank_added ? 'warn' : 'bad'}>{row.bank_verified ? 'Checked' : row.bank_added ? 'To check' : 'Missing'}</Pill></span>
              <span className="cx-cell-main"><span>{inr(row.net_captured_paise)}</span><small>{row.paid_orders} {row.paid_orders === 1 ? 'order' : 'orders'}</small></span>
              <span className="cx-row-actions">
                {canWrite ? <button className="cx-button small ghost" onClick={() => { setContractFor(row); setTab('contracts'); }} title="Draft a pilot agreement for this partner">Contract</button> : null}
                <button className="cx-button small" onClick={() => { setMessage(''); setOpenId(row.id); }}>Manage</button>
              </span>
            </div>
          );
        })}
      </div></section>

      </> : null}
      {opened ? <PartnerDrawer key={opened.id} partner={opened} onClose={closeDrawer} onChanged={load} /> : null}
    </div>
  );
}
