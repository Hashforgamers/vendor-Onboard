import type { SectionId } from '../shell';

/** The dashboard's list of work that only Hash can do, across cafes, bookings, tournaments and the marketplace. */

export type HostWork = { counts: { submitted: number }; prizes_overdue: number; to_do?: { disputes: number; refunds: number } };
export type RefundWork = { counts: { hash: { count: number; amount: number } } };
export type MarketWork = { products_to_review: number; banks_to_verify: number; licences_to_review?: number; licences_expiring: number; reviews_to_check?: number; orders: { cancellation: number; refund_due: number; on_hold: number }; payouts_ready: { count: number; amount_minor: number } };
export type CafeWork = { documents: { cafes_to_review: number }; followups: { overdue: number } };
export type Waiting = { label: string; count: number; page: SectionId; tab?: string; urgent?: boolean; amount?: string };

const rupees = (value: number) => `₹${value.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

/** Only what is waiting now. A part that could not load is left out, so the rest still shows. */
export function waitingForHash(hosts: HostWork | null, refunds: RefundWork | null, market: MarketWork | null, cafes: CafeWork | null = null): Waiting[] {
  const list: Waiting[] = [];
  if (refunds) list.push({ label: 'Booking refunds to send', count: refunds.counts.hash.count, amount: rupees(refunds.counts.hash.amount), page: 'bookings', tab: 'refunds', urgent: true });
  if (cafes) list.push(
    { label: 'Cafe documents to review', count: cafes.documents.cafes_to_review, page: 'approval' },
    { label: 'Follow-ups overdue', count: cafes.followups.overdue, page: 'followups', urgent: true });
  if (hosts) list.push(
    { label: 'Tournament hosts to verify', count: hosts.counts.submitted, page: 'hosts', tab: 'submitted' },
    { label: 'Tournament complaints to answer', count: hosts.to_do?.disputes || 0, page: 'hosts', tab: 'disputes', urgent: true },
    { label: 'Tournament prizes overdue', count: hosts.prizes_overdue, page: 'hosts', tab: 'overdue', urgent: true },
    { label: 'Failed refunds to hosts', count: hosts.to_do?.refunds || 0, page: 'hosts', tab: 'money', urgent: true });
  if (market) list.push(
    { label: 'Order cancellations to handle', count: market.orders.cancellation, page: 'marketplace-orders', tab: 'cancellation', urgent: true },
    { label: 'Order refunds to send', count: market.orders.refund_due, page: 'marketplace-orders', tab: 'refund_due', urgent: true },
    { label: 'Orders on hold', count: market.orders.on_hold, page: 'marketplace-orders', tab: 'on_hold' },
    { label: 'Partner payouts to send', count: market.payouts_ready.count, amount: rupees(market.payouts_ready.amount_minor / 100), page: 'marketplace-reports', tab: 'payouts-ready' },
    { label: 'Products to review', count: market.products_to_review, page: 'products' },
    { label: 'Customer reviews to check', count: market.reviews_to_check || 0, page: 'reviews' },
    { label: 'Partner bank accounts to check', count: market.banks_to_verify, page: 'partner-verification' },
    { label: 'Food licences to review', count: market.licences_to_review || 0, page: 'partner-verification' },
    { label: 'Food licences ending soon', count: market.licences_expiring, page: 'partners' });
  // Money and complaints first.
  return list.filter((item) => item.count > 0).sort((a, b) => Number(Boolean(b.urgent)) - Number(Boolean(a.urgent)));
}
