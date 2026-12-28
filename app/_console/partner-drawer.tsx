'use client';

/* One marketplace partner: what they pay Hash, the bank account payouts go to, and whether they can sell. */

import { useState } from 'react';
import { marketplacePost, type Partner } from './marketplace-api';
import { PartnerLicenceCard } from './partner-licence';
import { licenceState, modeLabel, percent, toBps } from './partner-terms';
import { Drawer, Notice, Pill, errorText, formatDate, useMember } from './ui';

type Bank = { bank_details: Record<string, string>; revision: number };
const BANK_FIELDS = [['account_holder', 'Account holder'], ['account_number', 'Account number'], ['ifsc', 'IFSC'], ['bank_name', 'Bank'], ['branch', 'Branch'], ['account_type', 'Account type'],
  ['iban', 'IBAN'], ['swift', 'SWIFT'], ['routing_number', 'Routing number'], ['currency_code', 'Currency']] as const;

export function PartnerDrawer({ partner, onClose, onChanged }: { partner: Partner; onClose: () => void; onChanged: () => Promise<void> }) {
  const { can } = useMember();
  const money = can('money.write');
  const contractTerms = Boolean(partner.terms_phase && partner.terms_phase !== 'existing');
  const [commission, setCommission] = useState(String(partner.commission_bps / 100));
  const [mode, setMode] = useState(partner.payment_mode);
  const [reason, setReason] = useState('');
  const [bank, setBank] = useState<Bank | null>(null);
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

        {partner.licence ? <PartnerLicenceCard key={partner.licence.id} partnerId={partner.id} licence={partner.licence} canReview={can('cafes.write')} busy={busy}
          onReview={(decision, note) => run({ action: 'review_licence', id: partner.licence?.id, decision, note }, decision === 'approved' ? 'Licence approved. The partner is told by email.' : 'New licence asked for. The partner gets your reason by email.')} /> : null}

        <form className="cx-card" onSubmit={saveTerms}>
          <div className="cx-card-head"><div><h2>Terms</h2><p className="cx-muted">{contractTerms ? `The signed contract sets the commission: ${percent(partner.effective_commission_bps ?? partner.commission_bps)} now.` : 'For new orders. Orders already placed keep their terms.'}</p></div></div>
          <div className="cx-form-grid">
            <label className="cx-field">Hash commission, %<input inputMode="decimal" disabled={!money || contractTerms} value={commission} onChange={(e) => setCommission(e.target.value)} /></label>
            <label className="cx-field">Customer payments<select disabled={!money} value={mode} onChange={(e) => setMode(e.target.value as Partner['payment_mode'])}><option value="hash_collects">Hash collects, then pays the partner</option><option value="vendor_direct">Partner collects directly</option></select></label>
          </div>
          {money ? <div className="cx-form-actions"><button className="cx-button primary" disabled={busy || (bps === partner.commission_bps && mode === partner.payment_mode)}>Save terms</button></div> : <p className="cx-muted">Changing terms needs a Finance, Admin or Owner account.</p>}
        </form>

        <section className="cx-card">
          <div className="cx-card-head"><div><h2>Bank account</h2><p className="cx-muted">Payouts start only after Hash has checked the account. Every look at it is recorded.</p></div>
            <Pill tone={partner.bank_verified ? 'good' : partner.bank_added ? 'warn' : 'bad'}>{partner.bank_verified ? 'Verified' : partner.bank_added ? 'To check' : 'Missing'}</Pill></div>
          {!partner.bank_added ? <p className="cx-muted">The partner adds it in the partner console.</p> : !money ? <p className="cx-muted">Checking it needs a Finance, Admin or Owner account.</p> : <>
            {bank ? <dl className="cx-kv">{BANK_FIELDS.filter(([key]) => bank.bank_details[key]).map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{bank.bank_details[key]}</dd></div>)}</dl> : null}
            <label className="cx-field">{bank && !partner.bank_verified ? 'How did you check it?' : 'Why do you need to see it?'}<input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder={bank && !partner.bank_verified ? 'For example: name matches the cancelled cheque' : 'For example: checking before the first payout'} /></label>
            <div className="cx-form-actions">
              {bank ? <button type="button" className="cx-button ghost" onClick={() => { setBank(null); setReason(''); }}>Hide account</button>
                : <button type="button" className="cx-button" disabled={busy || reason.trim().length < 3} onClick={async () => { const got = await run<Bank>({ action: 'view_bank', note: reason }, ''); if (got) { setBank(got); setReason(''); } }}>Show account</button>}
              {bank && !partner.bank_verified ? <button type="button" className="cx-button primary" disabled={busy || reason.trim().length < 3} onClick={async () => { if (await run({ action: 'verify_bank', note: reason, revision: bank.revision }, 'Bank account verified. Payouts can start.')) { setBank(null); setReason(''); } }}>Mark as verified</button> : null}
            </div>
          </>}
        </section>
      </div>
    </Drawer>
  );
}
