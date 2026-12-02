'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Copy, CreditCard, Download, RefreshCcw, Settings, Store, Wallet, X, Zap } from 'lucide-react';

type Api = <T>(path: string, init?: RequestInit) => Promise<T>;

type Bank = {
  configured: boolean;
  verified: boolean;
  account_holder_name?: string | null;
  bank_name?: string | null;
  account_number?: string | null;
  ifsc_code?: string | null;
  upi_id?: string | null;
  preferred_mode?: 'BANK' | 'UPI' | null;
};

type Payout = {
  id: number;
  amount: number;
  transfer_mode?: string | null;
  utr?: string | null;
  status: 'SUCCESS' | 'PENDING' | 'FAILED' | string;
  paid_at?: string | null;
  remarks?: string | null;
  settlement_date?: string | null;
  method: 'manual' | 'razorpayx' | 'legacy' | string;
  failure_reason?: string | null;
  created_by?: string | null;
  booking_count: number;
};

type Status = 'due' | 'recover' | 'processing' | 'paid' | 'settled' | 'nothing_due';

type Rollup = {
  bookings: number;
  other_sales: number;
  transactions: number;
  gross: number;
  collected_by_hash: number;
  collected_by_cafe: number;
  app_fee: number;
  payable_for_day: number;
  paid_for_day: number;
  processing_for_day: number;
  carried_forward: number;
  carried_forward_count: number;
  due_now: number;
  due_now_count: number;
  ledger_balance: number;
  processing: number;
  status: Status;
  day_payouts: Payout[];
};

type CafeRow = Rollup & { vendor_id: number; cafe_name: string; bank: Bank };

type AutoPayout = {
  enabled: boolean;
  active: boolean;
  eod_run_time: string;
  payout_mode: string;
  min_payout_amount: number;
  last_run_date?: string | null;
  last_run_at?: string | null;
  last_run_summary?: { paid?: number; failed?: number; skipped?: number; amount?: number } | null;
};

type Overview = {
  date: string;
  generated_at: string;
  summary: {
    cafes: number;
    cafes_due: number;
    bookings: number;
    transactions: number;
    gross: number;
    collected_by_hash: number;
    collected_by_cafe: number;
    app_fee: number;
    payable_for_day: number;
    paid_for_day: number;
    due_now: number;
    to_recover: number;
    processing: number;
  };
  rows: CafeRow[];
  auto_payout: AutoPayout;
};

type Line = {
  transaction_id: number;
  booking_id?: number | null;
  day: string;
  time: string;
  carried_forward: boolean;
  customer?: string | null;
  type: string;
  payment: string;
  collected_by: 'hash' | 'cafe';
  gross: number;
  app_fee: number;
  hash_owes: number;
  payout_status: 'paid' | 'processing' | 'unpaid' | 'nothing_due';
  payout_id?: number | null;
  utr?: string | null;
};

type Detail = Rollup & { vendor_id: number; cafe_name: string; bank: Bank; lines: Line[]; payouts: Payout[] };

type PayoutSettings = {
  secrets_key_configured: boolean;
  razorpayx: { key_id?: string | null; key_secret_set: boolean; account_number?: string | null; webhook_secret_set: boolean; configured: boolean };
  auto_payout: AutoPayout;
  updated_by?: string | null;
  updated_at?: string | null;
};

const STATUS_META: Record<Status, { label: string; tone: string }> = {
  due: { label: 'Due', tone: 'warn' },
  recover: { label: 'Owes Hash', tone: 'bad' },
  processing: { label: 'Processing', tone: 'neutral' },
  paid: { label: 'Paid', tone: 'good' },
  settled: { label: 'Nothing to pay', tone: 'neutral' },
  nothing_due: { label: 'Nothing due', tone: 'neutral' },
};

export function istToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

function shiftDay(iso: string, days: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function inr(value: number, paise = true) {
  const amount = Number(value || 0);
  const formatted = Math.abs(amount).toLocaleString('en-IN', { minimumFractionDigits: paise ? 2 : 0, maximumFractionDigits: paise ? 2 : 0 });
  return `${amount < 0 ? '-' : ''}₹${formatted}`;
}

function prettyDay(iso: string) {
  return new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

function prettyStamp(value?: string | null) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
}

function CopyButton({ value, label }: { value?: string | null; label: string }) {
  const [copied, setCopied] = useState(false);
  if (!value) return null;
  return (
    <button
      type="button"
      className="payout-copy"
      title={`Copy ${label}`}
      onClick={() => { void navigator.clipboard?.writeText(value).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1200); }); }}
    >
      {copied ? <Check size={13} /> : <Copy size={13} />}
    </button>
  );
}

function BankBlock({ bank }: { bank: Bank }) {
  if (!bank.configured) return <div className="action-notice bad">This cafe hasn&apos;t added bank details. Ask them to add them in the cafe dashboard settings.</div>;
  const items: Array<[string, string | null | undefined]> = [
    ['Account holder', bank.account_holder_name],
    ['Bank', bank.bank_name],
    ['Account number', bank.account_number],
    ['IFSC', bank.ifsc_code],
    ['UPI ID', bank.upi_id],
  ];
  return (
    <dl className="payout-bank">
      {items.filter(([, v]) => v).map(([k, v]) => (
        <div key={k}><dt>{k}</dt><dd>{v}<CopyButton value={v} label={k} /></dd></div>
      ))}
    </dl>
  );
}

function downloadCsv(overview: Overview) {
  const head = ['Cafe ID', 'Cafe', 'Bookings', 'Other sales', 'Collected by Hash', 'Collected by cafe', 'App fee', 'Payable for day', 'Paid for day', 'Carried forward', 'Due now', 'Status', 'Account holder', 'Account number', 'IFSC', 'UPI ID'];
  const rows = overview.rows.map((r) => [
    r.vendor_id, r.cafe_name, r.bookings, r.other_sales, r.collected_by_hash, r.collected_by_cafe, r.app_fee, r.payable_for_day,
    r.paid_for_day, r.carried_forward, r.due_now, STATUS_META[r.status]?.label || r.status,
    r.bank.account_holder_name || '', r.bank.account_number || '', r.bank.ifsc_code || '', r.bank.upi_id || '',
  ]);
  const csv = [head, ...rows].map((row) => row.map((cell) => `"${String(cell ?? '').replaceAll('"', '""')}"`).join(',')).join('\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  link.download = `hash-cafe-payouts-${overview.date}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
}

function CafePayoutDrawer({ api, vendorId, day, autoActive, onClose, onChanged }: {
  api: Api; vendorId: number; day: string; autoActive: boolean; onClose: () => void; onChanged: () => void;
}) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [utr, setUtr] = useState('');
  const [mode, setMode] = useState<'BANK' | 'UPI'>('BANK');
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const data = await api<Detail>(`admin/payouts/eod/vendors/${vendorId}?date=${day}`);
      setDetail(data);
      setSelected(new Set(data.lines.filter((l) => l.payout_status === 'unpaid').map((l) => l.transaction_id)));
      setMode(data.bank.preferred_mode === 'UPI' ? 'UPI' : 'BANK');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load this cafe.');
    }
  }, [api, vendorId, day]);

  useEffect(() => { void load(); }, [load]);

  const unpaid = useMemo(() => (detail?.lines || []).filter((l) => l.payout_status === 'unpaid'), [detail]);
  const selectedAmount = useMemo(() => Math.round(unpaid.filter((l) => selected.has(l.transaction_id)).reduce((s, l) => s + l.hash_owes, 0) * 100) / 100, [unpaid, selected]);
  const allSelected = unpaid.length > 0 && unpaid.every((l) => selected.has(l.transaction_id));

  const markPaid = async () => {
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await api<{ result: { amount: number; booking_count: number } }>('admin/payouts/mark-paid', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vendor_id: vendorId, date: day, utr: utr.trim(), transfer_mode: mode, remarks: remarks.trim() || undefined,
          transaction_ids: allSelected ? undefined : [...selected], expected_amount: selectedAmount, actor: 'super_admin_dashboard',
        }),
      });
      setNotice(`Marked ${inr(result.result.amount)} as paid for ${result.result.booking_count} transactions.`);
      setUtr(''); setRemarks('');
      await load();
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not mark as paid.');
    } finally {
      setBusy(false);
    }
  };

  const payViaRazorpay = async () => {
    setBusy(true); setError(''); setNotice('');
    try {
      const out = await api<{ result: { results: Array<{ result: string; reason?: string; amount?: number }> } }>('admin/payouts/razorpayx/run', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vendor_ids: [vendorId], date: day, actor: 'super_admin_dashboard' }),
      });
      const r = out.result.results[0];
      if (r?.result === 'failed' || r?.result === 'skipped') setError(`RazorpayX ${r.result}: ${r.reason || 'unknown reason'}`);
      else setNotice(`Sent ${inr(r?.amount || 0)} to RazorpayX. Status: ${r?.result}.`);
      await load();
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'RazorpayX payout failed.');
    } finally {
      setBusy(false);
    }
  };

  const undo = async (payout: Payout) => {
    const reason = window.prompt(`Undo payout #${payout.id} of ${inr(payout.amount)}? Its bookings go back to due.\n\nReason:`);
    if (!reason) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api(`admin/payouts/${payout.id}/void`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason, actor: 'super_admin_dashboard' }) });
      setNotice(`Payout #${payout.id} undone.`);
      await load();
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not undo the payout.');
    } finally {
      setBusy(false);
    }
  };

  const verifyBank = async (verified: boolean) => {
    setBusy(true); setError('');
    try {
      await api(`admin/payouts/vendors/${vendorId}/bank/verify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ verified }) });
      await load();
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update bank verification.');
    } finally {
      setBusy(false);
    }
  };

  const toggle = (id: number) => setSelected((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-panel payout-drawer" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div>
            <h2>{detail?.cafe_name || `Cafe #${vendorId}`}</h2>
            <p>Cafe #{vendorId} · {prettyDay(day)}</p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        {error ? <div className="action-notice bad">{error}</div> : null}
        {notice ? <div className="action-notice good">{notice}</div> : null}
        {!detail ? <div className="empty-state">Loading…</div> : (
          <div className="payout-drawer-body">
            <div className="payout-figures">
              <div><span>Collected by Hash</span><strong>{inr(detail.collected_by_hash)}</strong></div>
              <div><span>Collected at cafe</span><strong>{inr(detail.collected_by_cafe)}</strong></div>
              <div><span>App fee</span><strong>{inr(detail.app_fee)}</strong></div>
              <div><span>Payable for this day</span><strong>{inr(detail.payable_for_day)}</strong></div>
              <div><span>Earlier days unpaid</span><strong>{inr(detail.carried_forward)}</strong></div>
              <div className="payout-due"><span>Due now</span><strong>{inr(detail.due_now)}</strong><CopyButton value={detail.due_now > 0 ? detail.due_now.toFixed(2) : null} label="amount" /></div>
            </div>
            {Math.abs(detail.ledger_balance - detail.due_now - detail.processing) > 0.009 && detail.ledger_balance !== detail.due_now ? (
              <div className="action-notice warn">Older payouts recorded without bookings change the running balance to {inr(detail.ledger_balance)}. Due now only counts bookings not yet linked to a payout.</div>
            ) : null}

            <section className="e2e-card">
              <div className="mini-row">
                <h3>Bank details</h3>
                {detail.bank.configured ? (
                  <span className="inline-actions">
                    <b className={`status-pill ${detail.bank.verified ? 'good' : 'warn'}`}>{detail.bank.verified ? 'Verified' : 'Not verified'}</b>
                    <button disabled={busy} onClick={() => void verifyBank(!detail.bank.verified)}>{detail.bank.verified ? 'Mark unverified' : 'Mark verified'}</button>
                  </span>
                ) : null}
              </div>
              <BankBlock bank={detail.bank} />
              {autoActive && detail.bank.configured && !detail.bank.verified ? <small className="payout-hint">Auto payout skips cafes until their bank details are verified.</small> : null}
            </section>

            <section className="e2e-card">
              <div className="mini-row"><h3>Bookings and sales</h3><small className="payout-hint">Hash owes = amount minus app fee when Hash collected; minus app fee only when the cafe collected.</small></div>
              <div className="ops-table payout-lines">
                <div className="ops-head">
                  <span><input type="checkbox" aria-label="Select all unpaid" checked={allSelected} disabled={!unpaid.length} onChange={() => setSelected(allSelected ? new Set() : new Set(unpaid.map((l) => l.transaction_id)))} /></span>
                  <span>When</span><span>Customer</span><span>Type</span><span>Payment</span><span>Amount</span><span>App fee</span><span>Hash owes</span><span>Payout</span>
                </div>
                {detail.lines.map((l) => (
                  <div className="ops-row" key={l.transaction_id}>
                    <span>{l.payout_status === 'unpaid' ? <input type="checkbox" checked={selected.has(l.transaction_id)} onChange={() => toggle(l.transaction_id)} aria-label={`Select transaction ${l.transaction_id}`} /> : null}</span>
                    <span>{l.carried_forward ? <b className="status-pill warn" title="Unpaid from an earlier day">{l.day.slice(5)}</b> : null} {l.time}</span>
                    <span>{l.customer || '—'}<small className="payout-sub">{l.booking_id ? `Booking #${l.booking_id}` : `Txn #${l.transaction_id}`}</small></span>
                    <span>{l.type.replaceAll('_', ' ')}</span>
                    <span>{l.payment}<small className="payout-sub">{l.collected_by === 'hash' ? 'Hash collected' : 'Cafe collected'}</small></span>
                    <span>{inr(l.gross)}</span>
                    <span>{inr(l.app_fee)}</span>
                    <strong className={l.hash_owes < 0 ? 'payout-negative' : ''}>{inr(l.hash_owes)}</strong>
                    <span>{l.payout_status === 'paid' ? <b className="status-pill good" title={l.utr || ''}>Paid</b> : l.payout_status === 'processing' ? <b className="status-pill">Processing</b> : l.payout_status === 'unpaid' ? <b className="status-pill warn">Unpaid</b> : '—'}</span>
                  </div>
                ))}
                {!detail.lines.length ? <div className="empty-state">No transactions on this day and nothing unpaid from earlier days.</div> : null}
              </div>
            </section>

            <section className="e2e-card payout-form">
              <h3>Record payout</h3>
              {selectedAmount <= 0 ? (
                <p>{unpaid.length ? (selectedAmount < 0 ? `The selected rows net to ${inr(selectedAmount)}: this cafe owes Hash app fees, so there is nothing to pay.` : 'Select at least one unpaid row.') : 'Nothing is due to this cafe up to this day.'}</p>
              ) : (
                <>
                  <p>Transfer <strong>{inr(selectedAmount)}</strong> to the account above, then enter the UTR from your bank.</p>
                  <div className="form-grid-compact">
                    <label>Transfer mode<select value={mode} onChange={(e) => setMode(e.target.value as 'BANK' | 'UPI')}><option value="BANK">Bank transfer (IMPS/NEFT)</option><option value="UPI">UPI</option></select></label>
                    <label>UTR or reference<input value={utr} onChange={(e) => setUtr(e.target.value)} placeholder="e.g. 433512345678" maxLength={40} /></label>
                    <label>Note (optional)<input value={remarks} onChange={(e) => setRemarks(e.target.value)} maxLength={500} /></label>
                  </div>
                  <div className="inline-actions">
                    <button className="action-button primary" disabled={busy || utr.trim().length < 4} onClick={() => void markPaid()}><Check size={16} /> Mark {inr(selectedAmount)} as paid</button>
                    {autoActive && allSelected ? <button disabled={busy || !detail.bank.verified} title={detail.bank.verified ? '' : 'Verify bank details first'} onClick={() => void payViaRazorpay()}><Zap size={16} /> Pay now via RazorpayX</button> : null}
                  </div>
                </>
              )}
            </section>

            <section className="e2e-card">
              <h3>Payout history</h3>
              <div className="ops-table payout-history">
                <div className="ops-head"><span>#</span><span>Paid on</span><span>Amount</span><span>Mode</span><span>UTR</span><span>Status</span><span>By</span><span /></div>
                {detail.payouts.map((p) => (
                  <div className="ops-row" key={p.id}>
                    <span>#{p.id}</span>
                    <span>{prettyStamp(p.paid_at)}<small className="payout-sub">{p.settlement_date ? `Up to ${p.settlement_date}` : 'Older payout'}</small></span>
                    <strong>{inr(p.amount)}</strong>
                    <span>{p.method === 'razorpayx' ? 'RazorpayX' : p.transfer_mode || '—'}</span>
                    <span>{p.utr || '—'}</span>
                    <span><b className={`status-pill ${p.status === 'SUCCESS' ? 'good' : p.status === 'FAILED' ? 'bad' : 'warn'}`} title={p.failure_reason || p.remarks || ''}>{p.status === 'SUCCESS' ? 'Paid' : p.status === 'FAILED' ? 'Undone/failed' : 'Processing'}</b></span>
                    <span>{p.created_by || '—'}</span>
                    <span>{p.status === 'SUCCESS' && p.method !== 'razorpayx' ? <button disabled={busy} onClick={() => void undo(p)}>Undo</button> : null}</span>
                  </div>
                ))}
                {!detail.payouts.length ? <div className="empty-state">No payouts yet.</div> : null}
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

function PayoutSettingsPanel({ api, onClose, onSaved }: { api: Api; onClose: () => void; onSaved: () => void }) {
  const [settings, setSettings] = useState<PayoutSettings | null>(null);
  const [form, setForm] = useState({ key_id: '', key_secret: '', account_number: '', webhook_secret: '', payout_mode: 'IMPS', eod_run_time: '23:45', min_payout_amount: '1', auto_payout_enabled: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const apply = (s: PayoutSettings) => {
    setSettings(s);
    setForm((f) => ({ ...f, key_id: '', key_secret: '', account_number: '', webhook_secret: '', payout_mode: s.auto_payout.payout_mode, eod_run_time: s.auto_payout.eod_run_time, min_payout_amount: String(s.auto_payout.min_payout_amount), auto_payout_enabled: s.auto_payout.enabled }));
  };

  useEffect(() => {
    api<{ settings: PayoutSettings }>('admin/payouts/settings').then((d) => apply(d.settings)).catch((e) => setError(e instanceof Error ? e.message : 'Could not load settings.'));
  }, [api]);

  const save = async () => {
    setBusy(true); setError(''); setNotice('');
    const body: Record<string, unknown> = { payout_mode: form.payout_mode, eod_run_time: form.eod_run_time, min_payout_amount: Number(form.min_payout_amount), auto_payout_enabled: form.auto_payout_enabled, actor: 'super_admin_dashboard' };
    // Only send keys that were typed; blank keeps what is stored.
    if (form.key_id.trim()) body.key_id = form.key_id.trim();
    if (form.key_secret.trim()) body.key_secret = form.key_secret.trim();
    if (form.account_number.trim()) body.account_number = form.account_number.trim();
    if (form.webhook_secret.trim()) body.webhook_secret = form.webhook_secret.trim();
    try {
      const d = await api<{ settings: PayoutSettings }>('admin/payouts/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      apply(d.settings);
      setNotice('Saved.');
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save settings.');
    } finally {
      setBusy(false);
    }
  };

  const removeKeys = async () => {
    if (!window.confirm('Remove the stored RazorpayX keys and turn off auto payout?')) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const d = await api<{ settings: PayoutSettings }>('admin/payouts/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ auto_payout_enabled: false, key_id: '', key_secret: '', account_number: '', webhook_secret: '', actor: 'super_admin_dashboard' }) });
      apply(d.settings);
      setNotice('Keys removed. Auto payout is off.');
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not remove keys.');
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setBusy(true); setError(''); setNotice('');
    try {
      await api('admin/payouts/settings/test', { method: 'POST' });
      setNotice('RazorpayX accepted the keys.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Test failed.');
    } finally {
      setBusy(false);
    }
  };

  const rz = settings?.razorpayx;
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-panel payout-settings" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div><h2>Payout settings</h2><p>RazorpayX keys are encrypted on the server and never shown again.</p></div>
          <button className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        {error ? <div className="action-notice bad">{error}</div> : null}
        {notice ? <div className="action-notice good">{notice}</div> : null}
        {!settings ? <div className="empty-state">Loading…</div> : (
          <div className="payout-drawer-body">
            {!settings.secrets_key_configured ? <div className="action-notice warn">Before saving keys, set PAYOUT_SECRETS_KEY (32+ random characters) on the hfg-onboard server. It encrypts the keys at rest.</div> : null}
            <section className="e2e-card">
              <h3>RazorpayX</h3>
              <div className="form-grid-compact two">
                <label>Key ID<input value={form.key_id} onChange={(e) => setForm({ ...form, key_id: e.target.value })} placeholder={rz?.key_id || 'rzp_live_…'} autoComplete="off" /></label>
                <label>Key secret<input type="password" value={form.key_secret} onChange={(e) => setForm({ ...form, key_secret: e.target.value })} placeholder={rz?.key_secret_set ? 'Saved. Leave blank to keep' : 'Paste key secret'} autoComplete="new-password" /></label>
                <label>RazorpayX account number<input value={form.account_number} onChange={(e) => setForm({ ...form, account_number: e.target.value })} placeholder={rz?.account_number || 'Your RazorpayX current account number'} autoComplete="off" /></label>
                <label>Webhook secret (optional)<input type="password" value={form.webhook_secret} onChange={(e) => setForm({ ...form, webhook_secret: e.target.value })} placeholder={rz?.webhook_secret_set ? 'Saved. Leave blank to keep' : 'For instant status updates'} autoComplete="new-password" /></label>
              </div>
              <div className="inline-actions">
                <b className={`status-pill ${rz?.configured ? 'good' : 'warn'}`}>{rz?.configured ? 'Keys saved' : 'Keys not set'}</b>
                <button disabled={busy || !rz?.configured} onClick={() => void test()}>Test connection</button>
                {rz?.configured ? <button className="danger" disabled={busy} onClick={() => void removeKeys()}>Remove keys</button> : null}
              </div>
            </section>
            <section className="e2e-card">
              <h3>Auto payout at end of day</h3>
              <label className="payout-toggle"><input type="checkbox" checked={form.auto_payout_enabled} onChange={(e) => setForm({ ...form, auto_payout_enabled: e.target.checked })} /> Pay every cafe with verified bank details automatically each day</label>
              <div className="form-grid-compact">
                <label>Run at (IST)<input type="time" value={form.eod_run_time} onChange={(e) => setForm({ ...form, eod_run_time: e.target.value })} /></label>
                <label>Bank transfer mode<select value={form.payout_mode} onChange={(e) => setForm({ ...form, payout_mode: e.target.value })}><option value="IMPS">IMPS (instant)</option><option value="NEFT">NEFT</option><option value="RTGS">RTGS</option></select></label>
                <label>Skip if less than (₹)<input type="number" min="1" step="1" value={form.min_payout_amount} onChange={(e) => setForm({ ...form, min_payout_amount: e.target.value })} /></label>
              </div>
              <small className="payout-hint">Runs once a day after this time. The server needs CRON_JOB_API_KEY and a scheduler calling POST /api/cron/payouts/eod every 10 to 15 minutes. Webhook URL for RazorpayX: /api/webhooks/razorpayx (payout events).</small>
              {settings.auto_payout.last_run_at ? <small className="payout-hint">Last run {prettyStamp(settings.auto_payout.last_run_at)}: {settings.auto_payout.last_run_summary?.paid ?? 0} paid, {settings.auto_payout.last_run_summary?.failed ?? 0} failed, {settings.auto_payout.last_run_summary?.skipped ?? 0} skipped ({inr(settings.auto_payout.last_run_summary?.amount || 0)}).</small> : null}
            </section>
            <div className="modal-actions">
              <button className="action-button secondary" onClick={onClose}>Close</button>
              <button className="action-button primary" disabled={busy} onClick={() => void save()}>Save settings</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function PayoutsPage({ api, query = '' }: { api: Api; query?: string }) {
  const today = istToday();
  const [day, setDay] = useState(today);
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [openVendor, setOpenVendor] = useState<number | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [filter, setFilter] = useState<'all' | 'due' | 'paid'>('all');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(await api<Overview>(`admin/payouts/eod?date=${day}`));
    } catch (e) {
      setData(null);
      setError(e instanceof Error ? e.message : 'Could not load payouts.');
    } finally {
      setLoading(false);
    }
  }, [api, day]);

  useEffect(() => { void load(); }, [load]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.rows || []).filter((r) => {
      if (q && !`${r.cafe_name} ${r.vendor_id}`.toLowerCase().includes(q)) return false;
      if (filter === 'due') return r.status === 'due' || r.status === 'recover' || r.status === 'processing';
      if (filter === 'paid') return r.status === 'paid';
      return true;
    });
  }, [data, query, filter]);

  const s = data?.summary;
  const auto = data?.auto_payout;

  return (
    <section className="page-stack payouts-page">
      <div className="hero-row compact-hero">
        <div><h1>Cafe payouts</h1><p>What Hash owes each cafe at end of day, and the payouts made.</p></div>
        <div className="inline-actions">
          <button onClick={() => setDay(shiftDay(day, -1))} aria-label="Previous day">‹</button>
          <label className="payout-date">Day (IST)<input type="date" value={day} max={today} onChange={(e) => e.target.value && setDay(e.target.value)} /></label>
          <button onClick={() => setDay(shiftDay(day, 1))} disabled={day >= today} aria-label="Next day">›</button>
          {day !== today ? <button onClick={() => setDay(today)}>Today</button> : null}
          <button onClick={() => void load()} disabled={loading}><RefreshCcw size={15} className={loading ? 'spin' : ''} /> Refresh</button>
          <button onClick={() => data && downloadCsv(data)} disabled={!data?.rows.length}><Download size={15} /> CSV</button>
          <button onClick={() => setShowSettings(true)}><Settings size={15} /> Settings</button>
        </div>
      </div>

      {error ? <div className="action-notice bad">{error}</div> : null}

      {auto ? (
        <div className={`action-notice ${auto.active ? 'good' : 'warn'} payout-auto`}>
          {auto.active ? <Zap size={16} /> : <Wallet size={16} />}
          <span>
            {auto.active
              ? `Auto payout is on: RazorpayX pays cafes with verified bank details every day at ${auto.eod_run_time} IST.${auto.last_run_at ? ` Last run ${prettyStamp(auto.last_run_at)}.` : ''}`
              : 'Auto payout is off, so payouts are manual: transfer the amount, then mark it paid with the UTR. Add RazorpayX keys in Settings to automate it.'}
          </span>
        </div>
      ) : null}

      <div className="cafe-stats payout-stats">
        <div className="metric-card tone-warn"><span className="metric-label">Due to cafes now</span><strong>{inr(s?.due_now || 0)}</strong><small>{s?.cafes_due || 0} cafes, includes unpaid earlier days</small></div>
        <div className="metric-card tone-good"><span className="metric-label">Paid for this day</span><strong>{inr(s?.paid_for_day || 0)}</strong><small>{s?.processing ? `${inr(s.processing)} processing` : 'Recorded payouts'}</small></div>
        <div className="metric-card tone-blue"><span className="metric-label">Collected by Hash</span><strong>{inr(s?.collected_by_hash || 0)}</strong><small>{s?.bookings || 0} bookings · {s?.transactions || 0} transactions</small></div>
        <div className="metric-card"><span className="metric-label">App fees</span><strong>{inr(s?.app_fee || 0)}</strong><small>{s?.to_recover ? `${inr(s.to_recover)} to recover from cafes` : 'Hash revenue for the day'}</small></div>
      </div>

      <div className="inline-actions payout-filters" role="tablist">
        {(['all', 'due', 'paid'] as const).map((f) => (
          <button key={f} className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>{f === 'all' ? 'All cafes' : f === 'due' ? 'Needs payout' : 'Paid'}</button>
        ))}
        <small className="payout-hint">{data ? `${prettyDay(data.date)} · figures in IST · updated ${prettyStamp(data.generated_at)}` : ''}</small>
      </div>

      <div className="ops-table payouts-table">
        <div className="ops-head">
          <span>Cafe</span><span>Bookings</span><span>Hash collected</span><span>Cafe collected</span><span>App fee</span><span>Payable (day)</span><span>Earlier unpaid</span><span>Due now</span><span>Status</span><span />
        </div>
        {rows.map((r) => (
          <div className="ops-row" key={r.vendor_id}>
            <span className="payout-cafe">
              <strong>{r.cafe_name}</strong>
              <small className="payout-sub">
                #{r.vendor_id} · {r.bank.configured ? `${r.bank.preferred_mode === 'UPI' ? 'UPI' : r.bank.bank_name || 'Bank'}${r.bank.verified ? '' : ' (not verified)'}` : 'No bank details'}
              </small>
            </span>
            <span title={`${r.transactions} transactions`}>{r.bookings}{r.other_sales ? <small className="payout-sub">+{r.other_sales} other sale{r.other_sales > 1 ? 's' : ''}</small> : null}</span>
            <span>{inr(r.collected_by_hash)}</span>
            <span>{inr(r.collected_by_cafe)}</span>
            <span>{inr(r.app_fee)}</span>
            <span>{inr(r.payable_for_day)}</span>
            <span>{r.carried_forward ? inr(r.carried_forward) : '—'}</span>
            <strong className={r.due_now < 0 ? 'payout-negative' : ''}>{inr(r.due_now)}</strong>
            <span><b className={`status-pill ${STATUS_META[r.status]?.tone || 'neutral'}`}>{STATUS_META[r.status]?.label || r.status}</b></span>
            <button className={r.status === 'due' ? 'action-button primary' : ''} onClick={() => setOpenVendor(r.vendor_id)}>{r.status === 'due' ? <><CreditCard size={14} /> Pay</> : 'Details'}</button>
          </div>
        ))}
        {!rows.length && !loading ? (
          <div className="empty-state payout-empty">
            {data?.rows.length ? 'No cafes match this filter.' : <><Store size={18} /> No bookings on this day and nothing owed to any cafe.</>}
          </div>
        ) : null}
      </div>
      {s && s.to_recover > 0 ? <div className="action-notice warn"><AlertTriangle size={16} /> Some cafes owe Hash app fees on bookings paid at the cafe ({inr(s.to_recover)}). It is netted from their next payout automatically.</div> : null}

      {openVendor !== null ? <CafePayoutDrawer api={api} vendorId={openVendor} day={day} autoActive={Boolean(auto?.active)} onClose={() => setOpenVendor(null)} onChanged={() => void load()} /> : null}
      {showSettings ? <PayoutSettingsPanel api={api} onClose={() => setShowSettings(false)} onSaved={() => void load()} /> : null}
    </section>
  );
}
