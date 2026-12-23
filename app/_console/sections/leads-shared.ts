// Types and helpers for super admin > Onboarding leads (the conversion pipeline).
// Backend: hfg-onboard services/lead_pipeline.py (/api/admin/onboarding-leads*).

export type Stage = 'new' | 'contacted' | 'qualified' | 'demo_scheduled' | 'onboarding' | 'converted' | 'paid' | 'lost';
export type Priority = 'low' | 'normal' | 'high';
export type Temperature = 'hot' | 'warm' | 'cold';

/** How a cafe that is already on Hash is doing (hfg-onboard services/plan_payments.py). */
export type CafeUsage = { bookings_7d: number; last_used_on: string | null; team_plan_amount: number | null };
export type PaidInfo = { paid_at?: string | null; paid_amount?: number | null; paid_source?: 'online' | 'manual' | null; usage?: CafeUsage | null };

export type Lead = PaidInfo & {
  id: number;
  lead_session_id: string;
  contact_name?: string | null;
  email?: string | null;
  phone?: string | null;
  cafe_name?: string | null;
  city?: string | null;
  last_step_index: number;
  last_step_name?: string | null;
  max_step_reached: number;
  total_steps: number;
  status: string;
  utm_source?: string | null;
  utm_medium?: string | null;
  utm_campaign?: string | null;
  referrer?: string | null;
  vendor_id?: number | null;
  contacted_at?: string | null;
  submitted_at?: string | null;
  created_at: string;
  updated_at: string;
  stage: Stage;
  stage_label?: string;
  lost_reason?: string | null;
  owner_email?: string | null;
  owner_name?: string | null;
  next_follow_up_at?: string | null;
  priority: Priority;
  converted_vendor_id?: number | null;
  converted_at?: string | null;
  stage_changed_at?: string | null;
  last_activity_at?: string | null;
  email_verified?: boolean;
  converted_cafe_name?: string | null;
  score: number;
  temperature: Temperature;
};

export type Activity = {
  id: number;
  type: 'note' | 'call' | 'whatsapp' | 'email' | 'stage_change' | 'reminder' | 'assignment' | 'system';
  body: string;
  outcome?: string | null;
  meta?: Record<string, unknown> | null;
  created_by?: string | null;
  created_at: string;
};

export type LeadDetail = Lead & {
  fields?: Record<string, unknown> | null;
  notes?: string | null;
  user_agent?: string | null;
  activities: Activity[];
  form_steps?: string[];
};

export type LeadList = {
  leads: Lead[];
  total: number;
  page: number;
  per_page: number;
  pages: number;
  stage_counts: Record<Stage, number>;
  due_counts: { overdue: number; today: number; upcoming: number };
};

export type LeadStats = {
  kpis: {
    total: number; open: number; converted: number; lost: number; unassigned: number;
    new_this_week: number; new_last_week: number; follow_ups_due: number; overdue: number;
    converted_this_month: number; converted_last_month: number;
    paid?: number; paid_this_month?: number; paid_last_month?: number; paid_rate?: number;
    conversion_rate: number; median_days_to_convert: number | null;
  };
  by_stage: Array<{ stage: Stage; label: string; count: number }>;
  by_step: Array<{ step: number; label: string; reached: number; dropped: number }>;
  by_source: Array<{ source: string; total: number; converted: number; paid?: number; rate: number }>;
  by_owner: Array<{ owner_email: string; owner_name?: string | null; open: number; converted: number; paid?: number; due: number }>;
  trend: Array<{ week: string; new: number; converted: number }>;
};

export type Owner = { id: number; name: string; email: string; role?: string };
export type EmailTemplate = { key: string; name: string; description: string; subject: string; customized: boolean; inputs: string[] };

export const STAGES: Array<{ id: Stage; label: string; tone: string; hint: string }> = [
  { id: 'new', label: 'New', tone: 'accent', hint: 'Filled some of the form, not contacted yet' },
  { id: 'contacted', label: 'Contacted', tone: 'info', hint: 'We reached them by call, WhatsApp or email' },
  { id: 'qualified', label: 'Qualified', tone: 'teal', hint: 'Real gaming cafe, interested' },
  { id: 'demo_scheduled', label: 'Demo scheduled', tone: 'warn', hint: 'Demo booked' },
  { id: 'onboarding', label: 'Onboarding', tone: 'violet', hint: 'Finishing the form or documents' },
  { id: 'converted', label: 'Converted', tone: 'good', hint: 'Onboarded: the cafe is on Hash. Has not paid for a plan yet.' },
  { id: 'paid', label: 'First plan paid', tone: 'paid', hint: 'Paid for the first plan. Moves here by itself on an online payment.' },
  { id: 'lost', label: 'Lost', tone: 'bad', hint: 'Not going ahead' },
];
export const OPEN_STAGES: Stage[] = ['new', 'contacted', 'qualified', 'demo_scheduled', 'onboarding'];
/** Onboarded leads. A paid cafe still counts as converted in every number. */
export const isWon = (stage: Stage) => stage === 'converted' || stage === 'paid';
export const isClosed = (stage: Stage) => isWon(stage) || stage === 'lost';
export const stageMeta = (stage: Stage) => STAGES.find((item) => item.id === stage) || STAGES[0];

// Same labels as hfg-onboard services/lead_pipeline.py FORM_STEPS (3-step form + submitted).
export const FORM_STEPS = ['Verify email', 'Find your cafe', 'Consoles & hours', 'Submit'];
export const LOST_REASONS = ['Not interested', 'Too expensive', 'Chose another software', 'No response', 'Not a gaming cafe', 'Duplicate lead', 'Opening later'];

export const CALL_OUTCOMES = [
  { id: 'connected', label: 'Connected' },
  { id: 'no_answer', label: 'No answer' },
  { id: 'busy', label: 'Busy' },
  { id: 'call_back', label: 'Asked to call back' },
  { id: 'wrong_number', label: 'Wrong number' },
];
export const WHATSAPP_OUTCOMES = [
  { id: 'sent', label: 'Sent' },
  { id: 'replied', label: 'Replied' },
  { id: 'no_reply', label: 'No reply' },
];
export const OUTCOME_LABELS: Record<string, string> = Object.fromEntries(
  [...CALL_OUTCOMES, ...WHATSAPP_OUTCOMES, { id: 'bounced', label: 'Bounced' }, { id: 'failed', label: 'Failed' }, { id: 'set', label: 'Set' }, { id: 'cleared', label: 'Cleared' }]
    .map((o) => [o.id, o.label]),
);

export const json = (body: unknown, method = 'POST'): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/* ---------- contact links ---------- */

/** Digits for an Indian mobile with country code (10 digits get +91). */
export function phoneE164(phone?: string | null) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  return digits;
}

export function formatPhone(phone?: string | null) {
  const full = phoneE164(phone);
  if (full.length === 12 && full.startsWith('91')) return `+91 ${full.slice(2, 7)} ${full.slice(7)}`;
  return phone || '';
}

export const telHref = (phone?: string | null) => (phoneE164(phone) ? `tel:+${phoneE164(phone)}` : '');
export const waHref = (phone?: string | null, message = '') =>
  phoneE164(phone) ? `https://wa.me/${phoneE164(phone)}${message ? `?text=${encodeURIComponent(message)}` : ''}` : '';

export const firstName = (name?: string | null) => (name || '').trim().split(/\s+/)[0] || 'there';
export const leadName = (lead: Pick<Lead, 'contact_name' | 'email' | 'phone'>) => lead.contact_name || lead.email || formatPhone(lead.phone) || 'Unnamed lead';
export const ONBOARDING_URL = 'https://onboard.hashforgamers.com/?utm_source=hash_team&utm_medium=whatsapp&utm_campaign=lead_follow_up';

export function whatsappTemplates(lead: Lead, sender: string) {
  const name = firstName(lead.contact_name);
  const cafe = lead.cafe_name || 'your cafe';
  const me = sender ? `${sender} from Hash For Gamers` : 'the Hash For Gamers team';
  return [
    { id: 'finish', label: 'Finish setup', text: `Hi ${name}, this is ${me}. You started setting up ${cafe} on Hash. It takes about 2 minutes to finish: ${ONBOARDING_URL}\nCan I help with anything?` },
    { id: 'missed', label: 'Missed call', text: `Hi ${name}, this is ${me}. I just tried calling you about getting ${cafe} live on Hash. When is a good time to talk?` },
    { id: 'demo', label: 'Demo', text: `Hi ${name}, this is ${me}. Can I show you a 15 minute demo of Hash for ${cafe}: bookings, PC timers and daily payouts? Which time works for you?` },
    { id: 'docs', label: 'Documents', text: `Hi ${name}, ${cafe} is almost ready on Hash. Please upload your documents from your dashboard (My Account > Verified Documents), or send them here and we will add them for you.` },
    { id: 'blank', label: 'Blank', text: `Hi ${name}, ` },
  ];
}

/* ---------- time ---------- */

const IST = 'Asia/Kolkata';

export function dueState(at?: string | null): 'overdue' | 'today' | 'upcoming' | null {
  if (!at) return null;
  const time = new Date(at).getTime();
  if (Number.isNaN(time)) return null;
  if (time < Date.now()) return 'overdue';
  const day = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: IST }).format(d);
  return day(new Date(time)) === day(new Date()) ? 'today' : 'upcoming';
}

export function shortDateTime(value?: string | null) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: IST }).format(new Date());
  const tomorrow = new Intl.DateTimeFormat('en-CA', { timeZone: IST }).format(new Date(Date.now() + 86_400_000));
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: IST }).format(date);
  const time = date.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: IST });
  if (day === today) return `Today ${time}`;
  if (day === tomorrow) return `Tomorrow ${time}`;
  return `${date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: IST })}, ${time}`;
}

/** "YYYY-MM-DDTHH:mm" in India time, for <input type="datetime-local"> (sent back without an offset = IST). */
export function toIstInput(value?: string | null) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: IST, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

/** India-time input value for N days from today at a fixed hour. */
export function istAt(days: number, hour: number) {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: IST }).format(new Date(Date.now() + days * 86_400_000));
  return `${day}T${String(hour).padStart(2, '0')}:00`;
}

export const FOLLOW_UP_PRESETS = [
  { label: 'In 2 hours', value: () => toIstInput(new Date(Date.now() + 2 * 3_600_000).toISOString()) },
  { label: 'Tomorrow 11 AM', value: () => istAt(1, 11) },
  { label: 'In 3 days', value: () => istAt(3, 11) },
  { label: 'Next week', value: () => istAt(7, 11) },
];

/* ---------- paid and using ---------- */

const inr = (value: number) => `₹${Math.round(value).toLocaleString('en-IN')}`;
const shortDay = (value: string) => new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: IST });

/** "Paid ₹1,499 on 12 Dec", or "Marked paid on 12 Dec" when the team moved it by hand. */
export function paidText(item: PaidInfo) {
  if (!item.paid_at) return 'Paid';
  return item.paid_source === 'online' && item.paid_amount ? `Paid ${inr(item.paid_amount)} on ${shortDay(item.paid_at)}` : `Marked paid on ${shortDay(item.paid_at)}`;
}

/** Whether the cafe is really using Hash, from its bookings. */
export function usageText(usage?: CafeUsage | null): { text: string; tone: 'good' | 'warn' } | null {
  if (!usage) return null;
  if (usage.bookings_7d) return { text: `Using · ${usage.bookings_7d} booking${usage.bookings_7d === 1 ? '' : 's'} in 7 days`, tone: 'good' };
  return { text: usage.last_used_on ? `Not used since ${shortDay(usage.last_used_on)}` : 'No bookings yet', tone: 'warn' };
}

/** A priced plan the team set in super admin: the cafe may have paid offline, which we cannot see. */
export const teamPlanText = (usage?: CafeUsage | null) => (usage?.team_plan_amount ? `${inr(usage.team_plan_amount)} plan set by team` : '');
export const TEAM_PLAN_HINT = 'No online payment found. If the cafe paid by cash or bank transfer, move it to the paid stage by hand.';

export function percent(value: number, digits = 0) {
  return `${(value * 100).toFixed(digits)}%`;
}

export function stepProgress(lead: Pick<Lead, 'max_step_reached' | 'total_steps' | 'status'>) {
  const total = Math.max(1, lead.total_steps || FORM_STEPS.length);
  const reached = lead.status === 'submitted' ? total : Math.min(total, (lead.max_step_reached || 0) + 1);
  return { reached, total, label: lead.status === 'submitted' ? 'Submitted' : FORM_STEPS[lead.max_step_reached] || `Step ${reached}` };
}
