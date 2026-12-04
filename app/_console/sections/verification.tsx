'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Download, ExternalLink, FileQuestion, FileText, HeartHandshake, Mail, MoreHorizontal, RefreshCcw, Send, ShieldCheck, Upload, UserRound, X } from 'lucide-react';
import type { SectionProps } from '../shell';
import { Notice, PageHeader, Pager, Pagination, Pill, SearchField, Segmented, errorText, formatDate, relativeTime, useDebounced, useMember } from '../ui';
import VendorDetailModal from './cafe-drawer';
import { VendorDetail, VendorDocument, VendorRow, apiRequest, cafeLabel, classNames, registeredName, statusTone } from '../lib';

type QueueRow = {
  vendor_id: number; cafe_name: string; display_name?: string | null; owner_name: string; status: string; created_at?: string;
  documents_total: number; documents_verified: number; documents_to_review: number; documents_rejected: number;
  oldest_upload?: string | null; last_upload?: string | null;
  followup_id?: number | null; followup_due_at?: string | null; followup_reminders?: number | null;
};
type QueueFilter = 'needs_review' | 'awaiting_reupload' | 'all';
type ReviewDocument = VendorDocument & { preview_kind?: 'pdf' | 'image' | 'file' | 'none' };
/** A rejection or missing document waiting to be emailed to the cafe with "Send to cafe". */
type DocumentRequest = { id: number; kind: 'reupload' | 'missing'; document_type: string; document_id?: number | null; label: string; reason: string; requested_by?: string | null; created_at?: string | null };
type RequestList = { requests: DocumentRequest[]; last_sent_at?: string | null; last_sent_count?: number };

export const REQUIRED_DOCUMENTS = [
  { type: 'business_registration', label: 'Business registration', short: 'Business' },
  { type: 'owner_identification_proof', label: 'Owner ID proof', short: 'Owner ID' },
  { type: 'tax_identification_number', label: 'Tax ID (GST / PAN)', short: 'Tax ID' },
  { type: 'bank_acc_details', label: 'Bank account details', short: 'Bank' },
] as const;

const json = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** Newest upload of each required type, in a fixed order, plus any other types. */
export function latestDocuments(docs: ReviewDocument[] = []) {
  const byType = new Map<string, ReviewDocument>();
  for (const doc of docs) {
    const key = (doc.document_type || '').toLowerCase();
    const current = byType.get(key);
    if (!current || new Date(doc.uploaded_at || 0).getTime() > new Date(current.uploaded_at || 0).getTime()) byType.set(key, doc);
  }
  const required = REQUIRED_DOCUMENTS.map((meta) => ({ ...meta, doc: byType.get(meta.type) || null }));
  const extra = [...byType.entries()].filter(([key]) => !REQUIRED_DOCUMENTS.some((m) => m.type === key))
    .map(([key, doc]) => ({ type: key, label: key.replaceAll('_', ' '), short: key.replaceAll('_', ' '), doc }));
  return [...required, ...extra];
}

export function documentFileUrl(vendorId: number, documentId: number, download = false) {
  return `/api/backend/admin/vendors/${vendorId}/documents/${documentId}/file${download ? '?download=1' : ''}`;
}

export function previewKindFor(doc?: ReviewDocument | null): 'pdf' | 'image' | 'file' | 'none' {
  if (!doc) return 'none';
  if (doc.preview_kind) return doc.preview_kind;
  const url = (doc.document_url || doc.documentUrl || '').split('?')[0].toLowerCase();
  if (url.endsWith('.pdf')) return 'pdf';
  if (/\.(jpe?g|png|webp|gif)$/.test(url)) return 'image';
  return url ? 'file' : 'none';
}

const docTone = (status?: string) => {
  const s = (status || '').toLowerCase();
  return s === 'verified' ? 'good' : s === 'rejected' ? 'bad' : s ? 'warn' : 'neutral';
};
const docLabel = (status?: string) => {
  const s = (status || '').toLowerCase();
  return s === 'verified' ? 'Approved' : s === 'rejected' ? 'Re-upload asked' : s ? 'To review' : 'Missing';
};
const isRequired = (type: string) => REQUIRED_DOCUMENTS.some((m) => m.type === type);

export function DocumentPreview({ vendorId, doc }: { vendorId: number; doc: ReviewDocument | null }) {
  const [failed, setFailed] = useState(false);
  const kind = previewKindFor(doc);
  if (!doc) return <div className="vx-preview-empty"><FileQuestion size={28} /><strong>Not uploaded yet</strong><span>Ask the cafe to upload it from their dashboard.</span></div>;
  const src = documentFileUrl(vendorId, doc.id);
  if (failed) return <div className="vx-preview-empty"><FileQuestion size={28} /><strong>This file could not be opened</strong><span>Download it, or ask the cafe to upload it again.</span></div>;
  if (kind === 'image') {
    // eslint-disable-next-line @next/next/no-img-element
    return <img key={src} className="vx-preview-image" src={src} alt={doc.document_type} onError={() => setFailed(true)} />;
  }
  if (kind === 'pdf') return <iframe key={src} className="vx-preview-frame" src={`${src}#navpanes=0&view=FitH`} title={doc.document_type} />;
  return <div className="vx-preview-empty"><FileText size={28} /><strong>No preview for this file type</strong><span>Word files can&apos;t be shown in the browser. Download to check it.</span><a className="cx-button small" href={documentFileUrl(vendorId, doc.id, true)}><Download size={14} /> Download</a></div>;
}

export default function VerificationSection({ openVendorId, tab, navigate }: SectionProps) {
  const { can } = useMember();
  const canReview = can('cafes.write');
  const [filter, setFilter] = useState<QueueFilter>(tab === 'awaiting_reupload' || tab === 'all' ? tab : 'needs_review');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounced(search.trim(), 300);
  const [page, setPage] = useState(1);
  const [queue, setQueue] = useState<QueueRow[] | null>(null);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [counts, setCounts] = useState<{ cafes_to_review: number; cafes_awaiting_reupload: number } | null>(null);
  const [queueLoading, setQueueLoading] = useState(false);
  const [parked, setParked] = useState(0);
  const [selectedId, setSelectedId] = useState<number | null>(openVendorId || null);
  const [detail, setDetail] = useState<VendorDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [activeType, setActiveType] = useState<string>(REQUIRED_DOCUMENTS[0].type);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [requestList, setRequestList] = useState<RequestList | null>(null);
  const [sendNote, setSendNote] = useState('');
  const [moreOpen, setMoreOpen] = useState(false);
  const [infoMessage, setInfoMessage] = useState('');
  const [showProfile, setShowProfile] = useState(false);
  const queueRequest = useRef(0);
  const detailRequest = useRef(0);

  useEffect(() => { setPage(1); }, [filter, debouncedSearch]);

  const loadQueue = useCallback(async () => {
    const id = ++queueRequest.current;
    setQueueLoading(true);
    const params = new URLSearchParams({ filter, page: String(page), per_page: '25' });
    if (debouncedSearch) params.set('search', debouncedSearch);
    try {
      const data = await apiRequest<{ cafes: QueueRow[]; pagination: Pagination; winback_parked?: number }>(`admin/verification/queue?${params}`);
      if (id === queueRequest.current) { setQueue(data.cafes); setPagination(data.pagination); setParked(data.winback_parked || 0); }
    } catch (e) { if (id === queueRequest.current) { setQueue([]); setError(errorText(e, 'Could not load the queue.')); } }
    finally { if (id === queueRequest.current) setQueueLoading(false); }
    apiRequest<{ documents: { cafes_to_review: number; cafes_awaiting_reupload: number } }>('admin/console/summary').then((s) => setCounts(s.documents)).catch(() => undefined);
  }, [filter, page, debouncedSearch]);
  useEffect(() => { void loadQueue(); }, [loadQueue]);

  const activeId = selectedId ?? queue?.[0]?.vendor_id ?? null;

  const loadDetail = useCallback(async (vendorId: number, keepType = false) => {
    const requestId = ++detailRequest.current;
    if (!keepType) setDetail(null);
    setLoadingDetail(true);
    try {
      const data = await apiRequest<{ vendor: VendorDetail }>(`admin/vendors/${vendorId}`);
      if (requestId !== detailRequest.current) return;
      setDetail(data.vendor);
      if (!keepType) {
        const docs = latestDocuments(data.vendor.documents as ReviewDocument[]);
        const first = docs.find((d) => d.doc && (d.doc.status || '').toLowerCase() !== 'verified') || docs.find((d) => d.doc) || docs[0];
        setActiveType(first.type);
      }
    } catch (e) {
      if (requestId === detailRequest.current) setError(errorText(e, 'Could not load the cafe.'));
    } finally {
      if (requestId === detailRequest.current) setLoadingDetail(false);
    }
  }, []);
  useEffect(() => { if (activeId) void loadDetail(activeId); }, [activeId, loadDetail]);

  const activeIdRef = useRef<number | null>(null);
  const loadRequests = useCallback(async (vendorId: number) => {
    try {
      const data = await apiRequest<RequestList>(`admin/vendors/${vendorId}/documents/requests`);
      if (vendorId === activeIdRef.current) setRequestList(data);
    } catch { if (vendorId === activeIdRef.current) setRequestList(null); }
  }, []);
  useEffect(() => { activeIdRef.current = activeId; setRequestList(null); setSendNote(''); if (activeId) void loadRequests(activeId); }, [activeId, loadRequests]);

  const docs = useMemo(() => latestDocuments((detail?.documents || []) as ReviewDocument[]), [detail]);
  const active = docs.find((d) => d.type === activeType) || docs[0];
  const activeDoc = active?.doc || null;
  const verifiedCount = docs.filter((d) => REQUIRED_DOCUMENTS.some((m) => m.type === d.type) && (d.doc?.status || '').toLowerCase() === 'verified').length;
  const allRequiredUploaded = REQUIRED_DOCUMENTS.every((m) => docs.find((d) => d.type === m.type)?.doc);
  const queueRow = queue?.find((row) => row.vendor_id === activeId);
  const isLive = (detail?.status || '').toLowerCase() === 'active';
  const busy = saving || loadingDetail || !detail || detail.vendor_id !== activeId;
  const pendingRequests = requestList?.requests || [];
  const requestFor = (type: string) => pendingRequests.find((r) => r.document_type === type);
  const activeRequest = active ? requestFor(active.type) : undefined;

  const run = async (label: string, action: () => Promise<unknown>, after?: () => void) => {
    setSaving(true); setError(''); setNotice('');
    try {
      const result = await action();
      if (result && typeof result === 'object' && Array.isArray((result as RequestList).requests)) setRequestList(result as RequestList);
      else if (activeId) void loadRequests(activeId);
      setNotice(label); after?.(); if (activeId) await loadDetail(activeId, true); void loadQueue();
    }
    catch (e) { setError(errorText(e, 'That did not work. Try again.')); }
    finally { setSaving(false); }
  };

  const select = (vendorId: number) => {
    if (vendorId !== activeId && pendingRequests.length && !window.confirm(`${pendingRequests.length} ${pendingRequests.length === 1 ? 'request is' : 'requests are'} not sent to ${detail?.cafe_name || 'this cafe'} yet. They stay on the list for later. Switch cafe?`)) return;
    setSelectedId(vendorId); setRejecting(false); setReason(''); setMoreOpen(false); setNotice(''); setError('');
  };
  const nextUnreviewed = () => {
    const order = docs.filter((d) => d.doc);
    const index = order.findIndex((d) => d.type === activeType);
    const next = [...order.slice(index + 1), ...order.slice(0, index)].find((d) => !['verified', 'rejected'].includes((d.doc?.status || '').toLowerCase()) && !requestFor(d.type));
    if (next) setActiveType(next.type);
  };

  const approveDocument = () => activeDoc && activeId && run(`${active.label} approved.`,
    () => apiRequest(`admin/vendors/${activeId}/documents/verify`, json({ document_ids: [activeDoc.id], status: 'verified', notify: false })), nextUnreviewed);
  // Rejections and missing documents go on the cafe's list; "Send to cafe" emails them together.
  const rejectDocument = () => activeDoc && activeId && run(`${active.label} added to the list for the cafe. Send it when you have checked the rest.`,
    () => apiRequest(`admin/vendors/${activeId}/documents/${activeDoc.id}/request-reupload`, json({ reason: reason.trim(), queue: true })),
    () => { setRejecting(false); setReason(''); nextUnreviewed(); });
  const askMissing = () => active && activeId && run(`${active.label} added to the list for the cafe. Send it when you have checked the rest.`,
    () => apiRequest(`admin/vendors/${activeId}/documents/request-missing`, json({ document_type: active.type, reason: reason.trim() })),
    () => { setRejecting(false); setReason(''); nextUnreviewed(); });
  const removeRequest = (item: DocumentRequest) => activeId && run(item.kind === 'reupload' ? `${item.label} taken off the list and back in review.` : `${item.label} taken off the list.`,
    () => apiRequest(`admin/vendors/${activeId}/documents/requests/${item.id}`, { method: 'DELETE' }));
  const sendRequests = () => activeId && run(`Emailed ${email || 'the cafe'} about ${pendingRequests.length} ${pendingRequests.length === 1 ? 'document' : 'documents'} in one email. A follow-up was opened.`,
    () => apiRequest(`admin/vendors/${activeId}/documents/requests/send`, json({ note: sendNote.trim() || undefined })),
    () => setSendNote(''));
  const startRequest = () => { setRejecting(true); setReason(activeRequest?.reason || (activeDoc ? '' : `Please upload your ${active?.label || 'document'}.`)); };
  // Every document is opened and approved one by one before activation. (A one-click
  // "approve all & activate" used to mark unopened files verified.)
  const activate = () => {
    if (!activeId || !detail || verifiedCount < REQUIRED_DOCUMENTS.length) return;
    const name = cafeLabel(detail);
    if (!window.confirm(`Activate ${name}? It shows in the Hash app once it also has an active plan.`)) return;
    void run(`${name} is active.`, async () => {
      await apiRequest(`admin/vendors/${activeId}/status`, json({ status: 'active', changed_by: 'super_admin_dashboard' }));
    });
  };
  const rejectApplication = () => {
    if (!activeId || !detail || !window.confirm(`Reject ${cafeLabel(detail)}'s application? The cafe stays out of the app.`)) return;
    void run('Application rejected.', () => apiRequest(`admin/vendors/${activeId}/status`, json({ status: 'rejected', changed_by: 'super_admin_dashboard' })), () => setMoreOpen(false));
  };
  const requestInfo = () => activeId && run('Information request emailed. A follow-up was opened.',
    () => apiRequest(`admin/vendors/${activeId}/notifications/request-info`, json({ sent_by: 'super_admin_dashboard', message: infoMessage.trim() || undefined })),
    () => { setInfoMessage(''); setMoreOpen(false); });

  const email = detail?.contact?.email || detail?.account_email;
  const phone = detail?.contact?.phone;

  return (
    <div className="cx-stack vx">
      <PageHeader
        title="Verification"
        actions={<>
          <SearchField value={search} onChange={setSearch} placeholder="Cafe, owner or ID" />
          <button className="cx-button ghost" onClick={() => void loadQueue()} disabled={queueLoading} aria-label="Refresh"><RefreshCcw size={15} className={queueLoading ? 'spin' : ''} /></button>
        </>}
      />
      <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
      <Notice tone="good" onClose={() => setNotice('')}>{notice}</Notice>

      <div className="vx-layout">
        <aside className="vx-queue">
          <Segmented label="Queue" value={filter} onChange={setFilter} options={[
            { id: 'needs_review', label: 'To review', count: counts?.cafes_to_review },
            { id: 'awaiting_reupload', label: 'Re-upload', count: counts?.cafes_awaiting_reupload },
            { id: 'all', label: 'All open' },
          ]} />
          <div className="vx-queue-list" aria-label="Cafes waiting for review">
            {queue === null ? Array.from({ length: 6 }).map((_, i) => <div key={i} className="vx-queue-item"><span className="cx-skeleton" /></div>) : queue.map((row) => (
              <button key={row.vendor_id} type="button" className={classNames('vx-queue-item', row.vendor_id === activeId && 'active')} onClick={() => select(row.vendor_id)}>
                <span className="vx-queue-main"><strong>{cafeLabel(row)}</strong><small>#{row.vendor_id}{registeredName(row) ? ` · ${registeredName(row)}` : ''} · {row.owner_name || 'Owner not set'}</small></span>
                <span className="vx-queue-meta">
                  <em className={classNames('vx-count', row.documents_rejected ? 'bad' : row.documents_to_review ? 'warn' : '')}>{row.documents_verified}/{REQUIRED_DOCUMENTS.length}</em>
                  <small>{relativeTime(row.oldest_upload || row.last_upload)}</small>
                </span>
              </button>
            ))}
            {queue && !queue.length ? <div className="vx-queue-empty">{filter === 'awaiting_reupload' ? 'No cafes owe a re-upload.' : 'Nothing waiting for review.'}</div> : null}
          </div>
          <Pager pagination={pagination} onPage={setPage} loading={queueLoading} />
          {parked ? (
            <p className="vx-parked">
              <HeartHandshake size={14} />
              <span>{parked} lost {parked === 1 ? 'cafe is' : 'cafes are'} waiting in Win-back. Their documents show up here once they are Interested.{' '}
                <button type="button" className="cx-link" onClick={() => navigate('winback')}>Open Win-back</button></span>
            </p>
          ) : null}
        </aside>

        <section className="vx-review">
          {!activeId ? <div className="vx-preview-empty tall"><ShieldCheck size={30} /><strong>All caught up</strong></div> : <>
            <header className="vx-head">
              <div className="vx-head-main">
                <h2>{cafeLabel(detail || queueRow, `Cafe #${activeId}`)}</h2>
                <small>#{activeId} · {registeredName(detail || queueRow) ? `Registered as ${registeredName(detail || queueRow)} · ` : ''}{detail?.owner_name || queueRow?.owner_name || '—'}{phone ? ` · ${phone}` : ''}{email ? ` · ${email}` : ''}</small>
              </div>
              <Pill tone={statusTone(detail?.status || queueRow?.status || 'pending')}>{(detail?.status || queueRow?.status || 'pending').replaceAll('_', ' ')}</Pill>
              <div className="vx-head-actions">
                <button className="cx-button small ghost" onClick={() => setShowProfile(true)} disabled={!detail}><UserRound size={14} /> Profile</button>
                {email ? <a className="cx-button small ghost" href={`mailto:${email}`}><Mail size={14} /> Email</a> : null}
                <div className="vx-more">
                  <button className="cx-button small ghost" onClick={() => setMoreOpen((v) => !v)} aria-expanded={moreOpen} aria-label="More actions"><MoreHorizontal size={15} /></button>
                  {moreOpen ? <div className="vx-more-menu">
                    <label className="cx-field">Ask the owner for information<textarea rows={3} value={infoMessage} onChange={(e) => setInfoMessage(e.target.value)} placeholder="What should they send?" /></label>
                    <button className="cx-button small" disabled={busy || !canReview || infoMessage.trim().length < 5} onClick={() => void requestInfo()}><Mail size={14} /> Send request</button>
                    <hr />
                    <button className="cx-button small danger-ghost" disabled={busy || !canReview} onClick={rejectApplication}><X size={14} /> Reject application</button>
                  </div> : null}
                </div>
              </div>
            </header>

            <nav className="vx-docs" aria-label="Documents">
              {docs.map((d) => (
                <button key={d.type} type="button" className={classNames('vx-doc', d.type === activeType && 'active')} onClick={() => { setActiveType(d.type); setRejecting(false); setReason(''); }}>
                  <i className={`dot tone-${requestFor(d.type) ? 'warn' : docTone(d.doc?.status)}`} />
                  <span><strong>{d.short}</strong><small>{requestFor(d.type) ? 'On the list to send' : docLabel(d.doc?.status)}</small></span>
                </button>
              ))}
            </nav>

            <div className="vx-body">
              <div className="vx-preview">
                {loadingDetail && !detail ? <div className="cx-skeleton vx-preview-skeleton" /> : <DocumentPreview key={activeDoc?.id || active?.type} vendorId={activeId} doc={activeDoc} />}
              </div>
              <aside className="vx-side">
                <dl className="vx-facts">
                  <div><dt>Document</dt><dd>{active?.label}</dd></div>
                  <div><dt>Status</dt><dd><Pill tone={docTone(activeDoc?.status)}>{docLabel(activeDoc?.status)}</Pill></dd></div>
                  <div><dt>Uploaded</dt><dd>{activeDoc?.uploaded_at ? formatDate(activeDoc.uploaded_at, true) : '—'}</dd></div>
                  {activeDoc && ['verified', 'rejected'].includes((activeDoc.status || '').toLowerCase()) ? (
                    <div><dt>Reviewed by</dt><dd>{activeDoc.reviewed_by ? `${activeDoc.reviewed_by.split('@')[0]} · ${formatDate(activeDoc.reviewed_at, true)}` : <span className="cx-muted" title="Approved before reviewers were recorded, possibly with the old one-click approve all">Not recorded</span>}</dd></div>
                  ) : null}
                </dl>
                {activeDoc ? <div className="vx-file-links">
                  <a href={documentFileUrl(activeId, activeDoc.id)} target="_blank" rel="noreferrer"><ExternalLink size={13} /> Open</a>
                  <a href={documentFileUrl(activeId, activeDoc.id, true)}><Download size={13} /> Download</a>
                </div> : null}

                {canReview && active && activeRequest && !rejecting ? (
                  <div className="vx-queued">
                    <strong>{activeRequest.kind === 'reupload' ? 'Re-upload on the list' : 'Upload request on the list'}</strong>
                    <p>{activeRequest.reason}</p>
                    <div className="vx-actions">
                      <button className="cx-button small ghost" disabled={busy} onClick={() => void removeRequest(activeRequest)}>Remove</button>
                      <button className="cx-button small ghost" disabled={busy} onClick={startRequest}>Edit reason</button>
                    </div>
                  </div>
                ) : null}

                {canReview && active && (rejecting ? (
                  <div className="vx-reject">
                    <label className="cx-field">{activeDoc ? 'What is wrong with it?' : 'What should the cafe upload?'}<textarea autoFocus rows={4} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={activeDoc ? 'e.g. The photo is blurry, upload a clear copy of the GST certificate.' : 'e.g. Upload a cancelled cheque or a bank statement with the account holder name.'} /></label>
                    <small>This goes on the list for the cafe. Nothing is emailed until you press Send to cafe.</small>
                    <div className="vx-actions">
                      <button className="cx-button small ghost" onClick={() => { setRejecting(false); setReason(''); }}>Cancel</button>
                      <button className="cx-button small danger" disabled={busy || reason.trim().length < 5} onClick={() => void (activeDoc ? rejectDocument() : askMissing())}>{activeRequest ? 'Save reason' : 'Add to list'}</button>
                    </div>
                  </div>
                ) : activeRequest ? null : activeDoc ? (
                  <div className="vx-actions stacked">
                    <button className="cx-button approve" disabled={busy || (activeDoc.status || '').toLowerCase() === 'verified'} onClick={() => void approveDocument()}><Check size={15} /> {(activeDoc.status || '').toLowerCase() === 'verified' ? 'Approved' : 'Approve document'}</button>
                    <button className="cx-button danger-ghost" disabled={busy} onClick={startRequest}><X size={15} /> Reject, ask re-upload</button>
                  </div>
                ) : isRequired(active.type) ? (
                  <div className="vx-actions stacked">
                    <button className="cx-button" disabled={busy} onClick={startRequest}><Upload size={15} /> Ask cafe to upload</button>
                  </div>
                ) : null)}

                {canReview && (pendingRequests.length || requestList?.last_sent_at) ? (
                  <div className="vx-send">
                    {pendingRequests.length ? <>
                      <strong>To send to the cafe ({pendingRequests.length})</strong>
                      <ul>
                        {pendingRequests.map((item) => (
                          <li key={item.id}>
                            <button type="button" className="cx-link" onClick={() => { setActiveType(item.document_type); setRejecting(false); }}>{item.label}</button>
                            <small>{item.kind === 'reupload' ? 'Re-upload' : 'Missing'} · {item.reason}</small>
                          </li>
                        ))}
                      </ul>
                      <textarea rows={2} maxLength={2000} value={sendNote} onChange={(e) => setSendNote(e.target.value)} placeholder="Add a note to the email (optional)" aria-label="Note to the cafe" />
                      <button className="cx-button primary" disabled={busy || !email} title={!email ? 'This cafe has no email address on file' : undefined} onClick={() => void sendRequests()}>
                        <Send size={15} /> Send to cafe in one email
                      </button>
                    </> : null}
                    {requestList?.last_sent_at ? <small className="cx-muted">Last emailed {relativeTime(requestList.last_sent_at)} ({requestList.last_sent_count} {requestList.last_sent_count === 1 ? 'document' : 'documents'})</small> : null}
                  </div>
                ) : null}

                <div className="vx-decision">
                  <div className="vx-progress"><b><i style={{ width: `${(verifiedCount / REQUIRED_DOCUMENTS.length) * 100}%` }} /></b><span>{verifiedCount} of {REQUIRED_DOCUMENTS.length} approved</span></div>
                  {canReview ? <button className="cx-button primary" disabled={busy || isLive || !allRequiredUploaded || verifiedCount < REQUIRED_DOCUMENTS.length} onClick={activate}
                    title={!allRequiredUploaded ? 'All four documents must be uploaded first' : verifiedCount < REQUIRED_DOCUMENTS.length ? 'Open and approve each document first' : undefined}>
                    <ShieldCheck size={15} /> {isLive ? 'Cafe is active' : verifiedCount === REQUIRED_DOCUMENTS.length ? 'Activate cafe' : `Approve ${REQUIRED_DOCUMENTS.length - verifiedCount} more to activate`}
                  </button> : <small className="cx-muted">Your role can view documents only.</small>}
                </div>
              </aside>
            </div>
          </>}
        </section>
      </div>
      {showProfile && detail ? <VendorDetailModal vendor={{ vendor_id: detail.vendor_id, cafe_name: detail.cafe_name, display_name: detail.display_name, owner_name: detail.owner_name, status: detail.status } as VendorRow} navigate={navigate} onClose={() => setShowProfile(false)} onChanged={() => { if (activeId) void loadDetail(activeId, true); void loadQueue(); }} /> : null}
    </div>
  );
}
