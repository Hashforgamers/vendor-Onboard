/** Clearing a cafe's bookings and transactions: types and the checks the screen makes
 * before it lets an admin press delete. hfg-onboard checks all of it again. */

export type DataResetTable = { table: string; group: string; rows: number };

export type DataResetPreview = {
  cafe: { vendor_id: number; cafe_name: string; display_name?: string | null; confirm_name: string };
  include_wallets: boolean;
  bookings: number;
  transactions: number;
  amount: number;
  first_date: string | null;
  last_date: string | null;
  live_sessions: number;
  in_payouts: number;
  in_invoices: number;
  tables: DataResetTable[];
  groups: Record<string, number>;
  group_labels: Record<string, string>;
  unlinked: Array<{ table: string; column: string; rows: number }>;
  balance_resets: Array<{ table: string; columns: string[]; rows: number }>;
  warnings: string[];
  last_reset: DataResetRecord | null;
};

export type DataResetRecord = {
  id: number;
  vendor_id: number;
  cafe_name: string;
  include_wallets: boolean;
  rows_backed_up: number;
  actor_email: string | null;
  created_at: string;
  bookings: number | null;
  transactions: number | null;
};

export type DataResetResult = {
  reset_id: number;
  deleted: Record<string, number>;
  unlinked: Record<string, number>;
  balances_reset: Record<string, number>;
  consoles_freed: number;
  slot_rows_rebuilt: number;
  rows_backed_up: number;
  bookings: number;
  transactions: number;
  amount: number;
};

const normalise = (value: string | null | undefined) => (value || '').replace(/\s+/g, ' ').trim().toLowerCase();

/** The typed name matches the cafe's display name or registered name (case and spacing ignored). */
export function confirmMatches(preview: Pick<DataResetPreview, 'cafe'> | null, typed: string) {
  if (!preview || !normalise(typed)) return false;
  const names = [preview.cafe.display_name, preview.cafe.cafe_name, preview.cafe.confirm_name].map(normalise).filter(Boolean);
  return names.includes(normalise(typed));
}

export function hasDataToClear(preview: DataResetPreview | null) {
  return Boolean(preview && preview.tables.some((t) => t.rows > 0));
}

/** The request body: the counts the admin saw, so nothing that arrived since is deleted unseen. */
export function dataResetBody(preview: DataResetPreview, typed: string) {
  return {
    confirm: typed.trim(),
    include_wallets: preview.include_wallets,
    expected_bookings: preview.bookings,
    expected_transactions: preview.transactions,
  };
}

export function rupees(amount: number) {
  return `₹${Math.round(amount || 0).toLocaleString('en-IN')}`;
}

export function backupFileName(cafe: string, resetId: number, createdAt?: string) {
  const slug = normalise(cafe).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'cafe';
  const day = (createdAt || '').slice(0, 10) || 'backup';
  return `hash-${slug}-cleared-${day}-${resetId}.json`;
}
