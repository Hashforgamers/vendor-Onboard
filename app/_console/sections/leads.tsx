'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlarmClock, BarChart3, CalendarClock, Columns3, IndianRupee, Inbox, List, MessageCircle, Phone, RefreshCcw, Rows3, Target, TrendingUp, UserRound, UsersRound,
} from 'lucide-react';
import { apiRequest, classNames } from '../lib';
import type { SectionProps } from '../shell';
import {
  EmptyState, Notice, PageHeader, Pager, SearchField, Segmented, SkeletonRows, errorText, initials, relativeTime, useDebounced, useMember,
} from '../ui';
import LeadDrawer, { FollowUpBadge, StagePill, TemperatureDot } from './lead-drawer';
import { CafeTags } from './cafe-tags';
import {
  EmailTemplate, LOST_REASONS, Lead, LeadList, LeadStats, OPEN_STAGES, Owner, STAGES, Stage, formatPhone, json, leadName, isClosed, isWon, percent,
  paidText, stageMeta, stepProgress, telHref, waHref, whatsappTemplates,
} from './leads-shared';

type View = 'pipeline' | 'table' | 'followups' | 'insights';
type TableStage = 'open' | 'all' | Stage;
type Due = '' | 'overdue' | 'today' | 'upcoming' | 'none';

const RANGES = [
  { id: '', label: 'Any time' },
  { id: '7', label: 'Last 7 days' },
  { id: '30', label: 'Last 30 days' },
  { id: '90', label: 'Last 90 days' },
];
const VIEWS: Array<{ id: View; label: string; icon: React.ComponentType<{ size?: number }> }> = [
  { id: 'pipeline', label: 'Pipeline', icon: Columns3 },
  { id: 'table', label: 'Table', icon: Rows3 },
  { id: 'followups', label: 'Follow-ups', icon: AlarmClock },
  { id: 'insights', label: 'Insights', icon: BarChart3 },
];
const VIEW_KEY = 'hash.console.leads.view';
const isView = (value: unknown): value is View => VIEWS.some((v) => v.id === value);

/** View from `#leads?view=…` (or the shell's `?tab=…`), then the last one used, then Pipeline. */
function initialView(tab: string | null | undefined): View {
  if (typeof window === 'undefined') return 'pipeline';
  const fromHash = new URLSearchParams(window.location.hash.split('?')[1] || '').get('view');
  if (isView(fromHash)) return fromHash;
  if (isView(tab)) return tab;
  try {
    const saved = window.localStorage.getItem(VIEW_KEY);
    if (isView(saved)) return saved;
  } catch { /* storage blocked */ }
  return 'pipeline';
}

/** Keep `view=` in the hash without firing hashchange (the shell would re-route). */
function rememberView(view: View) {
  try { window.localStorage.setItem(VIEW_KEY, view); } catch { /* storage blocked */ }
  const [path, query = ''] = window.location.hash.replace(/^#/, '').split('?');
  if (!path.startsWith('leads')) return;
  const params = new URLSearchParams(query);
  params.delete('tab');
  params.set('view', view);
  const next = `#${path}?${params}`;
  if (window.location.hash !== next) window.history.replaceState(window.history.state, '', next);
}

const BOARD_LIMIT = 200;
const CLOSED_COLUMN_CARDS = 12;

function istDaysAgo(days: number) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() - days * 86_400_000));
}

/** Small change marker for the KPI strip: "↑9", "↓2" or nothing. */
function delta(current: number, previous: number) {
  const diff = current - previous;
  if (!diff) return null;
  return { text: `${diff > 0 ? '↑' : '↓'}${Math.abs(diff).toLocaleString('en-IN')}`, up: diff > 0 };
}

function KpiItem({ icon: Icon, label, value, delta: change, note, tone, title, onClick }: {
  icon: React.ComponentType<{ size?: number }>; label: string; value: number | string | undefined; delta?: { text: string; up: boolean } | null;
  note?: string | null; tone?: 'warn' | 'bad'; title?: string; onClick?: () => void;
}) {
  return (
    <button type="button" className={classNames('lx-kpi', tone)} onClick={onClick} title={title}>
      <Icon size={14} />
      <span>{label}</span>
      {value === undefined ? <i className="cx-skeleton lx-kpi-skeleton" /> : <strong>{typeof value === 'number' ? value.toLocaleString('en-IN') : value}</strong>}
      {change ? <small className={change.up ? 'up' : 'down'}>{change.text}</small> : null}
      {note ? <small className="note">{note}</small> : null}
    </button>
  );
}

function trend(current: number, previous: number, unit: string) {
  if (!previous && !current) return `None last ${unit}`;
  if (!previous) return `Up from 0 last ${unit}`;
  const change = Math.round(((current - previous) / previous) * 100);
  return `${change >= 0 ? '+' : ''}${change}% vs last ${unit}`;
}

/* ---------- insights ---------- */

function StageFunnel({ stats, onPick }: { stats: LeadStats | null; onPick: (stage: Stage) => void }) {
  if (!stats) return <div className="lx-chart-skeleton cx-skeleton" />;
  const rows = stats.by_stage;
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <ul className="lx-bars">
      {rows.map((row) => {
        const meta = stageMeta(row.stage);
        return (
          <li key={row.stage}>
            <button type="button" onClick={() => onPick(row.stage)} title={meta.hint}>
              <span className="lx-bar-label"><i className={`lx-dot lx-${meta.tone}`} />{meta.label}</span>
              <span className="lx-bar"><b className={`lx-${meta.tone}`} style={{ width: `${Math.max(row.count ? 3 : 0, (row.count / max) * 100)}%` }} /></span>
              <strong>{row.count.toLocaleString('en-IN')}</strong>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function FormDropoff({ stats, onPick }: { stats: LeadStats | null; onPick: (step: number) => void }) {
  if (!stats) return <div className="lx-chart-skeleton cx-skeleton" />;
  const first = Math.max(1, stats.by_step[0]?.reached || 0);
  return (
    <ul className="lx-steps">
      {stats.by_step.map((row) => (
        <li key={row.step}>
          <button type="button" onClick={() => onPick(row.step)} title={`${row.dropped} stopped at ${row.label}`}>
            <span className="lx-bar-label"><em>{row.step + 1}</em>{row.label}</span>
            <span className="lx-bar stacked">
              <b style={{ width: `${(row.reached / first) * 100}%` }} />
            </span>
            <strong>{row.reached.toLocaleString('en-IN')}</strong>
            <small className={row.dropped ? 'lx-drop' : ''}>{row.dropped ? `−${row.dropped}` : '0'}</small>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Sources({ stats, onPick }: { stats: LeadStats | null; onPick: (source: string) => void }) {
  if (!stats) return <div className="lx-chart-skeleton cx-skeleton" />;
  if (!stats.by_source.length) return <p className="lx-muted">No leads yet.</p>;
  return (
    <table className="lx-mini-table">
      <thead><tr><th>Source</th><th>Leads</th><th>Converted</th><th>Rate</th><th>Paid</th></tr></thead>
      <tbody>
        {stats.by_source.slice(0, 12).map((row) => (
          <tr key={row.source} onClick={() => onPick(row.source)}>
            <td>{row.source === '(direct)' ? 'Direct' : row.source}</td>
            <td>{row.total}</td>
            <td>{row.converted}</td>
            <td><span className="lx-rate"><b><i style={{ width: `${row.rate * 100}%` }} /></b>{percent(row.rate)}</span></td>
            <td>{row.paid ?? 0}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function TrendChart({ stats }: { stats: LeadStats | null }) {
  if (!stats) return <div className="lx-chart-skeleton cx-skeleton" />;
  if (!stats.trend.length) return <p className="lx-muted">No leads yet.</p>;
  const max = Math.max(1, ...stats.trend.map((t) => t.new));
  return (
    <div className="lx-trend" aria-label="New and converted leads per week, last 12 weeks">
      {stats.trend.map((t) => (
        <div key={t.week} title={`Week of ${t.week}: ${t.new} new, ${t.converted} converted`}>
          <span className="lx-trend-bars">
            <b style={{ height: `${(t.new / max) * 100}%` }}>{t.new ? <em>{t.new}</em> : null}</b>
            <i style={{ height: `${(t.converted / max) * 100}%` }} />
          </span>
          <small>{new Date(`${t.week}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</small>
        </div>
      ))}
    </div>
  );
}

function OwnerTable({ stats, owners, onPick }: { stats: LeadStats; owners: Owner[]; onPick: (email: string) => void }) {
  return (
    <table className="lx-mini-table">
      <thead><tr><th>Owner</th><th>Open</th><th>Due</th><th>Converted</th><th>Paid</th></tr></thead>
      <tbody>
        {stats.by_owner.map((row) => (
          <tr key={row.owner_email} onClick={() => onPick(row.owner_email)}>
            <td>{owners.find((o) => o.email === row.owner_email)?.name || row.owner_name || row.owner_email}</td>
            <td>{row.open}</td>
            <td className={row.due ? 'lx-warn-text' : ''}>{row.due}</td>
            <td>{row.converted}</td>
            <td>{row.paid ?? 0}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/* ---------- pipeline board ---------- */

function OwnerAvatar({ lead, owners }: { lead: Lead; owners: Owner[] }) {
  if (!lead.owner_email) return <span className="lx-owner none" title="Unassigned"><UserRound size={12} /></span>;
  const name = owners.find((o) => o.email === lead.owner_email)?.name || lead.owner_name || lead.owner_email;
  return <span className="lx-owner" title={`Owner: ${name}`}>{initials(name)}</span>;
}

function LeadCard({ lead, owners, onOpen, onWhatsApp, draggable, onDragStart }: {
  lead: Lead; owners: Owner[]; onOpen: () => void; onWhatsApp: (lead: Lead) => void; draggable: boolean; onDragStart: (event: React.DragEvent) => void;
}) {
  const progress = stepProgress(lead);
  const closed = isClosed(lead.stage);
  return (
    <article className={classNames('lx-card', lead.priority === 'high' && 'high')} draggable={draggable} onDragStart={onDragStart}
      onClick={onOpen} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(); }} tabIndex={0} aria-label={`Open ${leadName(lead)}`}>
      <header>
        <strong>{leadName(lead)}</strong>
        <TemperatureDot lead={lead} />
      </header>
      <small>{[lead.cafe_name, lead.city].filter(Boolean).join(' · ') || formatPhone(lead.phone) || lead.email}</small>
      {lead.stage === 'lost' && lead.lost_reason ? <p className="lx-card-note">{lead.lost_reason}</p> : null}
      {isWon(lead.stage) && (lead.converted_cafe_name || lead.converted_vendor_id) ? <p className="lx-card-note good">{lead.converted_cafe_name || `Cafe #${lead.converted_vendor_id}`}</p> : null}
      {lead.stage === 'paid' ? <p className="lx-card-note paid">{paidText(lead)}</p> : null}
      <CafeTags stage={lead.stage === 'paid' ? 'paid' : 'onboarded'} usage={lead.usage} />
      <div className="lx-card-progress" title={`Form: ${progress.label}`}>
        {Array.from({ length: progress.total }).map((_, i) => <i key={i} className={i < progress.reached ? 'on' : ''} />)}
        <span>{progress.label}</span>
      </div>
      <footer>
        {!closed ? <FollowUpBadge at={lead.next_follow_up_at} compact /> : <span className="lx-muted">{relativeTime(lead.stage_changed_at || lead.updated_at)}</span>}
        <span className="lx-card-actions" onClick={(e) => e.stopPropagation()}>
          {lead.phone ? <a className="lx-icon" href={telHref(lead.phone)} aria-label={`Call ${leadName(lead)}`} title="Call"><Phone size={13} /></a> : null}
          {lead.phone ? <button type="button" className="lx-icon wa" aria-label={`WhatsApp ${leadName(lead)}`} title="WhatsApp" onClick={() => onWhatsApp(lead)}><MessageCircle size={13} /></button> : null}
          <OwnerAvatar lead={lead} owners={owners} />
        </span>
      </footer>
    </article>
  );
}

function Board({ leads, owners, canWrite, onOpen, onMove, onWhatsApp, truncated, mobileStage, onMobileStage }: {
  leads: Lead[]; owners: Owner[]; canWrite: boolean; onOpen: (lead: Lead) => void; onMove: (lead: Lead, stage: Stage) => void;
  onWhatsApp: (lead: Lead) => void; truncated: boolean; mobileStage: Stage; onMobileStage: (stage: Stage) => void;
}) {
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<Stage | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const grouped = useMemo(() => {
    const map = Object.fromEntries(STAGES.map((s) => [s.id, [] as Lead[]])) as Record<Stage, Lead[]>;
    leads.forEach((lead) => map[lead.stage]?.push(lead));
    // Open columns: due follow-ups first, then hottest.
    OPEN_STAGES.forEach((stage) => map[stage].sort((a, b) => {
      const ad = a.next_follow_up_at ? new Date(a.next_follow_up_at).getTime() : Infinity;
      const bd = b.next_follow_up_at ? new Date(b.next_follow_up_at).getTime() : Infinity;
      return ad - bd || b.score - a.score;
    }));
    return map;
  }, [leads]);

  return (
    <div className="lx-board-wrap">
      {truncated ? <p className="lx-muted lx-board-note">Showing the {BOARD_LIMIT} most recent leads. Search or filter to narrow down.</p> : null}
      {/* Phones: pick one stage, see its leads as a list. */}
      <div className="lx-stage-picker" role="tablist" aria-label="Stage">
        {STAGES.map((stage) => (
          <button key={stage.id} type="button" role="tab" aria-selected={mobileStage === stage.id} className={classNames(`lx-${stage.tone}`, mobileStage === stage.id && 'active')}
            onClick={() => onMobileStage(stage.id)}>
            <i className="lx-dot" />{stage.label}<em>{grouped[stage.id].length}</em>
          </button>
        ))}
      </div>
      <div className="lx-board">
        {STAGES.map((stage) => {
          const cards = grouped[stage.id];
          const closed = isClosed(stage.id);
          const visible = closed && !expanded[stage.id] ? cards.slice(0, CLOSED_COLUMN_CARDS) : cards;
          return (
            <section key={stage.id} className={classNames('lx-column', `lx-${stage.tone}`, over === stage.id && 'over', closed && 'closed', mobileStage === stage.id && 'mobile-active')}
              onDragOver={(e) => { if (dragging !== null && canWrite) { e.preventDefault(); setOver(stage.id); } }}
              onDragLeave={() => setOver((current) => (current === stage.id ? null : current))}
              onDrop={(e) => {
                e.preventDefault(); setOver(null);
                const lead = leads.find((l) => l.id === dragging);
                setDragging(null);
                if (lead && lead.stage !== stage.id) onMove(lead, stage.id);
              }}>
              <header title={stage.hint}>
                <span><i className={`lx-dot lx-${stage.tone}`} />{stage.label}</span>
                <em>{cards.length}</em>
              </header>
              <div className="lx-column-body">
                {visible.map((lead) => (
                  <LeadCard key={lead.id} lead={lead} owners={owners} onOpen={() => onOpen(lead)} onWhatsApp={onWhatsApp} draggable={canWrite}
                    onDragStart={(e) => { setDragging(lead.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(lead.id)); }} />
                ))}
                {!cards.length ? <p className="lx-column-empty">{canWrite ? 'Drop a lead here' : 'No leads'}</p> : null}
                {visible.length < cards.length ? <button type="button" className="cx-link lx-more" onClick={() => setExpanded({ ...expanded, [stage.id]: true })}>Show {cards.length - visible.length} more</button> : null}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- table ---------- */

function LeadTable({ leads, owners, onOpen }: { leads: Lead[]; owners: Owner[]; onOpen: (lead: Lead) => void }) {
  return (
    <div className="cx-table lx-table">
      <div className="cx-tr head lx-cols"><span>Lead</span><span>Contact</span><span>Stage</span><span>Form</span><span>Owner</span><span>Next follow-up</span><span>Last activity</span></div>
      {leads.map((lead) => {
        const progress = stepProgress(lead);
        const owner = lead.owner_email ? owners.find((o) => o.email === lead.owner_email)?.name || lead.owner_name || lead.owner_email : '';
        return (
          <button key={lead.id} type="button" className="cx-tr lx-cols" onClick={() => onOpen(lead)}>
            <span className="cx-cell-main with-avatar">
              <i className={classNames('cx-avatar square', lead.priority === 'high' && 'lx-high')}>{initials(leadName(lead))}</i>
              <span><strong>{leadName(lead)}</strong><small>{[lead.cafe_name, lead.city].filter(Boolean).join(' · ') || '—'}</small></span>
            </span>
            <span className="cx-cell-main"><strong className="lx-mono">{formatPhone(lead.phone) || '—'}</strong><small>{lead.email || '—'}</small></span>
            <span className="lx-stage-cell"><StagePill stage={lead.stage} /><TemperatureDot lead={lead} /></span>
            <span className="cx-progress-cell" title={progress.label}><b className={progress.reached >= progress.total ? 'done' : ''}><i style={{ width: `${(progress.reached / progress.total) * 100}%` }} /></b>{progress.reached}/{progress.total}</span>
            <span className="cx-cell-main"><strong className={owner ? '' : 'lx-muted'}>{owner || 'Unassigned'}</strong></span>
            <span>{isClosed(lead.stage) ? <span className="lx-muted">—</span> : <FollowUpBadge at={lead.next_follow_up_at} />}</span>
            <span className="cx-cell-main"><strong>{relativeTime(lead.last_activity_at || lead.updated_at)}</strong><small>{lead.utm_source || 'Direct'}</small></span>
          </button>
        );
      })}
    </div>
  );
}

/* ---------- follow-ups ---------- */

function FollowupList({ title, tone, leads, owners, onOpen, onWhatsApp, onSnooze, canWrite, empty }: {
  title: string; tone: string; leads: Lead[] | null; owners: Owner[]; onOpen: (lead: Lead) => void; onWhatsApp: (lead: Lead) => void;
  onSnooze: (lead: Lead, days: number) => void; canWrite: boolean; empty: string;
}) {
  return (
    <section className="cx-card flush lx-followups">
      <header className="cx-card-head padded"><h2><span className={`lx-dot lx-${tone}`} />{title}{leads ? <em className="lx-count">{leads.length}</em> : null}</h2></header>
      {leads === null ? <SkeletonRows rows={3} columns={3} /> : leads.length ? (
        <ul>
          {leads.map((lead) => (
            <li key={lead.id}>
              <button type="button" className="lx-fu-main" onClick={() => onOpen(lead)}>
                <i className="cx-avatar square">{initials(leadName(lead))}</i>
                <span>
                  <strong>{leadName(lead)} <StagePill stage={lead.stage} /></strong>
                  <small>{[lead.cafe_name, lead.city, formatPhone(lead.phone)].filter(Boolean).join(' · ')}</small>
                </span>
              </button>
              <FollowUpBadge at={lead.next_follow_up_at} />
              <OwnerAvatar lead={lead} owners={owners} />
              <span className="lx-fu-actions">
                {lead.phone ? <a className="cx-button small" href={telHref(lead.phone)}><Phone size={13} /> Call</a> : null}
                {lead.phone ? <button type="button" className="cx-button small" onClick={() => onWhatsApp(lead)}><MessageCircle size={13} /> WhatsApp</button> : null}
                {canWrite ? <button type="button" className="cx-button small ghost" onClick={() => onSnooze(lead, 1)} title="Move the follow-up to tomorrow 11 AM">Tomorrow</button> : null}
              </span>
            </li>
          ))}
        </ul>
      ) : <EmptyState title={empty} />}
    </section>
  );
}

/* ---------- lost dialog (drag to Lost) ---------- */

function LostDialog({ lead, onCancel, onConfirm }: { lead: Lead; onCancel: () => void; onConfirm: (reason: string) => void }) {
  const [reason, setReason] = useState('');
  return (
    <div className="cx-drawer-backdrop center" onClick={onCancel}>
      <form className="cx-modal" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); if (reason.trim()) onConfirm(reason.trim()); }}>
        <h2>Mark {leadName(lead)} lost?</h2>
        <p>Pick a reason. It shows on the lead and in reports.</p>
        <div className="lx-chip-row">{LOST_REASONS.map((r) => <button key={r} type="button" className={classNames('lx-chip', reason === r && 'active')} onClick={() => setReason(r)}>{r}</button>)}</div>
        <input className="cx-input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Or type a reason" maxLength={200} autoFocus />
        <div className="cx-form-actions">
          <button type="button" className="cx-button ghost" onClick={onCancel}>Cancel</button>
          <button className="cx-button danger" disabled={!reason.trim()}>Mark lost</button>
        </div>
      </form>
    </div>
  );
}

/* ---------- section ---------- */

export default function LeadsSection({ navigate, tab }: SectionProps) {
  const { member, can } = useMember();
  const canWrite = can('cafes.write');
  const [view, setView] = useState<View>(() => initialView(tab));
  const [mobileStage, setMobileStage] = useState<Stage>('new');
  const [search, setSearch] = useState('');
  const [owner, setOwner] = useState('');
  const [source, setSource] = useState('');
  const [range, setRange] = useState('');
  const [tableStage, setTableStage] = useState<TableStage>('open');
  const [step, setStep] = useState<number | null>(null);
  const [due, setDue] = useState<Due>('');
  const [page, setPage] = useState(1);
  const [stats, setStats] = useState<LeadStats | null>(null);
  const [list, setList] = useState<LeadList | null>(null);
  const [dueLeads, setDueLeads] = useState<Lead[] | null>(null);
  const [upcoming, setUpcoming] = useState<Lead[] | null>(null);
  const [owners, setOwners] = useState<Owner[]>([]);
  const [templates, setTemplates] = useState<EmailTemplate[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [losing, setLosing] = useState<Lead | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [setupNeeded, setSetupNeeded] = useState('');
  const [notice, setNotice] = useState('');
  const debounced = useDebounced(search.trim(), 300);
  const request = useRef(0);

  const common = useMemo(() => {
    const params = new URLSearchParams();
    if (owner) params.set('owner', owner);
    if (source) params.set('source', source);
    if (range) params.set('date_from', istDaysAgo(Number(range)));
    return params;
  }, [owner, source, range]);

  useEffect(() => { rememberView(view); }, [view]);
  useEffect(() => {
    // A link or back/forward to `#leads?view=…` while the page is open.
    const sync = () => {
      const next = new URLSearchParams(window.location.hash.split('?')[1] || '').get('view');
      if (isView(next)) setView(next);
    };
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  useEffect(() => { setPage(1); }, [view, debounced, owner, source, range, tableStage, step, due]);

  const handleError = (e: unknown, fallback: string) => {
    const code = (e as { code?: string })?.code;
    if (code === 'migration_required') setSetupNeeded(errorText(e, fallback));
    else setError(errorText(e, fallback));
  };

  const loadStats = useCallback(async () => {
    try {
      const data = await apiRequest<LeadStats>(`admin/onboarding-leads/stats?${common}`);
      setStats(data);
      setSetupNeeded('');
    } catch (e) { handleError(e, 'Could not load lead stats.'); }
  }, [common]);

  const loadList = useCallback(async () => {
    const id = ++request.current;
    setLoading(true);
    const params = new URLSearchParams(common);
    if (debounced) params.set('search', debounced);
    if (step !== null) params.set('step', String(step));
    try {
      if (view === 'followups') {
        const dueParams = new URLSearchParams(params); dueParams.set('due', 'due'); dueParams.set('sort', 'follow_up'); dueParams.set('per_page', '100');
        const nextParams = new URLSearchParams(params); nextParams.set('due', 'upcoming'); nextParams.set('sort', 'follow_up'); nextParams.set('per_page', '30');
        const [a, b] = await Promise.all([
          apiRequest<LeadList>(`admin/onboarding-leads?${dueParams}`),
          apiRequest<LeadList>(`admin/onboarding-leads?${nextParams}`),
        ]);
        if (id === request.current) { setDueLeads(a.leads); setUpcoming(b.leads); setList(a); }
      } else if (view === 'pipeline') {
        params.set('per_page', String(BOARD_LIMIT));
        const data = await apiRequest<LeadList>(`admin/onboarding-leads?${params}`);
        if (id === request.current) setList(data);
      } else if (view === 'table') {
        if (tableStage !== 'all') params.set('stage', tableStage);
        if (due) params.set('due', due);
        params.set('page', String(page)); params.set('per_page', '25');
        params.set('sort', due ? 'follow_up' : 'recent');
        const data = await apiRequest<LeadList>(`admin/onboarding-leads?${params}`);
        if (id === request.current) setList(data);
      }
      if (id === request.current) setSetupNeeded('');
    } catch (e) {
      if (id === request.current) { setList(null); setDueLeads([]); setUpcoming([]); handleError(e, 'Could not load leads.'); }
    } finally { if (id === request.current) setLoading(false); }
  }, [common, debounced, step, view, tableStage, due, page]);

  useEffect(() => { void loadStats(); }, [loadStats]);
  useEffect(() => { void loadList(); }, [loadList]);
  useEffect(() => {
    apiRequest<{ owners: Owner[] }>('admin/onboarding-leads/owners').then((d) => setOwners(d.owners)).catch(() => undefined);
    apiRequest<{ templates: EmailTemplate[] }>('admin/onboarding-leads/email-templates').then((d) => setTemplates(d.templates)).catch(() => undefined);
  }, []);

  const refresh = () => { void loadStats(); void loadList(); };

  const replaceLead = (next: Lead) => {
    setList((current) => current && { ...current, leads: current.leads.map((l) => (l.id === next.id ? { ...l, ...next } : l)) });
    setDueLeads((current) => current?.map((l) => (l.id === next.id ? { ...l, ...next } : l)) || current);
    setUpcoming((current) => current?.map((l) => (l.id === next.id ? { ...l, ...next } : l)) || current);
  };

  const patchLead = async (lead: Lead, body: Record<string, unknown>, message: string) => {
    const before = lead;
    if (body.stage) replaceLead({ ...lead, stage: body.stage as Stage });
    try {
      const data = await apiRequest<{ lead: Lead }>(`admin/onboarding-leads/${lead.id}`, json(body, 'PATCH'));
      replaceLead(data.lead);
      setNotice(message);
      void loadStats();
    } catch (e) {
      replaceLead(before);
      setError(errorText(e, 'Could not update the lead.'));
    }
  };

  const moveLead = (lead: Lead, stage: Stage) => {
    if (stage === 'lost') { setLosing(lead); return; }
    void patchLead(lead, { stage }, `${leadName(lead)} moved to ${stageMeta(stage).label}.`);
  };

  const openWhatsApp = (lead: Lead) => {
    const text = whatsappTemplates(lead, member?.name?.split(' ')[0] || '')[0].text;
    window.open(waHref(lead.phone, text), '_blank', 'noopener');
    if (canWrite) {
      apiRequest<{ lead: Lead }>(`admin/onboarding-leads/${lead.id}/activities`, json({ type: 'whatsapp', outcome: 'sent', body: text }))
        .then((d) => { replaceLead(d.lead); void loadStats(); }).catch(() => undefined);
    }
  };

  const snooze = (lead: Lead, days: number) => {
    const day = istDaysAgo(-days);
    void patchLead(lead, { next_follow_up_at: `${day}T11:00` }, `Follow-up for ${leadName(lead)} moved.`).then(() => void loadList());
  };

  const k = stats?.kpis;
  const sources = stats?.by_source.map((s) => s.source) || [];
  const filtersActive = Boolean(debounced || owner || source || range || step !== null);
  const leads = list?.leads || [];

  const switchView = (next: View) => { setView(next); window.scrollTo({ top: 0 }); };
  const openTable = (stage: TableStage) => { setTableStage(stage); switchView('table'); };
  const stageCounts = list?.stage_counts;

  return (
    <div className="cx-stack lx-page">
      <PageHeader
        eyebrow="Cafes"
        title="Onboarding leads"
        description="Cafe owners who started the self-onboarding form. Call, WhatsApp or email them, set follow-ups, get them onboarded and on to their first paid plan."
        actions={<button className="cx-button ghost small" onClick={refresh} disabled={loading}><RefreshCcw size={14} className={loading ? 'spin' : ''} /> Refresh</button>}
      />

      {setupNeeded ? <Notice tone="warn">{setupNeeded}</Notice> : null}
      <Notice tone="good" onClose={() => setNotice('')}>{notice}</Notice>
      <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>

      <div className="lx-kpis" aria-label="Lead numbers">
        <KpiItem icon={Inbox} label="New this week" value={k?.new_this_week} delta={k ? delta(k.new_this_week, k.new_last_week) : null}
          title={k ? trend(k.new_this_week, k.new_last_week, 'week') : undefined} onClick={() => openTable('new')} />
        <KpiItem icon={AlarmClock} label="Follow-ups due" value={k?.follow_ups_due} tone={k?.overdue ? 'bad' : k?.follow_ups_due ? 'warn' : undefined}
          note={k?.overdue ? `${k.overdue} overdue` : null} title={k ? `${k.unassigned} open leads unassigned` : undefined} onClick={() => switchView('followups')} />
        <KpiItem icon={Target} label="Conversion" value={k ? percent(k.conversion_rate, 1) : undefined}
          title={k ? `${k.converted} of ${k.total} leads${k.median_days_to_convert !== null ? ` · ${k.median_days_to_convert}d median to convert` : ''}` : undefined}
          onClick={() => switchView('insights')} />
        <KpiItem icon={TrendingUp} label="Converted this month" value={k?.converted_this_month} delta={k ? delta(k.converted_this_month, k.converted_last_month) : null}
          title={k ? trend(k.converted_this_month, k.converted_last_month, 'month') : undefined} onClick={() => openTable('converted')} />
        <KpiItem icon={IndianRupee} label="Paid this month" value={k ? k.paid_this_month ?? 0 : undefined} delta={k ? delta(k.paid_this_month ?? 0, k.paid_last_month ?? 0) : null}
          title={k ? `${k.paid ?? 0} of ${k.converted} converted cafes have paid for a plan (${percent(k.paid_rate ?? 0)})` : undefined} onClick={() => openTable('paid')} />
        <KpiItem icon={UserRound} label="Unassigned" value={k?.unassigned} onClick={() => { setOwner('unassigned'); openTable('open'); }} />
      </div>

      <div className="lx-bar-sticky">
        <div className="lx-tabs" role="tablist" aria-label="Leads view">
          {VIEWS.map((v) => {
            const count = v.id === 'followups' ? k?.follow_ups_due : undefined;
            return (
              <button key={v.id} type="button" role="tab" aria-selected={view === v.id} className={view === v.id ? 'active' : ''} onClick={() => switchView(v.id)}>
                <v.icon size={14} />{v.label}{count !== undefined ? <em className={count ? 'due' : ''}>{count}</em> : null}
              </button>
            );
          })}
        </div>
        <div className="lx-filters">
          <SearchField value={search} onChange={setSearch} placeholder="Name, phone, email or cafe" />
          <select className="cx-select" aria-label="Owner" value={owner} onChange={(e) => setOwner(e.target.value)}>
            <option value="">All owners</option>
            {member?.email ? <option value="me">My leads</option> : null}
            <option value="unassigned">Unassigned</option>
            {owners.map((o) => <option key={o.id} value={o.email}>{o.name}</option>)}
          </select>
          <select className="cx-select" aria-label="Source" value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">All sources</option>
            {[...new Set([...sources, ...(source ? [source] : [])])].map((s) => <option key={s} value={s}>{s === '(direct)' ? 'Direct' : s}</option>)}
          </select>
          <select className="cx-select" aria-label="Created" value={range} onChange={(e) => setRange(e.target.value)}>
            {RANGES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
          </select>
          {step !== null ? <span className="cx-chip">Stopped at: {stats?.by_step[step]?.label || `Step ${step + 1}`}<button type="button" aria-label="Clear step filter" onClick={() => setStep(null)}>×</button></span> : null}
          {filtersActive ? <button type="button" className="cx-link lx-clear" onClick={() => { setSearch(''); setOwner(''); setSource(''); setRange(''); setStep(null); }}>Clear</button> : null}
        </div>
      </div>

      {view === 'pipeline' ? (
        list === null && loading ? <section className="cx-card flush"><SkeletonRows rows={4} columns={5} /></section>
          : leads.length || filtersActive ? (
            <Board leads={leads} owners={owners} canWrite={canWrite} onOpen={(lead) => setSelected(lead.id)} onMove={moveLead} onWhatsApp={openWhatsApp}
              truncated={(list?.total || 0) > leads.length} mobileStage={mobileStage} onMobileStage={setMobileStage} />
          ) : <section className="cx-card"><EmptyState title="No onboarding leads yet">Leads appear here as soon as a cafe owner types their name, email or phone in the onboarding form.</EmptyState></section>
      ) : null}

      {view === 'table' ? (
        <section className="cx-card flush lx-table-card">
          <div className="lx-table-filters">
            <Segmented<TableStage> label="Stage" value={tableStage} onChange={setTableStage} options={[
              { id: 'open', label: 'All open', count: stageCounts ? OPEN_STAGES.reduce((sum, s) => sum + (stageCounts[s] || 0), 0) : undefined },
              ...STAGES.map((s) => ({ id: s.id as TableStage, label: s.label, count: stageCounts?.[s.id] })),
              { id: 'all', label: 'All', count: stageCounts ? Object.values(stageCounts).reduce((a, b) => a + b, 0) : undefined },
            ]} />
            <div className="cx-chips">
              {([['', 'Any follow-up'], ['overdue', `Overdue${list ? ` · ${list.due_counts.overdue}` : ''}`], ['today', `Today${list ? ` · ${list.due_counts.today}` : ''}`], ['upcoming', 'Upcoming'], ['none', 'Not set']] as Array<[Due, string]>).map(([id, label]) => (
                <button key={id || 'any'} type="button" className={due === id ? 'active' : ''} onClick={() => setDue(id)}>{label}</button>
              ))}
            </div>
          </div>
          <div className="lx-table-scroll">
            {list === null ? <SkeletonRows rows={8} columns={6} /> : leads.length ? <LeadTable leads={leads} owners={owners} onOpen={(lead) => setSelected(lead.id)} />
              : <EmptyState title="No leads match">Try another stage or clear the filters.</EmptyState>}
          </div>
          <Pager pagination={list ? { page: list.page, per_page: list.per_page, total: list.total, total_pages: list.pages } : null} onPage={setPage} loading={loading} />
        </section>
      ) : null}

      {view === 'followups' ? (
        <div className="lx-followup-grid">
          <FollowupList title="Due now" tone="bad" leads={dueLeads} owners={owners} canWrite={canWrite} onOpen={(lead) => setSelected(lead.id)} onWhatsApp={openWhatsApp} onSnooze={snooze}
            empty="Nothing due. Nice work." />
          <FollowupList title="Coming up" tone="accent" leads={upcoming} owners={owners} canWrite={canWrite} onOpen={(lead) => setSelected(lead.id)} onWhatsApp={openWhatsApp} onSnooze={snooze}
            empty="No upcoming follow-ups. Open a lead and set one." />
          <p className="lx-muted lx-hint"><CalendarClock size={13} /> Follow-ups are due until midnight India time. Converted, paid and lost leads drop off this list.</p>
        </div>
      ) : null}

      {view === 'insights' ? (
        <div className="lx-insights">
          <section className="cx-card">
            <div className="cx-card-head"><div><h2><Columns3 size={15} /> Pipeline by stage</h2><p>Leads in each stage. Click a stage to open it in the table.</p></div></div>
            <StageFunnel stats={stats} onPick={(stage) => openTable(stage)} />
          </section>
          <section className="cx-card">
            <div className="cx-card-head"><div><h2><TrendingUp size={15} /> New and converted per week</h2><p>Last 12 weeks · <span className="lx-key new" /> new <span className="lx-key won" /> converted</p></div></div>
            <TrendChart stats={stats} />
          </section>
          <section className="cx-card">
            <div className="cx-card-head"><div><h2><List size={15} /> Form drop-off</h2><p>How many reached each step, and how many stopped there. Click a step to see those leads.</p></div></div>
            <FormDropoff stats={stats} onPick={(s) => { setStep(s); openTable('open'); }} />
          </section>
          <section className="cx-card">
            <div className="cx-card-head"><div><h2><UsersRound size={15} /> Sources</h2><p>Where leads come from and how they convert. Click a source to filter.</p></div></div>
            <Sources stats={stats} onPick={(s) => { setSource(s); switchView('pipeline'); }} />
          </section>
          {stats?.by_owner.length ? (
            <section className="cx-card lx-span">
              <div className="cx-card-head"><div><h2><UserRound size={15} /> Team</h2><p>Open leads, follow-ups due and conversions per owner</p></div></div>
              <OwnerTable stats={stats} owners={owners} onPick={(email) => { setOwner(email); switchView('pipeline'); }} />
            </section>
          ) : null}
        </div>
      ) : null}

      {selected !== null ? (
        <LeadDrawer leadId={selected} owners={owners} templates={templates} onClose={() => { setSelected(null); void loadStats(); }}
          onChanged={(lead) => replaceLead(lead)} onOpenCafe={(vendorId) => navigate('cafes', { vendorId })} />
      ) : null}
      {losing ? (
        <LostDialog lead={losing} onCancel={() => setLosing(null)} onConfirm={(reason) => {
          const lead = losing; setLosing(null);
          void patchLead(lead, { stage: 'lost', lost_reason: reason }, `${leadName(lead)} marked lost.`);
        }} />
      ) : null}
    </div>
  );
}
