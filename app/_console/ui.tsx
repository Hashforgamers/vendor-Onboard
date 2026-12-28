'use client';

import { Component, createContext, useContext, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import { covers, type Area } from '../lib/areas';
import { classNames } from './lib';

/* ---------- signed-in member ---------- */

export type Role = 'owner' | 'admin' | 'operations' | 'finance' | 'viewer';
export type Member = {
  id: number;
  email: string;
  name: string;
  role: Role;
  role_label: string;
  permissions: string[];
  must_change_password: boolean;
  last_login_at?: string | null;
  areas?: string[] | null;
};

export const MemberContext = createContext<Member | null>(null);

export function useMember() {
  const member = useContext(MemberContext);
  return {
    member,
    can: (permission: string) => Boolean(member?.permissions.includes(permission)),
    /** Whether this member's account covers a vertical. */
    inArea: (area: Area) => covers(member, area),
  };
}

/* ---------- data helpers ---------- */

export type Pagination = { page: number; per_page: number; total: number; total_pages: number };

/** Value that only updates after the user stops typing. */
export function useDebounced<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

export function errorText(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

export function formatDate(value?: string | null, withTime = false) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-IN', withTime
    ? { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }
    : { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
}

export function relativeTime(value?: string | null) {
  if (!value) return '—';
  const diff = new Date(value).getTime() - Date.now();
  if (Number.isNaN(diff)) return '—';
  const abs = Math.abs(diff);
  const units: Array<[number, Intl.RelativeTimeFormatUnit]> = [[86_400_000, 'day'], [3_600_000, 'hour'], [60_000, 'minute']];
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  for (const [ms, unit] of units) {
    if (abs >= ms || unit === 'minute') return rtf.format(Math.round(diff / ms), unit);
  }
  return '—';
}

export function initials(name = '') {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || '#';
}

/* ---------- layout pieces ---------- */

export function PageHeader({ eyebrow, title, description, actions }: { eyebrow?: string; title: string; description?: string; actions?: React.ReactNode }) {
  return (
    // Breadcrumbs already name the section; screens keep just a title and their actions.
    <header className="cx-page-header" data-eyebrow={eyebrow || undefined} title={description || undefined}>
      <h1>{title}</h1>
      {actions ? <div className="cx-header-actions">{actions}</div> : null}
    </header>
  );
}

export function StatCard({ label, value, hint, tone = 'neutral', icon: Icon, onClick, loading }: {
  label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: 'neutral' | 'good' | 'warn' | 'bad' | 'accent';
  icon?: React.ComponentType<{ size?: number }>; onClick?: () => void; loading?: boolean;
}) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag className={classNames('cx-stat', `tone-${tone}`, onClick && 'clickable')} onClick={onClick} type={onClick ? 'button' : undefined}>
      <div className="cx-stat-top">
        <span>{label}</span>
        {Icon ? <i><Icon size={16} /></i> : null}
      </div>
      <strong>{loading ? <span className="cx-skeleton" style={{ width: 56, height: 26 }} /> : value}</strong>
      {hint ? <small>{hint}</small> : null}
    </Tag>
  );
}

export function Pill({ tone = 'neutral', children }: { tone?: string; children: React.ReactNode }) {
  return <span className={classNames('cx-pill', `tone-${tone}`)}>{children}</span>;
}

export function Notice({ tone = 'info', children, onClose }: { tone?: 'info' | 'good' | 'bad' | 'warn'; children: React.ReactNode; onClose?: () => void }) {
  if (!children) return null;
  return (
    <div className={classNames('cx-notice', `tone-${tone}`)} role={tone === 'bad' ? 'alert' : 'status'}>
      <span>{children}</span>
      {onClose ? <button type="button" aria-label="Dismiss" onClick={onClose}><X size={14} /></button> : null}
    </div>
  );
}

/** One broken page must not take the menu down with it. Give it a key per page, so opening another page starts clean. */
export class PageBoundary extends Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return <EmptyState title="This page could not be shown" action={<button type="button" className="cx-button" onClick={() => this.setState({ failed: false })}>Try again</button>}>The server sent something the page did not expect. The other pages still work.</EmptyState>;
  }
}

export function EmptyState({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="cx-empty">
      <strong>{title}</strong>
      {children ? <p>{children}</p> : null}
      {action}
    </div>
  );
}

export function SkeletonRows({ rows = 6, columns = 5 }: { rows?: number; columns?: number }) {
  return (
    <div className="cx-skeleton-rows" aria-label="Loading">
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="cx-skeleton-row" style={{ gridTemplateColumns: `repeat(${columns}, 1fr)` }}>
          {Array.from({ length: columns }).map((__, c) => <span key={c} className="cx-skeleton" />)}
        </div>
      ))}
    </div>
  );
}

export function SearchField({ value, onChange, placeholder, autoFocus }: { value: string; onChange: (value: string) => void; placeholder: string; autoFocus?: boolean }) {
  return (
    <label className="cx-search">
      <Search size={15} />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} autoFocus={autoFocus} />
      {value ? <button type="button" aria-label="Clear search" onClick={() => onChange('')}><X size={13} /></button> : null}
    </label>
  );
}

export function Segmented<T extends string>({ value, onChange, options, label }: {
  value: T; onChange: (value: T) => void; options: Array<{ id: T; label: string; count?: number }>; label: string;
}) {
  return (
    <div className="cx-segmented" role="tablist" aria-label={label}>
      {options.map((option) => (
        <button key={option.id} type="button" role="tab" aria-selected={value === option.id} className={value === option.id ? 'active' : ''} onClick={() => onChange(option.id)}>
          {option.label}
          {option.count !== undefined ? <em>{option.count.toLocaleString('en-IN')}</em> : null}
        </button>
      ))}
    </div>
  );
}

export function Pager({ pagination, onPage, loading }: { pagination?: Pagination | null; onPage: (page: number) => void; loading?: boolean }) {
  if (!pagination || pagination.total === 0) return null;
  const start = (pagination.page - 1) * pagination.per_page + 1;
  const end = Math.min(pagination.total, pagination.page * pagination.per_page);
  return (
    <div className="cx-pager">
      <span>{start.toLocaleString('en-IN')}–{end.toLocaleString('en-IN')} of {pagination.total.toLocaleString('en-IN')}</span>
      <div>
        <button type="button" aria-label="Previous page" disabled={loading || pagination.page <= 1} onClick={() => onPage(pagination.page - 1)}><ChevronLeft size={16} /></button>
        <b>Page {pagination.page} of {Math.max(1, pagination.total_pages)}</b>
        <button type="button" aria-label="Next page" disabled={loading || pagination.page >= pagination.total_pages} onClick={() => onPage(pagination.page + 1)}><ChevronRight size={16} /></button>
      </div>
    </div>
  );
}

export function Drawer({ title, subtitle, onClose, children, width = 760, actions }: {
  title: React.ReactNode; subtitle?: React.ReactNode; onClose: () => void; children: React.ReactNode; width?: number; actions?: React.ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // With one drawer over another, Escape closes only the top one.
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && [...document.querySelectorAll('.cx-drawer')].at(-1) === panel.current) onClose(); };
    window.addEventListener('keydown', onKey);
    panel.current?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = previous; };
  }, [onClose]);
  return (
    <div className="cx-drawer-backdrop" onClick={onClose}>
      <div className="cx-drawer" style={{ maxWidth: width }} ref={panel} tabIndex={-1} role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
        <div className="cx-drawer-head">
          <div><h2>{title}</h2>{subtitle ? <p>{subtitle}</p> : null}</div>
          <div className="cx-drawer-actions">{actions}<button type="button" className="cx-icon-button" aria-label="Close" onClick={onClose}><X size={18} /></button></div>
        </div>
        <div className="cx-drawer-body">{children}</div>
      </div>
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, tabs }: { value: T; onChange: (value: T) => void; tabs: Array<{ id: T; label: string; badge?: number | string | null; hidden?: boolean }> }) {
  return (
    <div className="cx-tabs" role="tablist">
      {tabs.filter((tab) => !tab.hidden).map((tab) => (
        <button key={tab.id} type="button" role="tab" aria-selected={value === tab.id} className={value === tab.id ? 'active' : ''} onClick={() => onChange(tab.id)}>
          {tab.label}{tab.badge ? <em>{tab.badge}</em> : null}
        </button>
      ))}
    </div>
  );
}
