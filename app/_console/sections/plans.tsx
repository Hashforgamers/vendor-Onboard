'use client';

import { useCallback, useEffect, useState } from 'react';
import { PlanModel, apiRequest, classNames, formatMoney, normalizePlanModel, planSaving } from '../lib';
import { useMember } from '../ui';

const PLAN_FEATURE_LABELS: Record<string, string> = {
  kiosk: 'PC kiosk', pricing: 'Console pricing', cafe_wallet: 'Cafe wallet',
  passes: 'Pass management', food: 'Extra Services', analytics: 'Reports & analytics',
  tournaments: 'Tournaments', staff: 'Staff management',
  insights: 'Owner analytics & growth coach', marketing: 'Instagram & Meta ads',
};
const PLAN_FEATURES = Object.keys(PLAN_FEATURE_LABELS);
const unitName = (plan: Pick<PlanModel, 'shared_stations'>) => (plan.shared_stations ? 'Stations (PCs + console TVs)' : 'PCs');

export default function PlanModelsPage() {
  const emptyPlan = { code: '', name: '', enabled: false, pc_limit: 0, monthly: 0, quarterly: 0, yearly: 0, features: [] as string[], extra_pc_monthly: 0, entitlements: [] as string[], tagline: '', popular: false, shared_stations: true };
  const editable = useMember().can('money.write');
  const [planTab, setPlanTab] = useState<'list' | 'create'>('list');
  const [plans, setPlans] = useState<PlanModel[]>([]);
  const [newPlan, setNewPlan] = useState(emptyPlan);
  const [newFeatures, setNewFeatures] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setPlans(((await apiRequest<{ models?: PlanModel[] }>('admin/subscription-models')).models || []).map(normalizePlanModel)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to load plan models.'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const update = (code: string, key: keyof PlanModel, value: string | boolean) => setPlans((rows) => rows.map((plan) => plan.code === code ? { ...plan, [key]: typeof value === 'string' && ['pc_limit', 'monthly', 'quarterly', 'yearly', 'extra_pc_monthly', 'sort_order'].includes(key) ? Number(value || 0) : value } : plan));
  const updateFeatures = (code: string, value: string) => setPlans((rows) => rows.map((plan) => plan.code === code ? { ...plan, features: value.split('\n').map((item) => item.trim()).filter(Boolean) } : plan));
  const normalizePlanCode = (value: string) => value.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');

  const addPlan = () => {
    setError('');
    const code = normalizePlanCode(newPlan.code);
    if (!code || !newPlan.name.trim()) {
      setError('Plan code and name are required.');
      return;
    }
    if (plans.some((plan) => plan.code === code)) {
      setError('A plan with this code already exists.');
      return;
    }
    setPlans((rows) => [...rows, { ...newPlan, code, name: newPlan.name.trim(), features: newFeatures.split('\n').map((item) => item.trim()).filter(Boolean) }]);
    setNewPlan(emptyPlan);
    setNewFeatures('');
    setPlanTab('list');
    setMessage('Plan added to the list. Select Save all plans to save your changes.');
  };

  const save = async () => {
    setMessage(''); setError('');
    try {
      await apiRequest('admin/subscription-models', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ models: plans }) });
      setMessage('Plans saved. Active packages are now available for cafes to purchase; drafts remain hidden.');
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to save plan models.'); }
  };

  const removePlan = async (plan: PlanModel) => {
    setMessage(''); setError('');
    if (!window.confirm(`Delete ${plan.name}? Plans with subscription history will be marked inactive instead.`)) return;
    try {
      const result = await apiRequest<{ models?: PlanModel[]; message?: string; deactivated?: boolean }>(`admin/subscription-models/${encodeURIComponent(plan.code)}`, { method: 'DELETE' });
      setPlans((result.models || []).map(normalizePlanModel));
      setMessage(result.message || (result.deactivated ? 'Plan marked inactive.' : 'Plan deleted.'));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to delete plan.');
    }
  };

  return (
    <section className="page-stack plans-page">
      <div className="hero-row compact-hero"><div><h1>Subscription Plans</h1><p>Design packages, set prices, choose dashboard features, then activate them for cafes to purchase.</p></div><div className="inline-actions">{planTab === 'list' && <><button disabled={loading} onClick={load}>Refresh</button>{editable ? <button className="action-button primary" disabled={loading || !plans.length} onClick={() => void save()}>Save all plans</button> : null}</>}</div></div>
      <nav className="tabs-row" aria-label="Subscription sections">
        <button type="button" className={planTab === 'list' ? 'active' : ''} aria-pressed={planTab === 'list'} onClick={() => setPlanTab('list')}>Plan listing</button>
        {editable ? <button type="button" className={planTab === 'create' ? 'active' : ''} aria-pressed={planTab === 'create'} onClick={() => setPlanTab('create')}>Create plan</button> : null}
      </nav>
      {!editable ? <div className="action-notice">Your role can view plans. Changing prices or features needs a Finance, Admin or Owner account.</div> : null}
      {message ? <div className="action-notice good">{message}</div> : null}{error ? <div className="action-notice bad">{error}</div> : null}
      {planTab === 'create' && editable && <>
      <div className="action-notice">Create a base package and higher-priced packages with Extra Services or Tournaments enabled. The prices below are the total package prices, not automatic per-feature surcharges. Draft plans are hidden from cafes. Activate and save a plan to publish it.</div>
      <section className="e2e-card">
        <div className="mini-row"><h3>Create Plan</h3><button onClick={addPlan}>Add to plan listing</button></div>
        <div className="form-grid-compact four">
          <label>Code<input value={newPlan.code} onChange={(e) => setNewPlan((plan) => ({ ...plan, code: normalizePlanCode(e.target.value) }))} placeholder="custom_plan" /></label>
          <label>Name<input value={newPlan.name} onChange={(e) => setNewPlan((plan) => ({ ...plan, name: e.target.value }))} placeholder="Custom Plan" /></label>
          <label>{unitName(newPlan)}<input type="number" min="0" value={newPlan.pc_limit} onChange={(e) => setNewPlan((plan) => ({ ...plan, pc_limit: Number(e.target.value || 0) }))} /></label>
          <label>Status<select value={newPlan.enabled ? 'active' : 'inactive'} onChange={(e) => setNewPlan((plan) => ({ ...plan, enabled: e.target.value === 'active' }))}><option value="active">Active</option><option value="inactive">Inactive</option></select></label>
          <label>Monthly<input type="number" min="0" value={newPlan.monthly} onChange={(e) => setNewPlan((plan) => ({ ...plan, monthly: Number(e.target.value || 0) }))} /></label>
          <label>Quarterly<input type="number" min="0" value={newPlan.quarterly} onChange={(e) => setNewPlan((plan) => ({ ...plan, quarterly: Number(e.target.value || 0) }))} /><small>{planSaving(newPlan.monthly, newPlan.quarterly, 3)}</small></label>
          <label>Yearly<input type="number" min="0" value={newPlan.yearly} onChange={(e) => setNewPlan((plan) => ({ ...plan, yearly: Number(e.target.value || 0) }))} /><small>{planSaving(newPlan.monthly, newPlan.yearly, 12)}</small></label>
        </div>
        <label>Tagline<input maxLength={120} value={newPlan.tagline} onChange={(e) => setNewPlan((plan) => ({ ...plan, tagline: e.target.value }))} placeholder="For busy cafes that want regulars" /></label>
        <label>Extra station price / month (INR)<input type="number" min="0" step="0.01" value={newPlan.extra_pc_monthly} onChange={e=>setNewPlan(plan=>({...plan,extra_pc_monthly:Number(e.target.value)}))}/></label>
        <fieldset className="plan-features"><legend>Dashboard features included</legend>{PLAN_FEATURES.map(feature=><label key={feature}><input type="checkbox" checked={newPlan.entitlements.includes(feature)} onChange={e=>setNewPlan(plan=>({...plan,entitlements:e.target.checked?[...plan.entitlements,feature]:plan.entitlements.filter(f=>f!==feature)}))}/>{PLAN_FEATURE_LABELS[feature] || feature}</label>)}</fieldset>
        <label>Feature descriptions<textarea value={newFeatures} onChange={(e) => setNewFeatures(e.target.value)} placeholder="One feature per line" /></label>
      </section>
      </>}
      {planTab === 'list' && <>
      {loading ? <p role="status">Loading plans...</p> : !error && !plans.length ? <section className="e2e-card"><p>No subscription plans yet.</p>{editable ? <button className="action-button primary" onClick={() => setPlanTab('create')}>Create your first plan</button> : null}</section> : null}
      <div className="plan-grid">{plans.map((plan) => <details className="e2e-card plan-list-item" key={plan.code}><summary><div className="mini-row"><h3>{plan.name}</h3><b className={classNames('status-pill', !plan.enabled ? 'bad' : plan.legacy ? 'neutral' : 'good')}>{plan.popular ? '★ ' : ''}{!plan.enabled ? 'Draft / inactive' : plan.legacy ? 'Existing cafes only' : 'Active — available to cafes'}</b></div><p className="plan-summary">{plan.pc_limit} {plan.shared_stations ? 'stations' : 'PCs'} · {formatMoney(Number(plan.monthly || 0), '₹')} / month · {formatMoney(Number(plan.yearly || 0), '₹')} / year · {(plan.entitlements || []).length} features</p><span className="plan-edit-hint">{editable ? 'View & edit plan' : 'View plan'}</span></summary><fieldset className="cx-fieldset-plain" disabled={!editable}><div className="form-grid-compact two"><label>Name<input value={plan.name} onChange={(e) => update(plan.code, 'name', e.target.value)} /></label><label>Status<select value={plan.enabled ? 'active' : 'inactive'} onChange={(e) => update(plan.code, 'enabled', e.target.value === 'active')}><option value="inactive">Draft / inactive — hidden</option><option value="active">Active — available to cafes</option></select></label></div><small>{plan.code}</small><div className="form-grid-compact two"><label>Tagline<input maxLength={120} value={plan.tagline || ''} onChange={(e) => update(plan.code, 'tagline', e.target.value)} /></label><label>Position in the list<input type="number" value={plan.sort_order ?? 0} onChange={(e) => update(plan.code, 'sort_order', e.target.value)} /></label></div><div className="plan-features"><label><input type="checkbox" checked={Boolean(plan.popular)} onChange={(e) => update(plan.code, 'popular', e.target.checked)} />Show “Most popular”</label><label><input type="checkbox" checked={Boolean(plan.legacy)} onChange={(e) => update(plan.code, 'legacy', e.target.checked)} />Existing cafes only (not sold to new cafes)</label></div><div className="form-grid-compact four"><label>{unitName(plan)}<input type="number" min="0" value={plan.pc_limit} onChange={(e) => update(plan.code, 'pc_limit', e.target.value)} /></label><label>Monthly<input type="number" min="0" value={plan.monthly} onChange={(e) => update(plan.code, 'monthly', e.target.value)} /></label><label>Quarterly<input type="number" min="0" value={plan.quarterly} onChange={(e) => update(plan.code, 'quarterly', e.target.value)} /><small>{planSaving(plan.monthly, plan.quarterly, 3)}</small></label><label>Yearly<input type="number" min="0" value={plan.yearly} onChange={(e) => update(plan.code, 'yearly', e.target.value)} /><small>{planSaving(plan.monthly, plan.yearly, 12)}</small></label></div><div className="form-grid-compact two"><label>Extra station price / month (INR)<input type="number" min="0" step="0.01" value={plan.extra_pc_monthly||0} onChange={e=>update(plan.code,'extra_pc_monthly',e.target.value)}/></label></div><fieldset className="plan-features"><legend>Dashboard features included</legend>{PLAN_FEATURES.map(feature=><label key={feature}><input type="checkbox" checked={(plan.entitlements||[]).includes(feature)} onChange={e=>setPlans(rows=>rows.map(p=>p.code===plan.code?{...p,entitlements:e.target.checked?[...(p.entitlements||[]),feature]:(p.entitlements||[]).filter(f=>f!==feature)}:p))}/>{PLAN_FEATURE_LABELS[feature] || feature}</label>)}</fieldset><div className="plan-descriptions"><label>Feature descriptions, one per line<textarea value={(plan.features || []).join('\n')} onChange={(e) => updateFeatures(plan.code, e.target.value)} /></label></div>{editable ? <div className="inline-actions"><button onClick={() => void save()}>Save</button><button className="danger" onClick={() => void removePlan(plan)}>Delete</button></div> : null}</fieldset></details>)}</div>
      </>}
    </section>
  );
}
