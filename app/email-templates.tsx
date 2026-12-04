'use client';
/*
 * Super admin > Email
 * Drag-and-drop editor for every email Hash sends, plus sender/brand
 * settings, deliverability checks and the send log. Templates are stored in
 * hfg-onboard (/api/admin/mail/*) and rendered by every backend.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent, ReactNode } from 'react';
import { useMember } from './_console/ui';

type Api = (path: string, init?: RequestInit) => Promise<any>;
type Block = Record<string, any> & { type: string; _id?: string };
type Design = { subject: string; preheader: string; blocks: Block[] };
type Variable = { name: string; label: string; sample?: string };
type TemplateSummary = {
  key: string; name: string; category: string; audience: string; service: string; description: string;
  source: 'custom' | 'default'; version: number; has_draft: boolean; updated_at: string | null; updated_by: string | null;
};
type TemplateDetail = TemplateSummary & {
  variables: Variable[]; sample_lists: Record<string, unknown[]>;
  published: Design; draft: Design | null; default: Design;
};
type Version = { version: number; subject: string; preheader: string; blocks: Block[]; note: string | null; published_by: string | null; published_at: string | null };

const PALETTE: { type: string; label: string; hint: string; make: () => Block }[] = [
  { type: 'heading', label: 'Heading', hint: 'Title', make: () => ({ type: 'heading', text: 'New heading', level: 2 }) },
  { type: 'text', label: 'Text', hint: 'Paragraph', make: () => ({ type: 'text', text: 'Write your message. Use **bold** and [links](https://hashforgamers.com).' }) },
  { type: 'button', label: 'Button', hint: 'Call to action', make: () => ({ type: 'button', label: 'Open dashboard', url: '{{dashboard_url}}', full_width: true }) },
  { type: 'details', label: 'Details', hint: 'Label and value rows', make: () => ({ type: 'details', rows: [{ label: 'Label', value: 'Value' }] }) },
  { type: 'code', label: 'Code', hint: 'OTP or PIN', make: () => ({ type: 'code', label: 'Your code', value: '{{otp}}' }) },
  { type: 'callout', label: 'Callout', hint: 'Notice box', make: () => ({ type: 'callout', tone: 'info', title: '', text: 'Something important.' }) },
  { type: 'list', label: 'List', hint: 'Bullets', make: () => ({ type: 'list', style: 'bullet', items: ['First point', 'Second point'] }) },
  { type: 'table', label: 'Table', hint: 'Rows from a list', make: () => ({ type: 'table', source: '', columns: [{ key: 'name', label: 'Item' }] }) },
  { type: 'image', label: 'Image', hint: 'Banner or photo', make: () => ({ type: 'image', src: '', alt: '', width: 512, align: 'center' }) },
  { type: 'columns', label: 'Columns', hint: 'Side by side', make: () => ({ type: 'columns', columns: [{ blocks: [{ type: 'button', label: 'Accept', url: '', style: 'success' }] }, { blocks: [{ type: 'button', label: 'Reject', url: '', style: 'danger' }] }] }) },
  { type: 'divider', label: 'Divider', hint: 'Line', make: () => ({ type: 'divider' }) },
  { type: 'spacer', label: 'Spacer', hint: 'Space', make: () => ({ type: 'spacer', height: 16 }) },
  { type: 'html', label: 'HTML', hint: 'Advanced', make: () => ({ type: 'html', html: '<p>Custom HTML</p>' }) },
];
const LABEL: Record<string, string> = Object.fromEntries(PALETTE.map(p => [p.type, p.label]));
const CATEGORY_LABEL: Record<string, string> = { transactional: 'Transactional', announcement: 'Announcement', marketing: 'Marketing' };

let seq = 0;
const uid = () => `b${Date.now().toString(36)}${(seq++).toString(36)}`;
const withIds = (blocks: Block[]): Block[] => blocks.map(b => ({ ...b, _id: b._id || uid(), ...(b.type === 'columns' ? { columns: (b.columns || []).map((c: any) => ({ blocks: withIds(c.blocks || []) })) } : {}) }));
const stripIds = (blocks: Block[]): Block[] => blocks.map(({ _id, ...b }) => { void _id; return b.type === 'columns' ? { ...b, columns: (b.columns || []).map((c: any) => ({ blocks: stripIds(c.blocks || []) })) } as Block : b as Block; });
const clean = (d: Design): Design => ({ subject: d.subject, preheader: d.preheader, blocks: stripIds(d.blocks) });
const same = (a: Design | null, b: Design | null) => JSON.stringify(a && clean(a)) === JSON.stringify(b && clean(b));
const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');

/* Insert {{var}} into whichever input or textarea was focused last. */
function useInsertVariable() {
  const last = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const onFocus = useCallback((e: React.FocusEvent) => {
    const t = e.target as HTMLElement;
    if ((t instanceof HTMLInputElement && t.type === 'text') || t instanceof HTMLTextAreaElement) last.current = t;
  }, []);
  const insert = useCallback((token: string) => {
    const el = last.current;
    if (!el || !document.body.contains(el)) { void navigator.clipboard?.writeText(token); return false; }
    const start = el.selectionStart ?? el.value.length, end = el.selectionEnd ?? el.value.length;
    const next = el.value.slice(0, start) + token + el.value.slice(end);
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, next);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(start + token.length, start + token.length); });
    return true;
  }, []);
  return { onFocus, insert };
}

export default function EmailTemplates({ api }: { api: Api }) {
  const [tab, setTab] = useState<'templates' | 'sender' | 'deliverability' | 'log'>('templates');
  return (
    <section className="et-root">
      <style>{CSS}</style>
      <div className="et-head">
        <div>
          <h1>Email</h1>
          <p>Design every email Hash sends. Changes go live in all services within a minute of publishing.</p>
        </div>
      </div>
      <div className="et-tabs" role="tablist" aria-label="Email sections">
        {([['templates', 'Templates'], ['sender', 'Sender and brand'], ['deliverability', 'Deliverability'], ['log', 'Send log']] as const).map(([id, label]) => (
          <button key={id} role="tab" type="button" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      {tab === 'templates' && <TemplatesTab api={api} />}
      {tab === 'sender' && <SenderTab api={api} />}
      {tab === 'deliverability' && <DeliverabilityTab api={api} />}
      {tab === 'log' && <LogTab api={api} />}
    </section>
  );
}

/* ----------------------------------------------------------------- templates */
function TemplatesTab({ api }: { api: Api }) {
  const editable = useMember().can('settings.write');
  const [list, setList] = useState<TemplateSummary[]>([]);
  const [ready, setReady] = useState(true);
  const [query, setQuery] = useState('');
  const [key, setKey] = useState<string>('');
  const [notice, setNotice] = useState('');
  const load = useCallback(() => api('admin/mail/templates').then(r => { setList(r.templates || []); setReady(r.tables_ready !== false); setKey(k => k || r.templates?.[0]?.key || ''); }).catch(e => setNotice(errText(e))), [api]);
  useEffect(() => { void load(); }, [load]);
  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out: Record<string, TemplateSummary[]> = {};
    for (const t of list) {
      if (q && !`${t.name} ${t.key} ${t.description}`.toLowerCase().includes(q)) continue;
      (out[t.audience || 'Other'] ||= []).push(t);
    }
    return out;
  }, [list, query]);
  return (
    <div className="et-templates">
      <aside className="et-list" aria-label="Templates">
        <input className="et-search" placeholder="Search emails" value={query} onChange={e => setQuery(e.target.value)} />
        {Object.entries(groups).map(([audience, items]) => (
          <div key={audience} className="et-group">
            <div className="et-group-title">{audience}</div>
            {items.map(t => (
              <button key={t.key} type="button" className={`et-list-item${t.key === key ? ' on' : ''}`} onClick={() => setKey(t.key)}>
                <span className="et-list-name">{t.name}</span>
                <span className="et-badges">
                  {t.source === 'custom' ? <i className="b-custom">v{t.version}</i> : <i>Default</i>}
                  {t.has_draft && <i className="b-draft">Draft</i>}
                  {t.category !== 'transactional' && <i className="b-mkt">{CATEGORY_LABEL[t.category]}</i>}
                </span>
              </button>
            ))}
          </div>
        ))}
      </aside>
      <div className="et-main">
        {!ready && <div className="et-banner warn">The email tables are not on Neon yet, so you can preview and test but not save. Run <code>sql/20261204_email_templates.sql</code> from hfg-onboard, then reload.</div>}
        {notice && <div className="et-banner">{notice}</div>}
        {key && <Editor key={key} api={api} templateKey={key} canSave={ready && editable} onSaved={() => void load()} />}
      </div>
    </div>
  );
}

function Editor({ api, templateKey, canSave, onSaved }: { api: Api; templateKey: string; canSave: boolean; onSaved: () => void }) {
  const [tpl, setTpl] = useState<TemplateDetail | null>(null);
  const [design, setDesign] = useState<Design | null>(null);
  const [baseline, setBaseline] = useState<Design | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ html: string; text: string; subject: string; preheader?: string; warnings: string[] } | null>(null);
  const [view, setView] = useState<'desktop' | 'mobile' | 'text'>('desktop');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [testTo, setTestTo] = useState('');
  const [history, setHistory] = useState<Version[] | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const dragFrom = useRef<number | null>(null);
  const { onFocus, insert } = useInsertVariable();

  useEffect(() => {
    let alive = true;
    api(`admin/mail/templates/${templateKey}`).then(r => {
      if (!alive) return;
      const t: TemplateDetail = r.template;
      const start = t.draft || t.published;
      setTpl(t);
      setDesign({ ...start, blocks: withIds(start.blocks) });
      setBaseline(t.draft || t.published);
    }).catch(e => setNotice({ tone: 'err', text: errText(e) }));
    try { setTestTo(localStorage.getItem('hfg-email-test-to') || ''); } catch { /* private mode */ }
    return () => { alive = false; };
  }, [api, templateKey]);

  // Live preview, debounced.
  useEffect(() => {
    if (!design) return;
    const t = setTimeout(() => {
      api('admin/mail/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: templateKey, ...clean(design) }) })
        .then(r => setPreview({ html: r.html, text: r.text, subject: r.subject, preheader: r.preheader, warnings: r.warnings || [] }))
        .catch(e => setPreview(p => ({ html: p?.html || '', text: p?.text || '', subject: p?.subject || '', warnings: [errText(e)] })));
    }, 450);
    return () => clearTimeout(t);
  }, [api, design, templateKey]);

  const dirty = !!design && !same(design, baseline);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  if (!tpl || !design) return <div className="et-empty">{notice?.text || 'Loading template…'}</div>;

  const vars = tpl.variables || [];
  const listVars = Object.keys(tpl.sample_lists || {});
  const setBlocks = (fn: (b: Block[]) => Block[]) => setDesign(d => d && { ...d, blocks: fn(d.blocks) });
  const updateBlock = (id: string, patch: Partial<Block>) => setBlocks(bs => bs.map(b => (b._id === id ? { ...b, ...patch } : b)));
  const removeBlock = (id: string) => setBlocks(bs => bs.filter(b => b._id !== id));
  const duplicate = (i: number) => setBlocks(bs => { const c = JSON.parse(JSON.stringify(bs[i])); const next = [...bs]; next.splice(i + 1, 0, ...withIds([{ ...c, _id: undefined }])); return next; });
  const move = (from: number, to: number) => setBlocks(bs => {
    if (to < 0 || to > bs.length) return bs;
    const next = [...bs]; const [m] = next.splice(from, 1); next.splice(to > from ? to - 1 : to, 0, m); return next;
  });
  const addAt = (type: string, at: number) => {
    const p = PALETTE.find(x => x.type === type); if (!p) return;
    const [b] = withIds([p.make()]);
    setBlocks(bs => { const next = [...bs]; next.splice(at, 0, b); return next; });
    setSelected(b._id!);
  };
  const onDrop = (e: DragEvent, at: number) => {
    e.preventDefault(); setDragOver(null);
    const data = e.dataTransfer.getData('text/plain');
    if (data.startsWith('new:')) addAt(data.slice(4), at);
    else if (data.startsWith('move:') && dragFrom.current !== null) move(dragFrom.current, at);
    dragFrom.current = null;
  };
  const call = async (label: string, fn: () => Promise<any>, ok?: (r: any) => string) => {
    setBusy(label); setNotice(null);
    try { const r = await fn(); setNotice({ tone: 'ok', text: ok ? ok(r) : r.message }); return r; }
    catch (e) { setNotice({ tone: 'err', text: errText(e) }); return null; }
    finally { setBusy(''); }
  };
  const json = (method: string, body: unknown) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const saveDraft = () => call('draft', () => api(`admin/mail/templates/${templateKey}/draft`, json('PUT', clean(design)))).then(r => { if (r) { setBaseline(clean(design)); onSaved(); } });
  const publish = () => {
    const note = window.prompt('What changed? (optional note for version history)', '') ?? null;
    if (note === null) return;
    void call('publish', () => api(`admin/mail/templates/${templateKey}/publish`, json('POST', { ...clean(design), note }))).then(r => {
      if (r) { setBaseline(clean(design)); setTpl(t => t && { ...t, version: r.version, source: 'custom', draft: null, published: clean(design) }); onSaved(); }
    });
  };
  const discard = () => {
    if (!window.confirm('Discard unpublished changes and go back to the live version?')) return;
    void call('discard', () => api(`admin/mail/templates/${templateKey}/draft`, { method: 'DELETE' }), () => 'Draft discarded').then(r => {
      if (r) { setDesign({ ...tpl.published, blocks: withIds(tpl.published.blocks) }); setBaseline(tpl.published); onSaved(); }
    });
  };
  const loadDefault = () => {
    if (!window.confirm('Load the Hash default design into the editor? Nothing changes for customers until you publish.')) return;
    setDesign({ ...tpl.default, blocks: withIds(tpl.default.blocks) }); setNotice({ tone: 'ok', text: 'Default loaded. Publish to make it live.' });
  };
  const sendTest = () => {
    try { localStorage.setItem('hfg-email-test-to', testTo); } catch { /* ignore */ }
    void call('test', () => api('admin/mail/test-send', json('POST', { key: templateKey, to: testTo, ...clean(design) })));
  };
  const openHistory = () => call('history', () => api(`admin/mail/templates/${templateKey}/versions`), r => { setHistory(r.versions || []); return `${(r.versions || []).length} published versions`; });

  const sel = design.blocks.find(b => b._id === selected) || null;

  return (
    <div className="et-editor" onFocusCapture={onFocus}>
      <div className="et-editor-top">
        <div>
          <h2>{tpl.name}</h2>
          <p>{tpl.description} <span className="et-muted">· {tpl.service} · <code>{tpl.key}</code> · {CATEGORY_LABEL[tpl.category]}{tpl.version ? ` · live v${tpl.version}` : ' · using Hash default'}</span></p>
        </div>
        <div className="et-actions">
          {dirty && <span className="et-dirty">Unsaved changes</span>}
          <button type="button" onClick={() => void openHistory()} disabled={!!busy}>History</button>
          <button type="button" onClick={loadDefault} disabled={!!busy}>Load default</button>
          {tpl.draft && <button type="button" onClick={discard} disabled={!!busy || !canSave}>Discard draft</button>}
          <button type="button" onClick={() => void saveDraft()} disabled={!!busy || !canSave || !dirty}>{busy === 'draft' ? 'Saving…' : 'Save draft'}</button>
          <button type="button" className="primary" onClick={publish} disabled={!!busy || !canSave}>{busy === 'publish' ? 'Publishing…' : 'Publish'}</button>
        </div>
      </div>
      {notice && <div className={`et-banner ${notice.tone === 'err' ? 'err' : 'ok'}`} role="status">{notice.text}</div>}

      <div className="et-workspace">
        <div className="et-design">
          <div className="et-card">
            <label className="et-field">Subject<input type="text" value={design.subject} onChange={e => setDesign({ ...design, subject: e.target.value })} maxLength={300} /></label>
            <label className="et-field">Preview text <span className="et-muted">(shown next to the subject in the inbox)</span><input type="text" value={design.preheader} onChange={e => setDesign({ ...design, preheader: e.target.value })} maxLength={300} /></label>
            <div className="et-vars">
              <span className="et-muted">Insert variable:</span>
              {vars.map(v => <button key={v.name} type="button" className="et-chip" title={`${v.label}${v.sample ? ` · e.g. ${v.sample}` : ''}`} onMouseDown={e => e.preventDefault()} onClick={() => { if (!insert(`{{${v.name}}}`)) setNotice({ tone: 'ok', text: `Copied {{${v.name}}}. Click into a field to paste it.` }); }}>{v.label}</button>)}
            </div>
          </div>

          <div className="et-palette" aria-label="Blocks you can add">
            {PALETTE.map(p => (
              <button key={p.type} type="button" draggable className="et-pal" title={`${p.hint}. Drag into the email, or click to add at the end.`}
                onDragStart={e => { e.dataTransfer.setData('text/plain', `new:${p.type}`); e.dataTransfer.effectAllowed = 'copy'; }}
                onClick={() => addAt(p.type, design.blocks.length)}>
                <strong>{p.label}</strong><span>{p.hint}</span>
              </button>
            ))}
          </div>

          <div className="et-canvas">
            {design.blocks.map((b, i) => (
              <div key={b._id}>
                <DropZone active={dragOver === i} onOver={() => setDragOver(i)} onLeave={() => setDragOver(null)} onDrop={e => onDrop(e, i)} />
                <div className={`et-block${selected === b._id ? ' on' : ''}${b.hidden ? ' hidden' : ''}`}
                  draggable onDragStart={e => { dragFrom.current = i; e.dataTransfer.setData('text/plain', `move:${i}`); e.dataTransfer.effectAllowed = 'move'; }}
                  onDragEnd={() => { dragFrom.current = null; setDragOver(null); }}>
                  <div className="et-block-bar" onClick={() => setSelected(selected === b._id ? null : b._id!)}>
                    <span className="et-grip" aria-hidden>⋮⋮</span>
                    <span className="et-block-type">{LABEL[b.type] || b.type}</span>
                    <span className="et-block-sum">{summary(b)}</span>
                    {b.show_if && <i className="et-cond" title="Only shown when this condition is true">if {b.show_if}</i>}
                    <span className="et-block-tools" onClick={e => e.stopPropagation()}>
                      <button type="button" aria-label="Move up" onClick={() => move(i, i - 1)} disabled={i === 0}>↑</button>
                      <button type="button" aria-label="Move down" onClick={() => move(i, i + 2)} disabled={i === design.blocks.length - 1}>↓</button>
                      <button type="button" aria-label="Duplicate" onClick={() => duplicate(i)}>⧉</button>
                      <button type="button" aria-label={b.hidden ? 'Show block' : 'Hide block'} onClick={() => updateBlock(b._id!, { hidden: !b.hidden })}>{b.hidden ? '◌' : '●'}</button>
                      <button type="button" aria-label="Delete" className="danger" onClick={() => { if (window.confirm('Delete this block?')) removeBlock(b._id!); }}>✕</button>
                    </span>
                  </div>
                  {selected === b._id && sel && (
                    <div className="et-block-body">
                      <BlockFields block={sel} vars={vars} listVars={listVars} onChange={patch => updateBlock(b._id!, patch)} />
                    </div>
                  )}
                </div>
              </div>
            ))}
            <DropZone big active={dragOver === design.blocks.length} onOver={() => setDragOver(design.blocks.length)} onLeave={() => setDragOver(null)} onDrop={e => onDrop(e, design.blocks.length)} />
          </div>
        </div>

        <div className="et-preview">
          <div className="et-preview-bar">
            {(['desktop', 'mobile', 'text'] as const).map(v => <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>{v === 'text' ? 'Plain text' : v[0].toUpperCase() + v.slice(1)}</button>)}
          </div>
          <div className="et-inbox"><strong>{preview?.subject || design.subject}</strong><span>{preview?.preheader ?? design.preheader}</span></div>
          {view === 'text'
            ? <pre className="et-text">{preview?.text}</pre>
            : <iframe title="Email preview" sandbox="" className={`et-frame ${view}`} srcDoc={preview?.html || ''} />}
          <div className={`et-check ${preview?.warnings.length ? 'warn' : 'ok'}`}>
            <strong>{preview?.warnings.length ? 'Spam check: fix before publishing' : 'Spam check passed'}</strong>
            {!!preview?.warnings.length && <ul>{preview.warnings.map(w => <li key={w}>{w}</li>)}</ul>}
            {!preview?.warnings.length && <p>Plain-text version, preview text and standard headers are added automatically.</p>}
          </div>
          <div className="et-test">
            <input type="email" placeholder="you@hashforgamers.com" value={testTo} onChange={e => setTestTo(e.target.value)} aria-label="Send a test to" />
            <button type="button" onClick={sendTest} disabled={!!busy || !testTo || !canSave} title={canSave ? '' : 'Needs an Admin or Owner account'}>{busy === 'test' ? 'Sending…' : 'Send test'}</button>
          </div>
          <p className="et-muted small">Tests use sample values and the design in the editor, even if it is not published.</p>
        </div>
      </div>

      {history && (
        <div className="et-modal" role="region" aria-label="Version history">
          <div className="et-modal-card">
            <div className="et-modal-head"><h3>Version history</h3><button type="button" onClick={() => setHistory(null)}>Close</button></div>
            {!history.length && <p className="et-muted">Nothing published yet. Customers get the Hash default.</p>}
            {history.map(v => (
              <div key={v.version} className="et-version">
                <div><strong>v{v.version}</strong> · {v.published_at ? new Date(v.published_at).toLocaleString() : ''} · {v.published_by || 'super admin'}{v.note ? <> · <em>{v.note}</em></> : null}<br /><span className="et-muted">{v.subject}</span></div>
                <button type="button" onClick={() => { setDesign({ subject: v.subject, preheader: v.preheader, blocks: withIds(v.blocks) }); setHistory(null); setNotice({ tone: 'ok', text: `Loaded v${v.version} into the editor. Publish to make it live again.` }); }}>Load into editor</button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function DropZone({ active, big, onOver, onLeave, onDrop }: { active: boolean; big?: boolean; onOver: () => void; onLeave: () => void; onDrop: (e: DragEvent) => void }) {
  return (
    <div className={`et-drop${active ? ' on' : ''}${big ? ' big' : ''}`}
      onDragOver={e => { e.preventDefault(); onOver(); }} onDragLeave={onLeave} onDrop={onDrop}>
      {big && <span>Drag blocks here</span>}
    </div>
  );
}

function summary(b: Block): string {
  const s = b.text || b.label || b.title || b.value || b.src || b.html || b.source || '';
  if (b.type === 'details') return (b.rows || []).map((r: any) => r.label).join(', ');
  if (b.type === 'columns') return `${(b.columns || []).length} columns`;
  if (b.type === 'spacer') return `${b.height || 16}px`;
  return String(s).replace(/\s+/g, ' ').slice(0, 80);
}

/* ----------------------------------------------------------------- block fields */
function Row({ children }: { children: ReactNode }) { return <div className="et-row">{children}</div>; }
function Text({ label, value, onChange, area, placeholder }: { label: string; value: any; onChange: (v: string) => void; area?: boolean; placeholder?: string }) {
  return <label className="et-field">{label}{area
    ? <textarea rows={4} value={value ?? ''} placeholder={placeholder} onChange={e => onChange(e.target.value)} />
    : <input type="text" value={value ?? ''} placeholder={placeholder} onChange={e => onChange(e.target.value)} />}</label>;
}
function Select({ label, value, options, onChange }: { label: string; value: any; options: [string, string][]; onChange: (v: string) => void }) {
  return <label className="et-field">{label}<select value={value ?? ''} onChange={e => onChange(e.target.value)}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>;
}
function Check({ label, value, onChange }: { label: string; value: any; onChange: (v: boolean) => void }) {
  return <label className="et-check-field"><input type="checkbox" checked={!!value} onChange={e => onChange(e.target.checked)} />{label}</label>;
}
const ALIGN: [string, string][] = [['left', 'Left'], ['center', 'Centre'], ['right', 'Right']];

function BlockFields({ block: b, vars, listVars, onChange }: { block: Block; vars: Variable[]; listVars: string[]; onChange: (p: Partial<Block>) => void }) {
  const condOptions: [string, string][] = [['', 'Always show'], ...vars.flatMap(v => [[v.name, `When “${v.label}” has a value`], [`!${v.name}`, `When “${v.label}” is empty`]] as [string, string][])];
  const listOptions: [string, string][] = [['', 'Choose a list'], ...listVars.map(v => [v, v] as [string, string])];
  return (
    <div className="et-fields">
      {b.type === 'heading' && <Row><Text label="Heading" value={b.text} onChange={v => onChange({ text: v })} /><Select label="Size" value={String(b.level || 2)} options={[['1', 'Large'], ['2', 'Medium'], ['3', 'Small']]} onChange={v => onChange({ level: Number(v) })} /><Select label="Align" value={b.align || 'left'} options={ALIGN} onChange={v => onChange({ align: v })} /></Row>}
      {b.type === 'text' && <>
        <Text area label="Text (blank line = new paragraph, **bold**, [label](https://link))" value={b.text} onChange={v => onChange({ text: v })} />
        <Row><Select label="Align" value={b.align || 'left'} options={ALIGN} onChange={v => onChange({ align: v })} /><Check label="Muted colour" value={b.muted} onChange={v => onChange({ muted: v })} /><Check label="Small" value={b.small} onChange={v => onChange({ small: v })} /></Row>
      </>}
      {b.type === 'button' && <Row>
        <Text label="Label" value={b.label} onChange={v => onChange({ label: v })} />
        <Text label="Link (https:// or a variable)" value={b.url} onChange={v => onChange({ url: v })} />
        <Select label="Colour" value={b.style || ''} options={[['', 'Brand'], ['success', 'Green'], ['danger', 'Red']]} onChange={v => onChange({ style: v || undefined })} />
        <Check label="Full width" value={b.full_width !== false} onChange={v => onChange({ full_width: v })} />
      </Row>}
      {b.type === 'code' && <Row><Text label="Label" value={b.label} onChange={v => onChange({ label: v })} /><Text label="Code (usually a variable)" value={b.value} onChange={v => onChange({ value: v })} /></Row>}
      {b.type === 'callout' && <>
        <Row><Select label="Tone" value={b.tone || 'info'} options={[['info', 'Info (blue)'], ['success', 'Success (green)'], ['warning', 'Warning (amber)'], ['danger', 'Danger (red)']]} onChange={v => onChange({ tone: v })} /><Text label="Title (optional)" value={b.title} onChange={v => onChange({ title: v })} /></Row>
        <Text area label="Text" value={b.text} onChange={v => onChange({ text: v })} />
      </>}
      {b.type === 'details' && <>
        <Text label="Title (optional)" value={b.title} onChange={v => onChange({ title: v })} />
        {(b.rows || []).map((r: any, i: number) => (
          <div className="et-subrow" key={i}>
            <Text label="Label" value={r.label} onChange={v => onChange({ rows: b.rows.map((x: any, j: number) => j === i ? { ...x, label: v } : x) })} />
            <Text label="Value" value={r.value} onChange={v => onChange({ rows: b.rows.map((x: any, j: number) => j === i ? { ...x, value: v } : x) })} />
            <Check label="Highlight" value={r.highlight} onChange={v => onChange({ rows: b.rows.map((x: any, j: number) => j === i ? { ...x, highlight: v } : x) })} />
            <button type="button" className="et-x" aria-label="Remove row" onClick={() => onChange({ rows: b.rows.filter((_: any, j: number) => j !== i) })}>✕</button>
          </div>
        ))}
        <button type="button" className="et-add" onClick={() => onChange({ rows: [...(b.rows || []), { label: '', value: '' }] })}>Add row</button>
        <p className="et-muted small">Rows with an empty value are left out automatically.</p>
      </>}
      {b.type === 'list' && <>
        <Row><Select label="Style" value={b.style || 'bullet'} options={[['bullet', 'Bullets'], ['number', 'Numbers'], ['check', 'Ticks'], ['cross', 'Crosses']]} onChange={v => onChange({ style: v })} />
          {!!listVars.length && <Select label="Fill from list" value={b.source || ''} options={[['', 'Type items below'], ...listVars.map(v => [v, v] as [string, string])]} onChange={v => onChange({ source: v || undefined })} />}</Row>
        {!b.source && <Text area label="Items (one per line)" value={(b.items || []).join('\n')} onChange={v => onChange({ items: v.split('\n') })} />}
      </>}
      {b.type === 'table' && <>
        <Row><Text label="Title (optional)" value={b.title} onChange={v => onChange({ title: v })} /><Select label="Rows come from" value={b.source || ''} options={listOptions} onChange={v => onChange({ source: v })} /></Row>
        {(b.columns || []).map((c: any, i: number) => (
          <div className="et-subrow" key={i}>
            <Text label="Field" value={c.key} onChange={v => onChange({ columns: b.columns.map((x: any, j: number) => j === i ? { ...x, key: v } : x) })} />
            <Text label="Column heading" value={c.label} onChange={v => onChange({ columns: b.columns.map((x: any, j: number) => j === i ? { ...x, label: v } : x) })} />
            <Select label="Align" value={c.align || 'left'} options={ALIGN} onChange={v => onChange({ columns: b.columns.map((x: any, j: number) => j === i ? { ...x, align: v } : x) })} />
            <button type="button" className="et-x" aria-label="Remove column" onClick={() => onChange({ columns: b.columns.filter((_: any, j: number) => j !== i) })}>✕</button>
          </div>
        ))}
        <button type="button" className="et-add" onClick={() => onChange({ columns: [...(b.columns || []), { key: '', label: '' }] })}>Add column</button>
        <Row><Text label="Total label (optional)" value={b.footer_label} onChange={v => onChange({ footer_label: v })} /><Text label="Total value" value={b.footer_value} onChange={v => onChange({ footer_value: v })} /></Row>
      </>}
      {b.type === 'image' && <>
        <Row><Text label="Image URL (https://)" value={b.src} onChange={v => onChange({ src: v })} /><Text label="Alt text (required)" value={b.alt} onChange={v => onChange({ alt: v })} /></Row>
        <Row><Text label="Link when clicked (optional)" value={b.href} onChange={v => onChange({ href: v })} /><Text label="Width (px)" value={b.width} onChange={v => onChange({ width: Number(v) || 512 })} /><Select label="Align" value={b.align || 'center'} options={ALIGN} onChange={v => onChange({ align: v })} /></Row>
        <p className="et-muted small">Host images on Cloudinary. Keep text in text blocks, not inside images, so filters can read it.</p>
      </>}
      {b.type === 'spacer' && <Text label="Height (px)" value={b.height} onChange={v => onChange({ height: Number(v) || 16 })} />}
      {b.type === 'html' && <Text area label="HTML (scripts and forms are removed)" value={b.html} onChange={v => onChange({ html: v })} />}
      {b.type === 'columns' && <>
        {(b.columns || []).map((col: any, ci: number) => (
          <div className="et-col" key={ci}>
            <div className="et-col-head">Column {ci + 1}
              <select aria-label="Add block to column" value="" onChange={e => { const p = PALETTE.find(x => x.type === e.target.value); if (p) onChange({ columns: b.columns.map((c: any, j: number) => j === ci ? { blocks: [...c.blocks, ...withIds([p.make()])] } : c) }); }}>
                <option value="">Add block…</option>{PALETTE.filter(p => !['columns', 'html'].includes(p.type)).map(p => <option key={p.type} value={p.type}>{p.label}</option>)}
              </select>
              {(b.columns || []).length > 1 && <button type="button" className="et-x" onClick={() => onChange({ columns: b.columns.filter((_: any, j: number) => j !== ci) })}>Remove column</button>}
            </div>
            {(col.blocks || []).map((nb: Block, ni: number) => (
              <div className="et-nested" key={nb._id || ni}>
                <div className="et-nested-head">{LABEL[nb.type]}<button type="button" className="et-x" onClick={() => onChange({ columns: b.columns.map((c: any, j: number) => j === ci ? { blocks: c.blocks.filter((_: any, k: number) => k !== ni) } : c) })}>✕</button></div>
                <BlockFields block={nb} vars={vars} listVars={listVars} onChange={p => onChange({ columns: b.columns.map((c: any, j: number) => j === ci ? { blocks: c.blocks.map((x: any, k: number) => k === ni ? { ...x, ...p } : x) } : c) })} />
              </div>
            ))}
          </div>
        ))}
        {(b.columns || []).length < 3 && <button type="button" className="et-add" onClick={() => onChange({ columns: [...(b.columns || []), { blocks: [] }] })}>Add column</button>}
      </>}
      {b.type === 'divider' && <p className="et-muted small">A thin line between sections.</p>}
      {b.type !== 'divider' && <Select label="Show this block" value={b.show_if || ''} options={condOptions} onChange={v => onChange({ show_if: v || undefined })} />}
    </div>
  );
}

/* ----------------------------------------------------------------- sender */
const SENDER_FIELDS: [string, string, string][] = [
  ['from_name', 'From name', 'Hash For Gamers'],
  ['from_email', 'From address for account emails (OTP, bookings, receipts)', 'notifications@hashforgamers.com'],
  ['marketing_from_email', 'From address for updates and offers', 'updates@hashforgamers.com'],
  ['reply_to', 'Reply-To (must be a real inbox)', 'support@hashforgamers.com'],
  ['support_email', 'Support email shown in the footer', 'support@hashforgamers.com'],
  ['website_url', 'Website', 'https://hashforgamers.com'],
  ['logo_url', 'Logo URL (square PNG, https://)', ''],
  ['postal_address', 'Postal address (required by law in marketing email)', 'Hash For Gamers, <street>, Mumbai, MH 400001, India'],
  ['footer_note', 'Footer note', ''],
  ['unsubscribe_base_url', 'Unsubscribe link base (leave blank for default)', 'https://hfg-onboard.onrender.com/api/email/unsubscribe'],
];

function SenderTab({ api }: { api: Api }) {
  const editable = useMember().can('settings.write');
  const [s, setS] = useState<Record<string, any> | null>(null);
  const [envSender, setEnvSender] = useState('');
  const [host, setHost] = useState('');
  const [previewHtml, setPreviewHtml] = useState('');
  const [notice, setNotice] = useState<{ tone: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api('admin/mail/settings').then(r => { setS(r.settings); setEnvSender(r.env_sender); setHost(r.smtp_host); }).catch(e => setNotice({ tone: 'err', text: errText(e) })); }, [api]);
  useEffect(() => {
    if (!s) return;
    const t = setTimeout(() => api('admin/mail/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: 'gamer.booking_confirmed', settings: s }) }).then(r => setPreviewHtml(r.html)).catch(() => { }), 400);
    return () => clearTimeout(t);
  }, [api, s]);
  if (!s) return <div className="et-empty">{notice?.text || 'Loading…'}</div>;
  const save = async () => {
    setBusy(true); setNotice(null);
    try { const r = await api('admin/mail/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ settings: s }) }); setS(r.settings); setNotice({ tone: 'ok', text: r.message }); }
    catch (e) { setNotice({ tone: 'err', text: errText(e) }); } finally { setBusy(false); }
  };
  return (
    <div className="et-two">
      <div className="et-card">
        <h2>Sender and brand</h2>
        <div className={`et-banner ${s.active ? 'ok' : 'warn'}`}>
          {s.active
            ? <>All services send from <strong>{s.from_name} &lt;{s.from_email}&gt;</strong>.</>
            : <>Not switched on yet. Services still send from <strong>{envSender || 'MAIL_DEFAULT_SENDER'}</strong>{host ? <> via {host}</> : null}. Verify hashforgamers.com in your SMTP provider first (Deliverability tab), then turn this on.</>}
        </div>
        <label className="et-check-field big"><input type="checkbox" checked={!!s.active} onChange={e => setS({ ...s, active: e.target.checked })} />Send all email from these hashforgamers.com addresses</label>
        {SENDER_FIELDS.map(([k, label, ph]) => <label className="et-field" key={k}>{label}<input type="text" value={s[k] ?? ''} placeholder={ph} onChange={e => setS({ ...s, [k]: e.target.value })} /></label>)}
        <Row>
          <label className="et-field">Accent colour<input type="color" value={s.accent_color || '#22c55e'} onChange={e => setS({ ...s, accent_color: e.target.value })} /></label>
          <label className="et-field">Button colour<input type="color" value={s.button_color || '#2563eb'} onChange={e => setS({ ...s, button_color: e.target.value })} /></label>
          <Select label="Theme" value={s.theme || 'dark'} options={[['dark', 'Dark (Hash)'], ['light', 'Light']]} onChange={v => setS({ ...s, theme: v })} />
        </Row>
        {notice && <div className={`et-banner ${notice.tone}`}>{notice.text}</div>}
        <div className="et-actions">{editable ? <button type="button" className="primary" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save sender settings'}</button> : <span className="et-muted">Sender settings can be changed by an Admin or Owner.</span>}</div>
      </div>
      <div className="et-preview">
        <div className="et-inbox"><strong>{s.from_name || 'Hash For Gamers'}</strong><span>{s.active ? s.from_email : envSender}</span></div>
        <iframe title="Brand preview" sandbox="" className="et-frame desktop" srcDoc={previewHtml} />
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------- deliverability */
function DeliverabilityTab({ api }: { api: Api }) {
  const [selectors, setSelectors] = useState('');
  const [health, setHealth] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const check = async () => {
    setBusy(true);
    try { const r = await api(`admin/mail/deliverability?domain=hashforgamers.com&selectors=${encodeURIComponent(selectors)}`); setHealth(r.health); }
    catch (e) { setHealth({ error: errText(e) }); } finally { setBusy(false); }
  };
  const Status = ({ ok }: { ok?: boolean }) => <i className={ok ? 'et-ok' : 'et-bad'}>{ok ? 'OK' : 'Missing'}</i>;
  const records: [string, string, string, string][] = [
    ['CNAME', 'em<number>.hashforgamers.com', 'return.smtp2go.net', 'Return path (SPF alignment). Copy the exact host from SMTP2GO > Sending > Verified senders.'],
    ['CNAME', 's<number>._domainkey.hashforgamers.com', 'dkim.smtp2go.net', 'DKIM signing. Copy the exact host from SMTP2GO.'],
    ['CNAME', 'link.hashforgamers.com', 'track.smtp2go.net', 'Branded tracking links (optional, keeps links on your domain).'],
    ['TXT', '_dmarc.hashforgamers.com', 'v=DMARC1; p=none; rua=mailto:dmarc@hashforgamers.com; adkim=r; aspf=r; pct=100', 'Start with p=none. After 2 to 4 clean weeks change to p=quarantine, then p=reject.'],
    ['TXT', 'hashforgamers.com', 'v=spf1 include:<your mailbox provider> ~all', 'Only one SPF record. Keep your existing one; the SMTP2GO return path above handles SPF for sent mail.'],
  ];
  return (
    <div className="et-two">
      <div className="et-card">
        <h2>DNS records for hashforgamers.com</h2>
        <p className="et-muted">Add these at your DNS host, then verify the domain in SMTP2GO before switching the sender on.</p>
        <table className="et-table"><thead><tr><th>Type</th><th>Host</th><th>Value</th></tr></thead><tbody>
          {records.map(([t, h, v, note]) => <tr key={h}><td>{t}</td><td><code>{h}</code></td><td><code>{v}</code><div className="et-muted small">{note}</div></td></tr>)}
        </tbody></table>
        <h3>Check what is live</h3>
        <Row><Text label="DKIM selectors from SMTP2GO (comma separated, e.g. s123456)" value={selectors} onChange={setSelectors} /></Row>
        <div className="et-actions"><button type="button" className="primary" disabled={busy} onClick={() => void check()}>{busy ? 'Checking…' : 'Check DNS'}</button></div>
        {health && (health.error ? <div className="et-banner err">{health.error}</div> : (
          <table className="et-table"><tbody>
            <tr><td>SPF</td><td><Status ok={health.spf?.ok} /></td><td><code>{(health.spf?.records || []).join(' | ') || health.spf?.note}</code></td></tr>
            <tr><td>DMARC</td><td><Status ok={health.dmarc?.ok} /></td><td><code>{(health.dmarc?.records || []).join(' | ')}</code></td></tr>
            <tr><td>MX (receives replies)</td><td><Status ok={health.mx?.ok} /></td><td><code>{(health.mx?.records || []).join(' | ')}</code></td></tr>
            <tr><td>DKIM</td><td><Status ok={health.dkim?.ok} /></td><td><code>{Object.entries(health.dkim?.records || {}).map(([k, v]) => `${k} → ${(v as string[]).join(', ') || 'missing'}`).join(' | ') || 'Enter a selector'}</code></td></tr>
          </tbody></table>
        ))}
      </div>
      <div className="et-card">
        <h2>Built in to every email</h2>
        <ul className="et-bullets">
          <li>Plain-text version alongside the HTML.</li>
          <li>Consistent From name, a real Reply-To inbox and Message-IDs on hashforgamers.com.</li>
          <li>One-click unsubscribe (List-Unsubscribe and List-Unsubscribe-Post) on updates and offers, as Gmail and Yahoo require. Unsubscribed addresses are skipped automatically.</li>
          <li>Account emails (codes, bookings, receipts) are never blocked by an unsubscribe.</li>
          <li>Mobile-friendly table layout that renders in Gmail, Outlook and Apple Mail.</li>
          <li>Spam check in the editor: long or shouting subjects, trigger phrases, link shorteners, image-heavy designs and missing alt text.</li>
        </ul>
        <h3>Habits that keep you out of spam</h3>
        <ul className="et-bullets">
          <li>Send offers only to cafes and gamers who have an account with Hash, never to bought lists.</li>
          <li>Keep spam complaints under 0.1% (Google Postmaster Tools shows this once DNS is set).</li>
          <li>Ramp up large newsletters gradually after switching to the new domain.</li>
          <li>Keep links on hashforgamers.com and its subdomains.</li>
        </ul>
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------- log */
function LogTab({ api }: { api: Api }) {
  const editable = useMember().can('settings.write');
  const [log, setLog] = useState<any[]>([]);
  const [stats, setStats] = useState<Record<string, number>>({});
  const [sup, setSup] = useState<any[]>([]);
  const [notice, setNotice] = useState('');
  const load = useCallback(() => {
    api('admin/mail/log?limit=200').then(r => { setLog(r.log || []); setStats(r.last_7_days || {}); }).catch(e => setNotice(errText(e)));
    api('admin/mail/suppressions').then(r => setSup(r.suppressions || [])).catch(() => { });
  }, [api]);
  useEffect(() => { load(); }, [load]);
  return (
    <div className="et-two">
      <div className="et-card">
        <div className="et-modal-head"><h2>Recent sends</h2><button type="button" onClick={load}>Refresh</button></div>
        <div className="et-stats">{['sent', 'failed', 'suppressed'].map(k => <div key={k}><strong>{stats[k] || 0}</strong><span>{k} · 7 days</span></div>)}</div>
        {notice && <div className="et-banner err">{notice}</div>}
        <table className="et-table"><thead><tr><th>When</th><th>Email</th><th>To</th><th>Status</th></tr></thead><tbody>
          {log.map((r, i) => <tr key={i}><td>{r.created_at ? new Date(r.created_at).toLocaleString() : ''}</td><td><code>{r.template_key}</code><div className="et-muted small">{r.service}</div></td><td>{r.recipient}</td><td><i className={r.status === 'sent' ? 'et-ok' : r.status === 'failed' ? 'et-bad' : ''}>{r.status}</i>{r.error && <div className="et-muted small">{r.error}</div>}</td></tr>)}
          {!log.length && <tr><td colSpan={4} className="et-muted">No sends logged yet.</td></tr>}
        </tbody></table>
      </div>
      <div className="et-card">
        <h2>Unsubscribed</h2>
        <p className="et-muted">These addresses get account emails only.</p>
        <table className="et-table"><tbody>
          {sup.map(r => <tr key={r.email + r.category}><td>{r.email}</td><td>{r.category}</td><td>{editable && <button type="button" onClick={() => { if (window.confirm(`Resubscribe ${r.email}? Only do this if they asked.`)) void api('admin/mail/suppressions', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: r.email }) }).then(load); }}>Resubscribe</button>}</td></tr>)}
          {!sup.length && <tr><td className="et-muted">Nobody has unsubscribed.</td></tr>}
        </tbody></table>
      </div>
    </div>
  );
}

const CSS = `
.et-root{--et-mix:currentColor;--et-bg:color-mix(in srgb,currentColor 3%,transparent);--et-bg2:color-mix(in srgb,currentColor 5%,transparent);--et-bg3:color-mix(in srgb,currentColor 9%,transparent);--et-line:color-mix(in srgb,currentColor 15%,transparent);--et-muted:color-mix(in srgb,currentColor 62%,transparent);--et-accent:var(--cyan,#11a8dc);display:flex;flex-direction:column;gap:16px;min-width:0}
.et-root h1{margin:0;font-size:28px}.et-root h2{margin:0 0 6px;font-size:19px}.et-root h3{margin:18px 0 8px;font-size:15px}.et-root p{margin:0}
.et-head p,.et-muted{color:var(--et-muted)}.small{font-size:12px}
.et-root code{font-size:12px;background:rgba(255,255,255,.06);padding:1px 5px;border-radius:5px;word-break:break-all}
.et-root button{background:var(--et-bg3);color:inherit;border:1px solid var(--et-line);border-radius:9px;padding:8px 13px;font-size:13px;font-weight:600}
.et-root button:disabled{opacity:.45;cursor:not-allowed}.et-root button.primary{background:var(--et-accent);border-color:transparent;color:#03111f}
.et-root button.danger{color:#e5484d}
.et-root input[type=text],.et-root input[type=email],.et-root textarea,.et-root select{width:100%;background:color-mix(in srgb,currentColor 4%,transparent);color:inherit;border:1px solid var(--et-line);border-radius:8px;padding:8px 10px;font-size:13px}
.et-root textarea{resize:vertical;font-family:inherit;line-height:1.5}
.et-root input[type=color]{width:100%;height:36px;border:1px solid var(--et-line);border-radius:8px;background:transparent}
.et-tabs{display:flex;gap:6px;flex-wrap:wrap}.et-tabs button[aria-selected=true]{background:var(--et-accent);color:#03111f;border-color:transparent}
.et-templates{display:grid;grid-template-columns:260px minmax(0,1fr);gap:16px;align-items:start}
.et-list{background:var(--et-bg);border:1px solid var(--et-line);border-radius:14px;padding:10px;position:sticky;top:12px;max-height:calc(100vh - 24px);overflow:auto}
.et-search{margin-bottom:8px}.et-group-title{font-size:11px;text-transform:uppercase;letter-spacing:.08em;color:var(--et-muted);margin:12px 6px 6px}
.et-root .et-list-item{display:flex;flex-direction:column;align-items:flex-start;gap:4px;width:100%;text-align:left;background:transparent;border-color:transparent;margin-bottom:2px}
.et-root .et-list-item.on{background:var(--et-bg3);border-color:var(--et-line)}.et-list-name{font-weight:600;font-size:13px}
.et-badges{display:flex;gap:4px;flex-wrap:wrap}.et-badges i{font-style:normal;font-size:10px;padding:1px 6px;border-radius:99px;background:rgba(255,255,255,.07);color:var(--et-muted)}
.et-badges .b-custom{background:color-mix(in srgb,var(--et-accent) 22%,transparent);color:inherit}.et-badges .b-draft{background:rgba(245,158,11,.25);color:inherit}.et-badges .b-mkt{background:rgba(139,92,246,.22);color:inherit}
.et-main{min-width:0;display:flex;flex-direction:column;gap:12px}
.et-banner{border:1px solid var(--et-line);background:var(--et-bg2);border-radius:10px;padding:10px 12px;font-size:13px}
.et-banner.warn{border-color:rgba(255,181,121,.5);background:rgba(255,181,121,.08)}.et-banner.err{border-color:rgba(255,119,119,.5);background:rgba(255,119,119,.08)}.et-banner.ok{border-color:rgba(131,217,255,.4);background:rgba(131,217,255,.07)}
.et-editor{display:flex;flex-direction:column;gap:12px}
.et-editor-top{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:flex-start}
.et-editor-top p{font-size:13px;color:var(--et-muted);max-width:640px}
.et-actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:6px}.et-dirty{font-size:12px;color:#d97706;font-weight:600}
.et-workspace{display:grid;grid-template-columns:minmax(0,1fr) minmax(340px,440px);gap:16px;align-items:start}
.et-design{display:flex;flex-direction:column;gap:12px;min-width:0}
.et-card{background:var(--et-bg);border:1px solid var(--et-line);border-radius:14px;padding:16px;display:flex;flex-direction:column;gap:10px;min-width:0}
.et-field{display:flex;flex-direction:column;gap:5px;font-size:12px;color:var(--et-muted);flex:1;min-width:140px}
.et-check-field{display:flex;gap:7px;align-items:center;font-size:13px;color:inherit;white-space:nowrap}.et-check-field.big{font-weight:600;padding:6px 0}
.et-row{display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end}
.et-vars{display:flex;gap:6px;flex-wrap:wrap;align-items:center;font-size:12px}
.et-root .et-chip{padding:3px 9px;border-radius:99px;font-size:12px;font-weight:500;background:color-mix(in srgb,var(--et-accent) 14%,transparent);border-color:color-mix(in srgb,var(--et-accent) 45%,transparent)}
.et-palette{display:grid;grid-template-columns:repeat(auto-fill,minmax(112px,1fr));gap:8px}
.et-root .et-pal{display:flex;flex-direction:column;align-items:flex-start;gap:2px;text-align:left;cursor:grab;background:var(--et-bg2)}
.et-pal span{font-size:11px;color:var(--et-muted);font-weight:400}
.et-canvas{background:var(--et-bg);border:1px solid var(--et-line);border-radius:14px;padding:10px 12px}
.et-drop{height:8px;border-radius:6px;transition:all .12s}.et-drop.on{height:30px;background:rgba(17,168,220,.18);outline:2px dashed var(--et-accent)}
.et-drop.big{height:54px;display:flex;align-items:center;justify-content:center;border:1px dashed var(--et-line);color:var(--et-muted);font-size:12px;margin-top:4px}
.et-block{border:1px solid var(--et-line);border-radius:10px;background:var(--et-bg2)}.et-block.on{border-color:var(--et-accent)}.et-block.hidden{opacity:.5}
.et-block-bar{display:flex;align-items:center;gap:10px;padding:8px 10px;cursor:pointer;min-width:0}
.et-grip{cursor:grab;color:var(--et-muted);letter-spacing:-2px}.et-block-type{font-size:12px;font-weight:700;min-width:58px}
.et-block-sum{flex:1;min-width:0;font-size:12px;color:var(--et-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.et-cond{font-style:normal;font-size:10px;background:rgba(139,92,246,.2);color:inherit;border-radius:99px;padding:1px 7px;white-space:nowrap}
.et-block-tools{display:flex;gap:3px}.et-root .et-block-tools button{padding:3px 7px;font-size:12px;background:transparent}
.et-block-body{border-top:1px solid var(--et-line);padding:12px}
.et-fields{display:flex;flex-direction:column;gap:10px}
.et-subrow{display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap;padding:8px;border:1px dashed var(--et-line);border-radius:8px}
.et-root .et-x{padding:6px 9px;background:transparent;color:#e5484d}.et-root .et-add{align-self:flex-start;background:transparent;border-style:dashed}
.et-col{border:1px solid var(--et-line);border-radius:10px;padding:10px;display:flex;flex-direction:column;gap:8px}
.et-col-head{display:flex;gap:8px;align-items:center;font-size:12px;font-weight:700}.et-col-head select{max-width:160px}
.et-nested{border-left:2px solid var(--et-accent);padding-left:10px}.et-nested-head{display:flex;justify-content:space-between;font-size:12px;font-weight:700;margin-bottom:6px}
.et-preview{position:sticky;top:12px;display:flex;flex-direction:column;gap:10px;background:var(--et-bg);border:1px solid var(--et-line);border-radius:14px;padding:12px}
.et-preview-bar{display:flex;gap:6px}.et-preview-bar button[aria-pressed=true]{background:var(--et-accent);color:#03111f;border-color:transparent}
.et-inbox{display:flex;flex-direction:column;gap:2px;padding:10px 12px;border-radius:10px;background:#fff;color:#111;font-size:13px}.et-inbox span{color:#5f6368;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.et-frame{width:100%;height:620px;border:0;border-radius:10px;background:#050912}.et-frame.mobile{width:375px;max-width:100%;margin:0 auto;display:block}
.et-text{white-space:pre-wrap;background:var(--et-bg2);border-radius:10px;padding:14px;font-size:12px;max-height:620px;overflow:auto;margin:0}
.et-check{border-radius:10px;padding:10px 12px;font-size:12px}.et-check.ok{background:rgba(34,197,94,.1);border:1px solid rgba(34,197,94,.35)}.et-check.warn{background:rgba(255,181,121,.08);border:1px solid rgba(255,181,121,.45)}
.et-check ul{margin:6px 0 0 16px;padding:0}.et-check p{margin-top:4px;color:var(--et-muted)}
.et-test{display:flex;gap:8px}
.et-modal{order:-1}
.et-modal-card{background:var(--et-bg2);border:1px solid var(--et-line);border-radius:14px;padding:16px;max-height:360px;overflow:auto}
.et-modal-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px}
.et-version{display:flex;justify-content:space-between;gap:12px;align-items:center;padding:10px 0;border-top:1px solid var(--et-line);font-size:13px}
.et-two{display:grid;grid-template-columns:minmax(0,1fr) minmax(340px,1fr);gap:16px;align-items:start}
.et-table{width:100%;border-collapse:collapse;font-size:12px}.et-table th,.et-table td{text-align:left;padding:8px 6px;border-top:1px solid var(--et-line);vertical-align:top}
.et-ok,.et-bad{font-style:normal;font-weight:700;font-size:11px;padding:1px 7px;border-radius:99px}.et-ok{background:rgba(34,197,94,.2);color:inherit}.et-bad{background:rgba(229,72,77,.2);color:inherit}
.et-stats{display:flex;gap:10px}.et-stats div{flex:1;background:var(--et-bg2);border-radius:10px;padding:10px;display:flex;flex-direction:column}.et-stats strong{font-size:22px}.et-stats span{font-size:11px;color:var(--et-muted)}
.et-bullets{margin:0;padding-left:18px;font-size:13px;line-height:1.7;color:inherit}
.et-empty{padding:40px;text-align:center;color:var(--et-muted)}
@media (max-width:1180px){.et-workspace,.et-two{grid-template-columns:1fr}.et-preview{position:static}}
@media (max-width:820px){.et-templates{grid-template-columns:1fr}.et-list{position:static;max-height:280px}}
`;
