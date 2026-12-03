'use client';

import { useEffect, useState } from 'react';
import { apiRequest } from '../lib';
import { EmptyState, Notice, Pill, errorText, formatDate } from '../ui';

type Issue = { id: number; vendor_id: number; cafe_name: string; message: string; status: string; created_at?: string };

/** Issues cafes raised from their dashboard (latest 200). */
export default function SupportIssues() {
  const [issues, setIssues] = useState<Issue[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    apiRequest<{ issues: Issue[] }>('admin/support-issues').then((result) => setIssues(result.issues)).catch((e) => { setIssues([]); setError(errorText(e, 'Unable to load issues')); });
  }, []);
  return (
    <section className="cx-card">
      <div className="cx-card-head"><div><h2>Cafe support issues</h2><p>Raised by cafes from their dashboard. Newest first.</p></div></div>
      <Notice tone="bad">{error}</Notice>
      {issues === null ? <p className="cx-muted">Loading…</p> : issues.length ? (
        <ul className="cx-list">
          {issues.map((issue) => (
            <li key={issue.id}>
              <div><strong>#{issue.id} · {issue.cafe_name}</strong><small>{formatDate(issue.created_at, true)}</small><p>{issue.message}</p></div>
              <Pill tone={issue.status === 'open' ? 'warn' : 'neutral'}>{issue.status}</Pill>
            </li>
          ))}
        </ul>
      ) : !error ? <EmptyState title="No support issues" /> : null}
    </section>
  );
}
