'use client';

import { useCallback, useEffect, useState } from 'react';
import { CalendarClock, Copy, RefreshCcw } from 'lucide-react';
import { PlanModel, addDaysIso, apiRequest, todayIso } from '../lib';
import { Pill, errorText } from '../ui';
import { ChargeSchedule, approvalMessage, changeEffect, dayLabel, istDay, rupees, scheduleNote, scheduleTitle, timeLabel } from './next-charge-lib';
import SalesDiscountCard from './sales-discount';

type Reply = { schedule: ChargeSchedule; result?: 'changed' | 'needs_approval' | 'withdrawn' | 'saved' | 'removed'; note?: string | null };

/** Plan tab: when this cafe is charged next, moving that date, and any discount. */
export default function NextCharge({ vendorId, cafeName, plans, canChange, refreshKey, onChanged }: {
  vendorId: number; cafeName: string; plans: PlanModel[]; canChange: boolean; refreshKey?: unknown; onChanged?: () => void;
}) {
  const [schedule, setSchedule] = useState<ChargeSchedule | null>(null);
  const [editing, setEditing] = useState(false);
  const [day, setDay] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const path = `admin/vendors/${vendorId}/subscriptions/schedule`;

  const load = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      setSchedule((await apiRequest<Reply>(path)).schedule);
    } catch (e) {
      setError(errorText(e, 'Could not load the next charge date.'));
    } finally {
      setBusy(false);
    }
  }, [path]);

  useEffect(() => { void load(); }, [load, refreshKey]);

  const send = async (url: string, body: object) => {
    setBusy(true);
    setError('');
    setDone('');
    try {
      const data = await apiRequest<Reply>(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      setSchedule(data.schedule);
      setEditing(false);
      if (data.result === 'changed') { setDone(`Date changed to ${dayLabel(data.schedule.next_date)}.`); onChanged?.(); }
      if (data.result === 'withdrawn') setDone('Change cancelled. Autopay stays as it is.');
    } catch (e) {
      setError(errorText(e, 'Could not change the date. Refresh and try again.'));
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(approvalMessage(schedule!, cafeName));
      setDone('Message copied. Send it to the cafe owner.');
    } catch {
      setError('Could not copy. Open the link and copy it from there.');
    }
  };

  const s = schedule;
  const effect = s ? changeEffect(s, day) : '';
  return (<>
    <section className="e2e-card next-charge">
      <h3><CalendarClock size={16} /> {s && s.mode !== 'none' ? scheduleTitle(s) : 'Next deduction'}</h3>
      {error ? <div className="action-notice bad" role="alert">{error}</div> : null}
      {done ? <div className="action-notice good" role="status">{done}</div> : null}
      {!s && busy ? <div className="action-notice">Loading…</div> : null}
      {s?.mode === 'none' ? <p>No active plan, so nothing is due. Apply a plan below.</p> : null}

      {s && s.mode !== 'none' ? <>
        <div className="next-charge-date">
          <strong>{dayLabel(s.next_date)}</strong>
          <Pill tone={s.mode !== 'autopay' ? 'neutral' : s.autopay_status === 'pending' ? 'warn' : 'good'}>{s.mode !== 'autopay' ? 'Autopay off' : s.autopay_status === 'pending' ? 'Payment retrying' : 'Autopay on'}</Pill>
          {s.plan_notice ? <Pill tone={s.plan_notice.kept ? 'neutral' : 'warn'}>{s.plan_notice.kept ? 'Chose to keep old plan' : s.plan_notice.can_keep ? 'Old plan, not answered yet' : 'Plan withdrawn, must choose a new one'}</Pill> : null}
        </div>
        <p>{scheduleNote(s)}</p>
      </> : null}

      {s?.pending ? <div className="next-charge-pending">
        <p><b>Waiting for the cafe to approve {s.pending.amount_paise !== undefined && s.pending.amount_paise !== s.amount_paise ? `${rupees(s.pending.amount_paise)} from ` : ''}{dayLabel(s.pending.date)}.</b> Until then autopay stays at {rupees(s.amount_paise)} on {dayLabel(s.next_date)}. The link works until {timeLabel(s.pending.approve_by)}.</p>
        <div className="inline-actions">
          {s.pending.link ? <button disabled={busy} onClick={() => void copy()}><Copy size={14} /> Copy message with link</button> : null}
          {s.pending.link ? <a className="cx-button small ghost" href={s.pending.link} target="_blank" rel="noreferrer">Open link</a> : null}
          {canChange ? <button className="danger" disabled={busy} onClick={() => void send(`${path}/withdraw`, {})}>Cancel this change</button> : null}
        </div>
      </div> : null}

      {editing && s ? <div className="next-charge-edit">
        <label>New date<input type="date" value={day} min={todayIso()} max={addDaysIso(366)} disabled={busy} onChange={(e) => setDay(e.target.value)} /></label>
        {effect ? <p>{effect}</p> : null}
        <div className="inline-actions">
          <button disabled={busy || !effect} onClick={() => void send(path, { date: day })}>{busy ? 'Saving…' : s.mode === 'autopay' ? 'Create approval link' : 'Change date'}</button>
          <button disabled={busy} onClick={() => setEditing(false)}>Cancel</button>
        </div>
      </div> : <div className="inline-actions">
        {canChange && s && s.mode !== 'none' ? <button disabled={busy} onClick={() => { setDay(istDay(s.next_date)); setDone(''); setEditing(true); }}>Change date</button> : null}
        <button disabled={busy} onClick={() => void load()}><RefreshCcw size={14} /> Refresh</button>
      </div>}
    </section>
    {s?.discount ? <SalesDiscountCard schedule={s} path={`admin/vendors/${vendorId}/subscriptions/discount`} plans={plans} canChange={canChange}
      onReply={(next) => { setDone(''); setSchedule(next); onChanged?.(); }} /> : null}
  </>);
}
