/** A cafe's prepaid WhatsApp messages, as the booking service reports them. One credit sends one message. */
export type WhatsAppCredits = {
  credits: number;
  pack_size: number;
  max_credits: number;
  top_ups: Array<{ credits: number; source: 'admin' | 'plan' | 'purchase'; at: string }>;
};

export const LOW_CREDITS = 20;

export function count(value: number) {
  return `${value.toLocaleString('en-IN')} ${value === 1 ? 'message' : 'messages'}`;
}

export function balanceState(credits: number): { label: string; tone: 'good' | 'warn' | 'bad' } {
  if (credits <= 0) return { label: 'No messages left', tone: 'bad' };
  return credits < LOW_CREDITS ? { label: 'Running low', tone: 'warn' } : { label: 'Available', tone: 'good' };
}

/** The number typed in the form, or null while it can't be added. */
export function parseCredits(text: string, max: number): number | null {
  const value = text.trim();
  if (!/^\d+$/.test(value)) return null;
  const credits = Number(value);
  return credits >= 1 && credits <= max ? credits : null;
}

export const SOURCE_LABEL = { admin: 'Added by Hash', plan: 'Included in plan', purchase: 'Bought by cafe' };
