'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Minus, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { PlanModel, apiRequest, classNames, formatMoney, normalizePlanModel, planSaving } from '../lib';
import { Drawer, EmptyState, Notice, PageHeader, Pill, SkeletonRows, errorText, useMember } from '../ui';
import { Availability, PLAN_FEATURES, PLAN_FEATURE_LABELS, availabilityOf, groupPlans, newPlan, planCode, planProblem, withAvailability } from './plans-lib';

const AVAILABILITY: Array<{ id: Availability; label: string; hint: string }> = [
  { id: 'sale', label: 'On sale', hint: 'Every cafe can see and buy it.' },
  { id: 'existing', label: 'Existing cafes only', hint: 'Cafes already on it can renew. New cafes do not see it.' },
  { id: 'hidden', label: 'Hidden', hint: 'Nobody can buy or renew it. Cafes on it keep it until their period ends.' },
];
const limitText = (plan: PlanModel) => `${plan.pc_limit} ${plan.shared_stations ? 'stations' : 'PCs'}`;

export default function PlanModelsPage() {
  const editable = useMember().can('money.write');
  const [plans, setPlans] = useState<PlanModel[] | null>(null);
  const [editing, setEditing] = useState<{ plan: PlanModel; isNew: boolean } | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const data = await apiRequest<{ models?: PlanModel[] }>('admin/subscription-models');
      setPlans((data.models || []).map(normalizePlanModel)); setError('');
    } catch (e) { setError(errorText(e, 'Could not load the plans.')); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const groups = useMemo(() => groupPlans(plans || []), [plans]);
  const close = useCallback(() => setEditing(null), []);
  const open = (plan: PlanModel) => { setMessage(''); setEditing({ plan, isNew: false }); };
  const create = () => { setMessage(''); setEditing({ plan: newPlan(plans || []), isNew: true }); };
  const done = (models: PlanModel[], text: string) => { setPlans(models.map(normalizePlanModel)); setMessage(text); setError(''); setEditing(null); };

  return (
    <div className="cx-stack">
      <PageHeader title="Plans" actions={editable && plans ? <button type="button" className="cx-button primary" onClick={create}><Plus size={15} /> New plan</button> : null} />
      {!editable ? <Notice>Your role can view plans. Changing them needs a Finance, Admin or Owner account.</Notice> : null}
      <Notice tone="good" onClose={() => setMessage('')}>{message}</Notice>
      {error ? <Notice tone="bad">{error} <button type="button" className="cx-inline-link" onClick={() => void load()}>Try again</button></Notice> : null}

      {!plans ? (error ? null : <section className="cx-card flush"><SkeletonRows rows={5} columns={4} /></section>) : <>
        <section className="plans-group">
          <h2>On sale <small>What cafes see when they choose a plan</small></h2>
          {groups.sale.length ? (
            <div className="plans-cards">{groups.sale.map((plan) => <PlanCard key={plan.code} plan={plan} editable={editable} onOpen={() => open(plan)} />)}</div>
          ) : (
            <div className="cx-card"><EmptyState title="No plan is on sale">Cafes cannot buy a subscription until a plan is on sale.</EmptyState></div>
          )}
        </section>
        <PlanTable title="Existing cafes only" note="Not sold to new cafes" plans={groups.existing} onOpen={open} editable={editable} />
        <PlanTable title="Hidden" note="Drafts and plans you switched off" plans={groups.hidden} onOpen={open} editable={editable} />
      </>}

      {editing ? <PlanEditor key={editing.plan.code || 'new'} {...editing} plans={plans || []} editable={editable} onClose={close} onDone={done} /> : null}
    </div>
  );
}

function PlanCard({ plan, editable, onOpen }: { plan: PlanModel; editable: boolean; onOpen: () => void }) {
  const included = plan.entitlements || [];
  return (
    <article className={classNames('plans-card', plan.popular && 'popular')}>
      <header>
        <h3>{plan.name}</h3>
        {plan.popular ? <Pill tone="accent"><Star size={11} /> Most popular</Pill> : null}
      </header>
      {plan.tagline ? <p>{plan.tagline}</p> : null}
      <div className="plans-price"><strong>{formatMoney(plan.monthly)}</strong><span>/ month</span></div>
      <dl>
        <div><dt>3 months</dt><dd>{formatMoney(plan.quarterly)}</dd></div>
        <div><dt>Yearly</dt><dd>{formatMoney(plan.yearly)}</dd></div>
        <div><dt>Includes</dt><dd>{limitText(plan)}</dd></div>
        <div><dt>Each extra</dt><dd>{plan.extra_pc_monthly ? `${formatMoney(plan.extra_pc_monthly)} / month` : '—'}</dd></div>
        <div><dt>WhatsApp</dt><dd>{plan.whatsapp_messages ? `${plan.whatsapp_messages.toLocaleString('en-IN')} messages / month` : '—'}</dd></div>
      </dl>
      <ul aria-label="Dashboard features">
        {PLAN_FEATURES.map((key) => {
          const on = included.includes(key);
          return <li key={key} className={on ? '' : 'off'}>{on ? <Check size={14} aria-label="Included" /> : <Minus size={14} aria-label="Not included" />}{PLAN_FEATURE_LABELS[key]}</li>;
        })}
      </ul>
      <button type="button" className="cx-button" onClick={onOpen} aria-label={`${editable ? 'Edit' : 'View'} ${plan.name}`}>{editable ? <><Pencil size={14} /> Edit</> : 'View'}</button>
    </article>
  );
}

function PlanTable({ title, note, plans, editable, onOpen }: { title: string; note: string; plans: PlanModel[]; editable: boolean; onOpen: (plan: PlanModel) => void }) {
  if (!plans.length) return null;
  return (
    <section className="plans-group">
      <h2>{title} <small>{note}</small></h2>
      <div className="cx-card flush"><div className="cx-table">
        <div className="cx-tr head cols-plans"><span>Plan</span><span>Monthly</span><span>Yearly</span><span>Limit</span><span>Features</span><span /></div>
        {plans.map((plan) => (
          <button type="button" key={plan.code} className="cx-tr cols-plans" onClick={() => onOpen(plan)}>
            <span><strong>{plan.name}</strong></span>
            <span>{formatMoney(plan.monthly)}<i className="plans-phone"> / month</i></span>
            <span>{formatMoney(plan.yearly)}</span>
            <span>{limitText(plan)}</span>
            <span>{(plan.entitlements || []).length} of {PLAN_FEATURES.length}</span>
            <span className="cx-link">{editable ? 'Edit' : 'View'}</span>
          </button>
        ))}
      </div></div>
    </section>
  );
}

function PlanEditor({ plan, isNew, plans, editable, onClose, onDone }: {
  plan: PlanModel; isNew: boolean; plans: PlanModel[]; editable: boolean; onClose: () => void; onDone: (models: PlanModel[], text: string) => void;
}) {
  const [draft, setDraft] = useState(plan);
  const [lines, setLines] = useState(plan.features.join('\n'));
  const [asking, setAsking] = useState<'discard' | 'delete' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const value = useMemo<PlanModel>(() => ({ ...draft, features: lines.split('\n').map((line) => line.trim()).filter(Boolean) }), [draft, lines]);
  const changed = JSON.stringify(draft) !== JSON.stringify(plan) || lines !== plan.features.join('\n');
  const problem = planProblem(value);
  const availability = availabilityOf(draft);
  const set = (patch: Partial<PlanModel>) => { setDraft((current) => ({ ...current, ...patch })); setError(''); };
  const tryClose = useCallback(() => { if (busy) return; if (changed && editable) setAsking('discard'); else onClose(); }, [busy, changed, editable, onClose]);

  async function save() {
    setBusy(true); setError('');
    // Only this plan is sent, so a problem in another plan can never block the save.
    const model = { ...value, name: value.name.trim(), code: isNew ? planCode(value.name, plans.map((row) => row.code)) : plan.code };
    try {
      const data = await apiRequest<{ models: PlanModel[] }>('admin/subscription-models', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ models: [model] }) });
      onDone(data.models, `${model.name} saved. ${{ sale: 'Cafes can buy it now.', existing: 'Only cafes already on it can renew it.', hidden: 'It is hidden from cafes.' }[availability]}`);
    } catch (e) { setError(errorText(e, 'Could not save the plan.')); setBusy(false); }
  }

  async function remove() {
    setBusy(true); setError('');
    try {
      const data = await apiRequest<{ models?: PlanModel[]; deactivated?: boolean }>(`admin/subscription-models/${encodeURIComponent(plan.code)}`, { method: 'DELETE' });
      onDone(data.models || [], data.deactivated ? `${plan.name} has been used by cafes, so it was hidden instead of deleted.` : `${plan.name} deleted.`);
    } catch (e) { setError(errorText(e, 'Could not delete the plan.')); setBusy(false); setAsking(null); }
  }

  const number = (key: 'pc_limit' | 'monthly' | 'quarterly' | 'yearly' | 'extra_pc_monthly' | 'sort_order' | 'whatsapp_messages', label: string, hint?: string) => (
    <label className="cx-field">{label}
      <input type="number" min="0" inputMode="decimal" placeholder="0" value={draft[key] || ''} onChange={(e) => set({ [key]: Number(e.target.value || 0) })} />
      {hint ? <small>{hint}</small> : null}
    </label>
  );

  return (
    <Drawer title={isNew ? 'New plan' : plan.name} onClose={tryClose} width={620}>
      <fieldset className="cx-fieldset-plain" disabled={!editable || busy}>
        <section className="cx-card">
          <label className="cx-field">Name<input value={draft.name} maxLength={64} autoFocus={isNew} onChange={(e) => set({ name: e.target.value })} placeholder="Growth" /></label>
          <label className="cx-field">Short line under the name<input value={draft.tagline || ''} maxLength={120} onChange={(e) => set({ tagline: e.target.value })} placeholder="For busy cafes that want regulars" /></label>
        </section>

        <section className="cx-card">
          <h2 id="plan-availability">Who can buy it</h2>
          <div className="plans-options" role="radiogroup" aria-labelledby="plan-availability">
            {AVAILABILITY.map((option) => (
              <label key={option.id} className={availability === option.id ? 'active' : ''}>
                <input type="radio" name="availability" checked={availability === option.id} onChange={() => { setDraft((current) => withAvailability(current, option.id)); setError(''); }} />
                <span><strong>{option.label}</strong><small>{option.hint}</small></span>
              </label>
            ))}
          </div>
        </section>

        <section className="cx-card">
          <h2>Price in ₹</h2>
          <div className="cx-form-grid three">
            {number('monthly', 'Monthly')}
            {number('quarterly', '3 months', planSaving(draft.monthly, draft.quarterly, 3))}
            {number('yearly', 'Yearly', planSaving(draft.monthly, draft.yearly, 12))}
          </div>
        </section>

        <section className="cx-card">
          <h2>Size</h2>
          <div className="cx-form-grid">
            {number('pc_limit', draft.shared_stations ? 'Stations included' : 'PCs included', draft.shared_stations ? 'PCs and console TVs together' : 'Console TVs are not counted')}
            {number('extra_pc_monthly', draft.shared_stations ? 'Each extra station, ₹ / month' : 'Each extra PC, ₹ / month')}
          </div>
        </section>

        <section className="cx-card">
          <h2>WhatsApp messages</h2>
          {number('whatsapp_messages', 'Messages included every month', 'Added to the cafe’s balance each paid month, also on 3 month and yearly billing. Unused messages carry over. Cafes already on this plan get a higher number from their next renewal.')}
        </section>

        <section className="cx-card">
          <h2>Dashboard features</h2>
          <div className="plans-features">
            {PLAN_FEATURES.map((key) => {
              const on = (draft.entitlements || []).includes(key);
              return <label key={key} className={on ? 'active' : ''}><input type="checkbox" checked={on} onChange={() => set({ entitlements: on ? (draft.entitlements || []).filter((item) => item !== key) : [...(draft.entitlements || []), key] })} />{PLAN_FEATURE_LABELS[key]}</label>;
            })}
          </div>
        </section>

        <details className="cx-card plans-more">
          <summary>How it looks to cafes</summary>
          <label className="cx-switch"><input type="checkbox" checked={Boolean(draft.popular)} onChange={(e) => set({ popular: e.target.checked })} /><span />Show “Most popular”</label>
          {number('sort_order', 'Position', 'Lower numbers come first')}
          <label className="cx-field">Selling points, one per line<textarea rows={6} value={lines} onChange={(e) => { setLines(e.target.value); setError(''); }} placeholder={'Everything in Starter\nPasses and memberships'} /></label>
        </details>
      </fieldset>

      {editable ? (
        <footer className="plans-footer">
          {error ? <Notice tone="bad">{error}</Notice> : changed && problem ? <Notice tone="warn">{problem}</Notice> : null}
          {asking ? (
            <div className="cx-form-actions">
              <small>{asking === 'delete' ? `Delete ${plan.name}? If a cafe has ever used it, it is hidden instead.` : 'Close without saving your changes?'}</small>
              <button type="button" className="cx-button" disabled={busy} onClick={() => setAsking(null)}>{asking === 'delete' ? 'Keep plan' : 'Keep editing'}</button>
              <button type="button" className="cx-button danger" disabled={busy} onClick={() => (asking === 'delete' ? void remove() : onClose())}>{asking === 'delete' ? (busy ? 'Deleting…' : 'Delete plan') : 'Discard'}</button>
            </div>
          ) : (
            <div className="cx-form-actions">
              {!isNew ? <button type="button" className="cx-button danger-ghost plans-delete" disabled={busy} onClick={() => setAsking('delete')}><Trash2 size={14} /> Delete</button> : null}
              <button type="button" className="cx-button" disabled={busy} onClick={tryClose}>Cancel</button>
              <button type="button" className="cx-button primary" disabled={busy || !changed || Boolean(problem)} onClick={() => void save()}>{busy ? 'Saving…' : isNew ? 'Create plan' : 'Save plan'}</button>
            </div>
          )}
        </footer>
      ) : null}
    </Drawer>
  );
}
