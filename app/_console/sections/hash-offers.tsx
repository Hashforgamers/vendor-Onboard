'use client';

/* Offers that Hash runs: a discount on cafe bookings across many cafes at once, coupon codes in the marketplace,
   and vouchers for single gamers. hfg-booking owns the first and the last (services/hash_offers.py). */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Plus, RefreshCcw } from 'lucide-react';
import { apiRequest, classNames } from '../lib';
import type { SectionProps } from '../shell';
import { Drawer, EmptyState, Notice, PageHeader, Pager, Pill, SearchField, Segmented, SkeletonRows, Tabs, errorText, formatDate, useDebounced, useMember } from '../ui';
import { indiaToday, rupees } from './cafe-bookings-lib';
import { MarketOfferList } from './market-offers';

type Tab = 'bookings' | 'marketplace' | 'vouchers' | 'other';
type State = 'running' | 'scheduled' | 'ended';
type RunCafe = { offer_id: number; vendor_id: number; cafe_name: string; status: State };
type Run = { id: number; name: string; percent_off: number; created_by: string; starts_at: string; ends_at: string; status: State; cafes: RunCafe[] };
type CafeOffer = { offer_id: number; vendor_id: number; cafe_name: string; name: string; percent_off: number; starts_at: string; ends_at: string; status: State };
type Cafe = { vendor_id: number; cafe_name: string; from_price: number | null; devices: number };
type AppOffers = { ready: boolean; runs: Run[]; cafe_offers: CafeOffer[]; cafes: Cafe[] };
type Voucher = { id: number; code: string; discount_percentage: number; created_at: string | null; gamer: string; reason: string | null; created_by: string | null; redeemed_at: string | null; source: 'hash' | 'referral'; state: 'active' | 'used' | 'cancelled' };
type VoucherPage = { vouchers: Voucher[]; counts: { active: number; total: number; redeemed: number }; page: number; pages: number; total: number; per_page: number };
type Gamer = { user_id: number; name: string; game_username: string | null; phone: string | null; email: string | null };

const TONE: Record<State, string> = { running: 'good', scheduled: 'accent', ended: 'neutral' };
const LABEL: Record<State, string> = { running: 'Running', scheduled: 'Starts later', ended: 'Ended' };
const json = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const cafes = (n: number) => `${n.toLocaleString('en-IN')} ${n === 1 ? 'cafe' : 'cafes'}`;
const dates = (o: { starts_at: string; ends_at: string }) => `${formatDate(o.starts_at, true)} to ${formatDate(o.ends_at, true)}`;

export default function HashOffers({ tab, navigate }: SectionProps) {
  const { inArea } = useMember();
  const tabs: Array<{ id: Tab; label: string; hidden?: boolean }> = [
    { id: 'bookings', label: 'Cafe bookings', hidden: !inArea('cafes') },
    { id: 'marketplace', label: 'Marketplace', hidden: !inArea('marketplace') },
    { id: 'vouchers', label: 'Gamer vouchers', hidden: !inArea('cafes') },
    { id: 'other', label: 'Offers to cafes', hidden: !inArea('cafes') },
  ];
  const shown = tabs.filter((t) => !t.hidden);
  const [active, setActive] = useState<Tab>(shown.find((t) => t.id === tab)?.id || shown[0].id);
  return (
    <div className="cx-stack">
      <PageHeader title="Offers from Hash" />
      <Tabs value={active} onChange={setActive} tabs={tabs} />
      {active === 'bookings' ? <BookingOffers /> : active === 'marketplace' ? <MarketOfferList embedded /> : active === 'vouchers' ? <Vouchers /> : (
        <div className="cx-link-grid">
          <button type="button" className="cx-link-card" onClick={() => navigate('winback')}><strong>Win back a cafe</strong><small>Offer free months or a lower price to a cafe that left.</small><ArrowRight size={15} /></button>
          <button type="button" className="cx-link-card" onClick={() => navigate('plans')}><strong>Change plan prices</strong><small>What every cafe pays for its plan.</small><ArrowRight size={15} /></button>
          <button type="button" className="cx-link-card" onClick={() => navigate('cafes')}><strong>Give one cafe a better plan</strong><small>Open the cafe, then its Plan tab.</small><ArrowRight size={15} /></button>
        </div>
      )}
    </div>
  );
}

/* ---------- cafe bookings ---------- */

function BookingOffers() {
  const editable = useMember().can('settings.write');
  const [data, setData] = useState<AppOffers | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(''); const [notice, setNotice] = useState<React.ReactNode>(null);
  const [creating, setCreating] = useState(false); const [openRun, setOpenRun] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await apiRequest<AppOffers>('admin/app-offers')); setError(''); }
    catch (e) { setError(errorText(e, 'Could not load the offers.')); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const close = useCallback(() => setCreating(false), []);
  const closeRun = useCallback(() => setOpenRun(null), []);
  const end = async (run: Run, cafe?: RunCafe) => {
    if (!window.confirm(cafe ? `End ${run.name} at ${cafe.cafe_name}?` : `End ${run.name} at every cafe? Bookings already made keep their price.`)) return;
    setBusy(true); setError('');
    try { const { ended } = await apiRequest<{ ended: number }>(`admin/app-offers/${run.id}/end`, json(cafe ? { vendor_id: cafe.vendor_id } : {})); setNotice(`${run.name} ended at ${cafes(ended)}.`); await load(); }
    catch (e) { setError(errorText(e, 'Could not end the offer.')); } finally { setBusy(false); }
  };
  const run = data?.runs.find((r) => r.id === openRun);
  return (
    <div className="cx-stack">
      <div className="cx-toolbar"><p className="cx-muted">A percentage off online bookings, at as many cafes as you choose.</p><div className="cx-toolbar-right">
        <button className="cx-button ghost" disabled={loading} onClick={() => void load()}><RefreshCcw size={15} className={loading ? 'spin' : ''} /> Refresh</button>
        {editable && data?.ready ? <button className="cx-button primary" onClick={() => setCreating(true)}><Plus size={15} /> Run an offer</button> : null}</div></div>
      <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
      <Notice tone="good" onClose={() => setNotice(null)}>{notice}</Notice>
      {data && !data.ready ? <Notice tone="warn">Cafe offers are not set up in the booking database yet, so none can run.</Notice> : null}
      {!data ? (error ? null : <section className="cx-card flush"><SkeletonRows rows={4} columns={4} /></section>) : <>
        <section className="cx-card flush">
          <div className="cx-card-head padded"><h2>Run by Hash</h2></div>
          {data.runs.map((r) => <div className="st-row" key={r.id}>
            <button type="button" className="cx-cell-main" onClick={() => setOpenRun(r.id)}><strong>{r.name}<em>{r.percent_off}% off</em></strong><small>{cafes(r.cafes.length)}, by {r.created_by}</small></button>
            <span className="st-facts"><Pill tone={TONE[r.status]}>{LABEL[r.status]}</Pill><small>{dates(r)}</small></span>
            <span className="cx-row-actions">{editable && r.status !== 'ended' ? <button className="cx-button small danger-ghost" disabled={busy} onClick={() => void end(r)}>End</button> : null}</span>
          </div>)}
          {!data.runs.length ? <EmptyState title="No offers from Hash yet">Gamers see the lower price in the app and on the website as soon as an offer starts.</EmptyState> : null}
        </section>
        {data.cafe_offers.length ? <section className="cx-card flush">
          <div className="cx-card-head padded"><h2>Run by the cafes themselves</h2></div>
          {data.cafe_offers.map((o) => <div className="st-row" key={o.offer_id}>
            <span className="cx-cell-main"><strong>{o.cafe_name}<em>{o.percent_off}% off</em></strong><small>{o.name}</small></span>
            <span className="st-facts"><Pill tone={TONE[o.status]}>{LABEL[o.status]}</Pill><small>{dates(o)}</small></span><span />
          </div>)}
        </section> : null}
      </>}
      {creating && data ? <RunDrawer cafes={data.cafes} taken={takenBy(data)} onClose={close} onSaved={(text) => { setCreating(false); setNotice(text); void load(); }} /> : null}
      {run ? <Drawer title={run.name} subtitle={`${run.percent_off}% off, ${dates(run)}`} onClose={closeRun} width={560}>
        <section className="cx-card flush">{run.cafes.map((c) => <div className="st-row" key={c.offer_id}><span className="cx-cell-main"><strong>{c.cafe_name}</strong></span><span className="st-facts"><Pill tone={TONE[c.status]}>{LABEL[c.status]}</Pill></span>
          <span className="cx-row-actions">{editable && c.status !== 'ended' ? <button className="cx-button small danger-ghost" disabled={busy} onClick={() => void end(run, c)}>End here</button> : null}</span></div>)}</section>
      </Drawer> : null}
    </div>
  );
}

/** The offer each cafe already has, now or later. A cafe can have one at a time, so an overlapping run leaves it out. */
function takenBy(data: AppOffers) {
  const taken = new Map<number, string>();
  const add = (vendor: number, name: string, o: { percent_off: number; starts_at: string; ends_at: string }) => taken.set(vendor, `Has ${name}, ${o.percent_off}% off, ${formatDate(o.starts_at)} to ${formatDate(o.ends_at)}`);
  for (const run of data.runs) for (const cafe of run.cafes) if (cafe.status !== 'ended') add(cafe.vendor_id, run.name, run);
  for (const own of data.cafe_offers) if (own.status !== 'ended') add(own.vendor_id, own.name, own);
  return taken;
}

/** One moment in India as the value of a datetime-local input. */
const indiaLocal = (at: Date) => new Date(at.getTime() + 330 * 60_000).toISOString().slice(0, 16);

function RunDrawer({ cafes: all, taken, onClose, onSaved }: { cafes: Cafe[]; taken: Map<number, string>; onClose: () => void; onSaved: (text: React.ReactNode) => void }) {
  const [form, setForm] = useState({ name: '', percent: '', starts: indiaLocal(new Date()), ends: `${indiaToday(new Date(Date.now() + 7 * 86_400_000))}T23:59` });
  const [picked, setPicked] = useState<Set<number>>(new Set()); const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  const shown = useMemo(() => { const q = search.trim().toLowerCase(); return all.filter((c) => !q || c.cafe_name.toLowerCase().includes(q)); }, [all, search]);
  const allShown = shown.length > 0 && shown.every((c) => picked.has(c.vendor_id));
  const toggle = (ids: number[], on: boolean) => setPicked((now) => { const next = new Set(now); ids.forEach((id) => (on ? next.add(id) : next.delete(id))); return next; });
  const percent = Number(form.percent);
  const example = all.find((c) => picked.has(c.vendor_id) && c.from_price);
  const save = async (event: React.FormEvent) => {
    event.preventDefault(); setError('');
    if (!picked.size) return setError('Choose at least one cafe.');
    if (form.ends <= form.starts) return setError('The offer must end after it starts.');
    if (!window.confirm(`Take ${percent}% off online bookings at ${cafes(picked.size)}?`)) return;
    setBusy(true);
    try {
      const result = await apiRequest<{ created: number; skipped: Array<{ vendor_id: number; cafe_name: string; reason: string }> }>('admin/app-offers', json({ vendor_ids: [...picked], name: form.name.trim(), percent_off: percent, starts_at: form.starts, ends_at: form.ends }));
      onSaved(<>{form.name.trim()} is set for {cafes(result.created)}.{result.skipped.length ? <> Left out: {result.skipped.map((s) => `${s.cafe_name} (${s.reason})`).join(', ')}.</> : null}</>);
    } catch (e) { setError(errorText(e, 'Could not start the offer.')); setBusy(false); }
  };
  return (
    <Drawer title="Run an offer on cafe bookings" onClose={onClose}>
      <form className="cx-stack" onSubmit={save}>
        <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
        <section className="cx-card">
          <div className="cx-form-grid">
            <label className="cx-field">Name gamers see<input required maxLength={60} value={form.name} onChange={set('name')} placeholder="New Year Rush" /></label>
            <label className="cx-field">Percent off<input required type="number" min={1} max={90} value={form.percent} onChange={set('percent')} /></label>
            <label className="cx-field">Starts, India time<input required type="datetime-local" value={form.starts} onChange={set('starts')} /></label>
            <label className="cx-field">Ends, India time<input required type="datetime-local" value={form.ends} onChange={set('ends')} /></label>
          </div>
          <p className="cx-muted">{example && percent > 0 && percent <= 90 ? `For example, ${example.cafe_name} goes from ${rupees(example.from_price!)} to ${rupees(Math.round(example.from_price! * (100 - percent)) / 100)}. ` : ''}The cafe earns the lower price, Hash does not add the difference. Cafes see the offer in their dashboard and can end it, so tell them first.</p>
        </section>
        <section className="cx-card">
          <div className="cx-card-head"><h2>Cafes{picked.size ? `, ${picked.size} chosen` : ''}</h2><button type="button" className="cx-link" disabled={!shown.length} onClick={() => toggle(shown.map((c) => c.vendor_id), !allShown)}>{allShown ? 'Clear' : search.trim() ? 'Choose all found' : 'Choose all'}</button></div>
          <SearchField value={search} onChange={setSearch} placeholder="Cafe name" />
          <div className="mk-picks">{shown.map((c) => <label className="cx-check" key={c.vendor_id}><input type="checkbox" checked={picked.has(c.vendor_id)} onChange={(e) => toggle([c.vendor_id], e.target.checked)} /> <span>{c.cafe_name}<small>{c.from_price ? `From ${rupees(c.from_price)}` : 'No price set'}{taken.has(c.vendor_id) ? `. ${taken.get(c.vendor_id)}` : ''}</small></span></label>)}{!shown.length ? <p className="cx-muted">{all.length ? 'No cafe matches.' : 'No cafe is live in the app.'}</p> : null}</div>
        </section>
        <div className="cx-form-actions"><button type="button" className="cx-button ghost" onClick={onClose}>Cancel</button><button className="cx-button primary" disabled={busy}>{busy ? 'Starting…' : 'Run offer'}</button></div>
      </form>
    </Drawer>
  );
}

/* ---------- vouchers ---------- */

const VOUCHER_STATE = { active: { label: 'Not used yet', tone: 'accent' }, used: { label: 'Used', tone: 'good' }, cancelled: { label: 'Canceled', tone: 'neutral' } } as const;

function Vouchers() {
  const editable = useMember().can('money.write');
  const [filter, setFilter] = useState<'all' | 'active' | 'used' | 'hash'>('all');
  const [search, setSearch] = useState(''); const query = useDebounced(search.trim());
  const [page, setPage] = useState(1);
  const [data, setData] = useState<VoucherPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const [giving, setGiving] = useState(false);
  const latest = useRef(0);
  const load = useCallback(async () => {
    const turn = ++latest.current;
    setLoading(true);
    const params = new URLSearchParams({ state: filter, page: String(page) }); if (query) params.set('search', query);
    try { const next = await apiRequest<VoucherPage>(`admin/vouchers?${params}`); if (turn === latest.current) { setData(next); setError(''); } }
    catch (e) { if (turn === latest.current) setError(errorText(e, 'Could not load the vouchers.')); } finally { if (turn === latest.current) setLoading(false); }
  }, [filter, page, query]);
  useEffect(() => { void load(); }, [load]);
  const close = useCallback(() => setGiving(false), []);
  const cancel = async (v: Voucher) => {
    if (!window.confirm(`Cancel ${v.code} for ${v.gamer}? They can no longer use it.`)) return;
    try { await apiRequest(`admin/vouchers/${v.id}/cancel`, json({})); setNotice(`${v.code} is canceled.`); await load(); } catch (e) { setError(errorText(e, 'Could not cancel the voucher.')); }
  };
  return (
    <div className="cx-stack">
      <div className="cx-toolbar">
        <Segmented label="Vouchers" value={filter} onChange={(id) => { setFilter(id); setPage(1); }} options={[{ id: 'all', label: 'All', count: data?.counts.total }, { id: 'active', label: 'Not used yet', count: data?.counts.active }, { id: 'used', label: 'Used', count: data?.counts.redeemed }, { id: 'hash', label: 'Given by Hash' }]} />
        <div className="cx-toolbar-right"><SearchField value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Gamer or code" />{editable ? <button className="cx-button primary" onClick={() => setGiving(true)}><Plus size={15} /> Give a voucher</button> : null}</div>
      </div>
      <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
      <Notice tone="good" onClose={() => setNotice('')}>{notice}</Notice>
      <section className="cx-card flush">
        {!data ? (error ? null : <SkeletonRows rows={5} columns={4} />) : data.vouchers.map((v) => <div className="st-row" key={v.id}>
          <span className="cx-cell-main"><strong>{v.gamer}<em>{v.discount_percentage}% off</em></strong><small>{v.code}, {v.source === 'hash' ? `${v.reason || 'given by Hash'}` : 'earned with Hash Coins'}</small></span>
          <span className="st-facts"><Pill tone={VOUCHER_STATE[v.state].tone}>{VOUCHER_STATE[v.state].label}</Pill><small>{v.redeemed_at ? `Used ${formatDate(v.redeemed_at)}` : `Given ${formatDate(v.created_at)}`}{v.created_by ? ` by ${v.created_by}` : ''}</small></span>
          <span className="cx-row-actions">{editable && v.source === 'hash' && v.state === 'active' ? <button className="cx-button small danger-ghost" onClick={() => void cancel(v)}>Cancel</button> : null}</span>
        </div>)}
        {data && !data.vouchers.length ? <EmptyState title="No vouchers here">A voucher gives one gamer a percentage off one booking, at any cafe.</EmptyState> : null}
        <Pager pagination={data ? { page: data.page, per_page: data.per_page, total: data.total, total_pages: data.pages } : null} onPage={setPage} loading={loading} />
      </section>
      {giving ? <VoucherDrawer onClose={close} onSaved={(text) => { setGiving(false); setNotice(text); void load(); }} /> : null}
    </div>
  );
}

function VoucherDrawer({ onClose, onSaved }: { onClose: () => void; onSaved: (text: string) => void }) {
  const [form, setForm] = useState({ percent: '', reason: '' });
  const [search, setSearch] = useState(''); const query = useDebounced(search.trim());
  const [found, setFound] = useState<Gamer[] | null>(null); const [picked, setPicked] = useState<Gamer[]>([]);
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  useEffect(() => {
    if (query.length < 3) { setFound(null); return; }
    let alive = true;
    apiRequest<{ gamers: Gamer[] }>(`admin/vouchers/gamers?search=${encodeURIComponent(query)}`).then((d) => { if (alive) setFound(d.gamers); }).catch((e) => { if (alive) setError(errorText(e, 'Could not search.')); });
    return () => { alive = false; };
  }, [query]);
  const save = async (event: React.FormEvent) => {
    event.preventDefault(); setError('');
    if (!picked.length) return setError('Choose at least one gamer.');
    setBusy(true);
    try {
      const { vouchers } = await apiRequest<{ vouchers: Array<{ code: string }> }>('admin/vouchers', json({ user_ids: picked.map((g) => g.user_id), discount_percentage: Number(form.percent), reason: form.reason.trim() }));
      onSaved(vouchers.length === 1 ? `${picked[0].name} has a voucher: ${vouchers[0].code}. It is in their app already.` : `${vouchers.length} gamers each have a voucher in their app.`);
    } catch (e) { setError(errorText(e, 'Could not give the voucher.')); setBusy(false); }
  };
  const has = (g: Gamer) => picked.some((p) => p.user_id === g.user_id);
  return (
    <Drawer title="Give a voucher" onClose={onClose} width={620}>
      <form className="cx-stack" onSubmit={save}>
        <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>
        <section className="cx-card">
          <h2>Gamers</h2>
          {picked.length ? <div className="cx-placeholder-row">{picked.map((g) => <button type="button" key={g.user_id} className="cx-chip as-button" aria-label={`Remove ${g.name}`} onClick={() => setPicked(picked.filter((p) => p.user_id !== g.user_id))}>{g.name} ×</button>)}</div> : null}
          <SearchField value={search} onChange={setSearch} placeholder="Name, gamer tag, phone or email" />
          {found ? <div className="mk-picks">{found.map((g) => <label className={classNames('cx-check')} key={g.user_id}><input type="checkbox" checked={has(g)} onChange={() => setPicked(has(g) ? picked.filter((p) => p.user_id !== g.user_id) : [...picked, g])} /> <span>{g.name}<small>{[g.game_username, g.phone, g.email].filter(Boolean).join(', ')}</small></span></label>)}{!found.length ? <p className="cx-muted">No gamer matches.</p> : null}</div> : null}
        </section>
        <section className="cx-card">
          <div className="cx-form-grid">
            <label className="cx-field">Percent off one booking<input required type="number" min={1} max={100} value={form.percent} onChange={(e) => setForm({ ...form, percent: e.target.value })} /></label>
            <label className="cx-field">Reason, only the Hash team sees it<input required minLength={3} maxLength={120} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="Sorry for the late start" /></label>
          </div>
          <p className="cx-muted">The gamer can use it once, at any cafe. That cafe earns the lower price.</p>
        </section>
        <div className="cx-form-actions"><button type="button" className="cx-button ghost" onClick={onClose}>Cancel</button><button className="cx-button primary" disabled={busy}>{busy ? 'Giving…' : 'Give voucher'}</button></div>
      </form>
    </Drawer>
  );
}
