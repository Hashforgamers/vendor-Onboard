'use client';

import { useState } from 'react';
import { BadgePercent } from 'lucide-react';
import { PlanModel, apiRequest } from '../lib';
import { Pill, errorText } from '../ui';
import { ChargeSchedule, DiscountForm, dayLabel, discountLeft, discountPreview, discountScope, rupees } from './next-charge-lib';

type Reply = { schedule: ChargeSchedule; result: 'saved' | 'needs_approval' | 'removed'; note?: string | null };
const EMPTY: DiscountForm = { kind: 'percent', value: '', plan: '', cycle: '', payments: '3', reason: '' };

/** Plan tab: a special price sales agreed with this cafe. */
export default function SalesDiscountCard({ schedule: s, path, plans, canChange, onReply }: {
  schedule: ChargeSchedule; path: string; plans: PlanModel[]; canChange: boolean; onReply: (schedule: ChargeSchedule) => void;
}) {
  const [form, setForm] = useState<DiscountForm | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const { ready, current, history, autopay_waiting: waiting } = s.discount!;
  const sold = plans.filter((plan) => plan.enabled && !plan.legacy && plan.monthly > 0);
  const planName = (code: string) => plans.find((plan) => plan.code === code)?.name || code.replaceAll('_', ' ');
  const preview = form ? discountPreview(form, plans) : null;
  const set = (change: Partial<DiscountForm>) => setForm((old) => ({ ...old!, ...change }));

  const send = async (url: string, body: object) => {
    setBusy(true);
    setError('');
    setDone('');
    try {
      const data = await apiRequest<Reply>(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      setForm(null);
      if (data.note) setError(data.note);
      else setDone(data.result === 'removed' ? 'Discount removed.' : data.result === 'needs_approval' ? 'Saved. Send the cafe the approval link above so autopay takes the new price.' : 'Saved. The cafe sees the new price the next time it pays.');
      onReply(data.schedule);
    } catch (e) {
      setError(errorText(e, 'Could not save the discount. Refresh and try again.'));
    } finally {
      setBusy(false);
    }
  };

  const save = () => void send(path, {
    kind: form!.kind, [form!.kind === 'percent' ? 'percent' : 'price']: Number(form!.value), package_code: form!.plan || null,
    billing_cycle: form!.cycle || null, payments: form!.payments ? Number(form!.payments) : null, reason: form!.reason.trim(),
  });
  const remove = () => {
    if (window.confirm('Remove this discount? The cafe pays the regular price from its next payment. An autopay it already approved keeps its price.')) void send(`${path}/remove`, {});
  };

  return (
    <section className="e2e-card sales-discount">
      <h3><BadgePercent size={16} /> Discount</h3>
      {error ? <div className="action-notice bad" role="alert">{error}</div> : null}
      {done ? <div className="action-notice good" role="status">{done}</div> : null}
      {!ready ? <p>Discounts need the database update sql/20261224_subscription_discounts.sql first.</p> : null}
      {current ? <>
        <div className="next-charge-date"><strong>{current.label}</strong><Pill tone="good">{discountLeft(current)}</Pill></div>
        <p>{discountScope(current, planName)}. {current.reason}. Given by {current.created_by} on {dayLabel(current.created_at)}.</p>
      </> : ready ? <p>This cafe pays the regular price.</p> : null}
      {waiting ? <div className="action-notice" role="status">Autopay still takes {rupees(s.amount_paise)}. The cafe must approve the new price once.</div> : null}

      {form ? <div className="sales-discount-form">
        <div className="form-grid-compact four">
          <label>Type<select value={form.kind} disabled={busy} onChange={(e) => set({ kind: e.target.value as DiscountForm['kind'], value: '', ...(e.target.value === 'fixed' ? { plan: form.plan || sold[0]?.code || '', cycle: form.cycle || 'monthly' } : {}) })}><option value="percent">% off</option><option value="fixed">Fixed price</option></select></label>
          <label>{form.kind === 'percent' ? '% off' : 'Price in ₹ per period'}<input type="number" min="1" max={form.kind === 'percent' ? 95 : undefined} value={form.value} disabled={busy} onChange={(e) => set({ value: e.target.value })} placeholder={form.kind === 'percent' ? '20' : '1999'} /></label>
          <label>Plan<select value={form.plan} disabled={busy} onChange={(e) => set({ plan: e.target.value })}>{form.kind === 'percent' ? <option value="">Every plan</option> : null}{sold.map((plan) => <option key={plan.code} value={plan.code}>{plan.name}</option>)}</select></label>
          <label>Billing<select value={form.cycle} disabled={busy} onChange={(e) => set({ cycle: e.target.value })}>{form.kind === 'percent' ? <option value="">Any</option> : null}<option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="yearly">Yearly</option></select></label>
          <label>Lasts<select value={form.payments} disabled={busy} onChange={(e) => set({ payments: e.target.value })}><option value="1">1 payment</option><option value="2">2 payments</option><option value="3">3 payments</option><option value="6">6 payments</option><option value="12">12 payments</option><option value="">Until removed</option></select></label>
        </div>
        <label>Reason<input value={form.reason} maxLength={300} disabled={busy} onChange={(e) => set({ reason: e.target.value })} placeholder="Who agreed it and why. The cafe does not see this." /></label>
        {preview?.text ? <p>{preview.ok ? <b>{preview.text}</b> : preview.text}{preview.ok && form.kind === 'fixed' ? ' Extra PCs are added at the regular price.' : ''}</p> : null}
        {preview?.ok && form.payments ? <p>{form.payments === '1' ? 'The cafe pays this one itself, then turns on autopay at the regular price.' : 'If the cafe uses autopay, it ends with the discount. The cafe then turns it on again at the regular price.'}</p> : null}
        <div className="inline-actions">
          <button disabled={busy || !preview?.ok || form.reason.trim().length < 3} onClick={save}>{busy ? 'Saving…' : 'Save discount'}</button>
          <button disabled={busy} onClick={() => setForm(null)}>Cancel</button>
        </div>
      </div> : canChange && ready ? <div className="inline-actions">
        {waiting ? <button disabled={busy} onClick={() => void send(`${path}/approval`, {})}>Create approval link</button> : null}
        <button disabled={busy} onClick={() => { setError(''); setDone(''); setForm(EMPTY); }}>{current ? 'Change discount' : 'Give a discount'}</button>
        {current ? <button className="danger" disabled={busy} onClick={remove}>Remove</button> : null}
      </div> : ready ? <p>Giving a discount needs a Finance, Admin or Owner account.</p> : null}

      {history.length ? <details className="sales-discount-history"><summary>Earlier discounts ({history.length})</summary><ul>
        {history.map((d) => <li key={d.id}><b>{d.label}</b>, {discountScope(d, planName)}. {d.reason}. Given by {d.created_by} on {dayLabel(d.created_at)}, used for {d.used_payments} payment{d.used_payments === 1 ? '' : 's'}. {d.ended_at ? `Ended ${dayLabel(d.ended_at)}${d.ended_by ? ` (${d.ended_by})` : ''}.` : ''}</li>)}
      </ul></details> : null}
    </section>
  );
}
