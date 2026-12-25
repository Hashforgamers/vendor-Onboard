'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlarmClock, ArrowRight, BadgeCheck, Check, ClipboardCheck, FileWarning, MailCheck, Plus, RefreshCcw, Sparkles, Store, Trophy, UserRound } from 'lucide-react';
import { apiRequest, cafeLabel, classNames, registeredName, statusTone } from '../lib';
import { marketplaceRequest } from '../marketplace-api';
import type { SectionProps } from '../shell';
import { EmptyState, Notice, Pill, StatCard, errorText, formatDate, relativeTime, useMember } from '../ui';
import { waitingForHash, type HostWork, type MarketWork, type RefundWork } from './overview-lib';

type Summary = {
  cafes: { total: number; active: number; live: number; hidden: number; onboarding: number; paused: number; rejected: number; new_7d: number; live_this_month: number };
  documents: { cafes_to_review: number; documents_to_review: number; cafes_awaiting_reupload: number };
  followups: { open: number; overdue: number; due_today: number; done_7d: number };
  leads: { open: number; new_7d: number; submitted: number };
  emails: { sent_7d: number; failed_7d: number };
  recent_cafes: Array<{ vendor_id: number; cafe_name: string; display_name?: string | null; owner_name: string; created_at: string; status: string; documents_total: number; documents_verified: number }>;
  generated_at: string;
};
type Followup = { id: number; title: string; kind: string; due_at: string; cafe_name?: string | null; display_name?: string | null; vendor_id?: number | null; channel: string };
type QueueRow = { vendor_id: number; cafe_name: string; display_name?: string | null; owner_name: string; documents_to_review: number; documents_total: number; documents_verified: number; oldest_upload?: string | null };

function greeting() {
  const hour = Number(new Intl.DateTimeFormat('en-IN', { hour: 'numeric', hour12: false, timeZone: 'Asia/Kolkata' }).format(new Date()));
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
}

export default function OverviewSection({ navigate }: SectionProps) {
  const { member, can } = useMember();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [followups, setFollowups] = useState<Followup[] | null>(null);
  const [queue, setQueue] = useState<QueueRow[] | null>(null);
  const [hosts, setHosts] = useState<HostWork | null>(null);
  const [refunds, setRefunds] = useState<RefundWork | null>(null);
  const [market, setMarket] = useState<MarketWork | null>(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    setError('');
    // Small requests in parallel; each card fills in as soon as its data lands.
    await Promise.all([
      apiRequest<Summary>('admin/console/summary').then(setSummary).catch((e) => setError(errorText(e, 'Overview unavailable.'))),
      apiRequest<{ followups: Followup[] }>('admin/followups?status=open&per_page=6').then((d) => setFollowups(d.followups)).catch(() => setFollowups([])),
      apiRequest<{ cafes: QueueRow[] }>('admin/verification/queue?per_page=5').then((d) => setQueue(d.cafes)).catch(() => setQueue([])),
      // The card stays out until the tournament host API is live.
      apiRequest<{ data: HostWork }>('admin/organizers?status=submitted').then((d) => setHosts(d.data)).catch(() => setHosts(null)),
      apiRequest<RefundWork>('admin/booking-refunds').then(setRefunds).catch(() => setRefunds(null)),
      marketplaceRequest<MarketWork>('orders?view=todo').then(setMarket).catch(() => setMarket(null)),
    ]);
    setRefreshing(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const complete = async (id: number) => {
    setFollowups((rows) => rows?.filter((row) => row.id !== id) || rows);
    try {
      await apiRequest(`admin/followups/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'done' }) });
    } catch (e) { setError(errorText(e, 'Could not complete the follow-up.')); void load(); }
  };

  const s = summary;
  const waiting = waitingForHash(hosts, refunds, market);
  const funnel = s ? [
    { label: 'Leads in progress', value: s.leads.open, action: () => navigate('leads') },
    { label: 'Registered, not live', value: s.cafes.onboarding, action: () => navigate('cafes', { tab: 'onboarding' }) },
    { label: 'Documents to review', value: s.documents.cafes_to_review, action: () => navigate('approval') },
    { label: 'Live in app', value: s.cafes.live, action: () => navigate('cafes', { tab: 'live' }) },
  ] : [];
  const funnelMax = Math.max(1, ...funnel.map((f) => f.value));
  const today = new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' }).format(new Date());

  return (
    <div className="cx-stack">
      <header className="cx-hero">
        <h1>{greeting()}, {member?.name.split(' ')[0]} <small>{today}</small></h1>
        <div className="cx-header-actions">
          <button className="cx-button ghost" onClick={() => void load()} disabled={refreshing}><RefreshCcw size={15} className={refreshing ? 'spin' : ''} /> Refresh</button>
          {can('cafes.write') ? <button className="cx-button" onClick={() => navigate('approval')}><ClipboardCheck size={15} /> Review documents</button> : null}
          {can('cafes.write') ? <button className="cx-button primary" onClick={() => navigate('cafes', { tab: 'new' })}><Plus size={15} /> Onboard cafe</button> : null}
        </div>
      </header>

      <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>

      <div className="cx-stat-grid six">
        <StatCard label="Live in app" icon={Store} tone="good" loading={!s} value={s?.cafes.live.toLocaleString('en-IN')} hint={s ? `${s.cafes.hidden} active but hidden` : null} onClick={() => navigate('cafes', { tab: 'live' })} />
        <StatCard label="In onboarding" icon={Sparkles} tone="accent" loading={!s} value={s?.cafes.onboarding.toLocaleString('en-IN')} hint={s ? `${s.cafes.new_7d} registered this week` : null} onClick={() => navigate('cafes', { tab: 'onboarding' })} />
        <StatCard label="Documents to review" icon={ClipboardCheck} tone={s?.documents.documents_to_review ? 'warn' : 'neutral'} loading={!s} value={s?.documents.documents_to_review.toLocaleString('en-IN')} hint={s ? `${s.documents.cafes_to_review} cafes waiting` : null} onClick={() => navigate('approval')} />
        <StatCard label="Awaiting re-upload" icon={FileWarning} tone={s?.documents.cafes_awaiting_reupload ? 'bad' : 'neutral'} loading={!s} value={s?.documents.cafes_awaiting_reupload.toLocaleString('en-IN')} hint="cafes with rejected documents" onClick={() => navigate('approval', { tab: 'awaiting_reupload' })} />
        <StatCard label="Follow-ups due" icon={AlarmClock} tone={s?.followups.overdue ? 'bad' : s?.followups.due_today ? 'warn' : 'neutral'} loading={!s} value={s ? (s.followups.overdue + s.followups.due_today).toLocaleString('en-IN') : null} hint={s ? `${s.followups.overdue} overdue · ${s.followups.open} open` : null} onClick={() => navigate('followups')} />
        <StatCard label="Open leads" icon={UserRound} loading={!s} value={s?.leads.open.toLocaleString('en-IN')} hint={s ? `${s.leads.new_7d} new this week` : null} onClick={() => navigate('leads')} />
        {hosts ? <StatCard label="Hosts to verify" icon={Trophy} tone={hosts.prizes_overdue ? 'bad' : hosts.counts.submitted ? 'warn' : 'neutral'} value={hosts.counts.submitted} hint={hosts.prizes_overdue ? `${hosts.prizes_overdue} tournament prizes overdue` : 'tournament hosts waiting'} onClick={() => navigate('hosts', { tab: 'submitted' })} /> : null}
      </div>

      {waiting.length ? <section className="cx-card">
        <div className="cx-card-head"><div><h2>Waiting for Hash</h2></div></div>
        <div className="overview-waiting">{waiting.map((w) => (
          <button type="button" key={w.label} onClick={() => navigate(w.page, w.tab ? { tab: w.tab } : undefined)}><b className={w.urgent ? 'bad' : ''}>{w.count.toLocaleString('en-IN')}</b><span>{w.label}{w.amount ? <small>{w.amount}</small> : null}</span><ArrowRight size={14} /></button>))}</div>
      </section> : null}

      <section className="cx-card">
        <div className="cx-card-head"><div><h2>Onboarding pipeline</h2></div></div>
        <div className="cx-funnel">
          {s ? funnel.map((stage, index) => (
            <button type="button" key={stage.label} className="cx-funnel-stage" onClick={stage.action}>
              <span>{String(index + 1).padStart(2, '0')}</span>
              <strong>{stage.value.toLocaleString('en-IN')}</strong>
              <small>{stage.label}</small>
              <b><i style={{ width: `${Math.max(4, (stage.value / funnelMax) * 100)}%` }} /></b>
            </button>
          )) : Array.from({ length: 4 }).map((_, i) => <div key={i} className="cx-funnel-stage"><span className="cx-skeleton" style={{ height: 60 }} /></div>)}
        </div>
      </section>

      <div className="cx-grid two">
        <section className="cx-card">
          <div className="cx-card-head">
            <div><h2>Follow-ups</h2></div>
            <button className="cx-link" onClick={() => navigate('followups')}>All follow-ups <ArrowRight size={14} /></button>
          </div>
          {followups === null ? <div className="cx-list-skeleton" /> : followups.length ? (
            <ul className="cx-list">
              {followups.map((f) => {
                const overdue = new Date(f.due_at).getTime() < Date.now();
                return (
                  <li key={f.id}>
                    <div>
                      <strong>{f.title}</strong>
                      <small>{f.cafe_name ? <button className="cx-inline-link" onClick={() => f.vendor_id && navigate('cafes', { vendorId: f.vendor_id })}>{cafeLabel(f)}</button> : 'No cafe'} · {f.kind} · {f.channel}</small>
                    </div>
                    <Pill tone={overdue ? 'bad' : 'warn'}>{overdue ? `Overdue ${relativeTime(f.due_at).replace('ago', '').trim()}` : `Due ${relativeTime(f.due_at)}`}</Pill>
                    {can('cafes.write') ? <button className="cx-icon-button" title="Mark done" aria-label={`Mark ${f.title} done`} onClick={() => void complete(f.id)}><Check size={15} /></button> : null}
                  </li>
                );
              })}
            </ul>
          ) : <EmptyState title="Nothing to chase">Follow-ups you create, and the ones opened when you request documents, show up here.</EmptyState>}
        </section>

        <section className="cx-card">
          <div className="cx-card-head">
            <div><h2>Verification queue</h2></div>
            <button className="cx-link" onClick={() => navigate('approval')}>Open queue <ArrowRight size={14} /></button>
          </div>
          {queue === null ? <div className="cx-list-skeleton" /> : queue.length ? (
            <ul className="cx-list">
              {queue.map((row) => (
                <li key={row.vendor_id}>
                  <div><strong>{cafeLabel(row)}</strong><small>{registeredName(row) ? `${registeredName(row)} · ` : ''}{row.owner_name || 'Owner not set'} · uploaded {relativeTime(row.oldest_upload)}</small></div>
                  <Pill tone="warn">{row.documents_to_review} to review</Pill>
                  <button className="cx-button small" onClick={() => navigate('approval', { vendorId: row.vendor_id })}>Review</button>
                </li>
              ))}
            </ul>
          ) : <EmptyState title="All caught up">No documents are waiting for review.</EmptyState>}
        </section>
      </div>

      <div className="cx-grid two-one">
        <section className="cx-card">
          <div className="cx-card-head">
            <div><h2>Recently registered</h2></div>
            <button className="cx-link" onClick={() => navigate('cafes', { tab: 'all' })}>All cafes <ArrowRight size={14} /></button>
          </div>
          <div className="cx-table">
            <div className="cx-tr head cols-recent"><span>Cafe</span><span>Registered</span><span>Documents</span><span>Status</span></div>
            {(s?.recent_cafes || []).map((cafe) => (
              <button type="button" className="cx-tr cols-recent" key={cafe.vendor_id} onClick={() => navigate('cafes', { vendorId: cafe.vendor_id })}>
                <span className="cx-cell-main"><strong>{cafeLabel(cafe)}</strong><small>#{cafe.vendor_id}{registeredName(cafe) ? ` · ${registeredName(cafe)}` : ''} · {cafe.owner_name || '—'}</small></span>
                <span>{formatDate(cafe.created_at)}</span>
                <span className="cx-progress-cell"><b><i style={{ width: `${cafe.documents_total ? (cafe.documents_verified / cafe.documents_total) * 100 : 0}%` }} /></b>{cafe.documents_verified}/{cafe.documents_total}</span>
                <span><Pill tone={statusTone(cafe.status)}>{cafe.status.replaceAll('_', ' ')}</Pill></span>
              </button>
            ))}
            {s && !s.recent_cafes.length ? <EmptyState title="No cafes yet" /> : null}
          </div>
        </section>
        <section className="cx-card">
          <div className="cx-card-head"><div><h2>Health</h2></div></div>
          <dl className="cx-kv">
            <div><dt><MailCheck size={15} /> Emails sent</dt><dd>{s?.emails.sent_7d ?? '—'}</dd></div>
            <div><dt><FileWarning size={15} /> Emails failed</dt><dd className={classNames(s?.emails.failed_7d ? 'bad' : '')}>{s?.emails.failed_7d ?? '—'}</dd></div>
            <div><dt><BadgeCheck size={15} /> Follow-ups closed</dt><dd>{s?.followups.done_7d ?? '—'}</dd></div>
            <div><dt><Store size={15} /> Active, hidden from app</dt><dd>{s?.cafes.hidden ?? '—'}</dd></div>
            <div><dt><Store size={15} /> Suspended cafes</dt><dd>{s?.cafes.paused ?? '—'}</dd></div>
            <div><dt><Store size={15} /> Total cafes</dt><dd>{s?.cafes.total ?? '—'}</dd></div>
          </dl>
          {s?.emails.failed_7d ? <button className="cx-link" onClick={() => navigate('settings', { tab: 'email-log' })}>See failed emails <ArrowRight size={14} /></button> : null}
          {s ? <small className="cx-muted">Updated {formatDate(s.generated_at, true)}</small> : null}
        </section>
      </div>
    </div>
  );
}
