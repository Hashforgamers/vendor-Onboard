'use client';

/* The dashboard for all of Hash: what waits for the team, then every vertical side by side.
   Each card loads by itself, and only for the verticals this member's account covers. */

import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, BarChart3, Percent, RefreshCcw } from 'lucide-react';
import type { Area } from '../../lib/areas';
import { apiRequest, classNames } from '../lib';
import { marketplaceRequest } from '../marketplace-api';
import { VERTICALS, type SectionId, type SectionProps } from '../shell';
import { formatDate, useMember } from '../ui';
import { indiaToday, rupees } from './cafe-bookings-lib';
import { waitingForHash, type CafeWork, type HostWork, type MarketWork, type RefundWork } from './overview-lib';

type Loaded<T> = T | null | undefined; // undefined while loading, null when it could not load
type Cafes = CafeWork & { cafes: { live: number; onboarding: number; new_7d: number }; emails: { failed_7d: number } };
type Month = { current: { revenue: number; bookings: number; active_gamers: number } };
type Hosts = HostWork & { counts: { submitted: number; verified: number }; prizes_due: number };
type Market = { todo: MarketWork; totals: { partners: number; products_live: number; month_sales_paise: number; month_orders: number }; steps: Record<string, { count: number }> };
type Live = { stats: { live_now: number; watching_now: number; scheduled: number; streams_7d: number } };
type Tvs = { data: { current: { version: string } | null; fleet: { available: boolean; total: number; versions: Array<{ online: number }> } } };
type Kiosk = { data: Array<{ version: string; active: boolean }> };
type Offers = { ready: boolean; runs: Array<{ id: number; name: string; percent_off: number; status: string; ends_at: string; cafes: unknown[] }> };
type Data = {
  cafes?: Loaded<Cafes>; month?: Loaded<Month>; today?: Loaded<{ total: number }>; refunds?: Loaded<RefundWork>;
  hosts?: Loaded<Hosts>; events?: Loaded<{ data: { counts: Record<string, number> } }>;
  market?: Loaded<Market>; live?: Loaded<Live>; tvs?: Loaded<Tvs>; kiosk?: Loaded<Kiosk>; offers?: Loaded<Offers>;
};
type Figure = { label: string; value: string | number; page: SectionId; tab?: string };
type Card = { area: Area; headline: Figure | null; figures: Figure[]; loading: boolean };

const count = (value: number) => value.toLocaleString('en-IN');

function greeting() {
  const hour = Number(new Intl.DateTimeFormat('en-IN', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Asia/Kolkata' }).format(new Date()));
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
}

export default function OverviewSection({ navigate }: SectionProps) {
  const { member, inArea } = useMember();
  const [data, setData] = useState<Data>({});
  const [refreshing, setRefreshing] = useState(false);
  const covered = VERTICALS.filter((v) => v.id !== 'home' && inArea(v.id)).map((v) => v.id).join(',');

  const load = useCallback(async () => {
    setRefreshing(true);
    const today = indiaToday();
    const has = (area: Area) => covered.split(',').includes(area);
    // Small requests in parallel; each card fills in as soon as its numbers land.
    const get = <K extends keyof Data>(key: K, request: Promise<unknown>) =>
      request.catch(() => null).then((value) => setData((d) => ({ ...d, [key]: value as Data[K] })));
    await Promise.all([
      ...(has('cafes') ? [
        get('cafes', apiRequest('admin/console/summary')),
        get('month', apiRequest(`admin/analytics/overview?start=${today.slice(0, 8)}01&end=${today}`)),
        get('today', apiRequest(`admin/bookings?state=active&date=${today}&page=1`)),
        get('refunds', apiRequest('admin/booking-refunds')),
        get('offers', apiRequest('admin/app-offers')),
      ] : []),
      ...(has('tournaments') ? [
        get('hosts', apiRequest<{ data: Hosts }>('admin/organizers?status=submitted').then((d) => d.data)),
        get('events', apiRequest('admin/organizers/tournaments?page=1')),
      ] : []),
      ...(has('marketplace') ? [get('market', marketplaceRequest<Partial<Market>>('orders?view=overview').then((d) => (d.totals && d.todo && d.steps ? d : null)))] : []),
      ...(has('streaming') ? [get('live', apiRequest('admin/live/stats'))] : []),
      ...(has('platform') ? [get('tvs', apiRequest('admin/tv-releases')), get('kiosk', apiRequest('admin/kiosk-releases'))] : []),
    ]);
    setRefreshing(false);
  }, [covered]);
  useEffect(() => { void load(); }, [load]);

  const { cafes, month, today, refunds, hosts, events, market, live, tvs, kiosk, offers } = data;
  const eventCounts = events?.data?.counts;
  const waiting = waitingForHash(hosts || null, refunds || null, market?.todo || null, cafes || null);
  const waitingLoaded = (!inArea('cafes') || (cafes !== undefined && refunds !== undefined)) && (!inArea('tournaments') || hosts !== undefined) && (!inArea('marketplace') || market !== undefined);
  const fleet = tvs?.data?.fleet;
  const running = offers?.runs?.filter((run) => run.status === 'running') || [];

  const cards: Card[] = [
    { area: 'cafes', loading: cafes === undefined || month === undefined || today === undefined,
      headline: today ? { label: 'bookings today', value: count(today.total), page: 'bookings' } : null,
      figures: [
        ...(cafes ? [{ label: 'Cafes live in the app', value: count(cafes.cafes.live), page: 'cafes', tab: 'live' }, { label: 'Cafes in onboarding', value: count(cafes.cafes.onboarding), page: 'cafes', tab: 'onboarding' }] as Figure[] : []),
        ...(month?.current ? [{ label: 'Booking money this month', value: rupees(month.current.revenue), page: 'analytics' }, { label: 'Gamers active this month', value: count(month.current.active_gamers), page: 'analytics' }] as Figure[] : []),
      ] },
    { area: 'tournaments', loading: hosts === undefined || events === undefined,
      headline: eventCounts ? { label: 'tournaments live now', value: count(eventCounts.ongoing || 0), page: 'hosts', tab: 'tournaments' } : null,
      figures: [
        ...(eventCounts ? [{ label: 'Coming up', value: count(eventCounts.published || 0), page: 'hosts', tab: 'tournaments' }] as Figure[] : []),
        ...(hosts ? [{ label: 'Verified hosts', value: count(hosts.counts.verified), page: 'hosts', tab: 'verified' }, { label: 'Hosts to verify', value: count(hosts.counts.submitted), page: 'hosts', tab: 'submitted' }, { label: 'Prizes to be paid', value: count(hosts.prizes_due), page: 'hosts', tab: 'prizes-due' }] as Figure[] : []),
      ] },
    { area: 'marketplace', loading: market === undefined,
      headline: market ? { label: 'orders this month', value: count(market.totals.month_orders), page: 'marketplace-orders' } : null,
      figures: market ? [
        { label: 'Sales this month', value: rupees(market.totals.month_sales_paise / 100), page: 'marketplace-reports' },
        { label: 'New orders to accept', value: count(market.steps.new?.count || 0), page: 'marketplace-orders', tab: 'new' },
        { label: 'Products live', value: count(market.totals.products_live), page: 'products' },
        { label: 'Active partners', value: count(market.totals.partners), page: 'partners' },
      ] : [] },
    { area: 'streaming', loading: live === undefined,
      headline: live?.stats ? { label: live.stats.live_now === 1 ? 'stream live now' : 'streams live now', value: count(live.stats.live_now), page: 'streaming' } : null,
      figures: live?.stats ? [
        { label: 'Watching now', value: count(live.stats.watching_now), page: 'streaming' },
        { label: 'Scheduled', value: count(live.stats.scheduled), page: 'streaming', tab: 'scheduled' },
        { label: 'Streams in the last 7 days', value: count(live.stats.streams_7d), page: 'streaming', tab: 'replays' },
      ] : [] },
    { area: 'platform', loading: tvs === undefined || kiosk === undefined,
      headline: fleet?.available ? { label: 'TVs online now', value: count(fleet.versions.reduce((n, v) => n + v.online, 0)), page: 'tv-releases' } : null,
      figures: [
        ...(fleet?.available ? [{ label: 'Paired TVs', value: count(fleet.total), page: 'tv-releases' }] as Figure[] : []),
        ...(tvs ? [{ label: 'TV app version', value: tvs.data.current?.version || 'None', page: 'tv-releases' }] as Figure[] : []),
        ...(kiosk ? [{ label: 'Kiosk version', value: kiosk.data?.find((r) => r.active)?.version || 'None', page: 'kiosk' }] as Figure[] : []),
        ...(cafes ? [{ label: 'Emails failed, 7 days', value: count(cafes.emails.failed_7d), page: 'settings', tab: 'email-log' }] as Figure[] : []),
      ] },
  ];
  const go = (item: { page: SectionId; tab?: string }) => navigate(item.page, item.tab ? { tab: item.tab } : undefined);
  const date = new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' }).format(new Date());

  return (
    <div className="cx-stack">
      <header className="cx-hero">
        <h1>{greeting()}, {member?.name.split(' ')[0]} <small>{date}</small></h1>
        <div className="cx-header-actions">
          <button className="cx-button ghost" onClick={() => void load()} disabled={refreshing}><RefreshCcw size={15} className={refreshing ? 'spin' : ''} /> Refresh</button>
          {inArea('cafes') ? <button className="cx-button" onClick={() => navigate('analytics')}><BarChart3 size={15} /> Analytics</button> : null}
          {inArea('cafes') || inArea('marketplace') ? <button className="cx-button primary" onClick={() => navigate('hash-offers')}><Percent size={15} /> Run an offer</button> : null}
        </div>
      </header>

      <section className="cx-card">
        <div className="cx-card-head"><h2>Waiting for Hash</h2></div>
        {waiting.length ? <div className="overview-waiting">{waiting.map((w) => (
          <button type="button" key={w.label} onClick={() => go(w)}><b className={w.urgent ? 'bad' : ''}>{count(w.count)}</b><span>{w.label}{w.amount ? <small>{w.amount}</small> : null}</span><ArrowRight size={14} /></button>))}</div>
          : waitingLoaded ? <p className="cx-muted">Nothing is waiting for you.</p> : <span className="cx-skeleton" style={{ height: 52 }} />}
      </section>

      <div className="ov-grid">
        {cards.filter((card) => inArea(card.area)).map((card) => {
          const vertical = VERTICALS.find((v) => v.id === card.area)!;
          const Icon = vertical.icon;
          const { headline } = card;
          return (
            <section key={card.area} className={classNames('cx-card ov-card', `v-${card.area}`)}>
              <h2><i><Icon size={17} /></i>{vertical.label}</h2>
              {headline ? <button type="button" className="ov-headline" onClick={() => go(headline)}><strong>{headline.value}</strong><span>{headline.label}</span></button>
                : card.loading ? <span className="cx-skeleton" style={{ height: 40 }} /> : null}
              {card.figures.length ? <ul>{card.figures.map((f) => <li key={f.label}><button type="button" onClick={() => go(f)}><span>{f.label}</span><b>{f.value}</b></button></li>)}</ul>
                : card.loading ? <span className="cx-skeleton" style={{ height: 110 }} /> : <p className="cx-muted">These numbers could not load. The pages under {vertical.label} may still work.</p>}
            </section>
          );
        })}
        {inArea('cafes') && offers !== null ? <section className="cx-card ov-card v-home">
          <h2><i><Percent size={17} /></i>Offers from Hash</h2>
          {offers ? <>
            <button type="button" className="ov-headline" onClick={() => navigate('hash-offers')}><strong>{running.length}</strong><span>running on cafe bookings</span></button>
            {running.length ? <ul>{running.slice(0, 3).map((run) => <li key={run.id}><button type="button" onClick={() => navigate('hash-offers')}><span>{run.name}<small>{count(run.cafes.length)} {run.cafes.length === 1 ? 'cafe' : 'cafes'}, until {formatDate(run.ends_at)}</small></span><b>{run.percent_off}% off</b></button></li>)}</ul> : <p className="cx-muted">Take a percentage off bookings at many cafes at once.</p>}
            <button type="button" className="cx-link" onClick={() => navigate('hash-offers', { tab: 'vouchers' })}>Gamer vouchers <ArrowRight size={14} /></button>
          </> : <span className="cx-skeleton" style={{ height: 150 }} />}
        </section> : null}
      </div>
    </div>
  );
}
