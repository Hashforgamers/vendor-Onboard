import type { PlanModel } from '../lib';

export const PLAN_FEATURE_LABELS: Record<string, string> = {
  kiosk: 'PC kiosk', pricing: 'Console pricing', food: 'Extra Services', analytics: 'Reports & analytics',
  passes: 'Pass management', cafe_wallet: 'Cafe wallet', staff: 'Staff management', tournaments: 'Tournaments',
  insights: 'Owner analytics & growth coach', marketing: 'Instagram & Meta ads',
};
export const PLAN_FEATURES = Object.keys(PLAN_FEATURE_LABELS);

/** One answer to "who can buy this?", stored by the backend as two flags. */
export type Availability = 'sale' | 'existing' | 'hidden';

export function availabilityOf(plan: Pick<PlanModel, 'enabled' | 'legacy'>): Availability {
  if (!plan.enabled) return 'hidden';
  return plan.legacy ? 'existing' : 'sale';
}

/** Hiding keeps the legacy flag, so nothing is forgotten about a plan that is only switched off. */
export function withAvailability(plan: PlanModel, value: Availability): PlanModel {
  if (value === 'hidden') return { ...plan, enabled: false };
  return { ...plan, enabled: true, legacy: value === 'existing' };
}

export const orderOf = (plan: PlanModel) => plan.sort_order || 100;

export function groupPlans(plans: PlanModel[]): Record<Availability, PlanModel[]> {
  const groups: Record<Availability, PlanModel[]> = { sale: [], existing: [], hidden: [] };
  for (const plan of [...plans].sort((a, b) => orderOf(a) - orderOf(b) || a.monthly - b.monthly)) groups[availabilityOf(plan)].push(plan);
  return groups;
}

/** The internal code comes from the name; a number is added when it is taken. */
export function planCode(name: string, taken: string[]) {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 28).replace(/_+$/, '') || 'plan';
  let code = base;
  for (let n = 2; taken.includes(code); n++) code = `${base}_${n}`;
  return code;
}

export function newPlan(plans: PlanModel[]): PlanModel {
  const last = Math.max(0, ...groupPlans(plans).sale.map(orderOf));
  return {
    code: '', name: '', enabled: false, legacy: false, popular: false, shared_stations: true, tagline: '',
    pc_limit: 0, monthly: 0, quarterly: 0, yearly: 0, extra_pc_monthly: 0, whatsapp_messages: 0,
    features: [], entitlements: ['kiosk', 'pricing'], sort_order: Math.min(1000, last + 10),
  };
}

/** Same rules as the dashboard service, so mistakes show before saving. Empty when the plan can be saved. */
export function planProblem(plan: PlanModel) {
  if (!plan.name.trim()) return 'Give the plan a name.';
  if (plan.name.trim().length > 64) return 'Keep the name under 64 characters.';
  if (!Number.isInteger(plan.pc_limit) || plan.pc_limit < 0 || plan.pc_limit > 10000) return 'The number of stations must be a whole number up to 10,000.';
  if ([plan.monthly, plan.quarterly, plan.yearly, plan.extra_pc_monthly || 0].some((price) => !Number.isFinite(price) || price < 0)) return 'Prices cannot be negative.';
  if (plan.monthly > 0 && plan.quarterly > plan.monthly * 3) return 'The 3 month price is more than paying monthly.';
  if (plan.monthly > 0 && plan.yearly > plan.monthly * 12) return 'The yearly price is more than paying monthly.';
  // The dashboard charges exactly what is stored, so an empty period price would be a free subscription.
  if (plan.enabled && plan.monthly > 0 && !plan.quarterly) return 'Set the 3 month price. Left empty, cafes would get 3 months free.';
  if (plan.enabled && plan.monthly > 0 && !plan.yearly) return 'Set the yearly price. Left empty, cafes would get a year free.';
  const messages = plan.whatsapp_messages ?? 0;
  if (!Number.isInteger(messages) || messages < 0 || messages > 100000) return 'WhatsApp messages must be a whole number up to 100,000.';
  const order = plan.sort_order ?? 0;
  if (!Number.isInteger(order) || order < 0 || order > 1000) return 'The position must be a whole number from 0 to 1000.';
  if (plan.features.length > 50 || plan.features.some((line) => line.length > 200)) return 'Use up to 50 description lines of 200 characters each.';
  return '';
}
