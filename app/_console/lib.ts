import { istToday } from '../payouts';
import type { NextCharge } from './sections/next-charge-lib';

export type ModuleId =
  | 'overview'
  | 'cafes'
  | 'approval'
  | 'leads'
  | 'users'
  | 'regional'
  | 'tournaments'
  | 'games'
  | 'bookings'
  | 'payments'
  | 'analytics'
  | 'subscriptions'
  | 'plans'
  | 'partners'
  | 'products'
  | 'whatsapp'
  | 'newsletter'
  | 'kiosk'
  | 'notification-context';

export type VendorRow = {
  live_in_app?: boolean;
  hidden_reason?: string | null;
  vendor_id: number;
  cafe_name: string;
  /** Name the cafe set in its own dashboard (Settings); null when unset. */
  display_name?: string | null;
  owner_name: string;
  account_id?: number | null;
  status: string;
  email?: string;
  phone?: string;
  created_at?: string | null;
  address?: { addressLine1?: string | null; addressLine2?: string | null; state?: string | null; country?: string | null };
  documents?: {
    total: number;
    verified: number;
    pending: number;
    is_fully_verified: boolean;
  };
  subscription?: {
    status: string;
    is_active: boolean;
    inactive_for_days?: number | null;
    inactive_over_90_days?: boolean;
    package?: { name?: string; code?: string; pc_limit?: number } | null;
    amount_paid?: number;
    period_start?: string | null;
    period_end?: string | null;
    set_by?: string;
    set_by_super_admin?: boolean;
  };
  team_access?: { total: number; active: number };
  deactivation_notifications?: {
    sent_count: number;
    last_sent_at?: string | null;
  };
};

export type VendorDocument = {
  id: number;
  document_type: string;
  document_url: string;
  documentUrl?: string;
  status: string;
  uploaded_at?: string;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
};

export type VendorDetail = {
  vendor_id: number;
  cafe_name: string;
  display_name?: string | null;
  owner_name: string;
  description?: string;
  status: string;
  account_email?: string | null;
  contact?: { email?: string | null; phone?: string | null };
  address?: {
    addressLine1?: string | null;
    addressLine2?: string | null;
    state?: string | null;
    pincode?: string | null;
    country?: string | null;
    latitude?: number | null;
    longitude?: number | null;
  };
  documents?: VendorDocument[];
  subscriptions?: Array<{
    id: number;
    status: string;
    amount_paid: number;
    period_start: string;
    period_end: string;
    is_active?: boolean;
    set_by?: string;
    set_by_super_admin?: boolean;
    package?: { name?: string; code?: string; pc_limit?: number };
  }>;
  team_access?: {
    available: boolean;
    staff: Array<{ id: number; name: string; role: string; pin_code?: string; is_active: boolean }>;
  };
};



export type GameRow = {
  id?: number;
  game_id?: number;
  name?: string;
  title?: string;
  platform?: string;
  cover_image_url?: string;
  image_url?: string;
  average_rating?: number;
  rawg_rating?: number;
  console_catalog?: { id: number; display_name: string };
  released?: string;
  rating?: number;
  vendors_count?: number;
};

export type PlanModel = {
  code: string;
  name: string;
  enabled: boolean;
  active?: boolean;
  pc_limit: number;
  monthly: number;
  quarterly: number;
  yearly: number;
  features: string[];
  plan_features?: string[];
  entitlements?: string[];
  extra_pc_monthly?: number;
  tagline?: string;
  popular?: boolean;
  /** No longer sold to new cafes; cafes already on it can keep renewing. */
  legacy?: boolean;
  /** The limit covers PCs and console TVs together. Older plans count PCs only. */
  shared_stations?: boolean;
  sort_order?: number;
};

export type Collaborator = {
  collaborator_id: string;
  name: string;
  brand_name: string;
  email: string;
  phone?: string;
  commission_type: string;
  commission_value: string;
  min_order_quantity: number;
  status: string;
};

export type CollaboratorProduct = {
  product_id: string;
  name: string;
  category: string;
  unit_price: string;
  stock_quantity: number;
  min_order_quantity: number;
  status: string;
  description?: string;
  sku?: string;
};

export type SubscriptionRow = {
  id: number;
  vendor_id: number;
  cafe_name: string;
  display_name?: string | null;
  owner_name: string;
  status: string;
  is_active?: boolean;
  set_by?: string;
  set_by_super_admin?: boolean;
  amount_paid: number;
  period_start?: string;
  period_end?: string;
  package?: { code?: string; name?: string; pc_limit?: number };
  /** Null when the plan is not active; missing on an older backend. */
  next_charge?: NextCharge | null;
};

export type BookingQueueRow = { id: number; booking_id?: number | null; console_id: number; game_id: number; user_id?: number | null; status: string; start_time?: string | null; end_time?: string | null };

export const HASH_LOGO_URL = '/hash-for-gamers-logo.png';

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Calls the hfg-onboard API through the console's server. A lost session sends you to sign in. */
export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/backend/${path}`, { ...init, cache: 'no-store' });
  const text = await response.text();
  const data = text ? (() => {
    try { return JSON.parse(text); } catch { return { message: text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() }; }
  })() : {};
  if (!response.ok) {
    const body = data as { message?: string; error?: string; code?: string };
    if (response.status === 401 && typeof window !== 'undefined' && (body.code === 'session_expired' || body.code === 'signed_out')) {
      window.location.href = `/login?next=${encodeURIComponent(window.location.pathname + window.location.hash)}`;
    }
    throw new ApiError(body.message || body.error || `Request failed (${response.status})`, response.status, body.code);
  }
  return data as T;
}


export async function optionalApiRequest<T>(path: string, fallback: T): Promise<T> {
  try {
    return await apiRequest<T>(path);
  } catch {
    return fallback;
  }
}

export function todayIso() {
  return istToday();
}

export function dateInputValue(value?: string | null) {
  if (!value) return '';
  const raw = String(value);
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toISOString().slice(0, 10);
}

export function addDaysIso(days: number) {
  const date = new Date(`${istToday()}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function to12h(time24: string) {
  const [rawHour, rawMinute] = time24.split(':');
  const hour = Number(rawHour);
  if (Number.isNaN(hour)) return '09:00 AM';
  const period = hour >= 12 ? 'PM' : 'AM';
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${String(h12).padStart(2, '0')}:${rawMinute || '00'} ${period}`;
}

type CafeNames = { cafe_name?: string | null; display_name?: string | null; vendor_id?: number | null };

/** The name people know the cafe by: its display name, else the registered name. */
export function cafeLabel(cafe: CafeNames | null | undefined, fallback = '') {
  return cafe?.display_name?.trim() || cafe?.cafe_name?.trim() || fallback || (cafe?.vendor_id ? `Cafe #${cafe.vendor_id}` : '');
}

/** The registered name, only when the cafe shows a different display name. */
export function registeredName(cafe: CafeNames | null | undefined) {
  const display = cafe?.display_name?.trim();
  const registered = cafe?.cafe_name?.trim();
  return display && registered && display.toLowerCase() !== registered.toLowerCase() ? registered : '';
}

export function classNames(...items: Array<string | false | null | undefined>) {
  return items.filter(Boolean).join(' ');
}

export function formatMoney(value: number, currency = '₹') {
  return `${currency}${Math.round(value).toLocaleString('en-IN')}`;
}

export function normalizePlanModel(plan: PlanModel): PlanModel {
  return {
    ...plan,
    enabled: Boolean(plan.enabled ?? plan.active),
    features: Array.isArray(plan.features) ? plan.features : (plan.plan_features || []),
    entitlements: plan.entitlements ?? ['kiosk','pricing','cafe_wallet','passes','food','analytics','tournaments','staff'],
    extra_pc_monthly: plan.extra_pc_monthly ?? 0,
  };
}

/** Price for the period against paying month by month, e.g. "33% less than monthly". */
export function planSaving(monthly: number, price: number, months: number) {
  const full = Number(monthly || 0) * months;
  if (!full || !price) return '';
  const percent = Math.round((1 - price / full) * 100);
  if (price > full) return 'Costs more than paying monthly';
  return percent > 0 ? `${percent}% less than monthly, ${formatMoney(price / months)} / month` : 'Same as monthly';
}

export function statusTone(status: string) {
  const normalized = status.toLowerCase();
  if (['active', 'verified', 'approved'].includes(normalized)) return 'good';
  if (['pending', 'pending_verification', 'trialing', 'maintenance', 'submitted'].includes(normalized)) return 'warn';
  if (['suspended', 'rejected', 'inactive', 'past_due'].includes(normalized)) return 'bad';
  return 'neutral';
}

export function cityForVendor(vendor: VendorRow) {
  return vendor.address?.addressLine2 || vendor.address?.state || vendor.address?.country || 'Not provided';
}

export function machinesForVendor(vendor: VendorRow) {
  return { active: 0, limit: Number(vendor.subscription?.package?.pc_limit || 0) };
}

export function getDocumentUrl(document?: VendorDocument) {
  if (!document) return '';
  return document.document_url || document.documentUrl || '';
}

export function documentCategory(documentType = '') {
  const normalized = documentType.toLowerCase();
  if (normalized.includes('identity') || normalized.includes('owner')) return 'identity';
  if (normalized.includes('financial') || normalized.includes('bank') || normalized.includes('tax')) return 'financial';
  return 'business';
}

export function isPdfDocument(url: string) {
  return /\.pdf(?:$|[?#])/i.test(url) || /\/raw\/upload\//i.test(url);
}
