'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCcw } from 'lucide-react';
import { classNames } from '../lib';
import { marketplacePost, marketplaceRequest, type Partner } from '../marketplace-api';
import { PartnerBankCard } from '../partner-bank';
import { PartnerLicenceCard } from '../partner-licence';
import { papersState } from '../partner-terms';
import type { SectionProps } from '../shell';
import { EmptyState, Notice, PageHeader, Pill, SearchField, Segmented, errorText, relativeTime, useMember } from '../ui';

type Filter = 'review' | 'partner' | 'all';
const waitingFor = (p: Partner) => [p.licence?.status === 'pending' && 'Food licence', p.bank_added && !p.bank_verified && 'Bank account'].filter(Boolean).join(', ');

/** Documents of marketplace partners: the FSSAI licence and the payout bank account. `tab` is the partner to open, from a link. */
export default function PartnerVerification({ tab }: SectionProps) {
  const { can } = useMember();
  const [rows, setRows] = useState<Partner[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>(tab ? 'all' : 'review');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState(tab || '');
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try { setRows((await marketplaceRequest<{ partners: Partner[] }>('partners')).partners || []); }
    catch (e) { setError(errorText(e, 'Unable to load partners.')); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const active = useMemo(() => (rows || []).filter((p) => p.status === 'active'), [rows]);
  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (filter === 'all' ? rows || [] : active.filter((p) => papersState(p) === filter))
      .filter((p) => !q || [p.name, p.legal_name, p.owner_email].some((v) => v?.toLowerCase().includes(q)));
  }, [rows, active, filter, search]);
  // The partner stays open after the last document is done, so the result can be read.
  const partner = rows?.find((p) => p.id === selectedId) || list[0];

  const run = async <T,>(body: Record<string, unknown>, done: string): Promise<T | null> => {
    if (!partner) return null;
    setSelectedId(partner.id); setBusy(true); setError(''); setNotice('');
    try { const { result } = await marketplacePost<{ result: T }>('partners', { ...body, vendor_id: partner.id }); if (done) { await load(); setNotice(done); } return result; }
    catch (e) { setError(errorText(e, 'That did not work.')); return null; } finally { setBusy(false); }
  };

  return (
    <div className="cx-stack vx">
      <PageHeader title="Partner verification" actions={<>
        <SearchField value={search} onChange={setSearch} placeholder="Partner or email" />
        <button className="cx-button ghost" onClick={() => void load()} disabled={loading} aria-label="Refresh"><RefreshCcw size={15} className={loading ? 'spin' : ''} /></button>
      </>} />
      <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
      <Notice tone="good" onClose={() => setNotice('')}>{notice}</Notice>
      <div className="vx-layout">
        <aside className="vx-queue">
          <Segmented label="Queue" value={filter} onChange={(next) => { setFilter(next); setSelectedId(''); }} options={[
            { id: 'review', label: 'To review', count: active.filter((p) => papersState(p) === 'review').length },
            { id: 'partner', label: 'With partner' },
            { id: 'all', label: 'All' },
          ]} />
          <div className="vx-queue-list" aria-label="Partners">
            {rows === null ? (loading ? Array.from({ length: 4 }).map((_, i) => <div key={i} className="vx-queue-item"><span className="cx-skeleton" /></div>) : null) : list.map((p) => (
              <button key={p.id} type="button" className={classNames('vx-queue-item', p.id === partner?.id && 'active')} onClick={() => { setSelectedId(p.id); setNotice(''); setError(''); }}>
                <span className="vx-queue-main"><strong>{p.name}</strong><small>{waitingFor(p) || p.owner_email || 'No owner login'}</small></span>
                {p.licence?.status === 'pending' ? <span className="vx-queue-meta"><small>{relativeTime(p.licence.uploaded_at)}</small></span> : null}
              </button>
            ))}
            {rows && !list.length ? <div className="vx-queue-empty">{search ? 'No partners match.' : filter === 'review' ? 'Nothing waiting for review.' : 'No partners here.'}</div> : null}
          </div>
        </aside>
        {partner ? (
          <div className="cx-stack">
            <section className="cx-card">
              <div className="cx-card-head"><div><h2>{partner.name}</h2><p className="cx-muted">{[partner.legal_name, partner.owner_email, partner.business_details?.tax_id && `GSTIN ${partner.business_details.tax_id}`].filter(Boolean).join(' · ') || 'No business details yet'}</p></div>
                {partner.status === 'active' ? null : <Pill tone="bad">{partner.status}</Pill>}</div>
            </section>
            {partner.licence ? <PartnerLicenceCard key={partner.licence.id} partnerId={partner.id} licence={partner.licence} canReview={can('cafes.write')} busy={busy}
              onReview={(decision, note) => run({ action: 'review_licence', id: partner.licence?.id, decision, note }, decision === 'approved' ? 'Licence approved. The partner is told by email.' : 'New licence asked for. The partner gets your reason by email.')} />
              : <section className="cx-card"><div className="cx-card-head"><div><h2>Food licence</h2><p className="cx-muted">{partner.business_details?.fssai_license ? `Number ${partner.business_details.fssai_license} was entered by Hash. The partner has not uploaded a PDF.` : 'Not uploaded. Only food and drink partners need one.'}</p></div></div></section>}
            <PartnerBankCard key={`bank-${partner.id}`} partner={partner} money={can('money.write')} busy={busy} run={run} />
          </div>
        ) : rows ? <EmptyState title="All caught up">New licences and bank accounts from marketplace partners show up here.</EmptyState> : null}
      </div>
    </div>
  );
}
