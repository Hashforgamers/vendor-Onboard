'use client';

/* Coupon codes and automatic discounts, made by Hash or by partners. A new offer is a draft until someone turns it on. */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, RefreshCcw } from 'lucide-react';
import { marketplacePost, marketplaceRequest, type Partner } from '../marketplace-api';
import { Drawer, EmptyState, Notice, PageHeader, Pager, Pill, SearchField, SkeletonRows, errorText, formatDate, useMember } from '../ui';
import { offerProducts, offerState, toPaise, type Offer } from './market-lib';
import { money } from './marketplace-reports-lib';

const PER_PAGE = 100;
type Item = { product_id: string; title: string; vendor_id: string; vendor_name: string };

/** `embedded`: shown as a tab of Offers from Hash, which has its own page title. */
export function MarketOfferList({ embedded = false }: { embedded?: boolean }) {
  const canEdit = useMember().can('cafes.write');
  const [data, setData] = useState<{ promotions: Offer[]; count: number } | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false); const [busy, setBusy] = useState('');
  const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  useEffect(() => {
    marketplaceRequest<{ products: Item[] }>('products').then((d) => setItems(d.products || [])).catch(() => undefined);
    marketplaceRequest<{ partners: Partner[] }>('partners').then((d) => setNames(Object.fromEntries((d.partners || []).map((p) => [p.id, p.name])))).catch(() => undefined);
  }, []);
  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await marketplaceRequest(`promotions?offset=${(page - 1) * PER_PAGE}`)); } catch (e) { setError(errorText(e, 'Could not load the offers.')); } finally { setLoading(false); }
  }, [page]);
  useEffect(() => { void load(); }, [load]);
  const close = useCallback(() => setCreating(false), []);

  const turn = async (o: Offer) => {
    const on = o.status !== 'active';
    if (!window.confirm(on ? `Turn on ${o.code}? Customers can use it straight away, and it lowers what the partner earns on those orders.` : `Stop ${o.code}? Orders already placed keep their discount.`)) return;
    setBusy(o.id); setError(''); setNotice('');
    try { await marketplacePost('promotions', { action: 'state', id: o.id, status: on ? 'active' : 'inactive', updated_at: o.updated_at }); setNotice(on ? `${o.code} is on.` : `${o.code} is stopped.`); await load(); }
    catch (e) { setError(errorText(e, 'That did not work.')); } finally { setBusy(''); }
  };
  const covers = (o: Offer) => {
    const ids = offerProducts(o);
    if (!ids.length) return 'All products';
    const first = items.find((p) => p.product_id === ids[0])?.title;
    return ids.length === 1 ? first || '1 product' : first ? `${first} and ${ids.length - 1} more` : `${ids.length} products`;
  };

  const actions = <>
        <button className="cx-button ghost" disabled={loading} onClick={() => { setError(''); void load(); }}><RefreshCcw size={15} className={loading ? 'spin' : ''} /> Refresh</button>
        {canEdit ? <button className="cx-button primary" onClick={() => setCreating(true)}><Plus size={15} /> Create offer</button> : null}
      </>;
  return (
    <div className="cx-stack">
      {embedded ? <div className="cx-toolbar"><p className="cx-muted">Coupon codes and automatic discounts in the online store.</p><div className="cx-toolbar-right">{actions}</div></div> : <PageHeader title="Offers" actions={actions} />}
      <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
      <Notice tone="good" onClose={() => setNotice('')}>{notice}</Notice>
      <section className="cx-card flush"><div className="cx-table">
        <div className="cx-tr head cols-mk-offer"><span>Offer</span><span>Status</span><span>Covers</span><span>Used</span><span>Dates</span><span /></div>
        {!data ? (error ? null : <SkeletonRows rows={4} columns={5} />) : data.promotions.map((o) => {
          const state = offerState(o), m = o.application_method, budget = o.campaign?.budget;
          return (
            <div className="cx-tr cols-mk-offer" key={o.id}>
              <span className="cx-cell-main"><strong>{o.code}<em>{m ? (m.type === 'percentage' ? `${Number(m.value)}% off` : `${money(Number(m.value) * 100, m.currency_code || 'inr')} off`) : ''}</em></strong><small>{o.vendor_id ? names[o.vendor_id] || 'Partner' : 'Hash'}, {o.is_automatic ? 'applies by itself' : 'customer types the code'}</small></span>
              <span><Pill tone={state.tone}>{state.label}</Pill></span>
              <span className="cx-cell-main"><small>{covers(o)}</small></span>
              <span>{budget?.limit != null ? `${Number(budget.used)} of ${Number(budget.limit)}` : 'No limit'}</span>
              <span className="cx-cell-main"><small>{o.campaign?.starts_at ? `From ${formatDate(o.campaign.starts_at)}` : 'From when it is on'}</small><small>{o.campaign?.ends_at ? `Until ${formatDate(o.campaign.ends_at)}` : 'No end date'}</small></span>
              <span className="cx-row-actions">{canEdit ? <button className="cx-button small" disabled={busy === o.id || state.label === 'Ended' && o.status !== 'active'} onClick={() => void turn(o)}>{o.status === 'active' ? 'Stop' : 'Turn on'}</button> : null}</span>
            </div>
          );
        })}
        {data && !data.promotions.length ? <EmptyState title="No offers yet">Make a coupon code or a discount that applies by itself.</EmptyState> : null}
      </div>
      <Pager pagination={data && data.count > PER_PAGE ? { page, per_page: PER_PAGE, total: data.count, total_pages: Math.ceil(data.count / PER_PAGE) } : null} onPage={setPage} loading={loading} /></section>
      {creating ? <OfferDrawer items={items} onClose={close} onSaved={(code) => { setCreating(false); setNotice(`${code} is saved as a draft. Turn it on when you are ready.`); void load(); }} /> : null}
    </div>
  );
}

export default function MarketOffers() { return <MarketOfferList />; }

const instant = (local: string) => (local ? new Date(local).toISOString() : null);

function OfferDrawer({ items, onClose, onSaved }: { items: Item[]; onClose: () => void; onSaved: (code: string) => void }) {
  const [form, setForm] = useState({ code: '', type: 'percentage', value: '', automatic: 'no', starts: '', ends: '', limit: '' });
  const [scope, setScope] = useState<'all' | 'some'>('all');
  const [picked, setPicked] = useState<string[]>([]); const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  const shown = useMemo(() => { const q = search.trim().toLowerCase(); return items.filter((p) => !q || `${p.title} ${p.vendor_name}`.toLowerCase().includes(q)); }, [items, search]);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setError('');
    const code = form.code.trim().toUpperCase().replace(/\s+/g, '-');
    const paise = toPaise(form.value);
    if (!paise) return setError('Type the discount as a number, for example 10 or 99.50.');
    if (form.type === 'percentage' && paise > 10000) return setError('A discount cannot be more than 100%.');
    if (scope === 'some' && !picked.length) return setError('Choose at least one product.');
    setBusy(true);
    try {
      await marketplacePost('promotions', { action: 'create', definition: { code, discount_type: form.type, value: paise / 100, currency_code: 'inr', automatic: form.automatic === 'yes', product_ids: scope === 'some' ? picked : [], starts_at: instant(form.starts), ends_at: instant(form.ends), usage_limit: form.limit ? Number(form.limit) : null } });
      onSaved(code);
    } catch (err) { setError(errorText(err, 'Could not save the offer.')); setBusy(false); }
  };
  return (
    <Drawer title="Create offer" onClose={onClose}>
      <form className="cx-stack" onSubmit={save}>
        <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
        <section className="cx-card">
          <div className="cx-form-grid">
            <label className="cx-field">Code<input required minLength={3} maxLength={50} pattern="[A-Za-z0-9][A-Za-z0-9 _\-]*" title="Letters, numbers, spaces, hyphens and underscores" value={form.code} onChange={set('code')} placeholder="DIWALI10" /></label>
            <label className="cx-field">How it applies<select value={form.automatic} onChange={set('automatic')}><option value="no">Customer types the code</option><option value="yes">By itself on matching carts</option></select></label>
            <label className="cx-field">Discount<select value={form.type} onChange={set('type')}><option value="percentage">Percent off</option><option value="fixed">Rupees off</option></select></label>
            <label className="cx-field">{form.type === 'percentage' ? 'Percent' : 'Amount in ₹'}<input required inputMode="decimal" value={form.value} onChange={set('value')} /></label>
            <label className="cx-field">Starts<input type="datetime-local" value={form.starts} onChange={set('starts')} /><small>Empty means as soon as it is on.</small></label>
            <label className="cx-field">Ends<input type="datetime-local" value={form.ends} onChange={set('ends')} /><small>Empty means no end date.</small></label>
            <label className="cx-field">Total uses, all customers<input type="number" min={1} max={10000000} value={form.limit} onChange={set('limit')} placeholder="No limit" /></label>
          </div>
          <p className="cx-muted">The discount lowers what the partner earns and the Hash commission. Delivery charges stay the same.</p>
        </section>
        <section className="cx-card">
          <div className="cx-card-head"><h2>Products</h2></div>
          <div className="cx-form-actions mk-left">
            <label className="cx-check"><input type="radio" name="scope" checked={scope === 'all'} onChange={() => setScope('all')} /> All products</label>
            <label className="cx-check"><input type="radio" name="scope" checked={scope === 'some'} onChange={() => setScope('some')} /> Chosen products{picked.length ? ` (${picked.length})` : ''}</label>
          </div>
          {scope === 'some' ? <>
            <SearchField value={search} onChange={setSearch} placeholder="Product or partner" />
            <div className="mk-picks">{shown.map((p) => <label className="cx-check" key={p.product_id}><input type="checkbox" checked={picked.includes(p.product_id)} onChange={(e) => setPicked(e.target.checked ? [...picked, p.product_id] : picked.filter((id) => id !== p.product_id))} /> <span>{p.title}<small>{p.vendor_name}</small></span></label>)}{!shown.length ? <p className="cx-muted">No products match.</p> : null}</div>
          </> : null}
        </section>
        <div className="cx-form-actions"><button type="button" className="cx-button ghost" onClick={onClose}>Cancel</button><button className="cx-button primary" disabled={busy}>{busy ? 'Saving…' : 'Save draft'}</button></div>
      </form>
    </Drawer>
  );
}
