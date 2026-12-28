import type { Partner } from './marketplace-api';

/** Wording and checks for a marketplace partner's commission, payments and food licence. */

export const percent = (bps: number) => `${bps / 100}%`;
export const modeLabel = (mode: Partner['payment_mode']) => (mode === 'hash_collects' ? 'Hash collects' : 'Partner direct');

/** "7.5" as 750 basis points, or null when it is not a percentage from 0 to 100 with at most two decimals. */
export function toBps(text: string): number | null {
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(text.trim())) return null;
  const bps = Math.round(Number(text) * 100);
  return bps <= 10000 ? bps : null;
}

/** An FSSAI licence is valid through its last day in India. */
export function licenceState(day: string | null | undefined, now = Date.now()): 'expired' | 'soon' | null {
  if (!day) return null;
  const left = new Date(`${day}T23:59:59+05:30`).getTime() - now;
  return left < 0 ? 'expired' : left < 30 * 86_400_000 ? 'soon' : null;
}

export const LICENCE_STATUS = { pending: ['warn', 'To review'], approved: ['good', 'Approved'], rejected: ['bad', 'Re-upload asked'] } as const;
type Papers = Pick<Partner, 'bank_added' | 'bank_verified' | 'licence'>;
export const bankStatus = (p: Papers): [string, string] => (p.bank_verified ? ['good', 'Verified'] : p.bank_added ? ['warn', 'To review'] : ['bad', 'Missing']);

/** Who has to act on a partner's documents: Hash first, then the partner. A licence is only for food and drink partners, so having none is fine. */
export function papersState(p: Papers): 'review' | 'partner' | 'done' {
  if (p.licence?.status === 'pending' || (p.bank_added && !p.bank_verified)) return 'review';
  return !p.bank_added || p.licence?.status === 'rejected' ? 'partner' : 'done';
}
