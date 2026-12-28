'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlarmClock, Check, Mail, Plus, RotateCcw, Send } from 'lucide-react';
import { apiRequest, cafeLabel } from '../lib';
import { EmptyState, Notice, Pill, errorText, formatDate, relativeTime } from '../ui';

export type Followup = {
  id: number;
  vendor_id?: number | null;
  lead_id?: number | null;
  cafe_name?: string | null;
  display_name?: string | null;
  owner_name?: string | null;
  kind: 'document' | 'onboarding' | 'payment' | 'general';
  title: string;
  note: string;
  channel: 'email' | 'call' | 'whatsapp' | 'visit';
  status: 'open' | 'done' | 'cancelled';
  due_at: string;
  assigned_to?: number | null;
  assigned_name?: string | null;
  reminder_count: number;
  last_reminder_at?: string | null;
  auto_reminders: boolean;
  created_by?: string | null;
  created_at: string;
  completed_at?: string | null;
  completed_by?: string | null;
};

export const KIND_LABELS: Record<Followup['kind'], string> = { document: 'Documents', onboarding: 'Onboarding', payment: 'Payment', general: 'General' };
const json = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export function dueTone(followup: Pick<Followup, 'due_at' | 'status'>) {
  if (followup.status !== 'open') return 'neutral';
  const due = new Date(followup.due_at).getTime();
  if (due < Date.now()) return 'bad';
  if (due < Date.now() + 86_400_000) return 'warn';
  return 'neutral';
}

export function dueLabel(followup: Pick<Followup, 'due_at' | 'status'>) {
  if (followup.status !== 'open') return formatDate(followup.due_at);
  const due = new Date(followup.due_at).getTime();
  return due < Date.now() ? `Overdue · ${relativeTime(followup.due_at)}` : `Due ${relativeTime(followup.due_at)}`;
}

function inDays(days: number) {
  const date = new Date(Date.now() + days * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(date);
}

export function FollowupForm({ vendorId, onSaved, onCancel, members }: {
  vendorId?: number | null; onSaved: (followup: Followup) => void; onCancel?: () => void; members?: Array<{ id: number; name: string }>;
}) {
  const [form, setForm] = useState({ title: '', note: '', kind: vendorId ? 'document' : 'general', channel: 'email', due_at: inDays(2), assigned_to: '', vendor_id: vendorId ? String(vendorId) : '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      const result = await apiRequest<{ followup: Followup }>('admin/followups', json({
        ...form, vendor_id: form.vendor_id ? Number(form.vendor_id) : undefined, assigned_to: form.assigned_to ? Number(form.assigned_to) : undefined,
      }));
      onSaved(result.followup);
    } catch (e) { setError(errorText(e, 'Could not save the follow-up.')); } finally { setBusy(false); }
  };
  return (
    <form className="cx-form-card" onSubmit={submit}>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <div className="cx-form-grid">
        <label className="cx-field span-2">What needs to happen<input required minLength={3} maxLength={200} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Chase GST certificate" /></label>
        {!vendorId ? <label className="cx-field">Cafe ID (optional)<input inputMode="numeric" value={form.vendor_id} onChange={(e) => setForm({ ...form, vendor_id: e.target.value.replace(/\D/g, '') })} placeholder="e.g. 87" /></label> : null}
        <label className="cx-field">Type<select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>{Object.entries(KIND_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <label className="cx-field">How<select value={form.channel} onChange={(e) => setForm({ ...form, channel: e.target.value })}><option value="email">Email</option><option value="call">Call</option><option value="whatsapp">WhatsApp</option><option value="visit">Visit</option></select></label>
        <label className="cx-field">Due<input type="date" required value={form.due_at} onChange={(e) => setForm({ ...form, due_at: e.target.value })} /></label>
        {members?.length ? <label className="cx-field">Owner<select value={form.assigned_to} onChange={(e) => setForm({ ...form, assigned_to: e.target.value })}><option value="">Unassigned</option>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label> : null}
        <label className="cx-field span-2">Note<textarea rows={2} maxLength={4000} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="Context for whoever picks this up. For email follow-ups this note goes into the reminder." /></label>
      </div>
      <div className="cx-form-actions">
        {onCancel ? <button type="button" className="cx-button ghost" onClick={onCancel}>Cancel</button> : null}
        <button className="cx-button primary" disabled={busy}><Plus size={15} /> {busy ? 'Saving…' : 'Add follow-up'}</button>
      </div>
    </form>
  );
}

export function FollowupItem({ followup, onChange, canWrite, showCafe, onOpenCafe }: {
  followup: Followup; onChange: (next: Followup | null, message?: string) => void; canWrite: boolean; showCafe?: boolean; onOpenCafe?: (vendorId: number) => void;
}) {
  const [busy, setBusy] = useState(false);
  const act = async (body: Record<string, unknown>, message: string) => {
    setBusy(true);
    try {
      const result = await apiRequest<{ followup: Followup }>(`admin/followups/${followup.id}`, { ...json(body), method: 'PATCH' });
      onChange(result.followup, message);
    } catch (e) { onChange(followup, errorText(e, 'Update failed.')); } finally { setBusy(false); }
  };
  const remind = async () => {
    setBusy(true);
    try {
      const result = await apiRequest<{ followup: Followup; sent_to: string }>(`admin/followups/${followup.id}/remind`, json({}));
      onChange(result.followup, `Reminder emailed to ${result.sent_to}.`);
    } catch (e) { onChange(followup, errorText(e, 'Reminder failed.')); } finally { setBusy(false); }
  };
  const open = followup.status === 'open';
  return (
    <li className="cx-followup">
      <div className="cx-followup-main">
        <div className="cx-followup-title">
          <strong>{followup.title}</strong>
          <Pill tone={dueTone(followup)}>{open ? dueLabel(followup) : followup.status === 'done' ? `Done ${relativeTime(followup.completed_at)}` : 'Cancelled'}</Pill>
        </div>
        <small>
          {showCafe && followup.cafe_name ? <><button type="button" className="cx-inline-link" onClick={() => followup.vendor_id && onOpenCafe?.(followup.vendor_id)}>{cafeLabel(followup)}</button> · </> : null}
          {KIND_LABELS[followup.kind]} · {followup.channel}
          {followup.assigned_name ? ` · ${followup.assigned_name}` : ''}
          {followup.reminder_count ? ` · ${followup.reminder_count} reminder${followup.reminder_count > 1 ? 's' : ''} sent` : ''}
          {followup.created_by ? ` · added by ${followup.created_by}` : ''}
        </small>
        {followup.note ? <p>{followup.note}</p> : null}
      </div>
      {canWrite ? (
        <div className="cx-followup-actions">
          {open ? <>
            {followup.channel === 'email' && (followup.vendor_id || followup.lead_id) ? <button type="button" className="cx-button small" disabled={busy} onClick={() => void remind()} title="Email a reminder now"><Send size={13} /> Remind</button> : null}
            <select className="cx-select small" aria-label="Snooze" disabled={busy} value="" onChange={(e) => e.target.value && void act({ action: 'snooze', days: Number(e.target.value) }, 'Snoozed.')}>
              <option value="">Snooze</option><option value="1">1 day</option><option value="3">3 days</option><option value="7">1 week</option>
            </select>
            <button type="button" className="cx-button small primary" disabled={busy} onClick={() => void act({ action: 'done' }, 'Marked done.')}><Check size={13} /> Done</button>
          </> : <button type="button" className="cx-button small ghost" disabled={busy} onClick={() => void act({ action: 'reopen' }, 'Reopened.')}><RotateCcw size={13} /> Reopen</button>}
        </div>
      ) : null}
    </li>
  );
}

type Template = { key: string; name: string; enabled: boolean; placeholders: string[] };

export function VendorFollowups({ vendorId, canWrite }: { vendorId: number; canWrite: boolean }) {
  const [rows, setRows] = useState<Followup[] | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [templates, setTemplates] = useState<Template[]>([]);
  const [compose, setCompose] = useState({ template: 'document_reminder', note: '', subject: '' });
  const [preview, setPreview] = useState<{ subject: string; body: string; recipient?: string | null } | null>(null);
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    try {
      const [open, closed] = await Promise.all([
        apiRequest<{ followups: Followup[] }>(`admin/followups?vendor_id=${vendorId}&status=open&per_page=50`),
        apiRequest<{ followups: Followup[] }>(`admin/followups?vendor_id=${vendorId}&status=done&per_page=10`),
      ]);
      setRows([...open.followups, ...closed.followups]);
    } catch (e) { setRows([]); setError(errorText(e, 'Could not load follow-ups.')); }
  }, [vendorId]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { apiRequest<{ templates: Template[] }>('admin/email/templates').then((d) => setTemplates(d.templates.filter((t) => t.enabled))).catch(() => undefined); }, []);

  const values = { note: compose.note, subject: compose.subject };
  const doPreview = async () => {
    setError('');
    try { setPreview((await apiRequest<{ preview: { subject: string; body: string; recipient?: string } }>(`admin/email/templates/${compose.template}/preview`, json({ vendor_id: vendorId, values }))).preview); }
    catch (e) { setError(errorText(e, 'Preview failed.')); }
  };
  const send = async () => {
    if (!window.confirm('Send this email to the cafe owner now?')) return;
    setSending(true); setError('');
    try {
      const result = await apiRequest<{ sent_to: string }>('admin/email/send', json({ template: compose.template, vendor_id: vendorId, values }));
      setNotice(`Email sent to ${result.sent_to}.`); setPreview(null); setCompose({ ...compose, note: '' });
    } catch (e) { setError(errorText(e, 'Sending failed.')); } finally { setSending(false); }
  };

  const chosen = templates.find((t) => t.key === compose.template);
  return (
    <div className="cx-stack tight">
      <Notice tone="good" onClose={() => setNotice('')}>{notice}</Notice>
      <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
      <section className="e2e-card">
        <div className="cx-card-head"><div><h3><AlarmClock size={16} /> Follow-ups</h3></div>
          {canWrite && !showForm ? <button className="cx-button small" onClick={() => setShowForm(true)}><Plus size={14} /> Add</button> : null}</div>
        {showForm ? <FollowupForm vendorId={vendorId} onCancel={() => setShowForm(false)} onSaved={(f) => { setShowForm(false); setRows((r) => [f, ...(r || [])]); setNotice('Follow-up added.'); }} /> : null}
        {rows === null ? <p className="cx-muted">Loading…</p> : rows.length ? (
          <ul className="cx-followup-list">
            {rows.map((f) => <FollowupItem key={f.id} followup={f} canWrite={canWrite} onChange={(next, message) => { if (next) setRows((r) => r?.map((x) => x.id === next.id ? next : x) || r); if (message) setNotice(message); }} />)}
          </ul>
        ) : <EmptyState title="No follow-ups for this cafe" />}
      </section>
      {canWrite ? (
        <section className="e2e-card">
          <h3><Mail size={16} /> Email the owner</h3>
          <p className="cx-muted">Uses the templates and sender from Settings → Email. Every email is logged.</p>
          <div className="cx-form-grid">
            <label className="cx-field">Template<select value={compose.template} onChange={(e) => { setCompose({ ...compose, template: e.target.value }); setPreview(null); }}>{templates.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}</select></label>
            {chosen?.placeholders.includes('subject') ? <label className="cx-field">Subject<input value={compose.subject} onChange={(e) => setCompose({ ...compose, subject: e.target.value })} /></label> : null}
            {chosen?.placeholders.includes('note') ? <label className="cx-field span-2">Your note<textarea rows={3} value={compose.note} onChange={(e) => setCompose({ ...compose, note: e.target.value })} /></label> : null}
          </div>
          <div className="cx-form-actions">
            <button type="button" className="cx-button ghost" onClick={() => void doPreview()}>Preview</button>
            <button type="button" className="cx-button primary" disabled={sending || !templates.length} onClick={() => void send()}><Send size={14} /> {sending ? 'Sending…' : 'Send email'}</button>
          </div>
          {preview ? <div className="cx-email-preview"><small>To: {preview.recipient || 'no email on file'}</small><strong>{preview.subject}</strong><pre>{preview.body}</pre></div> : null}
        </section>
      ) : null}
    </div>
  );
}

type TimelineRow = { type: 'followup' | 'email' | 'change'; at: string; title: string; status: string | null; actor: string | null; ref: number };

export function VendorActivity({ vendorId }: { vendorId: number }) {
  const [rows, setRows] = useState<TimelineRow[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    apiRequest<{ timeline: TimelineRow[] }>(`admin/vendors/${vendorId}/timeline`).then((d) => setRows(d.timeline)).catch((e) => { setRows([]); setError(errorText(e, 'Activity unavailable.')); });
  }, [vendorId]);
  const label = (row: TimelineRow) => row.type === 'email' ? `Email: ${row.title}` : row.type === 'followup' ? `Follow-up: ${row.title}` : describeChange(row.title);
  return (
    <section className="e2e-card">
      <h3>Activity</h3>
      <Notice tone="bad">{error}</Notice>
      {rows === null ? <p className="cx-muted">Loading…</p> : rows.length ? (
        <ol className="cx-timeline">
          {rows.map((row) => (
            <li key={`${row.type}-${row.ref}`} className={`t-${row.type}`}>
              <span className="cx-timeline-dot" />
              <div><strong>{label(row)}</strong><small>{formatDate(row.at, true)} · {row.actor || 'system'}{row.status && row.type !== 'change' ? ` · ${row.status}` : ''}{row.type === 'change' && row.status && Number(row.status) >= 400 ? ' · failed' : ''}</small></div>
            </li>
          ))}
        </ol>
      ) : <EmptyState title="No activity recorded yet">Changes made in the console from now on are listed here with who made them.</EmptyState>}
    </section>
  );
}

export function describeChange(action: string) {
  const [method, path = ''] = action.split(' ');
  const rules: Array<[RegExp, string]> = [
    [/^\/admin\/app-offers\/\d+\/end$/, 'Ended an offer on cafe bookings'],
    [/^\/admin\/app-offers$/, 'Ran an offer on cafe bookings'],
    [/^\/admin\/vouchers\/\d+\/cancel$/, 'Canceled a gamer voucher'],
    [/^\/admin\/vouchers$/, 'Gave gamers a voucher'],
    [/^\/admin\/live\/settings$/, 'Changed the streaming rules'],
    [/^\/admin\/live\/streams\/[^/]+\/end$/, 'Ended a stream'],
    [/^\/admin\/live\/streams\/[^/]+\/visibility$/, 'Removed or put back a past stream'],
    [/^\/admin\/live\/streams\/[^/]+\/messages\//, 'Deleted a stream chat message'],
    [/^\/admin\/live\/scheduled\//, 'Canceled a scheduled stream'],
    [/^\/admin\/live\/hosts\/[^/]+\/block$/, 'Blocked a streamer'],
    [/^\/admin\/live\/hosts\/[^/]+\/unblock$/, 'Unblocked a streamer'],
    [/^\/admin\/organizers\/tournaments\/[^/]+\/cancel$/, 'Canceled a tournament'],
    [/^\/admin\/organizers\/tournaments/, 'Changed a tournament'],
    [/^\/admin\/organizers\/disputes/, 'Answered a tournament complaint'],
    [/^\/admin\/organizers\/settings/, 'Changed tournament prices or rules'],
    [/^\/admin\/organizers\/refunds/, 'Changed a refund to a tournament host'],
    [/^\/admin\/organizers/, 'Changed a tournament host'],
    [/^\/admin\/booking-refunds/, 'Changed a booking refund'],
    [/^\/admin\/delay-strikes/, 'Changed delay strikes'],
    [/^\/admin\/winback/, 'Win-back change'],
    [/^\/admin\/onboarding-leads/, 'Changed an onboarding lead'],
    [/^\/admin\/subscription-models/, 'Changed the plans on sale'],
    [/^\/admin\/kiosk-releases/, 'Changed the kiosk release'],
    [/^\/admin\/tv-releases/, 'Changed the TV app release'],
    [/^\/admin\/whatsapp/, 'WhatsApp change'],
    [/^\/admin\/newsletters/, 'Newsletter change'],
    [/^\/admin\/notification-context/, 'Changed the push notification text'],
    [/^\/admin\/mail/, 'Changed a system email'],
    [/^\/collaborators/, 'Changed a partner'],
    [/^\/products/, 'Changed a product'],
    [/\/status$/, 'Changed cafe status'],
    [/\/documents\/verify$/, 'Reviewed documents'],
    [/\/request-reupload$/, 'Requested a document re-upload'],
    [/\/request-info$/, 'Requested more information'],
    [/\/credentials\/reset-pin$/, 'Reset the cafe PIN'],
    [/\/credentials\/reset-password$/, 'Reset the cafe password'],
    [/\/subscriptions\/change$/, 'Changed the plan'],
    [/\/subscriptions\/provision-default$/, 'Restored the default plan'],
    [/\/whatsapp-credits$/, 'Added WhatsApp credits'],
    [/\/team-access/, 'Changed cafe staff'],
    [/\/notifications\/deactivation$/, 'Sent a deactivation notice'],
    [/\/notifications\/promotion/, 'Sent a promotion'],
    [/\/booking-queue/, 'Updated the booking queue'],
    [/^\/admin\/vendors\/\d+$/, method === 'DELETE' ? 'Deboarded the cafe' : 'Updated the cafe'],
    [/^\/admin\/payouts/, 'Payout change'],
    [/^\/admin\/invoices/, 'Invoice change'],
    [/^\/admin\/followups/, 'Follow-up change'],
    [/^\/admin\/team-users/, 'Team change'],
    [/^\/admin\/email/, 'Email settings change'],
  ];
  const hit = rules.find(([pattern]) => pattern.test(path));
  return hit ? hit[1] : action;
}
