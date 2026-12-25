'use client';

/* The business side of tournament hosting: what hosts paid Hash, complaints about hosts, and the prices. */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { apiRequest } from '../lib';
import { EmptyState, Notice, Pill, Segmented, SkeletonRows, errorText, formatDate, relativeTime, useMember } from '../ui';
import { PaymentRows, rupees, type HostPayment } from './hosts-checks';

const json = (body: unknown, method = 'POST') => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

function useData<T>(path: string) {
  const [data, setData] = useState<T | null>(null); const [error, setError] = useState('');
  const latest = useRef(path); latest.current = path;  // an answer for an older path is dropped
  const load = useCallback(async () => {
    try { const next = (await apiRequest<{ data: T }>(path)).data; if (latest.current === path) { setData(next); setError(''); } }
    catch (e) { if (latest.current === path) setError(errorText(e, 'Could not load this.')); }
  }, [path]);
  useEffect(() => { setData(null); void load(); }, [load]);
  return { data, error, load, setError };
}

type Money = { months: Array<{ month: string; purpose: string; amount: number; count: number }>; payments: HostPayment[] };

export function HostMoney({ onOpen }: { onOpen: (hostId: number) => void }) {
  const { data, error, load } = useData<Money>('admin/organizers/money');
  if (!data) return error ? <Notice tone="bad">{error}</Notice> : <SkeletonRows />;
  const months = [...new Set(data.months.map((m) => m.month))];
  const cell = (month: string, purpose: string) => data.months.find((m) => m.month === month && m.purpose === purpose);
  return (
    <div className="cx-stack">
      <section className="cx-card">
        <div className="cx-card-head"><div><h2>What hosts paid Hash</h2><p className="cx-muted">Verification fees and platform fees, GST included. Entry fees, sponsor money and prizes never pass through Hash.</p></div></div>
        {months.length ? <div className="cx-table">
          <div className="cx-tr head cols-host-money"><span>Month</span><span>Verification</span><span>Tournaments</span><span>Total</span></div>
          {months.map((month) => { const v = cell(month, 'verification'), p = cell(month, 'platform'); return (
            <div className="cx-tr cols-host-money" key={month}><span>{new Date(`${month}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</span>
              <span>{v ? `${rupees(v.amount)} (${v.count})` : '—'}</span><span>{p ? `${rupees(p.amount)} (${p.count})` : '—'}</span><strong>{rupees((v?.amount || 0) + (p?.amount || 0))}</strong></div>); })}
        </div> : <EmptyState title="No fees yet">The first verification fee shows here.</EmptyState>}
      </section>
      <section className="cx-card"><div className="cx-card-head"><h2>Payments</h2></div><PaymentRows rows={data.payments} onChanged={() => void load()} onOpen={onOpen} /></section>
    </div>
  );
}

type Dispute = { id: string; topic: string; body: string; proof_url: string | null; status: 'open' | 'escalated' | 'closed'; final_decision?: string | null; closed_at?: string | null; closed_by?: string | null; organizer_id?: number; decision: string | null; appeal: string | null; created_at: string; escalated_at: string | null; team: string; event: string; organizer: string; event_id: string };
const TOPIC: Record<string, string> = { result: 'Result', cheating: 'Cheating', prize: 'Prize', payment: 'Payment', other: 'Other' };

export function HostComplaints({ onChanged, onHost, onTournament }: { onChanged: () => void; onHost: (id: number) => void; onTournament: (id: string) => void }) {
  const { can } = useMember();
  const [answered, setAnswered] = useState(false);
  const { data, error, load, setError } = useData<Dispute[]>(`admin/organizers/disputes${answered ? '?status=closed' : ''}`);
  const [answer, setAnswer] = useState<Record<string, string>>({}); const [busy, setBusy] = useState(false);
  const send = async (id: string) => {
    setBusy(true); setError('');
    try { await apiRequest(`admin/organizers/disputes/${id}`, json({ decision: answer[id] })); await load(); onChanged(); } catch (e) { setError(errorText(e, 'Could not send the answer.')); }
    setBusy(false);
  };
  return (
    <div className="cx-stack">
      <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
      <Notice tone="info">The host decides about its tournament. Here you check if the host kept the rules. You can warn, hide a tournament or suspend the host, but you do not change results.</Notice>
      <Segmented label="Complaints to show" value={answered ? 'answered' : 'open'} onChange={(id) => setAnswered(id === 'answered')} options={[{ id: 'open', label: 'To answer' }, { id: 'answered', label: 'Answered' }]} />
      {!data ? (error ? null : <SkeletonRows />) : !data.length ? <section className="cx-card"><EmptyState title={answered ? 'Nothing answered yet' : 'No complaints'}>{answered ? 'The last 50 answers from Hash appear here.' : 'Teams that disagree with how a host behaved appear here.'}</EmptyState></section> : data.map((d) => (
        <section className="cx-card" key={d.id}>
          <div className="cx-card-head"><div><h2>{d.team} about {d.organizer}</h2><p className="cx-muted">{d.event}. {TOPIC[d.topic]}, opened {formatDate(d.created_at, true)}</p></div><Pill tone={d.status === 'escalated' ? 'bad' : d.status === 'closed' ? 'good' : 'neutral'}>{d.status === 'escalated' ? 'Answer this' : d.status === 'closed' ? 'Answered' : `Host has not decided, ${relativeTime(d.created_at)}`}</Pill></div>
          <dl className="cx-kv">
            <div><dt>Team</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{d.body}{d.proof_url && /^https:\/\//.test(d.proof_url) ? <> <a href={d.proof_url} target="_blank" rel="noopener noreferrer nofollow">Proof</a></> : null}</dd></div>
            {d.decision ? <div><dt>Host decided</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{d.decision}</dd></div> : null}
            {d.appeal ? <div><dt>Complaint</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{d.appeal}</dd></div> : null}
            {d.final_decision ? <div><dt>Hash answered</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{d.final_decision}<br /><small className="cx-muted">{d.closed_by ? `${d.closed_by}, ` : ''}{formatDate(d.closed_at, true)}</small></dd></div> : null}
          </dl>
          <div className="cx-form-actions"><button className="cx-button small ghost" onClick={() => onTournament(d.event_id)}>Open tournament</button>{d.organizer_id ? <button className="cx-button small ghost" onClick={() => onHost(d.organizer_id!)}>Open host</button> : null}</div>
          {d.status === 'escalated' && can('cafes.write') ? <>
            <label className="cx-field">Answer from Hash. The team gets it by email and the host sees it.<textarea rows={3} maxLength={1500} value={answer[d.id] || ''} onChange={(e) => setAnswer({ ...answer, [d.id]: e.target.value })} /></label>
            <div className="cx-form-actions"><button className="cx-button primary" disabled={busy || (answer[d.id] || '').trim().length < 5} onClick={() => void send(d.id)}>Send answer and close</button></div>
          </> : null}
        </section>))}
    </div>
  );
}

type Settings = { verification_fee: number; platform_fees: Array<{ teams: number; free: number; paid: number }>; dispute_days: number; esports: Array<{ game: string; certificate: string; valid_until: string }> };

export function HostSettings() {
  const { can } = useMember();
  const editable = can('settings.write');
  const { data, error, load, setError } = useData<Settings>('admin/organizers/settings');
  const [form, setForm] = useState<Settings | null>(null); const [busy, setBusy] = useState(false); const [saved, setSaved] = useState(false);
  useEffect(() => { if (data) setForm(data); }, [data]);
  if (!form) return error ? <Notice tone="bad">{error}</Notice> : <SkeletonRows />;
  const patch = (values: Partial<Settings>) => { setForm({ ...form, ...values }); setSaved(false); };
  const band = (i: number, key: 'teams' | 'free' | 'paid', value: string) => patch({ platform_fees: form.platform_fees.map((b, n) => (n === i ? { ...b, [key]: Number(value) } : b)) });
  const game = (i: number, key: 'game' | 'certificate' | 'valid_until', value: string) => patch({ esports: form.esports.map((g, n) => (n === i ? { ...g, [key]: value } : g)) });
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    try { await apiRequest('admin/organizers/settings', json(form, 'PATCH')); await load(); setSaved(true); } catch (cause) { setError(errorText(cause, 'Could not save.')); }
    setBusy(false);
  };
  const number = (label: string, value: number, onChange: (value: string) => void, more: object = {}) => <input className="cx-input" type="number" min={0} aria-label={label} disabled={!editable} value={value} onChange={(e) => onChange(e.target.value)} {...more} />;
  return (
    <form className="cx-stack" onSubmit={save}>
      <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
      {saved ? <Notice tone="good" onClose={() => setSaved(false)}>Saved. New prices apply to tournaments that are not published yet.</Notice> : null}
      <section className="cx-card">
        <div className="cx-card-head"><div><h2>Prices</h2><p className="cx-muted">Rupees, GST included. Fixed prices for the software. Do not link them to entry fees or prizes.</p></div></div>
        <div className="cx-form-grid">
          <label className="cx-field">Verification fee, once for each host{number('Verification fee', form.verification_fee, (v) => patch({ verification_fee: Number(v) }))}</label>
          <label className="cx-field">Days for disputes after the results{number('Days for disputes', form.dispute_days, (v) => patch({ dispute_days: Number(v) }), { min: 1, max: 30 })}</label>
        </div>
        <div className="cx-table">
          <div className="cx-tr head cols-host-prices"><span>Up to teams</span><span>Free entry</span><span>Paid entry (colleges)</span><span /></div>
          {form.platform_fees.map((b, i) => <div className="cx-tr cols-host-prices" key={i}>
            {number(`Teams in row ${i + 1}`, b.teams, (v) => band(i, 'teams', v), { min: 2, max: 512 })}{number(`Free entry price in row ${i + 1}`, b.free, (v) => band(i, 'free', v))}{number(`Paid entry price in row ${i + 1}`, b.paid, (v) => band(i, 'paid', v))}
            {editable && b.teams !== 512 ? <button type="button" className="cx-icon-button" aria-label={`Remove row ${i + 1}`} onClick={() => patch({ platform_fees: form.platform_fees.filter((_, n) => n !== i) })}><X size={14} /></button> : <span />}</div>)}
        </div>
        {editable ? <button type="button" className="cx-button small" onClick={() => patch({ platform_fees: [...form.platform_fees.slice(0, -1), { teams: 256, free: 0, paid: 0 }, ...form.platform_fees.slice(-1)] })}><Plus size={13} /> Add a size</button> : null}
      </section>
      <section className="cx-card">
        <div className="cx-card-head"><div><h2>Registered e-sports</h2><p className="cx-muted">An entry fee together with a prize is only allowed for a game registered as an e-sport under the Online Gaming Act, 2025. Leave this empty until your lawyer has seen the certificate.</p></div></div>
        {form.esports.map((g, i) => <div className="cx-form-actions" key={i}>
          <input className="cx-input" aria-label={`Game ${i + 1}`} placeholder="bgmi" disabled={!editable} value={g.game} onChange={(e) => game(i, 'game', e.target.value)} />
          <input className="cx-input" aria-label={`Certificate of game ${i + 1}`} placeholder="Certificate number" disabled={!editable} value={g.certificate} onChange={(e) => game(i, 'certificate', e.target.value)} />
          <input className="cx-input" type="date" aria-label={`Certificate of game ${i + 1} valid until`} disabled={!editable} value={g.valid_until} onChange={(e) => game(i, 'valid_until', e.target.value)} />
          {editable ? <button type="button" className="cx-icon-button" aria-label={`Remove game ${i + 1}`} onClick={() => patch({ esports: form.esports.filter((_, n) => n !== i) })}><X size={14} /></button> : null}</div>)}
        {editable ? <button type="button" className="cx-button small" onClick={() => patch({ esports: [...form.esports, { game: '', certificate: '', valid_until: '' }] })}><Plus size={13} /> Add a game</button> : null}
      </section>
      {editable ? <div className="cx-form-actions"><button className="cx-button primary" disabled={busy}>{busy ? 'Saving…' : 'Save prices and rules'}</button></div> : null}
    </form>
  );
}
