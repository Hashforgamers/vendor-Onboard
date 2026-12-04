'use client';

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, ExternalLink, RefreshCcw, Search, XCircle } from 'lucide-react';
import { Drawer, useMember } from '../ui';
import { PARTNER_CONSOLE_URL } from '../marketplace-partners';

// Marketplace product review queue. Partners add products on partners.hashforgamers.com; every new or edited
// product waits here until a Hash approver approves it (goes live) or rejects it with a note for the partner.
// Data goes through /api/marketplace/products (server-side, internal key).

type Approval = 'pending' | 'approved' | 'rejected';
type Variant = { id: string; sku?: string | null; title?: string | null; options?: Record<string, string>; stock: number; price_inr: number | null };
type Product = {
  product_id: string; vendor_id: string; vendor_name: string; title: string; description?: string | null; thumbnail?: string | null;
  gallery: string[]; approval: Approval; review_note: string; status: string; price_inr: number | null; stock: number;
  categories: string[]; specifications: Record<string, unknown>; variants: Variant[]; kind?: string; updated_at: string;
};
type Filter = Approval | 'all';

const LABEL: Record<Approval, string> = { pending: 'Pending review', approved: 'Live', rejected: 'Rejected' };
const TONE: Record<Approval, string> = { pending: 'warn', approved: 'good', rejected: 'bad' };

async function call<T>(init?: RequestInit): Promise<T> {
  const res = await fetch('/api/marketplace/products', { ...init, cache: 'no-store' });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { message: text.slice(0, 300) }; }
  if (!res.ok && res.status === 401 && (data.code === 'signed_out' || data.code === 'session_expired')) window.location.href = `/login?next=${encodeURIComponent(window.location.pathname + window.location.hash)}`;
  if (!res.ok) throw new Error(String(data.message || data.error || `Request failed (${res.status})`));
  return data as T;
}
const rupees = (n: number | null | undefined) => (n == null ? '–' : `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`);
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const specText = (v: unknown) => (Array.isArray(v) ? v.join(', ') : typeof v === 'object' && v ? JSON.stringify(v) : String(v ?? ''));

export default function ProductsPage() {
  // Approving or rejecting needs cafes.write (Owner, Admin, Operations); the marketplace proxy enforces the same roles.
  const canReview = useMember().can('cafes.write');
  const [rows, setRows] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [filter, setFilter] = useState<Filter>('pending');
  const [partner, setPartner] = useState('');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Product | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setRows((await call<{ products: Product[] }>()).products || []); }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to load products.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const pendingCount = useMemo(() => rows.filter((r) => r.approval === 'pending').length, [rows]);
  const partners = useMemo(() => [...new Map(rows.map((r) => [r.vendor_id, r.vendor_name])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [rows]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows
      .filter((r) => (filter === 'all' || r.approval === filter) && (!partner || r.vendor_id === partner))
      .filter((r) => !q || [r.title, r.vendor_name, ...r.categories, ...r.variants.map((v) => v.sku || '')].some((v) => v?.toLowerCase().includes(q)))
      // Oldest pending first, so the queue is worked in order; everything else newest first.
      .sort((a, b) => (filter === 'pending' ? a.updated_at.localeCompare(b.updated_at) : b.updated_at.localeCompare(a.updated_at)));
  }, [rows, filter, partner, query]);

  const reviewed = (p: Product, approval: Approval, note: string) => {
    setRows((list) => list.map((r) => (r.product_id === p.product_id ? { ...r, approval, review_note: note, updated_at: new Date().toISOString() } : r)));
    setOpen(null);
    setMessage(approval === 'approved' ? `${p.title} is approved and live on the marketplace.` : `${p.title} was rejected. ${p.vendor_name} can see your note in the partner dashboard.`);
  };

  return (
    <section className="page-stack">
      <div className="hero-row compact-hero">
        <div>
          <h1>Products</h1>
          <p>Marketplace products from partners. New and edited products wait here for approval before they go live.</p>
        </div>
        <div className="inline-actions">
          <button onClick={() => void load()} disabled={loading}><RefreshCcw size={15} /> Refresh</button>
          <a className="partner-console-link" href={PARTNER_CONSOLE_URL} target="_blank" rel="noreferrer"><ExternalLink size={15} /> Partner console</a>
        </div>
      </div>

      {message ? <div className="action-notice good">{message}</div> : null}
      {error ? <div className="action-notice bad">{error}</div> : null}
      {!canReview ? <div className="action-notice">Your role can view products. Approving or rejecting products needs an Operations, Admin or Owner account.</div> : null}

      <div className="contracts-toolbar">
        <div className="segmented-filter">
          {(['pending', 'approved', 'rejected', 'all'] as Filter[]).map((f) => (
            <button key={f} className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>
              {f === 'all' ? 'All' : LABEL[f]}{f === 'pending' && pendingCount ? <span className="count-badge">{pendingCount}</span> : null}
            </button>
          ))}
        </div>
        <div className="form-grid-compact products-filters">
          <label><span><Search size={13} /> Search</span><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Product, partner, category or SKU" /></label>
          <label>Partner<select value={partner} onChange={(e) => setPartner(e.target.value)}><option value="">All partners</option>{partners.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
        </div>
      </div>

      <div className="ops-table review-products-table">
        <div className="ops-head"><span>Product</span><span>Partner</span><span>Price</span><span>Stock</span><span>Status</span><span>Updated</span><span /></div>
        {loading && !rows.length ? <div className="empty-state">Loading products…</div> : null}
        {!loading && !shown.length && !error ? <div className="empty-state">{filter === 'pending' ? 'Nothing waiting for review.' : 'No products here.'}</div> : null}
        {shown.map((p) => (
          <div className="ops-row clickable" key={p.product_id} onClick={() => setOpen(p)}>
            <div className="product-cell">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {p.thumbnail || p.gallery[0] ? <img src={p.thumbnail || p.gallery[0]} alt="" /> : <span className="thumb-empty" />}
              <div><strong>{p.title}</strong><small>{p.categories.join(', ') || 'No category'}{p.variants.length > 1 ? ` · ${p.variants.length} variants` : ''}</small></div>
            </div>
            <span>{p.vendor_name}</span>
            <span>{rupees(p.price_inr)}</span>
            <span>{p.stock}</span>
            <span className={`status-pill ${TONE[p.approval]}`}>{LABEL[p.approval]}</span>
            <span>{when(p.updated_at)}</span>
            <span><button className="row-link" onClick={(e) => { e.stopPropagation(); setOpen(p); }}>{p.approval === 'pending' && canReview ? 'Review' : 'View'}</button></span>
          </div>
        ))}
      </div>

      {open ? <ReviewDrawer product={open} canReview={canReview} onClose={() => setOpen(null)} onReviewed={reviewed} /> : null}
    </section>
  );
}

function ReviewDrawer({ product: p, canReview, onClose, onReviewed }: { product: Product; canReview: boolean; onClose: () => void; onReviewed: (p: Product, approval: Approval, note: string) => void }) {
  const [note, setNote] = useState(p.approval === 'rejected' ? p.review_note : '');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const images = [...new Set([p.thumbnail, ...p.gallery].filter(Boolean) as string[])];
  const specs = Object.entries(p.specifications || {}).filter(([, v]) => specText(v).trim());

  const review = async (approval: 'approved' | 'rejected') => {
    if (approval === 'rejected' && note.trim().length < 3) return setError('Add a note telling the partner what to fix.');
    if (approval === 'approved' && !window.confirm(`Approve "${p.title}"? It goes live on the marketplace straight away.`)) return;
    setBusy(approval); setError('');
    try { await call({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'review', product_id: p.product_id, approval, review_note: note.trim() }) }); onReviewed(p, approval, note.trim()); }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to save the review.'); }
    finally { setBusy(''); }
  };

  return (
    <Drawer title={p.title} subtitle={<>{p.vendor_name} · <span className={`status-pill ${TONE[p.approval]}`}>{LABEL[p.approval]}</span></>} onClose={onClose} width={820}>
      <div className="contract-drawer">
        {error ? <div className="action-notice bad">{error}</div> : null}
        {canReview ? (
          <section className="contract-section sign-box">
            <h3>{p.approval === 'pending' ? 'Review this product' : 'Change the decision'}</h3>
            <label className="review-note">Note to partner{p.approval !== 'approved' ? ' (required to reject)' : ''}<textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Add a clear front photo and the warranty period" /></label>
            <div className="inline-actions">
              {p.approval !== 'approved' ? <button className="action-button primary compact" disabled={!!busy} onClick={() => void review('approved')}><CheckCircle2 size={15} /> {busy === 'approved' ? 'Approving…' : 'Approve & publish'}</button> : null}
              {p.approval !== 'rejected' ? <button className="danger" disabled={!!busy} onClick={() => void review('rejected')}><XCircle size={15} /> {busy === 'rejected' ? 'Rejecting…' : p.approval === 'approved' ? 'Unlist (reject)' : 'Reject'}</button> : null}
            </div>
          </section>
        ) : <p className="muted-note">Only owners, admins and operations can approve products.</p>}
        {p.approval === 'rejected' && p.review_note ? <div className="action-notice bad">Rejection note: {p.review_note}</div> : null}

        <section className="contract-section">
          <h3>Photos</h3>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {images.length ? <div className="review-gallery">{images.map((src) => <a key={src} href={src} target="_blank" rel="noreferrer"><img src={src} alt="" /></a>)}</div> : <p className="muted-note">No photos.</p>}
        </section>

        <section className="contract-section">
          <h3>Details</h3>
          <dl className="review-facts">
            <dt>Price</dt><dd>{rupees(p.price_inr)}</dd>
            <dt>Stock</dt><dd>{p.stock}</dd>
            <dt>Categories</dt><dd>{p.categories.join(', ') || '–'}</dd>
            <dt>Type</dt><dd>{p.kind || 'product'}</dd>
            <dt>Last updated</dt><dd>{when(p.updated_at)}</dd>
          </dl>
          {p.description ? <p className="review-description">{p.description}</p> : <p className="muted-note">No description.</p>}
        </section>

        {specs.length ? (
          <section className="contract-section">
            <h3>Specifications</h3>
            <dl className="review-facts">{specs.map(([k, v]) => <Fragment key={k}><dt>{k.replace(/_/g, ' ')}</dt><dd>{specText(v)}</dd></Fragment>)}</dl>
          </section>
        ) : null}

        {p.variants.length > 1 ? (
          <section className="contract-section">
            <h3>Variants</h3>
            <div className="ops-table review-variants">
              <div className="ops-head"><span>Variant</span><span>SKU</span><span>Price</span><span>Stock</span></div>
              {p.variants.map((v) => <div className="ops-row" key={v.id}><span>{Object.values(v.options || {}).join(' / ') || v.title || '–'}</span><span className="mono">{v.sku || '–'}</span><span>{rupees(v.price_inr)}</span><span>{v.stock}</span></div>)}
            </div>
          </section>
        ) : null}
      </div>
    </Drawer>
  );
}
