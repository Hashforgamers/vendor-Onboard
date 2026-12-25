'use client';

/* What a tournament host proves to Hash: documents, the approval of a college and the verification fee. */

import { useEffect, useState } from 'react';
import { ExternalLink, FileText } from 'lucide-react';
import { apiRequest } from '../lib';
import { Notice, Pill, errorText, formatDate, useMember } from '../ui';

export type Account = { name: string; upi?: string; account?: string; ifsc?: string };
export type HostPayment = { id: string; purpose: string; description: string; amount: number; status: 'paid' | 'refund_due' | 'refunded'; payment_id: string | null; problem: string | null; paid_at: string | null; organizer?: string; organizer_id?: number };
type HostDocument = { id: string; kind: 'pan' | 'id_proof' | 'committee_letter'; id_type: string | null; file_name: string; status: 'waiting' | 'accepted' | 'rejected'; note: string | null;
  uploaded_at: string; has_file: boolean; reviewed_by: string | null; reviewed_at: string | null };
export type Checks = {
  fee: number; fee_paid_at: string | null; documents: HostDocument[]; needed: string[]; open: string[];
  committee: { name: string | null; role: string | null; email: string | null; asked_at: string | null; confirmed_at: string | null; terms: string | null };
  payment: { details: Account | null; set_at: string | null; set_by: string | null };
};
type OpenFile = { mime: string; file_name: string; number: string | null; content: string | null };
type Run = (path: string, init: RequestInit, done: string, sent?: string) => Promise<boolean>;

const KINDS: Record<string, string> = { pan: 'PAN card', id_proof: 'Photo ID', committee_letter: 'Letter from the college' };
const IDS: Record<string, string> = { aadhaar: 'Aadhaar, last 4 digits', passport: 'Passport', driving_licence: 'Driving licence', voter_id: 'Voter ID' };
const json = (body: unknown, method = 'POST') => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const rupees = (value: number) => `₹${value.toLocaleString('en-IN')}`;

export function HostChecks({ hostId, kind, status, checks, editable, busy, run }: { hostId: number; kind: string; status: string; checks: Checks; editable: boolean; busy: boolean; run: Run }) {
  const { can } = useMember();
  return (
    <>
      <section className="cx-card">
        <div className="cx-card-head"><div><h2>Documents</h2><p className="cx-muted">Open each file, compare it with the application, then accept or refuse it. The file is deleted when you do. Opening is recorded in the audit log.</p></div></div>
        <div className="cx-list">{checks.needed.map((key) => {
          const doc = checks.documents.find((d) => d.kind === key);
          return doc ? <DocumentRow key={doc.id} hostId={hostId} doc={doc} editable={editable} busy={busy} run={run} />
            : <div className="cx-card-head" key={key}><strong>{KINDS[key]}</strong><Pill>Not sent</Pill></div>;
        })}</div>
        <dl className="cx-kv"><div><dt>Verification fee</dt><dd>{checks.fee_paid_at ? `${checks.fee ? `${rupees(checks.fee)}, ` : ''}paid ${formatDate(checks.fee_paid_at, true)}` : checks.fee ? `${rupees(checks.fee)}, not paid` : 'Nothing to pay'}</dd></div></dl>
      </section>
      {kind === 'college' ? <CollegeAccount key={JSON.stringify(checks.payment)} checks={checks} editable={can('money.write')} busy={busy} verified={status === 'verified'} run={run} /> : null}
    </>
  );
}

function DocumentRow({ hostId, doc, editable, busy, run }: { hostId: number; doc: HostDocument; editable: boolean; busy: boolean; run: Run }) {
  const [file, setFile] = useState<OpenFile | null>(null);
  const [url, setUrl] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState('');
  // The picture lives only in this tab and is forgotten when the row closes.
  useEffect(() => {
    if (!file?.content) { setUrl(''); return undefined; }
    const bytes = Uint8Array.from(atob(file.content), (c) => c.charCodeAt(0));
    const next = URL.createObjectURL(new Blob([bytes], { type: ['image/jpeg', 'image/png', 'application/pdf'].includes(file.mime) ? file.mime : 'application/octet-stream' }));
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  const open = async () => {
    setError('');
    try { setFile((await apiRequest<{ data: OpenFile }>(`admin/organizers/${hostId}/documents/${doc.id}/open`, json({}))).data); } catch (e) { setError(errorText(e, 'Could not open this document.')); }
  };
  const review = async (accept: boolean) => { if (await run(`/documents/${doc.id}`, json({ accept, note: note || '' }), accept ? 'Accepted. The file is deleted.' : 'Refused. The file is deleted.')) { setFile(null); setNote(null); } };
  return (
    <div className="cx-stack" style={{ paddingTop: 12, borderTop: '1px solid var(--cx-border)' }}>
      <div className="cx-card-head">
        <div><strong>{KINDS[doc.kind]}</strong><p className="cx-muted">{doc.id_type ? `${IDS[doc.id_type]}. ` : ''}{doc.file_name}, sent {formatDate(doc.uploaded_at, true)}{doc.reviewed_by ? `. Checked by ${doc.reviewed_by}` : ''}{doc.note ? `. “${doc.note}”` : ''}</p></div>
        <Pill tone={doc.status === 'accepted' ? 'good' : doc.status === 'rejected' ? 'bad' : 'warn'}>{doc.status === 'accepted' ? 'Accepted' : doc.status === 'rejected' ? 'Refused' : 'To check'}</Pill>
      </div>
      <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
      {file ? <>
        {file.number ? <p>Number: <strong>{file.number}</strong></p> : null}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {url && file.mime.startsWith('image/') ? <img src={url} alt={KINDS[doc.kind]} style={{ maxWidth: '100%', maxHeight: 460, objectFit: 'contain', borderRadius: 8 }} /> : null}
        {url && file.mime === 'application/pdf' ? <a className="cx-button" href={url} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} /> Open the PDF</a> : null}
      </> : null}
      {editable && note !== null ? <label className="cx-field">What is wrong? The host sees this.<input value={note} maxLength={500} autoFocus onChange={(e) => setNote(e.target.value)} /></label> : null}
      {editable ? <div className="cx-form-actions">
        {!file ? <button className="cx-button small" disabled={busy} onClick={() => void open()}><FileText size={13} /> {doc.has_file ? 'Open' : 'Show the number'}</button> : <button className="cx-button small ghost" onClick={() => setFile(null)}>Close</button>}
        {doc.status === 'waiting' ? (note === null ? <>
          <button className="cx-button small ghost" disabled={busy} onClick={() => setNote('')}>Refuse</button>
          <button className="cx-button small primary" disabled={busy || !file} title={file ? undefined : 'Open the document first'} onClick={() => void review(true)}>Accept</button>
        </> : <>
          <button className="cx-button small ghost" onClick={() => setNote(null)}>Back</button>
          <button className="cx-button small" disabled={busy || !note.trim()} onClick={() => void review(false)}>Refuse with this reason</button>
        </>) : null}
      </div> : null}
    </div>
  );
}

function CollegeAccount({ checks, editable, busy, verified, run }: { checks: Checks; editable: boolean; busy: boolean; verified: boolean; run: Run }) {
  const { committee, payment } = checks;
  const [form, setForm] = useState({ name: payment.details?.name || '', upi: payment.details?.upi || '', account: payment.details?.account || '', ifsc: payment.details?.ifsc || '' });
  const field = (key: keyof typeof form, label: string) => <label className="cx-field">{label}<input disabled={!editable || !committee.confirmed_at} autoComplete="off" value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} /></label>;
  return (
    <section className="cx-card">
      <div className="cx-card-head"><div><h2>College approval and payment account</h2><p className="cx-muted">Players pay entry fees straight to this account. Hash never receives the money.</p></div>
        <Pill tone={payment.set_at ? 'good' : payment.details ? 'warn' : 'neutral'}>{payment.set_at ? 'In use' : payment.details ? 'To check' : 'No account'}</Pill></div>
      <p>{committee.confirmed_at ? <>Approved by <strong>{committee.name}</strong>, {committee.role}, from <strong>{committee.email}</strong> on {formatDate(committee.confirmed_at, true)}, with the college terms of {committee.terms}.</>
        : committee.asked_at ? `Waiting for ${committee.name}, ${committee.role} (${committee.email}), asked ${formatDate(committee.asked_at, true)}.` : 'The host has not named a faculty member yet.'}</p>
      {committee.confirmed_at ? <>
        <p className="cx-muted">Before you accept: does the email address belong to the college website, and is the account in the name of the college? Send ₹1 or call the college if you are not sure.</p>
        <div className="cx-form-grid">{field('name', 'Account holder')}{field('upi', 'UPI ID')}{field('account', 'Account number')}{field('ifsc', 'IFSC')}</div>
        {payment.set_at ? <p className="cx-muted">Accepted by {payment.set_by} on {formatDate(payment.set_at, true)}.{verified ? '' : ' Players see it only after the host is verified.'}</p> : null}
        {editable ? <div className="cx-form-actions">
          {payment.details ? <button className="cx-button ghost" disabled={busy} onClick={() => { if (window.confirm('Take this account away? The college cannot charge for entry until you add one.')) void run('/payment-details', json({ payment: null }, 'PUT'), 'Account removed.'); }}>Remove</button> : null}
          <button className="cx-button primary" disabled={busy || !form.name.trim()} onClick={() => void run('/payment-details', json({ payment: form }, 'PUT'), 'Teams now pay to this account.')}>{payment.set_at ? 'Save changes' : 'Accept this account'}</button>
        </div> : <p className="cx-muted">Accepting or changing it needs a Finance, Admin or Owner account.</p>}
      </> : null}
    </section>
  );
}

export function PaymentRows({ rows, onChanged, onOpen }: { rows: HostPayment[]; onChanged: () => void; onOpen?: (hostId: number) => void }) {
  const { can } = useMember();
  const [busy, setBusy] = useState(''); const [error, setError] = useState('');
  const refund = async (row: HostPayment) => {
    if (!window.confirm(`Send ${rupees(row.amount)} back to the host through Razorpay? This cannot be undone.`)) return;
    setBusy(row.id); setError('');
    try { await apiRequest(`admin/organizers/refunds/${row.id}`, json({})); } catch (e) { setError(errorText(e, 'Could not send it back.')); }
    setBusy(''); onChanged();
  };
  if (!rows.length) return <p className="cx-muted">No payments yet.</p>;
  return (
    <div className="cx-list">
      <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
      {rows.map((row) => (
        <div className="cx-card-head" key={row.id} style={{ paddingBlock: 6 }}>
          <div><strong>{row.description}</strong><p className="cx-muted">{row.organizer ? `${row.organizer}, ` : ''}{formatDate(row.paid_at, true)}{row.payment_id ? `, ${row.payment_id}` : ''}{row.problem ? `. ${row.problem}` : ''}</p></div>
          <div className="cx-form-actions"><strong>{rupees(row.amount)}</strong><Pill tone={row.status === 'paid' ? 'good' : row.status === 'refunded' ? 'neutral' : 'bad'}>{row.status === 'paid' ? 'Paid' : row.status === 'refunded' ? 'Sent back' : 'Refund failed'}</Pill>
            {onOpen && row.organizer_id ? <button className="cx-button small ghost" onClick={() => onOpen(row.organizer_id!)}>Open host</button> : null}
            {can('money.write') && row.status !== 'refunded' ? <button className="cx-button small ghost" disabled={!!busy} onClick={() => void refund(row)}>{busy === row.id ? 'Sending…' : row.status === 'paid' ? 'Refund' : 'Try again'}</button> : null}</div>
        </div>))}
    </div>
  );
}
