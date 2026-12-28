'use client';

/* Every marketplace order, with what Hash has to do for it: delivery updates, cancellations, customer refunds and
   partner payouts. Same rows and rules as the partner console, through /api/marketplace/orders.
   Hash sends refunds and payouts by hand; this page records them and moves no money. */

import { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink, Package, RefreshCcw } from 'lucide-react';
import { marketplacePost, marketplaceRequest, type Partner } from '../marketplace-api';
import type { SectionProps } from '../shell';
import { Drawer, EmptyState, Notice, PageHeader, Pager, Pill, SearchField, Segmented, SkeletonRows, errorText, formatDate, useDebounced, useMember } from '../ui';
import { money } from './marketplace-reports-lib';
import { PIPELINE, STAGES, itemSummary, cancelStep, deliveryChoices, needsCourier, payoutState, refundDue, stageOf, statusLabel, type OrderDetail, type OrderList, type Settlement, type Stage, type Step } from './marketplace-orders-lib';

const PER_PAGE = 25;
const safeUrl = (url: string | null) => (url && /^https:\/\//.test(url) ? url : null);
const STEPS = PIPELINE.filter((s): s is { id: Step; label: string } => ['new', 'preparing', 'ready'].includes(s.id));
type Filter = Stage | Step;
const isFilter = (value?: string | null): value is Filter => [...STAGES, ...STEPS].some((s) => s.id === value);

export default function MarketplaceOrders({ tab }: SectionProps) {
  const [stage, setStage] = useState<Filter | 'all'>(isFilter(tab) ? tab : 'all');
  const [vendor, setVendor] = useState('');
  const [search, setSearch] = useState(''); const query = useDebounced(search.trim());
  const [page, setPage] = useState(1);
  const [data, setData] = useState<OrderList | null>(null);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [loading, setLoading] = useState(true); const [error, setError] = useState('');
  const latest = useRef(0);

  useEffect(() => { marketplaceRequest<{ partners: Partner[] }>('partners').then((d) => setPartners(d.partners || [])).catch(() => setPartners([])); }, []);
  const load = useCallback(async () => {
    const turn = ++latest.current;  // a slow older answer must not replace a newer one
    setLoading(true); setError('');
    const params = new URLSearchParams({ limit: String(PER_PAGE), offset: String((page - 1) * PER_PAGE) });
    if (stage !== 'all') params.set('stage', stage);
    if (vendor) params.set('vendor_id', vendor);
    if (query) params.set('q', query);
    try { const next = await marketplaceRequest<OrderList>(`orders?${params}`); if (turn === latest.current) setData(next); }
    catch (e) { if (turn === latest.current) { setData(null); setError(errorText(e, 'Could not load the orders.')); } }
    finally { if (turn === latest.current) setLoading(false); }
  }, [stage, vendor, query, page]);
  useEffect(() => { void load(); }, [load]);
  const close = useCallback(() => setOpen(null), []);
  const refresh = useCallback(() => { void load(); }, [load]);

  const all = data ? Object.values(data.stages).reduce((n, c) => n + c, 0) : undefined;
  // Partners see "To ship" as three steps. An older backend does not count them, so it keeps the one filter.
  const filters: Array<{ id: Filter; label: string; count?: number }> = STAGES.flatMap<{ id: Filter; label: string; count?: number }>((s) => (s.id === 'to_ship' && data?.steps ? STEPS.map((step) => ({ ...step, count: data.steps?.[step.id].count })) : [{ id: s.id, label: s.label, count: data?.stages[s.id] }]));
  return (
    <div className="cx-stack">
      <PageHeader title="Marketplace orders" actions={<button className="cx-button ghost" disabled={loading} onClick={() => void load()}><RefreshCcw size={15} className={loading ? 'spin' : ''} /> Refresh</button>} />
      <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
      <Segmented label="Order stage" value={stage} onChange={(id) => { setStage(id); setPage(1); }} options={[{ id: 'all' as const, label: 'All', count: all }, ...filters]} />
      <div className="cx-toolbar">
        <SearchField value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Order number, customer, phone or tracking number" />
        <div className="cx-toolbar-right"><select className="cx-select" aria-label="Partner" value={vendor} onChange={(e) => { setVendor(e.target.value); setPage(1); }}><option value="">All partners</option>{partners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
      </div>
      <section className="cx-card flush">
        <div className="cx-table" aria-busy={loading}>
          <div className="cx-tr head cols-mo"><span>Order</span><span>Stage</span><span>Customer</span><span>Total</span><span>Placed</span></div>
          {!data ? (error ? null : <SkeletonRows rows={6} columns={5} />) : data.orders.map((o) => (
            <button type="button" className="cx-tr cols-mo" key={o.order_id} onClick={() => setOpen(o.order_id)}>
              <span className="cx-cell-main with-avatar"><Thumb src={o.items?.[0]?.thumbnail} /><span><strong>#{o.display_id ?? o.order_id}{o.items?.length ? <em>{itemSummary(o.items)}</em> : null}</strong><small>{o.vendor_name}, {o.sales_channel === 'b2b' ? 'gaming cafe' : 'app customer'}</small></span></span>
              <span className="cx-cell-main"><span><Pill tone={stageOf(o.stage).tone}>{stageOf(o.stage, o.step).label}</Pill></span>{o.stage === 'on_hold' && o.hold_reason ? <small title={o.hold_reason}>{o.hold_reason}</small> : null}</span>
              <span className="cx-cell-main"><strong>{o.customer_name || o.customer_email || 'No name'}</strong><small>{[o.customer_phone, o.city].filter(Boolean).join(' · ')}</small></span>
              <span className="cx-cell-main"><strong>{money(o.total_paise, o.currency_code)}</strong>{o.refunded_paise ? <small>Refunded {money(o.refunded_paise, o.currency_code)}</small> : null}</span>
              <span>{formatDate(o.placed_at, true)}</span>
            </button>))}
          {data && !data.orders.length ? <EmptyState title={query || vendor ? 'No orders match' : 'No orders here'}>{query || vendor ? 'Try another order number, customer or partner.' : 'Orders appear here as soon as a customer places one.'}</EmptyState> : null}
        </div>
        <Pager pagination={data ? { page, per_page: PER_PAGE, total: data.count, total_pages: Math.ceil(data.count / PER_PAGE) } : null} onPage={setPage} loading={loading} />
      </section>
      {open ? <OrderDrawer key={open} orderId={open} onClose={close} onChanged={refresh} /> : null}
    </div>
  );
}

/** Product picture in a list row; a quiet square when there is none. */
export function Thumb({ src }: { src?: string | null }) {
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img className="mk-thumb" src={src} alt="" loading="lazy" decoding="async" /> : <span className="mk-thumb" aria-hidden="true"><Package size={16} /></span>;
}

type Run = (body: Record<string, unknown>, done: string) => Promise<boolean>;

export function OrderDrawer({ orderId, onClose, onChanged }: { orderId: string; onClose: () => void; onChanged: () => void }) {
  const { can } = useMember();
  const [d, setDetail] = useState<OrderDetail | null>(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const load = useCallback(async () => setDetail(await marketplaceRequest<OrderDetail>(`orders?order_id=${encodeURIComponent(orderId)}`)), [orderId]);
  useEffect(() => { load().catch((e) => setError(errorText(e, 'Could not load this order.'))); }, [load]);

  const run: Run = async (body, done) => {
    setBusy(true); setError(''); setNotice('');
    try {
      const { result } = await marketplacePost('orders', body);
      setNotice(result?.message || done);
      onChanged();
      await load();
      return true;
    } catch (e) { setError(errorText(e, 'That did not work. Refresh the order and try again.')); return false; } finally { setBusy(false); }
  };

  const currency = d?.order?.currency_code || 'inr';
  const address = d?.order?.shipping_address;
  const books = d?.accounts.order;
  const link = safeUrl(d?.tracking.tracking_url || null);
  return (
    <Drawer title={d ? `Order #${d.order?.display_id ?? orderId}` : 'Order'} subtitle={d ? <>{d.record.vendor_name} · <Pill tone={stageOf(d.record.stage).tone}>{stageOf(d.record.stage).label}</Pill></> : undefined} onClose={onClose}
      actions={<button type="button" className="cx-button small ghost" disabled={busy} onClick={() => { setError(''); load().catch((e) => setError(errorText(e, 'Could not load this order.'))); }}><RefreshCcw size={14} /> Refresh</button>}>
      <div className="cx-stack">
        <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
        <Notice tone="good" onClose={() => setNotice('')}>{notice}</Notice>
        {!d || !books ? (error ? null : <SkeletonRows rows={5} columns={3} />) : <>
          {d.stale ? <Notice tone="warn">The payment provider did not answer, so these amounts may be old. Refresh before you act on them.</Notice> : null}
          {d.record.stage === 'on_hold' && d.record.hold_reason ? <Notice tone="warn">On hold: {d.record.hold_reason}</Notice> : null}

          <section className="cx-card">
            <div className="cx-card-head"><h2>Items</h2></div>
            <dl className="mr-lines">
              {(d.order?.items || []).map((item, i) => <div key={i}><dt>{item.quantity} × {item.title}{item.variant_title && item.variant_title !== 'Standard' ? `, ${item.variant_title}` : ''}</dt><dd>{money(Math.round(item.unit_price * item.quantity * 100), currency)}</dd></div>)}
              <div className="total"><dt>Total with delivery</dt><dd>{money(d.record.total_paise, currency)}</dd></div>
              <div><dt>Paid by the customer</dt><dd>{money(d.record.captured_paise, currency)}</dd></div>
              {d.record.refunded_paise ? <div><dt>Refunded</dt><dd>{money(d.record.refunded_paise, currency)}</dd></div> : null}
            </dl>
          </section>

          <section className="cx-card">
            <div className="cx-card-head"><h2>Customer</h2></div>
            <dl className="cx-kv">
              <div><dt>Name</dt><dd>{[address?.first_name, address?.last_name].filter(Boolean).join(' ') || '—'}</dd></div>
              <div><dt>Contact</dt><dd>{[address?.phone, d.order?.email].filter(Boolean).join(' · ') || '—'}</dd></div>
              <div><dt>Address</dt><dd>{[address?.company, address?.address_1, address?.address_2, address?.city, address?.province, address?.postal_code].filter(Boolean).join(', ') || '—'}</dd></div>
            </dl>
          </section>

          <section className="cx-card">
            <div className="cx-card-head"><div><h2>Delivery</h2><p className="cx-muted">{statusLabel(d.tracking.status)}{d.tracking.courier ? `, ${d.tracking.courier}` : ''}{d.tracking.tracking_number ? `, ${d.tracking.tracking_number}` : ''}{d.tracking.expected_delivery ? `, expected ${formatDate(d.tracking.expected_delivery)}` : ''}</p></div>
              {link ? <a className="cx-button small" href={link} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} /> Track</a> : null}</div>
            <ul className="cx-timeline">{[...d.tracking.timeline].reverse().map((e) => <li key={e.id}><span className="cx-timeline-dot" /><div><strong>{statusLabel(e.status)}</strong><small>{formatDate(e.at, true)}{e.note && e.note !== statusLabel(e.status) ? ` · ${e.note}` : ''}</small></div></li>)}</ul>
            {can('cafes.write') && deliveryChoices(d.tracking).length ? <DeliveryForm key={d.tracking.revision} orderId={orderId} t={d.tracking} busy={busy} run={run} /> : null}
          </section>

          <CancelCard key={d.tracking.cancellation?.status || 'none'} orderId={orderId} d={d} busy={busy} run={run} editable={can('cafes.write')} />
          {refundDue(d.record) ? <RefundCard orderId={orderId} amount={refundDue(d.record)} currency={currency} busy={busy} run={run} editable={can('money.write')} /> : null}

          <section className="cx-card">
            <div className="cx-card-head"><div><h2>Partner payout</h2><p className="cx-muted">{books.no_sale_payout ? 'A canceled order has no partner payout.' : books.hold_reason ? `On hold: ${books.hold_reason}` : 'Send the bank transfer first, then record it here with its reference.'}</p></div></div>
            <dl className="mr-lines">
              <div><dt>Hash commission</dt><dd>{money(books.commission_minor, currency)}</dd></div>
              {books.no_sale_payout ? null : <div><dt>Courier charge</dt><dd>{books.courier_final ? money(books.courier_fee_minor, currency) : 'Not final yet'}</dd></div>}
              <div className="total"><dt>Partner gets</dt><dd>{money(books.seller_entitlement_minor, currency)}</dd></div>
              <div><dt>Already paid</dt><dd>{money(books.paid_minor, currency)}</dd></div>
              {books.recovery_minor > 0 ? <div><dt>Partner owes back</dt><dd>{money(books.recovery_minor, currency)}</dd></div> : null}
            </dl>
            {books.refund_review_pending && can('money.write') ? <AdjustmentForm orderId={orderId} busy={busy} run={run} /> : null}
            {d.accounts.settlements.map((s) => <PayoutRow key={`${s.id}:${s.status}`} s={s} account={books} currency={currency} busy={busy} run={run} editable={can('money.write')} />)}
          </section>
        </>}
      </div>
    </Drawer>
  );
}

function DeliveryForm({ orderId, t, busy, run }: { orderId: string; t: OrderDetail['tracking']; busy: boolean; run: Run }) {
  const choices = deliveryChoices(t);
  const [form, setForm] = useState({ status: choices[1] || choices[0], courier: t.courier || '', tracking_number: t.tracking_number || '', tracking_url: t.tracking_url || '', expected_delivery: t.expected_delivery || '', note: '' });
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  const courier = needsCourier(form.status, t.kind);
  return (
    <form className="cx-stack mo-form" onSubmit={(e) => { e.preventDefault(); void run({ action: 'update_delivery', order_id: orderId, revision: t.revision, ...form }, 'Delivery updated. The customer sees it in the order.'); }}>
      <p className="cx-muted">The partner updates this in the partner console. Change it here when they cannot. Delhivery shipments update by themselves.</p>
      <div className="cx-form-grid">
        <label className="cx-field">Status<select value={form.status} onChange={set('status')}>{choices.map((s) => <option key={s} value={s}>{statusLabel(s)}{s === t.status ? ' (now)' : ''}</option>)}</select></label>
        {t.kind === 'product' ? <>
          <label className="cx-field">Expected delivery<input type="date" value={form.expected_delivery} onChange={set('expected_delivery')} /></label>
          <label className="cx-field">Courier<input required={courier} maxLength={100} value={form.courier} onChange={set('courier')} /></label>
          <label className="cx-field">Tracking number<input required={courier} maxLength={150} value={form.tracking_number} onChange={set('tracking_number')} /></label>
          <label className="cx-field span-2">Tracking link<input type="url" pattern="https://.*" title="A link that starts with https://" value={form.tracking_url} onChange={set('tracking_url')} /></label>
        </> : null}
        <label className="cx-field span-2">Note, seen by the customer<input maxLength={500} value={form.note} onChange={set('note')} /></label>
      </div>
      <div className="cx-form-actions"><button className="cx-button" disabled={busy}>Save delivery</button></div>
    </form>
  );
}

function CancelCard({ orderId, d, busy, run, editable }: { orderId: string; d: OrderDetail; busy: boolean; run: Run; editable: boolean }) {
  const step = cancelStep(d); const request = d.tracking.cancellation;
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState(''); const [safe, setSafe] = useState(false); const [accepted, setAccepted] = useState<boolean | null>(null);
  if (!request && (!step || !editable)) return null;
  const send = (action: string, more: Record<string, unknown>, done: string) => void run({ action, order_id: orderId, ...more }, done);
  const field = (label: string, min: number, max: number) => <label className="cx-field">{label}<textarea rows={2} maxLength={max} value={note} onChange={(e) => setNote(e.target.value)} />{note.trim().length < min ? <small>At least {min} characters.</small> : null}</label>;
  return (
    <section className="cx-card">
      <div className="cx-card-head"><div><h2>Cancellation</h2>{request ? <p className="cx-muted">{request.source === 'customer' ? 'Asked by the customer' : 'Recorded by Hash or the partner'} on {formatDate(request.requested_at, true)}: “{request.reason}”</p> : null}</div>
        {step === 'request' && !asking && editable ? <button className="cx-button small danger-ghost" onClick={() => setAsking(true)}>Cancel order</button> : null}</div>
      {request?.manual_refund ? <p className="cx-muted">Refund of {money(request.manual_refund.amount_minor)} recorded on {formatDate(request.manual_refund.recorded_at, true)}, reference {request.manual_refund.reference}.</p> : null}
      {request?.completion?.error && step ? <Notice tone="bad">The last try stopped: {request.completion.error}</Notice> : null}
      {!editable || !step ? null : step === 'request' ? (asking ? <>
        <p className="cx-muted">This stops delivery and holds the partner payout. Next you stop the courier, cancel the order and send the refund.</p>
        {field('Reason', 5, 500)}
        <div className="cx-form-actions"><button className="cx-button ghost" onClick={() => setAsking(false)}>Keep the order</button>
          <button className="cx-button danger" disabled={busy || note.trim().length < 5} onClick={() => send('request_cancellation', { reason: note }, 'Cancellation started. Stop the courier next.')}>Start cancellation</button></div>
      </> : null) : step === 'stop_courier' ? <>
        <p className="cx-muted">Step 1 of 2. A booked Delhivery shipment is asked to stop. Without a shipment, dispatch is just closed.</p>
        <div className="cx-form-actions"><button className="cx-button primary" disabled={busy} onClick={() => send('cancel_courier', { confirmed: true }, 'Delivery is stopped.')}>Stop delivery</button></div>
      </> : step === 'check_courier' ? <>
        <p className="cx-muted">Delhivery did not confirm. Look up the shipment in Delhivery One, then say what it shows.</p>
        <Segmented label="What Delhivery shows" value={accepted === null ? '' : accepted ? 'yes' : 'no'} onChange={(v) => setAccepted(v === 'yes')} options={[{ id: 'yes', label: 'It is canceled there' }, { id: 'no', label: 'It is not canceled' }]} />
        {field('What did you check?', 20, 1000)}
        <div className="cx-form-actions"><button className="cx-button primary" disabled={busy || accepted === null || note.trim().length < 20} onClick={() => send('resolve_cancellation', { accepted, note, confirmed: true }, 'Saved.')}>Save answer</button></div>
      </> : <>
        <p className="cx-muted">Step 2 of 2. This cancels the order for good and puts the items back in stock. It does not send money.</p>
        {field('Note for the records', 5, 1000)}
        <label className="cx-check"><input type="checkbox" checked={safe} onChange={(e) => setSafe(e.target.checked)} /> The partner has the goods, or they are on their way back</label>
        <div className="cx-form-actions"><button className="cx-button danger" disabled={busy || !safe || note.trim().length < 5} onClick={() => send('complete_cancellation', { note, goods_safe: true, confirmed: true }, 'Order canceled.')}>Cancel the order</button></div>
      </>}
    </section>
  );
}

function RefundCard({ orderId, amount, currency, busy, run, editable }: { orderId: string; amount: number; currency: string; busy: boolean; run: Run; editable: boolean }) {
  const [reference, setReference] = useState('');
  return (
    <section className="cx-card">
      <div className="cx-card-head"><div><h2>Refund {money(amount, currency)}</h2><p className="cx-muted">The order is canceled and the customer still has to get this back. Send it in Razorpay, then write the refund ID here. Nothing is sent from this page.</p></div></div>
      {editable ? <form className="cx-stack" onSubmit={(e) => { e.preventDefault(); if (window.confirm(`Record ${money(amount, currency)} as sent to the customer? This cannot be undone.`)) void run({ action: 'record_manual_refund', order_id: orderId, amount_minor: amount, reference: reference.trim(), confirmed: true }, 'Refund recorded.'); }}>
        <label className="cx-field">Refund ID or bank reference<input required minLength={5} maxLength={200} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="rfnd_…" /></label>
        <div className="cx-form-actions"><button className="cx-button primary" disabled={busy || reference.trim().length < 5}>Record refund</button></div>
      </form> : <p className="cx-muted">Recording a refund needs a Finance, Admin or Owner account.</p>}
    </section>
  );
}

function AdjustmentForm({ orderId, busy, run }: { orderId: string; busy: boolean; run: Run }) {
  const [note, setNote] = useState('');
  return (
    <form className="cx-stack mo-form" onSubmit={(e) => { e.preventDefault(); void run({ action: 'review_adjustment', order_id: orderId, note }, 'Payout recalculated for the refund.'); }}>
      <p>A refund changed this order. Check it, then recalculate what the partner gets.</p>
      <label className="cx-field">Note for the records<input required minLength={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <div className="cx-form-actions"><button className="cx-button" disabled={busy || note.trim().length < 3}>Accept and recalculate</button></div>
    </form>
  );
}

function PayoutRow({ s, account, currency, busy, run, editable }: { s: Settlement; account: OrderDetail['accounts']['order']; currency: string; busy: boolean; run: Run; editable: boolean }) {
  const [mode, setMode] = useState<'paid' | 'failed' | null>(null); const [value, setValue] = useState('');
  const state = payoutState(s, account);
  const amount = money(Number(s.amount_paise), currency);
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'failed') void run({ action: 'payout_failed', settlement_id: s.id, reason: value.trim() }, 'Marked as failed. You can pay it again.');
    else if (window.confirm(`Record ${amount} as paid to the partner? This cannot be undone.`)) void run({ action: 'record_payout', settlement_id: s.id, reference: value.trim() }, 'Payout recorded.');
  };
  return (
    <div className="mo-payout">
      <div className="cx-card-head">
        <div><strong>{amount}, {s.milestone === 'payment' ? 'after payment' : 'after completion'}</strong>
          <p className="cx-muted">{s.status === 'paid' ? `Paid ${formatDate(s.paid_at, true)}${s.reference ? `, ${s.reference}` : ''}` : `Due ${formatDate(s.due_at)}`}{s.failure_reason ? `. Failed: ${s.failure_reason}` : ''}</p></div>
        <div className="cx-form-actions"><Pill tone={state.tone}>{state.label}</Pill>
          {editable && state.payable && !mode ? <button className="cx-button small primary" onClick={() => setMode('paid')}>Record payout</button> : null}
          {editable && state.payable && s.status !== 'failed' && !mode ? <button className="cx-button small ghost" onClick={() => setMode('failed')}>Transfer failed</button> : null}</div>
      </div>
      {mode ? <form className="cx-stack" onSubmit={save}>
        <label className="cx-field">{mode === 'paid' ? 'Bank reference (UTR)' : 'Why did it fail?'}<input required autoFocus minLength={3} maxLength={mode === 'paid' ? 200 : 1000} value={value} onChange={(e) => setValue(e.target.value)} /></label>
        <div className="cx-form-actions"><button type="button" className="cx-button ghost" onClick={() => { setMode(null); setValue(''); }}>Back</button><button className="cx-button primary" disabled={busy || value.trim().length < 3}>{mode === 'paid' ? 'Record as paid' : 'Save'}</button></div>
      </form> : null}
    </div>
  );
}
