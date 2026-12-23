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
  pending?: { kind?: 'date' | 'price'; date: string; approve_by: string | null; link: string | null; amount_paise?: number } | null;
  discount?: { ready: boolean; current: SalesDiscount | null; history: SalesDiscount[]; autopay_waiting?: boolean };
};

export type SalesDiscount = {
  id: string; kind: 'percent' | 'fixed'; label: string; package_code: string | null; billing_cycle: string | null;
  payments: number | null; used_payments: number; payments_left: number | null;
  reason: string; created_by: string; created_at: string; ended_by: string | null; ended_at: string | null;
};

export type DiscountForm = { kind: 'percent' | 'fixed'; value: string; plan: string; cycle: string; payments: string; reason: string };
type Prices = { code: string; name: string; monthly: number; quarterly: number; yearly: number };

const IST = 'Asia/Kolkata';
const METHODS: Record<string, string> = { upi: 'UPI AutoPay', card: 'card', emandate: 'bank mandate', nach: 'bank mandate' };

export const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: paise % 100 ? 2 : 0 })}`;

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

const payments = (count: number) => `${count} payment${count === 1 ? '' : 's'}`;

export function discountScope(d: SalesDiscount, planName: (code: string) => string) {
  return [d.package_code ? planName(d.package_code) : 'Every plan', d.billing_cycle ? `${d.billing_cycle} billing` : ''].filter(Boolean).join(', ');
}

export function discountLeft(d: SalesDiscount) {
  return d.payments === null || d.payments_left === null ? 'until you remove it' : `${d.payments_left} of ${payments(d.payments)} left`;
}

/** What the discount means in rupees, or what is missing. */
export function discountPreview(form: DiscountForm, plans: Prices[]): { ok: boolean; text: string } {
  const value = Number(form.value);
  if (!form.value.trim() || !Number.isFinite(value)) return { ok: false, text: '' };
  if (form.kind === 'percent' && (value < 1 || value > 95)) return { ok: false, text: 'The discount must be from 1% to 95%.' };
  if (form.kind === 'fixed' && value < 1) return { ok: false, text: 'Enter a price of at least ₹1.' };
  const length = form.payments ? ` for ${payments(Number(form.payments))}, then the regular price` : ' until you remove the discount';
  const plan = plans.find((p) => p.code === form.plan);
  if (form.kind === 'percent' && !plan) return { ok: true, text: `${value}% off whichever plan the cafe picks${length}.` };
  if (!plan) return { ok: false, text: 'Choose a plan.' };
  if (form.kind === 'fixed' && !form.cycle) return { ok: false, text: 'Choose a billing period.' };
  const cycle = (form.cycle || 'monthly') as 'monthly' | 'quarterly' | 'yearly';
  const full = plan[cycle];
  const price = form.kind === 'fixed' ? value : Math.round(full * (100 - value)) / 100;
  if (price >= full) return { ok: false, text: `The price must be lower than the regular ${rupees(full * 100)}.` };
  return { ok: true, text: `${plan.name} ${cycle}: ${rupees(Math.round(price * 100))} instead of ${rupees(full * 100)}${length}.` };
}

export function approvalMessage(s: ChargeSchedule, cafe: string) {
  if (!s.pending?.link) return '';
  const amount = rupees(s.pending.amount_paise ?? s.amount_paise);
  return (s.pending.kind === 'price' ? `Hi ${cafe}, your new Hash subscription price of ${amount} is ready and starts on ${dayLabel(s.pending.date)}. `
    : `Hi ${cafe}, your next Hash subscription payment of ${amount} is moving to ${dayLabel(s.pending.date)}. `)
    + `Please approve it here before ${timeLabel(s.pending.approve_by)}: ${s.pending.link}`;
}
