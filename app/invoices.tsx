'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Ban, Check, FilePlus2, FileText, Printer, ReceiptIndianRupee, RefreshCcw, Settings, X } from 'lucide-react';
import { inr, istToday } from './payouts';
import { useMember } from './_console/ui';

type Api = <T>(path: string, init?: RequestInit) => Promise<T>;

export type InvoiceProfile = {
  business_name: string;
  address: string;
  state: string;
  gstin: string;
  pan: string;
  email: string;
  phone: string;
  payment_details: string;
  prefix: string;
  gst_rate: number;
  due_days: number;
  footer_note: string;
};

type Cafe = { vendor_id: number; cafe_name: string; owner_name?: string; address?: string; state?: string; email?: string; phone?: string };

type InvoiceLine = {
  transaction_id: number;
  date: string;
  time?: string | null;
  booking_id?: number | null;
  customer?: string | null;
  description?: string | null;
  payment?: string | null;
  booking_amount: number;
  fee: number;
};

export type Invoice = {
  id: number | null;
  invoice_number: string | null;
  status: 'DRAFT' | 'ISSUED' | 'PAID' | 'VOID';
  overdue: boolean;
  vendor_id: number;
  period_from: string;
  period_to: string;
  issue_date: string;
  due_date: string;
  issuer: InvoiceProfile;
  cafe: Cafe;
  lines: InvoiceLine[];
  line_count: number;
  totals: { fees: number; taxable: number; cgst: number; sgst: number; igst: number; rate: number; intra_state: boolean; total: number; paid: number; balance: number };
  paid_at?: string | null;
  paid_reference?: string | null;
  paid_mode?: string | null;
  void_reason?: string | null;
  notes?: string | null;
  created_by?: string | null;
};

type InvoiceRow = {
  id: number;
  invoice_number: string;
  vendor_id: number;
  cafe_name: string;
  period_from: string;
  period_to: string;
  issue_date: string;
  due_date: string;
  status: 'ISSUED' | 'PAID' | 'VOID';
  overdue: boolean;
  total: number;
  paid: number;
  balance: number;
  line_count: number;
  paid_reference?: string | null;
};

type InvoiceList = {
  invoices: InvoiceRow[];
  summary: { outstanding: number; outstanding_count: number; overdue: number; overdue_count: number; collected: number; billed: number };
};

type Unbilled = { from: string; to: string; total: number; cafes: Array<{ vendor_id: number; cafe_name: string; lines: number; amount: number }> };

const json = (body: unknown, method = 'POST'): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const errorText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

export function monthStart(iso: string) {
  return `${iso.slice(0, 8)}01`;
}

/** The earliest start the backend accepts for a period ending on iso (one year). */
export function yearBefore(iso: string) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 365);
  return d.toISOString().slice(0, 10);
}

export function longDate(iso?: string | null) {
  if (!iso) return '—';
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function belowHundred(n: number): string {
  return n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`;
}

function belowThousand(n: number): string {
  const h = Math.floor(n / 100);
  const rest = n % 100;
  return [h ? `${ONES[h]} Hundred` : '', rest ? belowHundred(rest) : ''].filter(Boolean).join(' ');
}

/** Indian numbering: 1,23,45,678.50 -> One Crore Twenty Three Lakh ... Rupees and Fifty Paise Only */
export function amountInWords(value: number) {
  const amount = Math.round(Math.abs(Number(value || 0)) * 100);
  let rupees = Math.floor(amount / 100);
  const paise = amount % 100;
  const parts: string[] = [];
  const crore = Math.floor(rupees / 10000000); rupees %= 10000000;
  const lakh = Math.floor(rupees / 100000); rupees %= 100000;
  const thousand = Math.floor(rupees / 1000); rupees %= 1000;
  if (crore) parts.push(`${belowThousand(crore)} Crore`);
  if (lakh) parts.push(`${belowHundred(lakh)} Lakh`);
  if (thousand) parts.push(`${belowHundred(thousand)} Thousand`);
  if (rupees) parts.push(belowThousand(rupees));
  const words = parts.length ? `${parts.join(' ')} Rupees` : 'Zero Rupees';
  return `${words}${paise ? ` and ${belowHundred(paise)} Paise` : ''} Only`;
}

function statusMeta(inv: { status: string; overdue?: boolean }) {
  if (inv.status === 'PAID') return { label: 'Paid', tone: 'good' };
  if (inv.status === 'VOID') return { label: 'Void', tone: 'neutral' };
  if (inv.status === 'DRAFT') return { label: 'Draft', tone: 'neutral' };
  if (inv.overdue) return { label: 'Overdue', tone: 'bad' };
  return { label: 'Open', tone: 'warn' };
}

/** The printable invoice. Everything inside .invoice-doc prints on A4. */
export function InvoiceDocument({ invoice }: { invoice: Invoice }) {
  const { issuer, cafe, totals } = invoice;
  const taxInvoice = Boolean(issuer.gstin) && totals.rate > 0;
  const stamp = invoice.status === 'PAID' ? 'PAID' : invoice.status === 'VOID' ? 'VOID' : invoice.status === 'DRAFT' ? 'DRAFT' : invoice.overdue ? 'OVERDUE' : null;
  return (
    <article className="invoice-doc">
      {stamp ? <div className={`invoice-stamp ${stamp.toLowerCase()}`}>{stamp}</div> : null}
      <header className="invoice-top">
        <div className="invoice-brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="invoice-logo" src="/hash-for-gamers-logo.png" alt="Hash For Gamers" width={56} height={56} />
          <div>
            <h2>{issuer.business_name || 'Hash For Gamers'}</h2>
            {issuer.address ? <p className="invoice-pre">{issuer.address}</p> : null}
            <p>
              {[issuer.state, issuer.gstin ? `GSTIN ${issuer.gstin}` : '', issuer.pan ? `PAN ${issuer.pan}` : ''].filter(Boolean).join(' · ')}
            </p>
            <p>{[issuer.email, issuer.phone].filter(Boolean).join(' · ')}</p>
          </div>
        </div>
        <div className="invoice-title">
          <h1>{taxInvoice ? 'Tax invoice' : 'Invoice'}</h1>
          <dl>
            <div><dt>Invoice no.</dt><dd>{invoice.invoice_number || 'Draft, not issued'}</dd></div>
            <div><dt>Issue date</dt><dd>{longDate(invoice.issue_date)}</dd></div>
            <div><dt>Due date</dt><dd>{longDate(invoice.due_date)}</dd></div>
            <div><dt>Billing period</dt><dd>{longDate(invoice.period_from)} to {longDate(invoice.period_to)}</dd></div>
          </dl>
        </div>
      </header>

      <section className="invoice-parties">
        <div>
          <h4>Bill to</h4>
          <strong>{cafe.cafe_name}</strong>
          {cafe.owner_name ? <p>{cafe.owner_name}</p> : null}
          {cafe.address ? <p className="invoice-pre">{cafe.address}</p> : null}
          <p>{[cafe.email, cafe.phone].filter(Boolean).join(' · ')}</p>
          <p className="invoice-muted">Cafe ID #{cafe.vendor_id}</p>
        </div>
        <div className="invoice-balance">
          <h4>{invoice.status === 'PAID' ? 'Amount received' : 'Balance due'}</h4>
          <strong>{inr(invoice.status === 'PAID' ? totals.paid : totals.balance)}</strong>
          <p>{invoice.status === 'PAID' ? `Paid ${longDate(invoice.paid_at)} · ${invoice.paid_mode || ''} ${invoice.paid_reference || ''}` : `Due by ${longDate(invoice.due_date)}`}</p>
        </div>
      </section>

      <table className="invoice-lines">
        <thead>
          <tr><th>#</th><th>Date</th><th>Booking</th><th>Description</th><th>Collected via</th><th className="num">Booking value</th><th className="num">Platform fee</th></tr>
        </thead>
        <tbody>
          {invoice.lines.map((l, i) => (
            <tr key={l.transaction_id}>
              <td>{i + 1}</td>
              <td>{longDate(l.date)}{l.time ? <small>{l.time}</small> : null}</td>
              <td>{l.booking_id ? `#${l.booking_id}` : `Txn ${l.transaction_id}`}{l.customer ? <small>{l.customer}</small> : null}</td>
              <td>{l.description || 'Platform fee'}</td>
              <td>{l.payment || '—'}</td>
              <td className="num">{inr(l.booking_amount)}</td>
              <td className="num">{inr(l.fee)}</td>
            </tr>
          ))}
          {!invoice.lines.length ? <tr><td colSpan={7} className="invoice-muted">No billable fees in this period.</td></tr> : null}
        </tbody>
      </table>

      <section className="invoice-foot">
        <div className="invoice-words">
          <h4>Amount in words</h4>
          <p>{amountInWords(totals.total)}</p>
          {issuer.payment_details ? (<><h4>How to pay</h4><p className="invoice-pre">{issuer.payment_details}</p><p className="invoice-muted">Please quote {invoice.invoice_number || 'the invoice number'} as the payment reference.</p></>) : null}
          {invoice.notes ? (<><h4>Notes</h4><p className="invoice-pre">{invoice.notes}</p></>) : null}
        </div>
        <dl className="invoice-totals">
          {totals.rate > 0 ? <div><dt>Taxable value</dt><dd>{inr(totals.taxable)}</dd></div> : <div><dt>Platform fees ({invoice.line_count})</dt><dd>{inr(totals.fees)}</dd></div>}
          {totals.rate > 0 && totals.intra_state ? (<>
            <div><dt>CGST @ {totals.rate / 2}%</dt><dd>{inr(totals.cgst)}</dd></div>
            <div><dt>SGST @ {totals.rate / 2}%</dt><dd>{inr(totals.sgst)}</dd></div>
          </>) : null}
          {totals.rate > 0 && !totals.intra_state ? <div><dt>IGST @ {totals.rate}%</dt><dd>{inr(totals.igst)}</dd></div> : null}
          <div className="invoice-grand"><dt>Total</dt><dd>{inr(totals.total)}</dd></div>
          {totals.paid > 0 ? <div><dt>Received</dt><dd>-{inr(totals.paid)}</dd></div> : null}
          <div className="invoice-due"><dt>Balance due</dt><dd>{inr(totals.balance)}</dd></div>
        </dl>
      </section>

      <footer className="invoice-legal">
        <p>{issuer.footer_note}{totals.rate > 0 ? ' Fees are inclusive of GST.' : ''}</p>
        {invoice.status === 'VOID' && invoice.void_reason ? <p>{invoice.void_reason}</p> : null}
        <p>This is a computer-generated invoice and does not need a signature.</p>
      </footer>
    </article>
  );
}

function printInvoice() {
  document.body.classList.add('printing-invoice');
  const done = () => { document.body.classList.remove('printing-invoice'); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
  setTimeout(done, 1500);
}

function InvoiceViewer({ api, invoiceId, onClose, onChanged }: { api: Api; invoiceId: number; onClose: () => void; onChanged: () => void }) {
  const canBill = useMember().can('money.write');
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [reference, setReference] = useState('');
  const [mode, setMode] = useState<'BANK' | 'UPI' | 'CASH'>('UPI');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    api<{ invoice: Invoice }>(`admin/invoices/${invoiceId}`).then((d) => setInvoice(d.invoice)).catch((e) => setError(errorText(e, 'Could not load the invoice.')));
  }, [api, invoiceId]);

  const act = async (path: string, body: unknown, message: string) => {
    setBusy(true); setError(''); setNotice('');
    try {
      const d = await api<{ invoice: Invoice }>(path, json(body));
      setInvoice(d.invoice);
      setNotice(message);
      onChanged();
    } catch (e) {
      setError(errorText(e, 'Something went wrong.'));
    } finally {
      setBusy(false);
    }
  };

  const voidIt = () => {
    const reason = window.prompt(`Void ${invoice?.invoice_number}? Its fees go back to being netted from payouts.\n\nReason:`);
    if (reason) void act(`admin/invoices/${invoiceId}/void`, { reason, actor: 'super_admin_dashboard' }, 'Invoice voided.');
  };

  return (
    <div className="modal-backdrop invoice-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-panel invoice-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head invoice-toolbar">
          <div>
            <h2>{invoice?.invoice_number || 'Invoice'}</h2>
            <p>{invoice ? `${invoice.cafe.cafe_name} · ${inr(invoice.totals.total)}` : 'Loading…'}</p>
          </div>
          <div className="inline-actions">
            {invoice ? <b className={`status-pill ${statusMeta(invoice).tone}`}>{statusMeta(invoice).label}</b> : null}
            <button disabled={!invoice} onClick={printInvoice}><Printer size={15} /> Print or save PDF</button>
            {canBill && invoice && invoice.status !== 'VOID' ? <button className="danger" disabled={busy} onClick={voidIt}><Ban size={15} /> Void</button> : null}
            <button className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button>
          </div>
        </div>
        {error ? <div className="action-notice bad">{error}</div> : null}
        {notice ? <div className="action-notice good">{notice}</div> : null}
        {canBill && invoice?.status === 'ISSUED' ? (
          <div className="invoice-pay-bar">
            <span>Received <strong>{inr(invoice.totals.balance)}</strong> from the cafe?</span>
            <select value={mode} onChange={(e) => setMode(e.target.value as 'BANK' | 'UPI' | 'CASH')} aria-label="Payment mode">
              <option value="UPI">UPI</option><option value="BANK">Bank transfer</option><option value="CASH">Cash</option>
            </select>
            <input value={reference} onChange={(e) => setReference(e.target.value)} placeholder={mode === 'CASH' ? 'Receipt no. (optional)' : 'UTR or reference'} maxLength={40} />
            <button className="action-button primary" disabled={busy || (mode !== 'CASH' && reference.trim().length < 4)}
              onClick={() => void act(`admin/invoices/${invoiceId}/mark-paid`, { reference: reference.trim(), mode, actor: 'super_admin_dashboard' }, 'Marked as paid.')}>
              <Check size={15} /> Mark paid
            </button>
          </div>
        ) : null}
        <div className="invoice-scroll">{invoice ? <InvoiceDocument invoice={invoice} /> : <div className="empty-state">Loading…</div>}</div>
      </div>
    </div>
  );
}

export function NewInvoicePanel({ api, initialVendor, onClose, onCreated }: { api: Api; initialVendor?: number | null; onClose: () => void; onCreated: (id: number) => void }) {
  const today = istToday();
  const [from, setFrom] = useState(initialVendor ? yearBefore(today) : monthStart(today));
  const [to, setTo] = useState(today);
  const [unbilled, setUnbilled] = useState<Unbilled | null>(null);
  const [vendor, setVendor] = useState<number | null>(initialVendor ?? null);
  const [draft, setDraft] = useState<Invoice | null>(null);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setError('');
    api<Unbilled>(`admin/invoices/unbilled?from=${from}&to=${to}`).then(setUnbilled).catch((e) => setError(errorText(e, 'Could not load unbilled fees.')));
  }, [api, from, to]);

  useEffect(() => {
    if (!vendor) { setDraft(null); return; }
    api<{ draft: Invoice }>(`admin/invoices/unbilled?vendor_id=${vendor}&from=${from}&to=${to}`).then((d) => setDraft(d.draft)).catch((e) => setError(errorText(e, 'Could not build the preview.')));
  }, [api, vendor, from, to]);

  const issue = async () => {
    if (!draft || !vendor) return;
    setBusy(true); setError('');
    try {
      const d = await api<{ invoice: Invoice }>('admin/invoices', json({ vendor_id: vendor, from, to, notes: notes.trim() || undefined, expected_total: draft.totals.total, actor: 'super_admin_dashboard' }));
      onCreated(d.invoice.id as number);
    } catch (e) {
      setError(errorText(e, 'Could not issue the invoice.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop invoice-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-panel invoice-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div><h2>New invoice</h2><p>Bill a cafe for Hash platform fees on bookings it collected itself.</p></div>
          <button className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        {error ? <div className="action-notice bad">{error}</div> : null}
        <div className="invoice-compose">
          <aside className="e2e-card">
            <div className="form-grid-compact two">
              <label>From<input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
              <label>To<input type="date" value={to} min={from} max={today} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
            </div>
            <h3>Cafes with unbilled fees</h3>
            <div className="invoice-cafe-list">
              {(unbilled?.cafes || []).map((c) => (
                <button key={c.vendor_id} className={vendor === c.vendor_id ? 'active' : ''} onClick={() => setVendor(c.vendor_id)}>
                  <span><strong>{c.cafe_name}</strong><small className="payout-sub">#{c.vendor_id} · {c.lines} booking{c.lines === 1 ? '' : 's'}</small></span>
                  <b>{inr(c.amount)}</b>
                </button>
              ))}
              {unbilled && !unbilled.cafes.length ? <div className="empty-state">No unbilled fees in this period. Every fee is already netted from a payout or invoiced.</div> : null}
            </div>
            <label className="invoice-notes">Note on invoice (optional)<textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={600} rows={3} /></label>
            <small className="payout-hint">Once invoiced, these fees are no longer deducted from the cafe&apos;s payouts. Voiding the invoice puts them back.</small>
            <button className="action-button primary" disabled={busy || !draft || draft.totals.total <= 0} onClick={() => void issue()}>
              <FilePlus2 size={15} /> Issue invoice{draft ? ` for ${inr(draft.totals.total)}` : ''}
            </button>
          </aside>
          <div className="invoice-scroll">
            {draft ? <InvoiceDocument invoice={draft} /> : <div className="empty-state invoice-placeholder"><FileText size={22} /> Pick a cafe to preview its invoice.</div>}
          </div>
        </div>
      </div>
    </div>
  );
}

function ProfilePanel({ api, onClose }: { api: Api; onClose: () => void }) {
  const editable = useMember().can('money.write');
  const [form, setForm] = useState<InvoiceProfile | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    api<{ profile: InvoiceProfile }>('admin/invoices/profile').then((d) => setForm(d.profile)).catch((e) => setError(errorText(e, 'Could not load the invoice profile.')));
  }, [api]);

  const save = async () => {
    if (!form) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const d = await api<{ profile: InvoiceProfile }>('admin/invoices/profile', json({ ...form, actor: 'super_admin_dashboard' }, 'PUT'));
      setForm(d.profile);
      setNotice('Saved. New invoices use these details.');
    } catch (e) {
      setError(errorText(e, 'Could not save.'));
    } finally {
      setBusy(false);
    }
  };

  const field = (key: keyof InvoiceProfile, label: string, props: Record<string, unknown> = {}) => (
    <label>{label}<input value={String(form?.[key] ?? '')} onChange={(e) => form && setForm({ ...form, [key]: e.target.value })} {...props} /></label>
  );

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-panel payout-settings" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div><h2>Invoice profile</h2><p>Hash&apos;s details printed on every new invoice. Issued invoices keep the details they were issued with.</p></div>
          <button className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        {error ? <div className="action-notice bad">{error}</div> : null}
        {notice ? <div className="action-notice good">{notice}</div> : null}
        {!form ? <div className="empty-state">Loading…</div> : (
          <div className="payout-drawer-body">
            {!editable ? <div className="action-notice">Your role can view the invoice profile. Changes need a Finance, Admin or Owner account.</div> : null}
            <fieldset className="cx-fieldset-plain" disabled={!editable}>
            <section className="e2e-card">
              <h3>Business</h3>
              <div className="form-grid-compact two">
                {field('business_name', 'Legal name')}
                {field('state', 'State (for CGST/SGST vs IGST)', { placeholder: 'e.g. Karnataka' })}
                {field('gstin', 'GSTIN (optional)', { placeholder: '15 characters', maxLength: 15 })}
                {field('pan', 'PAN (optional)', { maxLength: 10 })}
                {field('email', 'Billing email')}
                {field('phone', 'Phone')}
              </div>
              <label>Address<textarea rows={2} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></label>
            </section>
            <section className="e2e-card">
              <h3>Billing</h3>
              <div className="form-grid-compact">
                {field('prefix', 'Number prefix', { maxLength: 8 })}
                <label>GST rate on fees (%)<input type="number" min="0" max="28" step="0.01" value={form.gst_rate} onChange={(e) => setForm({ ...form, gst_rate: Number(e.target.value) })} /></label>
                <label>Payment terms (days)<input type="number" min="0" max="90" value={form.due_days} onChange={(e) => setForm({ ...form, due_days: Number(e.target.value) })} /></label>
              </div>
              <small className="payout-hint">Numbers look like {form.prefix || 'HFG'}/2026-27/0001 and restart each financial year. Fees are treated as GST inclusive; 0% prints a plain invoice.</small>
              <label>How cafes should pay you (bank account, UPI ID)<textarea rows={3} value={form.payment_details} onChange={(e) => setForm({ ...form, payment_details: e.target.value })} placeholder={'Account name, number and IFSC\nor UPI ID'} /></label>
              <label>Footer note<input value={form.footer_note} onChange={(e) => setForm({ ...form, footer_note: e.target.value })} maxLength={600} /></label>
            </section>
            </fieldset>
            <div className="modal-actions">
              <button className="action-button secondary" onClick={onClose}>Close</button>
              {editable ? <button className="action-button primary" disabled={busy} onClick={() => void save()}>Save profile</button> : null}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function InvoicesView({ api, query = '', composeFor, onComposeDone }: { api: Api; query?: string; composeFor?: number | null; onComposeDone?: () => void }) {
  const [data, setData] = useState<InvoiceList | null>(null);
  const [unbilledTotal, setUnbilledTotal] = useState<{ total: number; cafes: number } | null>(null);
  const [filter, setFilter] = useState<'all' | 'ISSUED' | 'OVERDUE' | 'PAID' | 'VOID'>('all');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState<number | null>(null);
  const [composing, setComposing] = useState(false);
  const canBill = useMember().can('money.write');
  const [profileOpen, setProfileOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const today = istToday();
      const [list, unbilled] = await Promise.all([
        api<InvoiceList>('admin/invoices'),
        api<Unbilled>(`admin/invoices/unbilled?from=${yearBefore(today)}&to=${today}`),
      ]);
      setData(list);
      setUnbilledTotal({ total: unbilled.total, cafes: unbilled.cafes.length });
    } catch (e) {
      setError(errorText(e, 'Could not load invoices.'));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (composeFor) setComposing(true); }, [composeFor]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.invoices || []).filter((r) => {
      if (q && !`${r.invoice_number} ${r.cafe_name} ${r.vendor_id}`.toLowerCase().includes(q)) return false;
      if (filter === 'OVERDUE') return r.overdue;
      if (filter !== 'all') return r.status === filter;
      return true;
    });
  }, [data, query, filter]);

  const s = data?.summary;
  const closeCompose = () => { setComposing(false); onComposeDone?.(); };

  return (
    <>
      <div className="payout-stats premium-stats">
        <div className="metric-card stat-amber"><span className="metric-label">Outstanding</span><strong>{inr(s?.outstanding || 0)}</strong><small>{s?.outstanding_count || 0} open invoice{s?.outstanding_count === 1 ? '' : 's'}</small></div>
        <div className="metric-card stat-red"><span className="metric-label">Overdue</span><strong>{inr(s?.overdue || 0)}</strong><small>{s?.overdue_count ? `${s.overdue_count} past due date` : 'Nothing overdue'}</small></div>
        <div className="metric-card stat-green"><span className="metric-label">Collected</span><strong>{inr(s?.collected || 0)}</strong><small>From paid invoices</small></div>
        <div className="metric-card stat-indigo"><span className="metric-label">Not invoiced yet</span><strong>{inr(unbilledTotal?.total || 0)}</strong><small>{unbilledTotal?.cafes ? `${unbilledTotal.cafes} cafe${unbilledTotal.cafes === 1 ? '' : 's'} owe fees · netted from payouts until invoiced` : 'No unbilled fees'}</small></div>
      </div>

      <div className="inline-actions payout-filters" role="tablist">
        {(['all', 'ISSUED', 'OVERDUE', 'PAID', 'VOID'] as const).map((f) => (
          <button key={f} className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>{f === 'all' ? 'All' : f === 'ISSUED' ? 'Open' : f === 'OVERDUE' ? 'Overdue' : f === 'PAID' ? 'Paid' : 'Void'}</button>
        ))}
        <span className="payout-toolbar-right">
          <button onClick={() => void load()} disabled={loading}><RefreshCcw size={15} className={loading ? 'spin' : ''} /> Refresh</button>
          <button onClick={() => setProfileOpen(true)}><Settings size={15} /> Invoice profile</button>
          {canBill ? <button className="action-button primary" onClick={() => setComposing(true)}><FilePlus2 size={15} /> New invoice</button> : null}
        </span>
      </div>

      {error ? <div className="action-notice bad">{error}</div> : null}

      <div className="ops-table invoices-table">
        <div className="ops-head"><span>Invoice</span><span>Cafe</span><span>Period</span><span>Issued</span><span>Due</span><span>Amount</span><span>Balance</span><span>Status</span><span /></div>
        {rows.map((r) => {
          const meta = statusMeta(r);
          return (
            <div className="ops-row" key={r.id}>
              <span className="payout-cafe"><strong>{r.invoice_number}</strong><small className="payout-sub">{r.line_count} booking{r.line_count === 1 ? '' : 's'}</small></span>
              <span className="payout-cafe"><strong>{r.cafe_name}</strong><small className="payout-sub">#{r.vendor_id}</small></span>
              <span>{longDate(r.period_from)}<small className="payout-sub">to {longDate(r.period_to)}</small></span>
              <span>{longDate(r.issue_date)}</span>
              <span className={r.overdue ? 'payout-negative' : ''}>{longDate(r.due_date)}</span>
              <strong>{inr(r.total)}</strong>
              <strong className={r.balance > 0 ? 'payout-amber' : ''}>{inr(r.balance)}</strong>
              <span><b className={`status-pill ${meta.tone}`} title={r.paid_reference || ''}>{meta.label}</b></span>
              <button onClick={() => setOpenId(r.id)}><FileText size={14} /> View</button>
            </div>
          );
        })}
        {!rows.length && !loading ? (
          <div className="empty-state payout-empty"><ReceiptIndianRupee size={18} /> {data?.invoices.length ? 'No invoices match this filter.' : 'No invoices yet. Use New invoice to bill a cafe for platform fees it owes Hash.'}</div>
        ) : null}
      </div>

      {openId !== null ? <InvoiceViewer api={api} invoiceId={openId} onClose={() => setOpenId(null)} onChanged={() => void load()} /> : null}
      {composing && canBill ? <NewInvoicePanel api={api} initialVendor={composeFor} onClose={closeCompose} onCreated={(id) => { closeCompose(); void load(); setOpenId(id); }} /> : null}
      {profileOpen ? <ProfilePanel api={api} onClose={() => setProfileOpen(false)} /> : null}
    </>
  );
}
