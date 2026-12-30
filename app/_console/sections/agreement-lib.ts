// Shapes and small rules shared by the Contracts page. The backend (hash-medusa, agreement-engine.ts) checks everything again.
export const VERTICAL_LABELS = { cloud_gaming: 'Cloud gaming', cafes: 'Cafes', tournaments: 'Tournaments', marketplace: 'Marketplace', streaming: 'Streaming', other: 'Other' } as const;
export type DealVertical = keyof typeof VERTICAL_LABELS;
export const FIELD_TYPE_LABELS = { text: 'Short text', textarea: 'Long text', number: 'Number', money: 'Amount (₹)', percent: 'Percent', date: 'Date', select: 'Choice', yes_no: 'Yes or No' } as const;
export type FieldType = keyof typeof FIELD_TYPE_LABELS;

export type Condition = { field: string; is?: string; not?: string };
export type Field = { key: string; label: string; type: FieldType; required?: boolean; options?: string[]; default?: string; help?: string; when?: Condition };
export type Clause = { text: string; when?: Condition };
export type Row = { label: string; text: string; when?: Condition };
export type AgreementBody = {
  title: string; party_label: string;
  groups: { title: string; fields: Field[] }[];
  sections: { title: string; clauses: Clause[] }[];
  schedules: { title: string; rows: Row[] }[];
  summary: Row[];
};
export type Values = Record<string, string>;
export type Template = { id: string; name: string; vertical: DealVertical; description: string; body: AgreementBody; built_in?: boolean; updated_by?: string; updated_at?: string };

export const fieldsOf = (body: AgreementBody) => body.groups.flatMap((g) => g.fields);
const answer = (values: Values, key: string) => (Object.prototype.hasOwnProperty.call(values, key) ? String(values[key] ?? '').trim() : '');

/** Same rule as the backend: a field that is hidden counts as empty. */
export function applies(body: AgreementBody, values: Values, when?: Condition, depth = 0): boolean {
  if (!when) return true;
  const parent = fieldsOf(body).find((f) => f.key === when.field);
  if (depth > 10 || (parent?.when && !applies(body, values, parent.when, depth + 1))) return false;
  const value = answer(values, when.field);
  return when.is ? value === when.is : Boolean(value) && value !== when.not;
}

export const withDefaults = (body: AgreementBody, values: Values): Values =>
  ({ ...Object.fromEntries(fieldsOf(body).map((f) => [f.key, f.default || ''])), ...values });

/** A code for a new field, made from its name and not used yet. */
export function keyFor(label: string, taken: string[]): string {
  const base = (label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^[^a-z]+|_+$/g, '').slice(0, 30).replace(/_+$/, '')) || 'field';
  let key = base; let n = 2;
  while (taken.includes(key) || ['partner', 'end_date', 'constructor', 'prototype'].includes(key)) key = `${base}_${n++}`;
  return key;
}

/** Swaps an item with its neighbour; does nothing at either end. */
export function move<T>(list: T[], index: number, by: -1 | 1) {
  const to = index + by;
  if (to < 0 || to >= list.length) return;
  [list[index], list[to]] = [list[to], list[index]];
}

/** Where a field is used, so removing it can be refused with a reason. */
export function usesOf(body: AgreementBody, key: string): number {
  const marker = new RegExp(`\\{\\{\\s*${key}\\s*\\}\\}`);
  const items = [...body.sections.flatMap((s) => s.clauses), ...body.schedules.flatMap((s) => s.rows), ...body.summary];
  const derived = ['start_date', 'term_days'].includes(key) ? /\{\{\s*end_date\s*\}\}/ : null;
  return items.filter((i) => marker.test(i.text) || derived?.test(i.text) || i.when?.field === key).length + fieldsOf(body).filter((f) => f.when?.field === key).length;
}

export const blankBody = (): AgreementBody => ({ title: 'Agreement', party_label: 'Partner', groups: [{ title: 'Terms', fields: [] }], sections: [{ title: 'Terms', clauses: [{ text: '' }] }], schedules: [], summary: [] });
