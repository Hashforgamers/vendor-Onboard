'use client';

/* The bank account a marketplace partner gets paid to. Opening it needs a reason, and payouts wait until someone here marks it verified. */

import { useState } from 'react';
import type { Partner } from './marketplace-api';
import { bankStatus } from './partner-terms';
import { Pill } from './ui';

type Bank = { bank_details: Record<string, string>; revision: number };
const BANK_FIELDS = [['account_holder', 'Account holder'], ['account_number', 'Account number'], ['ifsc', 'IFSC'], ['bank_name', 'Bank'], ['branch', 'Branch'], ['account_type', 'Account type'],
  ['iban', 'IBAN'], ['swift', 'SWIFT'], ['routing_number', 'Routing number'], ['currency_code', 'Currency']] as const;

export function PartnerBankCard({ partner, money, busy, run }: { partner: Partner; money: boolean; busy: boolean; run: <T>(body: Record<string, unknown>, done: string) => Promise<T | null> }) {
  const [reason, setReason] = useState('');
  const [bank, setBank] = useState<Bank | null>(null);
  const [tone, label] = bankStatus(partner);

  return (
    <section className="cx-card">
      <div className="cx-card-head"><div><h2>Bank account</h2><p className="cx-muted">Payouts start only after Hash has checked the account. Every look at it is recorded.</p></div>
        <Pill tone={tone}>{label}</Pill></div>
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
  );
}
