'use client';

/* Hash Live, the gamer app's streaming: see what is on, end or remove a stream, block a streamer, and set the rules.
   Each view is its own entry in the Streaming menu (shell.tsx). The data comes through hfg-onboard from hfg-user-onboard. */

import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, Eye, Radio, RefreshCcw, ShieldBan, Users, Video } from 'lucide-react';
import { apiRequest } from '../lib';
import type { SectionProps } from '../shell';
import { Drawer, EmptyState, Notice, PageHeader, Pill, SearchField, SkeletonRows, StatCard, errorText, formatDate, relativeTime, useMember } from '../ui';

type Stream = { id: string; title: string; game: string; youtube_url: string | null; host_uid: string; host_name: string; from_cafe: boolean; is_live: boolean; viewers: number; started_at: string | null; hidden: boolean; ended_by_hash: boolean; host_blocked: boolean };
type Upcoming = { id: string; title: string; game: string; host_uid: string; host_name: string; start_at: string | null; reminders: number; from_cafe: boolean };
type Host = { uid: string; name: string; followers: number; is_live: boolean; blocked: boolean; last_active_at: string | null };
type Block = { uid: string; name: string; reason: string; actor: string; at: string | null };
type Rules = { go_live_enabled: boolean; max_hours: number; blocked_words: string[] };
type LogRow = { id: string; actor: string; action: string; target: string; detail: string; at: string | null };
type Overview = {
  stats: { live_now: number; watching_now: number; scheduled: number; streams_7d: number; streams_total: number; streamers: number; blocked: number };
  live: Stream[]; recent: Stream[]; upcoming: Upcoming[]; hosts: Host[]; blocks: Block[]; settings: Rules; log: LogRow[]; swept: { ended: number; messages_deleted: number };
};
type Message = { id: string; sender_name: string; text: string; at: string | null };
type View = 'live' | 'scheduled' | 'replays' | 'streamers' | 'rules';
/** An action that needs a reason first. */
type Ask = { title: string; text: string; button: string; path: string; done: string };

const TITLES: Record<View, string> = { live: 'Live now', scheduled: 'Scheduled streams', replays: 'Past streams', streamers: 'Streamers', rules: 'Streaming rules' };
const DID: Record<string, string> = { end: 'Ended a stream', hide: 'Removed a past stream', restore: 'Put a past stream back', cancel_scheduled: 'Canceled a scheduled stream', delete_message: 'Deleted a chat message', block: 'Blocked a streamer', unblock: 'Unblocked a streamer', rules: 'Changed the rules' };
const count = (value: number) => value.toLocaleString('en-IN');
const post = (body: unknown, method = 'POST'): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const by = (row: { host_name: string; from_cafe: boolean; game: string }) => [`${row.host_name || 'Unknown'}${row.from_cafe ? ' (cafe)' : ''}`, row.game].filter(Boolean).join(', ');

export default function StreamingSection({ tab, navigate }: SectionProps) {
  const view: View = tab && tab in TITLES ? tab as View : 'live';
  const editable = useMember().can('cafes.write');
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await apiRequest<Overview>('admin/live')); setError(''); }
    catch (e) { setError(errorText(e, 'Could not load Hash Live.')); } finally { setLoading(false); }
  }, []);
  useEffect(() => {
    void load();
    // Streams start and end by themselves: keep the live page fresh while someone is looking at it.
    const timer = view === 'live' ? setInterval(() => { if (!document.hidden) void load(); }, 30_000) : undefined;
    return () => clearInterval(timer);
  }, [load, view]);
  const close = useCallback(() => setOpen(null), []);
  const closeAsk = useCallback(() => setAsk(null), []);

  const run = async (path: string, body: unknown, done: string) => {
    setError(''); setNotice('');
    try { await apiRequest(`admin/live/${path}`, post(body)); setNotice(done); await load(); }
    catch (e) { setError(errorText(e, 'That did not work.')); }
  };
  const askEnd = (s: Stream) => setAsk({ title: 'End this stream', button: 'End stream', path: `streams/${s.id}/end`, done: `${s.host_name}'s stream has ended in the Hash app.`, text: `“${s.title}” stops for everyone in the Hash app straight away. The broadcast on YouTube itself is ${s.host_name}'s and keeps running there.` });
  const askBlock = (uid: string, name: string) => setAsk({ title: `Block ${name}`, button: 'Block streamer', path: `hosts/${uid}/block`, done: `${name} is blocked.`, text: 'Their live stream ends, their scheduled streams are canceled, and new streams they start are ended by the rules check. They can still watch and book.' });

  const s = data?.stats;
  return (
    <div className="cx-stack">
      <PageHeader title={TITLES[view]} actions={<button className="cx-button ghost" disabled={loading} onClick={() => void load()}><RefreshCcw size={15} className={loading ? 'spin' : ''} /> Refresh</button>} />
      <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
      <Notice tone="good" onClose={() => setNotice('')}>{notice}</Notice>
      {data && !data.settings.go_live_enabled ? <Notice tone="warn">Going live is turned off for everyone. Turn it back on in Streaming rules.</Notice> : null}

      {view === 'live' ? <div className="cx-stat-grid">
        <StatCard label="Live now" icon={Radio} tone={s?.live_now ? 'bad' : 'neutral'} loading={!s} value={s && count(s.live_now)} hint={s ? `${count(s.scheduled)} scheduled` : null} onClick={() => navigate('streaming', { tab: 'scheduled' })} />
        <StatCard label="Watching now" icon={Eye} tone="accent" loading={!s} value={s && count(s.watching_now)} hint="Across all live streams" />
        <StatCard label="Streams, 7 days" icon={Video} loading={!s} value={s && count(s.streams_7d)} hint={s ? `${count(s.streams_total)} since the start` : null} onClick={() => navigate('streaming', { tab: 'replays' })} />
        <StatCard label="Streamers" icon={Users} loading={!s} value={s && count(s.streamers)} hint={s ? `${count(s.blocked)} blocked` : null} onClick={() => navigate('streaming', { tab: 'streamers' })} />
      </div> : null}

      {!data ? (error ? null : <section className="cx-card flush"><SkeletonRows rows={5} columns={4} /></section>)
        : view === 'live' ? <StreamList rows={data.live} live onOpen={setOpen} empty={<EmptyState title="Nobody is live right now">Streams appear here as soon as a gamer or a cafe goes live in the Hash app.</EmptyState>}
            action={(r) => editable ? <button className="cx-button small danger-ghost" onClick={() => askEnd(r)}>End stream</button> : null} />
        : view === 'replays' ? <StreamList rows={data.recent} onOpen={setOpen} empty={<EmptyState title="No past streams yet" />}
            action={(r) => editable ? <button className="cx-button small" onClick={() => void run(`streams/${r.id}/visibility`, { hidden: !r.hidden }, r.hidden ? 'The stream shows in the app again.' : 'The stream no longer shows in the app.')}>{r.hidden ? 'Put back' : 'Remove from app'}</button> : null} />
        : view === 'scheduled' ? <Scheduled rows={data.upcoming} editable={editable} onCancel={(u) => setAsk({ title: 'Cancel this scheduled stream', button: 'Cancel stream', path: `scheduled/${u.id}/cancel`, done: 'The scheduled stream is canceled.', text: `“${u.title}” by ${u.host_name} disappears from the app.${u.reminders ? ` ${count(u.reminders)} ${u.reminders === 1 ? 'gamer' : 'gamers'} asked to be reminded.` : ''}` })} />
        : view === 'streamers' ? <Streamers data={data} editable={editable} onBlock={askBlock} onUnblock={(b) => { if (window.confirm(`Let ${b.name} go live again?`)) void run(`hosts/${b.uid}/unblock`, {}, `${b.name} can go live again.`); }} />
        : <RulesView data={data} onSaved={(text) => { setNotice(text); void load(); }} />}

      {open ? <StreamDrawer key={open} id={open} editable={editable} onClose={close} onEnd={askEnd} onBlock={askBlock} refresh={data} /> : null}
      {ask ? <AskDrawer ask={ask} onClose={closeAsk} onDone={() => { setAsk(null); setNotice(ask.done); void load(); }} /> : null}
    </div>
  );
}

function StreamList({ rows, live, empty, action, onOpen }: { rows: Stream[]; live?: boolean; empty: React.ReactNode; action: (row: Stream) => React.ReactNode; onOpen: (id: string) => void }) {
  if (!rows.length) return <section className="cx-card">{empty}</section>;
  return (
    <section className="cx-card flush">{rows.map((r) => (
      <div className="st-row" key={r.id}>
        <button type="button" className="cx-cell-main" onClick={() => onOpen(r.id)}><strong>{r.title || 'Untitled stream'}</strong><small>{by(r)}</small></button>
        <span className="st-facts">
          {r.host_blocked ? <Pill tone="bad">Streamer blocked</Pill> : null}{r.hidden ? <Pill tone="warn">Removed</Pill> : null}{!live && r.ended_by_hash ? <Pill>Ended by Hash</Pill> : null}
          <small>{live ? `${count(r.viewers)} watching, started ${relativeTime(r.started_at)}` : formatDate(r.started_at, true)}</small>
        </span>
        <span className="cx-row-actions">{action(r)}</span>
      </div>))}</section>
  );
}

function Scheduled({ rows, editable, onCancel }: { rows: Upcoming[]; editable: boolean; onCancel: (row: Upcoming) => void }) {
  if (!rows.length) return <section className="cx-card"><EmptyState title="No streams are scheduled">Gamers and cafes can announce a stream in the app before they go live.</EmptyState></section>;
  return (
    <section className="cx-card flush">{rows.map((r) => (
      <div className="st-row" key={r.id}>
        <span className="cx-cell-main"><strong>{r.title || 'Untitled stream'}</strong><small>{by(r)}</small></span>
        <span className="st-facts"><small>{formatDate(r.start_at, true)}{r.reminders ? `, ${count(r.reminders)} waiting for it` : ''}</small></span>
        <span className="cx-row-actions">{editable ? <button className="cx-button small danger-ghost" onClick={() => onCancel(r)}>Cancel</button> : null}</span>
      </div>))}</section>
  );
}

function Streamers({ data, editable, onBlock, onUnblock }: { data: Overview; editable: boolean; onBlock: (uid: string, name: string) => void; onUnblock: (block: Block) => void }) {
  const [search, setSearch] = useState('');
  const q = search.trim().toLowerCase();
  const hosts = data.hosts.filter((h) => !h.blocked && (!q || h.name.toLowerCase().includes(q)));
  return <>
    {data.blocks.length ? <section className="cx-card flush">
      <div className="cx-card-head padded"><h2><ShieldBan size={16} /> Blocked</h2></div>
      {data.blocks.map((b) => <div className="st-row" key={b.uid}>
        <span className="cx-cell-main"><strong>{b.name}</strong><small>{b.reason}</small></span>
        <span className="st-facts"><small>By {b.actor}, {formatDate(b.at)}</small></span>
        <span className="cx-row-actions">{editable ? <button className="cx-button small" onClick={() => onUnblock(b)}>Unblock</button> : null}</span>
      </div>)}
    </section> : null}
    <section className="cx-card flush">
      <div className="cx-card-head padded"><h2>Active lately</h2><SearchField value={search} onChange={setSearch} placeholder="Streamer name" /></div>
      {hosts.map((h) => <div className="st-row" key={h.uid}>
        <span className="cx-cell-main"><strong>{h.name}{h.is_live ? <> <Pill tone="bad">Live</Pill></> : null}</strong><small>{count(h.followers)} {h.followers === 1 ? 'follower' : 'followers'}</small></span>
        <span className="st-facts"><small>{h.last_active_at ? `Active ${relativeTime(h.last_active_at)}` : ''}</small></span>
        <span className="cx-row-actions">{editable ? <button className="cx-button small danger-ghost" onClick={() => onBlock(h.uid, h.name)}>Block</button> : null}</span>
      </div>)}
      {!hosts.length ? <EmptyState title={q ? 'No streamer matches' : 'No streamers yet'} /> : null}
    </section>
  </>;
}

function RulesView({ data, onSaved }: { data: Overview; onSaved: (text: string) => void }) {
  const editable = useMember().can('settings.write');
  const [form, setForm] = useState({ on: data.settings.go_live_enabled, hours: String(data.settings.max_hours), words: data.settings.blocked_words.join('\n') });
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.on && data.settings.go_live_enabled && !window.confirm('Turn going live off for everyone? Streams that are live now will end.')) return;
    setBusy(true); setError('');
    try {
      await apiRequest('admin/live/settings', post({ go_live_enabled: form.on, max_hours: Number(form.hours), blocked_words: form.words.split(/[\n,]/).map((w) => w.trim()).filter(Boolean) }, 'PATCH'));
      onSaved('The rules are saved.');
    } catch (e) { setError(errorText(e, 'Could not save the rules.')); } finally { setBusy(false); }
  };
  return (
    <div className="cx-grid two mk-top">
      <form className="cx-card" onSubmit={save}>
        <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
        {!editable ? <Notice>Only owners and admins can change the rules.</Notice> : null}
        <label className="cx-switch"><input type="checkbox" disabled={!editable} checked={form.on} onChange={(e) => setForm({ ...form, on: e.target.checked })} /><span /> Gamers and cafes can go live</label>
        <label className="cx-field">Longest stream, in hours<input type="number" required min={1} max={48} disabled={!editable} value={form.hours} onChange={(e) => setForm({ ...form, hours: e.target.value })} /></label>
        <label className="cx-field">Words that are not allowed<textarea rows={6} disabled={!editable} value={form.words} onChange={(e) => setForm({ ...form, words: e.target.value })} placeholder="One word or phrase per line" /><small>A stream with one of these in its title is ended. A chat message with one is deleted.</small></label>
        <p className="cx-muted">Rules are checked each time someone opens the Streaming pages, and every few minutes once the server&apos;s cron job is set up. A stream that breaks a rule can be on until the next check.</p>
        {editable ? <div className="cx-form-actions"><button className="cx-button primary" disabled={busy}>{busy ? 'Saving…' : 'Save rules'}</button></div> : null}
      </form>
      <section className="cx-card">
        <h2>What the team did</h2>
        {data.log.length ? <ul className="cx-list">{data.log.map((row) => <li key={row.id}><div><strong>{DID[row.action] || row.action}{row.target ? `: ${row.target}` : ''}</strong><small>{[row.detail, row.actor, formatDate(row.at, true)].filter(Boolean).join(', ')}</small></div></li>)}</ul> : <EmptyState title="Nothing yet">Ended streams, blocks and rule changes are listed here with who did it.</EmptyState>}
      </section>
    </div>
  );
}

function StreamDrawer({ id, editable, refresh, onClose, onEnd, onBlock }: { id: string; editable: boolean; refresh: unknown; onClose: () => void; onEnd: (s: Stream) => void; onBlock: (uid: string, name: string) => void }) {
  const [stream, setStream] = useState<(Stream & { messages: Message[] }) | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    apiRequest<{ stream: Stream & { messages: Message[] } }>(`admin/live/streams/${id}`).then((d) => { if (alive) setStream(d.stream); }).catch((e) => { if (alive) setError(errorText(e, 'Could not load the stream.')); });
    return () => { alive = false; };
  }, [id, refresh]);
  const remove = async (message: Message) => {
    try { await apiRequest(`admin/live/streams/${id}/messages/${message.id}/delete`, post({})); setStream((d) => d && { ...d, messages: d.messages.filter((m) => m.id !== message.id) }); }
    catch (e) { setError(errorText(e, 'Could not delete the message.')); }
  };
  return (
    <Drawer title={stream?.title || 'Stream'} subtitle={stream ? by(stream) : undefined} onClose={onClose} width={620}>
      <div className="cx-stack">
        <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
        {!stream ? (error ? null : <SkeletonRows rows={4} columns={2} />) : <>
          <section className="cx-card">
            <dl className="cx-kv">
              <div><dt>Now</dt><dd>{stream.is_live ? <Pill tone="bad">Live, {count(stream.viewers)} watching</Pill> : <Pill>{stream.ended_by_hash ? 'Ended by Hash' : 'Ended'}</Pill>}</dd></div>
              <div><dt>Started</dt><dd>{formatDate(stream.started_at, true)}</dd></div>
              {stream.hidden ? <div><dt>In the app</dt><dd><Pill tone="warn">Removed</Pill></dd></div> : null}
            </dl>
            <div className="cx-form-actions">
              {stream.youtube_url ? <a className="cx-button" href={stream.youtube_url} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} /> Watch on YouTube</a> : null}
              {editable && stream.host_uid && !stream.host_blocked ? <button className="cx-button danger-ghost" onClick={() => onBlock(stream.host_uid, stream.host_name)}>Block streamer</button> : null}
              {editable && stream.is_live ? <button className="cx-button danger" onClick={() => onEnd(stream)}>End stream</button> : null}
            </div>
          </section>
          <section className="cx-card">
            <h2>Chat</h2>
            {stream.messages.length ? <ul className="cx-list">{stream.messages.map((m) => <li key={m.id}><div><strong>{m.sender_name || 'Gamer'}</strong><p>{m.text}</p><small>{formatDate(m.at, true)}</small></div>{editable ? <button className="cx-button small ghost" onClick={() => void remove(m)}>Delete</button> : null}</li>)}</ul> : <EmptyState title="No messages" />}
          </section>
        </>}
      </div>
    </Drawer>
  );
}

function AskDrawer({ ask, onClose, onDone }: { ask: Ask; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setError('');
    try { await apiRequest(`admin/live/${ask.path}`, post({ reason: reason.trim() })); onDone(); }
    catch (e) { setError(errorText(e, 'That did not work.')); setBusy(false); }
  };
  return (
    <Drawer title={ask.title} onClose={onClose} width={460}>
      <form className="cx-stack" onSubmit={submit}>
        <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
        <p>{ask.text}</p>
        <label className="cx-field">Reason, only the Hash team sees it<textarea required autoFocus minLength={3} maxLength={200} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: showing someone else's broadcast" /></label>
        <div className="cx-form-actions"><button type="button" className="cx-button ghost" onClick={onClose}>Keep it</button><button className="cx-button danger" disabled={busy || reason.trim().length < 3}>{busy ? 'One moment…' : ask.button}</button></div>
      </form>
    </Drawer>
  );
}
