'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlarmClock, BadgePercent, BarChart3, CalendarClock, Columns3, HeartHandshake, IndianRupee, MessageCircle, Phone, RefreshCcw, Rows3, ShieldAlert,
  Target, TrendingUp, UserRound,
} from 'lucide-react';
import { PlanModel, apiRequest, classNames, normalizePlanModel } from '../lib';
import type { SectionProps } from '../shell';
import { EmptyState, Notice, PageHeader, Pager, SearchField, Segmented, SkeletonRows, errorText, initials, relativeTime, useDebounced, useMember } from '../ui';
import { FollowUpBadge } from './lead-drawer';
import { CafeTags } from './cafe-tags';
import { formatPhone, json, paidText, percent, telHref, waHref } from './leads-shared';
import WinbackDrawer, { ScoreDot, WStagePill } from './winback-drawer';
import {
  LEFT_LABELS, LeftReason, NOT_INTERESTED_REASONS, W_OPEN, W_STAGES, WStage, WTemplate, WinbackCafe, WinbackList, WinbackStats,
  docsText, isBack, isWClosed, leftText, rupees, wStageMeta, whatsappWinback,
} from './winback-shared';

type View = 'pipeline' | 'list' | 'followups' | 'insights';
type ListStage = 'open' | 'all' | WStage;
type Owner = { id: number; name: string; email: string };

const VIEWS: Array<{ id: View; label: string; icon: React.ComponentType<{ size?: number }> }> = [
  { id: 'pipeline', label: 'Pipeline', icon: Columns3 },
  { id: 'list', label: 'List', icon: Rows3 },
  { id: 'followups', label: 'Follow-ups', icon: AlarmClock },
  { id: 'insights', label: 'Insights', icon: BarChart3 },
];
const VIEW_KEY = 'hash.console.winback.view';
const isView = (v: unknown): v is View => VIEWS.some((x) => x.id === v);
const BOARD_LIMIT = 200;
const CLOSED_COLUMN_CARDS = 12;

function initialView(tab: string | null | undefined): View {
  if (typeof window === 'undefined') return 'pipeline';
  const fromHash = new URLSearchParams(window.location.hash.split('?')[1] || '').get('view');
  if (isView(fromHash)) return fromHash;
  if (isView(tab)) return tab;
  try { const saved = window.localStorage.getItem(VIEW_KEY); if (isView(saved)) return saved; } catch { /* storage blocked */ }
  return 'pipeline';
}

function rememberView(view: View) {
  try { window.localStorage.setItem(VIEW_KEY, view); } catch { /* storage blocked */ }
  const [path, query = ''] = window.location.hash.replace(/^#/, '').split('?');
  if (!path.startsWith('winback')) return;
  const params = new URLSearchParams(query);
  params.delete('tab');
  params.set('view', view);
  const next = `#${path}?${params}`;
  if (window.location.hash !== next) window.history.replaceState(window.history.state, '', next);
}

function KpiItem({ icon: Icon, label, value, note, tone, title, onClick }: {
  icon: React.ComponentType<{ size?: number }>; label: string; value: number | string | undefined; note?: string | null; tone?: 'warn' | 'bad'; title?: string; onClick?: () => void;
}) {
  return (
    <button type="button" className={classNames('lx-kpi', tone)} onClick={onClick} title={title}>
      <Icon size={14} />
      <span>{label}</span>
      {value === undefined ? <i className="cx-skeleton lx-kpi-skeleton" /> : <strong>{typeof value === 'number' ? value.toLocaleString('en-IN') : value}</strong>}
      {note ? <small className="note">{note}</small> : null}
    </button>
  );
}

function OwnerAvatar({ cafe, owners }: { cafe: WinbackCafe; owners: Owner[] }) {
  if (!cafe.owner_email) return <span className="lx-owner none" title="Unassigned"><UserRound size={12} /></span>;
  const name = owners.find((o) => o.email === cafe.owner_email)?.name || cafe.assignee_name || cafe.owner_email;
  return <span className="lx-owner" title={`Owner: ${name}`}>{initials(name)}</span>;
}

/* ---------- board ---------- */

function Card({ cafe, owners, onOpen, onWhatsApp, draggable, onDragStart }: {
  cafe: WinbackCafe; owners: Owner[]; onOpen: () => void; onWhatsApp: (cafe: WinbackCafe) => void; draggable: boolean; onDragStart: (e: React.DragEvent) => void;
}) {
  const closed = isWClosed(cafe.stage);
  return (
    <article className={classNames('lx-card', cafe.priority === 'high' && 'high')} draggable={draggable} onDragStart={onDragStart}
      onClick={onOpen} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(); }} tabIndex={0} aria-label={`Open ${cafe.cafe_name}`}>
      <header><strong>{cafe.cafe_name}</strong><ScoreDot cafe={cafe} /></header>
      <small>#{cafe.vendor_id} · {[cafe.owner_name, cafe.city].filter(Boolean).join(' · ')}</small>
      <p className={classNames('lx-card-note', isBack(cafe.stage) && !cafe.hidden_again && (cafe.stage === 'paid' ? 'paid' : 'good'))}>
        {cafe.stage === 'not_interested' && cafe.lost_reason ? cafe.lost_reason
          : isBack(cafe.stage) ? (cafe.hidden_again ? `Hidden again · ${leftText(cafe)}` : cafe.stage === 'paid' ? paidText(cafe) : `Back ${relativeTime(cafe.reactivated_at)}`)
          : `${leftText(cafe)}${cafe.plan_amount ? ` · ${rupees(cafe.plan_amount)}` : ''}`}
      </p>
      {isBack(cafe.stage) ? <CafeTags stage={cafe.stage === 'paid' ? 'paid' : 'onboarded'} usage={cafe.usage} /> : null}
      <div className="wx-card-tags">
        {cafe.churn_reason ? <span>{cafe.churn_reason}</span> : null}
        {cafe.docs_unrecorded ? <span className="warn"><ShieldAlert size={11} /> {cafe.docs_unrecorded} docs unchecked</span> : null}
        {cafe.offer_claimed_at ? <span className="good"><BadgePercent size={11} /> Offer claimed</span> : cafe.offer_sent_at ? <span><BadgePercent size={11} /> Offer sent</span> : null}
      </div>
      <footer>
        {!closed ? <FollowUpBadge at={cafe.next_follow_up_at} compact /> : <span className="lx-muted">{relativeTime(cafe.stage_changed_at)}</span>}
        <span className="lx-card-actions" onClick={(e) => e.stopPropagation()}>
          {cafe.phone ? <a className="lx-icon" href={telHref(cafe.phone)} aria-label={`Call ${cafe.cafe_name}`} title="Call"><Phone size={13} /></a> : null}
          {cafe.phone ? <button type="button" className="lx-icon wa" aria-label={`WhatsApp ${cafe.cafe_name}`} title="WhatsApp" onClick={() => onWhatsApp(cafe)}><MessageCircle size={13} /></button> : null}
          <OwnerAvatar cafe={cafe} owners={owners} />
        </span>
      </footer>
    </article>
  );
}

function Board({ cafes, owners, canWrite, onOpen, onMove, onWhatsApp, mobileStage, onMobileStage }: {
  cafes: WinbackCafe[]; owners: Owner[]; canWrite: boolean; onOpen: (c: WinbackCafe) => void; onMove: (c: WinbackCafe, stage: WStage) => void;
  onWhatsApp: (c: WinbackCafe) => void; mobileStage: WStage; onMobileStage: (s: WStage) => void;
}) {
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<WStage | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const grouped = useMemo(() => {
    const map = Object.fromEntries(W_STAGES.map((s) => [s.id, [] as WinbackCafe[]])) as Record<WStage, WinbackCafe[]>;
    cafes.forEach((c) => map[c.stage]?.push(c));
    W_OPEN.forEach((stage) => map[stage].sort((a, b) => {
      const ad = a.next_follow_up_at ? new Date(a.next_follow_up_at).getTime() : Infinity;
      const bd = b.next_follow_up_at ? new Date(b.next_follow_up_at).getTime() : Infinity;
      return ad - bd || b.score - a.score;
    }));
    return map;
  }, [cafes]);
  return (
    <div className="lx-board-wrap">
      <div className="lx-stage-picker" role="tablist" aria-label="Stage">
        {W_STAGES.map((s) => (
          <button key={s.id} type="button" role="tab" aria-selected={mobileStage === s.id} className={classNames(`lx-${s.tone}`, mobileStage === s.id && 'active')} onClick={() => onMobileStage(s.id)}>
            <i className="lx-dot" />{s.label}<em>{grouped[s.id].length}</em>
          </button>
        ))}
      </div>
      <div className="lx-board">
        {W_STAGES.map((stage) => {
          const cards = grouped[stage.id];
          const closed = isWClosed(stage.id);
          const visible = closed && !expanded[stage.id] ? cards.slice(0, CLOSED_COLUMN_CARDS) : cards;
          return (
            <section key={stage.id} className={classNames('lx-column', `lx-${stage.tone}`, over === stage.id && 'over', closed && 'closed', mobileStage === stage.id && 'mobile-active')}
              onDragOver={(e) => { if (dragging !== null && canWrite) { e.preventDefault(); setOver(stage.id); } }}
              onDragLeave={() => setOver((cur) => (cur === stage.id ? null : cur))}
              onDrop={(e) => {
                e.preventDefault(); setOver(null);
                const cafe = cafes.find((c) => c.vendor_id === dragging);
                setDragging(null);
                if (cafe && cafe.stage !== stage.id) onMove(cafe, stage.id);
              }}>
              <header title={stage.hint}><span><i className={`lx-dot lx-${stage.tone}`} />{stage.label}</span><em>{cards.length}</em></header>
              <p className="wx-col-hint">{stage.hint}</p>
              <div className="lx-column-body">
                {visible.map((c) => (
                  <Card key={c.vendor_id} cafe={c} owners={owners} onOpen={() => onOpen(c)} onWhatsApp={onWhatsApp} draggable={canWrite}
                    onDragStart={(e) => { setDragging(c.vendor_id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(c.vendor_id)); }} />
                ))}
                {!cards.length ? <p className="lx-column-empty">{canWrite ? 'Drop a cafe here' : 'No cafes'}</p> : null}
                {visible.length < cards.length ? <button type="button" className="cx-link lx-more" onClick={() => setExpanded({ ...expanded, [stage.id]: true })}>Show {cards.length - visible.length} more</button> : null}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- list ---------- */

function CafeTable({ cafes, owners, onOpen, selected, onSelect, canWrite }: {
  cafes: WinbackCafe[]; owners: Owner[]; onOpen: (c: WinbackCafe) => void; selected: number[]; onSelect: (ids: number[]) => void; canWrite: boolean;
}) {
  const all = cafes.length > 0 && cafes.every((c) => selected.includes(c.vendor_id));
  return (
    <div className="cx-table lx-table">
      <div className="cx-tr head wx-cols">
        <span>{canWrite ? <input type="checkbox" aria-label="Select all" checked={all} onChange={(e) => onSelect(e.target.checked ? cafes.map((c) => c.vendor_id) : [])} /> : null}</span>
        <span>Cafe</span><span>Contact</span><span>Stage</span><span>Left</span><span>Documents</span><span>Owner</span><span>Next follow-up</span>
      </div>
      {cafes.map((c) => {
        const owner = c.owner_email ? owners.find((o) => o.email === c.owner_email)?.name || c.assignee_name || c.owner_email : '';
        return (
          <div key={c.vendor_id} className="cx-tr wx-cols" role="button" tabIndex={0} onClick={() => onOpen(c)} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(c); }}>
            <span onClick={(e) => e.stopPropagation()}>{canWrite ? <input type="checkbox" aria-label={`Select ${c.cafe_name}`} checked={selected.includes(c.vendor_id)}
              onChange={(e) => onSelect(e.target.checked ? [...selected, c.vendor_id] : selected.filter((x) => x !== c.vendor_id))} /> : null}</span>
            <span className="cx-cell-main with-avatar">
              <i className={classNames('cx-avatar square', c.priority === 'high' && 'lx-high')}>{initials(c.cafe_name)}</i>
              <span><strong>{c.cafe_name}</strong><small>#{c.vendor_id} · {c.city || '—'}</small></span>
            </span>
            <span className="cx-cell-main"><strong>{c.owner_name || '—'}</strong><small className="lx-mono">{formatPhone(c.phone) || c.email || '—'}</small></span>
            <span className="lx-stage-cell"><WStagePill stage={c.stage} /><ScoreDot cafe={c} /></span>
            <span className="cx-cell-main"><strong>{leftText(c)}</strong><small>{c.churn_reason || (c.plan_amount ? `Paid ${rupees(c.plan_amount)}` : 'Reason not set')}</small></span>
            <span className={classNames('wx-docs-cell', c.docs_unrecorded ? 'warn' : c.docs_verified >= 4 ? 'good' : '')}>{docsText(c)}</span>
            <span className="cx-cell-main"><strong className={owner ? '' : 'lx-muted'}>{owner || 'Unassigned'}</strong></span>
            <span>{isWClosed(c.stage) ? <span className="lx-muted">—</span> : <FollowUpBadge at={c.next_follow_up_at} />}</span>
          </div>
        );
      })}
    </div>
  );
}

/* ---------- insights ---------- */

function Bars({ rows, onPick }: { rows: Array<{ key: string; label: string; tone?: string; value: number; extra?: string }>; onPick?: (key: string) => void }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="lx-bars">
      {rows.map((r) => (
        <li key={r.key}>
          <button type="button" onClick={() => onPick?.(r.key)}>
            <span className="lx-bar-label">{r.tone ? <i className={`lx-dot lx-${r.tone}`} /> : null}{r.label}</span>
            <span className="lx-bar"><b className={r.tone ? `lx-${r.tone}` : ''} style={{ width: `${Math.max(r.value ? 3 : 0, (r.value / max) * 100)}%` }} /></span>
            <strong>{r.value.toLocaleString('en-IN')}</strong>
            {r.extra ? <small>{r.extra}</small> : null}
          </button>
        </li>
      ))}
    </ul>
  );
}

function Trend({ stats }: { stats: WinbackStats }) {
  const max = Math.max(1, ...stats.trend.map((t) => Math.max(t.touched, t.reactivated)));
  return (
    <div className="lx-trend" aria-label="Cafes contacted for the first time and reactivated per week, last 12 weeks">
      {stats.trend.map((t) => (
        <div key={t.week} title={`Week of ${t.week}: ${t.touched} contacted, ${t.reactivated} reactivated`}>
          <span className="lx-trend-bars">
            <b style={{ height: `${(t.touched / max) * 100}%` }}>{t.touched ? <em>{t.touched}</em> : null}</b>
            <i style={{ height: `${(t.reactivated / max) * 100}%` }} />
          </span>
          <small>{new Date(`${t.week}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</small>
        </div>
      ))}
    </div>
  );
}

/* ---------- not interested dialog (drag) ---------- */

function LostDialog({ cafe, onCancel, onConfirm }: { cafe: WinbackCafe; onCancel: () => void; onConfirm: (reason: string) => void }) {
  const [reason, setReason] = useState('');
  return (
    <div className="cx-drawer-backdrop center" onClick={onCancel}>
      <form className="cx-modal" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); if (reason.trim()) onConfirm(reason.trim()); }}>
        <h2>{cafe.cafe_name} is not interested?</h2>
        <p>Pick a reason. It shows on the cafe and in reports.</p>
        <div className="lx-chip-row">{NOT_INTERESTED_REASONS.map((r) => <button key={r} type="button" className={classNames('lx-chip', reason === r && 'active')} onClick={() => setReason(r)}>{r}</button>)}</div>
        <input className="cx-input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Or type a reason" maxLength={200} autoFocus />
        <div className="cx-form-actions">
          <button type="button" className="cx-button ghost" onClick={onCancel}>Cancel</button>
          <button className="cx-button danger" disabled={!reason.trim()}>Mark not interested</button>
        </div>
      </form>
    </div>
  );
}

/* ---------- section ---------- */

export default function WinbackSection({ navigate, tab, openVendorId }: SectionProps) {
  const { member, can } = useMember();
  const canWrite = can('cafes.write');
  const [view, setView] = useState<View>(() => initialView(tab));
  const [mobileStage, setMobileStage] = useState<WStage>('identified');
  const [search, setSearch] = useState('');
  const [owner, setOwner] = useState('');
  const [left, setLeft] = useState<'' | LeftReason>('');
  const [churn, setChurn] = useState('');
  const [listStage, setListStage] = useState<ListStage>('open');
  const [due, setDue] = useState('');
  const [page, setPage] = useState(1);
  const [stats, setStats] = useState<WinbackStats | null>(null);
  const [list, setList] = useState<WinbackList | null>(null);
  const [dueCafes, setDueCafes] = useState<WinbackCafe[] | null>(null);
  const [upcoming, setUpcoming] = useState<WinbackCafe[] | null>(null);
  const [owners, setOwners] = useState<Owner[]>([]);
  const [templates, setTemplates] = useState<WTemplate[]>([]);
  const [churnReasons, setChurnReasons] = useState<string[]>([]);
  const [plans, setPlans] = useState<PlanModel[]>([]);
  const [selected, setSelected] = useState<number | null>(openVendorId || null);
  const [picked, setPicked] = useState<number[]>([]);
  const [losing, setLosing] = useState<WinbackCafe | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [setupNeeded, setSetupNeeded] = useState('');
  const [notice, setNotice] = useState('');
  const debounced = useDebounced(search.trim(), 300);
  const request = useRef(0);

  const common = useMemo(() => {
    const params = new URLSearchParams();
    if (owner) params.set('owner', owner);
    if (left) params.set('left', left);
    if (churn) params.set('churn_reason', churn);
    if (debounced) params.set('search', debounced);
    return params;
  }, [owner, left, churn, debounced]);

  useEffect(() => { rememberView(view); }, [view]);
  useEffect(() => { setPage(1); setPicked([]); }, [view, common, listStage, due]);

  const handleError = (e: unknown, fallback: string) => {
    if ((e as { code?: string })?.code === 'migration_required') setSetupNeeded(errorText(e, fallback));
    else setError(errorText(e, fallback));
  };

  const loadStats = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (owner) params.set('owner', owner);
      setStats(await apiRequest<WinbackStats>(`admin/winback/stats?${params}`));
      setSetupNeeded('');
    } catch (e) { handleError(e, 'Could not load win-back numbers.'); }
  }, [owner]);

  const loadList = useCallback(async () => {
    const id = ++request.current;
    setLoading(true);
    const params = new URLSearchParams(common);
    try {
      if (view === 'followups') {
        const a = new URLSearchParams(params); a.set('due', 'due'); a.set('sort', 'follow_up'); a.set('per_page', '100');
        const b = new URLSearchParams(params); b.set('due', 'upcoming'); b.set('sort', 'follow_up'); b.set('per_page', '30');
        const [x, y] = await Promise.all([apiRequest<WinbackList>(`admin/winback?${a}`), apiRequest<WinbackList>(`admin/winback?${b}`)]);
        if (id === request.current) { setDueCafes(x.cafes); setUpcoming(y.cafes); setList(x); }
      } else if (view === 'pipeline') {
        params.set('per_page', String(BOARD_LIMIT));
        const data = await apiRequest<WinbackList>(`admin/winback?${params}`);
        if (id === request.current) setList(data);
      } else if (view === 'list') {
        if (listStage !== 'all') params.set('stage', listStage);
        if (due) params.set('due', due);
        params.set('page', String(page)); params.set('per_page', '50'); params.set('sort', due ? 'follow_up' : 'priority');
        const data = await apiRequest<WinbackList>(`admin/winback?${params}`);
        if (id === request.current) setList(data);
      }
      if (id === request.current) setSetupNeeded('');
    } catch (e) {
      if (id === request.current) { setList(null); setDueCafes([]); setUpcoming([]); handleError(e, 'Could not load cafes.'); }
    } finally { if (id === request.current) setLoading(false); }
  }, [common, view, listStage, due, page]);

  useEffect(() => { void loadStats(); }, [loadStats]);
  useEffect(() => { void loadList(); }, [loadList]);
  useEffect(() => {
    apiRequest<{ owners: Owner[] }>('admin/onboarding-leads/owners').then((d) => setOwners(d.owners)).catch(() => undefined);
    apiRequest<{ templates: WTemplate[]; churn_reasons: string[] }>('admin/winback/email-templates')
      .then((d) => { setTemplates(d.templates); setChurnReasons(d.churn_reasons || []); }).catch(() => undefined);
    apiRequest<{ models?: PlanModel[] }>('admin/subscription-models').then((d) => setPlans((d.models || []).map(normalizePlanModel))).catch(() => undefined);
  }, []);

  const refresh = () => { void loadStats(); void loadList(); };
  const replace = (next: WinbackCafe) => {
    const swap = (c: WinbackCafe) => (c.vendor_id === next.vendor_id ? { ...c, ...next } : c);
    setList((cur) => cur && { ...cur, cafes: cur.cafes.map(swap) });
    setDueCafes((cur) => cur?.map(swap) || cur);
    setUpcoming((cur) => cur?.map(swap) || cur);
  };
  const patchCafe = async (cafe: WinbackCafe, body: Record<string, unknown>, message: string) => {
    if (body.stage) replace({ ...cafe, stage: body.stage as WStage });
    try {
      replace((await apiRequest<{ cafe: WinbackCafe }>(`admin/winback/${cafe.vendor_id}`, json(body, 'PATCH'))).cafe);
      setNotice(message); void loadStats();
    } catch (e) { replace(cafe); setError(errorText(e, 'Could not update the cafe.')); }
  };
  const move = (cafe: WinbackCafe, stage: WStage) => {
    if (stage === 'not_interested') { setLosing(cafe); return; }
    void patchCafe(cafe, { stage }, `${cafe.cafe_name} moved to ${wStageMeta(stage).label}.`);
  };
  const openWhatsApp = (cafe: WinbackCafe) => {
    const text = whatsappWinback(cafe, member?.name?.split(' ')[0] || '')[0].text;
    window.open(waHref(cafe.phone, text), '_blank', 'noopener');
    if (canWrite) {
      apiRequest<{ cafe: WinbackCafe }>(`admin/winback/${cafe.vendor_id}/activities`, json({ type: 'whatsapp', outcome: 'sent', body: text }))
        .then((d) => { replace(d.cafe); void loadStats(); }).catch(() => undefined);
    }
  };
  const bulk = async (body: Record<string, unknown>, message: string) => {
    try {
      await apiRequest('admin/winback/bulk', json({ vendor_ids: picked, ...body }));
      setNotice(message); setPicked([]); refresh();
    } catch (e) { setError(errorText(e, 'Could not update the cafes.')); }
  };
  const snooze = (cafe: WinbackCafe) => {
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + 86_400_000));
    void patchCafe(cafe, { next_follow_up_at: `${day}T11:00` }, `Follow-up for ${cafe.cafe_name} moved to tomorrow.`).then(() => void loadList());
  };

  const k = stats?.kpis;
  const cafes = list?.cafes || [];
  const filtersActive = Boolean(debounced || owner || left || churn);
  const switchView = (next: View) => { setView(next); window.scrollTo({ top: 0 }); };
  const openList = (stage: ListStage) => { setListStage(stage); switchView('list'); };
  const counts = list?.stage_counts;

  return (
    <div className="cx-stack lx-page">
      <PageHeader
        eyebrow="Cafes"
        title="Win-back"
        description="Cafes that left the Hash app. Find out why, re-check their documents, send a comeback offer, get them live again and back on a paid plan."
        actions={<button className="cx-button ghost small" onClick={refresh} disabled={loading}><RefreshCcw size={14} className={loading ? 'spin' : ''} /> Refresh</button>}
      />

      {setupNeeded ? <Notice tone="warn">{setupNeeded}</Notice> : null}
      <Notice tone="good" onClose={() => setNotice('')}>{notice}</Notice>
      <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>

      <div className="lx-kpis" aria-label="Win-back numbers">
        <KpiItem icon={HeartHandshake} label="To win back" value={k?.open} note={k?.untouched ? `${k.untouched} untouched` : null} onClick={() => openList('identified')}
          title={k ? `${rupees(k.lost_amount)} a period in plans they used to pay` : undefined} />
        <KpiItem icon={AlarmClock} label="Follow-ups due" value={k?.follow_ups_due} tone={k?.overdue ? 'bad' : k?.follow_ups_due ? 'warn' : undefined}
          note={k?.overdue ? `${k.overdue} overdue` : null} title={k ? `${k.unassigned} open cafes unassigned` : undefined} onClick={() => switchView('followups')} />
        <KpiItem icon={BadgePercent} label="Offers claimed" value={k ? `${k.offers_claimed}/${k.offers_sent}` : undefined} onClick={() => openList('offer_sent')} title="Comeback offers claimed out of sent" />
        <KpiItem icon={TrendingUp} label="Back this month" value={k?.reactivated_this_month} onClick={() => openList('reactivated')}
          title={k ? `${k.reactivated} won back in total · ${rupees(k.recovered_amount)} in plans recovered` : undefined} />
        <KpiItem icon={IndianRupee} label="Paid this month" value={k ? k.paid_this_month ?? 0 : undefined}
          title={k ? `${k.paid ?? 0} of ${k.reactivated} won-back cafes have paid for a plan (${percent(k.paid_rate ?? 0)})` : undefined} onClick={() => openList('paid')} />
        <KpiItem icon={Target} label="Win-back rate" value={k ? percent(k.win_back_rate, 1) : undefined} onClick={() => switchView('insights')}
          title={k ? `${percent(k.contact_rate)} contacted${k.median_days_to_win !== null ? ` · ${k.median_days_to_win}d median from leaving to back` : ''}` : undefined} />
        <KpiItem icon={ShieldAlert} label="Docs never checked" value={k?.docs_unreviewed} tone={k?.docs_unreviewed ? 'warn' : undefined}
          title="Cafes whose documents show approved but have no reviewer recorded" onClick={() => openList('open')} />
      </div>

      <div className="lx-bar-sticky">
        <div className="lx-tabs" role="tablist" aria-label="Win-back view">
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
          <SearchField value={search} onChange={setSearch} placeholder="Cafe, owner, phone, city or ID" />
          <select className="cx-select" aria-label="Owner" value={owner} onChange={(e) => setOwner(e.target.value)}>
            <option value="">All owners</option>
            {member?.email ? <option value="me">My cafes</option> : null}
            <option value="unassigned">Unassigned</option>
            {owners.map((o) => <option key={o.id} value={o.email}>{o.name}</option>)}
          </select>
          <select className="cx-select" aria-label="How they left" value={left} onChange={(e) => setLeft(e.target.value as LeftReason | '')}>
            <option value="">Any way of leaving</option>
            {(Object.keys(LEFT_LABELS) as LeftReason[]).filter((x) => x !== 'live').map((x) => <option key={x} value={x}>{LEFT_LABELS[x]}</option>)}
          </select>
          <select className="cx-select" aria-label="Why they left" value={churn} onChange={(e) => setChurn(e.target.value)}>
            <option value="">Any reason</option>
            <option value="(not set)">Reason not set</option>
            {churnReasons.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          {filtersActive ? <button type="button" className="cx-link lx-clear" onClick={() => { setSearch(''); setOwner(''); setLeft(''); setChurn(''); }}>Clear</button> : null}
        </div>
      </div>

      {view === 'pipeline' ? (
        list === null && loading ? <section className="cx-card flush"><SkeletonRows rows={4} columns={5} /></section>
          : cafes.length || filtersActive ? (
            <Board cafes={cafes} owners={owners} canWrite={canWrite} onOpen={(c) => setSelected(c.vendor_id)} onMove={move} onWhatsApp={openWhatsApp}
              mobileStage={mobileStage} onMobileStage={setMobileStage} />
          ) : <section className="cx-card"><EmptyState title="No cafes have left the app">Cafes show up here when their plan ends, they never take one, or they are suspended.</EmptyState></section>
      ) : null}

      {view === 'list' ? (
        <section className="cx-card flush lx-table-card">
          <div className="lx-table-filters">
            <Segmented<ListStage> label="Stage" value={listStage} onChange={setListStage} options={[
              { id: 'open', label: 'All open', count: counts ? W_OPEN.reduce((s, x) => s + (counts[x] || 0), 0) : undefined },
              ...W_STAGES.map((s) => ({ id: s.id as ListStage, label: s.label, count: counts?.[s.id] })),
              { id: 'all', label: 'All', count: counts ? Object.values(counts).reduce((a, b) => a + b, 0) : undefined },
            ]} />
            <div className="cx-chips">
              {([['', 'Any follow-up'], ['overdue', `Overdue${list ? ` · ${list.due_counts.overdue}` : ''}`], ['today', `Today${list ? ` · ${list.due_counts.today}` : ''}`], ['upcoming', 'Upcoming'], ['none', 'Not set']] as Array<[string, string]>).map(([id, label]) => (
                <button key={id || 'any'} type="button" className={due === id ? 'active' : ''} onClick={() => setDue(id)}>{label}</button>
              ))}
            </div>
          </div>
          {canWrite && picked.length ? (
            <div className="wx-bulk">
              <strong>{picked.length} selected</strong>
              {member?.email ? <button type="button" className="cx-button small" onClick={() => void bulk({ assign_to_me: true }, `${picked.length} cafes assigned to you.`)}>Assign to me</button> : null}
              <select className="cx-select small" aria-label="Assign to" value="" onChange={(e) => { const o = owners.find((x) => x.email === e.target.value); if (o) void bulk({ owner_email: o.email, owner_name: o.name }, `${picked.length} cafes assigned to ${o.name}.`); }}>
                <option value="">Assign to…</option>
                {owners.map((o) => <option key={o.id} value={o.email}>{o.name}</option>)}
              </select>
              <button type="button" className="cx-button small ghost" onClick={() => void bulk({ priority: 'high' }, 'Marked high priority.')}>High priority</button>
              <button type="button" className="cx-link" onClick={() => setPicked([])}>Clear</button>
            </div>
          ) : null}
          <div className="lx-table-scroll">
            {list === null ? <SkeletonRows rows={8} columns={6} /> : cafes.length
              ? <CafeTable cafes={cafes} owners={owners} onOpen={(c) => setSelected(c.vendor_id)} selected={picked} onSelect={setPicked} canWrite={canWrite} />
              : <EmptyState title="No cafes match">Try another stage or clear the filters.</EmptyState>}
          </div>
          <Pager pagination={list ? { page: list.page, per_page: list.per_page, total: list.total, total_pages: list.pages } : null} onPage={setPage} loading={loading} />
        </section>
      ) : null}

      {view === 'followups' ? (
        <div className="lx-followup-grid">
          {([['Due now', 'bad', dueCafes, 'Nothing due. Nice work.'], ['Coming up', 'accent', upcoming, 'No upcoming follow-ups. Open a cafe and set one.']] as const).map(([title, tone, rows, empty]) => (
            <section key={title} className="cx-card flush lx-followups">
              <header className="cx-card-head padded"><h2><span className={`lx-dot lx-${tone}`} />{title}{rows ? <em className="lx-count">{rows.length}</em> : null}</h2></header>
              {rows === null ? <SkeletonRows rows={3} columns={3} /> : rows.length ? (
                <ul>
                  {rows.map((c) => (
                    <li key={c.vendor_id}>
                      <button type="button" className="lx-fu-main" onClick={() => setSelected(c.vendor_id)}>
                        <i className="cx-avatar square">{initials(c.cafe_name)}</i>
                        <span><strong>{c.cafe_name} <WStagePill stage={c.stage} /></strong><small>{[c.owner_name, c.city, formatPhone(c.phone)].filter(Boolean).join(' · ')}</small></span>
                      </button>
                      <FollowUpBadge at={c.next_follow_up_at} />
                      <OwnerAvatar cafe={c} owners={owners} />
                      <span className="lx-fu-actions">
                        {c.phone ? <a className="cx-button small" href={telHref(c.phone)}><Phone size={13} /> Call</a> : null}
                        {c.phone ? <button type="button" className="cx-button small" onClick={() => openWhatsApp(c)}><MessageCircle size={13} /> WhatsApp</button> : null}
                        {canWrite ? <button type="button" className="cx-button small ghost" onClick={() => snooze(c)}>Tomorrow</button> : null}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : <EmptyState title={empty} />}
            </section>
          ))}
          <p className="lx-muted lx-hint"><CalendarClock size={13} /> Follow-ups are due until midnight India time. Reactivated, paid and not interested cafes drop off this list.</p>
        </div>
      ) : null}

      {view === 'insights' ? (
        <div className="lx-insights">
          <section className="cx-card">
            <div className="cx-card-head"><div><h2><Columns3 size={15} /> Win-back funnel</h2><p>Cafes in each stage. Click a stage to open it in the list.</p></div></div>
            {stats ? <Bars rows={stats.by_stage.map((r) => ({ key: r.stage, label: wStageMeta(r.stage).label, tone: wStageMeta(r.stage).tone, value: r.count }))} onPick={(s) => openList(s as WStage)} /> : <div className="lx-chart-skeleton cx-skeleton" />}
          </section>
          <section className="cx-card">
            <div className="cx-card-head"><div><h2><TrendingUp size={15} /> Contacted and won back per week</h2><p>Last 12 weeks · <span className="lx-key new" /> first contact <span className="lx-key won" /> reactivated</p></div></div>
            {stats ? <Trend stats={stats} /> : <div className="lx-chart-skeleton cx-skeleton" />}
          </section>
          <section className="cx-card">
            <div className="cx-card-head"><div><h2><ShieldAlert size={15} /> Why they left</h2><p>Reasons the team recorded, and how many came back. Click to filter.</p></div></div>
            {stats ? <Bars rows={stats.by_churn_reason.map((r) => ({ key: r.reason, label: r.reason === '(not set)' ? 'Not asked yet' : r.reason, value: r.total, extra: `${r.reactivated} back` }))}
              onPick={(r) => { setChurn(r); switchView('list'); }} /> : <div className="lx-chart-skeleton cx-skeleton" />}
          </section>
          <section className="cx-card">
            <div className="cx-card-head"><div><h2><HeartHandshake size={15} /> How they left the app</h2><p>From plans and cafe status. Click to filter.</p></div></div>
            {stats ? <Bars rows={stats.by_left_reason.map((r) => ({ key: r.reason, label: r.label, value: r.total, extra: `${r.reactivated} back` }))}
              onPick={(r) => { if (r !== 'live') { setLeft(r as LeftReason); switchView('list'); } }} /> : <div className="lx-chart-skeleton cx-skeleton" />}
          </section>
          {stats?.by_owner.length ? (
            <section className="cx-card lx-span">
              <div className="cx-card-head"><div><h2><UserRound size={15} /> Team</h2><p>Open cafes, follow-ups due and cafes won back per owner</p></div></div>
              <table className="lx-mini-table">
                <thead><tr><th>Owner</th><th>Open</th><th>Due</th><th>Won back</th><th>Paid again</th></tr></thead>
                <tbody>
                  {stats.by_owner.map((r) => (
                    <tr key={r.owner_email} onClick={() => { setOwner(r.owner_email); switchView('pipeline'); }}>
                      <td>{owners.find((o) => o.email === r.owner_email)?.name || r.owner_name || r.owner_email}</td>
                      <td>{r.open}</td><td className={r.due ? 'lx-warn-text' : ''}>{r.due}</td><td>{r.reactivated}</td><td>{r.paid ?? 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ) : null}
        </div>
      ) : null}

      {selected !== null ? (
        <WinbackDrawer vendorId={selected} owners={owners} templates={templates} plans={plans} churnReasons={churnReasons}
          onClose={() => { setSelected(null); void loadStats(); }} onChanged={replace}
          navigate={(to, vendorId) => navigate(to, { vendorId })} />
      ) : null}
      {losing ? (
        <LostDialog cafe={losing} onCancel={() => setLosing(null)} onConfirm={(reason) => {
          const cafe = losing; setLosing(null);
          void patchCafe(cafe, { stage: 'not_interested', lost_reason: reason }, `${cafe.cafe_name} marked not interested.`);
        }} />
      ) : null}
    </div>
  );
}
