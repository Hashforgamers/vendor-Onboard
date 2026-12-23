'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlarmClock, AlertTriangle, ArrowRight, BadgePercent, Check, CheckCircle2, Copy, FileWarning, Flag, Mail, MessageCircle, NotebookPen,
  Phone, RefreshCcw, Send, ShieldCheck, Sparkles, Store, UserPlus, X,
} from 'lucide-react';
import { PlanModel, apiRequest, classNames } from '../lib';
import { Drawer, Notice, Segmented, errorText, formatDate, initials, relativeTime, useMember } from '../ui';
import { CafeTags } from './cafe-tags';
import { FollowUpBadge, FollowUpPicker } from './lead-drawer';
import { CALL_OUTCOMES, OUTCOME_LABELS, WHATSAPP_OUTCOMES, formatPhone, json, paidText, shortDateTime, telHref, toIstInput, waHref } from './leads-shared';
import {
  DEFAULT_CHURN_REASONS, LEFT_LABELS, NOT_INTERESTED_REASONS, Priority, W_PARKED, W_STAGES, WActivity, WStage, WTemplate, WinbackCafe, WinbackDetail,
  cafeContact, docLabel, isBack, isWClosed, leftText, rupees, wStageMeta, whatsappWinback,
} from './winback-shared';

type Composer = 'note' | 'call' | 'whatsapp' | 'email' | 'offer' | 'documents' | 'reminder';
type Owner = { id: number; name: string; email: string };

export function WStagePill({ stage }: { stage: WStage }) {
  const meta = wStageMeta(stage);
  return <span className={classNames('lx-stage', `lx-${meta.tone}`)}><i />{meta.label}</span>;
}

export function ScoreDot({ cafe }: { cafe: Pick<WinbackCafe, 'temperature' | 'score'> }) {
  return <span className={classNames('lx-temp', cafe.temperature)} title={`Win-back score ${cafe.score}/100: what they paid, how recently they left, contact details and progress`}>{cafe.temperature}</span>;
}

const ICONS: Record<WActivity['type'], React.ComponentType<{ size?: number }>> = {
  note: NotebookPen, call: Phone, whatsapp: MessageCircle, email: Mail, stage_change: Flag, reminder: AlarmClock, assignment: UserPlus,
  offer: BadgePercent, documents: FileWarning, system: Sparkles,
};

function activityTitle(a: WActivity, owners: Owner[]) {
  const meta = a.meta || {};
  const outcome = a.outcome ? OUTCOME_LABELS[a.outcome] || a.outcome.replace(/_/g, ' ') : '';
  switch (a.type) {
    case 'call': return `Call${outcome ? ` · ${outcome}` : ''}`;
    case 'whatsapp': return `WhatsApp${outcome ? ` · ${outcome}` : ''}`;
    case 'email': return a.outcome === 'failed' ? 'Email failed to send' : 'Email sent';
    case 'offer': return a.outcome === 'claimed' ? 'Comeback offer claimed' : a.outcome === 'failed' ? 'Offer email failed' : `Offer sent${meta.summary ? `: ${meta.summary}` : ''}`;
    case 'documents': return a.outcome === 'sent_to_review' ? 'Documents sent back to review' : `Fresh documents requested${meta.emailed === false ? ' (no email)' : ''}`;
    case 'note': return meta.kind === 'churn_reason' ? `Why they left: ${meta.churn_reason || 'cleared'}` : 'Note';
    case 'reminder': return a.outcome === 'cleared' ? 'Follow-up cleared' : `Follow-up set for ${shortDateTime(String(meta.at || meta.follow_up_at || ''))}`;
    case 'assignment': {
      const to = meta.to ? (owners.find((o) => o.email === meta.to)?.name || String(meta.to_name || meta.to)) : '';
      return to ? `Assigned to ${to}` : 'Unassigned';
    }
    case 'stage_change': {
      const to = wStageMeta(String(meta.to) as WStage).label;
      if (meta.auto && meta.to === 'reactivated') return 'Reactivated automatically (live in the app again)';
      if (meta.auto && meta.to === 'paid') return `Paid again${meta.amount ? `: ${rupees(Number(meta.amount))}` : ''}`;
      if (meta.auto) return `Moved to ${to}`;
      return `Moved to ${to}`;
    }
    default: return 'Update';
  }
}

function Timeline({ cafe, owners }: { cafe: WinbackDetail; owners: Owner[] }) {
  const name = (email?: string | null) => (email ? owners.find((o) => o.email === email)?.name || (email.includes('@') ? email.split('@')[0] : email === 'system' ? 'Automatic' : email) : '');
  const items = useMemo(() => {
    const list = cafe.activities.map((a) => ({
      key: `a${a.id}`, icon: ICONS[a.type] || Sparkles,
      tone: a.outcome === 'failed' ? 'bad' : a.outcome === 'claimed' || a.type === 'whatsapp' ? 'good' : a.type === 'stage_change' ? 'accent'
        : a.type === 'reminder' || a.type === 'documents' ? 'warn' : a.type === 'email' || a.type === 'offer' ? 'info' : 'neutral',
      title: activityTitle(a, owners), body: a.type === 'offer' ? '' : a.body, by: a.created_by, at: a.created_at,
    }));
    if (cafe.churned_at && !cafe.live_in_app) list.push({ key: 'left', icon: AlertTriangle, tone: 'bad', title: `Left the app: ${LEFT_LABELS[cafe.left_reason] || cafe.left_reason}`, body: '', by: null, at: cafe.churned_at });
    if (cafe.registered_at) list.push({ key: 'joined', icon: Store, tone: 'neutral', title: 'Joined Hash', body: '', by: null, at: cafe.registered_at });
    return list.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  }, [cafe, owners]);
  return (
    <ol className="lx-timeline">
      {items.map(({ key, icon: Icon, tone, title, body, by, at }) => (
        <li key={key} className={`t-${tone}`}>
          <i><Icon size={13} /></i>
          <div>
            <strong>{title}</strong>
            {body ? <p>{body}</p> : null}
            <small title={formatDate(at, true)}>{relativeTime(at)}{by ? ` · ${name(by)}` : ''}</small>
          </div>
        </li>
      ))}
    </ol>
  );
}

export default function WinbackDrawer({ vendorId, owners, templates, plans, churnReasons, onClose, onChanged, navigate }: {
  vendorId: number; owners: Owner[]; templates: WTemplate[]; plans: PlanModel[]; churnReasons: string[];
  onClose: () => void; onChanged: (cafe: WinbackCafe) => void;
  navigate: (to: 'cafes' | 'approval', vendorId: number) => void;
}) {
  const { member, can } = useMember();
  const canWrite = can('cafes.write');
  const [cafe, setCafe] = useState<WinbackDetail | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [composer, setComposer] = useState<Composer>('note');
  const [text, setText] = useState('');
  const [outcome, setOutcome] = useState('');
  const [followUp, setFollowUp] = useState('');
  const [waTemplate, setWaTemplate] = useState('hello');
  const [emailKey, setEmailKey] = useState('');
  const [emailInputs, setEmailInputs] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<{ subject: string; html: string; to?: string | null } | null>(null);
  const [lostOpen, setLostOpen] = useState(false);
  const [lostReason, setLostReason] = useState('');
  const [churnNote, setChurnNote] = useState('');
  const [offer, setOffer] = useState({ package_code: '', price: '', period_days: '30', valid_days: '7', message: '' });
  const [docMode, setDocMode] = useState<'reupload' | 'review'>('reupload');
  const [docPick, setDocPick] = useState<number[]>([]);
  const [docReason, setDocReason] = useState('');

  const freeTemplates = templates.filter((t) => !t.action);
  // Plans no longer sold can only be offered to a cafe that was on them.
  const enabledPlans = plans.filter((p) => p.enabled && (!p.legacy || p.code === cafe?.plan_code));

  const load = useCallback(async () => {
    setError('');
    try {
      const data = await apiRequest<{ cafe: WinbackDetail }>(`admin/winback/${vendorId}`);
      setCafe(data.cafe);
      setChurnNote(data.cafe.churn_note || '');
      setDocPick(data.cafe.documents.map((d) => d.id));
    } catch (e) { setError(errorText(e, 'Could not load this cafe.')); }
  }, [vendorId]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (!emailKey && freeTemplates.length) setEmailKey(freeTemplates[0].key); }, [freeTemplates, emailKey]);
  useEffect(() => { setPreview(null); }, [emailKey, emailInputs]);

  // Offer defaults: the plan they had (or the most popular one), half the monthly price.
  useEffect(() => {
    if (!cafe || offer.package_code || !enabledPlans.length) return;
    const plan = enabledPlans.find((p) => p.code === cafe.plan_code) || enabledPlans.find((p) => p.popular) || enabledPlans.find((p) => p.code === 'grow') || enabledPlans[0];
    setOffer((o) => ({ ...o, package_code: plan.code, price: String(Math.round((plan.monthly || 0) / 2)) }));
  }, [cafe, enabledPlans, offer.package_code]);

  const wa = useMemo(() => (cafe ? whatsappWinback(cafe, member?.name?.split(' ')[0] || '') : []), [cafe, member]);
  useEffect(() => {
    if (composer === 'whatsapp') setText(wa.find((t) => t.id === waTemplate)?.text || '');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [composer, waTemplate, cafe?.vendor_id]);

  const apply = (next: WinbackDetail, message?: string) => { setCafe(next); onChanged(next); if (message) setNotice(message); };
  const run = async (key: string, fn: () => Promise<void>): Promise<boolean> => {
    setBusy(key); setError('');
    try { await fn(); return true; } catch (e) { setError(errorText(e, 'Something went wrong. Try again.')); return false; } finally { setBusy(''); }
  };
  const patch = (body: Record<string, unknown>, message: string) => run('patch', async () => {
    apply((await apiRequest<{ cafe: WinbackDetail }>(`admin/winback/${vendorId}`, json(body, 'PATCH'))).cafe, message);
  });
  const log = (body: Record<string, unknown>, message: string) => run('log', async () => {
    apply((await apiRequest<{ cafe: WinbackDetail }>(`admin/winback/${vendorId}/activities`, json(body))).cafe, message);
    if (body.type !== 'whatsapp') setText('');
    setOutcome(''); setFollowUp('');
  });

  const template = freeTemplates.find((t) => t.key === emailKey);
  const emailBody = () => ({ template_key: emailKey, ...emailInputs, ...(followUp ? { next_follow_up_at: followUp } : {}) });
  const loadPreview = (body: Record<string, unknown>) => run('preview', async () => {
    setPreview(await apiRequest<{ subject: string; html: string; to?: string | null }>(`admin/winback/${vendorId}/email/preview`, json(body)));
  });
  const sendEmail = () => run('email', async () => {
    apply((await apiRequest<{ cafe: WinbackDetail }>(`admin/winback/${vendorId}/email`, json(emailBody()))).cafe, `Email sent to ${cafe?.email}.`);
    setEmailInputs({}); setFollowUp(''); setPreview(null);
  });

  const selectedPlan = enabledPlans.find((p) => p.code === offer.package_code);
  const offerBody = () => ({
    package_code: offer.package_code, plan_name: selectedPlan?.name || offer.package_code, price: Number(offer.price || 0),
    list_price: selectedPlan?.monthly && Number(offer.period_days) ? Math.round(selectedPlan.monthly * (Number(offer.period_days) / 30)) : undefined,
    period_days: Number(offer.period_days), valid_days: Number(offer.valid_days), message: offer.message,
    ...(followUp ? { next_follow_up_at: followUp } : {}),
  });
  const sendOffer = () => {
    if (!cafe || !window.confirm(`Email ${cafe.cafe_name} a one-time link for ${selectedPlan?.name || offer.package_code} at ₹${offer.price || 0} for ${offer.period_days} days?`)) return;
    void run('offer', async () => {
      apply((await apiRequest<{ cafe: WinbackDetail }>(`admin/winback/${vendorId}/offer`, json(offerBody()))).cafe, 'Comeback offer sent.');
      setPreview(null); setFollowUp('');
    });
  };

  const recheckDocs = () => {
    if (!cafe) return;
    const prompt = docMode === 'reupload'
      ? `Ask ${cafe.cafe_name} to re-upload ${docPick.length} document(s)? They are marked rejected and the owner is emailed.`
      : `Send ${docPick.length} approved document(s) back to the Verification queue?`;
    if (!window.confirm(prompt)) return;
    void run('docs', async () => {
      const data = await apiRequest<{ cafe: WinbackDetail; email_failed?: boolean }>(`admin/winback/${vendorId}/documents`, json({ mode: docMode, document_ids: docPick, reason: docReason }));
      apply(data.cafe, docMode === 'review' ? 'Sent back to Verification.' : data.email_failed ? 'Re-upload requested. The email failed, but the request shows in their dashboard.' : 'Re-upload requested and the owner was emailed.');
      setDocReason('');
    });
  };

  const openWhatsApp = () => {
    if (!cafe) return;
    window.open(waHref(cafe.phone, text), '_blank', 'noopener');
    if (canWrite) void log({ type: 'whatsapp', outcome: 'sent', body: text.slice(0, 1000), ...(followUp ? { next_follow_up_at: followUp } : {}) }, 'WhatsApp opened and logged.');
  };

  if (!cafe) {
    return (
      <Drawer title={error ? 'Cafe' : 'Loading cafe…'} onClose={onClose} width={1000}>
        {error ? <Notice tone="bad">{error}</Notice> : <div className="lx-drawer-skeleton"><span className="cx-skeleton" /><span className="cx-skeleton" /><span className="cx-skeleton" /></div>}
      </Drawer>
    );
  }

  const closed = isWClosed(cafe.stage);
  const ownerValue = cafe.owner_email || '';
  const reasons = churnReasons.length ? churnReasons : DEFAULT_CHURN_REASONS;
  const readyCount = cafe.readiness.filter((r) => r.ok).length;

  return (
    <Drawer
      width={1000}
      onClose={onClose}
      title={<span className="lx-drawer-title"><i className="cx-avatar">{initials(cafe.cafe_name)}</i>{cafe.cafe_name}</span>}
      subtitle={<>
        <WStagePill stage={cafe.stage} />
        <ScoreDot cafe={cafe} />
        <span>#{cafe.vendor_id} · {[cafe.owner_name, cafe.city].filter(Boolean).join(' · ')} · {leftText(cafe)}</span>
      </>}
      actions={<>
        <button type="button" className="cx-button ghost" onClick={() => navigate('cafes', cafe.vendor_id)}><Store size={14} /> Cafe</button>
        <button type="button" className="cx-button ghost" onClick={() => void navigator.clipboard?.writeText(cafeContact(cafe)).then(() => setNotice('Contact copied.'))}><Copy size={14} /> Copy</button>
        <button type="button" className="cx-icon-button" aria-label="Reload" onClick={() => void load()}><RefreshCcw size={15} /></button>
      </>}
    >
      <Notice tone="good" onClose={() => setNotice('')}>{notice}</Notice>
      <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
      {cafe.hidden_again ? <Notice tone="warn">This cafe came back once and is hidden from the app again ({leftText(cafe)}). Move it back to Contacted to work it again.</Notice> : null}

      <div className="lx-quick wx-quick">
        <a className={classNames('lx-quick-btn', !cafe.phone && 'disabled')} href={telHref(cafe.phone) || undefined} onClick={() => setComposer('call')} aria-disabled={!cafe.phone}>
          <Phone size={16} /><span>Call<small>{formatPhone(cafe.phone) || 'No phone'}</small></span>
        </a>
        <button type="button" className="lx-quick-btn wa" disabled={!cafe.phone} onClick={() => setComposer('whatsapp')}>
          <MessageCircle size={16} /><span>WhatsApp<small>Prefilled message</small></span>
        </button>
        <button type="button" className="lx-quick-btn" disabled={!cafe.email} onClick={() => setComposer('email')}>
          <Mail size={16} /><span>Email<small>{cafe.email || 'No email'}</small></span>
        </button>
        <button type="button" className="lx-quick-btn" disabled={!cafe.email} onClick={() => setComposer('offer')}>
          <BadgePercent size={16} /><span>Offer<small>{cafe.offer_claimed_at ? 'Claimed' : cafe.offer_sent_at ? `Sent ${relativeTime(cafe.offer_sent_at)}` : 'Comeback price'}</small></span>
        </button>
        <button type="button" className="lx-quick-btn" onClick={() => setComposer('documents')}>
          <ShieldCheck size={16} /><span>Documents<small>{cafe.docs_unrecorded ? `${cafe.docs_unrecorded} never checked` : `${cafe.docs_verified}/4 approved`}</small></span>
        </button>
      </div>

      <div className="lx-drawer-grid">
        <div className="lx-drawer-main">
          {canWrite ? (
            <section className="lx-panel lx-composer">
              <Segmented<Composer> label="Action" value={composer} onChange={(v) => { setComposer(v); setOutcome(''); setPreview(null); if (v !== 'whatsapp') setText(''); }} options={[
                { id: 'note', label: 'Note' }, { id: 'call', label: 'Call' }, { id: 'whatsapp', label: 'WhatsApp' }, { id: 'email', label: 'Email' },
                { id: 'offer', label: 'Offer' }, { id: 'documents', label: 'Documents' }, { id: 'reminder', label: 'Follow-up' },
              ]} />

              {composer === 'note' ? (
                <form className="lx-form" onSubmit={(e) => { e.preventDefault(); void log({ type: 'note', body: text }, 'Note added.'); }}>
                  <textarea className="cx-input" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="What did you learn? e.g. Left because bookings were low in their area; now has 14 PCs" />
                  <div className="cx-form-actions"><button className="cx-button primary" disabled={!text.trim() || busy === 'log'}><NotebookPen size={14} /> Add note</button></div>
                </form>
              ) : null}

              {composer === 'call' ? (
                <form className="lx-form" onSubmit={(e) => { e.preventDefault(); void log({ type: 'call', outcome: outcome || undefined, body: text, ...(followUp ? { next_follow_up_at: followUp } : {}) }, 'Call logged.'); }}>
                  {cafe.phone ? <a className="lx-call-link" href={telHref(cafe.phone)}><Phone size={15} /> Call {formatPhone(cafe.phone)}</a> : <p className="lx-muted">No phone number for this cafe.</p>}
                  <div className="lx-chip-row" role="radiogroup" aria-label="Call outcome">
                    {CALL_OUTCOMES.map((o) => <button key={o.id} type="button" role="radio" aria-checked={outcome === o.id} className={classNames('lx-chip', outcome === o.id && 'active')} onClick={() => setOutcome(o.id)}>{o.label}</button>)}
                  </div>
                  <textarea className="cx-input" rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="Why did they leave? What would bring them back?" />
                  <FollowUpPicker value={followUp} onChange={setFollowUp} label="Next follow-up (optional)" />
                  <div className="cx-form-actions"><button className="cx-button primary" disabled={!outcome || busy === 'log'}><Check size={14} /> Log call</button></div>
                </form>
              ) : null}

              {composer === 'whatsapp' ? (
                <div className="lx-form">
                  <div className="lx-chip-row">{wa.map((t) => <button key={t.id} type="button" className={classNames('lx-chip', waTemplate === t.id && 'active')} onClick={() => setWaTemplate(t.id)}>{t.label}</button>)}</div>
                  <textarea className="cx-input" rows={4} value={text} onChange={(e) => setText(e.target.value)} />
                  <FollowUpPicker value={followUp} onChange={setFollowUp} label="Next follow-up (optional)" />
                  <div className="cx-form-actions">
                    <small className="lx-muted">Opens WhatsApp with this text{cafe.phone ? ` to ${formatPhone(cafe.phone)}` : ''} and logs it here.</small>
                    <div className="lx-chip-row tight">
                      {WHATSAPP_OUTCOMES.filter((o) => o.id !== 'sent').map((o) => (
                        <button key={o.id} type="button" className="cx-button ghost" disabled={busy === 'log'} onClick={() => void log({ type: 'whatsapp', outcome: o.id }, `WhatsApp ${o.label.toLowerCase()} logged.`)}>Log {o.label.toLowerCase()}</button>
                      ))}
                    </div>
                    <button type="button" className="cx-button primary wa" disabled={!cafe.phone || !text.trim()} onClick={openWhatsApp}><MessageCircle size={14} /> Open WhatsApp</button>
                  </div>
                </div>
              ) : null}

              {composer === 'email' ? (
                <div className="lx-form">
                  {!cafe.email ? <p className="lx-muted">No email for this cafe.</p> : null}
                  {!freeTemplates.length ? <p className="lx-muted">Win-back email templates are not available yet. Deploy the latest hfg-onboard.</p> : (
                    <div className="lx-template-grid" role="radiogroup" aria-label="Email template">
                      {freeTemplates.map((t) => (
                        <button key={t.key} type="button" role="radio" aria-checked={emailKey === t.key} className={classNames('lx-template', emailKey === t.key && 'active')} onClick={() => setEmailKey(t.key)}>
                          <strong>{t.name}</strong><small>{t.description}</small>
                        </button>
                      ))}
                    </div>
                  )}
                  {template?.inputs.includes('subject') ? <label className="cx-field">Subject<input value={emailInputs.subject || ''} onChange={(e) => setEmailInputs({ ...emailInputs, subject: e.target.value })} maxLength={200} /></label> : null}
                  {template?.inputs.includes('message') ? (
                    <label className="cx-field">{template.key === 'winback.personal_note' ? 'Message' : 'Personal note (optional)'}
                      <textarea rows={3} value={emailInputs.message || ''} onChange={(e) => setEmailInputs({ ...emailInputs, message: e.target.value })} maxLength={4000} />
                    </label>
                  ) : null}
                  <FollowUpPicker value={followUp} onChange={setFollowUp} label="Next follow-up (optional)" />
                  {preview ? <EmailPreview preview={preview} /> : null}
                  <div className="cx-form-actions">
                    <small className="lx-muted">Replies come to {member?.email || 'you'}. Edit wording in Settings → System emails.</small>
                    <button type="button" className="cx-button" disabled={!emailKey || busy === 'preview'} onClick={() => void loadPreview(emailBody())}>Preview</button>
                    <button type="button" className="cx-button primary" disabled={!cafe.email || !emailKey || busy === 'email'} onClick={() => void sendEmail()}><Send size={14} /> {busy === 'email' ? 'Sending…' : 'Send email'}</button>
                  </div>
                </div>
              ) : null}

              {composer === 'offer' ? (
                <div className="lx-form">
                  {cafe.offer ? (
                    <p className={classNames('wx-offer-status', cafe.offer_claimed_at && 'good')}>
                      {cafe.offer_claimed_at ? <CheckCircle2 size={14} /> : <BadgePercent size={14} />}
                      Last offer: {cafe.offer.plan_name} for {rupees(cafe.offer.price)} / {cafe.offer.period_days} days
                      {cafe.offer_claimed_at ? `, claimed ${relativeTime(cafe.offer_claimed_at)}` : cafe.offer.expires_at ? `, link valid till ${formatDate(cafe.offer.expires_at)}` : ''}
                    </p>
                  ) : null}
                  <div className="wx-offer-grid">
                    <label className="cx-field">Plan
                      <select className="cx-select" value={offer.package_code} onChange={(e) => {
                        const plan = enabledPlans.find((p) => p.code === e.target.value);
                        setOffer({ ...offer, package_code: e.target.value, price: String(Math.round((plan?.monthly || 0) / 2)) });
                      }}>
                        {!enabledPlans.length ? <option value="">Loading plans…</option> : null}
                        {enabledPlans.map((p) => <option key={p.code} value={p.code}>{p.name} · {rupees(p.monthly)}/month</option>)}
                      </select>
                    </label>
                    <label className="cx-field">Offer price (₹, 0 = free)<input inputMode="numeric" value={offer.price} onChange={(e) => setOffer({ ...offer, price: e.target.value.replace(/\D/g, '') })} /></label>
                    <label className="cx-field">For
                      <select className="cx-select" value={offer.period_days} onChange={(e) => setOffer({ ...offer, period_days: e.target.value })}>
                        {[['30', '1 month'], ['60', '2 months'], ['90', '3 months'], ['180', '6 months']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                      </select>
                    </label>
                    <label className="cx-field">Link valid for
                      <select className="cx-select" value={offer.valid_days} onChange={(e) => setOffer({ ...offer, valid_days: e.target.value })}>
                        {[['3', '3 days'], ['7', '7 days'], ['14', '14 days'], ['30', '30 days']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                      </select>
                    </label>
                  </div>
                  <div className="lx-chip-row tight">
                    {selectedPlan?.monthly ? [['Free', 0], ['75% off', 0.25], ['50% off', 0.5], ['25% off', 0.75]].map(([label, factor]) => (
                      <button key={String(label)} type="button" className="lx-chip" onClick={() => setOffer({ ...offer, price: String(Math.round(selectedPlan.monthly * (Number(offer.period_days) / 30) * Number(factor))) })}>{label}</button>
                    )) : null}
                  </div>
                  {selectedPlan?.monthly ? <small className="lx-muted">Usual price for this period: {rupees(selectedPlan.monthly * (Number(offer.period_days) / 30))}. The owner pays nothing online; claiming starts the plan at this price.</small> : null}
                  <label className="cx-field">Personal note (optional)<textarea rows={2} value={offer.message} maxLength={1000} onChange={(e) => setOffer({ ...offer, message: e.target.value })} placeholder="e.g. Half price to say sorry for the early days. I will personally make sure bookings flow." /></label>
                  <FollowUpPicker value={followUp} onChange={setFollowUp} label="Check back on (optional)" />
                  {preview ? <EmailPreview preview={preview} /> : null}
                  <ol className="wx-how">
                    <li><strong>Send offer</strong> emails the owner a one-time claim link and moves the cafe to Offer sent.</li>
                    <li>When the owner opens the link and claims it, the plan starts at this price for this period. No online payment is taken. The claim shows on the timeline.</li>
                    <li>The cafe moves to Reactivated by itself once it is live: active status, opening hours and a running plan. Approve its documents in Verification first. It moves on to Paid again when it pays for a plan online.</li>
                    <li>Nothing else is automatic. No reminder goes out if they don&apos;t claim, so set a check-back date.</li>
                  </ol>
                  <div className="cx-form-actions">
                    <button type="button" className="cx-button" disabled={!offer.package_code || busy === 'preview'} onClick={() => void loadPreview({ template_key: 'winback.comeback_offer', ...offerBody() })}>Preview</button>
                    <button type="button" className="cx-button primary" disabled={!cafe.email || !offer.package_code || offer.price === '' || busy === 'offer'} onClick={sendOffer}><Send size={14} /> {busy === 'offer' ? 'Sending…' : 'Send offer'}</button>
                  </div>
                </div>
              ) : null}

              {composer === 'documents' ? (
                <div className="lx-form">
                  {cafe.docs_unrecorded ? <Notice tone="warn">{cafe.docs_unrecorded} of these documents show as approved, but nobody is recorded as having reviewed them. They were most likely approved in bulk when the cafe was activated. Re-check them before this cafe goes live again.</Notice> : null}
                  <Segmented<'reupload' | 'review'> label="How" value={docMode} onChange={setDocMode} options={[
                    { id: 'reupload', label: 'Ask owner to re-upload' }, { id: 'review', label: 'Send back to review' },
                  ]} />
                  <ul className="wx-doc-pick">
                    {cafe.documents.map((d) => (
                      <li key={d.id}>
                        <label>
                          <input type="checkbox" checked={docPick.includes(d.id)} onChange={(e) => setDocPick(e.target.checked ? [...docPick, d.id] : docPick.filter((x) => x !== d.id))} />
                          <span><strong>{docLabel(d.document_type)}</strong><small>{docStatusText(d)}</small></span>
                        </label>
                      </li>
                    ))}
                    {!cafe.documents.length ? <li className="lx-muted">No documents uploaded. Send a personal note asking for all four.</li> : null}
                  </ul>
                  {docMode === 'reupload' ? <label className="cx-field">What is wrong (the owner sees this)<textarea rows={3} maxLength={2000} value={docReason} onChange={(e) => setDocReason(e.target.value)} placeholder="e.g. The GST certificate is for another business and the ID photo is cut off. Please upload clear copies." /></label> : <small className="lx-muted">Approved files move back to Verification → To review. Nothing is sent to the owner.</small>}
                  <div className="cx-form-actions">
                    <button type="button" className="cx-button ghost" onClick={() => navigate('approval', cafe.vendor_id)}>Open in Verification</button>
                    <button type="button" className={classNames('cx-button', docMode === 'reupload' ? 'danger' : 'primary')} disabled={!docPick.length || busy === 'docs' || (docMode === 'reupload' && docReason.trim().length < 5)} onClick={recheckDocs}>
                      <ShieldCheck size={14} /> {docMode === 'reupload' ? 'Request re-upload' : 'Send to review'}
                    </button>
                  </div>
                </div>
              ) : null}

              {composer === 'reminder' ? (
                <form className="lx-form" onSubmit={(e) => { e.preventDefault(); void patch({ next_follow_up_at: followUp, follow_up_note: text }, 'Follow-up set.').then((ok) => { if (ok) { setFollowUp(''); setText(''); } }); }}>
                  <FollowUpPicker value={followUp || toIstInput(cafe.next_follow_up_at)} onChange={setFollowUp} label="Follow up on" required />
                  <input className="cx-input" value={text} onChange={(e) => setText(e.target.value)} placeholder="What to do then (optional), e.g. ask if they got the offer email" maxLength={1000} />
                  <div className="cx-form-actions">
                    {cafe.next_follow_up_at ? <button type="button" className="cx-button ghost" onClick={() => void patch({ next_follow_up_at: null }, 'Follow-up cleared.')}><X size={14} /> Clear follow-up</button> : null}
                    <button className="cx-button primary" disabled={!followUp || busy === 'patch'}><AlarmClock size={14} /> Set follow-up</button>
                  </div>
                </form>
              ) : null}
            </section>
          ) : <Notice tone="info">Your role can view win-back cafes. Ask an owner or admin for Operations access to log calls and send offers.</Notice>}

          <section className="lx-panel">
            <h3>Timeline</h3>
            <Timeline cafe={cafe} owners={owners} />
          </section>
        </div>

        <aside className="lx-drawer-side">
          <section className="lx-panel">
            <h3>Win-back stage</h3>
            <div className="lx-stage-steps" role="radiogroup" aria-label="Stage">
              {W_STAGES.map((s) => (
                <button key={s.id} type="button" role="radio" aria-checked={cafe.stage === s.id} disabled={!canWrite || busy === 'patch'} title={s.hint}
                  className={classNames('lx-step', `lx-${s.tone}`, cafe.stage === s.id && 'active')}
                  onClick={() => { if (s.id === 'not_interested') { setLostOpen(true); return; } setLostOpen(false); if (s.id !== cafe.stage) void patch({ stage: s.id }, `Moved to ${s.label}.`); }}>
                  <i />{s.label}
                </button>
              ))}
            </div>
            {lostOpen ? (
              <div className="lx-lost">
                <strong>Why are they not coming back?</strong>
                <div className="lx-chip-row">{NOT_INTERESTED_REASONS.map((r) => <button key={r} type="button" className={classNames('lx-chip', lostReason === r && 'active')} onClick={() => setLostReason(r)}>{r}</button>)}</div>
                <input className="cx-input" value={lostReason} onChange={(e) => setLostReason(e.target.value)} placeholder="Or type a reason" maxLength={200} />
                <div className="cx-form-actions">
                  <button type="button" className="cx-button ghost" onClick={() => setLostOpen(false)}>Cancel</button>
                  <button type="button" className="cx-button danger" disabled={!lostReason.trim() || busy === 'patch'} onClick={() => void patch({ stage: 'not_interested', lost_reason: lostReason.trim() }, 'Marked not interested.').then((ok) => ok && setLostOpen(false))}>Mark not interested</button>
                </div>
              </div>
            ) : null}
            {cafe.stage === 'not_interested' && cafe.lost_reason ? <p className="lx-lost-reason">Not interested: {cafe.lost_reason}</p> : null}
            {cafe.stage === 'paid' ? <p className="lx-paid-note">{paidText(cafe)}</p> : null}
            {isBack(cafe.stage) ? <CafeTags stage={cafe.stage === 'paid' ? 'paid' : 'onboarded'} usage={cafe.usage} /> : null}
            <dl className="lx-dl compact">
              <div>
                <dt>Owner</dt>
                <dd>
                  <select className="cx-select small" value={ownerValue} disabled={!canWrite || busy === 'patch'} aria-label="Win-back owner"
                    onChange={(e) => { const o = owners.find((x) => x.email === e.target.value); void patch({ owner_email: e.target.value, owner_name: o?.name || '' }, e.target.value ? `Assigned to ${o?.name || e.target.value}.` : 'Unassigned.'); }}>
                    <option value="">Unassigned</option>
                    {ownerValue && !owners.some((o) => o.email === ownerValue) ? <option value={ownerValue}>{cafe.assignee_name || ownerValue}</option> : null}
                    {owners.map((o) => <option key={o.id} value={o.email}>{o.name}</option>)}
                  </select>
                  {canWrite && member?.email && ownerValue !== member.email ? <button type="button" className="cx-link" onClick={() => void patch({ assign_to_me: true }, 'Assigned to you.')}>Assign to me</button> : null}
                </dd>
              </div>
              <div><dt>Follow-up</dt><dd><FollowUpBadge at={closed ? null : cafe.next_follow_up_at} /></dd></div>
              <div>
                <dt>Priority</dt>
                <dd>
                  <div className="lx-priority" role="radiogroup" aria-label="Priority">
                    {(['low', 'normal', 'high'] as Priority[]).map((p) => (
                      <button key={p} type="button" role="radio" aria-checked={cafe.priority === p} disabled={!canWrite} className={classNames(cafe.priority === p && 'active', p)} onClick={() => p !== cafe.priority && void patch({ priority: p }, `Priority ${p}.`)}>{p}</button>
                    ))}
                  </div>
                </dd>
              </div>
              <div><dt>Score</dt><dd><span className="lx-score"><b><i style={{ width: `${cafe.score}%` }} /></b>{cafe.score}</span></dd></div>
            </dl>
          </section>

          <section className="lx-panel">
            <h3>Why they left</h3>
            <p className="wx-left"><AlertTriangle size={13} /> {leftText(cafe)}{cafe.plan_amount ? ` · paid ${rupees(cafe.plan_amount)}` : ''}</p>
            <div className="lx-chip-row">
              {reasons.map((r) => (
                <button key={r} type="button" disabled={!canWrite || busy === 'patch'} className={classNames('lx-chip', cafe.churn_reason === r && 'active')}
                  onClick={() => void patch({ churn_reason: cafe.churn_reason === r ? '' : r }, cafe.churn_reason === r ? 'Reason cleared.' : `Reason: ${r}.`)}>{r}</button>
              ))}
            </div>
            <form className="lx-inline" onSubmit={(e) => { e.preventDefault(); void patch({ churn_note: churnNote }, 'Saved.'); }}>
              <input className="cx-input" value={churnNote} disabled={!canWrite} onChange={(e) => setChurnNote(e.target.value)} placeholder="In their words…" maxLength={1000} />
              <button className="cx-button" disabled={!canWrite || churnNote === (cafe.churn_note || '')}>Save</button>
            </form>
          </section>

          <section className="lx-panel">
            <h3>Back in the app <small>{readyCount}/{cafe.readiness.length}</small></h3>
            <ul className="wx-ready">
              {cafe.readiness.map((r) => (
                <li key={r.key} className={r.ok ? 'ok' : ''}><i>{r.ok ? <Check size={11} /> : <X size={11} />}</i><span>{r.label}{r.detail ? <small>{r.detail}</small> : null}</span></li>
              ))}
            </ul>
            {!cafe.live_in_app && W_PARKED.includes(cafe.stage) ? (
              <p className="lx-card-note">Documents stay out of the Verification queue until this cafe is Interested. You can still open them here.</p>
            ) : null}
            {cafe.live_in_app ? <p className="lx-card-note good">Live in the app now.</p> : (
              <button type="button" className="lx-converted" onClick={() => navigate('approval', cafe.vendor_id)}>
                <ShieldCheck size={16} /><span><strong>Review and activate</strong><small>Approve each document, then activate in Verification</small></span><ArrowRight size={15} />
              </button>
            )}
          </section>

          <section className="lx-panel">
            <h3>Documents</h3>
            <ul className="wx-docs">
              {cafe.documents.map((d) => <li key={d.id}><strong>{docLabel(d.document_type)}</strong><small className={docTone(d)}>{docStatusText(d)}</small></li>)}
              {!cafe.documents.length ? <li className="lx-muted">None uploaded</li> : null}
            </ul>
          </section>

          <section className="lx-panel">
            <h3>Contact</h3>
            <dl className="lx-dl compact contact">
              <div><dt>Owner</dt><dd>{cafe.owner_name || '—'}</dd></div>
              <div><dt>Phone</dt><dd>{cafe.phone ? <><a href={telHref(cafe.phone)}>{formatPhone(cafe.phone)}</a><a className="lx-icon" href={waHref(cafe.phone)} target="_blank" rel="noreferrer" aria-label="WhatsApp chat"><MessageCircle size={14} /></a></> : '—'}</dd></div>
              <div><dt>Email</dt><dd>{cafe.email ? <a href={`mailto:${cafe.email}`}>{cafe.email}</a> : '—'}</dd></div>
              <div><dt>City</dt><dd>{cafe.city || '—'}</dd></div>
              <div><dt>Joined</dt><dd>{formatDate(cafe.registered_at)}</dd></div>
              <div><dt>Last plan</dt><dd>{cafe.plan_name ? `${cafe.plan_name}${cafe.plan_amount ? ` · ${rupees(cafe.plan_amount)}` : ''}${cafe.plan_ends_at ? ` · ended ${formatDate(cafe.plan_ends_at)}` : ''}` : 'Never had a plan'}</dd></div>
            </dl>
          </section>
        </aside>
      </div>
    </Drawer>
  );
}

function EmailPreview({ preview }: { preview: { subject: string; html: string; to?: string | null } }) {
  return (
    <div className="lx-email-preview">
      <div><small>To</small><strong>{preview.to || '—'}</strong><small>Subject</small><strong>{preview.subject}</strong></div>
      <iframe title="Email preview" sandbox="" srcDoc={preview.html} />
    </div>
  );
}

function docStatusText(d: { status: string; reviewed_by?: string | null; reviewed_at?: string | null }) {
  const status = (d.status || '').toLowerCase();
  if (status === 'verified') return d.reviewed_by ? `Approved by ${d.reviewed_by.split('@')[0]} · ${formatDate(d.reviewed_at)}` : 'Approved · no reviewer recorded';
  if (status === 'rejected') return 'Re-upload asked';
  return 'Waiting for review';
}

function docTone(d: { status: string; reviewed_by?: string | null }) {
  const status = (d.status || '').toLowerCase();
  if (status === 'verified') return d.reviewed_by ? 'wx-good' : 'wx-warn';
  return status === 'rejected' ? 'wx-bad' : 'wx-warn';
}
