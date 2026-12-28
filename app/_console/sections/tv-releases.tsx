'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Download, RefreshCcw, RotateCcw, ShieldAlert, Tv, Undo2, Upload } from 'lucide-react';
import { apiRequest } from '../lib';
import { EmptyState, Notice, PageHeader, Pill, StatCard, errorText, formatDate, relativeTime, useMember } from '../ui';

type Release = {
  id: number; version: string; download_url: string; sha256: string | null; size_bytes: number | null; notes: string;
  status: 'draft' | 'published' | 'withdrawn'; is_current: boolean; required: boolean; auto_update: boolean;
  checked_at: string | null; created_at: string | null; created_by: string | null;
  store?: 'google_play' | null; published_at: string | null; published_by: string | null; withdrawn_at: string | null; withdrawn_by: string | null;
};
type Overview = {
  releases: Release[]; current: Release | null; min_version: string | null;
  fleet: { available: boolean; total: number; versions: { version: string; tvs: number; online: number }[] };
};

const EMPTY = { version: '', download_url: '', notes: '', required: false, auto_update: true };

export function versionKey(value: string): number[] {
  const m = /^(\d+)\.(\d+)\.(\d+)(.*)$/.exec(value || '');
  return m ? [Number(m[1]), Number(m[2]), Number(m[3]), m[4] ? 0 : 1] : [0, 0, 0, 0];
}
export function olderThan(a: string, b: string) {
  const x = versionKey(a), y = versionKey(b);
  for (let i = 0; i < 4; i++) if (x[i] !== y[i]) return x[i] < y[i];
  return false;
}
const PLAY = /^https:\/\/play\.google\.com\/store\/apps\/details/;
const onPlay = (r: Pick<Release, 'store' | 'download_url'>) => r.store === 'google_play' || PLAY.test(r.download_url);
const size = (bytes: number | null) => (bytes ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : '—');

/** Platform > TV app releases: publish the Hash PS TV Android app that cafes install and TVs update to. */
export default function TvReleasesSection() {
  const { can } = useMember();
  const editable = can('settings.write');
  const [data, setData] = useState<Overview | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    try { setData((await apiRequest<{ data: Overview }>('admin/tv-releases')).data); setError(''); }
    catch (e) { setError(errorText(e, 'Could not load TV releases.')); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function act(key: string, path: string, body: unknown, done: (result: any) => string) {
    setBusy(key); setError(''); setMessage('');
    try {
      const result = await apiRequest<{ data: any }>(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });
      setMessage(done(result.data)); await load();
    } catch (e) { setError(errorText(e, 'That did not work.')); }
    finally { setBusy(null); }
  }

  const play = PLAY.test(form.download_url);
  const current = data?.current || null;
  const behind = useMemo(() => {
    if (!data?.fleet.available || !current) return { behind: 0, required: 0 };
    let behindCount = 0, requiredCount = 0;
    for (const v of data.fleet.versions) {
      if (v.version === 'unknown') continue;
      if (olderThan(v.version, current.version)) behindCount += v.tvs;
      if (data.min_version && olderThan(v.version, data.min_version)) requiredCount += v.tvs;
    }
    return { behind: behindCount, required: requiredCount };
  }, [data, current]);

  return (
    <div className="cx-stack">
      <PageHeader title="TV app releases" description="The Hash PS TV app cafes install on the TVs next to their consoles"
        actions={<button className="cx-button ghost" onClick={() => void load()} disabled={!!busy}><RefreshCcw size={15} /> Refresh</button>} />
      <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
      <Notice tone="good" onClose={() => setMessage('')}>{message}</Notice>

      <div className="cx-stat-grid">
        <StatCard label="Current version" icon={Tv} tone="accent" loading={!data} value={current?.version || 'None'}
          hint={current ? `Published ${relativeTime(current.published_at)}` : 'Cafes see no download yet'} />
        <StatCard label="Minimum version" icon={ShieldAlert} tone={data?.min_version ? 'warn' : 'neutral'} loading={!data}
          value={data?.min_version || 'Any'} hint="TVs below it must update" />
        <StatCard label="Paired TVs" icon={Tv} loading={!data} value={data?.fleet.available ? data.fleet.total : '—'}
          hint={data?.fleet.available ? `${data.fleet.versions.reduce((n, v) => n + v.online, 0)} online now` : 'PS TV not set up on the server yet'} />
        <StatCard label="TVs behind" icon={Download} tone={behind.required ? 'bad' : behind.behind ? 'warn' : 'good'} loading={!data}
          value={behind.behind} hint={behind.required ? `${behind.required} below the minimum` : current && onPlay(current) ? 'Google Play updates them' : 'Idle TVs update themselves when allowed'} />
      </div>

      {data?.fleet.available && data.fleet.versions.length > 0 && (
        <section className="cx-card">
          <div className="cx-card-head"><div><h2>Versions on TVs</h2><p className="cx-muted">From each paired TV&apos;s last heartbeat.</p></div></div>
          <div className="cx-list">
            {data.fleet.versions.map(v => (
              <div key={v.version} className="cx-card-head">
                <div><strong>{v.version}</strong> {current && v.version === current.version ? <Pill tone="good">current</Pill> : null}
                  {data.min_version && v.version !== 'unknown' && olderThan(v.version, data.min_version) ? <Pill tone="bad">below minimum</Pill> : null}</div>
                <span className="cx-muted">{v.tvs} TV{v.tvs === 1 ? '' : 's'} · {v.online} online</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {editable ? (
        <form className="cx-card" onSubmit={e => { e.preventDefault(); void act('save', 'admin/tv-releases', form, r => { setForm(EMPTY); return onPlay(r) ? `Version ${r.version} on Google Play is saved. Publish it to show it to cafes.` : `Version ${r.version} checked: ${size(r.size_bytes)}, SHA-256 ${String(r.sha256).slice(0, 12)}…. Publish it when you're ready.`; }); }}>
          <div className="cx-card-head"><div><h2><Upload size={16} /> Add a version</h2>
            <p className="cx-muted">Paste the app&apos;s Google Play link, and Google Play installs and updates it on each TV. Or paste a direct https link to a signed APK: Hash downloads it once and checks it, and TVs update from it themselves.</p></div></div>
          <div className="cx-form-grid">
            <label className="cx-field">Version<input className="cx-input" required maxLength={40} placeholder="1.2.0" value={form.version} onChange={e => setForm({ ...form, version: e.target.value.trim() })} />
              <small className="cx-muted">{play ? 'The version now live on Google Play' : 'Same as versionName in the APK'}</small></label>
            <label className="cx-field">Google Play or APK link<input className="cx-input" required type="url" placeholder="https://play.google.com/store/apps/details?id=com.hashforgamers.pstv" value={form.download_url} onChange={e => setForm({ ...form, download_url: e.target.value.trim() })} /></label>
            <label className="cx-field" style={{ gridColumn: '1 / -1' }}>What&apos;s new (shown to cafes)<textarea className="cx-input" rows={3} maxLength={5000} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} placeholder="Faster pairing. Fixes the countdown on Sony TVs." /></label>
            {play ? null : <label className="cx-check"><input type="checkbox" checked={form.auto_update} onChange={e => setForm({ ...form, auto_update: e.target.checked })} /> TVs update themselves when nobody is playing</label>}
            <label className="cx-check"><input type="checkbox" checked={form.required} onChange={e => setForm({ ...form, required: e.target.checked })} /> Required: TVs on older versions must update</label>
          </div>
          <div className="cx-form-actions"><button className="cx-button primary" disabled={!!busy} type="submit">{busy === 'save' ? play ? 'Saving…' : 'Downloading and checking…' : play ? 'Save draft' : 'Check and save draft'}</button></div>
        </form>
      ) : <Notice tone="info">Your role can view TV releases. Publishing needs an Admin or Owner account.</Notice>}

      <section className="cx-card">
        <div className="cx-card-head"><div><h2>All versions</h2>
          <p className="cx-muted">Publishing an older version is a roll back: new installs get it and TVs stop updating to the newer one. Android never installs an older build over a newer one, so TVs that already updated keep it until you publish a fixed build with a higher version. Google Play only offers its newest version, so roll back there with a new release.</p></div></div>
        {!data ? null : data.releases.length === 0 ? <EmptyState title="No versions yet">Add the first PS TV build above.</EmptyState> : (
          <div className="cx-list">
            {data.releases.map(r => {
              const rollback = !!current && r.status !== 'withdrawn' && !r.is_current && olderThan(r.version, current.version);
              return (
                <article key={r.id} className="cx-card" style={{ opacity: r.status === 'withdrawn' ? 0.6 : 1 }}>
                  <div className="cx-card-head">
                    <div>
                      <h3>{r.version}{' '}
                        {r.is_current ? <Pill tone="good"><CheckCircle2 size={12} /> current</Pill> : <Pill tone={r.status === 'withdrawn' ? 'bad' : r.status === 'draft' ? 'neutral' : 'info'}>{r.status}</Pill>}{' '}
                        {r.required ? <Pill tone="warn">required</Pill> : null}{' '}{onPlay(r) ? <Pill tone="info">On Google Play</Pill> : r.auto_update ? <Pill>auto update</Pill> : null}
                      </h3>
                      {onPlay(r) ? <p className="cx-muted">Installed and updated by Google Play</p> : <p className="cx-muted">{size(r.size_bytes)} · SHA-256 {r.sha256 ? <code title={r.sha256}>{r.sha256.slice(0, 16)}…</code> : 'not checked'}
                        {r.checked_at ? ` · checked ${relativeTime(r.checked_at)}` : ''}</p>}
                      <p className="cx-muted">Added by {r.created_by || '—'} {formatDate(r.created_at, true)}
                        {r.published_at ? ` · published by ${r.published_by} ${formatDate(r.published_at, true)}` : ''}
                        {r.withdrawn_at ? ` · withdrawn by ${r.withdrawn_by} ${formatDate(r.withdrawn_at, true)}` : ''}</p>
                      {r.notes ? <p style={{ whiteSpace: 'pre-wrap' }}>{r.notes}</p> : null}
                      <a className="cx-link" href={r.download_url} target="_blank" rel="noopener noreferrer">{onPlay(r) ? 'Open on Google Play' : 'Download APK'}</a>
                    </div>
                    {editable ? (
                      <div className="cx-form-actions">
                        {onPlay(r) ? null : <button className="cx-button ghost" disabled={!!busy} onClick={() => void act(`check-${r.id}`, `admin/tv-releases/${r.id}/check`, {}, () => `Version ${r.version}: the file still matches.`)}>Check link</button>}
                        {r.status === 'draft' ? <button className="cx-button ghost" disabled={!!busy} onClick={() => setForm({ version: r.version, download_url: r.download_url, notes: r.notes, required: r.required, auto_update: r.auto_update })}>Edit</button> : null}
                        {!r.is_current && r.status !== 'withdrawn' ? (
                          <button className={rollback ? 'cx-button' : 'cx-button primary'} disabled={!!busy || (!r.sha256 && !onPlay(r))}
                            onClick={() => { if (!rollback || window.confirm(`Roll back to ${r.version}? New installs get ${r.version}; TVs already on ${current?.version} keep it.`)) void act(`pub-${r.id}`, `admin/tv-releases/${r.id}/publish`, {}, res => res.rollback ? `Rolled back to ${r.version}.` : `${r.version} is now the current version. ${onPlay(r) ? 'Cafes are sent to Google Play for it.' : 'Idle TVs start updating within a minute.'}`); }}>
                            {rollback ? <><Undo2 size={14} /> Roll back to this</> : busy === `pub-${r.id}` ? 'Checking file…' : 'Publish'}
                          </button>) : null}
                        {r.status === 'withdrawn' ? (
                          <button className="cx-button ghost" disabled={!!busy || (!r.sha256 && !onPlay(r))} onClick={() => void act(`pub-${r.id}`, `admin/tv-releases/${r.id}/publish`, {}, () => `${r.version} is published again.`)}><RotateCcw size={14} /> Publish again</button>
                        ) : r.status === 'published' ? (
                          <button className="cx-button ghost" disabled={!!busy} onClick={() => { if (window.confirm(`Withdraw ${r.version}? Cafes and TVs stop getting it.`)) void act(`wd-${r.id}`, `admin/tv-releases/${r.id}/withdraw`, {}, res => res.current ? `${r.version} withdrawn. ${res.current} is current again.` : `${r.version} withdrawn.`); }}>Withdraw</button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
