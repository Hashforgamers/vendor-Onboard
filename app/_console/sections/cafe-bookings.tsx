'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarClock, RefreshCcw, Trash2 } from 'lucide-react';
import { apiRequest, classNames } from '../lib';
import { Pager, Pill, SearchField, Segmented, errorText, useDebounced } from '../ui';
import {
  BookingOptions, BookingPage, BookingView, CafeBooking, DiscardResult, PAGE_SIZE, RefundChoice,
  bookings as count, clock, discardText, indiaToday, refundChoices, viewTone, whenLabel,
} from './cafe-bookings-lib';

const json = { 'Content-Type': 'application/json' };
const VIEWS: Array<{ id: BookingView; label: string }> = [
  { id: 'upcoming', label: 'Upcoming' }, { id: 'live', label: 'Playing now' }, { id: 'past', label: 'Past' }, { id: 'discarded', label: 'Discarded' },
];

/** Bookings tab: every booking of a cafe. Change the time or station of one, or discard it. */
export default function CafeBookings({ vendorId, canWrite }: { vendorId: number; canWrite: boolean }) {
  const [view, setView] = useState<BookingView>('upcoming');
  const [search, setSearch] = useState('');
  const [date, setDate] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<BookingPage | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const term = useDebounced(search);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const turn = ++latest.current;  // a slow older answer must not replace a newer one
    setBusy(true);
    setError('');
    try {
      const query = new URLSearchParams({ view, page: String(page) });
      if (term.trim()) query.set('search', term.trim());
      if (date) query.set('date', date);
      const next = await apiRequest<BookingPage>(`admin/vendors/${vendorId}/bookings?${query}`);
      if (turn === latest.current) setData(next);
    } catch (e) {
      if (turn === latest.current) { setData(null); setError(errorText(e, 'Could not load this cafe\'s bookings.')); }
    } finally {
      if (turn === latest.current) setBusy(false);
    }
  }, [vendorId, view, term, date, page]);

  useEffect(() => { void load(); }, [load]);

  const show = (change: () => void) => { change(); setPage(1); setNotice(''); };
  const done = (text: string) => { setNotice(text); void load(); };
  const list = data?.bookings || [];

  return (
    <section className="e2e-card cafe-bookings">
      <h3>Bookings</h3>
      <Segmented label="Bookings to show" value={view} onChange={(v) => show(() => setView(v))}
        options={VIEWS.map((v) => ({ ...v, count: data?.counts[v.id] }))} />
      <div className="cafe-bookings-filters">
        <SearchField value={search} onChange={(v) => show(() => setSearch(v))} placeholder="Name, phone, booking ID or code" />
        <input type="date" aria-label="Booking date" value={date} onChange={(e) => show(() => setDate(e.target.value))} />
        {date ? <button type="button" onClick={() => show(() => setDate(''))}>All dates</button> : null}
        <button type="button" disabled={busy} onClick={() => void load()}><RefreshCcw size={14} /> Refresh</button>
      </div>

      {error ? <div className="action-notice bad" role="alert">{error}</div> : null}
      {notice ? <div className="action-notice good" role="status">{notice}</div> : null}
      {!data && busy ? <div className="action-notice">Loading bookings…</div> : null}
      {data && !list.length ? <p className="cafe-bookings-empty">{term || date ? 'No booking matches.' : { upcoming: 'No upcoming bookings.', live: 'Nobody is playing right now.', past: 'No past bookings.', discarded: 'No discarded bookings.' }[view]}</p> : null}

      {list.length ? <BookingList key={`${view}:${term}:${date}:${page}`} bookings={list} busy={busy} canWrite={canWrite} cafeOf={() => vendorId} onOpen={() => setNotice('')} onDone={done} /> : null}
      {view === 'live' && list.length ? <p>A running session can&apos;t be changed or discarded here. Ask the cafe to end it first.</p> : null}
      <Pager loading={busy} onPage={(p) => { setPage(p); setNotice(''); }}
        pagination={data ? { page: data.page, per_page: PAGE_SIZE, total: data.total, total_pages: data.pages } : null} />
    </section>
  );
}

/** Rows of bookings with Change and Discard, for one cafe or for all of them. */
export function BookingList<T extends CafeBooking>({ bookings, busy, canWrite, cafeOf, cafeLink, onOpen, onDone }: {
  bookings: T[]; busy: boolean; canWrite: boolean; cafeOf: (booking: T) => number; cafeLink?: (booking: T) => React.ReactNode; onOpen: () => void; onDone: (text: string) => void;
}) {
  const [open, setOpen] = useState<{ id: number; mode: 'edit' | 'discard' } | null>(null);
  const toggle = (id: number, mode: 'edit' | 'discard') => { onOpen(); setOpen(open?.id === id && open.mode === mode ? null : { id, mode }); };
  const done = (text: string) => { setOpen(null); onDone(text); };
  return (
    <ul className={classNames('cafe-bookings-list', busy && 'loading')}>
      {bookings.map((b) => {
        const mode = open?.id === b.booking_id ? open.mode : null;
        const vendorId = cafeOf(b);
        return (
          <li key={b.booking_id} className={mode ? 'open' : ''}>
            <div className="cafe-booking">
              <div className="cafe-booking-main">
                <strong>{b.customer.name}{b.players > 1 ? ` · ${b.players} players` : ''}</strong>
                <span>{whenLabel(b)}{cafeLink ? <> at {cafeLink(b)}</> : null}</span>
                <small>#{b.booking_id} · {b.device}{b.stations.length ? ` · ${b.stations.join(', ')}` : ''} · {b.source}{b.customer.phone ? ` · ${b.customer.phone}` : ''}</small>
              </div>
              <div className="cafe-booking-side">
                <Pill tone={viewTone(b)}>{b.status_label}</Pill>
                <small>{b.payment.label}{b.payment.status !== 'unknown' ? ` · ${b.payment.method_label}` : ''}</small>
              </div>
              {canWrite && (b.can_change_time || b.can_change_station || b.can_discard) ? <div className="cafe-booking-actions">
                {b.can_change_time || b.can_change_station ? <button type="button" aria-expanded={mode === 'edit'} onClick={() => toggle(b.booking_id, 'edit')}><CalendarClock size={14} /> Change</button> : null}
                {b.can_discard ? <button type="button" className="danger" aria-expanded={mode === 'discard'} onClick={() => toggle(b.booking_id, 'discard')}><Trash2 size={14} /> Discard</button> : null}
              </div> : null}
            </div>
            {mode === 'edit' ? <ChangeBooking vendorId={vendorId} booking={b} onDone={done} /> : null}
            {mode === 'discard' ? <DiscardBooking vendorId={vendorId} booking={b} onDone={done} onCancel={() => setOpen(null)} /> : null}
          </li>
        );
      })}
    </ul>
  );
}

function ChangeBooking({ vendorId, booking, onDone }: { vendorId: number; booking: CafeBooking; onDone: (text: string) => void }) {
  const [day, setDay] = useState(booking.date || indiaToday());
  const [options, setOptions] = useState<BookingOptions | null>(null);
  const [slotId, setSlotId] = useState<number | null>(null);
  const [consoleId, setConsoleId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const base = `admin/vendors/${vendorId}/bookings/${booking.booking_id}`;

  useEffect(() => {
    let stale = false;
    setOptions(null);
    setSlotId(null);
    setError('');
    if (!day) return;
    apiRequest<BookingOptions>(`${base}/options?date=${day}`)
      .then((next) => { if (!stale) setOptions(next); })
      .catch((e) => { if (!stale) setError(errorText(e, 'Could not load the free times.')); });
    return () => { stale = true; };
  }, [base, day]);

  const save = async (body: Record<string, unknown>, what: string) => {
    setSaving(true);
    setError('');
    try {
      const { booking: after } = await apiRequest<{ booking: CafeBooking }>(base, { method: 'PATCH', headers: json, body: JSON.stringify(body) });
      onDone(`Booking #${booking.booking_id} ${what === 'time' ? `moved to ${whenLabel(after)}` : `moved to ${after.stations.join(', ')}`}. The cafe's dashboard is updated.`);
    } catch (e) {
      setError(errorText(e, 'Could not save. Refresh the list and try again.'));
      setSaving(false);
    }
  };

  return (
    <div className="cafe-booking-panel">
      {error ? <div className="action-notice bad" role="alert">{error}</div> : null}
      <h4>Time</h4>
      {booking.can_change_time ? <>
        <input type="date" aria-label="New date" value={day} min={indiaToday()} disabled={saving} onChange={(e) => setDay(e.target.value)} />
        {!options && !error && day ? <p>Loading times…</p> : null}
        {options && !options.slots.length ? <p>No slots left on this day.</p> : null}
        {options?.slots.length ? <div className="cafe-booking-options" role="group" aria-label="New time">
          {options.slots.map((s) => <button key={s.slot_id} type="button" aria-pressed={slotId === s.slot_id} disabled={saving || !s.available} title={s.current ? 'Booked time' : s.available ? `${s.free} free` : 'Full'}
            className={slotId === s.slot_id ? 'picked' : ''} onClick={() => setSlotId(slotId === s.slot_id ? null : s.slot_id)}>{clock(s.start_time)}{s.current ? ' (now)' : s.available ? '' : ' (full)'}</button>)}
        </div> : null}
        <div className="inline-actions"><button type="button" disabled={saving || slotId === null} onClick={() => void save({ slot_id: slotId, date: day }, 'time')}>{saving && slotId !== null ? 'Saving…' : 'Save new time'}</button></div>
        <p>The price stays the same. {booking.session_booking_ids.length > 1 ? `This player booked ${booking.session_booking_ids.length} slots together; only this one moves.` : ''}</p>
      </> : <p>{booking.time_block}</p>}

      <h4>Station</h4>
      {booking.can_change_station ? <>
        {options && !options.stations.length ? <p>No other station of this type.</p> : null}
        {options?.stations.length ? <div className="cafe-booking-options" role="group" aria-label="New station">
          {options.stations.map((s) => {
            const current = booking.station_ids.includes(s.console_id);
            return <button key={s.console_id} type="button" aria-pressed={consoleId === s.console_id} disabled={saving || current || !s.free}
              className={consoleId === s.console_id ? 'picked' : ''} onClick={() => setConsoleId(consoleId === s.console_id ? null : s.console_id)}>{s.name}{current ? ' (now)' : s.free ? '' : ' (busy)'}</button>;
          })}
        </div> : null}
        <div className="inline-actions"><button type="button" disabled={saving || consoleId === null} onClick={() => void save({ console_id: consoleId }, 'station')}>{saving && consoleId !== null ? 'Saving…' : 'Save new station'}</button></div>
      </> : <p>{booking.station_block}</p>}
    </div>
  );
}

function DiscardBooking({ vendorId, booking, onDone, onCancel }: { vendorId: number; booking: CafeBooking; onDone: (text: string) => void; onCancel: () => void }) {
  const session = booking.session_booking_ids;
  const [all, setAll] = useState(session.length > 1);
  const [refund, setRefund] = useState<RefundChoice | null>(booking.refundable > 0 ? null : 'none');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const ids = all ? session : [booking.booking_id];

  const discard = async () => {
    setSaving(true);
    setError('');
    try {
      onDone(discardText(await apiRequest<DiscardResult>(`admin/vendors/${vendorId}/bookings/discard`, {
        method: 'POST', headers: json, body: JSON.stringify({ booking_ids: ids, refund, reason: reason.trim() }),
      })));
    } catch (e) {
      setError(errorText(e, 'Could not discard. Refresh the list before you try again.'));
      setSaving(false);
    }
  };

  return (
    <div className="cafe-booking-panel" role="group" aria-label={`Discard booking ${booking.booking_id}`}>
      {error ? <div className="action-notice bad" role="alert">{error}</div> : null}
      {session.length > 1 ? <fieldset disabled={saving}>
        <legend>{booking.customer.name} booked {session.length} slots together</legend>
        <label><input type="radio" name={`scope-${booking.booking_id}`} checked={all} onChange={() => setAll(true)} /><span>Discard all {session.length}</span></label>
        <label><input type="radio" name={`scope-${booking.booking_id}`} checked={!all} onChange={() => setAll(false)} /><span>Only this slot</span></label>
      </fieldset> : null}
      <fieldset disabled={saving}>
        <legend>Payment</legend>
        {refundChoices(booking).map((c) => <label key={c.id}><input type="radio" name={`refund-${booking.booking_id}`} checked={refund === c.id} onChange={() => setRefund(c.id)} /><span>{c.label}<small>{c.hint}</small></span></label>)}
      </fieldset>
      {booking.payment.method === 'monthly_credit' ? <div className="action-notice warn">This was put on the player&apos;s credit tab at the cafe. Discarding does not take it off the tab; ask the cafe to adjust it.</div> : null}
      <label className="cafe-booking-reason">Reason<input value={reason} maxLength={200} disabled={saving} placeholder="For example: test booking" onChange={(e) => setReason(e.target.value)} /></label>
      <p>The slot opens up for others and the cafe&apos;s dashboard updates. This can&apos;t be undone, and the player is not messaged.</p>
      <div className="inline-actions">
        <button type="button" className="danger" disabled={saving || !refund || reason.trim().length < 3} onClick={() => void discard()}>{saving ? 'Discarding…' : `Discard ${count(ids.length)}`}</button>
        <button type="button" disabled={saving} onClick={onCancel}>Keep it</button>
      </div>
    </div>
  );
}
