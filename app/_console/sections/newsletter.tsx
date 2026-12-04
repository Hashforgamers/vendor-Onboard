'use client';

import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { apiRequest, cafeLabel } from '../lib';
import { Notice, PageHeader, SearchField, errorText, useDebounced, useMember } from '../ui';

type Pick = { vendor_id: number; cafe_name: string; display_name?: string | null; email?: string | null };

export default function NewsletterSection() {
  const { can } = useMember();
  const [topic, setTopic] = useState('');
  const [content, setContent] = useState('');
  const [mode, setMode] = useState<'all' | 'selected'>('all');
  const [selected, setSelected] = useState<Pick[]>([]);
  const [search, setSearch] = useState('');
  const [hits, setHits] = useState<Pick[]>([]);
  const [preview, setPreview] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const debounced = useDebounced(search.trim(), 250);

  // Search cafes on demand instead of loading every cafe up front.
  useEffect(() => {
    if (mode !== 'selected' || debounced.length < 2) { setHits([]); return; }
    let alive = true;
    apiRequest<{ vendors: Pick[] }>(`admin/vendors?lite=1&per_page=8&search=${encodeURIComponent(debounced)}`).then((d) => alive && setHits(d.vendors || [])).catch(() => alive && setHits([]));
    return () => { alive = false; };
  }, [debounced, mode]);

  const payload = () => ({ topic: topic.trim(), content: content.trim(), mode, vendor_ids: mode === 'selected' ? selected.map((v) => v.vendor_id) : undefined });
  const run = async (send: boolean) => {
    setError(''); setMessage('');
    try {
      if (!topic.trim() || !content.trim()) throw new Error('Topic and content are required.');
      if (mode === 'selected' && !selected.length) throw new Error('Select at least one cafe.');
      if (send && !window.confirm(mode === 'all' ? 'Send this newsletter to every cafe owner?' : `Send this newsletter to ${selected.length} cafe owners?`)) return;
      setBusy(true);
      const result = await apiRequest<{ data?: { preview_text?: string; recipient_count?: number; sent?: number } }>(`admin/newsletters/${send ? 'send' : 'preview'}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload(), ...(send ? { sent_by: 'super_admin_dashboard' } : {}) }),
      });
      if (send) setMessage(`Newsletter sent to ${result.data?.sent ?? result.data?.recipient_count ?? 0} recipients.`);
      else setPreview(result.data?.preview_text || `Ready for ${result.data?.recipient_count ?? 0} recipients.`);
    } catch (e) { setError(errorText(e, 'Newsletter action failed.')); } finally { setBusy(false); }
  };

  return (
    <div className="cx-stack">
      <PageHeader eyebrow="Engagement" title="Newsletter" description="Write once, preview, then send to every cafe owner or a chosen few." />
      <Notice tone="good" onClose={() => setMessage('')}>{message}</Notice>
      <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
      <section className="cx-card">
        <div className="cx-form-grid">
          <label className="cx-field">Topic<input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Service update" /></label>
          <label className="cx-field">Audience<select value={mode} onChange={(e) => setMode(e.target.value as 'all' | 'selected')}><option value="all">All cafes</option><option value="selected">Selected cafes</option></select></label>
          <label className="cx-field span-2">Message<textarea rows={8} value={content} onChange={(e) => setContent(e.target.value)} placeholder="Write the update…" /></label>
        </div>
        {mode === 'selected' ? (
          <div className="cx-picker">
            <SearchField value={search} onChange={setSearch} placeholder="Find cafes to add" />
            {hits.length ? <ul className="cx-picker-hits">{hits.filter((h) => !selected.some((s) => s.vendor_id === h.vendor_id)).map((h) => (
              <li key={h.vendor_id}><button type="button" onClick={() => { setSelected((rows) => [...rows, h]); setSearch(''); }}>{cafeLabel(h)}<small>#{h.vendor_id} · {h.email || 'No email'}</small></button></li>
            ))}</ul> : null}
            <div className="cx-chips">{selected.map((v) => <span key={v.vendor_id} className="cx-chip">{cafeLabel(v)}<button type="button" aria-label={`Remove ${cafeLabel(v)}`} onClick={() => setSelected((rows) => rows.filter((r) => r.vendor_id !== v.vendor_id))}><X size={12} /></button></span>)}</div>
          </div>
        ) : null}
        <div className="cx-form-actions">
          <button className="cx-button ghost" disabled={busy} onClick={() => void run(false)}>Preview</button>
          {can('settings.write') ? <button className="cx-button primary" disabled={busy} onClick={() => void run(true)}>Send newsletter</button> : null}
        </div>
        {preview ? <pre className="newsletter-preview">{preview}</pre> : null}
      </section>
    </div>
  );
}
