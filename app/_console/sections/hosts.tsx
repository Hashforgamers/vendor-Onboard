'use client';

/* Tournament hosts: esports organizers that run their own tournaments in the hash-tournament app.
   Hash onboards them, checks and verifies them, and steps in when a host does not pay prizes.
   hfg-dashboard owns the data; hfg-onboard checks the role and forwards these calls. */

import { useCallback, useEffect, useState } from 'react';
import { BadgeCheck, ExternalLink, Plus, RefreshCcw, ShieldAlert, Trophy, UserPlus, Wallet } from 'lucide-react';
import { apiRequest } from '../lib';
import type { SectionProps } from '../shell';
import { HostComplaints, HostMoney, HostSettings } from './hosts-business';
import { HostChecks, PaymentRows, type Checks, type HostPayment } from './hosts-checks';
import { Drawer, EmptyState, Notice, PageHeader, Pill, SearchField, Segmented, SkeletonRows, StatCard, Tabs, errorText, formatDate, relativeTime, useDebounced, useMember } from '../ui';

export type HostStatus = 'draft' | 'submitted' | 'verified' | 'rejected' | 'suspended';
type Prizes = { prizes_due: number; prizes_overdue: number };
export type Host = Prizes & {
  id: number; name: string; slug: string | null; kind: string; contact_name: string | null; phone: string | null; city: string | null; about: string | null;
  experience: string | null; registration_number: string | null; games: string[]; logo_url: string | null; website_url: string | null; instagram_url: string | null;
  discord_url: string | null; youtube_url: string | null; status: HostStatus; review_note: string | null; admin_note: string | null; missing: string[]; fee_free: boolean; terms_at: string | null;
  created_at: string | null; submitted_at: string | null; verified_at: string | null; reviewed_at: string | null; reviewed_by: string | null;
  owner_email?: string | null; tournaments?: number;
};
type Tournament = Prizes & { id: string; organizer_id: number; organizer_name?: string; title: string; game: string; status: string; start_at: string; visibility: boolean;
  registration_fee: number; prize_pool: number; capacity_team: number | null; entries_count: number; disputes: number };
type HostMember = { id: number; email: string; name: string | null; role: string; last_login_at: string | null };
type Detail = { organizer: Host; members: HostMember[]; tournaments: Tournament[]; activity: Array<{ id: number; actor: string; action: string; created_at: string }>; verification: Checks; payments: HostPayment[] };
type Overview = Prizes & { to_do: { disputes: number; refunds: number }; counts: Record<HostStatus, number>; organizers: Host[] };

export const STATUS: Record<HostStatus, { label: string; tone: string }> = {
  submitted: { label: 'To verify', tone: 'warn' }, verified: { label: 'Verified', tone: 'good' }, draft: { label: 'Not applied', tone: 'neutral' },
  rejected: { label: 'Changes asked', tone: 'bad' }, suspended: { label: 'Suspended', tone: 'bad' },
};
const KIND: Record<string, string> = { community: 'Community', college: 'College', company: 'Company', esports_org: 'Esports organization', creator: 'Creator' };
const ROLES = [['owner', 'Owner'], ['manager', 'Manager'], ['referee', 'Referee'], ['gate', 'Gate'], ['finance', 'Finance']] as const;
const LINKS = [['website_url', 'Website'], ['instagram_url', 'Instagram'], ['discord_url', 'Discord'], ['youtube_url', 'YouTube']] as const;
const WEBSITE = (process.env.NEXT_PUBLIC_WEBSITE_URL || 'https://hashforgamers.com').replace(/\/$/, '');
const EDIT_FIELDS = [['name', 'Name'], ['contact_name', 'Contact person'], ['phone', 'Phone'], ['city', 'City'], ['website_url', 'Website'],
  ['instagram_url', 'Instagram'], ['discord_url', 'Discord'], ['youtube_url', 'YouTube'], ['registration_number', 'Registration number']] as const;

/** What staff can do in each state. A reason is required when the host needs to act on it. */
export const DECISIONS: Record<HostStatus, Array<{ action: string; label: string; needsNote: boolean; primary?: boolean }>> = {
  submitted: [{ action: 'verify', label: 'Verify', needsNote: false, primary: true }, { action: 'reject', label: 'Ask for changes', needsNote: true }],
  draft: [{ action: 'verify', label: 'Verify now', needsNote: false }],
  rejected: [{ action: 'verify', label: 'Verify', needsNote: false }],
  verified: [{ action: 'suspend', label: 'Suspend', needsNote: true }],
  suspended: [{ action: 'restore', label: 'Restore', needsNote: false, primary: true }],
};

const json = (body: unknown, method = 'POST') => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const safeUrl = (url: string | null) => (url && /^https:\/\//.test(url) ? url : null);
const GAME_NAMES: Record<string, string> = { valorant: 'Valorant', cs2: 'Counter-Strike 2', bgmi: 'BGMI', freefire: 'Free Fire', fc26: 'EA FC 26', fc25: 'EA FC 25', tekken8: 'Tekken 8', dota2: 'Dota 2', gta5: 'GTA V', custom: 'Other game' };
const gameName = (slug: string) => GAME_NAMES[slug] || slug;
const rupees = (value: number) => `₹${value.toLocaleString('en-IN')}`;
const StatusPill = ({ status }: { status: HostStatus }) => <Pill tone={STATUS[status].tone}>{STATUS[status].label}</Pill>;
function PrizePill({ due, overdue }: { due: number; overdue: number }) {
  if (overdue) return <Pill tone="bad">{overdue} overdue</Pill>;
  return due ? <Pill tone="warn">{due} to pay</Pill> : <small className="cx-muted">None due</small>;
}

function TournamentRows({ rows, onOpen, act, busy }: { rows: Tournament[]; onOpen?: (id: number) => void; act?: (t: Tournament, action: 'cancel' | 'visibility') => void; busy?: boolean }) {
  if (!rows.length) return <EmptyState title="No tournaments yet">Published tournaments of hosts appear here.</EmptyState>;
  return (
    <div className={`cx-table${act ? ' in-drawer' : ''}`}>
      <div className="cx-tr head cols-host-events"><span>Tournament</span><span>Status</span><span>Teams</span><span>Prize</span><span>Needs</span><span /></div>
      {rows.map((t) => (
        <div className="cx-tr cols-host-events" key={t.id}>
          <span className="cx-cell-main"><strong>{t.title}</strong><small>{t.organizer_name ? `${t.organizer_name} · ` : ''}{gameName(t.game)} · {formatDate(t.start_at, true)}</small></span>
          <span><Pill tone={t.status === 'canceled' ? 'bad' : t.status === 'ongoing' ? 'good' : 'neutral'}>{t.status}</Pill>{t.visibility ? null : <> <Pill tone="warn">hidden</Pill></>}</span>
          <span>{t.entries_count}{t.capacity_team ? ` / ${t.capacity_team}` : ''}</span>
          <span>{t.prize_pool ? rupees(t.prize_pool) : '—'}</span>
          <span>{t.disputes ? <Pill tone="warn">{t.disputes} dispute{t.disputes > 1 ? 's' : ''}</Pill> : null} <PrizePill due={t.prizes_due} overdue={t.prizes_overdue} /></span>
          <span className="cx-row-actions">
            {onOpen ? <button className="cx-button small" onClick={() => onOpen(t.organizer_id)}>Open host</button> : null}
            {!onOpen && t.status !== 'draft' ? <a className="cx-button small ghost" href={`${WEBSITE}/cup/${t.id}`} target="_blank" rel="noopener noreferrer" aria-label={`Open ${t.title} on the website`}><ExternalLink size={13} /></a> : null}
            {act ? <button className="cx-button small ghost" disabled={busy} onClick={() => act(t, 'visibility')}>{t.visibility ? 'Hide' : 'Show'}</button> : null}
            {act && ['published', 'ongoing'].includes(t.status) ? <button className="cx-button small ghost" disabled={busy} onClick={() => act(t, 'cancel')}>Cancel</button> : null}
          </span>
        </div>
      ))}
    </div>
  );
}

// What to say after an action that emails someone. hfg-dashboard answers email_sent: false when the email did not go out.
type Message = { tone: 'good' | 'warn'; text: string };
const mailNotice = (done: string, sent: string, saved?: { email_sent?: boolean }): Message => saved?.email_sent === false
  ? { tone: 'warn', text: `${done} The email could not be sent, so tell them yourself. The reason is in Settings, System emails, Send log.` }
  : { tone: 'good', text: `${done} ${sent}`.trim() };

function HostDrawer({ id, onClose, onChanged }: { id: number; onClose: () => void; onChanged: () => void }) {
  const { can } = useMember();
  const editable = can('cafes.write');
  const [detail, setDetail] = useState<Detail | null>(null);
  const [tab, setTab] = useState<'review' | 'edit' | 'team' | 'tournaments' | 'payments' | 'activity'>('review');
  const [form, setForm] = useState<Record<string, string>>({});
  const [note, setNote] = useState(''); const [waive, setWaive] = useState(''); const [adminNote, setAdminNote] = useState('');
  const [invite, setInvite] = useState({ email: '', role: 'manager' });
  const [cancel, setCancel] = useState<Tournament | null>(null); const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [notice, setNotice] = useState<Message | null>(null);

  const load = useCallback(async () => {
    const data = (await apiRequest<{ data: Detail }>(`admin/organizers/${id}`)).data;
    setDetail(data); setAdminNote(data.organizer.admin_note || '');
    setForm(Object.fromEntries(EDIT_FIELDS.map(([key]) => [key, String(data.organizer[key] || '')])));
  }, [id]);
  useEffect(() => { load().catch((e) => setError(errorText(e, 'Could not load this host.'))); }, [load]);

  const run = async (path: string, init: RequestInit, done: string, sent = '') => {
    setBusy(true); setError(''); setNotice(null);
    try { const saved = (await apiRequest<{ data?: { email_sent?: boolean } }>(`admin/organizers/${id}${path}`, init)).data; await load(); onChanged(); setNotice(mailNotice(done, sent, saved)); return true; }
    catch (e) { setError(errorText(e, 'That did not work.')); return false; } finally { setBusy(false); }
  };
  const decide = async (action: string, needsNote: boolean) => {
    if (needsNote && !note.trim()) { setError('Write a reason first. The host gets it by email.'); return; }
    if (await run('/decision', json({ action, note, ...(action === 'verify' && waive.trim() ? { waive } : {}) }), 'Saved.', 'The owners get an email.')) { setNote(''); setWaive(''); }
  };
  const host = detail?.organizer;
  const openChecks = host && DECISIONS[host.status].some((d) => d.action === 'verify') ? detail!.verification.open : [];

  return (
    <Drawer title={host?.name || `Host #${id}`} subtitle={host ? `${KIND[host.kind] || host.kind}${host.city ? ` · ${host.city}` : ''}` : undefined} onClose={onClose} width={900}
      actions={host?.status === 'verified' && host.slug ? <a className="cx-button ghost" href={`${WEBSITE}/organizers/${host.slug}`} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} /> Public page</a> : undefined}>
      <div className="cx-stack">
        <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
        <Notice tone={notice?.tone} onClose={() => setNotice(null)}>{notice?.text}</Notice>
        {!detail || !host ? (error ? null : <SkeletonRows rows={5} columns={3} />) : <>
          <Tabs value={tab} onChange={setTab} tabs={[{ id: 'review', label: 'Verification' }, { id: 'edit', label: 'Edit details', hidden: !editable },
            { id: 'team', label: 'Team', badge: detail.members.length }, { id: 'tournaments', label: 'Tournaments', badge: detail.tournaments.length }, { id: 'payments', label: 'Paid to Hash', badge: detail.payments.length }, { id: 'activity', label: 'Activity' }]} />

          {tab === 'review' ? <>
            <section className="cx-card">
              <div className="cx-card-head"><div><h2>Application</h2><p className="cx-muted">{host.submitted_at ? `Applied ${relativeTime(host.submitted_at)}` : 'Has not applied yet'}</p></div><StatusPill status={host.status} /></div>
              <dl className="cx-kv">
                <div><dt>Contact</dt><dd>{host.contact_name || '—'}{host.phone ? <> · <a href={`tel:${host.phone}`}>{host.phone}</a></> : null}</dd></div>
                <div><dt>Owner email</dt><dd>{detail.members.filter((m) => m.role === 'owner').map((m) => m.email).join(', ')}</dd></div>
                <div><dt>Games</dt><dd>{host.games.map(gameName).join(', ') || '—'}</dd></div>
                <div><dt>Links</dt><dd>{LINKS.filter(([key]) => safeUrl(host[key])).map(([key, label]) => <a key={key} href={safeUrl(host[key])!} target="_blank" rel="noopener noreferrer" style={{ marginRight: 10 }}>{label}</a>)}{LINKS.some(([key]) => host[key]) ? null : '—'}</dd></div>
                <div><dt>About</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{host.about || '—'}</dd></div>
                <div><dt>Past events</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{host.experience || '—'}</dd></div>
                {host.registration_number ? <div><dt>Registration number</dt><dd>{host.registration_number}</dd></div> : null}
                <div><dt>Host terms</dt><dd>{host.terms_at ? `Accepted ${formatDate(host.terms_at, true)}` : 'Not accepted'}</dd></div>
                {host.reviewed_at ? <div><dt>Last decision</dt><dd>{host.reviewed_by} · {formatDate(host.reviewed_at, true)}{host.review_note ? ` · “${host.review_note}”` : ''}</dd></div> : null}
              </dl>
            </section>
            <HostChecks hostId={id} kind={host.kind} status={host.status} checks={detail.verification} editable={editable} busy={busy} run={run} />
            {editable ? <section className="cx-card">
              <div className="cx-card-head"><div><h2>Decision</h2><p className="cx-muted">Before you verify: call the phone number, open the links and check that past events are real and prizes were paid.</p></div></div>
              <label className="cx-field">Note to the host<textarea rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Needed when you ask for changes or suspend" /></label>
              {openChecks.length ? <>
                <Notice tone="warn">Still open: {openChecks.join('. ')}.</Notice>
                <label className="cx-field">Verify without these checks? Write why. It is kept in the activity log.<input maxLength={200} value={waive} onChange={(e) => setWaive(e.target.value)} /></label></> : null}
              <div className="cx-form-actions">{DECISIONS[host.status].map((d) => (
                <button key={d.action} className={d.primary ? 'cx-button primary' : 'cx-button'} disabled={busy || (d.action === 'verify' && openChecks.length > 0 && !waive.trim())} onClick={() => void decide(d.action, d.needsNote)}>{d.label}</button>))}</div>
            </section> : null}
            <section className="cx-card">
              <div className="cx-card-head"><div><h2>Internal note</h2><p className="cx-muted">Only the Hash team sees this.</p></div></div>
              <label className="cx-field"><textarea aria-label="Internal note" rows={3} maxLength={2000} disabled={!editable} value={adminNote} onChange={(e) => setAdminNote(e.target.value)} /></label>
              {editable ? <label className="cx-check"><input type="checkbox" disabled={busy} checked={host.fee_free} onChange={(e) => void run('', json({ fee_free: e.target.checked }, 'PATCH'), e.target.checked ? 'This partner pays no fees.' : 'Fees apply again.')} /> Partner: pays no verification and platform fees</label> : null}
              {editable ? <div className="cx-form-actions"><button className="cx-button" disabled={busy || adminNote === (host.admin_note || '')} onClick={() => void run('', json({ admin_note: adminNote }, 'PATCH'), 'Note saved.')}>Save note</button></div> : null}
            </section>
          </> : null}

          {tab === 'edit' ? <form className="cx-card" onSubmit={(e) => { e.preventDefault(); void run('', json(Object.fromEntries(EDIT_FIELDS.filter(([key]) => form[key] !== String(host[key] || '')).map(([key]) => [key, form[key]])), 'PATCH'), 'Details saved.'); }}>
            <div className="cx-card-head"><div><h2>Details</h2><p className="cx-muted">The host cannot change a verified name. You can.</p></div></div>
            <div className="cx-form-grid">{EDIT_FIELDS.map(([key, label]) => <label className="cx-field" key={key}>{label}<input value={form[key] || ''} onChange={(e) => setForm({ ...form, [key]: e.target.value })} /></label>)}</div>
            <div className="cx-form-actions">
              {detail.tournaments.length ? null : <button type="button" className="cx-button ghost" disabled={busy} onClick={async () => {
                if (!window.confirm(`Delete ${host.name || 'this host'} and its team? This cannot be undone.`)) return;
                setBusy(true);
                try { await apiRequest(`admin/organizers/${id}`, { method: 'DELETE' }); onChanged(); onClose(); } catch (e) { setError(errorText(e, 'Could not delete.')); setBusy(false); }
              }}>Delete host</button>}
              <button className="cx-button primary" disabled={busy}>Save details</button></div>
          </form> : null}

          {tab === 'team' ? <section className="cx-card">
            <div className="cx-card-head"><div><h2>Team</h2><p className="cx-muted">Owners control everything, managers run tournaments, referees enter results, gate staff scan passes, finance handles fees and prizes.</p></div></div>
            <div className="cx-list">{detail.members.map((m) => (
              <div className="cx-card-head" key={m.id}>
                <div><strong>{m.name || m.email}</strong><p className="cx-muted">{m.name ? `${m.email} · ` : ''}{m.last_login_at ? `signed in ${relativeTime(m.last_login_at)}` : 'never signed in'}</p></div>
                {editable ? <div className="cx-form-actions">
                  <select className="cx-select" aria-label={`Role of ${m.email}`} disabled={busy} value={m.role} onChange={(e) => void run(`/team/${m.id}`, json({ role: e.target.value }, 'PATCH'), 'Role changed.')}>
                    {ROLES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
                  <button className="cx-button small ghost" disabled={busy} onClick={() => { if (window.confirm(`Remove ${m.email}?`)) void run(`/team/${m.id}`, { method: 'DELETE' }, 'Removed.'); }}>Remove</button>
                </div> : <Pill>{m.role}</Pill>}
              </div>))}</div>
            {editable ? <form className="cx-form-actions" onSubmit={async (e) => { e.preventDefault(); if (await run('/team', json(invite), 'Added.', 'They get an email.')) setInvite({ email: '', role: 'manager' }); }}>
              <input className="cx-input" type="email" required placeholder="name@example.com" aria-label="Email of the new member" value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} />
              <select className="cx-select" aria-label="Role of the new member" value={invite.role} onChange={(e) => setInvite({ ...invite, role: e.target.value })}>{ROLES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
              <button className="cx-button" disabled={busy}><UserPlus size={14} /> Add</button>
            </form> : null}
          </section> : null}

          {tab === 'tournaments' ? <>
            {cancel ? <section className="cx-card"><div className="cx-card-head"><div><h2>Cancel {cancel.title}?</h2><p className="cx-muted">All teams get a notification with your reason. This cannot be undone.</p></div></div>
              <label className="cx-field">Reason<input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} /></label>
              <div className="cx-form-actions"><button className="cx-button ghost" onClick={() => setCancel(null)}>Keep it</button>
                <button className="cx-button" disabled={busy || !reason.trim()} onClick={async () => { if (await run(`/tournaments/${cancel.id}/cancel`, json({ reason }), 'Tournament canceled.')) { setCancel(null); setReason(''); } }}>Cancel tournament</button></div></section> : null}
            <section className="cx-card flush"><TournamentRows rows={detail.tournaments} busy={busy} act={editable ? (t, action) => {
              if (action === 'cancel') setCancel(t);
              else void run(`/tournaments/${t.id}/visibility`, json({ visible: !t.visibility }), t.visibility ? 'Hidden from the website.' : 'Visible again.');
            } : undefined} /></section>
          </> : null}

          {tab === 'payments' ? <section className="cx-card"><PaymentRows rows={detail.payments} onChanged={() => { void load(); onChanged(); }} /></section> : null}

          {tab === 'activity' ? <section className="cx-card">{detail.activity.length ? <ul className="cx-timeline">{detail.activity.map((a) => (
            <li key={a.id}><span className="cx-timeline-dot" /><div><strong>{a.action}</strong><small>{a.actor} · {formatDate(a.created_at, true)}</small></div></li>))}</ul> : <EmptyState title="Nothing yet" />}</section> : null}
        </>}
      </div>
    </Drawer>
  );
}

type View = 'tournaments' | 'money' | 'disputes' | 'settings';
const VIEWS: Array<{ id: View; label: string }> = [{ id: 'tournaments', label: 'All tournaments' }, { id: 'money', label: 'Money' }, { id: 'disputes', label: 'Complaints' }, { id: 'settings', label: 'Prices and rules' }];
const isView = (value: string): value is View => VIEWS.some((v) => v.id === value);

const NEW = { name: '', email: '', contact_name: '', phone: '', city: '', kind: 'community', verified: false, waive: '', fee_free: false };

export default function HostsSection({ tab: routeTab }: SectionProps) {
  const { can } = useMember();
  const editable = can('cafes.write');
  const [data, setData] = useState<Overview | null>(null);
  const [events, setEvents] = useState<Tournament[] | null>(null);
  const [filter, setFilter] = useState<HostStatus | 'all' | View>(routeTab === 'submitted' ? 'submitted' : 'all');
  const [search, setSearch] = useState(''); const query = useDebounced(search);
  const [openId, setOpenId] = useState<number | null>(null);
  const [form, setForm] = useState<typeof NEW | null>(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [notice, setNotice] = useState<Message | null>(null);

  const load = useCallback(async () => {
    try {
      if (filter === 'tournaments') setEvents((await apiRequest<{ data: Tournament[] }>('admin/organizers/tournaments')).data);
      const params = new URLSearchParams();
      if (filter !== 'all' && !isView(filter)) params.set('status', filter);
      if (query) params.set('q', query);
      setData((await apiRequest<{ data: Overview }>(`admin/organizers?${params}`)).data); setError('');
    } catch (e) { setError(errorText(e, 'Could not load tournament hosts.')); }
  }, [filter, query]);
  useEffect(() => { void load(); }, [load]);

  const create = async () => {
    setBusy(true); setError('');
    try {
      const made = (await apiRequest<{ data: Host & { email_sent?: boolean } }>('admin/organizers', json(form))).data;
      setForm(null); setNotice(mailNotice(`${made.name} is added.`, 'They get an email and sign in with that address.', made)); await load(); setOpenId(made.id);
    } catch (e) { setError(errorText(e, 'Could not add this host.')); } finally { setBusy(false); }
  };
  const counts = data?.counts;

  return (
    <div className="cx-stack">
      <PageHeader title="Tournament hosts" description="Esports organizers that run their own tournaments on Hash" actions={<>
        <button className="cx-button ghost" onClick={() => void load()}><RefreshCcw size={15} /> Refresh</button>
        {editable ? <button className="cx-button primary" onClick={() => setForm(form ? null : NEW)}><Plus size={15} /> Add host</button> : null}</>} />
      <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
      <Notice tone={notice?.tone} onClose={() => setNotice(null)}>{notice?.text}</Notice>

      <div className="cx-stat-grid">
        <StatCard label="To verify" icon={ShieldAlert} tone={counts?.submitted ? 'warn' : 'neutral'} loading={!data} value={counts?.submitted} hint="Applications waiting for Hash" onClick={() => setFilter('submitted')} />
        <StatCard label="Verified hosts" icon={BadgeCheck} tone="good" loading={!data} value={counts?.verified} hint="Can create tournaments" onClick={() => setFilter('verified')} />
        <StatCard label="Prizes to pay" icon={Wallet} loading={!data} value={data?.prizes_due} hint="Results out, not marked as paid" onClick={() => setFilter('tournaments')} />
        <StatCard label="Prizes overdue" icon={Trophy} tone={data?.prizes_overdue ? 'bad' : 'neutral'} loading={!data} value={data?.prizes_overdue} hint="More than 7 days after the results" onClick={() => setFilter('tournaments')} />
      </div>

      {form ? <form className="cx-card" onSubmit={(e) => { e.preventDefault(); void create(); }}>
        <div className="cx-card-head"><div><h2>Add a host</h2><p className="cx-muted">The owner gets an email, signs in with a code and finishes the verification there. There is no password to share.</p></div></div>
        <div className="cx-form-grid">
          <label className="cx-field">Name<input required maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <label className="cx-field">Owner email<input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
          <label className="cx-field">Contact person<input value={form.contact_name} onChange={(e) => setForm({ ...form, contact_name: e.target.value })} /></label>
          <label className="cx-field">Phone<input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
          <label className="cx-field">City<input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></label>
          <label className="cx-field">Kind<select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>{Object.entries(KIND).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
          <label className="cx-check"><input type="checkbox" checked={form.fee_free} onChange={(e) => setForm({ ...form, fee_free: e.target.checked })} /> Partner: pays no fees to Hash</label>
          <label className="cx-check"><input type="checkbox" checked={form.verified} onChange={(e) => setForm({ ...form, verified: e.target.checked })} /> Verify now, without documents and fee</label>
          {form.verified ? <label className="cx-field">Why without the checks?<input required maxLength={200} value={form.waive} onChange={(e) => setForm({ ...form, waive: e.target.value })} /></label> : null}
        </div>
        <div className="cx-form-actions"><button type="button" className="cx-button ghost" onClick={() => setForm(null)}>Close</button><button className="cx-button primary" disabled={busy}>{busy ? 'Adding…' : 'Add host'}</button></div>
      </form> : null}

      <div className="cx-toolbar">
        <Segmented label="Filter hosts" value={filter} onChange={setFilter} options={[{ id: 'all', label: 'All hosts' },
          ...(Object.keys(STATUS) as HostStatus[]).map((id) => ({ id, label: STATUS[id].label, count: counts?.[id] })), ...VIEWS.map((v) => ({ ...v, count: v.id === 'disputes' ? data?.to_do.disputes : v.id === 'money' ? data?.to_do.refunds : undefined }))]} />
        {isView(filter) ? null : <div className="cx-toolbar-right"><SearchField value={search} onChange={setSearch} placeholder="Name, city, phone or email" /></div>}
      </div>

      {filter === 'money' ? <HostMoney onOpen={setOpenId} /> : filter === 'disputes' ? <HostComplaints onChanged={() => void load()} /> : filter === 'settings' ? <HostSettings /> : <section className="cx-card flush">
        {filter === 'tournaments' ? (events ? <TournamentRows rows={events} onOpen={setOpenId} /> : <SkeletonRows />) : (
          <div className="cx-table">
            <div className="cx-tr head cols-hosts"><span>Host</span><span>Status</span><span>Tournaments</span><span>Prizes</span><span>Applied</span></div>
            {!data ? <SkeletonRows rows={5} columns={5} /> : data.organizers.map((h) => (
              <button type="button" className="cx-tr cols-hosts" key={h.id} onClick={() => setOpenId(h.id)}>
                <span className="cx-cell-main"><strong>{h.name || 'No name yet'}</strong><small>{[h.city, h.owner_email].filter(Boolean).join(' · ')}</small></span>
                <span><StatusPill status={h.status} /></span>
                <span>{h.tournaments}</span>
                <span><PrizePill due={h.prizes_due} overdue={h.prizes_overdue} /></span>
                <span>{h.submitted_at ? relativeTime(h.submitted_at) : '—'}</span>
              </button>))}
            {data && !data.organizers.length ? <EmptyState title={query ? 'No hosts match' : 'No hosts here yet'}>{query ? 'Try another name, city, phone or email.' : 'Hosts apply in the hash-tournament app, or you add them here.'}</EmptyState> : null}
          </div>)}
      </section>}
      {openId ? <HostDrawer key={openId} id={openId} onClose={() => setOpenId(null)} onChanged={() => void load()} /> : null}
    </div>
  );
}
