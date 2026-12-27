'use client';

import { useCallback, useEffect, useState } from 'react';
import { MessageCircle, RefreshCcw } from 'lucide-react';
import { apiRequest } from '../lib';
import { Pill, errorText, formatDate } from '../ui';
import { SOURCE_LABEL, WhatsAppCredits, balanceState, count, parseCredits } from './whatsapp-credits-lib';

/** Plan tab: WhatsApp messages this cafe can still send, and adding more. */
export default function WhatsAppCreditsCard({ vendorId, cafeName, canChange }: { vendorId: number; cafeName: string; canChange: boolean }) {
  const [data, setData] = useState<WhatsAppCredits | null>(null);
  const [amount, setAmount] = useState('');
  // One key per form, so pressing Add again after a lost reply never adds twice.
  const [formKey, setFormKey] = useState('');
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const path = `admin/vendors/${vendorId}/whatsapp-credits`;

  const load = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      setData(await apiRequest<WhatsAppCredits>(path));
    } catch (e) {
      setError(errorText(e, 'Could not load the WhatsApp credits.'));
    } finally {
      setBusy(false);
    }
  }, [path]);

  useEffect(() => { void load(); }, [load]);

  const credits = data ? parseCredits(amount, data.max_credits) : null;
  const change = (value: string) => { setAmount(value); setFormKey(crypto.randomUUID()); };

  const add = async () => {
    if (!credits || !window.confirm(`Add ${count(credits)} to ${cafeName} for free? The cafe can use them right away.`)) return;
    setBusy(true);
    setError('');
    setDone('');
    try {
      const reply = await apiRequest<WhatsAppCredits & { added: number }>(path, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ credits, idempotency_key: formKey }),
      });
      setData(reply);
      setFormKey('');
      setAmount('');
      setDone(`${count(reply.added)} added. The cafe now has ${reply.credits.toLocaleString('en-IN')}.`);
    } catch (e) {
      setError(errorText(e, 'Could not add the credits. Refresh to see the current balance.'));
    } finally {
      setBusy(false);
    }
  };

  const state = data ? balanceState(data.credits) : null;
  return (
    <section className="e2e-card whatsapp-credits">
      <h3><MessageCircle size={16} /> WhatsApp credits</h3>
      {error ? <div className="action-notice bad" role="alert">{error}</div> : null}
      {done ? <div className="action-notice good" role="status">{done}</div> : null}
      {!data && busy ? <div className="action-notice">Loading…</div> : null}
      {data && state ? <>
        <div className="next-charge-date"><strong>{data.credits.toLocaleString('en-IN')}</strong><Pill tone={state.tone}>{state.label}</Pill></div>
        <p>One credit sends one WhatsApp message.</p>
      </> : null}

      {formKey && data ? <div className="next-charge-edit">
        <label>Credits to add<input type="number" inputMode="numeric" min={1} max={data.max_credits} step={1} value={amount} disabled={busy} autoFocus onChange={(e) => change(e.target.value)} placeholder={String(data.pack_size)} /></label>
        <p>{credits ? `New balance: ${(data.credits + credits).toLocaleString('en-IN')}. The cafe is not charged.` : `Enter a whole number from 1 to ${data.max_credits.toLocaleString('en-IN')}.`}</p>
        <div className="inline-actions">
          <button disabled={busy || !credits} onClick={() => void add()}>{busy ? 'Adding…' : credits ? `Add ${credits.toLocaleString('en-IN')} credits` : 'Add credits'}</button>
          <button disabled={busy} onClick={() => { setFormKey(''); setAmount(''); }}>Cancel</button>
        </div>
      </div> : <div className="inline-actions">
        {canChange && data ? <button disabled={busy} onClick={() => { setDone(''); setError(''); change(String(data.pack_size)); }}>Add credits</button> : null}
        <button disabled={busy} onClick={() => { setDone(''); void load(); }}><RefreshCcw size={14} /> Refresh</button>
      </div>}
      {data && !canChange ? <p>Adding credits needs a Finance, Admin or Owner account.</p> : null}

      {data?.top_ups.length ? <details className="sales-discount-history"><summary>Recent top-ups ({data.top_ups.length})</summary><ul>
        {data.top_ups.map((row, index) => <li key={`${row.at}-${index}`}><b>{count(row.credits)}</b>, {SOURCE_LABEL[row.source]}, {formatDate(row.at)}</li>)}
      </ul></details> : null}
    </section>
  );
}
