'use client';

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Copy, ExternalLink, RefreshCcw, Search, Send, XCircle } from 'lucide-react';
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
  // Smallest quantity a gaming cafe can buy in the dashboard Shop (B2B). null = nobody has set it yet, 1 = no minimum.
  min_order_qty?: number | null; min_qty_applies?: boolean; min_qty_missing?: boolean;
};
type MinQtyRequest = { vendor_id: string; sent_to: string[]; created_at: string; expires_at: string; answered_at: string | null };
type AskResult = { url: string; products: number; emailed: boolean; to: string[]; error: string | null };
type Filter = Approval | 'all' | 'missing_min';
const MAX_MIN_QTY = 1000;

const LABEL: Record<Approval, string> = { pending: 'Pending review', approved: 'Live', rejected: 'Rejected' };
const TONE: Record<Approval, string> = { pending: 'warn', approved: 'good', rejected: 'bad' };

const post = <T,>(body: unknown) => call<T>({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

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
  const [requests, setRequests] = useState<MinQtyRequest[]>([]);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const data = await call<{ products: Product[]; min_qty_requests?: MinQtyRequest[] }>();
      setRows(data.products || []); setRequests(data.min_qty_requests || []);
    }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to load products.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const pendingCount = useMemo(() => rows.filter((r) => r.approval === 'pending').length, [rows]);
  const missingCount = useMemo(() => rows.filter((r) => r.min_qty_missing).length, [rows]);
  const partners = useMemo(() => [...new Map(rows.map((r) => [r.vendor_id, r.vendor_name])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [rows]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows
      .filter((r) => (filter === 'all' || (filter === 'missing_min' ? r.min_qty_missing : r.approval === filter)) && (!partner || r.vendor_id === partner))
      .filter((r) => !q || [r.title, r.vendor_name, ...r.categories, ...r.variants.map((v) => v.sku || '')].some((v) => v?.toLowerCase().includes(q)))
      // Oldest pending first, so the queue is worked in order; everything else newest first.
      .sort((a, b) => (filter === 'pending' ? a.updated_at.localeCompare(b.updated_at) : b.updated_at.localeCompare(a.updated_at)));
  }, [rows, filter, partner, query]);

  const reviewed = (p: Product, approval: Approval, note: string) => {
    setRows((list) => list.map((r) => (r.product_id === p.product_id ? { ...r, approval, review_note: note, updated_at: new Date().toISOString() } : r)));
    setOpen(null);
    setMessage(approval === 'approved' ? `${p.title} is approved and live on the marketplace.` : `${p.title} was rejected. ${p.vendor_name} can see your note in the partner dashboard.`);
  };

  const minSaved = (saved: Record<string, number>) =>
    setRows((list) => list.map((r) => (r.product_id in saved ? { ...r, min_order_qty: saved[r.product_id], min_qty_missing: false } : r)));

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
          {(['pending', 'approved', 'rejected', 'missing_min', 'all'] as Filter[]).map((f) => (
            <button key={f} className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>
              {f === 'all' ? 'All' : f === 'missing_min' ? 'Min order missing' : LABEL[f]}{f === 'missing_min' && missingCount ? <span className="count-badge">{missingCount}</span> : null}{f === 'pending' && pendingCount ? <span className="count-badge">{pendingCount}</span> : null}
            </button>
          ))}
        </div>
        <div className="form-grid-compact products-filters">
          <label><span><Search size={13} /> Search</span><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Product, partner, category or SKU" /></label>
          <label>Partner<select value={partner} onChange={(e) => setPartner(e.target.value)}><option value="">All partners</option>{partners.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
        </div>
      </div>

      {filter === 'missing_min' && canReview && shown.length ? <MissingMinimums products={shown} requests={requests} onSaved={minSaved} onAsked={load} /> : null}

      <div className="ops-table review-products-table">
        <div className="ops-head"><span>Product</span><span>Partner</span><span>Price</span><span>Stock</span><span title="Smallest quantity a gaming cafe can buy (B2B)">Cafe min order</span><span>Status</span><span>Updated</span><span /></div>
        {loading && !rows.length ? <div className="empty-state">Loading products…</div> : null}
        {!loading && !shown.length && !error ? <div className="empty-state">{filter === 'pending' ? 'Nothing waiting for review.' : filter === 'missing_min' ? 'Every product sold to cafes has a minimum order quantity.' : 'No products here.'}</div> : null}
        {shown.map((p) => (
          <div className="ops-row clickable" key={p.product_id} onClick={() => setOpen(p)}>
            <div className="product-cell">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {p.thumbnail || p.gallery[0] ? <img loading="lazy" decoding="async" src={p.thumbnail || p.gallery[0]} alt="" /> : <span className="thumb-empty" />}
              <div><strong>{p.title}</strong><small>{p.categories.join(', ') || 'No category'}{p.variants.length > 1 ? ` · ${p.variants.length} variants` : ''}</small></div>
            </div>
            <span>{p.vendor_name}</span>
            <span>{rupees(p.price_inr)}</span>
            <span>{p.stock}</span>
            <MinQtyCell product={p} canEdit={canReview} onSaved={minSaved} />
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

// Minimum order quantity, edited right in the row: Enter or leaving the field saves, Escape cancels.
function MinQtyCell({ product: p, canEdit, onSaved }: { product: Product; canEdit: boolean; onSaved: (saved: Record<string, number>) => void }) {
  const stored = p.min_order_qty == null ? '' : String(p.min_order_qty);
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!p.min_qty_applies) return <span title="Only for physical products sold to gaming cafes (B2B or B2B2C)">–</span>;
  if (!canEdit) return <span>{p.min_order_qty ?? 'Not set'}</span>;

  const save = async () => {
    if (draft === null || busy) return;
    const value = Number(draft);
    if (draft.trim() === '' || draft === stored) { setDraft(null); setError(''); return; }
    if (!Number.isInteger(value) || value < 1 || value > MAX_MIN_QTY) return setError(`Use 1 to ${MAX_MIN_QTY}`);
    setBusy(true); setError('');
    try { await post({ action: 'set_min_qty', items: [{ product_id: p.product_id, min_order_qty: value }] }); onSaved({ [p.product_id]: value }); setDraft(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Not saved'); }
    finally { setBusy(false); }
  };
  return (
    <span className="min-qty-cell" onClick={(e) => e.stopPropagation()}>
      <input
        type="number" min={1} max={MAX_MIN_QTY} step={1} inputMode="numeric" placeholder="Set" disabled={busy}
        className={p.min_qty_missing ? 'missing' : ''} aria-label={`Minimum order quantity for ${p.title}`} title="1 means no minimum"
        value={draft ?? stored} onChange={(e) => { setDraft(e.target.value); setError(''); }} onBlur={() => void save()}
        onKeyDown={(e) => { if (e.key === 'Enter') void save(); if (e.key === 'Escape') { setDraft(null); setError(''); } }}
      />
      {error ? <small role="alert">{error}</small> : null}
    </span>
  );
}

// Shown on the "Min order missing" filter: ask each partner by email, or mark everything listed as no minimum.
function MissingMinimums({ products, requests, onSaved, onAsked }: { products: Product[]; requests: MinQtyRequest[]; onSaved: (saved: Record<string, number>) => void; onAsked: () => Promise<void> }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [asked, setAsked] = useState<Record<string, AskResult>>({});
  const [copied, setCopied] = useState('');
  const groups = [...products.reduce((m, p) => m.set(p.vendor_id, { id: p.vendor_id, name: p.vendor_name, count: (m.get(p.vendor_id)?.count || 0) + 1 }), new Map<string, { id: string; name: string; count: number }>()).values()];

  const ask = async (vendorIds: string[]) => {
    setBusy(vendorIds.length > 1 ? 'all' : vendorIds[0]); setError('');
    const failed: string[] = [];
    for (const id of vendorIds) {
      try { const { result } = await post<{ result: AskResult }>({ action: 'request_min_qty', vendor_id: id }); setAsked((a) => ({ ...a, [id]: result })); }
      catch (e) { failed.push(`${groups.find((g) => g.id === id)?.name}: ${e instanceof Error ? e.message : 'not sent'}`); }
    }
    if (failed.length) setError(failed.join(' · '));
    await onAsked();
    setBusy('');
  };
  const noMinimum = async () => {
    if (!window.confirm(`Mark the ${products.length} product${products.length === 1 ? '' : 's'} listed here as "no minimum"?`)) return;
    setBusy('ones'); setError('');
    try {
      for (let i = 0; i < products.length; i += 500) {
        const items = products.slice(i, i + 500).map((p) => ({ product_id: p.product_id, min_order_qty: 1 }));
        await post({ action: 'set_min_qty', items });
        onSaved(Object.fromEntries(items.map((x) => [x.product_id, 1])));
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'Not saved.'); }
    finally { setBusy(''); }
  };
  const copy = async (id: string, url: string) => {
    try { await navigator.clipboard.writeText(url); setCopied(id); } catch { window.prompt('Copy this link', url); }
  };

  return (
    <div className="min-qty-panel">
      <div className="min-qty-head">
        <div><strong>Fill in the missing minimums</strong><p>This is the smallest quantity a gaming cafe can buy. Type it in the Cafe min order column below, or ask the partner. They get a link that shows only these products, with no sign-in.</p></div>
        <div className="inline-actions">
          {groups.length > 1 ? <button className="action-button primary compact" disabled={!!busy} onClick={() => void ask(groups.map((g) => g.id))}><Send size={14} /> {busy === 'all' ? 'Sending…' : `Ask all ${groups.length} partners`}</button> : null}
          <button disabled={!!busy} onClick={() => void noMinimum()}>{busy === 'ones' ? 'Saving…' : 'Mark all as no minimum'}</button>
        </div>
      </div>
      {error ? <div className="action-notice bad">{error}</div> : null}
      {groups.map((g) => {
        const result = asked[g.id], last = requests.find((r) => r.vendor_id === g.id);
        return (
          <div className="min-qty-partner" key={g.id}>
            <div>
              <strong>{g.name}</strong>
              <small>
                {g.count} missing
                {result ? (result.emailed ? ` · Emailed ${result.to.join(', ')}` : ` · Email not sent (${result.error}). Copy the link and share it yourself.`)
                  : last ? ` · ${last.sent_to.length ? 'Asked' : 'Link created'} ${when(last.created_at)}` : ''}
              </small>
            </div>
            <div className="inline-actions">
              {result ? <button onClick={() => void copy(g.id, result.url)}><Copy size={14} /> {copied === g.id ? 'Copied' : 'Copy link'}</button> : null}
              <button disabled={!!busy} onClick={() => void ask([g.id])}><Send size={14} /> {busy === g.id ? 'Sending…' : result || last ? 'Ask again' : 'Ask partner'}</button>
            </div>
          </div>
        );
      })}
    </div>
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
          {images.length ? <div className="review-gallery">{images.map((src) => <a key={src} href={src} target="_blank" rel="noreferrer"><img loading="lazy" decoding="async" src={src} alt="" /></a>)}</div> : <p className="muted-note">No photos.</p>}
        </section>

        <section className="contract-section">
          <h3>Details</h3>
          <dl className="review-facts">
            <dt>Price</dt><dd>{rupees(p.price_inr)}</dd>
            <dt>Stock</dt><dd>{p.stock}</dd>
            {p.min_qty_applies ? <><dt>Cafe minimum order</dt><dd>{p.min_order_qty == null ? 'Not set' : p.min_order_qty === 1 ? 'No minimum' : p.min_order_qty}</dd></> : null}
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
