/** Marketplace orders: types, wording and which step comes next. The marketplace backend checks every rule again. */

export type Stage = 'cancellation' | 'refund_due' | 'on_hold' | 'to_ship' | 'in_transit' | 'completed' | 'canceled' | 'unpaid';
export type OrderRow = {
  order_id: string; display_id: number | null; vendor_id: string; vendor_name: string; currency_code: string;
  total_paise: number; captured_paise: number; refunded_paise: number; placed_at: string; hold_reason: string | null;
  sales_channel: 'b2b' | 'b2c'; customer_email: string | null; customer_name: string | null; customer_phone: string | null; city: string | null;
  tracking_number: string | null; stage: Stage;
};
export type OrderList = { orders: OrderRow[]; stages: Record<Stage, number>; count: number; limit: number; offset: number };
export type Cancellation = {
  status: 'requested' | 'submitting' | 'review' | 'courier_requested' | 'not_booked' | 'closed'; reason: string; source: string; requested_at: string;
  completion?: { status: string; error: string | null } | null; manual_refund?: { reference: string; amount_minor: number; recorded_at: string } | null;
};
type Address = Partial<Record<'first_name' | 'last_name' | 'company' | 'address_1' | 'address_2' | 'city' | 'province' | 'postal_code' | 'phone', string | null>>;
export type Settlement = { id: string; milestone: 'payment' | 'completion'; amount_paise: string | number; due_at: string; status: string; provider: string; reference: string | null; paid_at: string | null; failure_reason: string | null };
export type OrderDetail = {
  stale: boolean;
  order: { display_id: number; email: string | null; currency_code: string; items: Array<{ title: string; variant_title: string | null; quantity: number; unit_price: number }>; shipping_address: Address | null } | null;
  tracking: {
    cancellation: Cancellation | null; kind: 'product' | 'service'; status: string; revision: number; paid: boolean; on_hold: boolean; courier_mode: 'hash' | 'own';
    courier: string | null; tracking_number: string | null; tracking_url: string | null; expected_delivery: string | null;
    timeline: Array<{ id: string; status: string; at: string; note: string }>;
  };
  accounts: {
    order: { customer_paid_minor: number; customer_refunded_minor: number; commission_minor: number; courier_fee_minor: number; courier_final: boolean; seller_entitlement_minor: number; paid_minor: number; recovery_minor: number;
      hold_reason: string | null; refund_review_pending: boolean; no_sale_payout: boolean };
    settlements: Settlement[];
  };
  record: { order_id: string; vendor_id: string; vendor_name: string; stage: Stage; total_paise: number; captured_paise: number; refunded_paise: number; hold_reason: string | null; payment_mode: string };
};

export const STAGES: Array<{ id: Stage; label: string; tone: string }> = [
  { id: 'cancellation', label: 'Cancellation asked', tone: 'bad' }, { id: 'refund_due', label: 'Refund due', tone: 'bad' }, { id: 'on_hold', label: 'On hold', tone: 'warn' },
  { id: 'to_ship', label: 'To ship', tone: 'accent' }, { id: 'in_transit', label: 'On the way', tone: 'accent' }, { id: 'completed', label: 'Completed', tone: 'good' },
  { id: 'canceled', label: 'Canceled', tone: 'neutral' }, { id: 'unpaid', label: 'Not paid', tone: 'neutral' },
];
export const stageOf = (id: Stage) => STAGES.find((s) => s.id === id) || { id, label: id, tone: 'neutral' };

const STATUS: Record<string, string> = {
  placed: 'Order placed', payment_confirmed: 'Payment confirmed', accepted: 'Accepted', preparing: 'Preparing', ready_to_ship: 'Ready to ship', shipped: 'Shipped', out_for_delivery: 'Out for delivery',
  delivery_attempted: 'Delivery attempted', ready_for_service: 'Ready for service', in_progress: 'In progress', cancellation_requested: 'Cancellation asked', cancellation_pending: 'Cancellation asked',
  courier_cancellation_requested: 'Courier asked to stop', cancellation_review: 'Courier answer unclear', delivered: 'Delivered', completed: 'Completed', canceled: 'Canceled',
};
export const statusLabel = (status: string) => STATUS[status] || status.replaceAll('_', ' ');

const NEXT: Record<'product' | 'service', Record<string, string[]>> = {
  product: { placed: ['accepted'], accepted: ['preparing'], preparing: ['ready_to_ship'], ready_to_ship: ['shipped'], shipped: ['out_for_delivery', 'delivery_attempted'], out_for_delivery: ['delivery_attempted'], delivery_attempted: ['out_for_delivery'] },
  service: { placed: ['preparing'], preparing: ['ready_for_service'], ready_for_service: ['in_progress'], in_progress: [] },
};
/** The statuses a person may save now: the same one (to correct the courier details) or the next one. Empty when delivery is not theirs to change. */
export function deliveryChoices(t: OrderDetail['tracking']): string[] {
  const steps = NEXT[t.kind]?.[t.status];
  return !t.paid || t.on_hold || (t.cancellation && t.cancellation.status !== 'closed') || !steps ? [] : [t.status, ...steps];
}
/** Shipped goods need a courier and a tracking number, or the customer cannot follow them. */
export const needsCourier = (status: string, kind: string) => kind === 'product' && ['shipped', 'out_for_delivery', 'delivery_attempted'].includes(status);

export type CancelStep = 'request' | 'stop_courier' | 'check_courier' | 'finish' | null;
/** Canceling goes in steps: ask, stop the courier, then cancel the order. The refund comes after. */
export function cancelStep(d: Pick<OrderDetail, 'tracking' | 'record'>): CancelStep {
  const { cancellation } = d.tracking;
  if (['canceled', 'refund_due', 'completed'].includes(d.record.stage)) return null;
  if (!cancellation || cancellation.status === 'closed') return 'request';
  if (cancellation.status === 'requested') return 'stop_courier';
  return ['submitting', 'review'].includes(cancellation.status) ? 'check_courier' : 'finish';
}

export const refundDue = (r: OrderDetail['record']) => (r.stage === 'refund_due' ? Math.max(0, r.captured_paise - r.refunded_paise) : 0);

/** What can be done with one payout. Only a due payout without a hold can be recorded as paid. */
export function payoutState(s: Settlement, account: OrderDetail['accounts']['order'], now = Date.now()): { label: string; tone: string; payable: boolean; open: boolean } {
  const open = ['scheduled', 'failed'].includes(s.status) && !account.no_sale_payout && Number(s.amount_paise) > 0;
  if (s.status === 'paid') return { label: 'Paid', tone: 'good', payable: false, open: false };
  if (s.status === 'processing') return { label: 'Transfer in progress', tone: 'accent', payable: false, open: false };
  if (!open) return { label: 'Nothing to pay', tone: 'neutral', payable: false, open: false };
  if (account.hold_reason) return { label: 'On hold', tone: 'warn', payable: false, open };
  const payable = new Date(s.due_at).getTime() <= now;
  if (s.status === 'failed') return { label: 'Transfer failed', tone: 'bad', payable, open };
  return payable ? { label: 'Ready to pay', tone: 'accent', payable, open } : { label: 'Scheduled', tone: 'neutral', payable, open };
}
