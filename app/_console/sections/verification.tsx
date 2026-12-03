'use client';

import type { SectionProps } from '../shell';
import { Notice, PageHeader, Pager, Pagination, SearchField, Segmented, StatCard, errorText, relativeTime, useDebounced, useMember } from '../ui';
import VendorDetailModal from './cafe-drawer';

import { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { Check, HelpCircle, Info, RefreshCcw, Store, X } from 'lucide-react';
import { VendorRow, VendorDetail, apiRequest, classNames, statusTone, cityForVendor, getDocumentUrl, documentCategory, isPdfDocument } from '../lib';

type QueueRow = {
  vendor_id: number; cafe_name: string; owner_name: string; status: string; created_at?: string;
  documents_total: number; documents_verified: number; documents_to_review: number; documents_rejected: number;
  oldest_upload?: string | null; last_upload?: string | null;
  followup_id?: number | null; followup_due_at?: string | null; followup_reminders?: number | null; followup_last_reminder_at?: string | null;
};
type QueueFilter = 'needs_review' | 'awaiting_reupload' | 'all';

function asVendor(row: QueueRow): VendorRow {
  return {
    vendor_id: row.vendor_id, cafe_name: row.cafe_name, owner_name: row.owner_name, status: row.status,
    documents: { total: row.documents_total, verified: row.documents_verified, pending: row.documents_total - row.documents_verified, is_fully_verified: row.documents_total > 0 && row.documents_total === row.documents_verified },
  };
}

export default function VerificationSection({ openVendorId, tab, navigate }: SectionProps) {
  const { can } = useMember();
  const [filter, setFilter] = useState<QueueFilter>(tab === 'awaiting_reupload' || tab === 'all' ? tab : 'needs_review');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounced(search.trim(), 300);
  const [page, setPage] = useState(1);
  const [queue, setQueue] = useState<QueueRow[] | null>(null);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [counts, setCounts] = useState<{ cafes_to_review: number; documents_to_review: number; cafes_awaiting_reupload: number } | null>(null);
  const [queueLoading, setQueueLoading] = useState(false);
  const detailRequest = useRef(0);
  const [saving, setSaving] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(openVendorId || null);
  const [detail, setDetail] = useState<VendorDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [activeDocumentCategory, setActiveDocumentCategory] = useState('business');
  const [showProfile, setShowProfile] = useState(false);
  const [requestInfoMessage, setRequestInfoMessage] = useState('');
  const queueRequest = useRef(0);
  useEffect(() => { setPage(1); }, [filter, debouncedSearch]);
  const loadQueue = useCallback(async () => {
    const id = ++queueRequest.current;
    setQueueLoading(true);
    const params = new URLSearchParams({ filter, page: String(page), per_page: '20' });
    if (debouncedSearch) params.set('search', debouncedSearch);
    try {
      const data = await apiRequest<{ cafes: QueueRow[]; pagination: Pagination }>(`admin/verification/queue?${params}`);
      if (id === queueRequest.current) { setQueue(data.cafes); setPagination(data.pagination); }
    } catch (e) { if (id === queueRequest.current) { setQueue([]); setError(errorText(e, 'Could not load the queue.')); } }
    finally { if (id === queueRequest.current) setQueueLoading(false); }
    apiRequest<{ documents: { cafes_to_review: number; documents_to_review: number; cafes_awaiting_reupload: number } }>('admin/console/summary').then((s) => setCounts(s.documents)).catch(() => undefined);
  }, [filter, page, debouncedSearch]);
  useEffect(() => { void loadQueue(); }, [loadQueue]);

  const filtered = (queue || []).map(asVendor);
  const queueById = new Map((queue || []).map((row) => [row.vendor_id, row]));
  const activeVendor = filtered.find((vendor) => vendor.vendor_id === selectedId)
    || (selectedId && selectedId === openVendorId ? { vendor_id: selectedId, cafe_name: detail?.cafe_name || `Cafe #${selectedId}`, owner_name: detail?.owner_name || '', status: detail?.status || 'pending_verification' } as VendorRow : undefined)
    || filtered[0];

  const loadDetail = useCallback(async (vendorId: number) => {
    const requestId = ++detailRequest.current;
    setDetail(null);
    setLoadingDetail(true);
    setError('');
    try {
      const data = await apiRequest<{ vendor: VendorDetail }>(`admin/vendors/${vendorId}`);
      if (requestId === detailRequest.current) setDetail(data.vendor);
    } catch (e) {
      if (requestId !== detailRequest.current) return;
      setDetail(null);
      setError(e instanceof Error ? e.message : 'Unable to load the owner-uploaded documents.');
    } finally {
      if (requestId === detailRequest.current) setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    if (activeVendor?.vendor_id && activeVendor.vendor_id !== selectedId) {
      setSelectedId(activeVendor.vendor_id);
    }
  }, [activeVendor, selectedId]);

  useEffect(() => {
    if (selectedId) void loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  const updateVendor = async (nextStatus: string) => {
    if (!activeVendor || saving || loadingDetail || detail?.vendor_id !== activeVendor.vendor_id) return;
    setNotice('');
    setError('');
    setSaving(true);
    try {
      const docs = detail?.documents?.map((doc) => doc.id).filter(Boolean) || [];
      if (nextStatus === 'active' && !docs.length) {
        throw new Error('Approval requires at least one uploaded document.');
      }
      if (nextStatus === 'active') {
        await apiRequest(`admin/vendors/${activeVendor.vendor_id}/documents/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ document_ids: docs, status: 'verified' }),
        });
      }
      await apiRequest(`admin/vendors/${activeVendor.vendor_id}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus, changed_by: 'super_admin_dashboard' }),
      });
      setNotice(nextStatus === 'active' ? 'Registration approved.' : nextStatus === 'rejected' ? 'Application rejected.' : 'Information request recorded.');
      void loadQueue();
      await loadDetail(activeVendor.vendor_id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Backend action failed');
    } finally { setSaving(false); }
  };

  const requestInformation = async () => {
    if (!activeVendor || saving || loadingDetail || detail?.vendor_id !== activeVendor.vendor_id) return;
    setNotice('');
    setError('');
    setSaving(true);
    try {
      await apiRequest(`admin/vendors/${activeVendor.vendor_id}/notifications/request-info`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sent_by: 'super_admin_dashboard', message: requestInfoMessage || undefined }),
      });
      setNotice('Information request emailed to the cafe owner. A follow-up was opened so the team chases it.');
      void loadQueue();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to send the information request.');
    } finally { setSaving(false); }
  };

  const docs = detail?.vendor_id === activeVendor?.vendor_id ? detail?.documents || [] : [];
  const reviewDisabled = !can('cafes.write') || !activeVendor || saving || loadingDetail || detail?.vendor_id !== activeVendor?.vendor_id;
  const selectedDocument = docs.find((document) => documentCategory(document.document_type) === activeDocumentCategory);
  const documentUrl = getDocumentUrl(selectedDocument);
  const documentTabs = [
    { id: 'business', label: 'Business License' },
    { id: 'identity', label: 'Identity Docs' },
    { id: 'financial', label: 'Financial Details' },
  ];

  return (
    <section className="page-stack approval-page">
      <PageHeader
        eyebrow="Cafes"
        title="Verification"
        description="Review documents cafes uploaded, approve them, or ask for a re-upload. Every request opens a follow-up."
        actions={<button className="cx-button ghost" onClick={() => void loadQueue()} disabled={queueLoading}><RefreshCcw size={15} className={queueLoading ? 'spin' : ''} /> Refresh</button>}
      />
      <div className="cx-stat-grid three">
        <StatCard label="Cafes waiting for review" tone={counts?.cafes_to_review ? 'warn' : 'neutral'} loading={!counts} value={counts?.cafes_to_review} onClick={() => setFilter('needs_review')} />
        <StatCard label="Documents to review" loading={!counts} value={counts?.documents_to_review} />
        <StatCard label="Awaiting re-upload" tone={counts?.cafes_awaiting_reupload ? 'bad' : 'neutral'} loading={!counts} value={counts?.cafes_awaiting_reupload} onClick={() => setFilter('awaiting_reupload')} />
      </div>
      <div className="cx-toolbar">
        <Segmented label="Queue" value={filter} onChange={setFilter} options={[
          { id: 'needs_review', label: 'Needs review' }, { id: 'awaiting_reupload', label: 'Awaiting re-upload' }, { id: 'all', label: 'Not fully verified' },
        ]} />
        <div className="cx-toolbar-right"><SearchField value={search} onChange={setSearch} placeholder="Cafe, owner or ID" /></div>
      </div>
      {!can('cafes.write') ? <Notice>Your role can view documents. Approving and requesting documents needs an Operations, Admin or Owner account.</Notice> : null}

      {(notice || error) ? (
        <div className={classNames('action-notice', error && !notice ? 'bad' : 'good')}>
          {notice || error}
        </div>
      ) : null}

      <div className="approval-layout">
        <div className="queue-column">
          <div className="queue-head">
            <h2>Queue</h2>
            <span>{pagination?.total ?? filtered.length}</span>
          </div>
          <div className="queue-list" tabIndex={0} aria-label="Pending cafe applications">
            {filtered.map((vendor, index) => (
              <button
                key={vendor.vendor_id}
                className={classNames('queue-card', activeVendor?.vendor_id === vendor.vendor_id && 'active')}
                disabled={saving} onClick={() => { setDetail(null); setRequestInfoMessage(''); setSelectedId(vendor.vendor_id); }}
              >
                <div className="queue-title">
                  <div><strong>{vendor.cafe_name}</strong><span>{cityForVendor(vendor)}</span></div>
                  <em>#{vendor.vendor_id}</em>
                </div>
                <div className="doc-lines">
                  <span>License Status <b className={classNames('doc-status', statusTone(vendor.status))}>{vendor.status === 'pending_verification' ? 'Pending' : 'Submitted'}</b></span>
                  <span>Documents <b>{vendor.documents?.verified || 0} / {vendor.documents?.total || 0} verified</b></span>
                </div>
                {queueById.get(vendor.vendor_id)?.followup_due_at ? <span className="queue-followup">Follow-up {relativeTime(queueById.get(vendor.vendor_id)?.followup_due_at)}{queueById.get(vendor.vendor_id)?.followup_reminders ? ` · ${queueById.get(vendor.vendor_id)?.followup_reminders} reminders` : ''}</span> : null}
                <span className="review-button">Waiting since {relativeTime(queueById.get(vendor.vendor_id)?.oldest_upload || queueById.get(vendor.vendor_id)?.last_upload)}</span>
              </button>
            ))}
            {queue === null ? <div className="empty-queue">Loading…</div> : !filtered.length ? <div className="empty-queue">{filter === 'awaiting_reupload' ? 'No cafes are waiting to re-upload.' : 'Nothing waiting for review.'}</div> : null}
          </div>
          <Pager pagination={pagination} onPage={setPage} loading={queueLoading} />
        </div>

        <div className="review-panel">
          <div className="review-header">
            <div className="store-badge"><Store size={30} /></div>
            <div>
              <h2>{detail?.cafe_name || activeVendor?.cafe_name || 'Cafe Application'}</h2>
              <p>{detail?.address?.addressLine1 || activeVendor?.address?.addressLine1 || 'Address not provided'}, {detail?.address?.country || activeVendor?.address?.country || (activeVendor ? cityForVendor(activeVendor) : 'Not provided')}</p>
            </div>
            <div className="review-header-actions">
              <button disabled={reviewDisabled} onClick={() => setShowProfile(true)}>View Profile</button>
              <button disabled={!detail?.contact?.email && !detail?.account_email} onClick={() => {
                const email = detail?.contact?.email || detail?.account_email;
                if (email) window.location.href = `mailto:${email}`;
              }}>Contact Owner</button>
            </div>
          </div>

          <div className="tabs-row">
            {documentTabs.map((tab) => (
              <button key={tab.id} className={activeDocumentCategory === tab.id ? 'active' : ''} onClick={() => setActiveDocumentCategory(tab.id)}>{tab.label}</button>
            ))}
          </div>

          <div className="document-layout">
            <div className="document-details">
              <h3>Document Details</h3>
              <dl>
                <dt>Document Type</dt><dd>{selectedDocument?.document_type?.replaceAll('_', ' ') || 'Not uploaded'}</dd>
                <dt>Review Status</dt><dd>{selectedDocument?.status || 'Awaiting upload'}</dd>
                <dt>Uploaded</dt><dd>{selectedDocument?.uploaded_at ? new Date(selectedDocument.uploaded_at).toLocaleString() : 'Not available'}</dd>
                <dt>Owner</dt><dd>{detail?.owner_name || activeVendor?.owner_name || 'Not available'}</dd>
              </dl>
              <div className="audit-note">
                <Info size={20} />
                <div><strong>Review Note</strong><p>Previewing the file uploaded by the cafe owner. Verify the document contents before making a decision.</p></div>
              </div>
              <label className="request-info-field">Request details<textarea value={requestInfoMessage} onChange={(event) => setRequestInfoMessage(event.target.value)} placeholder="Describe the information the cafe owner must provide" /></label>
            </div>
            <div className="document-preview">
              <h3>Document Preview</h3>
              {loadingDetail ? <div className="document-skeleton">Loading owner upload...</div> : documentUrl ? (
                <div className="uploaded-document-frame">
                  {isPdfDocument(documentUrl) ? <iframe title={selectedDocument?.document_type || 'Owner uploaded document'} src={documentUrl} /> : <Image src={documentUrl} alt={selectedDocument?.document_type || 'Owner uploaded document'} width={960} height={640} unoptimized />}
                </div>
              ) : <div className="document-skeleton">No uploaded file is available for this category.</div>}
              {documentUrl ? <p><a href={documentUrl} target="_blank" rel="noreferrer">Open uploaded document</a> · Document #{selectedDocument?.id}</p> : null}
            </div>
          </div>

          <div className="decision-bar">
            <button disabled={reviewDisabled || !selectedDocument || requestInfoMessage.trim().length < 5} onClick={async()=>{if(!activeVendor||!selectedDocument)return;setSaving(true);setError('');try{const result=await apiRequest<{message:string}>(`admin/vendors/${activeVendor.vendor_id}/documents/${selectedDocument.id}/request-reupload`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({reason:requestInfoMessage})});setNotice(result.message);await loadDetail(activeVendor.vendor_id);void loadQueue();}catch(e){setError(e instanceof Error?e.message:'Request failed');}finally{setSaving(false);}}}>Request document re-upload</button>
            <button className="reject" disabled={reviewDisabled} onClick={() => { if (window.confirm('Reject this cafe application? The cafe will remain inactive.')) void updateVendor('rejected'); }}><X size={18} /> Reject</button>
            <button className="info" disabled={reviewDisabled || !requestInfoMessage.trim()} onClick={() => void requestInformation()}><HelpCircle size={18} /> Request Info</button>
            <button className="approve" disabled={reviewDisabled || !docs.length} onClick={() => { if (window.confirm('Approve this cafe registration? This verifies all uploaded documents and activates the cafe.')) void updateVendor('active'); }}><Check size={19} /> Approve Registration</button>
          </div>
        </div>
      </div>
      {showProfile && activeVendor ? <VendorDetailModal vendor={activeVendor} navigate={navigate} onClose={() => setShowProfile(false)} onChanged={() => { void loadDetail(activeVendor.vendor_id); void loadQueue(); }} /> : null}
    </section>
  );
}
