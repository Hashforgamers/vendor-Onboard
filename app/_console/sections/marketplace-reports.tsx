'use client';

/* Marketplace money, read only: one row per order (transactions), one row per payout instalment
   (settlements), both split by B2B and B2C, and a Delhivery price check. Same figures as the partner
   console. Goes through /api/marketplace/reports and /api/marketplace/shipping-quote (server-side, internal key). */

import { useCallback, useEffect, useState } from 'react';
import { Download, RefreshCcw } from 'lucide-react';
import { EmptyState, Notice, PageHeader, Pager, Pill, Segmented, SkeletonRows, StatCard, Tabs, errorText, formatDate } from '../ui';
import { BoxDrawing } from './box-drawing';
import type { SectionProps } from '../shell';
import { Channel, SETTLEMENT_COLUMNS, Settlement, TXN_COLUMNS, Txn, kg, money, payoutStatus, toCsv, volumetricGrams } from './marketplace-reports-lib';

type Tab = 'transactions' | 'settlements' | 'quote';
type ChannelTotal = { channel: Channel; orders: number; customer_paid_minor: number; commission_minor: number; seller_entitlement_minor: number };
type Report = { orders?: Txn[]; payouts?: Settlement[]; channels?: ChannelTotal[]; settlement_totals?: Array<{ state: string; count: number; amount_minor: number }>; count: number };
type Partner = { id: string; name: string };
type Filters = { vendor_id: string; channel: '' | Channel; from: string; through: string; date_basis: string; status: string };

const PER_PAGE = 25;
const EMPTY: Filters = { vendor_id: '', channel: '', from: '', through: '', date_basis: 'order', status: '' };
const STATES: Record<string, string> = { ready: 'Ready for payout', scheduled: 'Scheduled', processing: 'Transfer in progress', paid: 'Paid', hold: 'On hold', failed: 'Transfer failed' };
const STATE_TONE: Record<string, 'good' | 'warn' | 'bad' | 'accent' | 'neutral'> = { paid: 'good', ready: 'accent', processing: 'accent', hold: 'warn', failed: 'bad' };

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/marketplace/${path}`, { ...init, cache: 'no-store' });
  const data = await res.json().catch(() => ({})) as Record<string, unknown>;
  if (res.status === 401 && (data.code === 'signed_out' || data.code === 'session_expired')) window.location.href = `/login?next=${encodeURIComponent(window.location.pathname + window.location.hash)}`;
  if (!res.ok) throw new Error(res.status === 404 ? 'The marketplace backend does not have these reports yet. Deploy hash-medusa first.' : String(data.message || data.error || `Request failed (${res.status})`));
  return data as T;
}
const queryFor = (tab: Tab, f: Filters, limit: number, offset: number) => new URLSearchParams({
  view: tab === 'settlements' ? 'payouts' : 'transactions', limit: String(limit), offset: String(offset),
  ...Object.fromEntries(Object.entries(f).filter(([k, v]) => v && (tab === 'settlements' || !['date_basis', 'status'].includes(k)))),
});

const ChannelPill = ({ channel }: { channel: Channel }) => <Pill tone={channel === 'b2b' ? 'accent' : 'neutral'}>{channel.toUpperCase()}</Pill>;
const OrderCell = ({ row, note }: { row: Txn | Settlement; note: string }) => (
  <span className="cx-cell-main"><strong title={row.order_id}>{row.display_id ? `#${row.display_id}` : row.order_id}</strong><small>{row.vendor_name} · {note}</small></span>
);

export default function MarketplaceReports({ tab: initial }: SectionProps) {
  const [tab, setTab] = useState<Tab>(initial === 'settlements' || initial === 'quote' ? initial : 'transactions');
  const [partners, setPartners] = useState<Partner[]>([]);
  useEffect(() => { call<{ partners: Partner[] }>('partners').then((d) => setPartners(d.partners || [])).catch(() => setPartners([])); }, []);
  return (
    <div className="cx-stack">
      <PageHeader title="Marketplace reports" />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'transactions', label: 'Transactions' }, { id: 'settlements', label: 'Settlements' }, { id: 'quote', label: 'Get quotation' }]} />
      {tab === 'quote' ? <Quotation partners={partners} /> : <ReportTable key={tab} tab={tab} partners={partners} />}
    </div>
  );
}

function ReportTable({ tab, partners }: { tab: 'transactions' | 'settlements'; partners: Partner[] }) {
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [page, setPage] = useState(1);
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const set = (patch: Partial<Filters>) => { setFilters((f) => ({ ...f, ...patch })); setPage(1); };

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true); setError('');
    try { setReport(await call<Report>(`reports?${queryFor(tab, filters, PER_PAGE, (page - 1) * PER_PAGE)}`, { signal })); }
    catch (e) { if (!signal?.aborted) setError(errorText(e, 'Unable to load the report.')); }
    finally { if (!signal?.aborted) setLoading(false); }
  }, [tab, filters, page]);
  useEffect(() => { const c = new AbortController(); void load(c.signal); return () => c.abort(); }, [load]);

  const download = async () => {
    setExporting(true); setError('');
    try {
      const rows: Array<Txn | Settlement> = [];
      for (;;) {
        const part = await call<Report>(`reports?${queryFor(tab, filters, 500, rows.length)}`);
        const got = (tab === 'settlements' ? part.payouts : part.orders) || [];
        rows.push(...got);
        if (!got.length || rows.length >= part.count) break;
      }
      const csv = tab === 'settlements' ? toCsv(rows as Settlement[], SETTLEMENT_COLUMNS) : toCsv(rows as Txn[], TXN_COLUMNS);
      const url = URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }));
      const link = Object.assign(document.createElement('a'), { href: url, download: `marketplace-${tab}${filters.from ? `-from-${filters.from}` : ''}${filters.through ? `-to-${filters.through}` : ''}.csv` });
      link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) { setError(errorText(e, 'Unable to download the report.')); } finally { setExporting(false); }
  };

  const channels = report?.channels || [];
  const count = (c: Channel) => channels.find((x) => x.channel === c)?.orders;
  const total = report?.count || 0;
  const rows = tab === 'settlements' ? report?.payouts : report?.orders;
  return (
    <div className="cx-stack">
      <div className="cx-toolbar">
        <Segmented label="Order type" value={filters.channel} onChange={(channel) => set({ channel })} options={[
          { id: '', label: 'All orders', count: channels.length ? channels.reduce((n, c) => n + c.orders, 0) : undefined },
          { id: 'b2b', label: 'B2B cafes', count: count('b2b') }, { id: 'b2c', label: 'B2C customers', count: count('b2c') }]} />
        <div className="cx-toolbar-right">
          <button className="cx-button" type="button" disabled={loading} onClick={() => void load()}><RefreshCcw size={14} /> Refresh</button>
          <button className="cx-button primary" type="button" disabled={exporting || !total} onClick={() => void download()}><Download size={14} /> {exporting ? 'Preparing…' : 'Download CSV'}</button>
        </div>
      </div>
      <div className="mr-filters">
        <label className="cx-field">Partner<select value={filters.vendor_id} onChange={(e) => set({ vendor_id: e.target.value })}><option value="">All partners</option>{partners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        {tab === 'settlements' ? <>
          <label className="cx-field">Date used<select value={filters.date_basis} onChange={(e) => set({ date_basis: e.target.value })}><option value="order">Order date</option><option value="due">Payout due date</option><option value="paid">Paid date</option></select></label>
          <label className="cx-field">Status<select value={filters.status} onChange={(e) => set({ status: e.target.value })}><option value="">All statuses</option>{Object.entries(STATES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        </> : null}
        <label className="cx-field">From<input type="date" value={filters.from} max={filters.through || undefined} onChange={(e) => set({ from: e.target.value })} /></label>
        <label className="cx-field">To<input type="date" value={filters.through} min={filters.from || undefined} onChange={(e) => set({ through: e.target.value })} /></label>
      </div>
      <Notice tone="bad">{error}</Notice>

      {tab === 'transactions' && channels.length ? (
        <div className="mr-channels">{channels.filter((c) => !filters.channel || c.channel === filters.channel).map((c) => (
          <section key={c.channel} className="mr-channel">
            <header><ChannelPill channel={c.channel} /> {c.channel === 'b2b' ? 'Gaming cafes' : 'App and website customers'} · {c.orders} {c.orders === 1 ? 'order' : 'orders'}</header>
            <dl><div><dt>Customer paid</dt><dd>{money(c.customer_paid_minor)}</dd></div><div><dt>Hash commission</dt><dd>{money(c.commission_minor)}</dd></div><div><dt>Net to partners</dt><dd>{money(c.seller_entitlement_minor)}</dd></div></dl>
          </section>
        ))}</div>
      ) : null}
      {tab === 'settlements' && report?.settlement_totals ? (
        <div className="cx-stat-grid mr-stats">{report.settlement_totals.filter((t) => t.state !== 'failed' || t.count).map((t) => (
          <StatCard key={t.state} label={STATES[t.state]} value={money(t.amount_minor)} tone={STATE_TONE[t.state] || 'neutral'} hint={`${t.count} ${t.count === 1 ? 'instalment' : 'instalments'}`} onClick={() => set({ status: filters.status === t.state ? '' : t.state })} />
        ))}</div>
      ) : null}

      <section className="cx-card mr-table">
        {loading && !report ? <SkeletonRows rows={6} columns={5} /> : null}
        {report && !rows?.length ? <EmptyState title="Nothing to show">{Object.entries(filters).some(([k, v]) => v && k !== 'date_basis') ? 'No rows match these filters.' : 'Rows appear here after the first marketplace order.'}</EmptyState> : null}
        {rows?.length && tab === 'transactions' ? (
          <div className="cx-table" aria-busy={loading}>
            <div className="cx-tr head cols-mr-txn"><span>Order</span><span>Type</span><span>Customer paid</span><span>Commission</span><span>Courier</span><span>Net to partner</span><span>Payout</span></div>
            {(rows as Txn[]).map((o) => { const s = payoutStatus(o); return (
              <div className="cx-tr cols-mr-txn" key={o.order_id}>
                <OrderCell row={o} note={formatDate(o.created_at)} /><span><ChannelPill channel={o.sales_channel} /></span>
                <span className="cx-cell-main"><strong>{money(o.customer_paid_minor, o.currency_code)}</strong>{o.customer_refunded_minor ? <small>Refunded {money(o.customer_refunded_minor, o.currency_code)}</small> : null}</span>
                <span>{money(o.commission_minor, o.currency_code)}</span><span>{o.courier_final ? money(o.courier_fee_minor, o.currency_code) : 'Pending'}</span>
                <span className="cx-cell-main"><strong>{money(o.seller_entitlement_minor, o.currency_code)}</strong><small>Paid {money(o.paid_minor, o.currency_code)}</small></span>
                <span title={o.hold_reason || undefined}><Pill tone={s.tone}>{s.label}</Pill>{o.hold_reason ? <small className="mr-reason">{o.hold_reason}</small> : null}</span>
              </div>); })}
          </div>
        ) : null}
        {rows?.length && tab === 'settlements' ? (
          <div className="cx-table" aria-busy={loading}>
            <div className="cx-tr head cols-mr-settle"><span>Order</span><span>Type</span><span>Amount</span><span>Due</span><span>Status</span><span>Paid on / UTR</span></div>
            {(rows as Settlement[]).map((s) => (
              <div className="cx-tr cols-mr-settle" key={s.settlement_id}>
                <OrderCell row={s} note={s.milestone === 'payment' ? 'After payment' : 'After completion'} /><span><ChannelPill channel={s.sales_channel} /></span>
                <span><strong>{money(s.amount_minor, s.currency_code)}</strong></span><span>{formatDate(s.due_at)}</span>
                <span title={s.hold_reason || s.failure_reason || undefined}><Pill tone={STATE_TONE[s.state] || 'neutral'}>{s.status}</Pill>{s.hold_reason || s.failure_reason ? <small className="mr-reason">{s.hold_reason || s.failure_reason}</small> : null}</span>
                <span className="cx-cell-main"><strong>{formatDate(s.paid_at)}</strong>{s.reference ? <small title={s.reference}>{s.reference}</small> : null}</span>
              </div>))}
          </div>
        ) : null}
        <Pager pagination={{ page, per_page: PER_PAGE, total, total_pages: Math.ceil(total / PER_PAGE) }} onPage={setPage} loading={loading} />
      </section>
      <small className="cx-muted">Dates are India time and include the last day. Payouts are recorded in the partner console.</small>
    </div>
  );
}

type Quote = {
  origin_pin: string; destination_pin: string; destination_city: string | null; chargeable_g: number;
  options: Array<{ mode: string; available: boolean; message?: string; delivery_days?: number | null; total_paise?: number; gst_paise?: number; shipping_paise?: number; carrier_charged_g?: number | null }>;
};

function Quotation({ partners }: { partners: Partner[] }) {
  const [f, setF] = useState({ vendor_id: '', origin_pin: '', destination_pin: '', weight: '', unit: 'gm', cod: '', length_cm: '', width_cm: '', height_cm: '' });
  const [quote, setQuote] = useState<Quote | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (key: keyof typeof f) => (e: { target: { value: string } }) => { setF({ ...f, [key]: e.target.value }); setQuote(null); setError(''); };
  const grams = Math.round(Number(f.weight) * (f.unit === 'kg' ? 1000 : 1));
  const volume = volumetricGrams(Number(f.length_cm), Number(f.width_cm), Number(f.height_cm));
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError(''); setQuote(null);
    try {
      if (grams > 30000) throw new Error('One Delhivery parcel can weigh up to 30 kg. Check one box at a time.');
      if (!f.vendor_id && !f.origin_pin) throw new Error('Choose a partner or enter the pickup pincode.');
      const body = { destination_pin: f.destination_pin, ...(f.origin_pin ? { origin_pin: f.origin_pin } : {}), ...(f.vendor_id ? { vendor_id: f.vendor_id } : {}), weight_g: grams, length_cm: Number(f.length_cm), width_cm: Number(f.width_cm), height_cm: Number(f.height_cm), cod_paise: Math.round(Number(f.cod || 0) * 100) };
      setQuote((await call<{ result: Quote }>('shipping-quote', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).result);
    } catch (err) { setError(errorText(err, 'Unable to get a quotation.')); } finally { setBusy(false); }
  };
  const pin = { inputMode: 'numeric' as const, maxLength: 6, pattern: '[1-9][0-9]{5}', title: '6 digit pincode' };
  const side = { type: 'number', min: '0', max: '150', step: 'any', required: true };
  return (
    <div className="mr-quote">
      <form className="cx-card mr-quote-form" onSubmit={submit}>
        <h2>Package details</h2>
        <label className="cx-field">Partner<select value={f.vendor_id} onChange={set('vendor_id')}><option value="">No partner</option>{partners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <div className="cx-form-grid">
          <label className="cx-field">Pickup pincode<input {...pin} value={f.origin_pin} onChange={set('origin_pin')} placeholder={f.vendor_id ? 'Saved pickup' : ''} /></label>
          <label className="cx-field">Delivery pincode<input {...pin} required value={f.destination_pin} onChange={set('destination_pin')} /></label>
        </div>
        <div className="mr-weight">
          <label className="cx-field">Total shipment weight<input type="number" min="0" step="any" required value={f.weight} onChange={set('weight')} /></label>
          <label className="cx-field">Unit<select value={f.unit} onChange={set('unit')}><option value="gm">gm</option><option value="kg">kg</option></select></label>
        </div>
        <div className="cx-form-grid three">
          <label className="cx-field">Length (cm)<input {...side} value={f.length_cm} onChange={set('length_cm')} /></label>
          <label className="cx-field">Width (cm)<input {...side} value={f.width_cm} onChange={set('width_cm')} /></label>
          <label className="cx-field">Height (cm)<input {...side} value={f.height_cm} onChange={set('height_cm')} /></label>
        </div>
        <label className="cx-field">COD amount in ₹ (optional)<input type="number" min="0" step="any" value={f.cod} onChange={set('cod')} /></label>
        <div className="mr-box-row">
          <BoxDrawing sides={[Number(f.length_cm), Number(f.width_cm), Number(f.height_cm)]} />
        <dl className="mr-lines">
          <div><dt>Package weight</dt><dd>{grams > 0 ? kg(grams) : '—'}</dd></div>
          <div><dt>Volumetric weight (L × B × H / 5000)</dt><dd>{volume > 0 ? kg(volume) : '—'}</dd></div>
          <div className="total"><dt>Chargeable weight, the higher of the two</dt><dd>{grams > 0 && volume > 0 ? kg(Math.max(grams, volume)) : '—'}</dd></div>
        </dl>
        </div>
        <Notice tone="bad">{error}</Notice>
        <button className="cx-button primary wide" type="submit" disabled={busy}>{busy ? 'Asking Delhivery…' : 'Get quotation'}</button>
      </form>
      <div className="cx-stack tight" aria-live="polite">
        {!quote ? <EmptyState title="Surface and Express prices appear here">Enter the weight and box size. Nothing is booked.</EmptyState> : <>
          <small className="cx-muted">{quote.origin_pin} to {quote.destination_pin}{quote.destination_city ? ` (${quote.destination_city})` : ''}</small>
          {quote.options.map((o) => (
            <section className="cx-card mr-option" key={o.mode}>
              <header><div><h3>{o.mode} shipping</h3><small className="cx-muted">{!o.available ? o.message : o.delivery_days ? `Delivery in about ${o.delivery_days} ${o.delivery_days === 1 ? 'day' : 'days'}` : o.mode === 'Surface' ? 'By road' : 'By air'}</small></div>{o.available ? <strong>{money(o.total_paise)}</strong> : null}</header>
              {o.available ? <dl className="mr-lines">
                <div><dt>Chargeable weight</dt><dd>{kg(o.carrier_charged_g || quote.chargeable_g)}</dd></div>
                <div><dt>Shipping charge</dt><dd>{money(o.shipping_paise)}</dd></div><div><dt>GST @18%</dt><dd>{money(o.gst_paise)}</dd></div>
                <div className="total"><dt>Total</dt><dd>{money(o.total_paise)}</dd></div>
              </dl> : null}
            </section>
          ))}
          <small className="cx-muted">Live Delhivery estimate. To ship a paid order with these prices, use Get quotation in the partner console.</small>
        </>}
      </div>
    </div>
  );
}
