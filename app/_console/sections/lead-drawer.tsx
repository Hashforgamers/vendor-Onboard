'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlarmClock, ArrowRight, Check, CheckCircle2, Copy, ExternalLink, Flag, Mail, MessageCircle, NotebookPen, Phone, RefreshCcw,
  Send, Sparkles, Store, UserPlus, X,
} from 'lucide-react';
import { apiRequest, classNames } from '../lib';
import { Drawer, Notice, Pill, Segmented, errorText, formatDate, initials, relativeTime, useMember } from '../ui';
import { CafeTags } from './cafe-tags';
import {
  Activity, CALL_OUTCOMES, EmailTemplate, FOLLOW_UP_PRESETS, FORM_STEPS, LOST_REASONS, Lead, LeadDetail, OUTCOME_LABELS, Owner, Priority,
  STAGES, Stage, WHATSAPP_OUTCOMES, dueState, formatPhone, isClosed, isWon, json, leadName, paidText, shortDateTime, stageMeta, stepProgress, telHref,
  toIstInput, waHref, whatsappTemplates,
} from './leads-shared';

type Composer = 'note' | 'call' | 'whatsapp' | 'email' | 'reminder';

export function StagePill({ stage }: { stage: Stage }) {
  const meta = stageMeta(stage);
  return <span className={classNames('lx-stage', `lx-${meta.tone}`)}><i />{meta.label}</span>;
}

export function TemperatureDot({ lead }: { lead: Pick<Lead, 'temperature' | 'score'> }) {
  return <span className={classNames('lx-temp', lead.temperature)} title={`Lead score ${lead.score}/100`}>{lead.temperature}</span>;
}

export function FollowUpBadge({ at, compact }: { at?: string | null; compact?: boolean }) {
  const state = dueState(at);
  if (!state || !at) return compact ? null : <span className="lx-due none">No follow-up</span>;
  return (
    <span className={classNames('lx-due', state)} title={formatDate(at, true)}>
      <AlarmClock size={12} />{state === 'overdue' ? `Overdue · ${relativeTime(at)}` : shortDateTime(at)}
    </span>
  );
}

function CopyButton({ value, label }: { value?: string | null; label: string }) {
  const [done, setDone] = useState(false);
  if (!value) return null;
  return (
    <button type="button" className="lx-icon" aria-label={`Copy ${label}`} title={`Copy ${label}`}
      onClick={() => { void navigator.clipboard?.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1400); }); }}>
      {done ? <Check size={14} /> : <Copy size={14} />}
    </button>
  );
}

const ACTIVITY_ICON: Record<Activity['type'], React.ComponentType<{ size?: number }>> = {
  note: NotebookPen, call: Phone, whatsapp: MessageCircle, email: Mail, stage_change: Flag, reminder: AlarmClock, assignment: UserPlus, system: Sparkles,
};

function activityTitle(activity: Activity, owners: Owner[]) {
  const meta = activity.meta || {};
  const outcome = activity.outcome ? OUTCOME_LABELS[activity.outcome] || activity.outcome : '';
  switch (activity.type) {
    case 'call': return `Call${outcome ? ` · ${outcome}` : ''}`;
    case 'whatsapp': return `WhatsApp${outcome ? ` · ${outcome}` : ''}`;
    case 'email': return activity.outcome === 'failed' ? 'Email failed to send' : `Email sent${meta.template_key ? '' : ''}`;
    case 'note': return 'Note';
    case 'reminder': return activity.outcome === 'cleared' ? 'Follow-up cleared' : `Follow-up set for ${shortDateTime(String(meta.at || meta.follow_up_at || ''))}`;
    case 'assignment': {
      const to = meta.to ? (owners.find((o) => o.email === meta.to)?.name || String(meta.to_name || meta.to)) : '';
      return to ? `Assigned to ${to}` : 'Unassigned';
    }
    case 'stage_change': {
      const to = stageMeta(String(meta.to) as Stage).label;
      if (meta.auto && meta.to === 'converted') return `Converted automatically${meta.match === 'form' ? ' (form submitted)' : meta.match ? ` (same ${meta.match} as a new cafe)` : ''}`;
      if (meta.auto && meta.to === 'paid') return `First plan paid${meta.amount ? `: ₹${Number(meta.amount).toLocaleString('en-IN')}` : ''}`;
      if (meta.auto) return `Moved to ${to} after first contact`;
      return `Moved to ${to}`;
    }
    default: return 'Update';
  }
}

function Timeline({ lead, owners }: { lead: LeadDetail; owners: Owner[] }) {
  const items = useMemo(() => {
    const list: Array<{ key: string; icon: React.ComponentType<{ size?: number }>; tone: string; title: string; body?: string; by?: string | null; at: string }> =
      lead.activities.map((a) => ({
        key: `a${a.id}`, icon: ACTIVITY_ICON[a.type] || Sparkles,
        tone: a.outcome === 'failed' ? 'bad' : a.type === 'stage_change' ? 'accent' : a.type === 'reminder' ? 'warn' : a.type === 'email' ? 'info' : a.type === 'whatsapp' ? 'good' : 'neutral',
        title: activityTitle(a, owners), body: a.body, by: a.created_by, at: a.created_at,
      }));
    if (lead.submitted_at) list.push({ key: 'submitted', icon: CheckCircle2, tone: 'good', title: 'Submitted the onboarding form', at: lead.submitted_at });
    list.push({ key: 'created', icon: Sparkles, tone: 'neutral', title: 'Started the onboarding form', body: lead.utm_source ? `Source: ${lead.utm_source}` : '', at: lead.created_at });
    return list.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  }, [lead, owners]);
  const name = (email?: string | null) => (email ? owners.find((o) => o.email === email)?.name || (email.includes('@') ? email.split('@')[0] : email === 'system' ? 'Automatic' : email) : '');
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

function FieldRows({ fields }: { fields?: Record<string, unknown> | null }) {
  if (!fields) return null;
  const f = fields as Record<string, unknown>;
  const inventory = (f.inventory && typeof f.inventory === 'object') ? Object.entries(f.inventory as Record<string, { count?: number; rate_per_slot?: number }>) : [];
  const docs = (f.documents_attached && typeof f.documents_attached === 'object') ? Object.entries(f.documents_attached as Record<string, boolean>) : [];
  const amenities = Array.isArray(f.amenities) ? (f.amenities as string[]) : [];
  const address = [f.address_line_1, f.state, f.pincode].filter(Boolean).join(', ');
  const rows: Array<[string, React.ReactNode]> = [];
  if (address) rows.push(['Address', address]);
  if (f.website) rows.push(['Website', String(f.website)]);
  if (inventory.length) rows.push(['Setups', inventory.map(([slug, item]) => `${item.count || 0}× ${slug.replace(/_/g, ' ')}${item.rate_per_slot ? ` (₹${item.rate_per_slot})` : ''}`).join(', ')]);
  if (f.open_days !== undefined) rows.push(['Open days', `${f.open_days} / week`]);
  if (amenities.length) rows.push(['Amenities', amenities.map((a) => a.replace(/_/g, ' ')).join(', ')]);
  if (f.business_registration_type) rows.push(['Registration', String(f.business_registration_type)]);
  if (docs.length) rows.push(['Documents', `${docs.filter(([, v]) => v).length} of ${docs.length} attached`]);
  if (f.notes) rows.push(['Owner notes', String(f.notes)]);
  if (!rows.length) return <p className="lx-muted">Nothing filled beyond contact details yet.</p>;
  return <dl className="lx-dl">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}

export default function LeadDrawer({ leadId, owners, templates, onClose, onChanged, onOpenCafe }: {
  leadId: number; owners: Owner[]; templates: EmailTemplate[];
  onClose: () => void; onChanged: (lead: Lead) => void; onOpenCafe: (vendorId: number) => void;
}) {
  const { member, can } = useMember();
  const canWrite = can('cafes.write');
  const [lead, setLead] = useState<LeadDetail | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [composer, setComposer] = useState<Composer>('note');
  const [text, setText] = useState('');
  const [outcome, setOutcome] = useState('');
  const [followUp, setFollowUp] = useState('');
  const [waTemplate, setWaTemplate] = useState('finish');
  const [emailKey, setEmailKey] = useState('');
  const [emailInputs, setEmailInputs] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<{ subject: string; html: string; to?: string | null } | null>(null);
  const [lostOpen, setLostOpen] = useState(false);
  const [lostReason, setLostReason] = useState('');
  const [convertId, setConvertId] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const data = await apiRequest<{ lead: LeadDetail }>(`admin/onboarding-leads/${leadId}`);
      setLead(data.lead);
    } catch (e) { setError(errorText(e, 'Could not load this lead.')); }
  }, [leadId]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (!emailKey && templates.length) setEmailKey(templates[0].key); }, [templates, emailKey]);

  const wa = useMemo(() => (lead ? whatsappTemplates(lead, member?.name?.split(' ')[0] || '') : []), [lead, member]);
  useEffect(() => {
    if (composer === 'whatsapp') setText(wa.find((t) => t.id === waTemplate)?.text || '');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [composer, waTemplate, lead?.id]);
  useEffect(() => { setPreview(null); }, [emailKey, emailInputs]);

  const apply = (next: LeadDetail, message?: string) => {
    setLead(next);
    onChanged(next);
    if (message) setNotice(message);
  };

  const run = async (key: string, fn: () => Promise<void>): Promise<boolean> => {
    setBusy(key); setError('');
    try { await fn(); return true; } catch (e) { setError(errorText(e, 'Something went wrong. Try again.')); return false; }
    finally { setBusy(''); }
  };

  const patch = (body: Record<string, unknown>, message: string) => run('patch', async () => {
    const data = await apiRequest<{ lead: LeadDetail }>(`admin/onboarding-leads/${leadId}`, json(body, 'PATCH'));
    apply(data.lead, message);
  });

  const log = (body: Record<string, unknown>, message: string) => run('log', async () => {
    const data = await apiRequest<{ lead: LeadDetail }>(`admin/onboarding-leads/${leadId}/activities`, json(body));
    apply(data.lead, message);
    if (body.type !== 'whatsapp') setText('');
    setOutcome(''); setFollowUp('');
  });

  const template = templates.find((t) => t.key === emailKey);
  const emailBody = () => ({ template_key: emailKey, ...emailInputs, ...(followUp ? { next_follow_up_at: followUp } : {}) });
  const loadPreview = () => run('preview', async () => {
    const data = await apiRequest<{ subject: string; html: string; to?: string | null }>(`admin/onboarding-leads/${leadId}/email/preview`, json(emailBody()));
    setPreview(data);
  });
  const sendEmail = () => run('email', async () => {
    const data = await apiRequest<{ lead: LeadDetail }>(`admin/onboarding-leads/${leadId}/email`, json(emailBody()));
    apply(data.lead, `Email sent to ${lead?.email}.`);
    setEmailInputs({}); setFollowUp(''); setPreview(null);
  });

  const openWhatsApp = () => {
    if (!lead) return;
    window.open(waHref(lead.phone, text), '_blank', 'noopener');
    if (canWrite) void log({ type: 'whatsapp', outcome: 'sent', body: text.slice(0, 1000), ...(followUp ? { next_follow_up_at: followUp } : {}) }, 'WhatsApp opened and logged.');
  };

  const copyContact = () => {
    if (!lead) return;
    const lines = [leadName(lead), lead.cafe_name && `${lead.cafe_name}${lead.city ? `, ${lead.city}` : ''}`, formatPhone(lead.phone), lead.email].filter(Boolean);
    void navigator.clipboard?.writeText(lines.join('\n')).then(() => setNotice('Contact copied.'));
  };

  if (!lead) {
    return (
      <Drawer title={error ? 'Lead' : 'Loading lead…'} onClose={onClose} width={980}>
        {error ? <Notice tone="bad">{error}</Notice> : <div className="lx-drawer-skeleton"><span className="cx-skeleton" /><span className="cx-skeleton" /><span className="cx-skeleton" /></div>}
      </Drawer>
    );
  }

  const progress = stepProgress(lead);
  const closed = isClosed(lead.stage);
  const ownerValue = lead.owner_email || '';
  const ownerKnown = owners.some((o) => o.email === ownerValue);

  return (
    <Drawer
      width={980}
      onClose={onClose}
      title={<span className="lx-drawer-title"><i className="cx-avatar">{initials(leadName(lead))}</i>{leadName(lead)}</span>}
      subtitle={<>
        <StagePill stage={lead.stage} />
        <TemperatureDot lead={lead} />
        <span>{[lead.cafe_name, lead.city].filter(Boolean).join(' · ') || 'Cafe name not entered yet'}</span>
      </>}
      actions={<>
        <button type="button" className="cx-button ghost" onClick={copyContact}><Copy size={14} /> Copy</button>
        <button type="button" className="cx-icon-button" aria-label="Reload" onClick={() => void load()}><RefreshCcw size={15} /></button>
      </>}
    >
      <Notice tone="good" onClose={() => setNotice('')}>{notice}</Notice>
      <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>

      <div className="lx-quick">
        <a className={classNames('lx-quick-btn', !lead.phone && 'disabled')} href={telHref(lead.phone) || undefined}
          onClick={() => setComposer('call')} aria-disabled={!lead.phone}>
          <Phone size={16} /><span>Call<small>{formatPhone(lead.phone) || 'No phone'}</small></span>
        </a>
        <button type="button" className="lx-quick-btn wa" disabled={!lead.phone} onClick={() => setComposer('whatsapp')}>
          <MessageCircle size={16} /><span>WhatsApp<small>Prefilled message</small></span>
        </button>
        <button type="button" className="lx-quick-btn" disabled={!lead.email} onClick={() => setComposer('email')}>
          <Mail size={16} /><span>Email<small>{lead.email || 'No email'}</small></span>
        </button>
        <button type="button" className="lx-quick-btn" onClick={() => setComposer('reminder')}>
          <AlarmClock size={16} /><span>Follow-up<small>{lead.next_follow_up_at ? shortDateTime(lead.next_follow_up_at) : 'Not set'}</small></span>
        </button>
      </div>

      <div className="lx-drawer-grid">
        <div className="lx-drawer-main">
          {canWrite ? (
            <section className="lx-panel lx-composer">
              <Segmented<Composer> label="Log activity" value={composer} onChange={(v) => { setComposer(v); setOutcome(''); if (v !== 'whatsapp') setText(''); }} options={[
                { id: 'note', label: 'Note' }, { id: 'call', label: 'Call' }, { id: 'whatsapp', label: 'WhatsApp' }, { id: 'email', label: 'Email' }, { id: 'reminder', label: 'Follow-up' },
              ]} />

              {composer === 'note' ? (
                <form className="lx-form" onSubmit={(e) => { e.preventDefault(); void log({ type: 'note', body: text }, 'Note added.'); }}>
                  <textarea className="cx-input" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="What did you learn? e.g. 12 PCs + 2 PS5, opening a second branch in March" />
                  <div className="cx-form-actions"><button className="cx-button primary" disabled={!text.trim() || busy === 'log'}><NotebookPen size={14} /> Add note</button></div>
                </form>
              ) : null}

              {composer === 'call' ? (
                <form className="lx-form" onSubmit={(e) => { e.preventDefault(); void log({ type: 'call', outcome: outcome || undefined, body: text, ...(followUp ? { next_follow_up_at: followUp } : {}) }, 'Call logged.'); }}>
                  {lead.phone ? <a className="lx-call-link" href={telHref(lead.phone)}><Phone size={15} /> Call {formatPhone(lead.phone)}</a> : <p className="lx-muted">No phone number on this lead.</p>}
                  <div className="lx-chip-row" role="radiogroup" aria-label="Call outcome">
                    {CALL_OUTCOMES.map((o) => <button key={o.id} type="button" role="radio" aria-checked={outcome === o.id} className={classNames('lx-chip', outcome === o.id && 'active')} onClick={() => setOutcome(o.id)}>{o.label}</button>)}
                  </div>
                  <textarea className="cx-input" rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="Call notes (optional)" />
                  <FollowUpPicker value={followUp} onChange={setFollowUp} label="Next follow-up (optional)" />
                  <div className="cx-form-actions"><button className="cx-button primary" disabled={!outcome || busy === 'log'}><Check size={14} /> Log call</button></div>
                </form>
              ) : null}

              {composer === 'whatsapp' ? (
                <div className="lx-form">
                  <div className="lx-chip-row">
                    {wa.map((t) => <button key={t.id} type="button" className={classNames('lx-chip', waTemplate === t.id && 'active')} onClick={() => setWaTemplate(t.id)}>{t.label}</button>)}
                  </div>
                  <textarea className="cx-input" rows={4} value={text} onChange={(e) => setText(e.target.value)} />
                  <FollowUpPicker value={followUp} onChange={setFollowUp} label="Next follow-up (optional)" />
                  <div className="cx-form-actions">
                    <small className="lx-muted">Opens WhatsApp with this text{lead.phone ? ` to ${formatPhone(lead.phone)}` : ''} and logs it here.</small>
                    <div className="lx-chip-row tight">
                      {WHATSAPP_OUTCOMES.filter((o) => o.id !== 'sent').map((o) => (
                        <button key={o.id} type="button" className="cx-button ghost" disabled={busy === 'log'} onClick={() => void log({ type: 'whatsapp', outcome: o.id }, `WhatsApp ${o.label.toLowerCase()} logged.`)}>Log {o.label.toLowerCase()}</button>
                      ))}
                    </div>
                    <button type="button" className="cx-button primary wa" disabled={!lead.phone || !text.trim()} onClick={openWhatsApp}><MessageCircle size={14} /> Open WhatsApp</button>
                  </div>
                </div>
              ) : null}

              {composer === 'email' ? (
                <div className="lx-form">
                  {!lead.email ? <p className="lx-muted">No email on this lead.</p> : null}
                  {!templates.length ? <p className="lx-muted">Lead email templates are not available yet. Deploy the latest hfg-onboard.</p> : (
                    <div className="lx-template-grid" role="radiogroup" aria-label="Email template">
                      {templates.map((t) => (
                        <button key={t.key} type="button" role="radio" aria-checked={emailKey === t.key} className={classNames('lx-template', emailKey === t.key && 'active')} onClick={() => setEmailKey(t.key)}>
                          <strong>{t.name}</strong><small>{t.description}</small>
                        </button>
                      ))}
                    </div>
                  )}
                  {template?.inputs.includes('subject') ? <label className="cx-field">Subject<input value={emailInputs.subject || ''} onChange={(e) => setEmailInputs({ ...emailInputs, subject: e.target.value })} maxLength={200} /></label> : null}
                  {template?.inputs.includes('demo_time') ? <label className="cx-field">Demo date and time (optional)<input value={emailInputs.demo_time || ''} onChange={(e) => setEmailInputs({ ...emailInputs, demo_time: e.target.value })} placeholder="Sat 6 Dec, 4:00 PM" maxLength={200} /></label> : null}
                  {template?.inputs.includes('message') ? (
                    <label className="cx-field">{template.key === 'lead.personal_note' ? 'Message' : 'Personal note (optional)'}
                      <textarea rows={3} value={emailInputs.message || ''} onChange={(e) => setEmailInputs({ ...emailInputs, message: e.target.value })} maxLength={4000} />
                    </label>
                  ) : null}
                  <FollowUpPicker value={followUp} onChange={setFollowUp} label="Next follow-up (optional)" />
                  {preview ? (
                    <div className="lx-email-preview">
                      <div><small>To</small><strong>{preview.to}</strong><small>Subject</small><strong>{preview.subject}</strong></div>
                      <iframe title="Email preview" sandbox="" srcDoc={preview.html} />
                    </div>
                  ) : null}
                  <div className="cx-form-actions">
                    <small className="lx-muted">Sent from the Hash sender. Replies come to {member?.email || 'you'}. Edit wording in Settings → System emails.</small>
                    <button type="button" className="cx-button" disabled={!emailKey || busy === 'preview'} onClick={loadPreview}>Preview</button>
                    <button type="button" className="cx-button primary" disabled={!lead.email || !emailKey || busy === 'email'} onClick={sendEmail}><Send size={14} /> {busy === 'email' ? 'Sending…' : 'Send email'}</button>
                  </div>
                </div>
              ) : null}

              {composer === 'reminder' ? (
                <form className="lx-form" onSubmit={(e) => { e.preventDefault(); void patch({ next_follow_up_at: followUp, follow_up_note: text }, 'Follow-up set.').then((ok) => { if (ok) { setFollowUp(''); setText(''); } }); }}>
                  <FollowUpPicker value={followUp || toIstInput(lead.next_follow_up_at)} onChange={setFollowUp} label="Follow up on" required />
                  <input className="cx-input" value={text} onChange={(e) => setText(e.target.value)} placeholder="What to do then (optional), e.g. confirm demo time" maxLength={1000} />
                  <div className="cx-form-actions">
                    {lead.next_follow_up_at ? <button type="button" className="cx-button ghost" onClick={() => void patch({ next_follow_up_at: null }, 'Follow-up cleared.')}><X size={14} /> Clear follow-up</button> : null}
                    <button className="cx-button primary" disabled={!followUp || busy === 'patch'}><AlarmClock size={14} /> Set follow-up</button>
                  </div>
                </form>
              ) : null}
            </section>
          ) : <Notice tone="info">Your role can view leads. Ask an owner or admin for Operations access to log calls and move stages.</Notice>}

          <section className="lx-panel">
            <h3>Timeline</h3>
            <Timeline lead={lead} owners={owners} />
          </section>
        </div>

        <aside className="lx-drawer-side">
          <section className="lx-panel">
            <h3>Pipeline</h3>
            <div className="lx-stage-steps" role="radiogroup" aria-label="Stage">
              {STAGES.map((s) => (
                <button key={s.id} type="button" role="radio" aria-checked={lead.stage === s.id} disabled={!canWrite || busy === 'patch'} title={s.hint}
                  className={classNames('lx-step', `lx-${s.tone}`, lead.stage === s.id && 'active')}
                  onClick={() => { if (s.id === 'lost') { setLostOpen(true); return; } setLostOpen(false); if (s.id !== lead.stage) void patch({ stage: s.id }, `Moved to ${s.label}.`); }}>
                  <i />{s.label}
                </button>
              ))}
            </div>
            {lostOpen ? (
              <div className="lx-lost">
                <strong>Why is this lead lost?</strong>
                <div className="lx-chip-row">{LOST_REASONS.map((r) => <button key={r} type="button" className={classNames('lx-chip', lostReason === r && 'active')} onClick={() => setLostReason(r)}>{r}</button>)}</div>
                <input className="cx-input" value={lostReason} onChange={(e) => setLostReason(e.target.value)} placeholder="Or type a reason" maxLength={200} />
                <div className="cx-form-actions">
                  <button type="button" className="cx-button ghost" onClick={() => setLostOpen(false)}>Cancel</button>
                  <button type="button" className="cx-button danger" disabled={!lostReason.trim() || busy === 'patch'} onClick={() => void patch({ stage: 'lost', lost_reason: lostReason.trim() }, 'Marked lost.').then((ok) => ok && setLostOpen(false))}>Mark lost</button>
                </div>
              </div>
            ) : null}
            {lead.stage === 'lost' && lead.lost_reason ? <p className="lx-lost-reason">Lost: {lead.lost_reason}</p> : null}
            {lead.converted_vendor_id ? (
              <button type="button" className="lx-converted" onClick={() => onOpenCafe(lead.converted_vendor_id!)}>
                <Store size={16} /><span><strong>{lead.converted_cafe_name || `Cafe #${lead.converted_vendor_id}`}</strong><small>Converted {lead.converted_at ? relativeTime(lead.converted_at) : ''} · open cafe</small></span><ArrowRight size={15} />
              </button>
            ) : isWon(lead.stage) && canWrite ? (
              <form className="lx-inline" onSubmit={(e) => { e.preventDefault(); void patch({ stage: lead.stage, vendor_id: Number(convertId) }, 'Cafe linked.'); }}>
                <input className="cx-input" inputMode="numeric" value={convertId} onChange={(e) => setConvertId(e.target.value.replace(/\D/g, ''))} placeholder="Link cafe ID" />
                <button className="cx-button" disabled={!convertId}>Link</button>
              </form>
            ) : null}

            {lead.stage === 'paid' ? <p className="lx-paid-note">{paidText(lead)}</p> : null}
            {isWon(lead.stage) ? <CafeTags stage={lead.stage === 'paid' ? 'paid' : 'onboarded'} usage={lead.usage} /> : null}

            <dl className="lx-dl compact">
              <div>
                <dt>Owner</dt>
                <dd>
                  <select className="cx-select small" value={ownerValue} disabled={!canWrite || busy === 'patch'} aria-label="Lead owner"
                    onChange={(e) => { const o = owners.find((x) => x.email === e.target.value); void patch({ owner_email: e.target.value, owner_name: o?.name || '' }, e.target.value ? `Assigned to ${o?.name || e.target.value}.` : 'Unassigned.'); }}>
                    <option value="">Unassigned</option>
                    {!ownerKnown && ownerValue ? <option value={ownerValue}>{lead.owner_name || ownerValue}</option> : null}
                    {owners.map((o) => <option key={o.id} value={o.email}>{o.name}</option>)}
                  </select>
                  {canWrite && member?.email && ownerValue !== member.email ? <button type="button" className="cx-link" onClick={() => void patch({ assign_to_me: true }, 'Assigned to you.')}>Assign to me</button> : null}
                </dd>
              </div>
              <div><dt>Follow-up</dt><dd><FollowUpBadge at={closed ? null : lead.next_follow_up_at} /></dd></div>
              <div>
                <dt>Priority</dt>
                <dd>
                  <div className="lx-priority" role="radiogroup" aria-label="Priority">
                    {(['low', 'normal', 'high'] as Priority[]).map((p) => (
                      <button key={p} type="button" role="radio" aria-checked={lead.priority === p} disabled={!canWrite} className={classNames(lead.priority === p && 'active', p)} onClick={() => p !== lead.priority && void patch({ priority: p }, `Priority ${p}.`)}>{p}</button>
                    ))}
                  </div>
                </dd>
              </div>
              <div><dt>Lead score</dt><dd><span className="lx-score"><b><i style={{ width: `${lead.score}%` }} /></b>{lead.score}</span></dd></div>
            </dl>
          </section>

          <section className="lx-panel">
            <h3>Contact</h3>
            <dl className="lx-dl compact contact">
              <div><dt>Phone</dt><dd>{lead.phone ? <><a href={telHref(lead.phone)}>{formatPhone(lead.phone)}</a><CopyButton value={formatPhone(lead.phone)} label="phone" /><a className="lx-icon" href={waHref(lead.phone)} target="_blank" rel="noreferrer" aria-label="WhatsApp chat"><MessageCircle size={14} /></a></> : '—'}</dd></div>
              <div><dt>Email</dt><dd>{lead.email ? <><a href={`mailto:${lead.email}`}>{lead.email}</a><CopyButton value={lead.email} label="email" /></> : '—'}{lead.email_verified ? <Pill tone="good">Verified</Pill> : null}</dd></div>
              <div><dt>Cafe</dt><dd>{lead.cafe_name || '—'}</dd></div>
              <div><dt>City</dt><dd>{lead.city || '—'}</dd></div>
            </dl>
          </section>

          <section className="lx-panel">
            <h3>Form progress <small>{progress.reached}/{progress.total}</small></h3>
            <ol className="lx-form-steps">
              {(lead.form_steps?.length ? lead.form_steps : FORM_STEPS).map((step, index) => {
                const done = lead.status === 'submitted' || index < lead.max_step_reached;
                const current = !done && index === lead.max_step_reached;
                return <li key={step} className={classNames(done && 'done', current && 'current')}><i>{done ? <Check size={11} /> : index + 1}</i>{step}{current ? <small>stopped here</small> : null}</li>;
              })}
            </ol>
            <small className="lx-muted">Last form activity {relativeTime(lead.updated_at)}</small>
          </section>

          <section className="lx-panel">
            <h3>Details</h3>
            <FieldRows fields={lead.fields} />
          </section>

          <section className="lx-panel">
            <h3>Source</h3>
            <dl className="lx-dl compact">
              <div><dt>Source</dt><dd>{lead.utm_source || 'Direct'}</dd></div>
              {lead.utm_medium ? <div><dt>Medium</dt><dd>{lead.utm_medium}</dd></div> : null}
              {lead.utm_campaign ? <div><dt>Campaign</dt><dd>{lead.utm_campaign}</dd></div> : null}
              {lead.referrer ? <div><dt>Referrer</dt><dd className="lx-break">{lead.referrer}</dd></div> : null}
              <div><dt>Started</dt><dd>{formatDate(lead.created_at, true)}</dd></div>
            </dl>
            <a className="cx-link" href="https://onboard.hashforgamers.com" target="_blank" rel="noreferrer">Open onboarding form <ExternalLink size={12} /></a>
          </section>
        </aside>
      </div>
    </Drawer>
  );
}

export function FollowUpPicker({ value, onChange, label, required }: { value: string; onChange: (value: string) => void; label: string; required?: boolean }) {
  return (
    <div className="lx-followup-picker">
      <label className="cx-field">{label}<input type="datetime-local" value={value} required={required} onChange={(e) => onChange(e.target.value)} /></label>
      <div className="lx-chip-row tight">
        {FOLLOW_UP_PRESETS.map((p) => <button key={p.label} type="button" className="lx-chip" onClick={() => onChange(p.value())}>{p.label}</button>)}
      </div>
    </div>
  );
}
