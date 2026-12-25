// Pure helpers for the Marketplace reports page: rupee and date formats, report columns and CSV.

export type Channel = 'b2b' | 'b2c';
export type Txn = {
  order_id: string; display_id: number | null; sales_channel: Channel; vendor_id: string; vendor_name: string; currency_code: string;
  created_at: string; paid_at: string | null; completed_at: string | null; cancellation_state: string | null;
  customer_paid_minor: number; customer_refunded_minor: number; platform_fee_minor: number; commission_minor: number; courier_fee_minor: number; courier_final: boolean;
  vendor_gateway_fee_minor: number; seller_entitlement_minor: number; paid_minor: number; processing_minor: number; ready_minor: number; balance_minor: number; recovery_minor: number;
  no_sale_payout: boolean; hold_reason: string | null;
};
export type Settlement = {
  settlement_id: string; order_id: string; display_id: number | null; sales_channel: Channel; vendor_id: string; vendor_name: string; currency_code: string;
  milestone: 'payment' | 'completion'; amount_minor: number; due_at: string; state: string; status: string; hold_reason: string | null; failure_reason: string | null; reference: string | null; paid_at: string | null;
};

export const money = (paise: number | null | undefined, currency = 'inr') => new Intl.NumberFormat('en-IN', { style: 'currency', currency: currency.toUpperCase() }).format((paise || 0) / 100);
export const kg = (grams: number) => `${(grams / 1000).toFixed(2)} kg`;
export const volumetricGrams = (l: number, b: number, h: number) => Math.round((l * b * h) / 5);
/** India time, in a form spreadsheets read as a date. */
export const sheetDate = (iso: string | null) => (iso ? new Date(iso).toLocaleString('sv-SE', { timeZone: 'Asia/Kolkata' }) : '');

export function payoutStatus(o: Txn): { label: string; tone: string } {
  if (o.no_sale_payout) return { label: 'No payout', tone: 'neutral' };
  if (o.cancellation_state === 'Cancellation requested' || o.hold_reason) return { label: 'On hold', tone: 'warn' };
  if (o.recovery_minor > 0) return { label: 'Recovery due', tone: 'bad' };
  if (o.processing_minor > 0) return { label: 'Transfer in progress', tone: 'accent' };
  if (o.ready_minor > 0) return { label: 'Ready for payout', tone: 'accent' };
  if (o.paid_minor > 0 && o.balance_minor <= 0) return { label: 'Paid', tone: 'good' };
  return { label: o.balance_minor > 0 ? 'Scheduled' : 'Awaiting settlement', tone: 'neutral' };
}

type Column<T> = [string, (row: T) => string | number | null];
const amount = (paise: number) => (paise / 100).toFixed(2);
export const TXN_COLUMNS: Column<Txn>[] = [
  ['Order number', (o) => o.display_id], ['Order ID', (o) => o.order_id], ['Order type', (o) => o.sales_channel.toUpperCase()], ['Partner', (o) => o.vendor_name],
  ['Ordered at (India time)', (o) => sheetDate(o.created_at)], ['Paid at (India time)', (o) => sheetDate(o.paid_at)], ['Completed at (India time)', (o) => sheetDate(o.completed_at)],
  ['Currency', (o) => o.currency_code.toUpperCase()], ['Customer paid', (o) => amount(o.customer_paid_minor)], ['Customer refunded', (o) => amount(o.customer_refunded_minor)],
  ['Platform fee', (o) => amount(o.platform_fee_minor)], ['Hash commission', (o) => amount(o.commission_minor)], ['Courier charge', (o) => (o.courier_final ? amount(o.courier_fee_minor) : 'Pending')],
  ['Gateway charge paid by partner', (o) => amount(o.vendor_gateway_fee_minor)], ['Net to partner', (o) => amount(o.seller_entitlement_minor)], ['Paid to partner', (o) => amount(o.paid_minor)],
  ['Balance', (o) => amount(o.balance_minor)], ['Payout status', (o) => payoutStatus(o).label], ['Hold reason', (o) => o.hold_reason], ['Cancellation', (o) => o.cancellation_state],
];
export const SETTLEMENT_COLUMNS: Column<Settlement>[] = [
  ['Settlement ID', (s) => s.settlement_id], ['Order number', (s) => s.display_id], ['Order ID', (s) => s.order_id], ['Order type', (s) => s.sales_channel.toUpperCase()], ['Partner', (s) => s.vendor_name],
  ['Instalment', (s) => (s.milestone === 'payment' ? 'After payment' : 'After completion')], ['Currency', (s) => s.currency_code.toUpperCase()], ['Amount', (s) => amount(s.amount_minor)],
  ['Due at (India time)', (s) => sheetDate(s.due_at)], ['Status', (s) => s.status], ['Paid at (India time)', (s) => sheetDate(s.paid_at)], ['Bank reference (UTR)', (s) => s.reference], ['Hold or failure reason', (s) => s.hold_reason || s.failure_reason],
];

export function toCsv<T>(rows: T[], columns: Column<T>[]) {
  // Text that starts like a formula is quoted so a spreadsheet never runs it. Real numbers stay numbers.
  const cell = (value: string | number | null) => {
    const text = String(value ?? '');
    return `"${(/^-?\d+(\.\d+)?$/.test(text) ? text : text.replace(/^[=+\-@\t\r]/, "'$&")).replaceAll('"', '""')}"`;
  };
  return [columns.map(([title]) => cell(title)), ...rows.map((row) => columns.map(([, read]) => cell(read(row))))].map((line) => line.join(',')).join('\r\n');
}
