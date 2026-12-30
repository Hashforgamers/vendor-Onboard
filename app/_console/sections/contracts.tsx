'use client';

/* Contracts for every vertical: pick a template, fill the form, email the draft, sign for Hash and collect the partner's signature.
 * Marketplace partner contracts are listed here too and open on the Partners page. Served by hash-medusa (/hash-internal/agreements). */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Copy, FileSignature, FileText, Mail, Plus, RefreshCcw, Send } from 'lucide-react';
import { classNames } from '../lib';
import { marketplacePost, marketplaceRequest } from '../marketplace-api';
import { EVENT_LABEL, EmailList, STATUS_LABEL, STATUS_TONE, SignatureCard, TeamPanel, type ContractEvent, type FollowUp, type Signature, type TeamMember } from '../partner-contracts';
import { sameList } from '../email-list';
import type { SectionProps } from '../shell';
import { Drawer, EmptyState, Notice, PageHeader, Pill, SearchField, Segmented, SkeletonRows, Tabs, errorText, formatDate, useDebounced, useMember } from '../ui';
import { AgreementBuilder } from './agreement-builder';
import { VERTICAL_LABELS, applies, blankBody, withDefaults, type AgreementBody, type DealVertical, type Field, type Template, type Values } from './agreement-lib';

type Contract = {
  id: string; reference: string; status: keyof typeof STATUS_LABEL; vertical: DealVertical; template_name: string; body: AgreementBody | null; details: Values;
  stakeholder_ids: string[]; partner_emails: string[]; cc_emails: string[]; follow_ups: FollowUp[]; events: ContractEvent[]; next_follow_up_at: string | null;
  hash_signature?: Signature | null; partner_signature?: Signature | null; sign_expires_at?: string | null; final_sha256?: string | null; has_final: boolean; updated_at: string;
};
type Data = { contracts: Contract[]; templates: Template[]; team: TeamMember[]; party_fields: Field[]; mail_configured: boolean };
type Preview = { html: string; missing: string[]; problems: string[] };
type Start = { template_name: string; vertical: DealVertical; body: AgreementBody };

const API = 'agreements';
const CLOSED = ['signed', 'cancelled'];
const LOCKED = ['awaiting_partner', ...CLOSED];
const tone = (s: Contract['status']) => (s === 'cancelled' ? 'neutral' : STATUS_TONE[s]);
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const due = (c: Contract) => Boolean(c.next_follow_up_at && c.next_follow_up_at.slice(0, 10) <= today() && !CLOSED.includes(c.status));
const copyOf = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
/** While choices are typed one per line, unfinished lines are not sent. */
const tidy = (body: AgreementBody) => { const b = copyOf(body); for (const g of b.groups) for (const f of g.fields) if (f.options) f.options = f.options.map((o) => o.trim()).filter(Boolean); return b; };

/** Live contract text and what is still missing, a moment after typing stops. */
function usePreview(body: AgreementBody, details: Values, on: boolean) {
  const [preview, setPreview] = useState<Preview | null>(null); const [error, setError] = useState('');
  const input = useDebounced(JSON.stringify({ body: tidy(body), details }), 500);
  useEffect(() => {
    if (!on) return;
    let alive = true;
    marketplacePost<{ result: Preview }>(API, { action: 'preview', ...JSON.parse(input) })
      .then((d) => { if (alive) { setPreview({ ...d.result, html: d.result.html.replace(/<div class="toolbar">.*?<\/div>/, '') }); setError(''); } })
      .catch((e) => { if (alive) setError(errorText(e, 'The preview could not be made.')); });
    return () => { alive = false; };
  }, [input, on]);
  return { preview, error };
}

function PreviewPane({ preview, error }: { preview: Preview | null; error: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const scroll = useRef(0);
  // The same document is rewritten on each change, so the reader keeps their place.
  useEffect(() => {
    const doc = frame.current?.contentDocument;
    if (!doc || !preview) return;
    scroll.current = doc.scrollingElement?.scrollTop || 0;
    doc.open(); doc.write(preview.html); doc.close();
    if (doc.scrollingElement) doc.scrollingElement.scrollTop = scroll.current;
  }, [preview]);
  return (
    <aside className="ag-preview">
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {preview?.problems.length ? <Notice tone="warn">{preview.problems.slice(0, 3).join(' ')}</Notice> : null}
      {/* Same origin without scripts: the page can write into the frame, and nothing in the contract can run. */}
      <iframe ref={frame} title="Contract preview" sandbox="allow-same-origin" />
    </aside>
  );
}

function FormField({ field, value, disabled, onChange }: { field: Field; value: string; disabled: boolean; onChange: (value: string) => void }) {
  const props = { value, disabled, onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => onChange(['pan', 'gstin'].includes(field.key) ? e.target.value.toUpperCase() : e.target.value) };
  const options = field.type === 'yes_no' ? ['Yes', 'No'] : field.options || [];
  return (
    <label className={classNames('cx-field', field.type === 'textarea' && 'ag-wide')}>
      <span>{field.label}{field.required ? <em className="req"> *</em> : null}</span>
      {field.type === 'textarea' ? <textarea rows={3} {...props} />
        : field.type === 'select' || field.type === 'yes_no' ? <select {...props}><option value="">Choose…</option>{options.map((o) => <option key={o}>{o}</option>)}</select>
        : <input type={field.type === 'date' ? 'date' : field.key === 'contact_email' ? 'email' : 'text'} inputMode={['number', 'money', 'percent'].includes(field.type) ? 'decimal' : undefined} {...props} />}
      {field.help ? <small>{field.help}</small> : null}
    </label>
  );
}

export default function ContractsPage({ navigate, tab }: SectionProps) {
  const { member, can } = useMember();
  const canWrite = can('cafes.write');
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const [view, setView] = useState<'contracts' | 'templates' | 'team'>(tab === 'templates' || tab === 'team' ? tab : 'contracts');
  const [filter, setFilter] = useState<'open' | 'signed' | 'all'>('open'); const [vertical, setVertical] = useState(''); const [search, setSearch] = useState('');
  const [open, setOpenState] = useState<{ contract: Contract | null; start: Start; key: number } | null>(null);
  // One key per opening: saving a new contract must not reset the drawer.
  const opened = useRef(0);
  const setOpen = useCallback((next: { contract: Contract | null; start: Start } | null) => { opened.current += 1; setOpenState(next && { ...next, key: opened.current }); }, []);
  const [picking, setPicking] = useState(false);
  const [template, setTemplate] = useState<Template | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setData(await marketplaceRequest<Data>(API)); } catch (e) { setError(errorText(e, 'Could not load contracts.')); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const matching = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.contracts || []).filter((c) => (!vertical || c.vertical === vertical) && (!q || [c.details.trading_name, c.details.legal_name, c.reference, c.details.contact_email].some((v) => v?.toLowerCase().includes(q))));
  }, [data, vertical, search]);
  const inFilter = (c: Contract, f: typeof filter) => f === 'all' || (f === 'signed' ? c.status === 'signed' : !CLOSED.includes(c.status));
  const rows = matching.filter((c) => inFilter(c, filter));

  const openContract = (c: Contract) => { if (c.body) setOpen({ contract: c, start: { template_name: c.template_name, vertical: c.vertical, body: c.body } }); else navigate('partners', { tab: 'contracts' }); };
  const saved = (c: Contract) => { setData((d) => d && { ...d, contracts: [c, ...d.contracts.filter((x) => x.id !== c.id)] }); setOpenState((o) => o && { ...o, contract: c }); };
  const closeContract = useCallback(() => setOpen(null), [setOpen]);
  const closeTemplate = useCallback(() => setTemplate(null), []);
  const closePicker = useCallback(() => setPicking(false), []);
  const archive = async (t: Template) => {
    if (!window.confirm(`Remove the template “${t.name}”? Contracts already made from it stay as they are.`)) return;
    try { await marketplacePost(API, { action: 'archive_template', id: t.id }); setNotice('Template removed.'); await load(); } catch (e) { setError(errorText(e, 'Could not remove the template.')); }
  };

  return (
    <div className="cx-stack">
      <PageHeader title="Contracts" actions={<>
        <button className="cx-button ghost" disabled={loading} onClick={() => void load()}><RefreshCcw size={15} className={loading ? 'spin' : ''} /> Refresh</button>
        {canWrite && data ? <button className="cx-button primary" onClick={() => setPicking(true)}><Plus size={15} /> New contract</button> : null}
      </>} />
      <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
      <Notice tone="good" onClose={() => setNotice('')}>{notice}</Notice>
      <Tabs value={view} onChange={setView} tabs={[{ id: 'contracts', label: 'Contracts', badge: data?.contracts.filter(due).length || null }, { id: 'templates', label: 'Templates' }, { id: 'team', label: 'Hash signatories' }]} />
      {data && !data.mail_configured ? <Notice tone="warn">Email is not set up on the marketplace backend, so contracts can’t be emailed and partners can’t get their signing code.</Notice> : null}

      {view === 'team' ? <TeamPanel canWrite={canWrite} /> : !data ? (error ? null : <section className="cx-card flush"><SkeletonRows rows={5} columns={5} /></section>) : view === 'contracts' ? (
        <>
          <div className="cx-toolbar">
            <SearchField value={search} onChange={setSearch} placeholder="Partner, reference or email" />
            <div className="cx-toolbar-right">
              <select className="cx-select" aria-label="Vertical" value={vertical} onChange={(e) => setVertical(e.target.value)}><option value="">All verticals</option>{Object.entries(VERTICAL_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
              <Segmented label="Status" value={filter} onChange={setFilter} options={([['open', 'In progress'], ['signed', 'Signed'], ['all', 'All']] as const).map(([id, label]) => ({ id, label, count: matching.filter((c) => inFilter(c, id)).length }))} />
            </div>
          </div>
          <section className="cx-card flush">
            {rows.length ? (
              <div className="ag-table" role="table" aria-label="Contracts">
                <div className="ag-row head" role="row">{['Partner', 'Contract', 'Status', 'Next follow-up', 'Updated'].map((h) => <span key={h} role="columnheader">{h}</span>)}</div>
                {rows.map((c) => (
                  <button type="button" role="row" className="ag-row" key={c.id} onClick={() => openContract(c)}>
                    <span role="cell"><strong>{c.details.trading_name || 'No name yet'}</strong><small>{c.reference}</small></span>
                    <span role="cell">{c.body?.title || 'Marketplace pilot agreement'}<small>{VERTICAL_LABELS[c.vertical]}</small></span>
                    <span role="cell"><Pill tone={tone(c.status)}>{STATUS_LABEL[c.status]}</Pill></span>
                    <span role="cell" className={due(c) ? 'ag-due' : ''}>{c.next_follow_up_at && !CLOSED.includes(c.status) ? formatDate(c.next_follow_up_at) : '–'}</span>
                    <span role="cell">{formatDate(c.updated_at, true)}</span>
                  </button>
                ))}
              </div>
            ) : <EmptyState title={data.contracts.length ? 'No contracts match' : 'No contracts yet'}>{data.contracts.length ? 'Try another filter or search.' : 'Start one from a template, such as cloud gaming.'}</EmptyState>}
          </section>
        </>
      ) : (
        <div className="ag-cards">
          {data.templates.map((t) => (
            <section className="cx-card" key={t.id}>
              <div className="cx-card-head"><div><h2>{t.name}</h2><p>{t.description || t.body.title}</p></div><Pill tone="accent">{VERTICAL_LABELS[t.vertical]}</Pill></div>
              <small className="cx-muted">{t.built_in ? 'Built in' : `Changed ${formatDate(t.updated_at)} by ${t.updated_by}`} · {t.body.groups.reduce((n, g) => n + g.fields.length, 0)} fields · {t.body.sections.length} sections</small>
              {canWrite ? <div className="cx-toolbar-right">
                <button className="cx-button small primary" onClick={() => setOpen({ contract: null, start: { template_name: t.name, vertical: t.vertical, body: copyOf(t.body) } })}>Use</button>
                <button className="cx-button small" onClick={() => setTemplate(t.built_in ? { ...copyOf(t), id: '', name: `${t.name} (copy)`, built_in: false } : copyOf(t))}>{t.built_in ? 'Copy and edit' : 'Edit'}</button>
                {t.built_in ? null : <button className="cx-button small ghost" onClick={() => void archive(t)}>Remove</button>}
              </div> : null}
            </section>
          ))}
          {canWrite ? <button type="button" className="ag-new" onClick={() => setTemplate({ id: '', name: '', vertical: 'other', description: '', body: blankBody() })}><Plus size={16} /> New template</button> : null}
        </div>
      )}

      {picking && data ? (
        <Drawer title="New contract" subtitle="Choose what to start from. You can change the form and clauses for this deal." width={620} onClose={closePicker}>
          {data.templates.map((t) => (
            <button type="button" className="ag-pick" key={t.id} onClick={() => { setPicking(false); setOpen({ contract: null, start: { template_name: t.name, vertical: t.vertical, body: copyOf(t.body) } }); }}>
              <span><strong>{t.name}</strong><small>{t.description || t.body.title}</small></span><Pill tone="accent">{VERTICAL_LABELS[t.vertical]}</Pill>
            </button>
          ))}
          <button type="button" className="ag-pick" onClick={() => { setPicking(false); navigate('partners', { tab: 'contracts' }); }}>
            <span><strong>Marketplace partner pilot</strong><small>Opens on the Partners page, because signing it also creates the partner’s login.</small></span><Pill tone="accent">Marketplace</Pill>
          </button>
        </Drawer>
      ) : null}
      {open && data ? <AgreementDrawer key={open.key} contract={open.contract} start={open.start} data={data} canWrite={canWrite} canSign={['owner', 'admin'].includes(member?.role || '')} onClose={closeContract} onSaved={saved} onTemplates={load} onTeam={() => { setOpen(null); setView('team'); }} /> : null}
      {template && data ? <TemplateDrawer template={template} party={data.party_fields} onClose={closeTemplate} onSaved={async (name) => { setTemplate(null); setNotice(`Template “${name}” saved.`); await load(); }} /> : null}
    </div>
  );
}

/* ---------------- One contract ---------------- */

type View = 'details' | 'wording' | 'send';

function AgreementDrawer({ contract, start, data, canWrite, canSign, onClose, onSaved, onTemplates, onTeam }: {
  contract: Contract | null; start: Start; data: Data; canWrite: boolean; canSign: boolean; onClose: () => void; onSaved: (c: Contract) => void; onTemplates: () => Promise<void>; onTeam: () => void;
}) {
  const { team, party_fields: party, mail_configured: mailReady } = data;
  const signatories = team.filter((t) => t.active && t.is_signatory);
  const [view, setView] = useState<View>(contract && (LOCKED.includes(contract.status) || contract.status === 'agreed') ? 'send' : 'details');
  const [body, setBody] = useState<AgreementBody>(() => copyOf(start.body));
  const [vertical, setVertical] = useState<DealVertical>(start.vertical);
  const [details, setDetails] = useState<Values>(() => (contract ? { ...contract.details } : withDefaults(start.body, {})));
  const [cc, setCc] = useState<string[]>(contract?.stakeholder_ids || signatories.map((t) => t.id));
  const [partnerEmails, setPartnerEmails] = useState<string[]>(contract?.partner_emails || []);
  const [ccEmails, setCcEmails] = useState<string[]>(contract?.cc_emails || []);
  const [message, setMessage] = useState(''); const [signer, setSigner] = useState(signatories[0]?.id || '');
  const [note, setNote] = useState({ note: '', channel: 'call', next_at: '' });
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(''); const [error, setError] = useState(''); const [notice, setNotice] = useState('');

  const status = contract?.status;
  const locked = Boolean(status && LOCKED.includes(status));
  const editable = canWrite && !locked;
  const recipientsEditable = editable || (canWrite && status === 'awaiting_partner');
  // A field added to the form after the contract was saved starts with its own starting value.
  const values = withDefaults(body, details);
  const { preview, error: previewError } = usePreview(body, values, editable);
  const snapshot = JSON.stringify([body, details, vertical]);
  const [savedTerms, setSavedTerms] = useState(contract ? snapshot : '');
  const termsDirty = editable && snapshot !== savedTerms;
  const recipientsDirty = !contract || !sameList(contract.stakeholder_ids, cc) || !sameList(contract.partner_emails, partnerEmails) || !sameList(contract.cc_emails, ccEmails);
  const dirty = recipientsEditable && (termsDirty || recipientsDirty);
  const missing = preview?.missing || [];
  const broken = Boolean(preview?.problems.length || previewError);

  const run = async (label: string, work: () => Promise<void>) => { setBusy(label); setError(''); setNotice(''); try { await work(); } catch (e) { setError(errorText(e, 'Something went wrong.')); } finally { setBusy(''); } };
  const save = async (): Promise<Contract> => {
    if (contract && !dirty) return contract;
    const recipients = { stakeholder_ids: cc, partner_emails: partnerEmails, cc_emails: ccEmails };
    const terms = { body: tidy(body), details: values, vertical };
    const { result } = await marketplacePost<{ result: Contract }>(API, contract ? { action: 'update', id: contract.id, ...recipients, ...(termsDirty ? terms : {}) } : { action: 'create', template_name: start.template_name, ...recipients, ...terms });
    setSavedTerms(snapshot);
    onSaved(result);
    return result;
  };
  const act = async (payload: Record<string, unknown>) => { const { result } = await marketplacePost<{ result: Contract }>(API, payload); onSaved(result); };
  const close = useCallback(() => { if (!dirty || (!contract && JSON.stringify(details) === JSON.stringify(withDefaults(start.body, {}))) || window.confirm('Close without saving your changes?')) onClose(); }, [dirty, contract, details, start.body, onClose]);
  const edit = (change: (b: AgreementBody) => void) => setBody((cur) => { const next = copyOf(cur); change(next); return next; });

  const recipients = [...new Set([details.contact_email || '', ...partnerEmails].map((e) => e.trim().toLowerCase()).filter(Boolean))];
  const mailResult = (mail: { to?: string[]; error?: string }, done: string) => (mail?.error ? `${done} The email could not be sent (${mail.error}). Copy the signing link below and send it yourself.` : `${done} The signing link was emailed to ${mail?.to?.join(', ')}.`);
  const saveAsTemplate = () => {
    const name = window.prompt('Name for the new template', `${start.template_name || body.title} (copy)`)?.trim();
    if (name) void run('template', async () => { await marketplacePost(API, { action: 'save_template', name, vertical, description: '', body: tidy(body) }); await onTemplates(); setNotice(`Saved as the template “${name}”. The partner’s details are not in it.`); });
  };

  return (
    <Drawer
      width={editable && view !== 'send' ? 1320 : 860} onClose={close}
      title={details.trading_name || body.title}
      subtitle={contract ? <>{contract.reference} <Pill tone={tone(contract.status)}>{STATUS_LABEL[contract.status]}</Pill></> : `New · ${start.template_name}`}
      actions={contract ? <a className="cx-button small" href={`/api/marketplace/agreements/${contract.id}/document?variant=${contract.has_final ? 'final' : 'draft'}`} target="_blank" rel="noreferrer"><FileText size={14} /> {contract.status === 'signed' ? 'Signed PDF' : 'PDF'}</a> : null}
    >
      <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
      <Notice tone="good" onClose={() => setNotice('')}>{notice}</Notice>
      <Tabs value={view} onChange={setView} tabs={[{ id: 'details', label: 'Details', badge: editable && missing.length ? missing.length : null }, { id: 'wording', label: 'Form and clauses', hidden: !editable }, { id: 'send', label: 'Send and sign' }]} />
      {locked && status !== 'cancelled' ? <Notice>The terms are frozen because Hash has signed. To change them, cancel this contract and start a new one.</Notice> : null}

      <div className={classNames('ag-layout', editable && view !== 'send' && 'with-preview')}>
        <div className="cx-stack">
          {view === 'details' ? <>
            {[{ title: 'Partner', fields: party.slice(0, 6) }, { title: 'Who signs for the partner', fields: party.slice(6) }, ...body.groups].map((g, i) => {
              const fields = g.fields.filter((f) => applies(body, values, f.when));
              return fields.length ? (
                <section className="cx-card" key={`${g.title}-${i}`}>
                  <h2>{g.title}</h2>
                  <div className="ag-pair">{fields.map((f) => <FormField key={f.key} field={f} value={values[f.key] || ''} disabled={!editable} onChange={(value) => setDetails((d) => ({ ...d, [f.key]: value }))} />)}</div>
                </section>
              ) : null;
            })}
            <section className="cx-card"><label className="cx-field">Vertical<select value={vertical} disabled={!editable} onChange={(e) => setVertical(e.target.value as DealVertical)}>{Object.entries(VERTICAL_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label></section>
          </> : view === 'wording' ? <>
            <Notice>These changes apply to this contract only. <button type="button" className="ag-link" disabled={!!busy || broken} onClick={saveAsTemplate}>Save as a new template</button> to use them again.</Notice>
            <AgreementBuilder body={body} party={party} edit={edit} onError={setError} />
          </> : <>
            {status === 'agreed' && canWrite ? (
              <section className="cx-card">
                <h2><FileSignature size={16} /> Sign for Hash and send</h2>
                {missing.length ? <Notice tone="warn">Fill these first: {missing.join(', ')}.</Notice> : null}
                {!canSign ? <Notice>Only an owner or admin can sign for Hash.</Notice> : !signatories.length ? <Notice tone="warn">No one is set up to sign for Hash. <button type="button" className="ag-link" onClick={onTeam}>Add a signatory</button></Notice> : (
                  <div className="ag-pair">
                    <label className="cx-field">Signing for Hash<select value={signer} onChange={(e) => setSigner(e.target.value)}><option value="">Choose…</option>{signatories.map((t) => <option key={t.id} value={t.id}>{t.name}{t.title ? `, ${t.title}` : ''}</option>)}</select></label>
                    <label className="cx-field">Message in the email (optional)<input value={message} onChange={(e) => setMessage(e.target.value)} /></label>
                  </div>
                )}
                <div className="cx-toolbar-right">
                  <button className="cx-button primary" disabled={!!busy || !canSign || !signer || !preview || missing.length > 0 || broken} onClick={() => void run('sign', async () => {
                    const who = signatories.find((t) => t.id === signer);
                    if (!window.confirm(`Sign as ${who?.name} for Hashforgamers Private Limited${mailReady ? ` and email the signing link to ${recipients.join(', ')}` : ''}? The terms will be frozen.`)) return;
                    const c = await save();
                    const { result } = await marketplacePost<{ result: { contract: Contract; sign_link: string; mail: { to?: string[]; error?: string } } }>(API, { action: 'sign_and_send', id: c.id, signer_id: signer, message: message || undefined });
                    onSaved(result.contract); setLink(result.sign_link); setMessage(''); setNotice(mailResult(result.mail, 'Signed for Hash.'));
                  })}><Send size={15} /> {busy === 'sign' ? 'Signing…' : 'Sign and send'}</button>
                  <button className="cx-button" disabled={!!busy} onClick={() => void run('reopen', () => act({ action: 'set_status', id: contract!.id, status: 'negotiating' }))}>Back to follow-up</button>
                </div>
              </section>
            ) : null}

            {editable && status !== 'agreed' ? (
              <section className="cx-card">
                <h2><Mail size={16} /> Email the draft</h2>
                <label className="cx-field">Message (optional)<textarea rows={2} value={message} placeholder="Added above the key terms and the attached PDF" onChange={(e) => setMessage(e.target.value)} /></label>
                {missing.length ? <small className="cx-muted">Still open in this draft: {missing.join(', ')}. You can send it now; the email asks the partner for their missing details.</small> : null}
                <div className="cx-toolbar-right">
                  <button className="cx-button primary" disabled={!!busy || !mailReady || broken || !details.contact_email} onClick={() => void run('send', async () => {
                    if (!window.confirm(`Email the draft to ${recipients.join(', ')}?`)) return;
                    const c = await save();
                    const { result } = await marketplacePost<{ result: { contract: Contract; sent: { to: string[]; cc: string[] } } }>(API, { action: 'send_draft', id: c.id, message: message || undefined });
                    onSaved(result.contract); setMessage(''); setNotice(`Draft emailed to ${result.sent.to.join(', ')}${result.sent.cc.length ? `, CC ${result.sent.cc.join(', ')}` : ''}.`);
                  })}><Mail size={15} /> {busy === 'send' ? 'Sending…' : 'Email draft'}</button>
                  <button className="cx-button" disabled={!!busy || broken} onClick={() => void run('agree', async () => { const c = await save(); await act({ action: 'set_status', id: c.id, status: 'agreed' }); })}><CheckCircle2 size={15} /> Partner agreed the terms</button>
                </div>
                {!details.contact_email ? <small className="cx-muted">Add the signatory’s email in Details to send it.</small> : null}
              </section>
            ) : null}

            {contract?.hash_signature ? (
              <section className="cx-card">
                <h2>Signatures</h2>
                <div className="sig-grid">
                  <SignatureCard label="Hashforgamers Private Limited" sig={contract.hash_signature} />
                  <SignatureCard label={details.legal_name || details.trading_name} sig={contract.partner_signature} pending={status === 'awaiting_partner' ? `Waiting. The link works until ${formatDate(contract.sign_expires_at, true)}.` : undefined} />
                </div>
                {link && status === 'awaiting_partner' ? <div className="ag-copy"><input className="cx-input" readOnly aria-label="Signing link" value={link} onFocus={(e) => e.target.select()} /><button className="cx-button" onClick={() => void navigator.clipboard.writeText(link).then(() => setNotice('Signing link copied.'))}><Copy size={14} /> Copy</button></div> : null}
                {canWrite && status === 'awaiting_partner' ? <div className="cx-toolbar-right"><button className="cx-button" disabled={!!busy} onClick={() => void run('resend', async () => {
                  if (!window.confirm(`Email a new signing link to ${recipients.join(', ')}? The old link stops working.`)) return;
                  const c = await save();
                  const { result } = await marketplacePost<{ result: { contract: Contract; sign_link: string; mail: { to?: string[]; error?: string } } }>(API, { action: 'resend_link', id: c.id });
                  onSaved(result.contract); setLink(result.sign_link); setNotice(mailResult(result.mail, 'New link made.'));
                })}><Send size={15} /> {busy === 'resend' ? 'Sending…' : 'Send a new link'}</button></div> : null}
                {contract.final_sha256 ? <small className="cx-muted mono">SHA-256 {contract.final_sha256}</small> : null}
              </section>
            ) : null}

            <section className="cx-card">
              <h2>Who gets the emails</h2>
              <EmailList label="Other partner emails" hint="They get the draft, the signing link and the signed copy. The signing code goes only to the signatory." placeholder="partner@company.com" values={partnerEmails} exclude={details.contact_email} onChange={setPartnerEmails} disabled={!recipientsEditable} />
              {team.some((t) => t.active) ? <div className="stakeholder-list">{team.filter((t) => t.active).map((t) => (
                <label key={t.id} className="stakeholder"><input type="checkbox" disabled={!recipientsEditable} checked={cc.includes(t.id)} onChange={(e) => setCc(e.target.checked ? [...cc, t.id] : cc.filter((x) => x !== t.id))} /><span><strong>{t.name}</strong><small>CC · {t.email}</small></span></label>
              ))}</div> : null}
              <EmailList label="CC someone else at Hash" placeholder="name@hashforgamers.com" values={ccEmails} onChange={setCcEmails} disabled={!recipientsEditable} />
            </section>

            {contract ? (
              <section className="cx-card">
                <h2>Follow-ups and history</h2>
                {canWrite && !CLOSED.includes(contract.status) ? (
                  <div className="ag-follow">
                    <label className="cx-field">Type<select value={note.channel} onChange={(e) => setNote({ ...note, channel: e.target.value })}><option value="call">Call</option><option value="whatsapp">WhatsApp</option><option value="email">Email</option><option value="meeting">Meeting</option><option value="note">Note</option></select></label>
                    <label className="cx-field">What happened<input value={note.note} placeholder="Agreed ₹7 an hour, wants 30 days’ notice" onChange={(e) => setNote({ ...note, note: e.target.value })} /></label>
                    <label className="cx-field">Next follow-up<input type="date" min={today()} value={note.next_at} onChange={(e) => setNote({ ...note, next_at: e.target.value })} /></label>
                    <button className="cx-button" disabled={!!busy || note.note.trim().length < 2} onClick={() => void run('note', async () => { await act({ action: 'follow_up', id: contract.id, note: note.note, channel: note.channel, next_at: note.next_at || null }); setNote({ ...note, note: '', next_at: '' }); })}>Add</button>
                  </div>
                ) : null}
                <ol className="timeline">
                  {[...contract.follow_ups.map((f) => ({ at: f.at, kind: '', title: f.channel, text: f.note, by: `${f.by}${f.next_at ? ` · next ${formatDate(f.next_at)}` : ''}` })),
                    ...contract.events.filter((e) => e.type !== 'updated').map((e) => ({ at: e.at, kind: 'event', title: EVENT_LABEL[e.type] || e.type.replace(/_/g, ' '), text: [e.to?.length && `to ${e.to.join(', ')}`, e.cc?.length && `CC ${e.cc.join(', ')}`, e.error].filter(Boolean).join(' · '), by: e.by }))]
                    .sort((a, b) => b.at.localeCompare(a.at)).map((x, i) => <li key={i} className={x.kind}><b>{x.title}</b>{x.text ? ` · ${x.text}` : ''}<small>{formatDate(x.at, true)} · {x.by}</small></li>)}
                </ol>
                {canWrite && !CLOSED.includes(contract.status) ? <div className="cx-toolbar-right"><button className="cx-button ghost" disabled={!!busy} onClick={() => { if (window.confirm('Cancel this contract? The signing link stops working. This can’t be undone.')) void run('cancel', () => act({ action: 'set_status', id: contract.id, status: 'cancelled' })); }}>Cancel contract</button></div> : null}
              </section>
            ) : null}
          </>}
        </div>
        {editable && view !== 'send' ? <PreviewPane preview={preview} error={previewError} /> : null}
      </div>

      {recipientsEditable ? (
        <div className="ag-save">
          <button className="cx-button primary" disabled={!!busy || !dirty || broken} onClick={() => void run('save', async () => { await save(); setNotice('Saved.'); })}>{busy === 'save' ? 'Saving…' : contract ? 'Save changes' : 'Save draft'}</button>
          {view !== 'send' ? <button className="cx-button" onClick={() => setView('send')}>Next: send and sign</button> : null}
          <small className="cx-muted">{dirty ? 'Not saved yet' : 'All changes saved'}</small>
        </div>
      ) : null}
    </Drawer>
  );
}

/* ---------------- One template ---------------- */

function TemplateDrawer({ template, party, onClose, onSaved }: { template: Template; party: Field[]; onClose: () => void; onSaved: (name: string) => Promise<void> }) {
  const [draft, setDraft] = useState(template);
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const { preview, error: previewError } = usePreview(draft.body, withDefaults(draft.body, {}), true);
  const edit = (change: (b: AgreementBody) => void) => setDraft((cur) => { const body = copyOf(cur.body); change(body); return { ...cur, body }; });
  const changed = JSON.stringify(draft) !== JSON.stringify(template);
  const close = useCallback(() => { if (!changed || window.confirm('Close without saving this template?')) onClose(); }, [changed, onClose]);
  const save = async () => {
    setBusy(true); setError('');
    try { await marketplacePost(API, { action: 'save_template', id: draft.id || undefined, name: draft.name, vertical: draft.vertical, description: draft.description, body: tidy(draft.body) }); await onSaved(draft.name); }
    catch (e) { setError(errorText(e, 'Could not save the template.')); setBusy(false); }
  };
  return (
    <Drawer width={1320} title={draft.name || 'New template'} subtitle="Contracts already made from a template don’t change when you edit it." onClose={close}>
      <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
      <div className="ag-layout with-preview">
        <div className="cx-stack">
          <section className="cx-card"><div className="ag-pair">
            <label className="cx-field">Template name<input value={draft.name} maxLength={160} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
            <label className="cx-field">Vertical<select value={draft.vertical} onChange={(e) => setDraft({ ...draft, vertical: e.target.value as DealVertical })}>{Object.entries(VERTICAL_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
            <label className="cx-field ag-wide">Description<input value={draft.description} maxLength={400} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></label>
          </div></section>
          <AgreementBuilder body={draft.body} party={party} edit={edit} onError={setError} />
        </div>
        <PreviewPane preview={preview} error={previewError} />
      </div>
      <div className="ag-save"><button className="cx-button primary" disabled={busy || draft.name.trim().length < 2 || Boolean(preview?.problems.length || previewError)} onClick={() => void save()}>{busy ? 'Saving…' : 'Save template'}</button></div>
    </Drawer>
  );
}
