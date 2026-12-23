'use client';

import CafeDrawer from './cafe-drawer';
import { chargeNote, dayLabel } from './next-charge-lib';
import { Pager, Pagination, useDebounced, useMember } from '../ui';

import { useCallback, useEffect, useState } from 'react';
import { RefreshCcw } from 'lucide-react';
import { PlanModel, SubscriptionRow, apiRequest, cafeLabel, registeredName, todayIso, dateInputValue, addDaysIso, classNames, statusTone } from '../lib';

export default function SubscriptionsPage() {
  const canManage = useMember().can('money.write');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [openCafe, setOpenCafe] = useState<SubscriptionRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [rows, setRows] = useState<SubscriptionRow[]>([]);
  const [plans, setPlans] = useState<PlanModel[]>([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [planByVendor, setPlanByVendor] = useState<Record<number, string>>({});
  const [periodByVendor, setPeriodByVendor] = useState<Record<number, { start: string; end: string; amount: string }>>({});

  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const debouncedQuery = useDebounced(query.trim(), 300);
  useEffect(() => { setPage(1); }, [debouncedQuery]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ page: String(page), per_page: '25' });
      if (debouncedQuery) params.set('search', debouncedQuery);
      const [subscriptions, modelData] = await Promise.all([
        apiRequest<{ subscriptions?: SubscriptionRow[]; pagination?: Pagination }>(`admin/subscriptions?${params}`),
        apiRequest<{ models?: PlanModel[] }>('admin/subscription-models'),
      ]);
      setRows(subscriptions.subscriptions || []);
      setPagination(subscriptions.pagination || null);
      setPlans(modelData.models || []);
      setPeriodByVendor(() => {
        const next: Record<number, { start: string; end: string; amount: string }> = {};
        (subscriptions.subscriptions || []).forEach((row) => {
          next[row.vendor_id] = {
            start: todayIso(),
            end: addDaysIso(30),
            amount: '',
          };
        });
        return next;
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load subscriptions.');
    } finally {
      setLoading(false);
    }
  }, [page, debouncedQuery]);

  useEffect(() => { void load(); }, [load]);

  const changePlan = async (vendorId: number, defaultPlan = false) => {
    setMessage('');
    setError('');
    setSaving(true);
    try {
      if (defaultPlan) {
        await apiRequest(`admin/vendors/${vendorId}/subscriptions/provision-default`, { method: 'POST' });
      } else {
        const packageCode = planByVendor[vendorId];
        if (!packageCode) throw new Error('Choose a plan first.');
        const period = periodByVendor[vendorId];
        await apiRequest(`admin/vendors/${vendorId}/subscriptions/change`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            package_code: packageCode,
            immediate: true,
            unit_amount: Number(period?.amount || 0),
            period_start: period?.start || todayIso(),
            period_end: period?.end || addDaysIso(30),
          }),
        });
      }
      setMessage(`Subscription updated for vendor #${vendorId}.`);
      setEditingId(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Subscription update failed.');
    } finally { setSaving(false); }
  };

  const visibleRows = rows.filter(row => {
    return (statusFilter === 'all' || (statusFilter === 'active' ? row.is_active : !row.is_active));
  });
  return (
    <section className="page-stack subscriptions-page">
      <div className="hero-row compact-hero"><div><h1>Cafe subscriptions</h1><p>Review cafe plans and manage access.</p></div><button className="action-button secondary" onClick={load}><RefreshCcw size={16} /> Refresh</button></div>
      {message ? <div className="action-notice good">{message}</div> : null}
      {error ? <div className="action-notice bad">{error}</div> : null}
      <div className="subscription-toolbar">
        <label>Find a cafe<input type="search" placeholder="Cafe, owner or cafe ID" value={query} onChange={e => setQuery(e.target.value)} /></label>
        <label>Status<select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}><option value="all">All subscriptions</option><option value="active">Active</option><option value="inactive">Inactive</option></select></label>
        <span>{pagination ? `${pagination.total.toLocaleString('en-IN')} subscriptions` : ''}</span>
      </div>
      {loading && <p role="status">Loading subscriptions...</p>}
      <div className="ops-table subscription-table">
        <div className="ops-head"><span>Cafe</span><span>Plan</span><span>Status</span><span>Next deduction</span><span>Action</span></div>
        {visibleRows.map((row) => {
          const period = periodByVendor[row.vendor_id] || { start: todayIso(), end: addDaysIso(30), amount: '' };
          return (
          <div className="ops-row" key={row.id}>
            <div><strong>{cafeLabel(row)}</strong><small className="source-note">#{row.vendor_id}{registeredName(row) ? ` · ${registeredName(row)}` : ''} · {row.owner_name || 'No owner'}</small></div><span>{row.package?.name || row.package?.code || '-'}{row.set_by_super_admin ? <small className="source-note">Super admin</small> : null}</span><span><b className={classNames('status-pill', row.is_active ? 'good' : statusTone(row.status))}>{row.is_active ? 'active now' : row.status}</b></span><span>{row.next_charge ? <>{dayLabel(row.next_charge.date)}<small className="source-note">{chargeNote(row.next_charge)}</small></> : dateInputValue(row.period_end) ? <>{dayLabel(row.period_end)}<small className="source-note">{row.is_active ? 'Plan ends' : 'Plan ended'}</small></> : '-'}</span>
            {canManage ? <div className="inline-actions">{row.next_charge ? <button onClick={() => setOpenCafe(row)}>Change date</button> : null}<button aria-expanded={editingId === row.vendor_id} onClick={() => setEditingId(editingId === row.vendor_id ? null : row.vendor_id)}>Manage</button></div> : <span />}
            {canManage && editingId === row.vendor_id && <div className="subscription-editor"><h3>Manage {cafeLabel(row)}</h3><label>Plan
            <select value={planByVendor[row.vendor_id] || ''} onChange={(e) => setPlanByVendor((prev) => ({ ...prev, [row.vendor_id]: e.target.value }))}><option value="">Choose plan</option>{plans.filter((plan) => plan.enabled).map((plan) => <option key={plan.code} value={plan.code}>{plan.name}</option>)}</select></label>
            <div className="subscription-period-controls">
              <label>Starts<input type="date" aria-label={`Plan start for ${cafeLabel(row)}`} value={period.start} onChange={(e) => setPeriodByVendor((prev) => ({ ...prev, [row.vendor_id]: { ...period, start: e.target.value } }))} /></label>
              <label>Ends<input type="date" aria-label={`Plan end for ${cafeLabel(row)}`} min={period.start || undefined} value={period.end} onChange={(e) => setPeriodByVendor((prev) => ({ ...prev, [row.vendor_id]: { ...period, end: e.target.value } }))} /></label>
              <label>Amount (INR)<input type="number" min="0" aria-label={`Plan amount for ${cafeLabel(row)}`} value={period.amount} placeholder="0" onChange={(e) => setPeriodByVendor((prev) => ({ ...prev, [row.vendor_id]: { ...period, amount: e.target.value } }))} /></label>
              <button disabled={loading || saving || !planByVendor[row.vendor_id] || !period.start || !period.end} onClick={() => void changePlan(row.vendor_id)}>{saving ? 'Saving…' : 'Apply plan'}</button>
              <button disabled={loading || saving} onClick={() => void changePlan(row.vendor_id, true)}>Restore default</button>
            </div></div>}
          </div>
        );})}
        {!visibleRows.length && !loading ? <div className="empty-state">{rows.length ? 'No cafes match your filters.' : 'No subscriptions available.'}</div> : null}
      </div>
      <Pager pagination={pagination} onPage={setPage} loading={loading} />
      {openCafe ? <CafeDrawer vendor={{ vendor_id: openCafe.vendor_id, cafe_name: openCafe.cafe_name, display_name: openCafe.display_name, owner_name: openCafe.owner_name }} initialTab="plan" onClose={() => setOpenCafe(null)} onChanged={() => void load()} /> : null}
    </section>
  );
}
