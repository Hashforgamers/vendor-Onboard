'use client';

/* Shop categories, and the details partners fill in for products in each one. */

import { useCallback, useEffect, useState } from 'react';
import { Plus, RefreshCcw, Trash2 } from 'lucide-react';
import { marketplacePost, marketplaceRequest } from '../marketplace-api';
import { Drawer, EmptyState, Notice, PageHeader, Pill, SkeletonRows, errorText, useMember } from '../ui';
import { canVary, slug, toSpec, type SpecDraft, type Specification } from './market-lib';

type Category = { id: string; name: string; handle: string; description: string; is_active: boolean; rank: number; specifications: Specification[] };

export default function MarketCategories() {
  const canEdit = useMember().can('cafes.write');
  const [rows, setRows] = useState<Category[] | null>(null);
  const [open, setOpen] = useState<Category | 'new' | null>(null);
  const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const load = useCallback(async () => {
    setLoading(true);
    try { setRows((await marketplaceRequest<{ categories: Category[] }>('categories')).categories || []); } catch (e) { setError(errorText(e, 'Could not load the categories.')); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const close = useCallback(() => setOpen(null), []);
  return (
    <div className="cx-stack">
      <PageHeader title="Categories" actions={<>
        <button className="cx-button ghost" disabled={loading} onClick={() => { setError(''); void load(); }}><RefreshCcw size={15} className={loading ? 'spin' : ''} /> Refresh</button>
        {canEdit ? <button className="cx-button primary" onClick={() => setOpen('new')}><Plus size={15} /> Add category</button> : null}
      </>} />
      <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
      <Notice tone="good" onClose={() => setNotice('')}>{notice}</Notice>
      <section className="cx-card flush"><div className="cx-table">
        <div className="cx-tr head cols-mk-cat"><span>Category</span><span>In the shop</span><span>Product details asked</span><span>Order</span></div>
        {!rows ? (error ? null : <SkeletonRows rows={5} columns={4} />) : rows.map((c) => (
          <button type="button" className="cx-tr cols-mk-cat" key={c.id} onClick={() => setOpen(c)}>
            <span className="cx-cell-main"><strong>{c.name}</strong>{c.description ? <small>{c.description}</small> : null}</span>
            <span><Pill tone={c.is_active ? 'good' : 'neutral'}>{c.is_active ? 'Shown' : 'Hidden'}</Pill></span>
            <span className="cx-cell-main"><small>{c.specifications.length ? c.specifications.map((s) => s.label).join(', ') : 'None'}</small></span>
            <span>{c.rank}</span>
          </button>))}
        {rows && !rows.length ? <EmptyState title="No categories yet">Partners choose one of these for each product.</EmptyState> : null}
      </div></section>
      {open ? <CategoryDrawer key={open === 'new' ? 'new' : open.id} category={open === 'new' ? null : open} rank={rows?.length || 0} editable={canEdit} onClose={close}
        onSaved={(name) => { setOpen(null); setNotice(`${name} saved.`); void load(); }} /> : null}
    </div>
  );
}

const TYPES: Array<[Specification['type'], string]> = [['text', 'Text'], ['number', 'Number'], ['select', 'One choice'], ['multi', 'Several choices'], ['boolean', 'Yes or no']];

function CategoryDrawer({ category: c, rank, editable, onClose, onSaved }: { category: Category | null; rank: number; editable: boolean; onClose: () => void; onSaved: (name: string) => void }) {
  const [form, setForm] = useState({ name: c?.name || '', handle: c?.handle || '', description: c?.description || '', rank: String(c?.rank ?? rank), is_active: c?.is_active ?? true });
  const [specs, setSpecs] = useState<SpecDraft[]>(() => (c?.specifications || []).map((s) => ({ ...s, choices: s.choices.join(', ') })));
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const change = (i: number, next: Partial<SpecDraft>) => setSpecs((list) => list.map((s, n) => (n === i ? { ...s, ...next } : s)));
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    try {
      await marketplacePost('categories', { ...(c ? { id: c.id } : {}), name: form.name.trim(), handle: form.handle || slug(form.name), description: form.description.trim(), rank: Number(form.rank) || 0, is_active: form.is_active, specifications: specs.map(toSpec) });
      onSaved(form.name.trim());
    } catch (err) { setError(errorText(err, 'Could not save the category.')); setBusy(false); }
  };
  return (
    <Drawer title={c ? c.name : 'Add category'} onClose={onClose}>
      <form className="cx-stack" onSubmit={save}>
        <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
        <fieldset className="cx-stack cx-fieldset-plain" disabled={!editable || busy}>
          <section className="cx-card">
            <div className="cx-form-grid">
              <label className="cx-field">Name<input required minLength={2} maxLength={100} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
              <label className="cx-field">Position in the shop<input type="number" min={0} max={10000} value={form.rank} onChange={(e) => setForm({ ...form, rank: e.target.value })} /></label>
              <label className="cx-field span-2">Description<input maxLength={1000} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
              <label className="cx-field span-2">Link name<input pattern="[a-z0-9]+(-[a-z0-9]+)*" title="Small letters, numbers and single hyphens" maxLength={100} value={form.handle} placeholder={slug(form.name)} onChange={(e) => setForm({ ...form, handle: e.target.value })} />{c ? <small>The app uses this. Changing it breaks old links.</small> : null}</label>
            </div>
            <label className="cx-switch"><input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} /><span /> Show this category in the shop</label>
            {c?.is_active && !form.is_active ? <p className="cx-muted">Its products stay live. Only the category filter goes away.</p> : null}
          </section>
          <section className="cx-card">
            <div className="cx-card-head"><div><h2>Product details</h2><p>What partners fill in for products in this category.</p></div>{editable ? <button type="button" className="cx-button small" onClick={() => setSpecs([...specs, { key: '', label: '', type: 'text', choices: '', unit: '', required: false, filterable: false, variant: false }])}><Plus size={14} /> Add detail</button> : null}</div>
            {specs.length ? specs.map((s, i) => (
              <div className="mk-spec" key={i}>
                <label className="cx-field">Name<input required maxLength={100} value={s.label} onChange={(e) => change(i, { label: e.target.value })} /></label>
                <label className="cx-field">Answer<select value={s.type} onChange={(e) => change(i, { type: e.target.value as Specification['type'], variant: false })}>{TYPES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
                <label className="cx-field">Unit<input maxLength={30} value={s.unit} onChange={(e) => change(i, { unit: e.target.value })} /></label>
                <button type="button" className="cx-icon-button" aria-label={`Remove ${s.label || 'detail'}`} onClick={() => setSpecs(specs.filter((_, n) => n !== i))}><Trash2 size={15} /></button>
                {s.type !== 'number' && s.type !== 'boolean' ? <label className="cx-field wide">{s.type === 'text' ? 'Suggestions, with commas between (optional)' : 'Choices, with commas between'}<input required={s.type !== 'text'} value={s.choices} onChange={(e) => change(i, { choices: e.target.value })} /></label> : null}
                <div className="mk-spec-flags">
                  <label className="cx-check"><input type="checkbox" checked={s.required} onChange={(e) => change(i, { required: e.target.checked })} /> Required</label>
                  <label className="cx-check"><input type="checkbox" checked={s.filterable} onChange={(e) => change(i, { filterable: e.target.checked })} /> Customers can filter by it</label>
                  {canVary(s.type) ? <label className="cx-check"><input type="checkbox" checked={s.variant} onChange={(e) => change(i, { variant: e.target.checked })} /> Can make variants</label> : null}
                </div>
              </div>)) : <p className="cx-muted">None yet. Partners fill in only the name, photos, price and stock.</p>}
          </section>
        </fieldset>
        {editable ? <div className="cx-form-actions"><button type="button" className="cx-button ghost" onClick={onClose}>Cancel</button><button className="cx-button primary" disabled={busy}>{busy ? 'Saving…' : 'Save category'}</button></div> : <p className="cx-muted">Changing categories needs an Operations, Admin or Owner account.</p>}
      </form>
    </Drawer>
  );
}
