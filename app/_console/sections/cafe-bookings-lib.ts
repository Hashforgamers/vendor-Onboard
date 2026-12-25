/** A cafe's bookings: types and wording for the Bookings tab. */

export type BookingView = 'upcoming' | 'live' | 'past' | 'discarded';
export type RefundChoice = 'none' | 'refund' | 'credit';

export type CafeBooking = {
  booking_id: number;
  view: BookingView;
  status: string;
  status_label: string;
  customer: { name: string; phone: string | null; email: string | null };
  device: string;
  stations: string[];
  station_ids: number[];
  date: string | null;
  start_time: string | null;
  end_time: string | null;
  slot_id: number | null;
  players: number;
  source: string;
  created_at: string | null;
  payment: { status: string; label: string; paid: number; due: number; method: string | null; method_label: string };
  refundable: number;
  session_booking_ids: number[];
  can_discard: boolean;
  discard_block: string | null;
  can_change_time: boolean;
  time_block: string | null;
  can_change_station: boolean;
  station_block: string | null;
};

export type BookingPage = { bookings: CafeBooking[]; counts: Record<BookingView, number>; page: number; pages: number; total: number };
export type SlotOption = { slot_id: number; start_time: string; end_time: string; free: number; current: boolean; available: boolean };
export type StationOption = { console_id: number; name: string; free: boolean };
export type BookingOptions = { date: string; slots: SlotOption[]; stations: StationOption[] };
export type DiscardResult = { discarded_ids: number[]; refund_total: number; pass_hours_restored: number; refund: RefundChoice };

export const PAGE_SIZE = 25;
export const rupees = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
export const bookings = (n: number) => `${n} booking${n === 1 ? '' : 's'}`;

/** 24-hour "13:30" as "1:30 PM". */
export function clock(time: string | null) {
  if (!time) return '';
  const [h, m] = time.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/** The calendar day as written, never shifted by the viewer's time zone. */
export function dayLabel(date: string | null) {
  if (!date) return 'No date';
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
}

export function whenLabel(b: Pick<CafeBooking, 'date' | 'start_time' | 'end_time'>) {
  return `${dayLabel(b.date)}${b.start_time ? `, ${clock(b.start_time)}${b.end_time ? ` to ${clock(b.end_time)}` : ''}` : ''}`;
}

/** Today in India, where every cafe is. */
export function indiaToday(now = new Date()) {
  return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

export function viewTone(b: Pick<CafeBooking, 'view' | 'status'>) {
  if (b.view === 'live') return 'good';
  if (b.view === 'discarded') return 'bad';
  if (b.view === 'upcoming') return b.status === 'confirmed' ? 'accent' : 'warn';
  return 'neutral';
}

/** Money can only go back when the booking was paid. Wallet credit is whole rupees only. */
export function refundChoices(b: Pick<CafeBooking, 'refundable' | 'payment'>): Array<{ id: RefundChoice; label: string; hint: string }> {
  const choices: Array<{ id: RefundChoice; label: string; hint: string }> = [{
    id: 'none', label: 'No refund',
    hint: b.refundable > 0 ? 'The cafe keeps the payment.' : 'Nothing has been paid for this booking.',
  }];
  if (b.refundable <= 0) return choices;
  if (b.payment.method === 'cafe_wallet') {
    return [...choices, { id: 'refund', label: 'Back to cafe wallet', hint: 'Goes back to the player’s balance at this cafe right away.' }];
  }
  if (Number.isInteger(b.refundable)) choices.push({ id: 'credit', label: 'Hash wallet', hint: 'Added to the player’s Hash wallet right away.' });
  choices.push({ id: 'refund', label: 'Original payment', hint: 'Saved as a pending refund. Someone still has to send the money.' });
  return choices;
}

export function discardText(result: DiscardResult) {
  const parts = [`${bookings(result.discarded_ids.length)} discarded. ${result.discarded_ids.length === 1 ? 'The slot is' : 'The slots are'} free again.`];
  if (result.refund_total > 0) parts.push(result.refund === 'credit' ? `${rupees(result.refund_total)} added to the Hash wallet.` : `Refund of ${rupees(result.refund_total)} recorded.`);
  if (result.pass_hours_restored > 0) parts.push(`${result.pass_hours_restored} pass hours given back.`);
  return parts.join(' ');
}

/** A booking or refund in a list across all cafes also says whose it is. */
export type AnyCafeBooking = CafeBooking & { vendor_id: number; cafe_name: string };
export type AnyCafePage = { bookings: AnyCafeBooking[]; page: number; pages: number; total: number; per_page: number; date: string | null };
export type RefundHolder = 'hash' | 'cafe';
export type BookingRefund = {
  id: number; booking_id: number; vendor_id: number; cafe_name: string; amount: number; method_label: string; customer: { name: string; phone: string | null; email: string | null };
  payment_id: string | null; created_at: string | null; created_by: string | null; reference: string | null; sent_at: string | null;
};
export type RefundPage = { refunds: BookingRefund[]; counts: Record<RefundHolder, { count: number; amount: number }>; page: number; pages: number; total: number; per_page: number };
