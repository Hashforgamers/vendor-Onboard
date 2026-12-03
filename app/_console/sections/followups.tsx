'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Plus, RefreshCcw } from 'lucide-react';
import { apiRequest } from '../lib';
import type { SectionProps } from '../shell';
import { EmptyState, Notice, PageHeader, Pager, Pagination, SearchField, Segmented, SkeletonRows, errorText, useDebounced, useMember } from '../ui';
import { Followup, FollowupForm, FollowupItem, KIND_LABELS } from './cafe-followups';
import SupportIssues from './support-issues';

type View = 'open' | 'done' | 'support';
type Due = '' | 'overdue' | 'today' | 'upcoming';

export default function FollowupsSection({ navigate, tab }: SectionProps) {
  const { can } = useMember();
  const [view, setView] = useState<View>(tab === 'support' ? 'support' : tab === 'done' ? 'done' : 'open');
  const [due, setDue] = useState<Due>(tab === 'overdue' ? 'overdue' : '');
  const [kind, setKind] = useState('');
  const [mine, setMine] = useState(false);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<Followup[] | null>(null);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [counts, setCounts] = useState<{ open: number; overdue: number; due_today: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [members, setMembers] = useState<Array<{ id: number; name: string }>>([]);
  const debounced = useDebounced(search.trim(), 300);
  const request = useRef(0);

  useEffect(() => { setPage(1); }, [view, due, kind, mine, debounced]);

  const load = useCallback(async () => {
    if (view === 'support') return;
    const id = ++request.current;
    setLoading(true);
    const params = new URLSearchParams({ status: view, page: String(page), per_page: '25' });
    if (view === 'open' && due) params.set('due', due);
    if (kind) params.set('kind', kind);
    if (mine) params.set('assigned_to', 'me');
    if (debounced) params.set('search', debounced);
    try {
      const data = await apiRequest<{ followups: Followup[]; pagination: Pagination }>(`admin/followups?${params}`);
      if (id === request.current) { setRows(data.followups); setPagination(data.pagination); }
    } catch (e) { if (id === request.current) { setRows([]); setError(errorText(e, 'Could not load follow-ups.')); } }
    finally { if (id === request.current) setLoading(false); }
  }, [view, page, due, kind, mine, debounced]);
  useEffect(() => { void load(); }, [load]);

  const loadCounts = useCallback(() => {
    apiRequest<{ followups: { open: number; overdue: number; due_today: number } }>('admin/console/summary').then((s) => setCounts(s.followups)).catch(() => undefined);
  }, []);
  useEffect(() => { loadCounts(); }, [loadCounts]);
  useEffect(() => {
    if (can('team.manage')) apiRequest<{ users: Array<{ id: number; name: string; is_active: boolean }> }>('admin/team-users').then((d) => setMembers(d.users.filter((u) => u.is_active))).catch(() => undefined);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onChange = (next: Followup | null, message?: string) => {
    if (next) setRows((current) => current?.map((row) => row.id === next.id ? next : row).filter((row) => view === 'open' ? row.status === 'open' : row.status !== 'open') || current);
    if (message) setNotice(message);
    loadCounts();
  };

  return (
    <div className="cx-stack">
      <PageHeader
        eyebrow="Cafes"
        title="Follow-ups"
        description="Everything the team has to chase: missing documents, onboarding steps, payments and callbacks."
        actions={<>
          <button className="cx-button ghost" onClick={() => { void load(); loadCounts(); }} disabled={loading}><RefreshCcw size={15} className={loading ? 'spin' : ''} /> Refresh</button>
          {can('cafes.write') ? <button className="cx-button primary" onClick={() => setShowForm(true)}><Plus size={15} /> New follow-up</button> : null}
        </>}
      />
      <Notice tone="good" onClose={() => setNotice('')}>{notice}</Notice>
      <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
      {showForm ? <section className="cx-card"><FollowupForm members={members} onCancel={() => setShowForm(false)} onSaved={() => { setShowForm(false); setNotice('Follow-up added.'); void load(); loadCounts(); }} /></section> : null}

      <div className="cx-toolbar">
        <Segmented label="Follow-up view" value={view} onChange={setView} options={[
          { id: 'open', label: 'Open', count: counts?.open },
          { id: 'done', label: 'Done' },
          { id: 'support', label: 'Support issues' },
        ]} />
        {view !== 'support' ? (
          <div className="cx-toolbar-right">
            <SearchField value={search} onChange={setSearch} placeholder="Title, cafe or owner" />
            <select className="cx-select" aria-label="Type" value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="">All types</option>{Object.entries(KIND_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
            <label className="cx-check"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Mine</label>
          </div>
        ) : null}
      </div>

      {view === 'open' ? (
        <div className="cx-chips">
          {([['', 'All open'], ['overdue', `Overdue${counts ? ` · ${counts.overdue}` : ''}`], ['today', `Due today${counts ? ` · ${counts.due_today}` : ''}`], ['upcoming', 'Upcoming']] as Array<[Due, string]>).map(([id, label]) => (
            <button key={id || 'all'} type="button" className={due === id ? 'active' : ''} onClick={() => setDue(id)}>{label}</button>
          ))}
        </div>
      ) : null}

      {view === 'support' ? <SupportIssues /> : (
        <section className="cx-card flush">
          {rows === null ? <SkeletonRows rows={6} columns={3} /> : rows.length ? (
            <ul className="cx-followup-list padded">
              {rows.map((f) => <FollowupItem key={f.id} followup={f} canWrite={can('cafes.write')} showCafe onOpenCafe={(vendorId) => navigate('cafes', { vendorId })} onChange={onChange} />)}
            </ul>
          ) : <EmptyState title={view === 'open' ? 'Nothing to chase' : 'No completed follow-ups yet'}>{view === 'open' ? 'When you request documents or information from a cafe, a follow-up opens here automatically.' : null}</EmptyState>}
          <Pager pagination={pagination} onPage={setPage} loading={loading} />
        </section>
      )}
    </div>
  );
}
