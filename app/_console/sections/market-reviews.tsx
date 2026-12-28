'use client';

/* Customer reviews of marketplace products. A review shows in the shop only after Hash publishes it. */

import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCcw, Star } from 'lucide-react';
import { classNames } from '../lib';
import { marketplacePost, marketplaceRequest, type Partner } from '../marketplace-api';
import { EmptyState, Notice, PageHeader, Pager, Pill, Segmented, SkeletonRows, errorText, formatDate, useMember } from '../ui';

type Status = 'pending' | 'approved' | 'rejected' | 'withdrawn';
type Review = { id: string; product_title: string | null; product_id: string; vendor_id: string; rating: number; title: string; body: string; status: Status; revision: number; moderation_note?: string; created_at: string; updated_at: string };
const PER_PAGE = 20;
const LABEL: Record<Status, string> = { pending: 'To check', approved: 'Published', rejected: 'Hidden', withdrawn: 'Withdrawn by customer' };
const TONE: Record<Status, string> = { pending: 'warn', approved: 'good', rejected: 'bad', withdrawn: 'neutral' };

export default function MarketReviews() {
  const canReview = useMember().can('cafes.write');
  const [status, setStatus] = useState<Status | 'all'>('pending');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ reviews: Review[]; count: number } | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const latest = useRef(0);
  useEffect(() => { marketplaceRequest<{ partners: Partner[] }>('partners').then((d) => setNames(Object.fromEntries((d.partners || []).map((p) => [p.id, p.name])))).catch(() => undefined); }, []);
  const load = useCallback(async () => {
    const turn = ++latest.current;
    setLoading(true);
    try { const next = await marketplaceRequest<{ reviews: Review[]; count: number }>(`reviews?status=${status}&limit=${PER_PAGE}&offset=${(page - 1) * PER_PAGE}`); if (turn === latest.current) setData(next); }
    catch (e) { if (turn === latest.current) { setData(null); setError(errorText(e, 'Could not load the reviews.')); } } finally { if (turn === latest.current) setLoading(false); }
  }, [status, page]);
  useEffect(() => { void load(); }, [load]);

  const decide = async (r: Review, next: 'approved' | 'rejected', note: string) => {
    setError(''); setNotice('');
    try { await marketplacePost('reviews', { id: r.id, revision: r.revision, status: next, note }); setNotice(next === 'approved' ? 'Review published. Customers see it on the product.' : 'Review hidden. The customer can read your reason.'); await load(); return true; }
    catch (e) { setError(errorText(e, 'That did not work.')); return false; }
  };

  return (
    <div className="cx-stack">
      <PageHeader title="Reviews" actions={<button className="cx-button ghost" disabled={loading} onClick={() => { setError(''); void load(); }}><RefreshCcw size={15} className={loading ? 'spin' : ''} /> Refresh</button>} />
      <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
      <Notice tone="good" onClose={() => setNotice('')}>{notice}</Notice>
      <Segmented label="Review status" value={status} onChange={(id) => { setStatus(id); setPage(1); setData(null); }} options={[
        { id: 'pending', label: 'To check', count: status === 'pending' ? data?.count : undefined }, { id: 'approved', label: 'Published' }, { id: 'rejected', label: 'Hidden' }, { id: 'withdrawn', label: 'Withdrawn' }, { id: 'all', label: 'All' }]} />
      <section className="cx-card flush" aria-busy={loading}>
        {!data ? (error ? null : <SkeletonRows rows={4} columns={3} />) : data.reviews.map((r) => <ReviewRow key={`${r.id}:${r.revision}`} r={r} partner={names[r.vendor_id]} editable={canReview} decide={decide} />)}
        {data && !data.reviews.length ? <EmptyState title={status === 'pending' ? 'All caught up' : 'No reviews here'}>{status === 'pending' ? 'New and edited reviews wait here before customers see them.' : 'Customers can write one after they confirm delivery.'}</EmptyState> : null}
        <Pager pagination={data ? { page, per_page: PER_PAGE, total: data.count, total_pages: Math.ceil(data.count / PER_PAGE) } : null} onPage={setPage} loading={loading} />
      </section>
    </div>
  );
}

function ReviewRow({ r, partner, editable, decide }: { r: Review; partner?: string; editable: boolean; decide: (r: Review, next: 'approved' | 'rejected', note: string) => Promise<boolean> }) {
  const [hiding, setHiding] = useState(false); const [note, setNote] = useState(''); const [busy, setBusy] = useState(false);
  const send = async (next: 'approved' | 'rejected') => { setBusy(true); if (!(await decide(r, next, next === 'rejected' ? note.trim() : ''))) setBusy(false); };
  return (
    <article className="mk-review">
      <div>
        <span className="mk-stars" role="img" aria-label={`${r.rating} out of 5`}>{[1, 2, 3, 4, 5].map((n) => <Star key={n} size={15} className={classNames(n <= r.rating && 'on')} />)}</span>
        {r.title ? <h3>{r.title}</h3> : null}
        <p>{r.body}</p>
        <small>{r.product_title || r.product_id}{partner ? `, sold by ${partner}` : ''}. Verified buyer, {formatDate(r.updated_at)}</small>
        {r.moderation_note ? <small>Your note: {r.moderation_note}</small> : null}
      </div>
      <div className="mk-review-side">
        <Pill tone={TONE[r.status]}>{LABEL[r.status]}</Pill>
        {editable && r.status !== 'withdrawn' && !hiding ? <div className="cx-row-actions">
          {r.status !== 'approved' ? <button className="cx-button small primary" disabled={busy} onClick={() => void send('approved')}>Publish</button> : null}
          {r.status !== 'rejected' ? <button className="cx-button small" disabled={busy} onClick={() => setHiding(true)}>Hide</button> : null}
        </div> : null}
      </div>
      {hiding ? <form className="mk-review-form" onSubmit={(e) => { e.preventDefault(); void send('rejected'); }}>
        <label className="cx-field">Reason, seen by the customer<input autoFocus required minLength={5} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="It shares a phone number" /></label>
        <p className="cx-muted">Hide spam, abuse or private information. A low rating alone is not a reason.</p>
        <div className="cx-form-actions"><button type="button" className="cx-button ghost" onClick={() => setHiding(false)}>Cancel</button><button className="cx-button danger" disabled={busy || note.trim().length < 5}>Hide review</button></div>
      </form> : null}
    </article>
  );
}
