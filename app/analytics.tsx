'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, RefreshCcw, TrendingDown, TrendingUp } from 'lucide-react';

type Api = <T>(path: string, init?: RequestInit) => Promise<T>;
type Row = Record<string, string | number | boolean | null>;
type Filters = { start: string; end: string; channel: string; basis: string };
type ReportResponse = { rows?: Row[]; has_more?: boolean; total?: number | null; unavailable?: boolean; message?: string; success?: boolean };
type Kpis = { revenue: number; revenue_gross: number; discounts: number; bookings: number; transactions: number; active_gamers: number; active_cafes: number; new_users: number; avg_booking_value: number; platform_fee_estimate: number };
type OverviewResponse = { message?: string; current: Kpis; previous: Kpis; previous_range: { start: string; end: string } };

type Column = { key: string; label: string; kind?: 'money' | 'number' | 'pct' | 'date' | 'channel' | 'status' | 'text'; align?: 'right' };

const TABS = [
  { id: 'investor', label: 'Growth' },
  { id: 'operations', label: 'Operations' },
  { id: 'cafes', label: 'Cafes' },
  { id: 'gamers', label: 'Gamers & signups' },
  { id: 'ledger', label: 'Transactions' },
] as const;
type TabId = (typeof TABS)[number]['id'];

const PRESETS = [
  { id: '7d', label: '7D', days: 7 },
  { id: '30d', label: '30D', days: 30 },
  { id: '90d', label: '90D', days: 90 },
  { id: '12m', label: '12M', days: 365 },
] as const;

const CHANNEL_LABELS: Record<string, string> = { app: 'Hash app', dashboard: 'Cafe dashboard', unknown: 'Unknown' };
const CHANNEL_COLORS: Record<string, string> = { app: '#2f6fda', dashboard: '#16a085', unknown: '#a0aab8' };
const PAGE_SIZE = 25;

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const num = new Intl.NumberFormat('en-IN');

function isoDay(date: Date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function presetRange(days: number) {
  const end = new Date();
  const start = new Date();
  start.setDate(end.getDate() - (days - 1));
  return { start: isoDay(start), end: isoDay(end) };
}

function shortDate(value: string) {
  const date = new Date(`${value.slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function monthLabel(value: string) {
  const date = new Date(`${value.slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
}

function asNumber(value: unknown) {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

function formatCell(value: Row[string], kind: Column['kind']) {
  if (value === null || value === undefined || value === '') return '—';
  switch (kind) {
    case 'money': return inr.format(asNumber(value));
    case 'number': return num.format(asNumber(value));
    case 'pct': return `${asNumber(value).toFixed(1)}%`;
    case 'date': return shortDate(String(value));
    case 'channel': return CHANNEL_LABELS[String(value)] || String(value);
    case 'status': return String(value).replace(/_/g, ' ');
    default: return String(value);
  }
}

function toCsv(columns: Column[], rows: Row[]) {
  const escape = (value: unknown) => {
    const text = value === null || value === undefined ? '' : String(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [columns.map((c) => escape(c.label)).join(','), ...rows.map((row) => columns.map((c) => escape(row[c.key])).join(','))].join('\n');
}

function downloadCsv(name: string, columns: Column[], rows: Row[]) {
  const blob = new Blob([toCsv(columns, rows)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${name}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function queryString(filters: Filters, extra?: Record<string, string | number>) {
  const params = new URLSearchParams({ start: filters.start, end: filters.end });
  if (filters.channel) params.set('channel', filters.channel);
  if (filters.basis && filters.basis !== 'transactions') params.set('basis', filters.basis);
  Object.entries(extra || {}).forEach(([key, value]) => params.set(key, String(value)));
  return params.toString();
}

/* ---------- data hooks ---------- */

function useReport<T extends ReportResponse | OverviewResponse>(api: Api, name: string, filters: Filters, refreshKey: number, enabled = true) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const qs = queryString(filters);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    setLoading(true);
    setError('');
    api<T>(`admin/analytics/${name}?${qs}`)
      .then((result) => { if (alive) setData(result); })
      .catch((e) => { if (alive) { setData(null); setError(e instanceof Error ? e.message : 'Could not load report.'); } })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [api, name, qs, refreshKey, enabled]);

  return { data, error, loading };
}

function usePagedReport(api: Api, name: string, filters: Filters, refreshKey: number, enabled = true) {
  const [rows, setRows] = useState<Row[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [total, setTotal] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [unavailable, setUnavailable] = useState('');
  const [loading, setLoading] = useState(false);
  const qs = queryString(filters);

  const fetchPage = useCallback(async (target: number, replace: boolean) => {
    setLoading(true);
    setError('');
    try {
      const result = await api<ReportResponse>(`admin/analytics/${name}?${qs}&page=${target}&per_page=${PAGE_SIZE}`);
      if (result.unavailable) { setUnavailable(result.message || 'Not available.'); setRows([]); setHasMore(false); return; }
      setUnavailable('');
      setRows((prev) => (replace ? result.rows || [] : [...prev, ...(result.rows || [])]));
      setHasMore(Boolean(result.has_more));
      if (target === 1) setTotal(result.total ?? null);
      setPage(target);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load report.');
    } finally {
      setLoading(false);
    }
  }, [api, name, qs]);

  useEffect(() => {
    if (!enabled) return;
    void fetchPage(1, true);
  }, [fetchPage, refreshKey, enabled]);

  return { rows, hasMore, total, error, unavailable, loading, loadMore: () => fetchPage(page + 1, false) };
}

/* ---------- building blocks ---------- */

function Panel({ title, subtitle, actions, children, wide }: { title: string; subtitle?: string; actions?: React.ReactNode; children: React.ReactNode; wide?: boolean }) {
  return (
    <section className={`an-panel${wide ? ' wide' : ''}`}>
      <header className="an-panel-head">
        <div>
          <h2>{title}</h2>
          {subtitle ? <p>{subtitle}</p> : null}
        </div>
        {actions ? <div className="an-panel-actions">{actions}</div> : null}
      </header>
      {children}
    </section>
  );
}

function State({ loading, error, unavailable, empty }: { loading?: boolean; error?: string; unavailable?: string; empty?: boolean }) {
  if (error) return <div role="alert" className="an-state bad">{error}</div>;
  if (unavailable) return <div className="an-state">{unavailable}</div>;
  if (loading) return <div className="an-state" role="status"><span className="an-skeleton" /><span className="an-skeleton short" /></div>;
  if (empty) return <div className="an-state">No data for this range.</div>;
  return null;
}

function CsvButton({ name, columns, rows }: { name: string; columns: Column[]; rows: Row[] }) {
  return (
    <button type="button" className="an-ghost" disabled={!rows.length} onClick={() => downloadCsv(name, columns, rows)} title="Download the loaded rows as CSV">
      <Download size={14} /> CSV
    </button>
  );
}

function DataTable({ columns, rows, maxHeight }: { columns: Column[]; rows: Row[]; maxHeight?: number }) {
  if (!rows.length) return null;
  return (
    <div className="an-table-wrap" style={maxHeight ? { maxHeight } : undefined}>
      <table className="an-table">
        <thead>
          <tr>{columns.map((c) => <th key={c.key} className={c.align === 'right' || ['money', 'number', 'pct'].includes(c.kind || '') ? 'num' : ''}>{c.label}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index}>
              {columns.map((c) => {
                const numeric = c.align === 'right' || ['money', 'number', 'pct'].includes(c.kind || '');
                const value = row[c.key];
                return (
                  <td key={c.key} className={numeric ? 'num' : ''}>
                    {c.kind === 'channel' ? <span className="an-channel"><i style={{ background: CHANNEL_COLORS[String(value)] || CHANNEL_COLORS.unknown }} />{formatCell(value, c.kind)}</span>
                      : c.kind === 'status' ? <span className={`an-status ${statusTone(String(value ?? ''))}`}>{formatCell(value, c.kind)}</span>
                        : formatCell(value, c.kind)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function statusTone(status: string) {
  if (/confirmed|settled|completed|paid|app_first/.test(status)) return 'good';
  if (/pending|progress|dashboard_first|same_day/.test(status)) return 'warn';
  if (/cancel|reject|fail/.test(status)) return 'bad';
  return '';
}

function ReportTable({ api, name, title, subtitle, columns, filters, refreshKey, wide }: { api: Api; name: string; title: string; subtitle?: string; columns: Column[]; filters: Filters; refreshKey: number; wide?: boolean }) {
  const { data, error, loading } = useReport<ReportResponse>(api, name, filters, refreshKey);
  const rows = data?.rows || [];
  return (
    <Panel title={title} subtitle={subtitle} wide={wide} actions={<CsvButton name={name} columns={columns} rows={rows} />}>
      <State loading={loading && !data} error={error} unavailable={data?.unavailable ? data.message : ''} empty={!loading && !error && data !== null && !data.unavailable && !rows.length} />
      <DataTable columns={columns} rows={rows} maxHeight={420} />
    </Panel>
  );
}

function PagedTable({ api, name, title, subtitle, columns, filters, refreshKey, wide }: { api: Api; name: string; title: string; subtitle?: string; columns: Column[]; filters: Filters; refreshKey: number; wide?: boolean }) {
  const report = usePagedReport(api, name, filters, refreshKey);
  return (
    <Panel
      title={title}
      subtitle={subtitle}
      wide={wide}
      actions={<><span className="an-count">{report.total != null ? `${num.format(report.rows.length)} of ${num.format(report.total)}` : `${num.format(report.rows.length)} loaded`}</span><CsvButton name={name} columns={columns} rows={report.rows} /></>}
    >
      <State loading={report.loading && !report.rows.length} error={report.error} unavailable={report.unavailable} empty={!report.loading && !report.error && !report.unavailable && !report.rows.length} />
      <DataTable columns={columns} rows={report.rows} />
      {report.hasMore ? (
        <div className="an-more">
          <button type="button" className="an-ghost" disabled={report.loading} onClick={() => void report.loadMore()}>
            {report.loading ? 'Loading…' : `Load ${PAGE_SIZE} more`}
          </button>
        </div>
      ) : null}
    </Panel>
  );
}

function Delta({ current, previous, invert }: { current: number; previous: number; invert?: boolean }) {
  if (!previous) return <span className="an-delta flat">{current ? 'new' : '—'}</span>;
  const change = ((current - previous) / Math.abs(previous)) * 100;
  const up = change >= 0;
  const good = invert ? !up : up;
  return (
    <span className={`an-delta ${good ? 'good' : 'bad'}`}>
      {up ? <TrendingUp size={13} /> : <TrendingDown size={13} />}
      {Math.abs(change).toFixed(change > -10 && change < 10 ? 1 : 0)}%
    </span>
  );
}

function KpiTiles({ api, filters, refreshKey }: { api: Api; filters: Filters; refreshKey: number }) {
  const { data, error, loading } = useReport<OverviewResponse>(api, 'overview', filters, refreshKey);
  const tiles: Array<{ key: keyof Kpis; label: string; money?: boolean; hint?: string }> = [
    { key: 'revenue', label: 'Revenue (net)', money: true, hint: 'Sum of transaction amounts after discounts' },
    { key: 'bookings', label: 'Bookings' },
    { key: 'active_gamers', label: 'Active gamers', hint: 'Distinct gamers with a transaction' },
    { key: 'new_users', label: 'New signups' },
    { key: 'avg_booking_value', label: 'Avg booking value', money: true },
    { key: 'active_cafes', label: 'Cafes with sales' },
  ];
  if (error) return <div role="alert" className="an-state bad">{error}</div>;
  // A report the database can't answer yet comes back without numbers.
  if (data && !data.current) return <State unavailable={data.message || 'These numbers are not available yet.'} />;
  return (
    <div className="an-kpis">
      {tiles.map((tile) => {
        const current = data ? asNumber(data.current[tile.key]) : 0;
        const previous = data ? asNumber(data.previous[tile.key]) : 0;
        return (
          <div className="an-kpi" key={tile.key} title={tile.hint}>
            <span className="an-kpi-label">{tile.label}</span>
            <strong>{loading && !data ? <span className="an-skeleton" /> : tile.money ? inr.format(current) : num.format(current)}</strong>
            {data ? <span className="an-kpi-foot"><Delta current={current} previous={previous} /> vs previous {PRESET_HINT(filters)}</span> : <span className="an-kpi-foot">&nbsp;</span>}
          </div>
        );
      })}
    </div>
  );
}

function PRESET_HINT(filters: Filters) {
  const days = Math.round((new Date(filters.end).getTime() - new Date(filters.start).getTime()) / 86400000) + 1;
  return `${days} days`;
}

/* ---------- charts (dependency-free SVG) ---------- */

function BarChart({ rows, xKey, series, format, height = 180, xFormat }: {
  rows: Row[];
  xKey: string;
  series: Array<{ key: string; label: string; color: string }>;
  format: (n: number) => string;
  height?: number;
  xFormat: (v: string) => string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const node = boxRef.current;
    if (!node) return;
    const update = () => setWidth(Math.max(280, Math.round(node.clientWidth)));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  if (!rows.length) return <div ref={boxRef} />;
  const totals = rows.map((row) => series.reduce((sum, s) => sum + asNumber(row[s.key]), 0));
  const max = Math.max(1, ...totals);
  const pad = { top: 10, right: 8, bottom: 22, left: 8 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const slot = innerW / rows.length;
  const barW = Math.max(2, Math.min(28, slot * 0.68));
  const labelEvery = Math.ceil(rows.length / Math.max(3, Math.floor(width / 90)));
  const active = hover !== null ? rows[hover] : null;

  return (
    <div className="an-chart" ref={boxRef}>
      <div className="an-chart-meta">
        {series.length > 1 ? series.map((s) => <span key={s.key}><i style={{ background: s.color }} />{s.label}</span>) : <span />}
        <b>{active ? `${xFormat(String(active[xKey]))}: ${series.map((s) => `${series.length > 1 ? `${s.label} ` : ''}${format(asNumber(active[s.key]))}`).join(' · ')}` : `Peak ${format(max)}`}</b>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={series.map((s) => s.label).join(', ')} onMouseLeave={() => setHover(null)}>
        {[0.25, 0.5, 0.75, 1].map((f) => (
          <line key={f} x1={pad.left} x2={width - pad.right} y1={pad.top + innerH * (1 - f)} y2={pad.top + innerH * (1 - f)} className="an-grid" />
        ))}
        {rows.map((row, i) => {
          const x = pad.left + slot * i + (slot - barW) / 2;
          let y = pad.top + innerH;
          return (
            <g key={i} onMouseEnter={() => setHover(i)}>
              <rect x={pad.left + slot * i} y={pad.top} width={slot} height={innerH} fill="transparent" />
              {series.map((s) => {
                const h = (asNumber(row[s.key]) / max) * innerH;
                y -= h;
                return <rect key={s.key} x={x} y={y} width={barW} height={Math.max(0, h)} rx={2} fill={s.color} opacity={hover === null || hover === i ? 1 : 0.45} />;
              })}
              {i % labelEvery === 0 ? <text x={Math.min(width - 24, Math.max(24, x + barW / 2))} y={height - 6} textAnchor="middle" className="an-axis">{xFormat(String(row[xKey]))}</text> : null}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function RankList({ rows, labelKey, valueKey, subKey, format, subFormat }: { rows: Row[]; labelKey: string; valueKey: string; subKey?: string; format: (n: number) => string; subFormat?: (n: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => asNumber(r[valueKey])));
  return (
    <ol className="an-rank">
      {rows.map((row, i) => (
        <li key={i}>
          <span className="an-rank-n">{i + 1}</span>
          <div className="an-rank-body">
            <div className="an-rank-top"><span>{String(row[labelKey] ?? '—')}</span><b>{format(asNumber(row[valueKey]))}</b></div>
            <div className="an-rank-track"><i style={{ width: `${(asNumber(row[valueKey]) / max) * 100}%` }} /></div>
            {subKey ? <small>{subFormat ? subFormat(asNumber(row[subKey])) : String(row[subKey])}</small> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

function heat(pct: number) {
  const alpha = Math.min(1, pct / 60);
  return { background: `rgba(47, 111, 218, ${0.08 + alpha * 0.72})`, color: alpha > 0.55 ? '#fff' : '#172033' };
}

/* ---------- tabs ---------- */

function GrowthTab({ api, filters, refreshKey }: { api: Api; filters: Filters; refreshKey: number }) {
  const monthly = useReport<ReportResponse>(api, 'monthly', filters, refreshKey);
  const cafes = useReport<ReportResponse>(api, 'top-cafes', filters, refreshKey);
  const cities = useReport<ReportResponse>(api, 'top-cities', filters, refreshKey);
  const retention = useReport<ReportResponse>(api, 'retention', filters, refreshKey);
  const cohorts = useReport<ReportResponse>(api, 'cohorts', filters, refreshKey);
  const months = monthly.data?.rows || [];
  const basisLabel = filters.basis === 'bookings' ? 'bookings created' : filters.basis === 'wallet' ? 'wallet activity' : 'transactions';

  const cohortGrid = useMemo(() => {
    const rows = cohorts.data?.rows || [];
    const bySignup = new Map<string, { size: number; cells: Map<number, number> }>();
    let maxOffset = 0;
    rows.forEach((row) => {
      const key = String(row.signup_month);
      const offset = asNumber(row.month_offset);
      maxOffset = Math.max(maxOffset, offset);
      if (!bySignup.has(key)) bySignup.set(key, { size: asNumber(row.cohort_size), cells: new Map() });
      bySignup.get(key)!.cells.set(offset, asNumber(row.retention_pct));
    });
    return { cohorts: [...bySignup.entries()], offsets: Array.from({ length: Math.min(maxOffset, 12) + 1 }, (_, i) => i) };
  }, [cohorts.data]);

  const monthlyColumns: Column[] = [
    { key: 'month_start', label: 'Month', kind: 'date' },
    { key: 'revenue', label: 'Revenue', kind: 'money' },
    { key: 'bookings', label: 'Bookings', kind: 'number' },
    { key: 'mau', label: 'MAU', kind: 'number' },
    { key: 'new_users', label: 'New users', kind: 'number' },
  ];

  return (
    <>
      <KpiTiles api={api} filters={filters} refreshKey={refreshKey} />
      <div className="an-grid two">
        <Panel title="Revenue by month" subtitle="Net transaction amount" actions={<CsvButton name="monthly" columns={monthlyColumns} rows={months} />}>
          <State loading={monthly.loading && !monthly.data} error={monthly.error} empty={!monthly.loading && !months.length} />
          <BarChart rows={months} xKey="month_start" xFormat={monthLabel} format={(n) => inr.format(n)} series={[{ key: 'revenue', label: 'Revenue', color: '#2f6fda' }]} />
        </Panel>
        <Panel title="Monthly active gamers" subtitle={`Distinct gamers, based on ${basisLabel}`}>
          <State loading={monthly.loading && !monthly.data} error={monthly.error} unavailable={monthly.data?.unavailable ? monthly.data.message : ''} />
          <BarChart rows={months} xKey="month_start" xFormat={monthLabel} format={(n) => num.format(n)} series={[{ key: 'mau', label: 'MAU', color: '#6b5bd2' }]} />
        </Panel>
        <Panel title="Bookings by month">
          <BarChart rows={months} xKey="month_start" xFormat={monthLabel} format={(n) => num.format(n)} series={[{ key: 'bookings', label: 'Bookings', color: '#16a085' }]} />
        </Panel>
        <Panel title="New signups by month">
          <BarChart rows={months} xKey="month_start" xFormat={monthLabel} format={(n) => num.format(n)} series={[{ key: 'new_users', label: 'New users', color: '#e08a2c' }]} />
        </Panel>
        <Panel title="Top cafes" subtitle="By revenue in range">
          <State loading={cafes.loading && !cafes.data} error={cafes.error} empty={!cafes.loading && !(cafes.data?.rows || []).length} />
          <RankList rows={cafes.data?.rows || []} labelKey="cafe_name" valueKey="revenue" subKey="bookings" format={(n) => inr.format(n)} subFormat={(n) => `${num.format(n)} bookings`} />
        </Panel>
        <Panel title="Top cities" subtitle="Gamer city from active credit accounts">
          <State loading={cities.loading && !cities.data} error={cities.error} unavailable={cities.data?.unavailable ? cities.data.message : ''} empty={!cities.loading && !cities.data?.unavailable && !(cities.data?.rows || []).length} />
          <RankList rows={cities.data?.rows || []} labelKey="city" valueKey="revenue" subKey="bookings" format={(n) => inr.format(n)} subFormat={(n) => `${num.format(n)} bookings`} />
        </Panel>
      </div>
      <Panel title="Retention by signup month" subtitle="Share of each signup cohort that transacted 1, 2 and 3 months later" wide
        actions={<CsvButton name="retention" rows={retention.data?.rows || []} columns={[
          { key: 'signup_month', label: 'Signup month' }, { key: 'cohort_size', label: 'Cohort size' },
          { key: 'retention_m1_pct', label: 'Month 1 %' }, { key: 'retention_m2_pct', label: 'Month 2 %' }, { key: 'retention_m3_pct', label: 'Month 3 %' },
        ]} />}>
        <State loading={retention.loading && !retention.data} error={retention.error} empty={!retention.loading && !(retention.data?.rows || []).length} />
        {(retention.data?.rows || []).length ? (
          <div className="an-table-wrap">
            <table className="an-table an-heat">
              <thead><tr><th>Signup month</th><th className="num">Cohort</th><th className="num">Month 1</th><th className="num">Month 2</th><th className="num">Month 3</th></tr></thead>
              <tbody>
                {(retention.data?.rows || []).map((row) => (
                  <tr key={String(row.signup_month)}>
                    <td>{monthLabel(String(row.signup_month))}</td>
                    <td className="num">{num.format(asNumber(row.cohort_size))}</td>
                    {[1, 2, 3].map((m) => {
                      if (row[`retention_m${m}_pct`] === null) return <td key={m} className="num"><span className="an-heat-cell empty">not yet</span></td>;
                      const pct = asNumber(row[`retention_m${m}_pct`]);
                      return <td key={m} className="num"><span className="an-heat-cell" style={heat(pct)}>{pct.toFixed(1)}% <small>({num.format(asNumber(row[`active_m${m}`]))})</small></span></td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </Panel>
      <Panel title="Cohort activity" subtitle="Signup month (rows) by months since signup (columns): % of the cohort active" wide>
        <State loading={cohorts.loading && !cohorts.data} error={cohorts.error} empty={!cohorts.loading && !cohortGrid.cohorts.length} />
        {cohortGrid.cohorts.length ? (
          <div className="an-table-wrap">
            <table className="an-table an-heat">
              <thead><tr><th>Cohort</th><th className="num">Size</th>{cohortGrid.offsets.map((o) => <th key={o} className="num">M{o}</th>)}</tr></thead>
              <tbody>
                {cohortGrid.cohorts.map(([month, cohort]) => (
                  <tr key={month}>
                    <td>{monthLabel(month)}</td>
                    <td className="num">{num.format(cohort.size)}</td>
                    {cohortGrid.offsets.map((o) => {
                      const pct = cohort.cells.get(o);
                      return <td key={o} className="num">{pct === undefined ? <span className="an-heat-cell empty">·</span> : <span className="an-heat-cell" style={heat(pct)}>{pct.toFixed(0)}%</span>}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </Panel>
    </>
  );
}

function OperationsTab({ api, filters, refreshKey }: { api: Api; filters: Filters; refreshKey: number }) {
  const split = useReport<ReportResponse>(api, 'revenue-split', filters, refreshKey);
  const daily = useReport<ReportResponse>(api, 'daily-channel', filters, refreshKey);
  const splitRows = split.data?.rows || [];
  const totalNet = splitRows.reduce((sum, r) => sum + asNumber(r.revenue_net), 0);

  const dailyRows = useMemo(() => {
    const byDay = new Map<string, Row>();
    (daily.data?.rows || []).forEach((row) => {
      const day = String(row.booked_date);
      const entry = byDay.get(day) || { booked_date: day, app: 0, dashboard: 0, unknown: 0 };
      const channel = String(row.channel) in CHANNEL_LABELS ? String(row.channel) : 'unknown';
      entry[channel] = asNumber(entry[channel]) + asNumber(row.total_amount);
      byDay.set(day, entry);
    });
    const days = [...byDay.values()].sort((a, b) => String(a.booked_date).localeCompare(String(b.booked_date)));
    if (days.length <= 92) return days;
    // Long ranges: one bar per week (week starting Monday) so the chart stays readable.
    const byWeek = new Map<string, Row>();
    days.forEach((row) => {
      const date = new Date(`${row.booked_date}T00:00:00`);
      date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
      const week = isoDay(date);
      const entry = byWeek.get(week) || { booked_date: week, app: 0, dashboard: 0, unknown: 0 };
      ['app', 'dashboard', 'unknown'].forEach((key) => { entry[key] = asNumber(entry[key]) + asNumber(row[key]); });
      byWeek.set(week, entry);
    });
    return [...byWeek.values()];
  }, [daily.data]);

  const dailyColumns: Column[] = [
    { key: 'booked_date', label: 'Date', kind: 'date' }, { key: 'channel', label: 'Channel', kind: 'channel' },
    { key: 'total_bookings', label: 'Bookings', kind: 'number' }, { key: 'confirmed_bookings', label: 'Confirmed', kind: 'number' },
    { key: 'pay_at_cafe_pipeline', label: 'Pay at cafe pending', kind: 'number' }, { key: 'failed_or_rejected', label: 'Failed / rejected', kind: 'number' },
    { key: 'total_amount', label: 'Net', kind: 'money' }, { key: 'total_original_amount', label: 'Gross', kind: 'money' },
    { key: 'total_discount_amount', label: 'Discounts', kind: 'money' }, { key: 'platform_fee_estimate', label: 'Hash fee (2%)', kind: 'money' },
  ];

  return (
    <>
      <div className="an-split">
        {split.error ? <div role="alert" className="an-state bad">{split.error}</div> : null}
        {(splitRows.length ? splitRows : split.loading ? [{ channel: 'app' }, { channel: 'dashboard' }] as Row[] : []).map((row) => {
          const net = asNumber(row.revenue_net);
          const share = totalNet ? (net / totalNet) * 100 : 0;
          const channel = String(row.channel);
          return (
            <div className="an-split-card" key={channel}>
              <div className="an-split-top"><span className="an-channel"><i style={{ background: CHANNEL_COLORS[channel] || CHANNEL_COLORS.unknown }} />{CHANNEL_LABELS[channel] || channel}</span><b>{share.toFixed(0)}%</b></div>
              <strong>{split.loading && !splitRows.length ? <span className="an-skeleton" /> : inr.format(net)}</strong>
              <div className="an-rank-track"><i style={{ width: `${share}%`, background: CHANNEL_COLORS[channel] || CHANNEL_COLORS.unknown }} /></div>
              <small>{num.format(asNumber(row.bookings))} bookings · gross {inr.format(asNumber(row.revenue_gross))} · discounts {inr.format(asNumber(row.total_discount))}</small>
            </div>
          );
        })}
        {!split.loading && !split.error && !splitRows.length ? <div className="an-state">No revenue in this range.</div> : null}
      </div>
      <Panel title="Revenue by channel" subtitle={dailyRows.length && dailyRows.length < new Set((daily.data?.rows || []).map((r) => r.booked_date)).size ? 'Weekly totals (week starting Monday); the table below is daily' : 'Daily totals, Hash app vs cafe dashboard'} wide actions={<CsvButton name="daily-channel" columns={dailyColumns} rows={daily.data?.rows || []} />}>
        <State loading={daily.loading && !daily.data} error={daily.error} empty={!daily.loading && !dailyRows.length} />
        <BarChart rows={dailyRows} xKey="booked_date" xFormat={shortDate} format={(n) => inr.format(n)} height={200}
          series={[{ key: 'app', label: 'Hash app', color: CHANNEL_COLORS.app }, { key: 'dashboard', label: 'Cafe dashboard', color: CHANNEL_COLORS.dashboard }, { key: 'unknown', label: 'Unknown', color: CHANNEL_COLORS.unknown }]} />
        <DataTable columns={dailyColumns} rows={daily.data?.rows || []} maxHeight={360} />
      </Panel>
      <div className="an-grid two">
        <ReportTable api={api} name="status-by-channel" title="Booking status by channel" filters={filters} refreshKey={refreshKey} columns={[
          { key: 'channel', label: 'Channel', kind: 'channel' }, { key: 'status', label: 'Status', kind: 'status' },
          { key: 'rows', label: 'Rows', kind: 'number' }, { key: 'bookings', label: 'Bookings', kind: 'number' },
        ]} />
        <ReportTable api={api} name="pay-at-cafe" title="Pay-at-cafe pipeline" subtitle="Requests waiting for the cafe, and ones that fell through" filters={filters} refreshKey={refreshKey} columns={[
          { key: 'channel', label: 'Channel', kind: 'channel' }, { key: 'status', label: 'Status', kind: 'status' },
          { key: 'rows', label: 'Bookings', kind: 'number' }, { key: 'amount', label: 'Amount', kind: 'money' },
        ]} />
      </div>
      <ReportTable api={api} name="payment-mix" title="Payment mode and booking type mix" filters={filters} refreshKey={refreshKey} wide columns={[
        { key: 'channel', label: 'Channel', kind: 'channel' }, { key: 'payment_mode', label: 'Payment mode', kind: 'status' },
        { key: 'booking_type', label: 'Booking type', kind: 'status' }, { key: 'txns', label: 'Txns', kind: 'number' },
        { key: 'bookings', label: 'Bookings', kind: 'number' }, { key: 'amount', label: 'Amount', kind: 'money' },
      ]} />
    </>
  );
}

function CafesTab({ api, filters, refreshKey }: { api: Api; filters: Filters; refreshKey: number }) {
  return (
    <>
      <PagedTable api={api} name="settlement" title="Settlement by cafe and channel" subtitle="Revenue by settlement status, highest first" filters={filters} refreshKey={refreshKey} wide columns={[
        { key: 'vendor_id', label: 'Cafe ID', align: 'right' }, { key: 'cafe_name', label: 'Cafe' }, { key: 'channel', label: 'Channel', kind: 'channel' },
        { key: 'settlement_status', label: 'Settlement', kind: 'status' }, { key: 'txns', label: 'Txns', kind: 'number' }, { key: 'revenue', label: 'Revenue', kind: 'money' },
      ]} />
      <PagedTable api={api} name="extras" title="Food & extras attach rate" subtitle="Share of bookings that added extras, and the revenue they brought" filters={filters} refreshKey={refreshKey} wide columns={[
        { key: 'vendor_id', label: 'Cafe ID', align: 'right' }, { key: 'cafe_name', label: 'Cafe' }, { key: 'channel', label: 'Channel', kind: 'channel' },
        { key: 'bookings', label: 'Bookings', kind: 'number' }, { key: 'bookings_with_extras', label: 'With extras', kind: 'number' },
        { key: 'attach_rate_pct', label: 'Attach rate', kind: 'pct' }, { key: 'extras_revenue', label: 'Extras revenue', kind: 'money' },
      ]} />
      <PagedTable api={api} name="vendor-daily" title="Cafe daily sales by channel" filters={filters} refreshKey={refreshKey} wide columns={[
        { key: 'booked_date', label: 'Date', kind: 'date' }, { key: 'vendor_id', label: 'Cafe ID', align: 'right' }, { key: 'cafe_name', label: 'Cafe' },
        { key: 'channel', label: 'Channel', kind: 'channel' }, { key: 'bookings', label: 'Bookings', kind: 'number' }, { key: 'revenue', label: 'Revenue', kind: 'money' },
      ]} />
      <PagedTable api={api} name="vendor-adoption" title="Cafe adoption channel" subtitle="All time: whether each cafe got its first booking from the dashboard or the Hash app" filters={filters} refreshKey={refreshKey} wide columns={[
        { key: 'vendor_id', label: 'Cafe ID', align: 'right' }, { key: 'cafe_name', label: 'Cafe' },
        { key: 'first_dashboard_date', label: 'First dashboard booking', kind: 'date' }, { key: 'first_app_date', label: 'First app booking', kind: 'date' },
        { key: 'adoption_channel', label: 'Adopted via', kind: 'status' },
      ]} />
    </>
  );
}

function GamersTab({ api, filters, refreshKey }: { api: Api; filters: Filters; refreshKey: number }) {
  const signups = useReport<ReportResponse>(api, 'signups-daily', filters, refreshKey);
  const rows = useMemo(() => signups.data?.rows || [], [signups.data]);
  const chartRows = useMemo(() => [...rows].reverse(), [rows]);
  type Totals = { ios: number; android: number; none: number; total: number };
  const totals = rows.reduce<Totals>((acc, r) => ({ ios: acc.ios + asNumber(r.ios), android: acc.android + asNumber(r.android), none: acc.none + asNumber(r.no_device), total: acc.total + asNumber(r.total) }), { ios: 0, android: 0, none: 0, total: 0 });
  const columns: Column[] = [
    { key: 'created_date', label: 'Date', kind: 'date' }, { key: 'total', label: 'Signups', kind: 'number' },
    { key: 'android', label: 'Android', kind: 'number' }, { key: 'ios', label: 'iOS', kind: 'number' }, { key: 'no_device', label: 'No device yet', kind: 'number' },
  ];
  return (
    <>
      <div className="an-kpis four">
        {([['Signups', totals.total], ['Android', totals.android], ['iOS', totals.ios], ['No device token', totals.none]] as Array<[string, number]>).map(([label, value]) => (
          <div className="an-kpi" key={String(label)}>
            <span className="an-kpi-label">{label}</span>
            <strong>{signups.loading && !signups.data ? <span className="an-skeleton" /> : num.format(Number(value))}</strong>
            <span className="an-kpi-foot">{label !== 'Signups' && totals.total ? `${((Number(value) / totals.total) * 100).toFixed(0)}% of signups` : 'All channels'}</span>
          </div>
        ))}
      </div>
      <Panel title="Daily signups by device" subtitle="Platform of each gamer's latest push token (ignores the channel filter)" wide actions={<CsvButton name="signups-daily" columns={columns} rows={rows} />}>
        <State loading={signups.loading && !signups.data} error={signups.error} unavailable={signups.data?.unavailable ? signups.data.message : ''} empty={!signups.loading && !signups.data?.unavailable && !rows.length} />
        <BarChart rows={chartRows} xKey="created_date" xFormat={shortDate} format={(n) => num.format(n)} height={200}
          series={[{ key: 'android', label: 'Android', color: '#16a085' }, { key: 'ios', label: 'iOS', color: '#2f6fda' }, { key: 'no_device', label: 'No device', color: '#c3cad5' }]} />
        <DataTable columns={columns} rows={rows} maxHeight={360} />
      </Panel>
      <ReportTable api={api} name="signup-conversion" title="New users, conversion and time to first booking" subtitle="By signup day and channel" filters={filters} refreshKey={refreshKey} wide columns={[
        { key: 'signup_date', label: 'Signup date', kind: 'date' }, { key: 'channel', label: 'Channel', kind: 'channel' },
        { key: 'new_users', label: 'New users', kind: 'number' }, { key: 'users_with_booking', label: 'Booked', kind: 'number' },
        { key: 'conversion_rate_pct', label: 'Conversion', kind: 'pct' }, { key: 'avg_days_to_first_booking', label: 'Avg days to 1st booking', kind: 'number' },
      ]} />
    </>
  );
}

function LedgerTab({ api, filters, refreshKey }: { api: Api; filters: Filters; refreshKey: number }) {
  return (
    <PagedTable api={api} name="transactions" title="Transactions" subtitle="Newest first. Payment origin: Hash app = gateway or wallet, cafe = cash, online or pay at cafe" filters={filters} refreshKey={refreshKey} wide columns={[
      { key: 'transaction_id', label: 'Txn', align: 'right' }, { key: 'booking_id', label: 'Booking', align: 'right' },
      { key: 'booked_date', label: 'Date', kind: 'date' }, { key: 'booking_time', label: 'Time' },
      { key: 'cafe_name', label: 'Cafe' }, { key: 'user_name', label: 'Gamer' }, { key: 'channel', label: 'Channel', kind: 'channel' },
      { key: 'booking_type', label: 'Type', kind: 'status' }, { key: 'mode_of_payment', label: 'Paid by', kind: 'status' },
      { key: 'payment_origin', label: 'Origin', kind: 'status' }, { key: 'status', label: 'Booking status', kind: 'status' },
      { key: 'settlement_status', label: 'Settlement', kind: 'status' }, { key: 'amount', label: 'Amount', kind: 'money' },
    ]} />
  );
}

/* ---------- page ---------- */

export default function AnalyticsPage({ api }: { api: Api }) {
  const [tab, setTab] = useState<TabId>('investor');
  const [preset, setPreset] = useState<string>('30d');
  const [filters, setFilters] = useState<Filters>(() => ({ ...presetRange(30), channel: '', basis: 'transactions' }));
  const [refreshKey, setRefreshKey] = useState(0);

  function choosePreset(id: string, days: number) {
    setPreset(id);
    setFilters((prev) => ({ ...prev, ...presetRange(days) }));
  }

  function setDate(key: 'start' | 'end', value: string) {
    if (!value) return;
    setPreset('custom');
    setFilters((prev) => ({ ...prev, [key]: value }));
  }

  return (
    <section className="page-stack an-page">
      <div className="hero-row compact-hero">
        <div>
          <h1>Analytics</h1>
          <p>Revenue, bookings, gamer growth and cafe performance across the Hash app and cafe dashboards.</p>
        </div>
        <button type="button" className="icon-button" onClick={() => setRefreshKey((k) => k + 1)} title="Refresh" aria-label="Refresh analytics">
          <RefreshCcw size={18} />
        </button>
      </div>

      <div className="an-toolbar">
        <div className="an-tabs" role="tablist" aria-label="Analytics sections">
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>{t.label}</button>
          ))}
        </div>
        <div className="an-filters">
          <div className="an-segment" role="group" aria-label="Date range">
            {PRESETS.map((p) => (
              <button key={p.id} type="button" className={preset === p.id ? 'active' : ''} onClick={() => choosePreset(p.id, p.days)}>{p.label}</button>
            ))}
          </div>
          <label className="an-date"><span>From</span><input type="date" value={filters.start} max={filters.end} onChange={(e) => setDate('start', e.target.value)} /></label>
          <label className="an-date"><span>To</span><input type="date" value={filters.end} min={filters.start} onChange={(e) => setDate('end', e.target.value)} /></label>
          <label className="an-select"><span>Channel</span>
            <select value={filters.channel} onChange={(e) => setFilters((prev) => ({ ...prev, channel: e.target.value }))}>
              <option value="">All channels</option>
              <option value="app">Hash app</option>
              <option value="dashboard">Cafe dashboard</option>
              <option value="unknown">Unknown</option>
            </select>
          </label>
          {tab === 'investor' ? (
            <label className="an-select"><span>Active gamer basis</span>
              <select value={filters.basis} onChange={(e) => setFilters((prev) => ({ ...prev, basis: e.target.value }))}>
                <option value="transactions">Transactions</option>
                <option value="bookings">Bookings created</option>
                <option value="wallet">Wallet activity</option>
              </select>
            </label>
          ) : null}
        </div>
      </div>

      {tab === 'investor' && <GrowthTab api={api} filters={filters} refreshKey={refreshKey} />}
      {tab === 'operations' && <OperationsTab api={api} filters={filters} refreshKey={refreshKey} />}
      {tab === 'cafes' && <CafesTab api={api} filters={filters} refreshKey={refreshKey} />}
      {tab === 'gamers' && <GamersTab api={api} filters={filters} refreshKey={refreshKey} />}
      {tab === 'ledger' && <LedgerTab api={api} filters={filters} refreshKey={refreshKey} />}
    </section>
  );
}
