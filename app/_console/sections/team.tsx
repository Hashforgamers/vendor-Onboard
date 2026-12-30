'use client';

/* Who works on what: each member has a role (what they may change) and the verticals they can open.
   hfg-onboard checks both on every request (services/admin_auth.py); keep ROLE_HELP and WHO_CHANGES in step with it. */

import { Fragment, useCallback, useEffect, useState } from 'react';
import { Check, Copy, UserPlus } from 'lucide-react';
import { AREAS, AREA_LABELS, type Area } from '../../lib/areas';
import { apiRequest, classNames } from '../lib';
import { Notice, PageHeader, Pill, SkeletonRows, errorText, relativeTime, useMember } from '../ui';

type TeamUser = { id: number; email: string; name: string; role: string; role_label: string; is_active: boolean; must_change_password: boolean; last_login_at?: string | null; areas?: string[] | null; temporary_password?: string };
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

const ROLE_HELP: Record<string, string> = {
  owner: 'Everything in every vertical, including adding other owners.',
  admin: 'Changes everything in their verticals. With all verticals, also manages the team.',
  operations: 'Day to day work: cafes, tournaments, partners, products, orders and streams. No money and no settings.',
  finance: 'Payouts, refunds, invoices, plans and vouchers. Only looks at the rest.',
  viewer: 'Looks at every page of their verticals. Changes nothing.',
};
const roleName = (role: string) => role[0].toUpperCase() + role.slice(1);

// Reading is open to every role inside its verticals, except where noted.
const WHO_CHANGES: Array<{ what: string; who: string }> = [
  { what: 'Cafes, leads, verification, follow-ups, win-back, games', who: 'Owner, Admin, Operations' },
  { what: 'Tournament hosts, tournaments and complaints', who: 'Owner, Admin, Operations' },
  { what: 'Partners, products, orders and marketplace offers', who: 'Owner, Admin, Operations' },
  { what: 'Ending streams and blocking streamers', who: 'Owner, Admin, Operations' },
  { what: 'Payouts, refunds, invoices, cafe plans, gamer vouchers', who: 'Owner, Admin, Finance' },
  { what: 'Offers on cafe bookings, streaming rules', who: 'Owner, Admin' },
  { what: 'WhatsApp, newsletter, push, app releases, email settings', who: 'Owner, Admin' },
  { what: 'Team access and audit log, also to look at', who: 'Owner, and Admin with every vertical' },
];

export default function TeamSection() {
  return <div className="cx-stack"><PageHeader title="Team access" /><TeamAccess /></div>;
}

function AreaChecks({ value, disabled, name, onChange }: { value: string[] | null; disabled?: boolean; name: string; onChange: (areas: Area[]) => void }) {
  const mine = AREAS.filter((area) => !value || value.includes(area));
  return <>{AREAS.map((area) => {
    const on = mine.includes(area);
    // Someone with no vertical at all could not do anything: deactivate them instead.
    const last = on && mine.length === 1;
    return (
      <label key={area} className={classNames('tm-check', `v-${area}`, on && 'on')} title={last ? 'Keep at least one vertical' : undefined}>
        <input type="checkbox" checked={on} disabled={disabled || last} aria-label={`${AREA_LABELS[area]} for ${name}`} onChange={() => onChange(AREAS.filter((a) => (a === area ? !on : mine.includes(a))))} />
        <i>{on ? <Check size={13} /> : null}</i><span>{AREA_LABELS[area]}</span>
      </label>
    );
  })}</>;
}

const NEW = { name: '', email: '', role: 'operations', areas: null as Area[] | null };

export function TeamAccess() {
  const { member, can } = useMember();
  const [users, setUsers] = useState<TeamUser[] | null>(null);
  const [form, setForm] = useState<typeof NEW | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [secret, setSecret] = useState<{ email: string; password: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    apiRequest<{ users: TeamUser[] }>('admin/team-users').then((d) => setUsers(d.users)).catch((e) => { setUsers([]); setError(errorText(e, 'Could not load the team.')); });
  }, []);
  useEffect(() => { load(); }, [load]);
  // An older hfg-onboard doesn't send areas, and would ignore the checkboxes.
  const ready = !users?.length || users[0].areas !== undefined;

  const add = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const { user } = await apiRequest<{ user: TeamUser }>('admin/team-users', json('POST', form));
      if (user.temporary_password) setSecret({ email: user.email, password: user.temporary_password });
      setForm(null);
      setNotice(`${user.name} added. Share the temporary password privately; they set their own on first sign-in.`);
      load();
    } catch (e) { setError(errorText(e, 'Could not add the member.')); } finally { setBusy(false); }
  };
  const update = async (user: TeamUser, body: Record<string, unknown>, done: string, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const { user: next } = await apiRequest<{ user: TeamUser }>(`admin/team-users/${user.id}`, json('PATCH', body));
      if (next.temporary_password) setSecret({ email: next.email, password: next.temporary_password });
      setUsers((rows) => rows?.map((row) => (row.id === next.id ? next : row)) || rows);
      setNotice(done);
    } catch (e) { setError(errorText(e, 'Update failed.')); } finally { setBusy(false); }
  };
  const roles = ['owner', 'admin', 'operations', 'finance', 'viewer'].filter((role) => role !== 'owner' || can('team.owners'));

  return (
    <div className="cx-stack">
      <Notice tone="good" onClose={() => setNotice('')}>{notice}</Notice>
      <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
      {!ready ? <Notice tone="warn">Access by vertical needs the newest hfg-onboard. Until it is deployed, every member can open every vertical.</Notice> : null}
      {secret ? (
        <div className="cx-secret">
          <div><strong>Temporary password for {secret.email}</strong><code>{secret.password}</code><small>Shown once. Send it over a private channel.</small></div>
          <button className="cx-button small" onClick={() => void navigator.clipboard.writeText(secret.password).then(() => setNotice('Copied.'))}><Copy size={13} /> Copy</button>
          <button className="cx-button small ghost" onClick={() => setSecret(null)}>Hide</button>
        </div>
      ) : null}

      <div className="cx-toolbar">
        <p className="cx-muted">The role says what someone may change. The verticals say which parts of the console they can open.</p>
        {form ? null : <button className="cx-button primary" onClick={() => setForm(NEW)}><UserPlus size={15} /> Add a member</button>}
      </div>

      {form ? <form className="cx-card" onSubmit={add}>
        <div className="cx-card-head"><h2>Add a member</h2></div>
        <div className="cx-form-grid three">
          <label className="cx-field">Name<input required minLength={2} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <label className="cx-field">Work email<input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
          <label className="cx-field">Role<select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value, areas: e.target.value === 'owner' ? null : form.areas })}>{roles.map((role) => <option key={role} value={role}>{roleName(role)}</option>)}</select></label>
        </div>
        <p className="cx-muted">{ROLE_HELP[form.role]}</p>
        <div className="tm-form-areas"><AreaChecks value={form.areas} name="the new member" disabled={form.role === 'owner' || !ready} onChange={(areas) => setForm({ ...form, areas })} /></div>
        <div className="cx-form-actions"><button type="button" className="cx-button ghost" onClick={() => setForm(null)}>Cancel</button><button className="cx-button primary" disabled={busy}>{busy ? 'Adding…' : 'Add member'}</button></div>
      </form> : null}

      <section className="cx-card flush">
        <div className="tm-row tm-head" aria-hidden="true"><span>Member</span><span>Role</span>{AREAS.map((area) => <span key={area}>{AREA_LABELS[area]}</span>)}<span /></div>
        {users === null ? <SkeletonRows rows={4} columns={7} /> : users.map((user) => {
          const self = user.id === member?.id;
          const locked = user.role === 'owner' && !can('team.owners');
          return (
            <div className={classNames('tm-row', !user.is_active && 'off')} key={user.id}>
              <span className="cx-cell-main">
                <strong>{user.name}{self ? ' (you)' : ''}{!user.is_active ? <> <Pill tone="bad">Deactivated</Pill></> : user.must_change_password ? <> <Pill tone="warn">Invited</Pill></> : null}</strong>
                <small>{user.email}</small><small>{user.last_login_at ? `Signed in ${relativeTime(user.last_login_at)}` : 'Never signed in'}</small>
              </span>
              <select className="cx-select small" aria-label={`Role for ${user.name}`} value={user.role} disabled={busy || self || locked}
                onChange={(e) => void update(user, { role: e.target.value }, `${user.name} is now ${roleName(e.target.value)}.`, `Change ${user.name} to ${roleName(e.target.value)}? ${ROLE_HELP[e.target.value]}`)}>
                {(locked ? ['owner'] : roles).map((role) => <option key={role} value={role}>{roleName(role)}</option>)}
              </select>
              <AreaChecks value={user.areas ?? null} name={user.name} disabled={busy || self || user.role === 'owner' || !user.is_active || !ready}
                onChange={(areas) => void update(user, { areas }, `${user.name} can now open ${areas.length === AREAS.length ? 'every vertical' : areas.map((a) => AREA_LABELS[a]).join(', ')}.`)} />
              <span className="cx-row-actions">
                {!self && !locked ? <>
                  <button className="cx-button small ghost" disabled={busy} onClick={() => void update(user, { reset_password: true, unlock: true }, `${user.name} has a new temporary password.`, `Reset ${user.name}'s password? They will be signed out.`)}>Reset password</button>
                  <button className={classNames('cx-button small', user.is_active ? 'danger-ghost' : '')} disabled={busy} onClick={() => void update(user, { is_active: !user.is_active }, user.is_active ? `${user.name} is deactivated.` : `${user.name} can sign in again.`, user.is_active ? `Deactivate ${user.name}? They are signed out immediately.` : undefined)}>{user.is_active ? 'Deactivate' : 'Reactivate'}</button>
                </> : null}
              </span>
            </div>
          );
        })}
      </section>

      <div className="cx-grid two">
        <section className="cx-card"><h2>Roles</h2><dl className="tm-help">{Object.entries(ROLE_HELP).map(([role, help]) => <Fragment key={role}><dt>{roleName(role)}</dt><dd>{help}</dd></Fragment>)}</dl></section>
        <section className="cx-card"><h2>Who can change what</h2><dl className="tm-help wide">{WHO_CHANGES.map((row) => <Fragment key={row.what}><dt>{row.what}</dt><dd>{row.who}</dd></Fragment>)}</dl></section>
      </div>
    </div>
  );
}
