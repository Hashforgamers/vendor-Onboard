/** A cafe's next subscription charge: types and wording for the Plan tab and the All cafes list. */

export type NextCharge = { mode: 'autopay' | 'manual' | 'free'; date: string | null; amount_paise: number };

export type ChargeSchedule = {
  mode: 'autopay' | 'manual' | 'free' | 'none';
  next_date: string | null;
  amount_paise: number;
  plan_name?: string | null;
  billing_cycle?: string | null;
  payment_method?: string | null;
  autopay_status?: string | null;
  paid_through?: string | null;
  access_until?: string | null;
  plan_notice?: { can_keep: boolean; kept: boolean } | null;
  pending?: { date: string; approve_by: string | null; link: string | null } | null;
};

const IST = 'Asia/Kolkata';
const METHODS: Record<string, string> = { upi: 'UPI AutoPay', card: 'card', emandate: 'bank mandate', nach: 'bank mandate' };

export const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: paise % 100 ? 2 : 0 })}`;

/** The backend stores UTC. A cafe's date is always the one in India. */
export function istDay(value?: string | null) {
  const time = value ? new Date(value) : null;
  if (!time || Number.isNaN(time.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: IST, year: 'numeric', month: '2-digit', day: '2-digit' }).format(time);
}

export function dayLabel(value?: string | null) {
  const time = value ? new Date(value) : null;
  if (!time || Number.isNaN(time.getTime())) return '-';
  return new Intl.DateTimeFormat('en-IN', { timeZone: IST, day: 'numeric', month: 'short', year: 'numeric' }).format(time);
}

export function timeLabel(value?: string | null) {
  const time = value ? new Date(value) : null;
  if (!time || Number.isNaN(time.getTime())) return '-';
  return new Intl.DateTimeFormat('en-IN', { timeZone: IST, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }).format(time);
}

/** Line under the plan name in the All cafes list. */
export function chargeLine(charge: NextCharge) {
  if (charge.mode === 'autopay') return `${rupees(charge.amount_paise)} auto on ${dayLabel(charge.date)}`;
  if (charge.mode === 'manual') return `${rupees(charge.amount_paise)} due ${dayLabel(charge.date)}`;
  return `Free until ${dayLabel(charge.date)}`;
}

export function scheduleTitle(s: ChargeSchedule) {
  if (s.mode === 'autopay') return 'Next deduction';
  if (s.mode === 'manual') return 'Next payment due';
  return 'Free plan ends';
}

export function scheduleNote(s: ChargeSchedule) {
  const method = METHODS[s.payment_method || ''];
  if (s.mode === 'autopay') {
    if (s.autopay_status === 'pending') return 'The last automatic deduction failed. Razorpay is retrying it.';
    return `${rupees(s.amount_paise)} is deducted automatically${method ? ` by ${method}` : ''}.`;
  }
  if (s.mode === 'manual') return `Autopay is off, so nothing is deducted by itself. The cafe pays ${rupees(s.amount_paise)} by this date to continue.`;
  return 'Nothing is charged on this plan.';
}

/** What happens when the date moves, before the admin confirms it. Empty when nothing changes. */
export function changeEffect(s: ChargeSchedule, day: string) {
  const current = istDay(s.next_date);
  if (!day || day === current) return '';
  if (s.mode === 'autopay') return 'Razorpay needs the cafe to approve this. You get a link to send them, and the current date stays until they approve.';
  const paid = Math.round((Date.parse(day) - Date.parse(current)) / 86400000);
  const days = `${Math.abs(paid)} day${Math.abs(paid) === 1 ? '' : 's'}`;
  return paid > 0 ? `Applies now. The cafe gets ${days} more on its plan without paying.` : `Applies now. The cafe loses ${days} it already has.`;
}

export function approvalMessage(s: ChargeSchedule, cafe: string) {
  if (!s.pending?.link) return '';
  return `Hi ${cafe}, your next Hash subscription payment of ${rupees(s.amount_paise)} is moving to ${dayLabel(s.pending.date)}. `
    + `Please approve it here before ${timeLabel(s.pending.approve_by)}: ${s.pending.link}`;
}
