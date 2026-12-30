'use client';

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Copy, FileSignature, FileText, Mail, Plus, RefreshCcw, Send, Store, Trash2, UserPlus, X } from 'lucide-react';
import { Drawer, useMember } from './ui';
import { addEmails, sameList } from './email-list';

// Partner contracts (draft -> follow-ups -> agreed -> Hash e-signs -> partner e-signs) and Hash team profiles.
// Backed by the marketplace backend through /api/marketplace/{contracts,team}.

export type ContractDetails = {
  trading_name: string; legal_name: string; constitution: string; gstin: string; pan: string; address: string; pickup_address: string;
  signatory_name: string; signatory_title: string; contact_email: string; contact_phone: string;
  commission_pct: string; pilot_days: string; start_date: string; featured_days: string; social_post_week: string; settlement: string;
  hash_signatory_name: string; hash_signatory_title: string;
};

export const blankDetails = (): ContractDetails => ({
  trading_name: '', legal_name: '', constitution: '', gstin: '', pan: '', address: '', pickup_address: '',
  signatory_name: '', signatory_title: '', contact_email: '', contact_phone: '',
  commission_pct: '5', pilot_days: '30', start_date: '', featured_days: '', social_post_week: '', settlement: '',
  hash_signatory_name: '', hash_signatory_title: '',
});

export type TeamMember = { id: string; name: string; title: string; email: string; phone: string; is_signatory: boolean; active: boolean };
export type Signature = { name: string; title?: string; email: string; at: string; ip?: string | null };
export type FollowUp = { id: string; at: string; by: string; note: string; channel: string; next_at?: string | null };
export type ContractEvent = { type: string; by: string; at: string; to?: string[]; cc?: string[]; error?: string };
type OnboardResult = { contract: Contract; vendor_id: string; email: string; portal_url: string; mail: { to: string[]; error?: string }; temporary_password?: string };
export type Contract = {
  id: string; reference: string; vendor_id: string | null; vendor_name?: string | null; status: 'draft' | 'sent' | 'negotiating' | 'agreed' | 'awaiting_partner' | 'signed' | 'cancelled';
  details: ContractDetails; stakeholder_ids: string[]; stakeholders: Array<{ id: string; name: string; email: string }>;
  partner_emails?: string[]; cc_emails?: string[];
  follow_ups: FollowUp[]; events: ContractEvent[]; next_follow_up_at: string | null; final_sha256?: string | null;
  hash_signature?: Signature | null; partner_signature?: Signature | null; sign_expires_at?: string | null; has_final: boolean;
  created_at: string; updated_at: string;
};
export type PartnerOption = { id: string; name: string; owner_email?: string | null; commission_bps: number; legal_name?: string | null; phone?: string | null; business_details?: Record<string, string> | null };

type ApiError = Error & { setup?: boolean };
async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/marketplace/${path}`, { ...init, cache: 'no-store' });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { message: text.slice(0, 300) }; }
  if (!res.ok && res.status === 401 && (data.code === 'signed_out' || data.code === 'session_expired')) window.location.href = `/login?next=${encodeURIComponent(window.location.pathname + window.location.hash)}`;
  if (!res.ok) throw Object.assign(new Error(String(data.message || data.error || `Request failed (${res.status})`)), { setup: Boolean(data.setup_required) }) as ApiError;
  return data as T;
}
const post = <T,>(path: string, body: unknown) => call<T>(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const errText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

export function detailsFromPartner(p: PartnerOption): ContractDetails {
  const b = p.business_details || {};
  const address = [b.address_line1, b.address_line2, b.city, b.state, b.postal_code].filter(Boolean).join(', ');
  return {
    ...blankDetails(),
    trading_name: p.name || '', legal_name: b.legal_name || p.legal_name || '', gstin: b.tax_id || '', pan: '', address,
    signatory_name: b.contact_name || '', contact_email: p.owner_email || b.support_email || '', contact_phone: b.phone || p.phone || '',
    commission_pct: p.commission_bps ? String(p.commission_bps / 100) : '5',
  };
}

export const STATUS_LABEL: Record<Contract['status'], string> = { draft: 'Draft', sent: 'Draft sent', negotiating: 'In follow-up', agreed: 'Agreed', awaiting_partner: 'Awaiting partner signature', signed: 'Signed', cancelled: 'Cancelled' };
export const STATUS_TONE: Record<Contract['status'], string> = { draft: 'warn', sent: 'warn', negotiating: 'warn', agreed: 'good', awaiting_partner: 'warn', signed: 'good', cancelled: 'bad' };
const fmt = (iso?: string | null, time = false) => (iso ? new Date(iso).toLocaleString('en-IN', time ? { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const today = () => new Date().toISOString().slice(0, 10);

async function openDocument(id: string, variant: 'draft' | 'final') {
  const win = window.open('', '_blank');
  try {
    const res = await fetch(`/api/marketplace/contracts/${id}/document?variant=${variant}`, { cache: 'no-store' });
    const text = await res.text();
    if (!res.ok) { let m = text; try { const j = JSON.parse(text); m = j.message || j.error || text; } catch { /* html */ } throw new Error(m); }
    const url = URL.createObjectURL(new Blob([text], { type: 'text/html' }));
    if (win) win.location.href = url; else window.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e) { win?.close(); throw e; }
}

/* ---------------- Contracts list ---------------- */

export function ContractsPanel({ partners, prefill, onPrefillUsed, canWrite, onPartnersChanged }: { partners: PartnerOption[]; prefill: PartnerOption | null; onPrefillUsed: () => void; canWrite: boolean; onPartnersChanged?: () => void }) {
  const [rows, setRows] = useState<Contract[]>([]);
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [mailReady, setMailReady] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<{ contract: Contract | null; seed?: { details: ContractDetails; vendor_id: string | null } } | null>(null);
  const [filter, setFilter] = useState<'open' | 'all' | 'signed'>('open');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { const d = await call<{ contracts: Contract[]; team: TeamMember[]; mail_configured: boolean }>('contracts'); setRows(d.contracts); setTeam(d.team); setMailReady(d.mail_configured); }
    catch (e) { setError(errText(e, 'Unable to load contracts.')); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!prefill) return;
    setOpen({ contract: null, seed: { details: detailsFromPartner(prefill), vendor_id: prefill.id } });
    onPrefillUsed();
  }, [prefill, onPrefillUsed]);

  const shown = useMemo(() => rows.filter((r) => filter === 'all' || (filter === 'signed' ? r.status === 'signed' : !['signed', 'cancelled'].includes(r.status))), [rows, filter]);
  const dueFollowUps = rows.filter((r) => r.next_follow_up_at && r.next_follow_up_at <= today() && !['signed', 'cancelled'].includes(r.status)).length;

  const upsert = (c: Contract) => { setRows((list) => [c, ...list.filter((r) => r.id !== c.id)]); setOpen((o) => (o ? { contract: c } : o)); };

  return (
    <section className="contracts-panel">
      <div className="contracts-toolbar">
        <div className="segmented-filter">
          {(['open', 'signed', 'all'] as const).map((f) => <button key={f} className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>{f === 'open' ? 'In progress' : f === 'signed' ? 'Signed' : 'All'}</button>)}
        </div>
        {dueFollowUps ? <span className="status-pill warn">{dueFollowUps} follow-up{dueFollowUps > 1 ? 's' : ''} due</span> : null}
        <div className="inline-actions">
          <button onClick={() => void load()} disabled={loading}><RefreshCcw size={15} /> Refresh</button>
          {canWrite ? <button className="cx-button primary small" onClick={() => setOpen({ contract: null, seed: { details: blankDetails(), vendor_id: null } })}><Plus size={15} /> New draft contract</button> : null}
        </div>
      </div>
      {!mailReady ? <div className="action-notice">Email isn&apos;t set up on the marketplace backend yet, so drafts and signing links can&apos;t be emailed. You can still preview drafts, sign for Hash and copy the signing link. To turn email on, add <code>SMTP_HOST</code>, <code>SMTP_USER</code>, <code>SMTP_PASS</code> and <code>MAIL_FROM</code> on Render.</div> : null}
      {error ? <div className="action-notice bad">{error}</div> : null}
      <div className="ops-table contracts-table">
        <div className="ops-head"><span>Partner</span><span>Status</span><span>Commission</span><span>Next follow-up</span><span>Hash team</span><span>Updated</span><span /></div>
        {loading && !rows.length ? <div className="empty-state">Loading contracts…</div> : null}
        {!loading && !shown.length ? <div className="empty-state">{rows.length ? 'Nothing here.' : 'No contracts yet. Start a draft, or use "Draft contract" on a partner.'}</div> : null}
        {shown.map((r) => (
          <div className="ops-row clickable" key={r.id} onClick={() => setOpen({ contract: r })}>
            <div><strong>{r.details.trading_name || 'Untitled draft'}</strong><small>{r.details.legal_name || r.reference}</small></div>
            <span className={`status-pill ${STATUS_TONE[r.status]}`}>{STATUS_LABEL[r.status]}</span>
            <span>{r.details.commission_pct || '–'}% · {r.details.pilot_days || 30} days</span>
            <span className={r.next_follow_up_at && r.next_follow_up_at <= today() && !['signed', 'cancelled'].includes(r.status) ? 'warn-text' : ''}>{r.next_follow_up_at ? fmt(r.next_follow_up_at) : '–'}</span>
            <span>{r.stakeholders.length ? r.stakeholders.map((s) => s.name.split(' ')[0]).join(', ') : '–'}</span>
            <span>{fmt(r.updated_at, true)}</span>
            <span className="row-link">Open</span>
          </div>
        ))}
      </div>
      {open ? <ContractDrawer key={open.contract?.id || 'new'} contract={open.contract} seed={open.seed} partners={partners} team={team} mailReady={mailReady} canWrite={canWrite} onClose={() => setOpen(null)} onSaved={upsert} onTeamAdded={(m) => setTeam((list) => [...list.filter((t) => t.id !== m.id), m])} onPartnersChanged={onPartnersChanged} /> : null}
    </section>
  );
}

/* ---------------- Contract drawer ---------------- */

const FIELD_GROUPS: Array<{ title: string; fields: Array<{ key: keyof ContractDetails; label: string; type?: 'text' | 'email' | 'date' | 'number' | 'textarea' | 'select'; placeholder?: string; options?: string[]; required?: boolean }> }> = [
  { title: 'Partner', fields: [
    { key: 'trading_name', label: 'Trading / brand name', required: true },
    { key: 'legal_name', label: 'Legal entity or proprietor name', required: true },
    { key: 'constitution', label: 'Constitution', type: 'select', options: ['', 'Private Limited Company', 'LLP', 'Partnership firm', 'Sole proprietorship', 'Public Limited Company', 'Other'] },
    { key: 'gstin', label: 'GSTIN', placeholder: 'If applicable' },
    { key: 'pan', label: 'PAN', required: true },
    { key: 'address', label: 'Registered / principal address', type: 'textarea', required: true },
    { key: 'pickup_address', label: 'Pickup address', type: 'textarea', placeholder: 'Leave blank if same as registered' },
  ] },
  { title: 'Signatory and contact', fields: [
    { key: 'signatory_name', label: 'Signatory full name', required: true },
    { key: 'signatory_title', label: 'Designation', placeholder: 'Founder, Director…', required: true },
    { key: 'contact_email', label: 'Signatory email (contract and OTP go here)', type: 'email', required: true },
    { key: 'contact_phone', label: 'Phone' },
  ] },
  { title: 'Pilot terms', fields: [
    { key: 'commission_pct', label: 'Commission %', type: 'number', required: true },
    { key: 'pilot_days', label: 'Pilot length (days)', type: 'number' },
    { key: 'start_date', label: 'Go-live date', type: 'date', required: true },
    { key: 'featured_days', label: 'Featured placement (days)', type: 'number' },
    { key: 'social_post_week', label: 'Intro social post (date or week)' },
    { key: 'settlement', label: 'Settlement frequency & payout deadline', placeholder: 'e.g. Weekly, within 7 days of delivery' },
  ] },
];

function ContractDrawer({ contract, seed, partners, team, mailReady, canWrite, onClose, onSaved, onTeamAdded, onPartnersChanged }: {
  contract: Contract | null; seed?: { details: ContractDetails; vendor_id: string | null }; partners: PartnerOption[]; team: TeamMember[]; mailReady: boolean; canWrite: boolean;
  onClose: () => void; onSaved: (c: Contract) => void; onTeamAdded: (m: TeamMember) => void; onPartnersChanged?: () => void;
}) {
  const [login, setLogin] = useState<OnboardResult | null>(null);
  const { member } = useMember();
  const [quick, setQuick] = useState({ name: member?.name || '', title: '', email: member?.email || '' });
  const [details, setDetails] = useState<ContractDetails>({ ...blankDetails(), ...(contract?.details || seed?.details || {}) });
  const [vendorId, setVendorId] = useState<string | null>(contract?.vendor_id ?? seed?.vendor_id ?? null);
  const [stakeholders, setStakeholders] = useState<string[]>(contract?.stakeholder_ids || team.filter((t) => t.active && t.is_signatory).map((t) => t.id));
  const [partnerEmails, setPartnerEmails] = useState<string[]>(contract?.partner_emails || []);
  const [ccEmails, setCcEmails] = useState<string[]>(contract?.cc_emails || []);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [note, setNote] = useState({ note: '', channel: 'call', next_at: '' });
  const [signer, setSigner] = useState(team.find((t) => t.active && t.is_signatory)?.id || '');
  const [message, setMessage] = useState('');
  const [signLink, setSignLink] = useState('');

  const locked = contract ? ['awaiting_partner', 'signed', 'cancelled'].includes(contract.status) : false;
  const editable = canWrite && !locked;
  const activeTeam = team.filter((t) => t.active);
  const signatories = activeTeam.filter((t) => t.is_signatory);
  const missing = FIELD_GROUPS.flatMap((g) => g.fields).filter((f) => f.required && !String(details[f.key] || '').trim()).map((f) => f.label);
  const termsDirty = !contract || JSON.stringify({ ...blankDetails(), ...contract.details }) !== JSON.stringify(details) || (contract.vendor_id || null) !== vendorId;
  const recipientsDirty = !contract || !sameList(contract.stakeholder_ids, stakeholders) || !sameList(contract.partner_emails || [], partnerEmails) || !sameList(contract.cc_emails || [], ccEmails);
  // Who gets the emails can still change while waiting for the partner's signature; the terms can't.
  const recipientsEditable = canWrite && (editable || contract?.status === 'awaiting_partner');
  const dirty = recipientsDirty || (editable && termsDirty);

  const run = async (label: string, work: () => Promise<void>) => { setBusy(label); setError(''); setNotice(''); try { await work(); } catch (e) { setError(errText(e, 'Something went wrong.')); } finally { setBusy(''); } };

  const save = async (): Promise<Contract> => {
    const payload = { ...(editable ? { details, vendor_id: vendorId } : {}), stakeholder_ids: stakeholders, partner_emails: partnerEmails, cc_emails: ccEmails };
    const d = contract ? await post<{ result: Contract }>('contracts', { action: 'update', id: contract.id, ...payload }) : await post<{ result: Contract }>('contracts', { action: 'create', ...payload });
    onSaved(d.result);
    return d.result;
  };
  const ensureSaved = async () => (dirty && recipientsEditable ? save() : (contract as Contract));

  const pickPartner = (id: string) => {
    setVendorId(id || null);
    const p = partners.find((x) => x.id === id);
    if (!p || contract) return;
    const from = detailsFromPartner(p);
    setDetails((cur) => Object.fromEntries(Object.entries(cur).map(([k, value]) => [k, value && value !== blankDetails()[k as keyof ContractDetails] ? value : from[k as keyof ContractDetails] || value])) as ContractDetails);
  };

  const recipients = [...new Set([details.contact_email, ...partnerEmails, ...activeTeam.filter((t) => stakeholders.includes(t.id)).map((t) => t.email), ...ccEmails].map((e) => e.trim().toLowerCase()).filter(Boolean))];

  const hashCc = (
    <section className="contract-section">
      <h3>CC Hash employees</h3>
      <p className="muted-note">They are copied on the draft, the signing link and the signed copy.</p>
      {activeTeam.length ? (
        <div className="stakeholder-list">
          {activeTeam.map((t) => (
            <label key={t.id} className="stakeholder">
              <input type="checkbox" disabled={!recipientsEditable} checked={stakeholders.includes(t.id)} onChange={(e) => setStakeholders(e.target.checked ? [...stakeholders, t.id] : stakeholders.filter((x) => x !== t.id))} />
              <span><strong>{t.name}</strong><small>{t.title ? `${t.title} · ` : ''}{t.email}{t.is_signatory ? ' · signatory' : ''}</small></span>
            </label>
          ))}
        </div>
      ) : null}
      <EmailList label={activeTeam.length ? 'Someone not listed above' : 'Hash employee emails'} placeholder="name@hashforgamers.com" values={ccEmails} onChange={setCcEmails} disabled={!recipientsEditable} />
    </section>
  );

  return (
    <Drawer
      width={920}
      title={contract ? details.trading_name || 'Contract' : 'New draft contract'}
      subtitle={contract ? <>{contract.reference} · <span className={`status-pill ${STATUS_TONE[contract.status]}`}>{STATUS_LABEL[contract.status]}</span></> : 'Fill the partner details, then save. You can preview and email the draft after saving.'}
      onClose={onClose}
      actions={contract ? <button onClick={() => void run('preview', () => openDocument(contract.id, contract.has_final ? 'final' : 'draft'))} disabled={!!busy}><FileText size={15} /> {contract.has_final ? 'Signed copy' : 'Preview draft'}</button> : null}
    >
      <div className="contract-drawer">
        {error ? <div className="action-notice bad">{error}</div> : null}
        {notice ? <div className="action-notice good">{notice}</div> : null}
        {locked && contract?.status !== 'cancelled' ? <div className="action-notice">Terms are frozen because the contract has been signed for Hash. To change them, cancel this contract and start a new draft.</div> : null}

        {contract ? (
          <>
            {canWrite && ['draft', 'sent', 'negotiating'].includes(contract.status) ? (
              <section className="contract-section agree-box">
                <h3>Terms agreed?</h3>
                <p className="muted-note">Once the partner accepts the terms, mark it agreed. You can then sign for Hash and send it for the partner&apos;s e-signature.</p>
                <div className="inline-actions">
                  <button className="cx-button primary small" disabled={!!busy} onClick={() => void run('agree', async () => { const c = await ensureSaved(); const d = await post<{ result: Contract }>('contracts', { action: 'set_status', id: c.id, status: 'agreed' }); onSaved(d.result); })}><CheckCircle2 size={15} /> Mark as agreed</button>
                  <button className="danger" disabled={!!busy} onClick={() => { if (window.confirm('Cancel this contract?')) void run('cancel', async () => { const d = await post<{ result: Contract }>('contracts', { action: 'set_status', id: contract.id, status: 'cancelled' }); onSaved(d.result); }); }}>Cancel contract</button>
                </div>
              </section>
            ) : null}

            {canWrite && contract.status === 'agreed' ? (
              <section className="contract-section sign-box">
                <h3><FileSignature size={16} /> Sign for Hash and send for e-signature</h3>
                {missing.length ? <div className="action-notice bad">Fill these first: {missing.join(', ')}.</div> : null}
                <div className="form-grid-compact">
                  <label>Signing for Hash<select value={signer} onChange={(e) => setSigner(e.target.value)}><option value="">Choose a signatory</option>{signatories.map((t) => <option key={t.id} value={t.id}>{t.name}{t.title ? ` · ${t.title}` : ''}</option>)}</select></label>
                  <label className="span-2">Message to partner (optional)<input value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Shown in the email above the Review and sign button" /></label>
                </div>
                {!signatories.length ? (
                  <div className="quick-signatory">
                    <p className="muted-note">No one is set up to sign for Hash yet. Add a signatory here (it also appears in the Hash team tab).</p>
                    <div className="form-grid-compact quick-signatory-row">
                      <label>Full name<input value={quick.name} onChange={(e) => setQuick({ ...quick, name: e.target.value })} placeholder="Bhanu Joshi" /></label>
                      <label>Designation<input value={quick.title} onChange={(e) => setQuick({ ...quick, title: e.target.value })} placeholder="Founder & CEO" /></label>
                      <label>Work email<input type="email" value={quick.email} onChange={(e) => setQuick({ ...quick, email: e.target.value })} /></label>
                      <button className="cx-button primary small" disabled={!!busy || quick.name.trim().length < 2 || !/^\S+@\S+\.\S+$/.test(quick.email.trim())} onClick={() => void run('signatory', async () => {
                        const d = await post<{ result: TeamMember }>('team', { action: 'save', name: quick.name.trim(), title: quick.title.trim(), email: quick.email.trim(), phone: '', is_signatory: true, active: true });
                        onTeamAdded(d.result); setSigner(d.result.id); setNotice(`${d.result.name} can now sign for Hash.`);
                      })}><UserPlus size={15} /> {busy === 'signatory' ? 'Adding…' : 'Add signatory'}</button>
                    </div>
                  </div>
                ) : null}
                <div className="inline-actions">
                  <button className="cx-button primary small" disabled={!!busy || !signer || missing.length > 0} onClick={() => void run('sign', async () => {
                    const c = await ensureSaved();
                    const who = signatories.find((t) => t.id === signer);
                    if (!window.confirm(`Sign this agreement electronically as ${who?.name} for Hashforgamers Private Limited${mailReady ? ` and email the signing link to ${recipients.join(', ')}` : ''}? The terms will be frozen.`)) return;
                    const d = await post<{ result: { contract: Contract; sign_link: string; mail: { to?: string[]; error?: string } } }>('contracts', { action: 'sign_and_send', id: c.id, signer_id: signer, message: message || undefined });
                    onSaved(d.result.contract); setSignLink(d.result.sign_link);
                    setNotice(d.result.mail?.error ? `Signed for Hash. The email could not be sent (${d.result.mail.error}). Copy the signing link below and send it yourself.` : `Signed for Hash and sent to ${d.result.mail?.to?.join(', ')}.`);
                  })}><Send size={15} /> {busy === 'sign' ? 'Signing…' : 'Sign for Hash & send'}</button>
                  <button disabled={!!busy} onClick={() => void run('reopen', async () => { const d = await post<{ result: Contract }>('contracts', { action: 'set_status', id: contract.id, status: 'negotiating' }); onSaved(d.result); })}>Back to follow-up</button>
                </div>
              </section>
            ) : null}

            {contract.status === 'awaiting_partner' || contract.status === 'signed' ? (
              <section className="contract-section">
                <h3>Signatures</h3>
                <div className="sig-grid">
                  <SignatureCard label="Hashforgamers Private Limited" sig={contract.hash_signature} />
                  <SignatureCard label={details.legal_name || details.trading_name} sig={contract.partner_signature} pending={contract.sign_expires_at ? `Waiting. Link valid until ${fmt(contract.sign_expires_at, true)}.` : undefined} />
                </div>
                {contract.final_sha256 ? <p className="muted-note mono">SHA-256 {contract.final_sha256}</p> : null}
                {signLink ? <div className="sign-link"><input readOnly value={signLink} onFocus={(e) => e.target.select()} /><button onClick={() => void navigator.clipboard.writeText(signLink).then(() => setNotice('Signing link copied.'))}><Copy size={14} /> Copy</button></div> : null}
                {canWrite && contract.status === 'awaiting_partner' ? (
                  <div className="inline-actions">
                    <button disabled={!!busy} onClick={() => void run('resend', async () => {
                      await ensureSaved();
                      const d = await post<{ result: { contract: Contract; sign_link: string; mail: { to?: string[]; error?: string } } }>('contracts', { action: 'resend_link', id: contract.id });
                      onSaved(d.result.contract); setSignLink(d.result.sign_link);
                      setNotice(d.result.mail?.error ? `New link created; email failed (${d.result.mail.error}). Copy the link and send it yourself.` : `New signing link sent to ${d.result.mail?.to?.join(', ')}. The old link no longer works.`);
                    })}><RefreshCcw size={14} /> New link & resend</button>
                    <button className="danger" disabled={!!busy} onClick={() => { if (window.confirm('Cancel this contract? The signing link stops working.')) void run('cancel', async () => { const d = await post<{ result: Contract }>('contracts', { action: 'set_status', id: contract.id, status: 'cancelled' }); onSaved(d.result); }); }}>Cancel</button>
                  </div>
                ) : null}
              </section>
            ) : null}
            {contract.status === 'signed' ? (
              <section className="contract-section onboard-box">
                <h3><Store size={16} /> Marketplace account</h3>
                {contract.vendor_id ? (
                  <p className="muted-note">On the marketplace as <strong>{partners.find((p) => p.id === contract.vendor_id)?.name || details.trading_name}</strong>{contract.events.some((e) => e.type === 'login_emailed') ? `. Sign-in details were emailed to ${details.contact_email}.` : '.'}</p>
                ) : (
                  <>
                    <p className="muted-note">{contract.events.some((e) => e.type === 'onboarding_failed') ? 'Automatic onboarding did not finish. ' : ''}Create the partner&apos;s marketplace login from this contract ({details.trading_name}, {details.commission_pct}% commission) and email them their sign-in details and dashboard link.</p>
                    {canWrite ? <div className="inline-actions"><button className="cx-button primary small" disabled={!!busy} onClick={() => void run('onboard', async () => {
                      if (!window.confirm(`Create a marketplace login for ${details.trading_name} and email it to ${details.contact_email}?`)) return;
                      const d = await post<{ result: OnboardResult }>('contracts', { action: 'onboard', id: contract.id });
                      onSaved(d.result.contract); setLogin(d.result); onPartnersChanged?.();
                      setNotice(d.result.mail.error ? `${details.trading_name} is on the marketplace, but the login email failed (${d.result.mail.error}). Share the details below yourself.` : `${details.trading_name} is on the marketplace. Sign-in details were emailed to ${d.result.mail.to.join(', ')}.`);
                    })}><Store size={15} /> {busy === 'onboard' ? 'Onboarding…' : 'Onboard & email login'}</button></div> : null}
                  </>
                )}
                {login?.temporary_password ? (() => {
                  const text = `Hash partner dashboard: ${login.portal_url}\nEmail: ${login.email}\nTemporary password: ${login.temporary_password}\nYou will be asked to set a new password at first sign-in.`;
                  return <div className="action-notice partner-credentials"><strong>Copy these now; the password is not shown again.</strong><pre>{text}</pre><button onClick={() => void navigator.clipboard.writeText(text).then(() => setNotice('Sign-in details copied.'))}><Copy size={14} /> Copy sign-in details</button></div>;
                })() : null}
              </section>
            ) : null}
            <section className="contract-section">
              <h3>Follow-ups</h3>
              {canWrite && !['signed', 'cancelled'].includes(contract.status) ? (
                <div className="form-grid-compact followup-form">
                  <label>Type<select value={note.channel} onChange={(e) => setNote({ ...note, channel: e.target.value })}><option value="call">Call</option><option value="whatsapp">WhatsApp</option><option value="email">Email</option><option value="meeting">Meeting</option><option value="note">Note</option></select></label>
                  <label className="span-2">What happened<input value={note.note} onChange={(e) => setNote({ ...note, note: e.target.value })} placeholder="e.g. Wants 4% commission and weekly payouts" /></label>
                  <label>Next follow-up<input type="date" value={note.next_at} min={today()} onChange={(e) => setNote({ ...note, next_at: e.target.value })} /></label>
                  <div className="inline-actions"><button disabled={!!busy || note.note.trim().length < 2} onClick={() => void run('note', async () => { const d = await post<{ result: Contract }>('contracts', { action: 'follow_up', id: contract.id, note: note.note, channel: note.channel, next_at: note.next_at || null }); onSaved(d.result); setNote({ note: '', channel: note.channel, next_at: '' }); })}><Plus size={14} /> Log follow-up</button></div>
                </div>
              ) : null}
              <ol className="timeline">
                {[...contract.follow_ups].reverse().map((f) => <li key={f.id}><b>{f.channel}</b> · {f.note}<small>{fmt(f.at, true)} · {f.by}{f.next_at ? ` · next ${fmt(f.next_at)}` : ''}</small></li>)}
                {[...contract.events].reverse().filter((e) => e.type !== 'updated').map((e, i) => <li key={`${e.type}-${i}`} className="event"><b>{EVENT_LABEL[e.type] || e.type.replace(/_/g, ' ')}</b>{e.to ? ` · to ${e.to.join(', ')}` : ''}{e.cc?.length ? ` · CC ${e.cc.join(', ')}` : ''}{e.error ? ` · ${e.error}` : ''}<small>{fmt(e.at, true)} · {e.by}</small></li>)}
              </ol>
            </section>

          </>
        ) : null}

        <details className="contract-details" open={!contract || !locked}>
          <summary>Contract details</summary>
          <div className="contract-drawer">
        <section className="contract-section">
          <h3>Link to partner</h3>
          <div className="form-grid-compact">
            <label>Marketplace partner (optional)<select value={vendorId || ''} disabled={!editable} onChange={(e) => pickPartner(e.target.value)}><option value="">New partner: onboard after signing</option>{partners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          </div>
        </section>

        {FIELD_GROUPS.map((g) => (
          <Fragment key={g.title}>
          <section className="contract-section">
            <h3>{g.title}</h3>
            <div className="form-grid-compact contract-grid">
              {g.fields.map((f) => (
                <label key={f.key} className={f.type === 'textarea' ? 'span-2' : ''}>
                  <span>{f.label}{f.required ? <em className="req"> *</em> : null}</span>
                  {f.type === 'textarea' ? <textarea rows={2} value={details[f.key]} placeholder={f.placeholder} disabled={!editable} onChange={(e) => setDetails({ ...details, [f.key]: e.target.value })} />
                    : f.type === 'select' ? <select value={details[f.key]} disabled={!editable} onChange={(e) => setDetails({ ...details, [f.key]: e.target.value })}>{f.options!.map((o) => <option key={o} value={o}>{o || 'Choose…'}</option>)}</select>
                    : <input type={f.type || 'text'} value={details[f.key]} placeholder={f.placeholder} disabled={!editable} min={f.type === 'number' ? 0 : undefined} step={f.key === 'commission_pct' ? 0.01 : undefined} onChange={(e) => setDetails({ ...details, [f.key]: f.key === 'pan' || f.key === 'gstin' ? e.target.value.toUpperCase() : e.target.value })} />}
                </label>
              ))}
            </div>
            {g.title === 'Signatory and contact' ? <EmailList label="Other partner emails" hint="They get the draft, the signing link and the signed copy. The signing code still goes only to the signatory." placeholder="partner@brand.com" values={partnerEmails} exclude={details.contact_email} onChange={setPartnerEmails} disabled={!recipientsEditable} /> : null}
          </section>
          {g.title === 'Signatory and contact' ? hashCc : null}
          </Fragment>
        ))}

          </div>
        </details>

        {recipientsEditable ? (
          <div className="inline-actions sticky-actions">
            <button className="cx-button primary small" disabled={!!busy} onClick={() => void run('save', async () => { await ensureSaved(); setNotice('Saved.'); })}>{busy === 'save' ? 'Saving…' : contract ? 'Save changes' : 'Create draft'}</button>
            {contract && editable ? <button disabled={!!busy || !mailReady || !details.contact_email} title={!mailReady ? 'Email is not set up on the marketplace backend' : ''} onClick={() => void run('send', async () => {
              const c = await ensureSaved();
              if (!window.confirm(`Email the draft to ${recipients.join(', ')}?`)) return;
              const d = await post<{ result: { contract: Contract; sent: { to: string[]; cc: string[] } } }>('contracts', { action: 'send_draft', id: c.id, message: message || undefined });
              onSaved(d.result.contract); setNotice(`Draft emailed to ${d.result.sent.to.join(', ')}${d.result.sent.cc.length ? `, CC ${d.result.sent.cc.join(', ')}` : ''}.`);
            })}><Mail size={15} /> Email draft to partner</button> : null}
          </div>
        ) : null}

      </div>
    </Drawer>
  );
}

export const EVENT_LABEL: Record<string, string> = { created: 'Draft created', draft_emailed: 'Draft emailed', status_agreed: 'Marked agreed', status_negotiating: 'Back to follow-up', status_cancelled: 'Cancelled', hash_signed: 'Signed for Hash', sign_request_emailed: 'Signing link emailed', link_reissued: 'New signing link', otp_sent: 'Partner requested code', partner_signed: 'Partner signed', signed_copy_emailed: 'Signed copy emailed', onboarding_started: 'Onboarding started', onboarded: 'Onboarded to marketplace', onboarding_failed: 'Onboarding failed', login_emailed: 'Login emailed to partner' };

export function EmailList({ label, hint, placeholder, values, exclude = '', disabled, onChange }: { label: string; hint?: string; placeholder: string; values: string[]; exclude?: string; disabled: boolean; onChange: (list: string[]) => void }) {
  const [text, setText] = useState('');
  const [bad, setBad] = useState('');
  const add = (raw: string) => {
    if (!raw.trim()) { setBad(''); return; }
    const { list, invalid } = addEmails(values, raw, exclude);
    if (list.length !== values.length) onChange(list);
    setText(invalid.join(' ')); setBad(invalid.length ? `Not a valid email: ${invalid.join(', ')}` : '');
  };
  if (disabled && !values.length) return null;
  return (
    <div className="email-list">
      <label><span>{label}</span>
        {disabled ? null : (
          <span className="email-list-row">
            <input type="text" inputMode="email" value={text} placeholder={placeholder} onChange={(e) => { setBad(''); if (/[,;\s]$/.test(e.target.value)) add(e.target.value); else setText(e.target.value); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(text); } }} onBlur={() => add(text)} />
            <button type="button" onClick={() => add(text)}><Plus size={14} /> Add</button>
          </span>
        )}
      </label>
      {values.length ? <ul>{values.map((v) => <li key={v}>{v}{disabled ? null : <button type="button" aria-label={`Remove ${v}`} onClick={() => onChange(values.filter((x) => x !== v))}><X size={13} /></button>}</li>)}</ul> : null}
      {bad ? <small className="warn-text" role="alert">{bad}</small> : hint ? <small>{hint}</small> : null}
    </div>
  );
}

export function SignatureCard({ label, sig, pending }: { label: string; sig?: Signature | null; pending?: string }) {
  return (
    <div className={`sig-card ${sig ? 'done' : ''}`}>
      <small>{label}</small>
      {sig ? <><strong>{sig.name}</strong><span>{sig.title}</span><span>{sig.email}</span><span>{fmt(sig.at, true)}{sig.ip ? ` · IP ${sig.ip}` : ''}</span></> : <span>{pending || 'Not signed yet'}</span>}
    </div>
  );
}

/* ---------------- Hash team profiles ---------------- */

export function TeamPanel({ canWrite }: { canWrite: boolean }) {
  const blank = { id: '', name: '', title: '', email: '', phone: '', is_signatory: false, active: true };
  const [rows, setRows] = useState<TeamMember[]>([]);
  const [form, setForm] = useState(blank);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { try { setRows((await call<{ team: TeamMember[] }>('team')).team); } catch (e) { setError(errText(e, 'Unable to load team.')); } }, []);
  useEffect(() => { void load(); }, [load]);
  const save = async () => {
    setError(''); setBusy(true);
    try { await post('team', { action: 'save', ...form, id: form.id || undefined }); setForm(blank); await load(); }
    catch (e) { setError(errText(e, 'Unable to save.')); } finally { setBusy(false); }
  };
  const remove = async (t: TeamMember) => { if (!window.confirm(`Remove ${t.name}? They will no longer be CC'd.`)) return; try { await post('team', { action: 'delete', id: t.id }); await load(); } catch (e) { setError(errText(e, 'Unable to remove.')); } };
  return (
    <section className="contracts-panel">
      {error ? <div className="action-notice bad">{error}</div> : null}
      {canWrite ? (
        <section className="e2e-card">
          <h3>{form.id ? 'Edit team member' : 'Add a Hash team member'}</h3>
          <p>Team members can be CC&apos;d on partner contract emails. Mark authorised signatories to let them sign contracts for Hash.</p>
          <div className="form-grid-compact four">
            <label>Full name<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
            <label>Designation<input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Founder & CEO" /></label>
            <label>Work email<input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
            <label>Phone<input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
          </div>
          <div className="team-flags">
            <label className="check-inline"><input type="checkbox" checked={form.is_signatory} onChange={(e) => setForm({ ...form, is_signatory: e.target.checked })} /> Authorised signatory for Hash</label>
            <label className="check-inline"><input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> Active</label>
          </div>
          <div className="inline-actions">
            <button className="cx-button primary small" disabled={busy || form.name.trim().length < 2 || !/^\S+@\S+\.\S+$/.test(form.email)} onClick={() => void save()}><UserPlus size={15} /> {form.id ? 'Save' : 'Add member'}</button>
            {form.id ? <button onClick={() => setForm(blank)}>Cancel</button> : null}
          </div>
        </section>
      ) : null}
      <div className="ops-table team-table">
        <div className="ops-head"><span>Name</span><span>Designation</span><span>Email</span><span>Phone</span><span>Role</span><span /></div>
        {!rows.length ? <div className="empty-state">No team members yet.</div> : null}
        {rows.map((t) => (
          <div className="ops-row" key={t.id}>
            <strong>{t.name}</strong><span>{t.title || '–'}</span><span>{t.email}</span><span>{t.phone || '–'}</span>
            <span>{t.is_signatory ? <span className="status-pill good">Signatory</span> : <span className="status-pill">Stakeholder</span>}{!t.active ? <span className="status-pill bad">Inactive</span> : null}</span>
            {canWrite ? <div className="inline-actions"><button onClick={() => setForm({ ...t, phone: t.phone || '' })}>Edit</button><button className="danger" onClick={() => void remove(t)} aria-label={`Remove ${t.name}`}><Trash2 size={14} /></button></div> : <span />}
          </div>
        ))}
      </div>
    </section>
  );
}
