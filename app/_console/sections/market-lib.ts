/** Categories, offers and delivery of the marketplace: types and small rules. The marketplace backend checks everything again. */

export type Specification = { key: string; label: string; type: 'text' | 'number' | 'boolean' | 'select' | 'multi'; choices: string[]; unit: string; required: boolean; filterable: boolean; variant: boolean };
export type SpecDraft = Omit<Specification, 'choices'> & { choices: string };

export const slug = (name: string, joiner = '-') => name.trim().toLowerCase().replace(/[^a-z0-9]+/g, joiner).replace(new RegExp(`^${joiner}+|${joiner}+$`, 'g'), '');
/** Only a detail with fixed choices can make variants of a product. */
export const canVary = (type: Specification['type']) => type === 'select' || type === 'multi';
/** A saved key never changes with the name, because products store their answers under it. */
export function toSpec(d: SpecDraft): Specification {
  const plain = d.type === 'number' || d.type === 'boolean';
  const key = d.key || slug(d.label, '_').replace(/^[^a-z]+/, '').slice(0, 40) || 'detail';
  return { ...d, key, label: d.label.trim(), unit: d.unit.trim(), variant: d.variant && canVary(d.type), choices: plain ? [] : [...new Set(d.choices.split(',').map((c) => c.trim()).filter(Boolean))] };
}

export type Offer = {
  id: string; code: string; is_automatic: boolean; status: 'draft' | 'active' | 'inactive'; updated_at: string; vendor_id: string | null;
  application_method?: { type: 'percentage' | 'fixed'; value: number; currency_code: string | null; target_rules?: Array<{ attribute: string; values?: Array<{ value: string }> }> } | null;
  campaign?: { starts_at: string | null; ends_at: string | null; budget?: { limit: number | null; used: number } | null } | null;
};
export function offerState(o: Offer, now = Date.now()): { label: string; tone: string } {
  if (o.status === 'draft') return { label: 'Draft', tone: 'neutral' };
  if (o.status !== 'active') return { label: 'Stopped', tone: 'neutral' };
  if (o.campaign?.ends_at && Date.parse(o.campaign.ends_at) <= now) return { label: 'Ended', tone: 'neutral' };
  const budget = o.campaign?.budget;
  if (budget?.limit != null && Number(budget.used) >= Number(budget.limit)) return { label: 'Used up', tone: 'neutral' };
  if (o.campaign?.starts_at && Date.parse(o.campaign.starts_at) > now) return { label: 'Scheduled', tone: 'accent' };
  return { label: 'Live', tone: 'good' };
}
export const offerProducts = (o: Offer) => (o.application_method?.target_rules || []).filter((r) => r.attribute === 'product_id').flatMap((r) => (r.values || []).map((v) => v.value));

export type Shipment = {
  order_id: string; display_id: number | null; vendor_id: string; vendor_name: string; status: string; waybill: string | null; carrier_status: string | null; booking_error: string | null;
  quote_paise: number; fee_paise: number; fee_final: boolean; invoice_reference: string | null; revision: number; pickup_status: string | null; pickup_date: string | null; created_at: string;
};
export type ShipmentFilter = 'problem' | 'moving' | 'bill' | 'all';
const stuck = (s: Shipment) => s.status === 'booking' || Boolean(s.booking_error);
const delivered = (s: Shipment) => /^(delivered|dl)$/i.test(s.carrier_status || '');
/** A shipment that only has a price is not a shipment yet, so it is left out everywhere. */
export const isShipment = (s: Shipment) => s.status !== 'quoted' || Boolean(s.booking_error);
export function inFilter(s: Shipment, filter: ShipmentFilter) {
  if (filter === 'problem') return stuck(s);
  if (filter === 'bill') return Boolean(s.waybill) && !s.fee_final;
  if (filter === 'moving') return Boolean(s.waybill) && !delivered(s) && !stuck(s);
  return true;
}
/** "118", "118.5" or "1,180.50" rupees to paise; null when it is not a price. */
export function toPaise(text: string): number | null {
  const clean = text.replace(/[₹,\s]/g, '');
  return /^\d+(\.\d{1,2})?$/.test(clean) ? Math.round(Number(clean) * 100) : null;
}
