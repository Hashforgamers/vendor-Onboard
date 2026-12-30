/** The verticals of Hash. A team member has all of them (areas is null) or only the listed ones.
 * hfg-onboard enforces this on every request (services/admin_auth.py); the console hides what a member can't open. */
export const AREAS = ['cafes', 'tournaments', 'marketplace', 'streaming', 'platform'] as const;
export type Area = (typeof AREAS)[number];
export const AREA_LABELS: Record<Area, string> = {
  cafes: 'Cafes', tournaments: 'Tournaments', marketplace: 'Marketplace', streaming: 'Streaming', platform: 'Platform',
};
type Scoped = { areas?: string[] | null } | null | undefined;

/** An older backend sends no areas: everyone then keeps everything, as before. */
export function covers(member: Scoped, area: Area): boolean {
  return Boolean(member) && (!member?.areas || member.areas.includes(area));
}
