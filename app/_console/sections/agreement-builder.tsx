'use client';

import { useRef } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { FIELD_TYPE_LABELS, fieldsOf, keyFor, move, usesOf, type AgreementBody, type Condition, type Field, type FieldType } from './agreement-lib';

type Edit = (change: (body: AgreementBody) => void) => void;

function RowTools({ name, index, count, onMove, onRemove }: { name: string; index: number; count: number; onMove: (by: -1 | 1) => void; onRemove: () => void }) {
  return (
    <span className="ag-tools">
      <button type="button" aria-label={`Move ${name} up`} disabled={index === 0} onClick={() => onMove(-1)}><ArrowUp size={14} /></button>
      <button type="button" aria-label={`Move ${name} down`} disabled={index === count - 1} onClick={() => onMove(1)}><ArrowDown size={14} /></button>
      <button type="button" aria-label={`Remove ${name}`} onClick={onRemove}><Trash2 size={14} /></button>
    </span>
  );
}

/** "Show always" or only for one answer of a Yes/No or Choice field, or when any field is filled. */
function WhenSelect({ body, value, self, onChange }: { body: AgreementBody; value?: Condition; self?: string; onChange: (when?: Condition) => void }) {
  const code = (c?: Condition) => (c ? JSON.stringify([c.field, c.is ?? null, c.not ?? null]) : '');
  const options: Array<{ when: Condition; label: string }> = [];
  for (const f of fieldsOf(body)) {
    if (f.key === self) continue;
    const answers = f.type === 'yes_no' ? ['Yes', 'No'] : f.type === 'select' ? f.options || [] : [];
    for (const a of answers) options.push({ when: { field: f.key, is: a }, label: `${f.label} = ${a}` });
    if (f.type === 'select') for (const a of answers) options.push({ when: { field: f.key, not: a }, label: `${f.label} is not ${a}` });
    if (!answers.length) options.push({ when: { field: f.key }, label: `${f.label} is filled` });
  }
  const current = code(value);
  if (value && !options.some((o) => code(o.when) === current)) options.push({ when: value, label: `${value.field}${value.is ? ` = ${value.is}` : ''}` });
  return (
    <label className="cx-field">Show
      <select value={current} onChange={(e) => onChange(options.find((o) => code(o.when) === e.target.value)?.when)}>
        <option value="">Always</option>
        {options.map((o) => <option key={code(o.when)} value={code(o.when)}>Only if: {o.label}</option>)}
      </select>
    </label>
  );
}

/** Clause text with a menu that puts a form field's marker at the cursor. */
function MarkerText({ label, body, party, value, rows, onChange }: { label: string; body: AgreementBody; party: Field[]; value: string; rows: number; onChange: (text: string) => void }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const insert = (key: string) => {
    const at = box.current?.selectionStart ?? value.length; const to = box.current?.selectionEnd ?? at;
    onChange(`${value.slice(0, at)}{{${key}}}${value.slice(to)}`);
    requestAnimationFrame(() => { const pos = at + key.length + 4; box.current?.focus(); box.current?.setSelectionRange(pos, pos); });
  };
  return (
    <div className="ag-text">
      <textarea ref={box} aria-label={label} rows={rows} value={value} onChange={(e) => onChange(e.target.value)} />
      <select aria-label={`Insert a field in ${label}`} value="" onChange={(e) => insert(e.target.value)}>
        <option value="">Insert field…</option>
        <optgroup label="Form">{fieldsOf(body).map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}<option value="end_date">End date (start date + length)</option></optgroup>
        <optgroup label="Partner">{party.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}</optgroup>
      </select>
    </div>
  );
}

/** Edits what the form asks and what the contract says. */
export function AgreementBuilder({ body, party, edit, onError }: { body: AgreementBody; party: Field[]; edit: Edit; onError: (message: string) => void }) {
  const taken = [...party.map((f) => f.key), ...fieldsOf(body).map((f) => f.key)];
  const removeField = (group: number, index: number) => {
    const field = body.groups[group].fields[index]; const uses = usesOf(body, field.key);
    if (uses) { onError(`“${field.label}” is still used in ${uses} place${uses > 1 ? 's' : ''}. Remove {{${field.key}}} from the clauses, schedules and conditions first.`); return; }
    edit((b) => { b.groups[group].fields.splice(index, 1); });
  };
  const removeGroup = (index: number) => {
    if (body.groups[index].fields.length) { onError('Remove the fields in this group first.'); return; }
    edit((b) => { b.groups.splice(index, 1); });
  };
  const removeSection = (index: number) => { if (!body.sections[index].clauses.some((c) => c.text.trim()) || window.confirm(`Remove “${body.sections[index].title}” and its clauses?`)) edit((b) => { b.sections.splice(index, 1); }); };

  return (
    <div className="cx-stack">
      <section className="cx-card">
        <div className="ag-pair">
          <label className="cx-field">Contract title<input value={body.title} maxLength={160} onChange={(e) => edit((b) => { b.title = e.target.value; })} /></label>
          <label className="cx-field">The other side is called<input value={body.party_label} maxLength={60} onChange={(e) => edit((b) => { b.party_label = e.target.value; })} /></label>
        </div>
      </section>

      <section className="cx-card">
        <div className="cx-card-head"><div><h2>Form fields</h2><p>What you fill in for each deal. Name, PAN, address and signatory are always asked.</p></div></div>
        {body.groups.map((g, gi) => (
          <div className="ag-group" key={gi}>
            <div className="ag-group-head">
              <input className="cx-input" aria-label="Group name" value={g.title} maxLength={120} onChange={(e) => edit((b) => { b.groups[gi].title = e.target.value; })} />
              <RowTools name={`group ${g.title}`} index={gi} count={body.groups.length} onMove={(by) => edit((b) => move(b.groups, gi, by))} onRemove={() => removeGroup(gi)} />
            </div>
            {g.fields.map((f, fi) => (
              <details className="ag-item" key={f.key}>
                <summary><strong>{f.label || 'New field'}</strong><small>{FIELD_TYPE_LABELS[f.type]}{f.required ? ' · required' : ''}</small></summary>
                <div className="ag-pair">
                  <label className="cx-field">Label<input value={f.label} maxLength={160} onChange={(e) => edit((b) => { b.groups[gi].fields[fi].label = e.target.value; })} /></label>
                  <label className="cx-field">Type
                    <select value={f.type} onChange={(e) => edit((b) => { const x = b.groups[gi].fields[fi]; x.type = e.target.value as FieldType; x.default = ''; if (x.type === 'select') x.options ||= ['Option 1', 'Option 2']; else delete x.options; })}>
                      {Object.entries(FIELD_TYPE_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                    </select>
                  </label>
                  {f.type === 'select' ? <label className="cx-field">Choices, one per line<textarea rows={3} value={(f.options || []).join('\n')} onChange={(e) => edit((b) => { b.groups[gi].fields[fi].options = e.target.value.split('\n'); })} onBlur={() => edit((b) => { const x = b.groups[gi].fields[fi]; x.options = [...new Set((x.options || []).map((o) => o.trim()).filter(Boolean))]; })} /></label> : null}
                  <label className="cx-field">Starts as<input value={f.default || ''} placeholder="Empty" onChange={(e) => edit((b) => { b.groups[gi].fields[fi].default = e.target.value; })} /></label>
                  <label className="cx-field">Hint<input value={f.help || ''} maxLength={300} onChange={(e) => edit((b) => { b.groups[gi].fields[fi].help = e.target.value; })} /></label>
                  <WhenSelect body={body} self={f.key} value={f.when} onChange={(when) => edit((b) => { const x = b.groups[gi].fields[fi]; if (when) x.when = when; else delete x.when; })} />
                </div>
                <div className="ag-item-foot">
                  <label className="ag-check"><input type="checkbox" checked={Boolean(f.required)} onChange={(e) => edit((b) => { b.groups[gi].fields[fi].required = e.target.checked; })} /> Required before signing</label>
                  <code>{`{{${f.key}}}`}</code>
                  <RowTools name={f.label} index={fi} count={g.fields.length} onMove={(by) => edit((b) => move(b.groups[gi].fields, fi, by))} onRemove={() => removeField(gi, fi)} />
                </div>
              </details>
            ))}
            <button type="button" className="cx-button small ag-add" onClick={() => {
              const label = window.prompt('What should this field be called?')?.trim();
              if (label) edit((b) => { b.groups[gi].fields.push({ key: keyFor(label, taken), label: label.slice(0, 160), type: 'text' }); });
            }}><Plus size={14} /> Add field</button>
          </div>
        ))}
        <button type="button" className="cx-button small ag-add" onClick={() => edit((b) => { b.groups.push({ title: 'New group', fields: [] }); })}><Plus size={14} /> Add group</button>
      </section>

      <section className="cx-card">
        <div className="cx-card-head"><div><h2>Clauses</h2><p>Numbers are added for you. Words in {'{{ }}'} are filled from the form.</p></div></div>
        {body.sections.map((s, si) => (
          <details className="ag-item" key={si}>
            <summary><strong>{si + 1}. {s.title}</strong><small>{s.clauses.length} clause{s.clauses.length === 1 ? '' : 's'}</small></summary>
            <div className="ag-group-head">
              <input className="cx-input" aria-label="Section title" value={s.title} maxLength={160} onChange={(e) => edit((b) => { b.sections[si].title = e.target.value; })} />
              <RowTools name={`section ${s.title}`} index={si} count={body.sections.length} onMove={(by) => edit((b) => move(b.sections, si, by))} onRemove={() => removeSection(si)} />
            </div>
            {s.clauses.map((c, ci) => (
              <div className="ag-clause" key={ci}>
                <MarkerText label={`${s.title} clause ${ci + 1}`} body={body} party={party} value={c.text} rows={4} onChange={(text) => edit((b) => { b.sections[si].clauses[ci].text = text; })} />
                <div className="ag-item-foot">
                  <WhenSelect body={body} value={c.when} onChange={(when) => edit((b) => { const x = b.sections[si].clauses[ci]; if (when) x.when = when; else delete x.when; })} />
                  <RowTools name={`clause ${ci + 1}`} index={ci} count={s.clauses.length} onMove={(by) => edit((b) => move(b.sections[si].clauses, ci, by))} onRemove={() => edit((b) => { b.sections[si].clauses.splice(ci, 1); })} />
                </div>
              </div>
            ))}
            <button type="button" className="cx-button small ag-add" onClick={() => edit((b) => { b.sections[si].clauses.push({ text: '' }); })}><Plus size={14} /> Add clause</button>
          </details>
        ))}
        <button type="button" className="cx-button small ag-add" onClick={() => edit((b) => { b.sections.push({ title: 'New section', clauses: [{ text: '' }] }); })}><Plus size={14} /> Add section</button>
      </section>

      <section className="cx-card">
        <div className="cx-card-head"><div><h2>Tables</h2><p>Key terms go under the title and in the email. Schedules go at the end of the contract.</p></div></div>
        {[{ title: 'Key terms', rows: body.summary, max: 8, at: -1 }, ...body.schedules.map((s, i) => ({ title: s.title, rows: s.rows, max: 40, at: i }))].map(({ title, rows, max, at }) => {
          const list = (b: AgreementBody) => (at < 0 ? b.summary : b.schedules[at].rows);
          return (
            <details className="ag-item" key={at}>
              <summary><strong>{at < 0 ? title : `Schedule ${String.fromCharCode(65 + at)}: ${title}`}</strong><small>{rows.length} row{rows.length === 1 ? '' : 's'}</small></summary>
              {at >= 0 ? (
                <div className="ag-group-head">
                  <input className="cx-input" aria-label="Schedule title" value={title} maxLength={160} onChange={(e) => edit((b) => { b.schedules[at].title = e.target.value; })} />
                  <RowTools name={`schedule ${title}`} index={at} count={body.schedules.length} onMove={(by) => edit((b) => move(b.schedules, at, by))} onRemove={() => { if (!rows.length || window.confirm(`Remove “${title}”?`)) edit((b) => { b.schedules.splice(at, 1); }); }} />
                </div>
              ) : null}
              {rows.map((r, ri) => (
                <div className="ag-clause" key={ri}>
                  <input className="cx-input" aria-label={`${title} row ${ri + 1} name`} value={r.label} maxLength={160} onChange={(e) => edit((b) => { list(b)[ri].label = e.target.value; })} />
                  <MarkerText label={`${title}: ${r.label}`} body={body} party={party} value={r.text} rows={2} onChange={(text) => edit((b) => { list(b)[ri].text = text; })} />
                  <div className="ag-item-foot">
                    <WhenSelect body={body} value={r.when} onChange={(when) => edit((b) => { const x = list(b)[ri]; if (when) x.when = when; else delete x.when; })} />
                    <RowTools name={r.label} index={ri} count={rows.length} onMove={(by) => edit((b) => move(list(b), ri, by))} onRemove={() => edit((b) => { list(b).splice(ri, 1); })} />
                  </div>
                </div>
              ))}
              {rows.length < max ? <button type="button" className="cx-button small ag-add" onClick={() => edit((b) => { list(b).push({ label: 'New row', text: '' }); })}><Plus size={14} /> Add row</button> : null}
            </details>
          );
        })}
        {body.schedules.length < 10 ? <button type="button" className="cx-button small ag-add" onClick={() => edit((b) => { b.schedules.push({ title: 'NEW SCHEDULE', rows: [] }); })}><Plus size={14} /> Add schedule</button> : null}
      </section>
    </div>
  );
}
