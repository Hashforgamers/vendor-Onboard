'use client';

/* Bookings of every cafe, and the refunds someone still has to send. hfg-booking owns the data;
   hfg-onboard checks the role and forwards these calls. */

import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCcw } from 'lucide-react';
import { apiRequest, classNames } from '../lib';
import type { SectionProps } from '../shell';
import { Notice, PageHeader, Pager, Pill, SearchField, Segmented, SkeletonRows, Tabs, errorText, formatDate, relativeTime, useDebounced, useMember } from '../ui';
import { BookingList } from './cafe-bookings';
import VendorDetailModal from './cafe-drawer';
import { AnyCafePage, BookingRefund, RefundHolder, RefundPage, dayLabel, indiaToday, rupees } from './cafe-bookings-lib';

type OpenCafe = (vendorId: number) => void;
const post = (body: unknown) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export default function BookingsSection({ tab: routeTab, navigate }: SectionProps) {
  const [tab, setTab] = useState<'bookings' | 'refunds'>(routeTab === 'refunds' ? 'refunds' : 'bookings');
  const [cafe, setCafe] = useState<number | null>(null);
  // The cafe drawer can change bookings too, so the list reloads when it closes.
  const [version, setVersion] = useState(0);
  const close = useCallback(() => { setCafe(null); setVersion((v) => v + 1); }, []);
  return (
    <div className="cx-stack">
      <PageHeader title="Bookings and refunds" />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'bookings', label: 'All bookings' }, { id: 'refunds', label: 'Refunds' }]} />
      {tab === 'bookings' ? <AllBookings version={version} onCafe={setCafe} /> : <Refunds version={version} onCafe={setCafe} />}
      {cafe ? <VendorDetailModal vendor={{ vendor_id: cafe }} initialTab="bookings" onClose={close} onChanged={() => undefined} navigate={navigate} /> : null}
    </div>
  );
}

/** Loads a page of a list; a slow older answer never replaces a newer one. */
function useList<T>(path: string, version: number, fallback: string) {
  const [data, setData] = useState<T | null>(null);
  const [busy, setBusy] = useState(true); const [error, setError] = useState('');
  const latest = useRef(0);
  const load = useCallback(async () => {
    const turn = ++latest.current;
    setBusy(true); setError('');
    try { const next = await apiRequest<T>(path); if (turn === latest.current) setData(next); }
    catch (e) { if (turn === latest.current) { setData(null); setError(errorText(e, fallback)); } }
    finally { if (turn === latest.current) setBusy(false); }
  }, [path, fallback]);
  useEffect(() => { void load(); }, [load, version]);
  return { data, busy, error, load, setError };
}

const STATES = [{ id: 'all', label: 'All' }, { id: 'active', label: 'Active' }, { id: 'discarded', label: 'Discarded' }] as const;

function AllBookings({ version, onCafe }: { version: number; onCafe: OpenCafe }) {
  const { can } = useMember();
  const [state, setState] = useState<(typeof STATES)[number]['id']>('all');
  const [search, setSearch] = useState(''); const term = useDebounced(search.trim());
  const [date, setDate] = useState(indiaToday());
  const [page, setPage] = useState(1);
  const [notice, setNotice] = useState('');
  const params = new URLSearchParams({ state, page: String(page) });
  if (term) params.set('search', term);
  if (date) params.set('date', date);
  const { data, busy, error, load } = useList<AnyCafePage>(`admin/bookings?${params}`, version, 'Could not load the bookings.');
  const show = (change: () => void) => { change(); setPage(1); setNotice(''); };
  // A search looks at every day, because support rarely knows the date.
  const find = (value: string) => show(() => { if (value && !search) setDate(''); if (!value) setDate(indiaToday()); setSearch(value); });

  return (
    <section className="e2e-card cafe-bookings">
      <Segmented label="Bookings to show" value={state} onChange={(v) => show(() => setState(v))} options={[...STATES]} />
      <div className="cafe-bookings-filters">
        <SearchField value={search} onChange={find} placeholder="Player, phone, email, booking ID or code" />
        <input type="date" aria-label="Booking date" value={date} onChange={(e) => show(() => setDate(e.target.value || (search ? '' : indiaToday())))} />
        {date && search ? <button type="button" onClick={() => show(() => setDate(''))}>All dates</button> : null}
        {!search && date !== indiaToday() ? <button type="button" onClick={() => show(() => setDate(indiaToday()))}>Today</button> : null}
        <button type="button" disabled={busy} onClick={() => void load()}><RefreshCcw size={14} /> Refresh</button>
      </div>
      {error ? <div className="action-notice bad" role="alert">{error}</div> : null}
      {notice ? <div className="action-notice good" role="status">{notice}</div> : null}
      {!data && busy ? <SkeletonRows rows={5} columns={3} /> : null}
      {data && !data.bookings.length ? <p className="cafe-bookings-empty">{term ? 'No booking matches.' : `No bookings on ${dayLabel(data.date)}.`}</p> : null}
      {data?.bookings.length ? <BookingList key={params.toString()} bookings={data.bookings} busy={busy} canWrite={can('cafes.write')} cafeOf={(b) => b.vendor_id} onOpen={() => setNotice('')} onDone={(text) => { setNotice(text); void load(); }}
        cafeLink={(b) => <CafeLink id={b.vendor_id} name={b.cafe_name} onCafe={onCafe} />} /> : null}
      <Pager loading={busy} onPage={(p) => { setPage(p); setNotice(''); }} pagination={data ? { page: data.page, per_page: data.per_page, total: data.total, total_pages: data.pages } : null} />
    </section>
  );
}

const CafeLink = ({ id, name, onCafe }: { id: number; name: string; onCafe: OpenCafe }) => <button type="button" className="cx-inline-link" onClick={() => onCafe(id)}>{name}</button>;

function Refunds({ version, onCafe }: { version: number; onCafe: OpenCafe }) {
  const { can } = useMember();
  const [holder, setHolder] = useState<RefundHolder>('hash');
  const [status, setStatus] = useState<'pending' | 'sent'>('pending');
  const [search, setSearch] = useState(''); const term = useDebounced(search.trim());
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<number | null>(null);
  const [notice, setNotice] = useState('');
  const params = new URLSearchParams({ status, holder, page: String(page) });
  if (term) params.set('search', term);
  const { data, busy, error, load, setError } = useList<RefundPage>(`admin/booking-refunds?${params}`, version, 'Could not load the refunds.');
  const show = (change: () => void) => { change(); setPage(1); setOpen(null); setNotice(''); };
  const waiting = data?.counts[holder];

  return (
    <section className="e2e-card cafe-bookings">
      <Segmented label="Who gives the money back" value={holder} onChange={(v) => show(() => setHolder(v))} options={[{ id: 'hash', label: 'Hash sends', count: data?.counts.hash.count }, { id: 'cafe', label: 'Cafe gives back', count: data?.counts.cafe.count }]} />
      <p>{holder === 'hash' ? 'The player paid online, so Hash holds the money. Send it in Razorpay, then write the refund ID here. Nothing is sent from this page.' : 'The player paid at the cafe, so the cafe gives the money back. Mark it when the cafe says it is done.'}{waiting?.count ? ` ${rupees(waiting.amount)} still to give back.` : ''}</p>
      <div className="cafe-bookings-filters">
        <Segmented label="Refunds to show" value={status} onChange={(v) => show(() => setStatus(v))} options={[{ id: 'pending', label: 'To send' }, { id: 'sent', label: 'Sent' }]} />
        <SearchField value={search} onChange={(v) => show(() => setSearch(v))} placeholder="Player, phone, cafe, booking ID or reference" />
        <button type="button" disabled={busy} onClick={() => void load()}><RefreshCcw size={14} /> Refresh</button>
      </div>
      <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
      <Notice tone="good" onClose={() => setNotice('')}>{notice}</Notice>
      {!data && busy ? <SkeletonRows rows={5} columns={3} /> : null}
      {data && !data.refunds.length ? <p className="cafe-bookings-empty">{term ? 'No refund matches.' : status === 'pending' ? 'No refunds are waiting.' : 'No refunds yet.'}</p> : null}
      {data?.refunds.length ? <ul className={classNames('cafe-bookings-list', busy && 'loading')}>
        {data.refunds.map((r) => (
          <li key={r.id} className={open === r.id ? 'open' : ''}>
            <div className="cafe-booking">
              <div className="cafe-booking-main">
                <strong>{rupees(r.amount)} to {r.customer.name}</strong>
                <span>Booking #{r.booking_id} at <CafeLink id={r.vendor_id} name={r.cafe_name} onCafe={onCafe} />, paid with {r.method_label}</span>
                <small>{[r.customer.phone, r.customer.email].filter(Boolean).join(' · ') || 'No contact saved'}{r.payment_id ? ` · Razorpay payment ${r.payment_id}` : ''}</small>
              </div>
              <div className="cafe-booking-side">
                {status === 'sent' ? <><Pill tone="good">Sent</Pill><small>{formatDate(r.sent_at, true)}{r.reference ? ` · ${r.reference}` : ''}</small></>
                  : <><Pill tone="warn">Waiting {relativeTime(r.created_at).replace(' ago', '')}</Pill><small>{r.created_by ? `Discarded by ${r.created_by}` : formatDate(r.created_at, true)}</small></>}
              </div>
              {can('money.write') && (status === 'pending' || r.reference) ? <div className="cafe-booking-actions"><button type="button" aria-expanded={open === r.id} onClick={() => { setNotice(''); setOpen(open === r.id ? null : r.id); }}>{status === 'pending' ? 'Mark as sent' : 'Not sent after all'}</button></div> : null}
            </div>
            {open === r.id ? <RefundForm refund={r} sent={status === 'sent'} onDone={(text) => { setOpen(null); setNotice(text); void load(); }} /> : null}
          </li>))}
      </ul> : null}
      {!can('money.write') ? <p>Marking a refund as sent needs a Finance, Admin or Owner account.</p> : null}
      <Pager loading={busy} onPage={(p) => { setPage(p); setOpen(null); }} pagination={data ? { page: data.page, per_page: data.per_page, total: data.total, total_pages: data.pages } : null} />
    </section>
  );
}

function RefundForm({ refund, sent, onDone }: { refund: BookingRefund; sent: boolean; onDone: (text: string) => void }) {
  const [value, setValue] = useState(''); const [saving, setSaving] = useState(false); const [error, setError] = useState('');
  const min = sent ? 3 : 4;
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setSaving(true); setError('');
    try {
      await apiRequest(`admin/booking-refunds/${refund.id}/${sent ? 'reopen' : 'sent'}`, post(sent ? { reason: value.trim() } : { reference: value.trim() }));
      onDone(sent ? `The refund for booking #${refund.booking_id} is waiting again.` : `${rupees(refund.amount)} for booking #${refund.booking_id} is marked as sent.`);
    } catch (cause) { setError(errorText(cause, 'Could not save. Refresh the list and try again.')); setSaving(false); }
  };
  return (
    <form className="cafe-booking-panel" onSubmit={save}>
      {error ? <div className="action-notice bad" role="alert">{error}</div> : null}
      <label className="cafe-booking-reason">{sent ? 'Why is it not sent?' : 'Refund ID or bank reference'}<input required autoFocus minLength={min} maxLength={sent ? 200 : 100} disabled={saving} value={value} placeholder={sent ? 'For example: wrong booking' : 'For example: rfnd_… or the UPI reference'} onChange={(e) => setValue(e.target.value)} /></label>
      <div className="inline-actions"><button disabled={saving || value.trim().length < min}>{saving ? 'Saving…' : sent ? 'Move back to waiting' : `Mark ${rupees(refund.amount)} as sent`}</button></div>
    </form>
  );
}
