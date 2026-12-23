'use client';

import { useCallback, useEffect, useState } from 'react';
import { Bell, Copy, CreditCard, FileText, KeyRound, Mail, Monitor, RotateCcw, Send, ShieldCheck, SlidersHorizontal, UserPlus, Users, WalletCards } from 'lucide-react';
import { apiRequest, cafeLabel, classNames } from '../lib';
import type { SectionProps } from '../shell';
import { EmptyState, Notice, PageHeader, Pager, Pagination, Pill, SkeletonRows, Tabs, errorText, formatDate, relativeTime, useMember } from '../ui';
import { describeChange } from './cafe-followups';
import EmailTemplates from '../../email-templates';

type Tab = 'account' | 'team' | 'email' | 'templates' | 'system-emails' | 'email-log' | 'audit' | 'more';
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export default function SettingsSection({ tab, navigate }: SectionProps) {
  const { can } = useMember();
  const tabs: Array<{ id: Tab; label: string; hidden?: boolean }> = [
    { id: 'account', label: 'My account' },
    { id: 'team', label: 'Team & roles', hidden: !can('team.manage') },
    { id: 'email', label: 'Email & reminders' },
    { id: 'templates', label: 'Email templates' },
    { id: 'system-emails', label: 'System emails' },
    { id: 'email-log', label: 'Sent emails' },
    { id: 'audit', label: 'Audit log', hidden: !can('audit.read') },
    { id: 'more', label: 'Other settings' },
  ];
  const initial = tabs.find((t) => t.id === tab && !t.hidden)?.id || 'account';
  const [active, setActive] = useState<Tab>(initial);
  return (
    <div className="cx-stack">
      <PageHeader eyebrow="Platform" title="Settings" description="Your account, the Hash team, email and reminders, and links to every other setting in one place." />
      <Tabs value={active} onChange={setActive} tabs={tabs} />
      {active === 'account' ? <AccountTab /> : null}
      {active === 'team' ? <TeamTab /> : null}
      {active === 'email' ? <EmailTab /> : null}
      {active === 'templates' ? <TemplatesTab /> : null}
      {active === 'system-emails' ? <EmailTemplates api={apiRequest} /> : null}
      {active === 'email-log' ? <EmailLogTab /> : null}
      {active === 'audit' ? <AuditTab /> : null}
      {active === 'more' ? <MoreTab navigate={navigate} /> : null}
    </div>
  );
}

/* ---------- account ---------- */

function AccountTab() {
  const { member } = useMember();
  const [form, setForm] = useState({ current: '', next: '', confirm: '' });
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(''); setNotice('');
    if (form.next !== form.confirm) { setError('The new passwords do not match.'); return; }
    setBusy(true);
    try {
      const result = await apiRequest<{ message: string }>('admin/auth/password', json('POST', { current_password: form.current, new_password: form.next }));
      setNotice(result.message); setForm({ current: '', next: '', confirm: '' });
    } catch (e) { setError(errorText(e, 'Could not change the password.')); } finally { setBusy(false); }
  };
  if (!member) return null;
  return (
    <div className="cx-grid two">
      <section className="cx-card">
        <div className="cx-card-head"><div><h2>Profile</h2></div></div>
        <dl className="cx-kv">
          <div><dt>Name</dt><dd>{member.name}</dd></div>
          <div><dt>Email</dt><dd>{member.email}</dd></div>
          <div><dt>Role</dt><dd><Pill tone="accent">{member.role_label}</Pill></dd></div>
          <div><dt>Last sign-in</dt><dd>{member.last_login_at ? formatDate(member.last_login_at, true) : '—'}</dd></div>
        </dl>
        <p className="cx-muted small">Sessions last 12 hours. Five wrong passwords lock the account for 15 minutes.</p>
      </section>
      <form className="cx-card" onSubmit={submit}>
        <div className="cx-card-head"><div><h2><KeyRound size={16} /> Change password</h2></div></div>
        <Notice tone="good">{notice}</Notice>
        <Notice tone="bad">{error}</Notice>
        <label className="cx-field">Current password<input type="password" autoComplete="current-password" required value={form.current} onChange={(e) => setForm({ ...form, current: e.target.value })} /></label>
        <label className="cx-field">New password<input type="password" autoComplete="new-password" required minLength={10} value={form.next} onChange={(e) => setForm({ ...form, next: e.target.value })} /></label>
        <label className="cx-field">Confirm new password<input type="password" autoComplete="new-password" required value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} /></label>
        <div className="cx-form-actions"><button className="cx-button primary" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button></div>
      </form>
    </div>
  );
}

/* ---------- team ---------- */

type TeamUser = { id: number; email: string; name: string; role: string; role_label: string; is_active: boolean; must_change_password: boolean; last_login_at?: string | null; created_at?: string | null; temporary_password?: string };
const ROLE_HELP: Record<string, string> = {
  owner: 'Everything, including adding other owners.',
  admin: 'Everything except managing owners.',
  operations: 'Cafes, onboarding leads, win-back, verification, follow-ups, games, partners, contracts and products. No money moves or settings.',
  finance: 'Payouts, invoices, invoice profile, each cafe’s plan and the plans on sale. Read-only on cafes and everything else.',
  viewer: 'Sees every page and report, except the team and audit log. Changes nothing.',
};

// Who can change each area. Reading is open to every role except where noted. Kept in step with
// ROLE_PERMISSIONS and permission_for in hfg-onboard (services/admin_auth.py).
const AREA_ACCESS: Array<{ area: string; who: string }> = [
  { area: 'All cafes, onboarding leads, win-back, verification, follow-ups', who: 'Owner, Admin, Operations' },
  { area: 'Games, partners, partner contracts, products', who: 'Owner, Admin, Operations' },
  { area: 'Payouts, invoices, invoice profile, a cafe’s plan, plans on sale', who: 'Owner, Admin, Finance' },
  { area: 'Payout settings (RazorpayX keys)', who: 'Owner, Admin' },
  { area: 'Email & reminders, email templates, system emails, sender settings', who: 'Owner, Admin' },
  { area: 'WhatsApp, newsletter, push notifications, kiosk releases', who: 'Owner, Admin' },
  { area: 'Dashboard, analytics, sent emails', who: 'Read-only for every role' },
  { area: 'Team & roles, audit log (view and change)', who: 'Owner, Admin. Only an owner manages owners' },
];

function TeamTab() {
  const { member, can } = useMember();
  const [users, setUsers] = useState<TeamUser[] | null>(null);
  const [form, setForm] = useState({ name: '', email: '', role: 'operations' });
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [secret, setSecret] = useState<{ email: string; password: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    apiRequest<{ users: TeamUser[] }>('admin/team-users').then((d) => setUsers(d.users)).catch((e) => { setUsers([]); setError(errorText(e, 'Could not load the team.')); });
  }, []);
  useEffect(() => { load(); }, [load]);

  const add = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      const { user } = await apiRequest<{ user: TeamUser }>('admin/team-users', json('POST', form));
      if (user.temporary_password) setSecret({ email: user.email, password: user.temporary_password });
      setForm({ name: '', email: '', role: 'operations' });
      setNotice(`${user.name} added. Share the temporary password privately; they set their own on first sign-in.`);
      load();
    } catch (e) { setError(errorText(e, 'Could not add the member.')); } finally { setBusy(false); }
  };
  const update = async (user: TeamUser, body: Record<string, unknown>, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setError(''); setNotice('');
    try {
      const { user: next } = await apiRequest<{ user: TeamUser }>(`admin/team-users/${user.id}`, json('PATCH', body));
      if (next.temporary_password) setSecret({ email: next.email, password: next.temporary_password });
      setNotice(`${next.name} updated.`);
      load();
    } catch (e) { setError(errorText(e, 'Update failed.')); }
  };
  const roles = can('team.owners') ? ['owner', 'admin', 'operations', 'finance', 'viewer'] : ['admin', 'operations', 'finance', 'viewer'];

  return (
    <div className="cx-stack tight">
      <Notice tone="good" onClose={() => setNotice('')}>{notice}</Notice>
      <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
      {secret ? (
        <div className="cx-secret">
          <div><strong>Temporary password for {secret.email}</strong><code>{secret.password}</code><small>Shown once. Send it over a private channel.</small></div>
          <button className="cx-button small" onClick={() => void navigator.clipboard.writeText(secret.password).then(() => setNotice('Copied.'))}><Copy size={13} /> Copy</button>
          <button className="cx-button small ghost" onClick={() => setSecret(null)}>Hide</button>
        </div>
      ) : null}
      <div className="cx-grid two-one">
        <section className="cx-card flush">
          <div className="cx-card-head padded"><div><h2><Users size={16} /> Hash team</h2></div></div>
          <div className="cx-table">
            <div className="cx-tr head cols-team"><span>Member</span><span>Role</span><span>Last sign-in</span><span>Status</span><span /></div>
            {users === null ? <SkeletonRows rows={4} columns={5} /> : users.map((user) => {
              const self = user.id === member?.id;
              const locked = user.role === 'owner' && !can('team.owners');
              return (
                <div className="cx-tr cols-team" key={user.id}>
                  <span className="cx-cell-main"><strong>{user.name}{self ? ' (you)' : ''}</strong><small>{user.email}</small></span>
                  <span>
                    <select className="cx-select small" aria-label={`Role for ${user.name}`} value={user.role} disabled={self || locked}
                      onChange={(e) => void update(user, { role: e.target.value }, `Change ${user.name} to ${e.target.value}?`)}>
                      {(locked ? ['owner'] : roles).map((role) => <option key={role} value={role}>{role[0].toUpperCase() + role.slice(1)}</option>)}
                    </select>
                  </span>
                  <span>{user.last_login_at ? relativeTime(user.last_login_at) : 'Never'}</span>
                  <span>{user.is_active ? (user.must_change_password ? <Pill tone="warn">Invited</Pill> : <Pill tone="good">Active</Pill>) : <Pill tone="bad">Deactivated</Pill>}</span>
                  <span className="cx-row-actions">
                    {!self && !locked ? <>
                      <button className="cx-button small ghost" onClick={() => void update(user, { reset_password: true, unlock: true }, `Reset ${user.name}'s password? They will be signed out.`)}>Reset password</button>
                      <button className={classNames('cx-button small', user.is_active ? 'danger-ghost' : '')} onClick={() => void update(user, { is_active: !user.is_active }, user.is_active ? `Deactivate ${user.name}? They are signed out immediately.` : undefined)}>{user.is_active ? 'Deactivate' : 'Reactivate'}</button>
                    </> : null}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
        <div className="cx-stack tight">
          <form className="cx-card" onSubmit={add}>
            <div className="cx-card-head"><div><h2><UserPlus size={16} /> Add a member</h2></div></div>
            <label className="cx-field">Name<input required minLength={2} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
            <label className="cx-field">Work email<input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
            <label className="cx-field">Role<select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>{roles.map((role) => <option key={role} value={role}>{role[0].toUpperCase() + role.slice(1)}</option>)}</select></label>
            <small className="cx-muted">{ROLE_HELP[form.role]}</small>
            <div className="cx-form-actions"><button className="cx-button primary" disabled={busy}>{busy ? 'Adding…' : 'Add member'}</button></div>
          </form>
          <section className="cx-card">
            <h3><ShieldCheck size={16} /> What each role can do</h3>
            <dl className="cx-kv compact">{Object.entries(ROLE_HELP).map(([role, help]) => <div key={role}><dt>{role[0].toUpperCase() + role.slice(1)}</dt><dd>{help}</dd></div>)}</dl>
          </section>
          <section className="cx-card">
            <h3><ShieldCheck size={16} /> Who can change each area</h3>
            <dl className="cx-kv compact">{AREA_ACCESS.map((row) => <div key={row.area}><dt>{row.area}</dt><dd>{row.who}</dd></div>)}</dl>
          </section>
        </div>
      </div>
    </div>
  );
}

/* ---------- email ---------- */

type EmailSettings = {
  sender_name?: string | null; sender_email?: string | null; reply_to?: string | null; bcc_email?: string | null; signature?: string | null;
  auto_reminders_enabled: boolean; reminder_interval_days: number; max_reminders: number; default_followup_days: number;
  last_reminder_run_at?: string | null; updated_by?: string | null; updated_at?: string | null;
  effective_sender_email: string; effective_reply_to: string; effective_sender_name: string;
  smtp: { configured: boolean; server: string; port: number; tls: boolean; username_set: boolean; env_sender: string };
};

function EmailTab() {
  const { can } = useMember();
  const [settings, setSettings] = useState<EmailSettings | null>(null);
  const [form, setForm] = useState<Record<string, string | number | boolean>>({});
  const [testTo, setTestTo] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const apply = (s: EmailSettings) => {
    setSettings(s);
    setForm({ sender_name: s.sender_name || '', sender_email: s.sender_email || '', reply_to: s.reply_to || '', bcc_email: s.bcc_email || '', signature: s.signature || '',
      auto_reminders_enabled: s.auto_reminders_enabled, reminder_interval_days: s.reminder_interval_days, max_reminders: s.max_reminders, default_followup_days: s.default_followup_days });
  };
  useEffect(() => { apiRequest<{ settings: EmailSettings }>('admin/email/settings').then((d) => apply(d.settings)).catch((e) => setError(errorText(e, 'Could not load email settings.'))); }, []);
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try { apply((await apiRequest<{ settings: EmailSettings }>('admin/email/settings', json('PUT', form))).settings); setNotice('Email settings saved.'); }
    catch (e) { setError(errorText(e, 'Save failed.')); } finally { setBusy(false); }
  };
  const test = async () => {
    setBusy(true); setError(''); setNotice('');
    try { const r = await apiRequest<{ sent_to: string }>('admin/email/test', json('POST', { to: testTo || undefined })); setNotice(`Test email sent to ${r.sent_to}. Check the inbox (and spam).`); }
    catch (e) { setError(errorText(e, 'Test failed.')); } finally { setBusy(false); }
  };
  if (!settings) return error ? <Notice tone="bad">{error}</Notice> : <SkeletonRows rows={4} columns={2} />;
  const editable = can('settings.write');
  const field = (key: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="cx-field">{label}<input {...props} disabled={!editable} value={String(form[key] ?? '')} onChange={(e) => setForm({ ...form, [key]: props.type === 'number' ? Number(e.target.value) : e.target.value })} /></label>
  );
  return (
    <form className="cx-stack tight" onSubmit={save}>
      <Notice tone="good" onClose={() => setNotice('')}>{notice}</Notice>
      <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
      {!editable ? <Notice>Only owners and admins can change email settings.</Notice> : null}
      <div className="cx-grid two">
        <section className="cx-card">
          <div className="cx-card-head"><div><h2><Mail size={16} /> Sender</h2></div></div>
          <div className="cx-form-grid">
            {field('sender_name', 'Sender name', { placeholder: 'Hash For Gamers', maxLength: 120 })}
            {field('sender_email', 'Sender email', { type: 'email', placeholder: settings.smtp.env_sender })}
            {field('reply_to', 'Reply-to', { type: 'email', placeholder: 'support@…' })}
            {field('bcc_email', 'BCC every email to', { type: 'email', placeholder: 'Optional, e.g. ops inbox' })}
          </div>
          <label className="cx-field">Signature<textarea rows={3} disabled={!editable} maxLength={1000} value={String(form.signature || '')} onChange={(e) => setForm({ ...form, signature: e.target.value })} placeholder="The Hash For Gamers team" /></label>
          <p className="cx-muted small">Emails go out as <b>{settings.effective_sender_name} &lt;{settings.effective_sender_email}&gt;</b>, replies to <b>{settings.effective_reply_to}</b>. The sender address must be allowed by your mail server.</p>
        </section>
        <div className="cx-stack tight">
          <section className="cx-card">
            <div className="cx-card-head"><div><h2>Mail server</h2></div>
              {settings.smtp.configured ? <Pill tone="good">Configured</Pill> : <Pill tone="bad">Not configured</Pill>}</div>
            <dl className="cx-kv compact">
              <div><dt>Server</dt><dd>{settings.smtp.server || '—'}:{settings.smtp.port}</dd></div>
              <div><dt>TLS</dt><dd>{settings.smtp.tls ? 'On' : 'Off'}</dd></div>
              <div><dt>Login</dt><dd>{settings.smtp.username_set ? 'Set' : 'Missing'}</dd></div>
            </dl>
            {editable ? <div className="cx-inline-form"><input type="email" className="cx-input" placeholder="Send test to (defaults to you)" value={testTo} onChange={(e) => setTestTo(e.target.value)} /><button type="button" className="cx-button" disabled={busy} onClick={() => void test()}><Send size={14} /> Send test</button></div> : null}
          </section>
          <section className="cx-card">
            <div className="cx-card-head"><div><h2>Follow-up reminders</h2></div></div>
            <label className="cx-switch"><input type="checkbox" disabled={!editable} checked={Boolean(form.auto_reminders_enabled)} onChange={(e) => setForm({ ...form, auto_reminders_enabled: e.target.checked })} /><span /> Send reminders automatically</label>
            <div className="cx-form-grid three">
              {field('default_followup_days', 'New follow-ups due in (days)', { type: 'number', min: 1, max: 30 })}
              {field('reminder_interval_days', 'Days between reminders', { type: 'number', min: 1, max: 30 })}
              {field('max_reminders', 'Stop after reminders', { type: 'number', min: 1, max: 10 })}
            </div>
            <p className="cx-muted small">Needs the scheduler to call <code>POST /api/cron/admin/followup-reminders</code> with CRON_JOB_API_KEY (hourly is enough). {settings.last_reminder_run_at ? `Last run ${relativeTime(settings.last_reminder_run_at)}.` : 'It has not run yet.'}</p>
          </section>
        </div>
      </div>
      {editable ? <div className="cx-form-actions sticky"><small className="cx-muted">{settings.updated_by ? `Last saved by ${settings.updated_by} ${relativeTime(settings.updated_at)}` : ''}</small><button className="cx-button primary" disabled={busy}>{busy ? 'Saving…' : 'Save email settings'}</button></div> : null}
    </form>
  );
}

type Template = { key: string; name: string; description: string; placeholders: string[]; subject: string; body: string; enabled: boolean; customized: boolean; updated_by?: string | null; updated_at?: string | null };

function TemplatesTab() {
  const { can } = useMember();
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [selected, setSelected] = useState('');
  const [draft, setDraft] = useState<{ subject: string; body: string; enabled: boolean } | null>(null);
  const [preview, setPreview] = useState<{ subject: string; body: string } | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const editable = can('settings.write');
  const load = useCallback((keep?: string) => {
    apiRequest<{ templates: Template[] }>('admin/email/templates').then((d) => {
      setTemplates(d.templates);
      const pick = d.templates.find((t) => t.key === keep) || d.templates[0];
      if (pick) { setSelected(pick.key); setDraft({ subject: pick.subject, body: pick.body, enabled: pick.enabled }); }
    }).catch((e) => setError(errorText(e, 'Could not load templates.')));
  }, []);
  useEffect(() => { load(); }, [load]);
  const current = templates?.find((t) => t.key === selected);
  useEffect(() => {
    if (!draft || !selected) return;
    const timer = setTimeout(() => {
      apiRequest<{ preview: { subject: string; body: string } }>(`admin/email/templates/${selected}/preview`, json('POST', { subject: draft.subject, body: draft.body }))
        .then((d) => setPreview(d.preview)).catch(() => undefined);
    }, 400);
    return () => clearTimeout(timer);
  }, [draft, selected]);
  const choose = (t: Template) => { setSelected(t.key); setDraft({ subject: t.subject, body: t.body, enabled: t.enabled }); setNotice(''); setError(''); };
  const save = async (reset = false) => {
    if (!current || !draft) return;
    if (reset && !window.confirm('Go back to the built-in wording for this template?')) return;
    setError(''); setNotice('');
    try {
      await apiRequest(`admin/email/templates/${current.key}`, json('PUT', reset ? { reset: true } : draft));
      setNotice(reset ? 'Template reset to the default.' : 'Template saved.');
      load(current.key);
    } catch (e) { setError(errorText(e, 'Save failed.')); }
  };
  if (!templates) return error ? <Notice tone="bad">{error}</Notice> : <SkeletonRows rows={4} columns={2} />;
  return (
    <div className="cx-template-layout">
      <aside className="cx-card flush">
        <ul className="cx-template-list">
          {templates.map((t) => (
            <li key={t.key}><button type="button" className={t.key === selected ? 'active' : ''} onClick={() => choose(t)}>
              <strong>{t.name}</strong><small>{t.description}</small>
              <span>{!t.enabled ? <Pill tone="bad">Off</Pill> : t.customized ? <Pill tone="accent">Edited</Pill> : <Pill>Default</Pill>}</span>
            </button></li>
          ))}
        </ul>
      </aside>
      {current && draft ? (
        <section className="cx-card">
          <Notice tone="good" onClose={() => setNotice('')}>{notice}</Notice>
          <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
          <div className="cx-card-head"><div><h2><FileText size={16} /> {current.name}</h2><p>{current.description}</p></div>
            <label className="cx-switch"><input type="checkbox" disabled={!editable} checked={draft.enabled} onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })} /><span /> {draft.enabled ? 'On' : 'Off'}</label></div>
          <div className="cx-placeholder-row"><small>Insert:</small>{current.placeholders.map((p) => (
            <button key={p} type="button" disabled={!editable} className="cx-chip as-button" onClick={() => setDraft({ ...draft, body: `${draft.body}{{${p}}}` })}>{`{{${p}}}`}</button>
          ))}</div>
          <div className="cx-grid two">
            <div>
              <label className="cx-field">Subject<input disabled={!editable} maxLength={200} value={draft.subject} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} /></label>
              <label className="cx-field">Body<textarea disabled={!editable} rows={14} maxLength={8000} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} /></label>
            </div>
            <div className="cx-email-preview tall">
              <small>Preview with sample values</small>
              <strong>{preview?.subject || '…'}</strong>
              <pre>{preview?.body || ''}</pre>
            </div>
          </div>
          {editable ? (
            <div className="cx-form-actions">
              <small className="cx-muted">{current.updated_by ? `Edited by ${current.updated_by} ${relativeTime(current.updated_at)}` : 'Built-in wording'}</small>
              {current.customized ? <button type="button" className="cx-button ghost" onClick={() => void save(true)}><RotateCcw size={14} /> Reset to default</button> : null}
              <button type="button" className="cx-button primary" onClick={() => void save()}>Save template</button>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

type EmailLog = { id: number; template_key?: string | null; vendor_id?: number | null; cafe_name?: string | null; display_name?: string | null; recipient: string; subject: string; status: string; error?: string | null; sent_by?: string | null; created_at: string };

function EmailLogTab() {
  const [rows, setRows] = useState<EmailLog[] | null>(null);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');
  useEffect(() => {
    apiRequest<{ emails: EmailLog[]; pagination: Pagination }>(`admin/email/log?page=${page}&per_page=25`).then((d) => { setRows(d.emails); setPagination(d.pagination); }).catch((e) => { setRows([]); setError(errorText(e, 'Could not load sent emails.')); });
  }, [page]);
  return (
    <section className="cx-card flush">
      <Notice tone="bad">{error}</Notice>
      <div className="cx-table">
        <div className="cx-tr head cols-emails"><span>Sent</span><span>To</span><span>Subject</span><span>By</span><span>Status</span></div>
        {rows === null ? <SkeletonRows rows={6} columns={5} /> : rows.map((row) => (
          <div className="cx-tr cols-emails" key={row.id}>
            <span>{formatDate(row.created_at, true)}</span>
            <span className="cx-cell-main"><strong>{row.recipient}</strong><small>{row.cafe_name ? cafeLabel(row) : ''}</small></span>
            <span className="cx-cell-main"><strong>{row.subject}</strong><small>{row.template_key || 'test'}</small></span>
            <span>{row.sent_by || '—'}</span>
            <span>{row.status === 'sent' ? <Pill tone="good">Sent</Pill> : <span title={row.error || ''}><Pill tone="bad">Failed</Pill></span>}</span>
          </div>
        ))}
        {rows && !rows.length ? <EmptyState title="No emails sent from the console yet" /> : null}
      </div>
      <Pager pagination={pagination} onPage={setPage} />
    </section>
  );
}

type AuditEntry = { id: number; actor_email?: string | null; action: string; target_type?: string | null; target_id?: string | null; status_code?: number | null; created_at: string };

function AuditTab() {
  const [rows, setRows] = useState<AuditEntry[] | null>(null);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');
  useEffect(() => {
    apiRequest<{ entries: AuditEntry[]; pagination: Pagination }>(`admin/audit?page=${page}&per_page=50`).then((d) => { setRows(d.entries); setPagination(d.pagination); }).catch((e) => { setRows([]); setError(errorText(e, 'Could not load the audit log.')); });
  }, [page]);
  const label = (entry: AuditEntry) => ({
    'auth.login': 'Signed in', 'auth.login_failed': 'Failed sign-in', 'auth.bootstrap': 'Created the first owner', 'auth.password_changed': 'Changed password',
    'team.create': 'Added a team member', 'team.update': 'Changed a team member',
  } as Record<string, string>)[entry.action] || describeChange(entry.action);
  return (
    <section className="cx-card flush">
      <div className="cx-card-head padded"><div><h2>Audit log</h2></div></div>
      <Notice tone="bad">{error}</Notice>
      <div className="cx-table">
        <div className="cx-tr head cols-audit"><span>When</span><span>Who</span><span>What</span><span>Target</span><span>Result</span></div>
        {rows === null ? <SkeletonRows rows={8} columns={5} /> : rows.map((row) => (
          <div className="cx-tr cols-audit" key={row.id}>
            <span>{formatDate(row.created_at, true)}</span>
            <span>{row.actor_email || '—'}</span>
            <span className="cx-cell-main"><strong>{label(row)}</strong><small>{row.action}</small></span>
            <span>{row.target_type ? `${row.target_type.replace('_', ' ')} #${row.target_id}` : '—'}</span>
            <span>{row.status_code ? (row.status_code < 400 ? <Pill tone="good">{row.status_code}</Pill> : <Pill tone="bad">{row.status_code}</Pill>) : row.action === 'auth.login_failed' ? <Pill tone="bad">failed</Pill> : <Pill tone="good">ok</Pill>}</span>
          </div>
        ))}
        {rows && !rows.length ? <EmptyState title="Nothing recorded yet" /> : null}
      </div>
      <Pager pagination={pagination} onPage={setPage} />
    </section>
  );
}

function MoreTab({ navigate }: { navigate: SectionProps['navigate'] }) {
  const cards: Array<{ title: string; text: string; icon: React.ComponentType<{ size?: number }>; go: () => void }> = [
    { title: 'Payout settings', text: 'RazorpayX keys, automatic end-of-day payouts, payout mode and minimum.', icon: WalletCards, go: () => navigate('payments') },
    { title: 'Invoice profile', text: 'Legal name, GSTIN, GST rate and payment details printed on cafe invoices.', icon: FileText, go: () => navigate('payments') },
    { title: 'Subscription plans', text: 'Packages, prices and which dashboard features each includes.', icon: SlidersHorizontal, go: () => navigate('plans') },
    { title: 'WhatsApp sender', text: 'Meta account, message pack price, templates and connection checks.', icon: Mail, go: () => navigate('whatsapp') },
    { title: 'Push notifications', text: 'Context for the scheduled gamer notifications and fallback text.', icon: Bell, go: () => navigate('notification-context') },
    { title: 'Kiosk releases', text: 'The Windows kiosk installer offered to cafes.', icon: Monitor, go: () => navigate('kiosk') },
    { title: 'Cafe plans', text: 'Open a cafe, then its Plan tab, to change its plan, period or next payment date.', icon: CreditCard, go: () => navigate('cafes') },
  ];
  return (
    <div className="cx-link-grid">
      {cards.map((card) => {
        const Icon = card.icon;
        return <button key={card.title} type="button" className="cx-link-card" onClick={card.go}><i><Icon size={18} /></i><strong>{card.title}</strong><small>{card.text}</small></button>;
      })}
    </div>
  );
}
