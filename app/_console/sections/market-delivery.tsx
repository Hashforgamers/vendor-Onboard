'use client';

/* Delhivery for the marketplace: shipments, courier bills, pickup addresses and who pays for delivery.
   Partners book their own orders in the partner workspace. */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ExternalLink, RefreshCcw } from 'lucide-react';
import { marketplacePost, marketplaceRequest } from '../marketplace-api';
import { PARTNER_CONSOLE_URL } from '../marketplace-partners';
import type { SectionProps } from '../shell';
import { Drawer, EmptyState, Notice, PageHeader, Pill, SearchField, Segmented, SkeletonRows, Tabs, errorText, formatDate, useMember } from '../ui';
import { inFilter, isShipment, toPaise, type Shipment, type ShipmentFilter } from './market-lib';
import { money } from './marketplace-reports-lib';

type Wallet = { balance_paise: number; minimum_paise: number; alert_paise: number; account: string; note: string; recorded_at: string };
type Check = { status: string; created_at: string };
type Data = {
  shipments: Shipment[];
  pickups: Array<{ vendor_id: string; name: string; pincode: string }>;
  partners: Array<{ id: string; name: string; status: string; shipping_payer: 'seller' | 'customer'; shipping_policy_revision: number }>;
  settings: { active: boolean; verified_at?: string | null; revision: number };
  wallet: Wallet | null;
  reviews: { locations: Array<Check & { name: string }>; requests: Array<Check & { id: string | number; location_name: string; pickup_date: string }> } | null;
};
type Tab = 'shipments' | 'partners' | 'account';
type Run = (body: Record<string, unknown>, done: string) => Promise<boolean>;
const isTab = (value?: string | null): value is Tab => ['shipments', 'partners', 'account'].includes(value || '');

export default function MarketDelivery({ tab: opened }: SectionProps) {
  const { can } = useMember();
  const [tab, setTab] = useState<Tab>(isTab(opened) ? opened : 'shipments');
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await marketplaceRequest<Data>('shipping')); } catch (e) { setError(errorText(e, 'Could not load delivery.')); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const run: Run = async (body, done) => {
    setBusy(true); setError(''); setNotice('');
    try { const { result } = await marketplacePost<{ result: { message?: string } | null }>('shipping', body); setNotice(result?.message || done); await load(); return true; }
    catch (e) { setError(errorText(e, 'That did not work.')); return false; } finally { setBusy(false); }
  };
  const checks = data?.reviews ? data.reviews.locations.length + data.reviews.requests.length : 0;
  const shared = { busy, run, write: can('cafes.write'), money: can('money.write') };
  return (
    <div className="cx-stack">
      <PageHeader title="Delivery" actions={<button className="cx-button ghost" disabled={loading} onClick={() => { setError(''); void load(); }}><RefreshCcw size={15} className={loading ? 'spin' : ''} /> Refresh</button>} />
      <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
      <Notice tone="good" onClose={() => setNotice('')}>{notice}</Notice>
      {data && !data.settings.active ? <Notice tone="warn">Delhivery is {data.settings.verified_at ? 'switched off' : 'not connected'}. Partners cannot book pickups until it is on.</Notice> : null}
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'shipments', label: 'Shipments' }, { id: 'partners', label: 'Pickup and charges' }, { id: 'account', label: 'Delhivery account', badge: checks || null }]} />
      {!data ? (error ? null : <section className="cx-card flush"><SkeletonRows rows={5} columns={4} /></section>)
        : tab === 'shipments' ? <Shipments data={data} {...shared} setError={setError} />
          : tab === 'partners' ? <PartnersTab data={data} {...shared} />
            : <Account data={data} {...shared} />}
    </div>
  );
}

type Shared = { data: Data; busy: boolean; run: Run; write: boolean; money: boolean };

function Shipments({ data, busy, run, write, money: canMoney, setError }: Shared & { setError: (text: string) => void }) {
  const rows = useMemo(() => data.shipments.filter(isShipment), [data]);
  const count = (f: ShipmentFilter) => rows.filter((s) => inFilter(s, f)).length;
  const [filter, setFilter] = useState<ShipmentFilter>('all');
  const [search, setSearch] = useState(''); const [open, setOpen] = useState<string | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const q = search.trim().toLowerCase().replace(/^#/, '');
  const shown = rows.filter((s) => inFilter(s, filter) && (!q || [String(s.display_id ?? ''), s.waybill, s.vendor_name].some((v) => v?.toLowerCase().includes(q))));
  const selected = rows.find((s) => s.order_id === open);
  return (
    <>
      <div className="cx-toolbar">
        <Segmented label="Shipments" value={filter} onChange={setFilter} options={[{ id: 'all', label: 'All', count: rows.length }, { id: 'problem', label: 'Needs a check', count: count('problem') }, { id: 'moving', label: 'On the way', count: count('moving') }, { id: 'bill', label: 'Waiting for bill', count: count('bill') }]} />
        <div className="cx-toolbar-right"><SearchField value={search} onChange={setSearch} placeholder="Order, tracking number or partner" /></div>
      </div>
      <section className="cx-card flush"><div className="cx-table">
        <div className="cx-tr head cols-mk-ship"><span>Order</span><span>Courier says</span><span>Tracking number</span><span>Courier charge</span></div>
        {shown.map((s) => (
          <button type="button" className="cx-tr cols-mk-ship" key={s.order_id} onClick={() => setOpen(s.order_id)}>
            <span className="cx-cell-main"><strong>#{s.display_id ?? s.order_id}</strong><small>{s.vendor_name}, {formatDate(s.created_at)}</small></span>
            <span><Pill tone={inFilter(s, 'problem') ? 'bad' : /delivered/i.test(s.carrier_status || '') ? 'good' : 'accent'}>{inFilter(s, 'problem') ? 'Not booked' : s.carrier_status || 'Booked'}</Pill></span>
            <span>{s.waybill || '—'}</span>
            <span className="cx-cell-main"><strong>{money(s.fee_final ? s.fee_paise : s.quote_paise)}</strong><small>{s.fee_final ? 'Final bill' : 'Estimate'}</small></span>
          </button>))}
        {!shown.length ? <EmptyState title={rows.length ? 'Nothing here' : 'No shipments yet'}>{rows.length ? 'Try another filter or search.' : 'A shipment appears when a partner books a Delhivery pickup.'}</EmptyState> : null}
      </div></section>
      {selected ? <ShipmentDrawer key={`${selected.order_id}:${selected.revision}`} s={selected} busy={busy} run={run} write={write} canMoney={canMoney} onClose={close} setError={setError} /> : null}
    </>
  );
}

function ShipmentDrawer({ s, busy, run, write, canMoney, onClose, setError }: { s: Shipment; busy: boolean; run: Run; write: boolean; canMoney: boolean; onClose: () => void; setError: (text: string) => void }) {
  const [amount, setAmount] = useState(s.fee_final ? String(s.fee_paise / 100) : ''); const [reference, setReference] = useState(s.invoice_reference || ''); const [note, setNote] = useState('');
  const paise = toPaise(amount);
  const then = async (body: Record<string, unknown>, done: string) => { await run({ order_id: s.order_id, ...body }, done); onClose(); };
  const label = async () => {
    const tab = window.open('', '_blank'); if (!tab) return setError('Allow pop-ups to open the label.');
    tab.opener = null;
    try { const { result } = await marketplacePost<{ result: { url: string } }>('shipping', { action: 'label', order_id: s.order_id }); tab.location.href = result.url; }
    catch (e) { tab.close(); setError(errorText(e, 'Could not open the label.')); onClose(); }
  };
  return (
    <Drawer title={`Shipment for order #${s.display_id ?? s.order_id}`} subtitle={s.vendor_name} onClose={onClose}>
      <div className="cx-stack">
        {s.booking_error ? <Notice tone="bad">{s.booking_error}</Notice> : null}
        <section className="cx-card">
          <dl className="cx-kv">
            <div><dt>Courier says</dt><dd>{s.carrier_status || (s.waybill ? 'Booked' : 'Not booked')}</dd></div>
            <div><dt>Tracking number</dt><dd>{s.waybill || '—'}</dd></div>
            <div><dt>Pickup</dt><dd>{s.pickup_date ? `${formatDate(s.pickup_date)}${s.pickup_status === 'confirmed' ? '' : ', not confirmed'}` : 'Not asked for'}</dd></div>
            <div><dt>Estimate</dt><dd>{money(s.quote_paise)}</dd></div>
            <div><dt>Final bill</dt><dd>{s.fee_final ? `${money(s.fee_paise)}, ${s.invoice_reference}` : 'Not recorded'}</dd></div>
          </dl>
          {write && s.waybill ? <div className="cx-form-actions"><button className="cx-button" disabled={busy} onClick={() => void label()}><ExternalLink size={14} /> Open label</button><button className="cx-button" disabled={busy} onClick={() => void then({ action: 'sync' }, 'Tracking updated.')}>Update tracking</button></div> : null}
        </section>
        {s.status === 'booking' && !s.waybill && write ? <section className="cx-card">
          <div className="cx-card-head"><div><h2>Booking did not finish</h2><p>Search Delhivery One for this order. If there is no shipment, say what you checked and the partner can book again.</p></div></div>
          <label className="cx-field">What did you check?<textarea rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />{note.trim().length < 20 ? <small>At least 20 characters.</small> : null}</label>
          <div className="cx-form-actions"><button className="cx-button primary" disabled={busy || note.trim().length < 20} onClick={() => void then({ action: 'reset_booking', note, confirmed: true }, 'The partner can book again.')}>There is no shipment, allow booking</button></div>
        </section> : null}
        {s.waybill && canMoney ? <form className="cx-card" onSubmit={(e) => { e.preventDefault(); if (paise !== null && window.confirm(`Record a courier bill of ${money(paise)}? It is taken from the partner's payout.`)) void then({ action: 'invoice', revision: s.revision, amount_paise: paise, reference: reference.trim(), note: note.trim(), confirmed: true }, 'Courier bill recorded.'); }}>
          <div className="cx-card-head"><div><h2>{s.fee_final ? 'Correct the courier bill' : 'Record the courier bill'}</h2><p>The rest of the partner payout waits for this. Use the amount on the Delhivery invoice, with tax.</p></div></div>
          <div className="cx-form-grid">
            <label className="cx-field">Amount in ₹<input required inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
            <label className="cx-field">Invoice number<input required minLength={3} maxLength={150} value={reference} onChange={(e) => setReference(e.target.value)} /></label>
            <label className="cx-field span-2">Note for the records<input required minLength={10} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="December invoice, line 14" /></label>
          </div>
          <div className="cx-form-actions"><button className="cx-button primary" disabled={busy || paise === null || reference.trim().length < 3 || note.trim().length < 10}>Record bill</button></div>
        </form> : null}
      </div>
    </Drawer>
  );
}

function PartnersTab({ data, busy, run, write }: Shared) {
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState(''); const [pincode, setPincode] = useState('');
  const partners = data.partners.filter((p) => p.status === 'active');
  return (
    <section className="cx-card flush">
      <div className="cx-card-head padded"><div><h2>Pickup and charges by partner</h2><p>Register the address in Delhivery One first, then type its exact name here. Who pays applies to new orders.</p></div></div>
      <div className="cx-table">
        {partners.map((p) => {
          const pickup = data.pickups.find((x) => x.vendor_id === p.id);
          return editing === p.id ? (
            <form className="mk-pickup-form" key={p.id} onSubmit={async (e) => { e.preventDefault(); if (await run({ action: 'pickup', vendor_id: p.id, name: name.trim(), pincode: pincode.trim() }, `Pickup address saved for ${p.name}.`)) setEditing(null); }}>
              <strong>{p.name}</strong>
              <label className="cx-field">Name in Delhivery One<input autoFocus required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} /></label>
              <label className="cx-field">Pincode<input required inputMode="numeric" pattern="[1-9][0-9]{5}" title="6 digits" maxLength={6} value={pincode} onChange={(e) => setPincode(e.target.value)} /></label>
              <div className="cx-form-actions"><button type="button" className="cx-button ghost" onClick={() => setEditing(null)}>Cancel</button><button className="cx-button primary" disabled={busy}>Save pickup</button></div>
            </form>
          ) : (
            <div className="mk-partner-row" key={p.id}>
              <span className="cx-cell-main"><strong>{p.name}</strong><small>{pickup ? `${pickup.name}, ${pickup.pincode}` : 'No pickup address'}</small></span>
              <select className="cx-select" aria-label={`Who pays delivery for ${p.name}`} disabled={!write || busy} value={p.shipping_payer} onChange={(e) => void run({ action: 'payer', vendor_id: p.id, payer: e.target.value, revision: p.shipping_policy_revision }, `Saved for new orders from ${p.name}.`)}><option value="seller">Partner pays delivery</option><option value="customer">Customer pays delivery</option></select>
              {write ? <button className="cx-button small" disabled={busy} onClick={() => { setEditing(p.id); setName(pickup?.name || ''); setPincode(pickup?.pincode || ''); }}>{pickup ? 'Change pickup' : 'Add pickup'}</button> : null}
            </div>
          );
        })}
        {!partners.length ? <EmptyState title="No active partners" /> : null}
      </div>
    </section>
  );
}

function Account({ data, busy, run, write, money: canMoney }: Shared) {
  const w = data.wallet; const low = w && w.balance_paise < w.alert_paise;
  const [form, setForm] = useState({ account: w?.account || '', balance: w ? String(w.balance_paise / 100) : '', minimum: w ? String(w.minimum_paise / 100) : '', alert: w ? String(w.alert_paise / 100) : '', note: '' });
  const [editing, setEditing] = useState(false);
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  const [balance, minimum, alert] = [toPaise(form.balance), toPaise(form.minimum), toPaise(form.alert)];
  const checks = [...(data.reviews?.locations || []).map((x) => ({ kind: 'location', id: x.name, title: `Pickup address ${x.name}` })), ...(data.reviews?.requests || []).map((x) => ({ kind: 'pickup', id: String(x.id), title: `Pickup at ${x.location_name} on ${formatDate(x.pickup_date)}` }))];
  return (
    <div className="cx-grid two mk-top">
      <section className="cx-card">
        <div className="cx-card-head"><h2>Connection</h2><Pill tone={data.settings.active ? 'good' : 'warn'}>{data.settings.active ? 'On' : data.settings.verified_at ? 'Off' : 'Not connected'}</Pill></div>
        <p className="cx-muted">{data.settings.verified_at ? `Token checked ${formatDate(data.settings.verified_at, true)}.` : 'No API token is saved yet.'} The token is changed in the partner workspace, under Delivery.</p>
        <div className="cx-form-actions mk-left">
          {data.settings.verified_at && write ? <button className="cx-button" disabled={busy} onClick={() => { if (!data.settings.active || window.confirm('Switch Delhivery off? Partners cannot book pickups and tracking stops updating.')) void run({ action: 'enabled', active: !data.settings.active, revision: data.settings.revision }, data.settings.active ? 'Delhivery is off.' : 'Delhivery is on.'); }}>{data.settings.active ? 'Switch off' : 'Switch on'}</button> : null}
          <a className="cx-button ghost" href={PARTNER_CONSOLE_URL} target="_blank" rel="noreferrer"><ExternalLink size={14} /> Partner workspace</a>
        </div>
      </section>
      <section className="cx-card">
        <div className="cx-card-head"><div><h2>Wallet</h2><p>{w ? `${w.account}, checked ${formatDate(w.recorded_at, true)}` : 'Delhivery does not share the balance, so write it here after you check it.'}</p></div>{low ? <Pill tone="bad">{w.balance_paise < w.minimum_paise ? 'Recharge now' : 'Recharge soon'}</Pill> : null}</div>
        {w && !editing ? <div className="mk-money"><strong>{money(w.balance_paise)}</strong><p className="cx-muted">Warns below {money(w.alert_paise)}</p></div> : null}
        {editing ? <form className="cx-stack" onSubmit={async (e) => { e.preventDefault(); if (await run({ action: 'wallet_snapshot', account: form.account.trim(), balance_paise: balance, minimum_paise: minimum, alert_paise: alert, note: form.note.trim() }, 'Balance saved.')) setEditing(false); }}>
          <div className="cx-form-grid">
            <label className="cx-field">Account name<input required minLength={2} maxLength={150} value={form.account} onChange={set('account')} /></label>
            <label className="cx-field">Balance in ₹<input required inputMode="decimal" value={form.balance} onChange={set('balance')} /></label>
            <label className="cx-field">Account minimum in ₹<input required inputMode="decimal" value={form.minimum} onChange={set('minimum')} /></label>
            <label className="cx-field">Warn below, in ₹<input required inputMode="decimal" value={form.alert} onChange={set('alert')} /></label>
            <label className="cx-field span-2">Where you saw it<input required minLength={10} maxLength={500} value={form.note} onChange={set('note')} placeholder="Delhivery One, Finances page" /></label>
          </div>
          <div className="cx-form-actions"><button type="button" className="cx-button ghost" onClick={() => setEditing(false)}>Cancel</button><button className="cx-button primary" disabled={busy || balance === null || minimum === null || alert === null}>Save balance</button></div>
        </form> : <div className="cx-form-actions mk-left">{canMoney ? <button className="cx-button" onClick={() => setEditing(true)}>Record balance</button> : null}<a className="cx-button ghost" href="https://one.delhivery.com/finances/unified" target="_blank" rel="noopener noreferrer"><ExternalLink size={14} /> Delhivery One</a></div>}
      </section>
      {checks.length ? <section className="cx-card mk-wide">
        <div className="cx-card-head"><div><h2>Delhivery did not confirm these</h2><p>Look each one up in Delhivery One, then say what it shows.</p></div></div>
        {checks.map((c) => <CheckRow key={`${c.kind}:${c.id}`} check={c} busy={busy} run={run} editable={write} />)}
      </section> : null}
    </div>
  );
}

function CheckRow({ check, busy, run, editable }: { check: { kind: string; id: string; title: string }; busy: boolean; run: Run; editable: boolean }) {
  const [outcome, setOutcome] = useState<'confirmed' | 'absent' | ''>(''); const [note, setNote] = useState(''); const [carrier, setCarrier] = useState('');
  return (
    <form className="mo-payout cx-stack" onSubmit={(e) => { e.preventDefault(); void run({ action: 'resolve_dispatch', kind: check.kind, id: check.id, outcome, note: note.trim(), ...(carrier.trim() ? { carrier_id: carrier.trim() } : {}), confirmed: true }, 'Saved.'); }}>
      <div className="cx-card-head"><strong>{check.title}</strong>{editable ? <Segmented label="What Delhivery shows" value={outcome} onChange={setOutcome} options={[{ id: 'confirmed', label: 'It is there' }, { id: 'absent', label: 'It is not there' }]} /> : null}</div>
      {outcome ? <>
        {outcome === 'confirmed' && check.kind === 'pickup' ? <label className="cx-field">Delhivery pickup ID<input inputMode="numeric" pattern="[1-9][0-9]*" title="Numbers only" value={carrier} onChange={(e) => setCarrier(e.target.value)} /></label> : null}
        <label className="cx-field">What did you check?<input required minLength={20} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />{note.trim().length < 20 ? <small>At least 20 characters.</small> : null}</label>
        <div className="cx-form-actions"><button className="cx-button primary" disabled={busy || note.trim().length < 20}>Save answer</button></div>
      </> : null}
    </form>
  );
}
