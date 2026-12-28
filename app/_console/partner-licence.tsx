'use client';

/* The FSSAI licence PDF a marketplace partner uploaded: open it, then approve it or ask for a new one, like cafe documents. */

import { useState } from 'react';
import { Check, Download, ExternalLink, X } from 'lucide-react';
import type { PartnerLicence } from './marketplace-api';
import { licenceState } from './partner-terms';
import { Pill, formatDate } from './ui';

const STATUS = { pending: ['warn', 'To review'], approved: ['good', 'Approved'], rejected: ['bad', 'Re-upload asked'] } as const;

export function PartnerLicenceCard({ partnerId, licence, canReview, busy, onReview }: {
  partnerId: string; licence: PartnerLicence; canReview: boolean; busy: boolean; onReview: (decision: 'approved' | 'rejected', note: string) => Promise<unknown>;
}) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [tone, label] = STATUS[licence.status];
  // The upload id changes with every new file, so a replaced PDF is never shown from memory.
  const src = `/api/marketplace/partners/${partnerId}/licence?v=${licence.id}`;
  const expired = licenceState(licence.fssai_expiry) === 'expired';

  return (
    <section className="cx-card">
      <div className="cx-card-head"><div><h2>Food licence</h2><p className="cx-muted">Check that the number, name and date on the PDF match. Drink listings can be approved after this.</p></div><Pill tone={tone}>{label}</Pill></div>
      <dl className="cx-kv">
        <div><dt>FSSAI number</dt><dd>{licence.fssai_license}</dd></div>
        <div><dt>Valid until</dt><dd className={expired ? 'bad' : undefined}>{formatDate(licence.fssai_expiry)}{expired ? ' (expired)' : ''}</dd></div>
        <div><dt>Uploaded</dt><dd>{formatDate(licence.uploaded_at, true)}</dd></div>
        {licence.reviewed_at ? <div><dt>Reviewed by</dt><dd>{(licence.reviewed_by || '').replace(/^super-admin-console:?/, '').split('@')[0] || 'Hash'} · {formatDate(licence.reviewed_at, true)}</dd></div> : null}
        {licence.note ? <div><dt>Reason sent</dt><dd>{licence.note}</dd></div> : null}
      </dl>
      <div className="vx-preview small"><iframe className="vx-preview-frame" src={`${src}#navpanes=0&view=FitH`} title="FSSAI licence" /></div>
      <div className="cx-form-actions">
        <a className="cx-button small ghost" href={src} target="_blank" rel="noreferrer"><ExternalLink size={13} /> Open</a>
        <a className="cx-button small ghost" href={src} download="fssai-licence.pdf"><Download size={13} /> Download</a>
      </div>
      {licence.status !== 'pending' ? null : !canReview ? <p className="cx-muted">Your role can view the licence only.</p> : rejecting ? <>
        <label className="cx-field">What is wrong with it?<textarea autoFocus rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: the name on the licence is not your registered name" /></label>
        <div className="cx-form-actions">
          <button type="button" className="cx-button ghost" onClick={() => setRejecting(false)}>Cancel</button>
          <button type="button" className="cx-button danger" disabled={busy || reason.trim().length < 5} onClick={() => void onReview('rejected', reason.trim())}>Reject and email the partner</button>
        </div>
      </> : (
        <div className="cx-form-actions">
          <button type="button" className="cx-button danger-ghost" disabled={busy} onClick={() => setRejecting(true)}><X size={15} /> Reject, ask re-upload</button>
          <button type="button" className="cx-button primary" disabled={busy || expired} title={expired ? 'This licence has expired. Ask for the renewed one' : undefined} onClick={() => void onReview('approved', '')}><Check size={15} /> Approve licence</button>
        </div>
      )}
    </section>
  );
}
