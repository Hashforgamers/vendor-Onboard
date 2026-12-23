'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Plus, RefreshCcw, HeartHandshake } from 'lucide-react';
import { VendorRow, apiRequest, cafeLabel, cityForVendor, registeredName, formatMoney, statusTone, todayIso } from '../lib';
import type { SectionProps } from '../shell';
import { EmptyState, Notice, PageHeader, Pager, Pagination, Pill, SearchField, Segmented, SkeletonRows, errorText, formatDate, initials, useDebounced, useMember } from '../ui';
import { chargeLine, istDay } from './next-charge-lib';
import VendorDetailModal from './cafe-drawer';
import OnboardCafeModal from './onboard-cafe';

type Stage = 'live' | 'hidden' | 'onboarding' | 'documents' | 'paused' | 'rejected' | 'all';
const STAGES: Array<{ id: Stage; label: string }> = [
  { id: 'live', label: 'Live in app' },
  { id: 'hidden', label: 'Hidden from app' },
  { id: 'onboarding', label: 'Onboarding' },
  { id: 'documents', label: 'Documents pending' },
  { id: 'paused', label: 'Suspended' },
  { id: 'rejected', label: 'Rejected' },
  { id: 'all', label: 'All' },
];
const REQUIRED_DOCUMENTS = 4;
const stageFromTab = (tab?: string | null): Stage => (tab === 'onboarded' ? 'live' : STAGES.some((s) => s.id === tab) ? tab as Stage : 'live');
const PER_PAGE = 25;

type Counts = Partial<Record<Stage, number>>;

export default function CafesSection({ openVendorId, tab, navigate }: SectionProps) {
  const { can } = useMember();
  const [stage, setStage] = useState<Stage>(() => stageFromTab(tab));
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<VendorRow[] | null>(null);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [counts, setCounts] = useState<Counts>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<{ vendor_id: number } & Partial<VendorRow> | null>(openVendorId ? { vendor_id: openVendorId } : null);
  const [openPlan, setOpenPlan] = useState(false);
  const [showOnboard, setShowOnboard] = useState(tab === 'new');
  const [exporting, setExporting] = useState(false);
  const debounced = useDebounced(search.trim(), 300);
  const request = useRef(0);

  useEffect(() => { setPage(1); }, [stage, debounced, sort]);

  const load = useCallback(async () => {
    const id = ++request.current;
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ lite: '1', page: String(page), per_page: String(PER_PAGE), sort });
    if (stage !== 'all') params.set('stage', stage);
    if (debounced) params.set('search', debounced);
    try {
      const data = await apiRequest<{ vendors: VendorRow[]; pagination: Pagination }>(`admin/vendors?${params}`);
      if (id !== request.current) return;
      setRows(data.vendors || []);
      setPagination(data.pagination);
    } catch (e) {
      if (id === request.current) { setRows([]); setError(errorText(e, 'Could not load cafes.')); }
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, [page, sort, stage, debounced]);

  useEffect(() => { void load(); }, [load]);

  const loadCounts = useCallback(() => {
    apiRequest<{ cafes: { total: number; live: number; hidden: number; onboarding: number; paused: number; rejected: number } }>('admin/console/summary')
      .then((s) => setCounts({ all: s.cafes.total, live: s.cafes.live, hidden: s.cafes.hidden, onboarding: s.cafes.onboarding, paused: s.cafes.paused, rejected: s.cafes.rejected }))
      .catch(() => undefined);
  }, []);
  useEffect(() => { loadCounts(); }, [loadCounts]);

  const refresh = () => { void load(); loadCounts(); };

  const exportCsv = async () => {
    setExporting(true);
    try {
      const all: VendorRow[] = [];
      for (let p = 1; p <= 50; p++) {
        const params = new URLSearchParams({ lite: '1', page: String(p), per_page: '100', sort });
        if (stage !== 'all') params.set('stage', stage);
        if (debounced) params.set('search', debounced);
        const data = await apiRequest<{ vendors: VendorRow[]; pagination: Pagination }>(`admin/vendors?${params}`);
        all.push(...(data.vendors || []));
        if (p >= data.pagination.total_pages) break;
      }
      const lines = [['Cafe ID', 'Display name', 'Registered name', 'Owner', 'Email', 'Phone', 'City', 'Status', 'Live in app', 'Documents verified', 'Plan', 'Next payment', 'Next payment (INR)', 'Autopay', 'Registered'],
        ...all.map((v) => [v.vendor_id, v.display_name?.trim() || '', v.cafe_name, v.owner_name, v.email || '', v.phone || '', cityForVendor(v), v.status, v.live_in_app ? 'yes' : (v.hidden_reason || 'no'),
          `${v.documents?.verified || 0}/${REQUIRED_DOCUMENTS}`, v.subscription?.package?.name || '',
          istDay(v.subscription?.next_charge?.date), v.subscription?.next_charge ? v.subscription.next_charge.amount_paise / 100 : '', v.subscription?.next_charge ? (v.subscription.next_charge.mode === 'autopay' ? 'yes' : 'no') : '', v.created_at || ''])];
      const csv = lines.map((line) => line.map((value) => {
        let text = String(value ?? '');
        if (/^[=+@\-\t\r]/.test(text)) text = `'${text}`;
        return `"${text.replaceAll('"', '""')}"`;
      }).join(',')).join('\r\n');
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `hash-cafes-${stage}-${todayIso()}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (e) { setError(errorText(e, 'Export failed.')); } finally { setExporting(false); }
  };

  const [suspending, setSuspending] = useState(false);
  const suspendHidden = async () => {
    const total = counts.hidden ?? pagination?.total ?? 0;
    if (!total || !window.confirm(`Suspend all ${total} cafes that are active but hidden from the app? They stop showing as active here and can be re-activated one by one.`)) return;
    setSuspending(true);
    setError('');
    try {
      const ids: number[] = [];
      for (let p = 1; p <= 10; p++) {
        const data = await apiRequest<{ vendors: VendorRow[]; pagination: Pagination }>(`admin/vendors?${new URLSearchParams({ lite: '1', stage: 'hidden', page: String(p), per_page: '100' })}`);
        ids.push(...(data.vendors || []).map((v) => v.vendor_id));
        if (p >= data.pagination.total_pages) break;
      }
      if (ids.length) {
        await apiRequest('admin/vendors/bulk-status', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ vendor_ids: ids, status: 'suspended' }) });
      }
      setStage('paused');
      refresh();
    } catch (e) { setError(errorText(e, 'Could not suspend the cafes.')); } finally { setSuspending(false); }
  };

  const closeDrawer = () => { setSelected(null); if (openVendorId) navigate('cafes', { tab: stage }); };

  return (
    <div className="cx-stack">
      <PageHeader
        title="Cafes"
        actions={<>
          {(stage === 'hidden' || stage === 'paused') && (counts[stage] || 0) > 0 ? <button className="cx-button primary" onClick={() => navigate('winback')}><HeartHandshake size={15} /> Win them back</button> : null}
          {stage === 'hidden' && can('cafes.write') && (counts.hidden || 0) > 0 ? <button className="cx-button danger-ghost" onClick={() => void suspendHidden()} disabled={suspending}>{suspending ? 'Suspending…' : `Suspend all ${counts.hidden}`}</button> : null}
          <button className="cx-button ghost" onClick={refresh} disabled={loading}><RefreshCcw size={15} className={loading ? 'spin' : ''} /> Refresh</button>
          <button className="cx-button" onClick={() => void exportCsv()} disabled={exporting}><Download size={15} /> {exporting ? 'Exporting…' : 'Export CSV'}</button>
          {can('cafes.write') ? <button className="cx-button primary" onClick={() => setShowOnboard(true)}><Plus size={15} /> Onboard cafe</button> : null}
        </>}
      />

      <div className="cx-toolbar">
        <Segmented label="Cafe stage" value={stage} onChange={setStage} options={STAGES.map((s) => ({ ...s, count: counts[s.id] }))} />
        <div className="cx-toolbar-right">
          <SearchField value={search} onChange={setSearch} placeholder="Name, owner, phone, city or ID" />
          <select className="cx-select" aria-label="Sort cafes" value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="name">Name A–Z</option>
            <option value="updated">Status changed</option>
          </select>
        </div>
      </div>

      <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>

      <section className="cx-card flush">
        <div className="cx-table">
          <div className="cx-tr head cols-cafes"><span>Cafe</span><span>Owner & contact</span><span>Status</span><span>Documents</span><span>Plan</span><span>Registered</span></div>
          {rows === null ? <SkeletonRows rows={8} columns={6} /> : rows.map((cafe) => {
            const docs = cafe.documents || { total: 0, verified: 0, pending: 0, is_fully_verified: false };
            return (
              <button type="button" className="cx-tr cols-cafes" key={cafe.vendor_id} onClick={(e) => { setOpenPlan(Boolean((e.target as HTMLElement).closest('[data-plan]'))); setSelected(cafe); }}>
                <span className="cx-cell-main with-avatar">
                  <i className="cx-avatar square">{initials(cafeLabel(cafe))}</i>
                  <span><strong>{cafeLabel(cafe)}</strong><small>#{cafe.vendor_id}{registeredName(cafe) ? ` · Registered as ${registeredName(cafe)}` : ''} · {cityForVendor(cafe)}</small></span>
                </span>
                <span className="cx-cell-main"><strong>{cafe.owner_name || '—'}</strong><small>{cafe.phone || cafe.email || 'No contact'}</small></span>
                <span className="cx-cell-main">
                  {cafe.live_in_app ? <Pill tone="good">Live in app</Pill> : <Pill tone={cafe.status === 'active' ? 'warn' : statusTone(cafe.status)}>{cafe.status === 'active' ? 'Hidden' : cafe.status.replaceAll('_', ' ')}</Pill>}
                  {cafe.hidden_reason ? <small>{cafe.hidden_reason}</small> : null}
                </span>
                <span className="cx-progress-cell">
                  <b className={docs.verified >= REQUIRED_DOCUMENTS ? 'done' : ''}><i style={{ width: `${Math.min(100, (docs.verified / REQUIRED_DOCUMENTS) * 100)}%` }} /></b>
                  {docs.verified}/{REQUIRED_DOCUMENTS}
                </span>
                <span className="cx-cell-main cafe-plan" data-plan title="Open this cafe’s plan"><strong>{cafe.subscription?.package?.name || '—'}</strong><small>{cafe.subscription?.next_charge ? chargeLine(cafe.subscription.next_charge) : <>{cafe.subscription?.is_active ? 'active' : cafe.subscription?.status && cafe.subscription.status !== 'none' ? 'ended' : ''}{cafe.subscription?.amount_paid ? ` · ${formatMoney(Number(cafe.subscription.amount_paid))}` : ''}</>}</small></span>
                <span>{formatDate(cafe.created_at)}</span>
              </button>
            );
          })}
          {rows && !rows.length && !loading ? (
            <EmptyState title={debounced ? 'No cafes match your search' : 'No cafes in this stage'}>
              {debounced ? 'Try a different name, phone number or cafe ID.' : 'Pick another stage above.'}
            </EmptyState>
          ) : null}
        </div>
        <Pager pagination={pagination} onPage={setPage} loading={loading} />
      </section>

      {showOnboard ? <OnboardCafeModal onClose={() => setShowOnboard(false)} onCreated={refresh} /> : null}
      {selected ? <VendorDetailModal vendor={selected} initialTab={openPlan ? 'plan' : 'profile'} onClose={closeDrawer} onChanged={refresh} navigate={navigate} /> : null}
    </div>
  );
}
