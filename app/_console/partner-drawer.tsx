'use client';

/* One marketplace partner: what they pay Hash and whether they can sell. Their bank account and licence are checked in Partner verification. */

import { useState } from 'react';
import { marketplacePost, type Partner } from './marketplace-api';
import { LICENCE_STATUS, bankStatus, licenceState, modeLabel, percent, toBps } from './partner-terms';
import { Drawer, Notice, Pill, errorText, formatDate, useMember } from './ui';

export function PartnerDrawer({ partner, onClose, onChanged }: { partner: Partner; onClose: () => void; onChanged: () => Promise<void> }) {
  const { can } = useMember();
  const money = can('money.write');
  const contractTerms = Boolean(partner.terms_phase && partner.terms_phase !== 'existing');
  const [commission, setCommission] = useState(String(partner.commission_bps / 100));
  const [mode, setMode] = useState(partner.payment_mode);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const bps = toBps(commission);
  const business = partner.business_details || {};
  const licence = licenceState(business.fssai_expiry);

  const run = async <T,>(body: Record<string, unknown>, done: string) => {
    setBusy(true); setError(''); setNotice('');
    try { const { result } = await marketplacePost<{ result: T }>('partners', { ...body, vendor_id: partner.id }); if (done) { await onChanged(); setNotice(done); } return result; }
    catch (e) { setError(errorText(e, 'That did not work.')); return null; } finally { setBusy(false); }
  };
  const saveTerms = (e: React.FormEvent) => {
    e.preventDefault();
    if (bps === null) { setError('Enter a commission from 0 to 100, with at most two decimals.'); return; }
    if (window.confirm(`Change ${partner.name} to ${contractTerms ? '' : `${percent(bps)} commission, `}${modeLabel(mode)}? It applies to new orders.`)) void run({ action: 'set_terms', commission_bps: bps, payment_mode: mode }, 'Terms saved. They apply to new orders.');
  };
  const setStatus = (status: Partner['status']) => {
    if (status === 'suspended' && !window.confirm(`Suspend ${partner.name}? Their listings disappear from the store and they cannot use the partner console.`)) return;
    void run({ action: 'set_status', status }, status === 'active' ? 'Partner is active. Their listings are back.' : 'Partner is suspended.');
  };

  return (
    <Drawer title={partner.name} subtitle={<>{partner.owner_email || 'No owner login'} · <Pill tone={partner.status === 'active' ? 'good' : 'bad'}>{partner.status}</Pill></>} onClose={onClose}
      actions={can('cafes.write') ? partner.status === 'active' ? <button className="cx-button small danger-ghost" disabled={busy} onClick={() => setStatus('suspended')}>Suspend</button> : <button className="cx-button small primary" disabled={busy} onClick={() => setStatus('active')}>Activate</button> : undefined}>
      <div className="cx-stack">
        <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
        <Notice tone="good" onClose={() => setNotice('')}>{notice}</Notice>
        {licence ? <Notice tone={licence === 'expired' ? 'bad' : 'warn'}>The FSSAI licence {licence === 'expired' ? 'expired' : 'ends'} on {formatDate(business.fssai_expiry)}. Ask the partner for the new one before they sell more food or drinks.</Notice> : null}

        <section className="cx-card">
          <div className="cx-card-head"><h2>Business</h2></div>
          <dl className="cx-kv">
            <div><dt>Legal name</dt><dd>{partner.legal_name || '—'}</dd></div>
            <div><dt>Contact</dt><dd>{[business.contact_name, partner.phone].filter(Boolean).join(' · ') || '—'}</dd></div>
            <div><dt>GSTIN or tax ID</dt><dd>{business.tax_id || '—'}</dd></div>
            <div><dt>Address</dt><dd>{[business.address_line1, business.address_line2, business.city, business.state, business.postal_code].filter(Boolean).join(', ') || '—'}</dd></div>
            {business.fssai_license ? <div><dt>FSSAI licence</dt><dd>{business.fssai_license}{business.fssai_expiry ? `, until ${formatDate(business.fssai_expiry)}` : ''}</dd></div> : null}
            <div><dt>Listings</dt><dd>{partner.listings_approved} live, {partner.listings_pending} to review, {partner.listings_rejected} refused</dd></div>
            <div><dt>Partner since</dt><dd>{formatDate(partner.created_at)}</dd></div>
          </dl>
        </section>

        <form className="cx-card" onSubmit={saveTerms}>
          <div className="cx-card-head"><div><h2>Terms</h2><p className="cx-muted">{contractTerms ? `The signed contract sets the commission: ${percent(partner.effective_commission_bps ?? partner.commission_bps)} now.` : 'For new orders. Orders already placed keep their terms.'}</p></div></div>
          <div className="cx-form-grid">
            <label className="cx-field">Hash commission, %<input inputMode="decimal" disabled={!money || contractTerms} value={commission} onChange={(e) => setCommission(e.target.value)} /></label>
            <label className="cx-field">Customer payments<select disabled={!money} value={mode} onChange={(e) => setMode(e.target.value as Partner['payment_mode'])}><option value="hash_collects">Hash collects, then pays the partner</option><option value="vendor_direct">Partner collects directly</option></select></label>
          </div>
          {money ? <div className="cx-form-actions"><button className="cx-button primary" disabled={busy || (bps === partner.commission_bps && mode === partner.payment_mode)}>Save terms</button></div> : <p className="cx-muted">Changing terms needs a Finance, Admin or Owner account.</p>}
        </form>

        <section className="cx-card">
          <div className="cx-card-head"><h2>Documents</h2></div>
          <dl className="cx-kv">
            <div><dt>Bank account</dt><dd><Pill tone={bankStatus(partner)[0]}>{bankStatus(partner)[1]}</Pill></dd></div>
            <div><dt>Food licence</dt><dd>{partner.licence ? <Pill tone={LICENCE_STATUS[partner.licence.status][0]}>{LICENCE_STATUS[partner.licence.status][1]}</Pill> : 'Not uploaded'}</dd></div>
          </dl>
          <div className="cx-form-actions"><a className="cx-button small" href={`#partner-verification?tab=${partner.id}`}>Open in Partner verification</a></div>
        </section>
      </div>
    </Drawer>
  );
}
