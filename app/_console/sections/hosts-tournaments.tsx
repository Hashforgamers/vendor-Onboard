'use client';

/* Every tournament on Hash, run by a host or by a cafe: find one, see its teams and prizes, hide or cancel it. */

import { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { apiRequest } from '../lib';
import { Drawer, EmptyState, Notice, Pager, Pill, SearchField, Segmented, SkeletonRows, errorText, formatDate, useDebounced, useMember } from '../ui';
import { rupees } from './hosts-checks';

export type Prizes = { prizes_due: number; prizes_overdue: number };
export type PrizeFilter = '' | 'due' | 'overdue';
type Status = 'published' | 'ongoing' | 'completed' | 'canceled';
export type Tournament = Prizes & { id: string; organizer_id: number | null; organizer_name?: string | null; vendor_id?: number | null; cafe_name?: string | null; title: string; game: string; status: Status | 'draft';
  start_at: string; end_at: string; visibility: boolean; registration_fee: number; prize_pool: number; capacity_team: number | null; entries_count: number; disputes: number };
type Entry = { id: string; team_name: string; status: string; payment_status: string | null; payment_reference: string | null; contact_name: string | null; contact_phone: string | null; contact_email: string | null; checked_in: boolean; players: string[]; created_at: string | null };
type Winner = { rank: number; team_name: string; prize: { amount: number; label: string } | null; paid_at: string | null; reference: string | null; confirmed_at: string | null };
type Detail = Tournament & { description: string | null; rules: string | null; venue_type: string | null; venue: string | null; registration_deadline: string | null; cancel_reason: string | null; entries: Entry[]; winners: Winner[] };
type Page = { tournaments: Tournament[]; counts: Record<Status, number>; page: number; pages: number; total: number; per_page: number };

export const WEBSITE = (process.env.NEXT_PUBLIC_WEBSITE_URL || 'https://hashforgamers.com').replace(/\/$/, '');
const GAME_NAMES: Record<string, string> = { valorant: 'Valorant', cs2: 'Counter-Strike 2', bgmi: 'BGMI', freefire: 'Free Fire', fc26: 'EA FC 26', fc25: 'EA FC 25', tekken8: 'Tekken 8', dota2: 'Dota 2', gta5: 'GTA V', custom: 'Other game' };
export const gameName = (slug: string) => GAME_NAMES[slug] || slug;
const STATUS: Record<Tournament['status'], { label: string; tone: string }> = { draft: { label: 'Draft', tone: 'neutral' }, published: { label: 'Coming up', tone: 'accent' }, ongoing: { label: 'Live', tone: 'good' }, completed: { label: 'Finished', tone: 'neutral' }, canceled: { label: 'Canceled', tone: 'bad' } };
const OPEN: Array<Tournament['status']> = ['published', 'ongoing'];
const words = (value: string | null) => (value || '').replaceAll('_', ' ');

export function PrizePill({ due, overdue }: { due: number; overdue: number }) {
  if (overdue) return <Pill tone="bad">{overdue} overdue</Pill>;
  return due ? <Pill tone="warn">{due} to pay</Pill> : <small className="cx-muted">None due</small>;
}
export const TournamentStatus = ({ t }: { t: Tournament }) => <span><Pill tone={STATUS[t.status].tone}>{STATUS[t.status].label}</Pill>{t.visibility || t.status === 'draft' ? null : <> <Pill tone="warn">Hidden</Pill></>}</span>;
export const TournamentNeeds = ({ t }: { t: Tournament }) => <span>{t.disputes ? <><Pill tone="warn">{t.disputes} dispute{t.disputes > 1 ? 's' : ''}</Pill> </> : null}{t.prizes_due || !t.disputes ? <PrizePill due={t.prizes_due} overdue={t.prizes_overdue} /> : null}</span>;

export function AllTournaments({ initialPrize, version, onOpen }: { initialPrize: PrizeFilter; version: number; onOpen: (id: string) => void }) {
  const [status, setStatus] = useState<Status | 'all'>('all');
  const [runBy, setRunBy] = useState(''); const [prize, setPrize] = useState<PrizeFilter>(initialPrize);
  const [search, setSearch] = useState(''); const query = useDebounced(search.trim());
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Page | null>(null);
  const [loading, setLoading] = useState(true); const [error, setError] = useState('');
  const latest = useRef(0);

  const load = useCallback(async () => {
    const turn = ++latest.current;
    setLoading(true); setError('');
    const params = new URLSearchParams({ page: String(page) });
    for (const [key, value] of [['status', status === 'all' ? '' : status], ['run_by', runBy], ['prize', prize], ['q', query]]) if (value) params.set(key, value);
    try { const next = (await apiRequest<{ data: Page }>(`admin/organizers/tournaments?${params}`)).data; if (turn === latest.current) setData(next); }
    catch (e) { if (turn === latest.current) { setData(null); setError(errorText(e, 'Could not load the tournaments.')); } }
    finally { if (turn === latest.current) setLoading(false); }
  }, [page, status, runBy, prize, query]);
  useEffect(() => { void load(); }, [load, version]);
  const show = (change: () => void) => { change(); setPage(1); };

  return (
    <div className="cx-stack">
      <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
      <div className="cx-toolbar">
        <Segmented label="Tournament status" value={status} onChange={(id) => show(() => setStatus(id))} options={[{ id: 'all' as const, label: 'All', count: data ? Object.values(data.counts).reduce((n, c) => n + c, 0) : undefined },
          ...(['published', 'ongoing', 'completed', 'canceled'] as const).map((id) => ({ id, label: STATUS[id].label, count: data?.counts[id] }))]} />
        <div className="cx-toolbar-right">
          <SearchField value={search} onChange={(v) => show(() => setSearch(v))} placeholder="Tournament, game, host or cafe" />
          <select className="cx-select" aria-label="Run by" value={runBy} onChange={(e) => show(() => setRunBy(e.target.value))}><option value="">Hosts and cafes</option><option value="host">Run by hosts</option><option value="cafe">Run by cafes</option></select>
          <select className="cx-select" aria-label="Prizes" value={prize} onChange={(e) => show(() => setPrize(e.target.value as PrizeFilter))}><option value="">Any prizes</option><option value="due">Prizes to pay</option><option value="overdue">Prizes overdue</option></select>
        </div>
      </div>
      <section className="cx-card flush">
        <div className="cx-table" aria-busy={loading}>
          <div className="cx-tr head cols-host-events"><span>Tournament</span><span>Status</span><span>Run by</span><span>Teams</span><span>Prize</span><span>Needs</span></div>
          {!data ? (error ? null : <SkeletonRows rows={6} columns={6} />) : data.tournaments.map((t) => (
            <button type="button" className="cx-tr cols-host-events" key={t.id} onClick={() => onOpen(t.id)}>
              <span className="cx-cell-main"><strong>{t.title}</strong><small>{gameName(t.game)} · {formatDate(t.start_at, true)}</small></span>
              <TournamentStatus t={t} />
              <span className="cx-cell-main"><strong>{t.organizer_id ? t.organizer_name : t.cafe_name}</strong><small>{t.organizer_id ? 'Host' : 'Cafe'}</small></span>
              <span>{t.entries_count}{t.capacity_team ? ` / ${t.capacity_team}` : ''}</span>
              <span>{t.prize_pool ? rupees(t.prize_pool) : '—'}</span>
              <TournamentNeeds t={t} />
            </button>))}
          {data && !data.tournaments.length ? <EmptyState title={query || runBy || prize || status !== 'all' ? 'No tournaments match' : 'No tournaments yet'}>{query || runBy || prize || status !== 'all' ? 'Try another name or filter.' : 'Published tournaments of hosts and cafes appear here.'}</EmptyState> : null}
        </div>
        <Pager pagination={data ? { page: data.page, per_page: data.per_page, total: data.total, total_pages: data.pages } : null} onPage={setPage} loading={loading} />
      </section>
    </div>
  );
}

export function TournamentDrawer({ id, onClose, onChanged, onHost, onCafe }: { id: string; onClose: () => void; onChanged: () => void; onHost: (id: number) => void; onCafe: (id: number) => void }) {
  const { can } = useMember();
  const [t, setDetail] = useState<Detail | null>(null);
  const [canceling, setCanceling] = useState(false); const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const load = useCallback(async () => setDetail((await apiRequest<{ data: Detail }>(`admin/organizers/tournaments/${id}`)).data), [id]);
  useEffect(() => { load().catch((e) => setError(errorText(e, 'Could not load this tournament.'))); }, [load]);

  const run = async (path: string, body: unknown, done: string) => {
    setBusy(true); setError(''); setNotice('');
    try { await apiRequest(`admin/organizers/tournaments/${id}/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); await load(); onChanged(); setNotice(done); setCanceling(false); }
    catch (e) { setError(errorText(e, 'That did not work.')); } finally { setBusy(false); }
  };
  const runner = t?.organizer_id ? 'host' : 'cafe';

  return (
    <Drawer title={t?.title || 'Tournament'} subtitle={t ? <>{gameName(t.game)} · {formatDate(t.start_at, true)} · <TournamentStatus t={t} /></> : undefined} onClose={onClose}
      actions={t && t.visibility && t.status !== 'draft' ? <a className="cx-button small ghost" href={`${WEBSITE}/cup/${t.id}`} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} /> Website</a> : undefined}>
      <div className="cx-stack">
        <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
        <Notice tone="good" onClose={() => setNotice('')}>{notice}</Notice>
        {!t ? (error ? null : <SkeletonRows rows={5} columns={3} />) : <>
          <section className="cx-card">
            <dl className="cx-kv">
              <div><dt>Run by</dt><dd>{t.organizer_id ? <button className="cx-inline-link" onClick={() => onHost(t.organizer_id!)}>{t.organizer_name || `Host #${t.organizer_id}`}</button> : t.vendor_id ? <button className="cx-inline-link" onClick={() => onCafe(t.vendor_id!)}>{t.cafe_name || `Cafe #${t.vendor_id}`}</button> : '—'}, {runner}</dd></div>
              <div><dt>Ends</dt><dd>{formatDate(t.end_at, true)}</dd></div>
              <div><dt>Entries close</dt><dd>{formatDate(t.registration_deadline, true)}</dd></div>
              <div><dt>Where</dt><dd>{t.venue || (t.venue_type ? words(t.venue_type) : '—')}</dd></div>
              <div><dt>Entry fee</dt><dd>{t.registration_fee ? rupees(t.registration_fee) : 'Free'}</dd></div>
              <div><dt>Prizes</dt><dd>{t.prize_pool ? rupees(t.prize_pool) : '—'}</dd></div>
              {t.cancel_reason ? <div><dt>Why canceled</dt><dd>{t.cancel_reason}</dd></div> : null}
            </dl>
            {can('cafes.write') && !canceling ? <div className="cx-form-actions">
              <button className="cx-button" disabled={busy} onClick={() => void run('visibility', { visible: !t.visibility }, t.visibility ? `Hidden from the website and app. The ${runner} can show it again, so tell them why.` : 'Visible again.')}>{t.visibility ? 'Hide' : 'Show again'}</button>
              {OPEN.includes(t.status) ? <button className="cx-button danger-ghost" disabled={busy} onClick={() => setCanceling(true)}>Cancel tournament</button> : null}
            </div> : null}
            {canceling ? <>
              <label className="cx-field">Reason. Every team gets it in a notification, and this cannot be undone.<input autoFocus value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} /></label>
              <div className="cx-form-actions"><button className="cx-button ghost" onClick={() => setCanceling(false)}>Keep it</button><button className="cx-button danger" disabled={busy || !reason.trim()} onClick={() => void run('cancel', { reason: reason.trim() }, 'Tournament canceled. The teams are told.')}>Cancel tournament</button></div>
            </> : null}
          </section>

          {t.winners.length ? <section className="cx-card">
            <div className="cx-card-head"><h2>Results and prizes</h2></div>
            <ul className="cx-list">{t.winners.map((w) => <li key={w.rank}><div><strong>{w.rank}. {w.team_name}</strong><small>{w.prize ? [w.prize.amount ? rupees(w.prize.amount) : '', w.prize.label].filter(Boolean).join(' + ') : 'No prize'}{w.reference ? ` · ${w.reference}` : ''}</small></div>
              {/* Cafes hand prizes over at the counter and do not record it. */}
              {!w.prize || !t.organizer_id ? null : w.confirmed_at ? <Pill tone="good">Team got it</Pill> : w.paid_at ? <Pill tone="good">Paid {formatDate(w.paid_at)}</Pill> : <Pill tone={t.prizes_overdue ? 'bad' : 'warn'}>Not paid</Pill>}</li>)}</ul>
          </section> : null}

          <section className="cx-card">
            <div className="cx-card-head"><h2>Teams ({t.entries.length})</h2></div>
            {t.entries.length ? <ul className="cx-list">{t.entries.map((e) => <li key={e.id}><div><strong>{e.team_name}</strong>
              <small>{[e.contact_name, e.contact_phone, e.contact_email].filter(Boolean).join(' · ') || 'No contact'}</small>
              {e.players.length ? <small>{e.players.join(', ')}</small> : null}</div>
              <small>{[e.checked_in ? 'checked in' : words(e.status), t.registration_fee ? words(e.payment_status) : '', e.payment_reference].filter(Boolean).join(' · ')}</small></li>)}</ul> : <p className="cx-muted">No teams yet.</p>}
          </section>

          {t.description || t.rules ? <section className="cx-card">
            {t.description ? <><div className="cx-card-head"><h2>About</h2></div><p style={{ whiteSpace: 'pre-wrap' }}>{t.description}</p></> : null}
            {t.rules ? <><div className="cx-card-head"><h2>Rules</h2></div><p style={{ whiteSpace: 'pre-wrap' }}>{t.rules}</p></> : null}
          </section> : null}
        </>}
      </div>
    </Drawer>
  );
}
