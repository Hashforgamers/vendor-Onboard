// Types and helpers for super admin > Cafes > Win-back (cafes that left the Hash app).
// Backend: hfg-onboard services/cafe_winback.py (/api/admin/winback*).

import { PaidInfo, firstName, formatPhone } from './leads-shared';

export type WStage = 'identified' | 'contacted' | 'interested' | 'reverifying' | 'offer_sent' | 'reactivated' | 'paid' | 'not_interested';
export type LeftReason = 'plan_ended' | 'no_plan' | 'no_hours' | 'suspended' | 'inactive' | 'live';
export type Priority = 'low' | 'normal' | 'high';

export type Offer = {
  package_code: string; plan_name: string; price: number; period_days: number; valid_days: number;
  list_price?: number | null; note?: string; expires_at?: string; sent_to?: string;
};

export type WinbackCafe = PaidInfo & {
  vendor_id: number;
  cafe_name: string;
  owner_name?: string | null;
  email?: string | null;
  phone?: string | null;
  city?: string | null;
  timing_id?: number | null;
  registered_at?: string | null;
  cafe_status: string;
  status_updated_at?: string | null;
  plan_status?: string | null;
  plan_amount?: number | null;
  plan_ends_at?: string | null;
  plan_code?: string | null;
  plan_name?: string | null;
  live_in_app: boolean;
  docs_total: number;
  docs_verified: number;
  docs_unrecorded: number;
  docs_rejected: number;
  tracked: boolean;
  stage: WStage;
  stage_label?: string;
  churn_reason?: string | null;
  churn_note?: string | null;
  lost_reason?: string | null;
  owner_email?: string | null;
  assignee_name?: string | null;
  next_follow_up_at?: string | null;
  priority: Priority;
  offer?: Offer | null;
  offer_sent_at?: string | null;
  offer_claimed_at?: string | null;
  docs_requested_at?: string | null;
  reactivated_at?: string | null;
  stage_changed_at?: string | null;
  last_activity_at?: string | null;
  left_reason: LeftReason;
  left_reason_label?: string;
  churned_at?: string | null;
  churned_days?: number | null;
  hidden_again?: boolean;
  score: number;
  temperature: 'hot' | 'warm' | 'cold';
};

export type WActivity = {
  id: number;
  type: 'note' | 'call' | 'whatsapp' | 'email' | 'stage_change' | 'reminder' | 'assignment' | 'offer' | 'documents' | 'system';
  body: string;
  outcome?: string | null;
  meta?: Record<string, unknown> | null;
  created_by?: string | null;
  created_at: string;
};

export type WDocument = { id: number; document_type: string; status: string; uploaded_at?: string | null; reviewed_by?: string | null; reviewed_at?: string | null };
export type Readiness = { key: string; label: string; ok: boolean; detail: string };

export type WinbackDetail = WinbackCafe & {
  notes?: string | null;
  activities: WActivity[];
  documents: WDocument[];
  readiness: Readiness[];
};

export type WinbackList = {
  cafes: WinbackCafe[];
  total: number;
  page: number;
  per_page: number;
  pages: number;
  stage_counts: Record<WStage, number>;
  due_counts: { overdue: number; today: number; upcoming: number };
};

export type WinbackStats = {
  kpis: {
    total: number; open: number; untouched: number; working: number; reactivated: number; not_interested: number; unassigned: number;
    follow_ups_due: number; overdue: number; offers_sent: number; offers_claimed: number; reactivated_this_month: number;
    reactivated_last_month: number; docs_unreviewed: number; recovered_amount: number; lost_amount: number;
    paid?: number; paid_this_month?: number; paid_rate?: number; win_back_rate: number; contact_rate: number; offer_claim_rate: number; median_days_to_win: number | null;
  };
  by_stage: Array<{ stage: WStage; label: string; count: number }>;
  by_left_reason: Array<{ reason: LeftReason; label: string; total: number; reactivated: number }>;
  by_churn_reason: Array<{ reason: string; total: number; reactivated: number }>;
  by_owner: Array<{ owner_email: string; owner_name?: string | null; open: number; reactivated: number; paid?: number; due: number }>;
  trend: Array<{ week: string; touched: number; reactivated: number }>;
  churn_reasons: string[];
};

export type WTemplate = { key: string; name: string; description: string; subject: string; customized: boolean; inputs: string[]; action: boolean };

export const W_STAGES: Array<{ id: WStage; label: string; tone: string; hint: string }> = [
  { id: 'identified', label: 'Identified', tone: 'accent', hint: 'Left the app. Nobody has reached out yet.' },
  { id: 'contacted', label: 'Contacted', tone: 'info', hint: 'Reached by call, WhatsApp or email. Moves here on the first touch.' },
  { id: 'interested', label: 'Interested', tone: 'teal', hint: 'Open to coming back. Their documents now show in Verification.' },
  { id: 'reverifying', label: 'Re-verifying docs', tone: 'warn', hint: 'Fresh documents asked for, or sent back for a proper review.' },
  { id: 'offer_sent', label: 'Offer sent', tone: 'violet', hint: 'Claim link emailed. Claiming starts the plan; Reactivated happens by itself once live.' },
  { id: 'reactivated', label: 'Reactivated', tone: 'good', hint: 'Live in the app again. Has not paid for a plan yet.' },
  { id: 'paid', label: 'Paid again', tone: 'paid', hint: 'Paid for a plan after coming back. Moves here by itself on an online payment.' },
  { id: 'not_interested', label: 'Not interested', tone: 'bad', hint: 'Not coming back for now.' },
];
/** Stages where the cafe's documents are held back from the Verification queue. */
export const W_PARKED: WStage[] = ['identified', 'contacted', 'not_interested'];
export const W_OPEN: WStage[] = ['identified', 'contacted', 'interested', 'reverifying', 'offer_sent'];
/** Cafes that came back. A paying cafe still counts as won back in every number. */
export const isBack = (stage: WStage) => stage === 'reactivated' || stage === 'paid';
export const isWClosed = (stage: WStage) => isBack(stage) || stage === 'not_interested';
export const wStageMeta = (stage: WStage) => W_STAGES.find((s) => s.id === stage) || W_STAGES[0];

export const LEFT_LABELS: Record<LeftReason, string> = {
  plan_ended: 'Plan ended', no_plan: 'Never took a plan', no_hours: 'No opening hours', suspended: 'Suspended', inactive: 'Inactive', live: 'Live again',
};

export const DEFAULT_CHURN_REASONS = [
  'Too expensive', 'Few bookings from the app', 'Product was not ready', 'Support was slow', 'Using other software',
  'Cafe closed or sold', 'Wrong or incomplete documents', 'Did not understand the value', 'No reason given',
];
export const NOT_INTERESTED_REASONS = ['Cafe closed', 'Happy with other software', 'Too expensive', 'No response after 3 tries', 'Will reconsider later'];

export const DOC_LABELS: Record<string, string> = {
  business_registration: 'Business registration', owner_identification_proof: 'Owner ID proof',
  tax_identification_number: 'Tax ID (GST / PAN)', bank_acc_details: 'Bank account details',
};
export const docLabel = (type: string) => DOC_LABELS[type] || type.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

export const rupees = (value?: number | null) => (value ? `₹${Math.round(value).toLocaleString('en-IN')}` : '₹0');

export function leftText(cafe: Pick<WinbackCafe, 'left_reason' | 'churned_days' | 'plan_name'>) {
  const days = cafe.churned_days;
  if (cafe.left_reason === 'plan_ended') return `${cafe.plan_name || 'Plan'} ended ${days !== null && days !== undefined ? `${days}d ago` : ''}`.trim();
  if (cafe.left_reason === 'suspended' || cafe.left_reason === 'inactive') return `${LEFT_LABELS[cafe.left_reason]}${days ? ` ${days}d ago` : ''}`;
  return LEFT_LABELS[cafe.left_reason] || cafe.left_reason;
}

export function docsText(cafe: Pick<WinbackCafe, 'docs_total' | 'docs_verified' | 'docs_unrecorded' | 'docs_rejected'>) {
  if (!cafe.docs_total) return 'No documents';
  if (cafe.docs_unrecorded) return `${cafe.docs_verified}/4 approved, ${cafe.docs_unrecorded} unchecked`;
  if (cafe.docs_rejected) return `${cafe.docs_rejected} re-upload asked`;
  return `${cafe.docs_verified}/4 approved`;
}

export function whatsappWinback(cafe: WinbackCafe, sender: string) {
  const name = firstName(cafe.owner_name);
  const name_cafe = cafe.cafe_name || 'your cafe';
  const me = sender ? `${sender} from Hash For Gamers` : 'the Hash For Gamers team';
  return [
    { id: 'hello', label: 'We miss you', text: `Hi ${name}, this is ${me}. When ${name_cafe} was with us Hash was still young. We have rebuilt a lot since: online bookings, PC timers, pay at cafe and daily payouts. Can I call you for 10 minutes this week?` },
    { id: 'why', label: 'Why did you leave?', text: `Hi ${name}, this is ${me}. I am trying to understand why ${name_cafe} stopped using Hash, so we can fix it. What was the main reason? Your honest answer helps a lot.` },
    { id: 'offer', label: 'Offer', text: `Hi ${name}, this is ${me}. We would love to have ${name_cafe} back, so I have a special comeback price for you. I have emailed you the details, it takes one tap to claim.` },
    { id: 'docs', label: 'Documents', text: `Hi ${name}, to switch ${name_cafe} live on Hash again we need fresh copies of a few documents. You can upload them from your dashboard in Settings > Documents, or send them here.` },
    { id: 'missed', label: 'Missed call', text: `Hi ${name}, this is ${me}. I just tried calling you about bringing ${name_cafe} back on Hash. When is a good time to talk?` },
    { id: 'blank', label: 'Blank', text: `Hi ${name}, ` },
  ];
}

export const cafeContact = (cafe: WinbackCafe) =>
  [cafe.cafe_name, cafe.owner_name, cafe.city, formatPhone(cafe.phone), cafe.email].filter(Boolean).join('\n');
