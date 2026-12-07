'use client';

/* Session delay strikes: when a gamer overstays on a PC, cafe staff can push the next booked
   gamer back a few minutes. Each push is a strike against the cafe. Hash sets the rules here
   (global, with per-cafe overrides), sees which cafes keep gamers waiting, and can forgive a
   strike. The rules are enforced by the dashboard service; hfg-onboard forwards these calls. */

import { useCallback, useEffect, useState } from 'react';
import { RefreshCcw, TimerReset } from 'lucide-react';
import { apiRequest, cafeLabel, registeredName } from '../lib';
import { Drawer, EmptyState, Notice, PageHeader, Pill, SearchField, SkeletonRows, errorText, formatDate, relativeTime, useDebounced, useMember } from '../ui';

type Fields = { max_strikes: number | null; window_days: number | null; max_delay_minutes: number | null;
  max_delays_per_booking: number | null; action_at_limit: string | null; warn_at: number | null };
type Overview = { global: Fields; defaults: Fields; overrides: Array<Fields & { vendor_id: number; cafe_name?: string | null; display_name?: string | null }> };
type CafeRow = { vendor_id: number; cafe_name: string | null; display_name: string | null; count: number; limit: number; window_days: number;
  blocked: boolean; flagged: boolean; warning: boolean; has_override: boolean; total: number; last_strike_at: string | null };
type Strike = { id: string; delayed_booking_id: number; console_id: number | null; minutes: number; old_start_at: string | null; new_start_at: string | null;
  actor: string; reason: string | null; created_at: string; forgiven_at: string | null; forgiven_by: string | null; forgive_reason: string | null; counts: boolean };
type Status = { count: number; limit: number; remaining: number; window_days: number; warn_at: number; blocked: boolean; flagged: boolean; warning: boolean };
type CafeDetail = { cafe: { vendor_id: number; cafe_name?: string | null; display_name?: string | null }; status: Status; policy: Fields & { has_override: boolean };
  override: (Fields & { note?: string | null; updated_by?: string | null; updated_at?: string | null }) | null; strikes: Strike[] };

const FIELDS: Array<{ key: keyof Fields; label: string; help: string; min: number; max: number }> = [
  { key: 'max_strikes', label: 'Strikes allowed', help: 'Pushes allowed in the window before pushing is paused.', min: 1, max: 100 },
  { key: 'window_days', label: 'Rolling window (days)', help: 'Strikes older than this stop counting.', min: 1, max: 365 },
  { key: 'max_delay_minutes', label: 'Longest push (minutes)', help: 'How far one push can move the next gamer.', min: 1, max: 60 },
  { key: 'max_delays_per_booking', label: 'Pushes per booking', help: '1 = a booking can be pushed once. 0 turns pushing off.', min: 0, max: 5 },
  { key: 'warn_at', label: 'Warn owner at', help: 'Email the cafe owner at this strike count. Blank = one before the limit.', min: 1, max: 100 },
];
const ACTIONS = [
  { id: 'block_delays', label: 'Pause pushing for the cafe' },
  { id: 'block_delays_and_flag', label: 'Pause pushing and flag the cafe here' },
];
const json = (body: unknown, method = 'PUT') => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const toForm = (f: Partial<Fields> | null | undefined) => Object.fromEntries([...FIELDS.map((x) => [x.key, f?.[x.key] == null ? '' : String(f[x.key])]), ['action_at_limit', f?.action_at_limit || '']]) as Record<string, string>;

function fromForm(form: Record<string, string>, allowBlank: boolean) {
  const out: Record<string, number | string | null> = {};
  for (const field of FIELDS) {
    const raw = (form[field.key] || '').trim();
    if (!raw) { if (allowBlank || field.key === 'warn_at') { out[field.key] = null; continue; } throw new Error(`${field.label} is required.`); }
    const value = Number(raw);
    if (!Number.isInteger(value) || value < field.min || value > field.max) throw new Error(`${field.label} must be a whole number from ${field.min} to ${field.max}.`);
    out[field.key] = value;
  }
  out.action_at_limit = form.action_at_limit || (allowBlank ? null : 'block_delays');
  return out;
}

function statusPill(row: { blocked: boolean; flagged: boolean; warning: boolean }) {
  if (row.flagged) return <Pill tone="bad">Flagged · paused</Pill>;
  if (row.blocked) return <Pill tone="bad">Paused</Pill>;
  if (row.warning) return <Pill tone="warn">Near limit</Pill>;
  return <Pill tone="good">OK</Pill>;
}

function PolicyFields({ form, setForm, disabled, inherit }: { form: Record<string, string>; setForm: (f: Record<string, string>) => void; disabled: boolean; inherit?: Fields }) {
  return (
    <div className="cx-form-grid">
      {FIELDS.map((field) => (
        <label className="cx-field" key={field.key}>{field.label}
          <input type="number" min={field.min} max={field.max} disabled={disabled} value={form[field.key]}
            placeholder={inherit ? `Global: ${inherit[field.key] ?? 'auto'}` : field.key === 'warn_at' ? 'Auto' : ''}
            onChange={(e) => setForm({ ...form, [field.key]: e.target.value })} />
          <small className="cx-muted">{field.help}</small>
        </label>
      ))}
      <label className="cx-field">At the limit
        <select disabled={disabled} value={form.action_at_limit} onChange={(e) => setForm({ ...form, action_at_limit: e.target.value })}>
          {inherit ? <option value="">Global: {ACTIONS.find((a) => a.id === inherit.action_at_limit)?.label}</option> : null}
          {ACTIONS.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
        </select>
      </label>
    </div>
  );
}

function CafeDrawer({ vendorId, global, onClose, onChanged }: { vendorId: number; global: Fields; onClose: () => void; onChanged: () => void }) {
  const { can } = useMember();
  const [detail, setDetail] = useState<CafeDetail | null>(null);
  const [form, setForm] = useState<Record<string, string>>(toForm(null));
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const apply = (data: CafeDetail) => { setDetail(data); setForm(toForm(data.override)); };
  useEffect(() => { apiRequest<CafeDetail>(`admin/delay-strikes/cafes/${vendorId}`).then(apply).catch((e) => setError(errorText(e, 'Could not load this cafe.'))); }, [vendorId]);

  const run = async (fn: () => Promise<CafeDetail>, done: string) => {
    setBusy(true); setError(''); setNotice('');
    try { apply(await fn()); setNotice(done); onChanged(); } catch (e) { setError(errorText(e, 'Could not save.')); } finally { setBusy(false); }
  };
  const saveOverride = () => run(() => apiRequest<CafeDetail>(`admin/delay-strikes/cafes/${vendorId}/policy`, json(fromForm(form, true))), 'Cafe rules saved. They apply to the next push.');
  const removeOverride = () => run(() => apiRequest<CafeDetail>(`admin/delay-strikes/cafes/${vendorId}/policy`, { method: 'DELETE' }), 'This cafe now follows the global rules.');
  const forgive = (strike: Strike) => run(() => apiRequest<CafeDetail>(`admin/delay-strikes/strikes/${strike.id}/forgive`, json({ reason: reasons[strike.id] || '' }, 'POST')), 'Strike forgiven. It no longer counts.');

  const name = detail ? cafeLabel({ ...detail.cafe, vendor_id: vendorId }) : `Cafe #${vendorId}`;
  return (
    <Drawer title={name} subtitle={detail ? `#${vendorId}${registeredName(detail.cafe) ? ` · Registered as ${registeredName(detail.cafe)}` : ''}` : undefined} onClose={onClose}>
      <div className="cx-stack">
        <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
        <Notice tone="good" onClose={() => setNotice('')}>{notice}</Notice>
        {!detail ? <SkeletonRows rows={4} columns={3} /> : <>
          <section className="cx-card">
            <div className="cx-card-head"><div><h2>Now</h2></div>{statusPill(detail.status)}</div>
            <dl className="cx-kv">
              <div><dt>Strikes counting</dt><dd>{detail.status.count} of {detail.status.limit} in the last {detail.status.window_days} days</dd></div>
              <div><dt>Owner warned at</dt><dd>{detail.status.warn_at}</dd></div>
              <div><dt>Longest push</dt><dd>{detail.policy.max_delay_minutes} min · {detail.policy.max_delays_per_booking === 0 ? 'pushing off' : `${detail.policy.max_delays_per_booking} per booking`}</dd></div>
            </dl>
          </section>
          <section className="cx-card">
            <div className="cx-card-head"><div><h2>Rules for this cafe</h2><p className="cx-muted">Leave a field blank to use the global value.</p></div></div>
            <PolicyFields form={form} setForm={setForm} disabled={!can('settings.write') || busy} inherit={global} />
            {detail.override?.updated_by ? <small className="cx-muted">Last changed by {detail.override.updated_by} {relativeTime(detail.override.updated_at)}</small> : null}
            {can('settings.write') ? <div className="cx-form-actions">
              {detail.override ? <button className="cx-button ghost" disabled={busy} onClick={() => void removeOverride()}>Use global rules</button> : null}
              <button className="cx-button primary" disabled={busy} onClick={() => void saveOverride()}>{busy ? 'Saving…' : 'Save cafe rules'}</button>
            </div> : <small className="cx-muted">Changing rules needs an Admin or Owner account.</small>}
          </section>
          <section className="cx-card">
            <div className="cx-card-head"><div><h2>Strike history</h2></div></div>
            {!detail.strikes.length ? <EmptyState title="No strikes">This cafe has never pushed a booked gamer back.</EmptyState> : (
              <div className="cx-list">
                {detail.strikes.map((s) => (
                  <article key={s.id} className="cx-card" style={{ opacity: s.counts ? 1 : 0.7 }}>
                    <div className="cx-card-head">
                      <div><strong>Booking #{s.delayed_booking_id} pushed {s.minutes} min</strong>
                        <p className="cx-muted">{formatDate(s.created_at, true)} · by {s.actor}{s.reason ? ` · “${s.reason}”` : ''}</p></div>
                      {s.forgiven_at ? <Pill tone="neutral">Forgiven</Pill> : s.counts ? <Pill tone="warn">Counts</Pill> : <Pill tone="neutral">Expired</Pill>}
                    </div>
                    {s.forgiven_at ? <small className="cx-muted">Forgiven by {s.forgiven_by} {relativeTime(s.forgiven_at)}: {s.forgive_reason}</small>
                      : can('cafes.write') ? <div className="cx-form-actions">
                        <input className="cx-input" aria-label="Reason to forgive" placeholder="Why forgive? (required)" maxLength={500}
                          value={reasons[s.id] || ''} onChange={(e) => setReasons({ ...reasons, [s.id]: e.target.value })} />
                        <button className="cx-button" disabled={busy || (reasons[s.id] || '').trim().length < 3} onClick={() => void forgive(s)}>Forgive</button>
                      </div> : null}
                  </article>
                ))}
              </div>
            )}
          </section>
        </>}
      </div>
    </Drawer>
  );
}

export default function DelayStrikesPage() {
  const { can } = useMember();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [form, setForm] = useState<Record<string, string>>(toForm(null));
  const [cafes, setCafes] = useState<CafeRow[] | null>(null);
  const [search, setSearch] = useState(''); const debounced = useDebounced(search);
  const [openId, setOpenId] = useState<number | null>(null); const [lookup, setLookup] = useState('');
  const [busy, setBusy] = useState(false); const [loading, setLoading] = useState(false);
  const [error, setError] = useState(''); const [notice, setNotice] = useState('');

  const loadCafes = useCallback(async () => {
    setLoading(true);
    try { setCafes((await apiRequest<{ cafes: CafeRow[] }>(`admin/delay-strikes/cafes${debounced ? `?q=${encodeURIComponent(debounced)}` : ''}`)).cafes); }
    catch (e) { setError(errorText(e, 'Could not load cafes.')); setCafes([]); } finally { setLoading(false); }
  }, [debounced]);
  const loadPolicy = useCallback(async () => {
    try { const data = await apiRequest<Overview>('admin/delay-strikes/policy'); setOverview(data); setForm(toForm(data.global)); }
    catch (e) { setError(errorText(e, 'Could not load the rules.')); }
  }, []);
  useEffect(() => { void loadPolicy(); }, [loadPolicy]);
  useEffect(() => { void loadCafes(); }, [loadCafes]);

  const save = async () => {
    setBusy(true); setError(''); setNotice('');
    try { const data = await apiRequest<Overview>('admin/delay-strikes/policy', json(fromForm(form, false))); setOverview(data); setForm(toForm(data.global)); setNotice('Global rules saved. They apply to the next push at every cafe without its own rules.'); }
    catch (e) { setError(errorText(e, 'Could not save the rules.')); } finally { setBusy(false); }
  };
  const openLookup = () => { const id = Number(lookup.trim().replace(/^#/, '')); if (Number.isInteger(id) && id > 0) { setOpenId(id); setLookup(''); } else setError('Enter a cafe ID, for example 42.'); };

  return (
    <div className="cx-stack">
      <PageHeader title="Session delay strikes" description="Rules for cafes that push a booked gamer back to let the current gamer play on."
        actions={<button className="cx-button ghost" onClick={() => { void loadPolicy(); void loadCafes(); }} disabled={loading}><RefreshCcw size={15} className={loading ? 'spin' : ''} /> Refresh</button>} />
      <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
      <Notice tone="good" onClose={() => setNotice('')}>{notice}</Notice>

      <section className="cx-card">
        <div className="cx-card-head"><div><h2><TimerReset size={16} /> Global rules</h2>
          <p className="cx-muted">When a gamer overstays, cafe staff can ask the next booked gamer to come a few minutes later. That gamer keeps their full time and gets an email; the cafe gets a strike.</p></div></div>
        {!overview ? <SkeletonRows rows={2} columns={3} /> : <>
          <PolicyFields form={form} setForm={setForm} disabled={!can('settings.write') || busy} />
          {can('settings.write') ? <div className="cx-form-actions"><button className="cx-button primary" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save global rules'}</button></div>
            : <small className="cx-muted">Changing rules needs an Admin or Owner account.</small>}
        </>}
      </section>

      <div className="cx-toolbar">
        <div className="cx-toolbar-right">
          <SearchField value={search} onChange={setSearch} placeholder="Cafe name or ID" />
          <input className="cx-input" aria-label="Open a cafe by ID" placeholder="Cafe ID" value={lookup} onChange={(e) => setLookup(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') openLookup(); }} style={{ width: 110 }} />
          <button className="cx-button" onClick={openLookup}>Open cafe</button>
        </div>
      </div>

      <section className="cx-card flush">
        <div className="cx-table">
          <div className="cx-tr head cols-strikes"><span>Cafe</span><span>Counting</span><span>All time</span><span>Status</span><span>Rules</span><span>Last strike</span></div>
          {cafes === null ? <SkeletonRows rows={6} columns={6} /> : cafes.map((cafe) => (
            <button type="button" className="cx-tr cols-strikes" key={cafe.vendor_id} onClick={() => setOpenId(cafe.vendor_id)}>
              <span className="cx-cell-main"><strong>{cafeLabel(cafe)}</strong><small>#{cafe.vendor_id}</small></span>
              <span>{cafe.count} of {cafe.limit} <small className="cx-muted">/ {cafe.window_days} d</small></span>
              <span>{cafe.total}</span>
              <span>{statusPill(cafe)}</span>
              <span>{cafe.has_override ? <Pill tone="accent">Own rules</Pill> : <small className="cx-muted">Global</small>}</span>
              <span>{cafe.last_strike_at ? relativeTime(cafe.last_strike_at) : '—'}</span>
            </button>
          ))}
          {cafes && !cafes.length && !loading ? <EmptyState title={debounced ? 'No cafes match' : 'No strikes yet'}>
            {debounced ? 'Try another name or ID.' : 'Cafes appear here after their first push or when they get their own rules. Open a cafe by ID to set rules for it.'}</EmptyState> : null}
        </div>
      </section>

      {openId && overview ? <CafeDrawer vendorId={openId} global={overview.global} onClose={() => setOpenId(null)} onChanged={() => void loadCafes()} /> : null}
    </div>
  );
}
