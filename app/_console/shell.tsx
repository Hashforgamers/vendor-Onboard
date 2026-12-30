'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { FileSignature } from 'lucide-react';
import Image from 'next/image';
import {
  BarChart3, Bell, BookOpenCheck, CalendarDays, ChevronDown, ClipboardCheck, Gamepad2, Gavel, Grid2X2, Handshake, HeartHandshake, KeyRound, LayoutGrid, LogOut, Mail, Megaphone, Menu,
  Monitor, Package, PackageSearch, Percent, Radio, ReceiptText, Search, Settings, ShoppingBag, SlidersHorizontal, Star, Store, Tag, TimerReset, Trophy, Truck, Tv, UserRound, Users, WalletCards,
} from 'lucide-react';
import { covers, type Area } from '../lib/areas';
import { HASH_LOGO_URL, apiRequest, cafeLabel, classNames, registeredName } from './lib';
import { EmptyState, Member, MemberContext, PageBoundary, SkeletonRows, initials, useDebounced } from './ui';

export type SectionId =
  | 'overview' | 'analytics' | 'hash-offers' | 'team'
  | 'cafes-overview' | 'cafes' | 'bookings' | 'leads' | 'winback' | 'approval' | 'followups' | 'delay-strikes'
  | 'hosts' | 'streaming'
  | 'payments' | 'plans'
  | 'marketplace' | 'categories' | 'reviews' | 'offers' | 'delivery'
  | 'marketplace-orders' | 'products' | 'partners' | 'partner-verification' | 'marketplace-reports' | 'games'
  | 'whatsapp' | 'newsletter' | 'notification-context'
  | 'kiosk' | 'tv-releases' | 'settings' | 'contracts';

/** `tab` opens one view of a page as its own menu entry; `tabs` are other views it also stands for. */
type NavItem = { id: SectionId; label: string; icon: React.ComponentType<{ size?: number }>; keywords?: string; tab?: string; tabs?: string[] };
export type Vertical = 'home' | Area;
type NavGroup = { vertical: Vertical; label: string; items: NavItem[] };

/** The rail on the left: one entry per business, then its pages next to it. */
export const VERTICALS: Array<{ id: Vertical; label: string; icon: React.ComponentType<{ size?: number }> }> = [
  { id: 'home', label: 'All of Hash', icon: Grid2X2 },
  { id: 'cafes', label: 'Cafes', icon: Store },
  { id: 'tournaments', label: 'Tournaments', icon: Trophy },
  { id: 'marketplace', label: 'Marketplace', icon: ShoppingBag },
  { id: 'streaming', label: 'Streaming', icon: Radio },
  { id: 'platform', label: 'Platform', icon: SlidersHorizontal },
];

export const navGroups: NavGroup[] = [
  { vertical: 'home', label: 'Overview', items: [
    { id: 'overview', label: 'Dashboard', icon: Grid2X2, keywords: 'home overview command center all verticals' },
    { id: 'analytics', label: 'Analytics', icon: BarChart3, keywords: 'reports retool growth revenue mau retention cohorts transactions' },
    { id: 'contracts', label: 'Contracts', icon: FileSignature, keywords: 'agreement e-sign digital signature partner cloud gaming anygame template draft deal legal' },
  ] },
  { vertical: 'home', label: 'Run by Hash', items: [
    { id: 'hash-offers', label: 'Offers', icon: Percent, keywords: 'discount campaign cafe booking app marketplace coupon voucher gamer promotion hash' },
  ] },
  { vertical: 'home', label: 'Hash team', items: [
    { id: 'team', label: 'Team access', icon: Users, keywords: 'members roles permissions verticals invite password' },
    { id: 'settings', label: 'Settings', icon: Settings, keywords: 'account email templates system emails sender deliverability audit password security' },
  ] },
  {
    vertical: 'cafes', label: 'Cafes',
    items: [
      { id: 'cafes-overview', label: 'Cafes overview', icon: LayoutGrid, keywords: 'onboarding pipeline registered health' },
      { id: 'cafes', label: 'All cafes', icon: Store, keywords: 'onboarded registry vendors subscription plan next payment' },
      { id: 'bookings', label: 'Bookings and refunds', icon: CalendarDays, keywords: 'slots reservations gamer player discard cancel money back razorpay' },
      { id: 'delay-strikes', label: 'Delay strikes', icon: TimerReset, keywords: 'session overstay push next gamer late booking strike forgive' },
    ],
  },
  {
    vertical: 'cafes', label: 'Onboarding',
    items: [
      { id: 'leads', label: 'Onboarding leads', icon: UserRound, keywords: 'pipeline signups funnel' },
      { id: 'approval', label: 'Verification', icon: ClipboardCheck, keywords: 'documents approval kyc review' },
      { id: 'followups', label: 'Follow-ups', icon: BookOpenCheck, keywords: 'tasks reminders chase' },
      { id: 'winback', label: 'Win-back', icon: HeartHandshake, keywords: 'churned lost hidden comeback reactivate offer retention' },
    ],
  },
  {
    vertical: 'cafes', label: 'Money and catalog',
    items: [
      { id: 'payments', label: 'Payouts & invoices', icon: WalletCards, keywords: 'eod settlements utr fees invoice' },
      { id: 'plans', label: 'Plans', icon: SlidersHorizontal, keywords: 'packages pricing' },
      { id: 'games', label: 'Games', icon: Gamepad2 },
    ],
  },
  {
    vertical: 'tournaments', label: 'Tournaments',
    items: [
      { id: 'hosts', label: 'Tournament hosts', icon: Trophy, keywords: 'esports organizers organisers verify partner' },
      { id: 'hosts', tab: 'tournaments', tabs: ['overdue', 'prizes-due'], label: 'All tournaments', icon: CalendarDays, keywords: 'events prizes overdue cafe' },
      { id: 'hosts', tab: 'disputes', label: 'Complaints', icon: Gavel, keywords: 'disputes tournaments' },
      { id: 'hosts', tab: 'money', label: 'Tournament money', icon: WalletCards, keywords: 'fees refunds prizes hosts' },
      { id: 'hosts', tab: 'settings', label: 'Prices and rules', icon: SlidersHorizontal, keywords: 'tournament fees esports games settings' },
    ],
  },
  {
    vertical: 'marketplace', label: 'Marketplace',
    items: [
      { id: 'marketplace', label: 'Marketplace overview', icon: LayoutGrid, keywords: 'dashboard pipeline to do sales shop' },
      { id: 'marketplace-orders', label: 'Marketplace orders', icon: ShoppingBag, keywords: 'delivery tracking cancel refund payout utr customer shipping' },
      { id: 'products', label: 'Products', icon: Package, keywords: 'marketplace inventory listings approve stock' },
      { id: 'categories', label: 'Categories', icon: PackageSearch, keywords: 'marketplace shop product specifications' },
      { id: 'offers', label: 'Offers', icon: Tag, keywords: 'marketplace coupon discount promotion code' },
      { id: 'reviews', label: 'Reviews', icon: Star, keywords: 'marketplace customer rating moderate publish hide' },
      { id: 'delivery', label: 'Delivery', icon: Truck, keywords: 'marketplace delhivery pickup shipment courier label tracking invoice wallet' },
      { id: 'partners', label: 'Partners', icon: Handshake, keywords: 'collaborators brands commission contracts' },
      { id: 'partner-verification', label: 'Partner verification', icon: ClipboardCheck, keywords: 'marketplace documents fssai food licence bank account verify approve kyc review' },
      { id: 'marketplace-reports', label: 'Marketplace reports', icon: ReceiptText, keywords: 'transaction settlement report b2b b2c orders utr commission shipping quotation delhivery rate' },
    ],
  },
  {
    vertical: 'streaming', label: 'Hash Live',
    items: [
      { id: 'streaming', label: 'Live now', icon: Radio, keywords: 'hash live streams youtube viewers end stream chat' },
      { id: 'streaming', tab: 'scheduled', label: 'Scheduled', icon: CalendarDays, keywords: 'upcoming streams' },
      { id: 'streaming', tab: 'replays', label: 'Past streams', icon: Tv, keywords: 'replays recordings remove hide' },
      { id: 'streaming', tab: 'streamers', label: 'Streamers', icon: UserRound, keywords: 'hosts followers block unblock' },
      { id: 'streaming', tab: 'rules', label: 'Streaming rules', icon: SlidersHorizontal, keywords: 'settings go live off blocked words hours moderation' },
    ],
  },
  {
    vertical: 'platform', label: 'Messages',
    items: [
      { id: 'whatsapp', label: 'WhatsApp', icon: Mail },
      { id: 'newsletter', label: 'Newsletter', icon: Megaphone, keywords: 'email broadcast owners' },
      { id: 'notification-context', label: 'Push notifications', icon: Bell, keywords: 'fcm gamers' },
    ],
  },
  {
    vertical: 'platform', label: 'Apps in cafes',
    items: [
      { id: 'kiosk', label: 'Kiosk releases', icon: Monitor },
      { id: 'tv-releases', label: 'TV app releases', icon: Tv, keywords: 'ps tv android google play store apk console lock update version' },
    ],
  },
];

/** The permission a role needs to change things on each page (see Team access).
 * Pages left out are read-only (Analytics) or mix several permissions (Dashboard, Offers, Bookings, Streaming, Marketplace orders, Delivery, Settings). */
export const SECTION_WRITE_PERMISSION: Partial<Record<string, string>> = {
  cafes: 'cafes.write', leads: 'cafes.write', winback: 'cafes.write', approval: 'cafes.write', followups: 'cafes.write', 'delay-strikes': 'cafes.write',
  hosts: 'cafes.write', contracts: 'cafes.write',
  payments: 'money.write', plans: 'money.write',
  games: 'cafes.write', partners: 'cafes.write', products: 'cafes.write', categories: 'cafes.write', offers: 'cafes.write', reviews: 'cafes.write',
  whatsapp: 'settings.write', newsletter: 'settings.write', 'notification-context': 'settings.write', kiosk: 'settings.write',
  'tv-releases': 'settings.write',
};

export const navItems = navGroups.flatMap((group) => group.items.map((item) => ({ ...item, vertical: group.vertical, group: group.label })));
type NavEntry = (typeof navItems)[number];
const SECTION_IDS = new Set<string>(navItems.map((item) => item.id));

// Pages under All of Hash that belong to one vertical or need a permission. The rest there is for everyone.
const NEEDS: Partial<Record<SectionId, (member: Member) => boolean>> = {
  analytics: (m) => covers(m, 'cafes'),
  'hash-offers': (m) => covers(m, 'cafes') || covers(m, 'marketplace'),
  team: (m) => m.permissions.includes('team.manage'),
};
export function canOpen(member: Member, item: { id: SectionId; vertical: Vertical }) {
  return item.vertical === 'home' ? NEEDS[item.id]?.(member) ?? true : covers(member, item.vertical);
}
/** The menu entry for an address: the one for its tab, or else the page's own entry. */
export function entryFor(id: SectionId, tab: string | null): NavEntry {
  const own = navItems.filter((item) => item.id === id);
  return own.find((item) => tab && (item.tab === tab || item.tabs?.includes(tab))) || own.find((item) => !item.tab) || navItems[0];
}
// Old links keep working.
const ALIASES: Record<string, SectionId> = { 'win-back': 'winback', payouts: 'payments', verification: 'approval', 'cafe-payouts': 'payments', subscriptions: 'cafes', orders: 'marketplace-orders' };

const loading = () => <div className="cx-section-loading"><SkeletonRows rows={5} columns={4} /></div>;
// Each section is its own chunk and loads its own data only when opened.
const sections: Record<SectionId, React.ComponentType<SectionProps>> = {
  overview: dynamic(() => import('./sections/overview'), { loading }),
  analytics: dynamic(() => import('./sections/analytics'), { loading }),
  'hash-offers': dynamic(() => import('./sections/hash-offers'), { loading }),
  team: dynamic(() => import('./sections/team'), { loading }),
  'cafes-overview': dynamic(() => import('./sections/cafes-overview'), { loading }),
  streaming: dynamic(() => import('./sections/streaming'), { loading }),
  cafes: dynamic(() => import('./sections/cafes'), { loading }),
  bookings: dynamic(() => import('./sections/bookings'), { loading }),
  leads: dynamic(() => import('./sections/leads'), { loading }),
  winback: dynamic(() => import('./sections/winback'), { loading }),
  approval: dynamic(() => import('./sections/verification'), { loading }),
  followups: dynamic(() => import('./sections/followups'), { loading }),
  'delay-strikes': dynamic(() => import('./sections/delay-strikes'), { loading }),
  hosts: dynamic(() => import('./sections/hosts'), { loading }),
  payments: dynamic(() => import('./sections/payouts'), { loading }),
  plans: dynamic(() => import('./sections/plans'), { loading }),
  marketplace: dynamic(() => import('./sections/market-overview'), { loading }),
  categories: dynamic(() => import('./sections/market-categories'), { loading }),
  offers: dynamic(() => import('./sections/market-offers'), { loading }),
  reviews: dynamic(() => import('./sections/market-reviews'), { loading }),
  delivery: dynamic(() => import('./sections/market-delivery'), { loading }),
  'marketplace-orders': dynamic(() => import('./sections/marketplace-orders'), { loading }),
  games: dynamic(() => import('./sections/games'), { loading }),
  partners: dynamic(() => import('./sections/partners'), { loading }),
  'partner-verification': dynamic(() => import('./sections/partner-verification'), { loading }),
  products: dynamic(() => import('./sections/products'), { loading }),
  'marketplace-reports': dynamic(() => import('./sections/marketplace-reports'), { loading }),
  whatsapp: dynamic(() => import('./sections/whatsapp'), { loading }),
  newsletter: dynamic(() => import('./sections/newsletter'), { loading }),
  'notification-context': dynamic(() => import('./sections/notifications'), { loading }),
  kiosk: dynamic(() => import('./sections/kiosk'), { loading }),
  'tv-releases': dynamic(() => import('./sections/tv-releases'), { loading }),
  contracts: dynamic(() => import('./sections/contracts'), { loading }),
  settings: dynamic(() => import('./sections/settings'), { loading }),
};

export type SectionProps = {
  navigate: (id: SectionId, options?: { vendorId?: number; tab?: string }) => void;
  openVendorId?: number | null;
  tab?: string | null;
};

function parseHash(): { id: SectionId; vendorId: number | null; tab: string | null } {
  const raw = window.location.hash.replace(/^#/, '');
  const [path, query = ''] = raw.split('?');
  const id = (ALIASES[path] || path) as SectionId;
  const params = new URLSearchParams(query);
  return {
    id: SECTION_IDS.has(id) ? id : 'overview',
    vendorId: Number(params.get('cafe')) || null,
    tab: params.get('tab'),
  };
}

export default function ConsoleShell() {
  const [member, setMember] = useState<Member | null>(null);
  const [authError, setAuthError] = useState('');
  const [route, setRoute] = useState<{ id: SectionId; vendorId: number | null; tab: string | null }>({ id: 'overview', vendorId: null, tab: null });
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch('/api/auth/me', { cache: 'no-store' }).then(async (response) => {
      const data = await response.json().catch(() => ({}));
      if (!alive) return;
      if (response.status === 401) {
        window.location.href = `/login?next=${encodeURIComponent(window.location.pathname + window.location.hash)}`;
        return;
      }
      if (!response.ok || !data.user) { setAuthError(data.message || 'The Hash backend is not reachable.'); return; }
      setMember(data.user);
    }).catch(() => alive && setAuthError('The Hash backend is not reachable.'));
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const sync = () => setRoute(parseHash());
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); setPaletteOpen((open) => !open); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const navigate = useCallback((id: SectionId, options?: { vendorId?: number; tab?: string }) => {
    const params = new URLSearchParams();
    if (options?.vendorId) params.set('cafe', String(options.vendorId));
    if (options?.tab) params.set('tab', options.tab);
    const hash = `#${id}${params.toString() ? `?${params}` : ''}`;
    if (window.location.hash !== hash) window.location.hash = hash; else setRoute(parseHash());
    setMobileNav(false);
    window.scrollTo({ top: 0 });
  }, []);

  const signOut = async () => {
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    window.location.href = '/login';
  };

  const Section = sections[route.id];

  if (authError) {
    return <div className="cx-fullscreen-message"><strong>Can&apos;t open the console</strong><p>{authError}</p><button className="cx-button primary" onClick={() => window.location.reload()}>Try again</button></div>;
  }
  if (!member) {
    return <div className="cx-fullscreen-message"><Image src={HASH_LOGO_URL} alt="" width={44} height={44} unoptimized className="cx-pulse" /><p>Opening the Hash console…</p></div>;
  }

  const current = entryFor(route.id, route.tab);
  const vertical = VERTICALS.find((v) => v.id === current.vertical) || VERTICALS[0];
  const verticals = VERTICALS.filter((v) => v.id === 'home' || covers(member, v.id));
  // Opening a vertical goes to its first page this member can open.
  const openVertical = (id: Vertical) => { const first = navItems.find((item) => item.vertical === id && canOpen(member, item)); if (first) navigate(first.id, { tab: first.tab }); };

  return (
    <MemberContext.Provider value={member}>
      <div className={classNames('cx-shell', mobileNav && 'nav-open')}>
        <aside className="cx-sidebar">
          <nav className="cx-rail" aria-label="Verticals">
            <Image src={HASH_LOGO_URL} alt="Hash for Gamers" width={36} height={36} unoptimized priority />
            {verticals.map((item) => {
              const Icon = item.icon;
              return (
                <button key={item.id} type="button" className={classNames(`v-${item.id}`, item.id === vertical.id && 'active')} aria-current={item.id === vertical.id ? 'true' : undefined} onClick={() => openVertical(item.id)}>
                  <i><Icon size={19} /></i><span>{item.label}</span>
                </button>
              );
            })}
          </nav>
          <nav className={`cx-panel v-${vertical.id}`} aria-label={`${vertical.label} pages`}>
            <h2>{vertical.label}</h2>
            {navGroups.filter((group) => group.vertical === vertical.id).map((group) => {
              const items = group.items.filter((item) => canOpen(member, { id: item.id, vertical: group.vertical }));
              return items.length ? (
                <div key={group.label} className="cx-nav-group">
                  {group.label !== vertical.label ? <span className="cx-nav-label">{group.label}</span> : null}
                  {items.map((item) => {
                    const Icon = item.icon;
                    const active = current.id === item.id && current.tab === item.tab;
                    return (
                      <button key={`${item.id}:${item.tab || ''}`} type="button" className={classNames('cx-nav-item', active && 'active')} aria-current={active ? 'page' : undefined} onClick={() => navigate(item.id, { tab: item.tab })}>
                        <Icon size={17} /><span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              ) : null;
            })}
          </nav>
        </aside>
        <div className="cx-scrim" onClick={() => setMobileNav(false)} />

        <div className="cx-main">
          <header className="cx-topbar">
            <button type="button" className="cx-icon-button cx-mobile-only" aria-label="Open menu" onClick={() => setMobileNav(true)}><Menu size={18} /></button>
            <div className="cx-breadcrumb">
              <button type="button" onClick={() => openVertical(vertical.id)}>{vertical.label}</button><i>/</i>
              <strong>{current.label}</strong>
            </div>
            <button type="button" className="cx-palette-trigger" onClick={() => setPaletteOpen(true)}>
              <Search size={15} /><span>Search or jump to…</span><kbd>⌘K</kbd>
            </button>
            <div className="cx-topbar-right">
              {member.role === 'viewer' || (SECTION_WRITE_PERMISSION[current.id] && !member.permissions.includes(SECTION_WRITE_PERMISSION[current.id] as string))
                ? <span className="cx-pill tone-neutral" title={`Your role (${member.role_label}) can view this page but not change it.`}>View only</span> : null}
              <div className="cx-user-menu">
                <button type="button" className="cx-user-button" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)}>
                  <span className="cx-avatar">{initials(member.name)}</span>
                  <span className="cx-user-text"><strong>{member.name}</strong><small>{member.role_label}</small></span>
                  <ChevronDown size={14} />
                </button>
                {menuOpen ? (
                  <div className="cx-menu" onMouseLeave={() => setMenuOpen(false)}>
                    <div className="cx-menu-head"><strong>{member.name}</strong><small>{member.email}</small></div>
                    <button type="button" onClick={() => { setMenuOpen(false); navigate('settings', { tab: 'account' }); }}><KeyRound size={15} /> Account & password</button>
                    <button type="button" onClick={() => { setMenuOpen(false); navigate('settings'); }}><Settings size={15} /> Settings</button>
                    <button type="button" className="danger" onClick={() => void signOut()}><LogOut size={15} /> Sign out</button>
                  </div>
                ) : null}
              </div>
            </div>
          </header>
          <main className="cx-content" key={route.id}>
            {canOpen(member, current)
              ? <PageBoundary key={`${route.id}:${route.tab || ''}:${route.vendorId || ''}`}><Section navigate={navigate} openVendorId={route.vendorId} tab={route.tab} /></PageBoundary>
              : <EmptyState title="Your account doesn’t cover this page">Ask an owner to add {current.vertical === 'home' ? 'it' : vertical.label} for you in Team access.</EmptyState>}
          </main>
        </div>
        {paletteOpen ? <CommandPalette member={member} onClose={() => setPaletteOpen(false)} navigate={navigate} /> : null}
        {member.must_change_password ? <ForcePasswordChange onDone={(next) => setMember(next)} member={member} /> : null}
      </div>
    </MemberContext.Provider>
  );
}

const verticalLabel = (id: Vertical) => VERTICALS.find((v) => v.id === id)?.label || '';

type CafeHit = { vendor_id: number; cafe_name: string; display_name?: string | null; owner_name: string; status: string };

function CommandPalette({ member, onClose, navigate }: { member: Member; onClose: () => void; navigate: SectionProps['navigate'] }) {
  const [query, setQuery] = useState('');
  const [cafes, setCafes] = useState<CafeHit[]>([]);
  const [cursor, setCursor] = useState(0);
  const debounced = useDebounced(query.trim(), 250);
  const findsCafes = covers(member, 'cafes');
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => {
    if (debounced.length < 2 || !findsCafes) { setCafes([]); return; }
    let alive = true;
    apiRequest<{ vendors: CafeHit[] }>(`admin/vendors?lite=1&per_page=6&search=${encodeURIComponent(debounced)}`)
      .then((data) => { if (alive) setCafes(data.vendors || []); })
      .catch(() => { if (alive) setCafes([]); });
    return () => { alive = false; };
  }, [debounced, findsCafes]);

  const sectionHits = useMemo(() => {
    const q = query.trim().toLowerCase();
    return navItems.filter((item) => canOpen(member, item) && (!q || `${item.label} ${verticalLabel(item.vertical)} ${item.group} ${item.keywords || ''}`.toLowerCase().includes(q))).slice(0, 8);
  }, [query, member]);
  const results = [
    ...sectionHits.map((item) => ({ key: `s-${item.id}-${item.tab || ''}`, label: item.label, meta: verticalLabel(item.vertical), run: () => navigate(item.id, { tab: item.tab }) })),
    ...cafes.map((cafe) => ({ key: `c-${cafe.vendor_id}`, label: cafeLabel(cafe), meta: `Cafe #${cafe.vendor_id}${registeredName(cafe) ? ` · ${registeredName(cafe)}` : ''} · ${cafe.owner_name || ''} · ${cafe.status.replaceAll('_', ' ')}`, run: () => navigate('cafes', { vendorId: cafe.vendor_id }) })),
  ];

  const choose = (index: number) => { const hit = results[index]; if (hit) { hit.run(); onClose(); } };

  return (
    <div className="cx-palette-backdrop" onClick={onClose}>
      <div className="cx-palette" role="dialog" aria-label="Search" onClick={(e) => e.stopPropagation()}>
        <div className="cx-palette-input">
          <Search size={17} />
          <input ref={input} value={query} placeholder={findsCafes ? 'Jump to a page or find a cafe by name, owner, phone or ID…' : 'Jump to a page…'}
            onChange={(e) => { setQuery(e.target.value); setCursor(0); }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              if (e.key === 'ArrowDown') { e.preventDefault(); setCursor((c) => Math.min(c + 1, results.length - 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setCursor((c) => Math.max(c - 1, 0)); }
              if (e.key === 'Enter') choose(cursor);
            }} />
          <kbd>esc</kbd>
        </div>
        <div className="cx-palette-results">
          {results.map((hit, index) => (
            <button key={hit.key} type="button" className={index === cursor ? 'active' : ''} onMouseEnter={() => setCursor(index)} onClick={() => choose(index)}>
              <strong>{hit.label}</strong><small>{hit.meta}</small>
            </button>
          ))}
          {!results.length ? <p className="cx-muted">Nothing matches “{query}”.</p> : null}
          {findsCafes && debounced.length >= 2 && !cafes.length ? <p className="cx-muted small">No cafes match yet.</p> : null}
        </div>
      </div>
    </div>
  );
}

function ForcePasswordChange({ member, onDone }: { member: Member; onDone: (member: Member) => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (next !== confirm) { setError('The new passwords do not match.'); return; }
    setBusy(true); setError('');
    try {
      await apiRequest('admin/auth/password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ current_password: current, new_password: next }) });
      onDone({ ...member, must_change_password: false });
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not change the password.'); } finally { setBusy(false); }
  };
  return (
    <div className="cx-drawer-backdrop center">
      <form className="cx-modal" onSubmit={submit}>
        <h2>Set your own password</h2>
        <p>You signed in with a temporary password. Choose a new one to continue (at least 10 characters, upper and lower case, and a number).</p>
        {error ? <div className="cx-notice tone-bad">{error}</div> : null}
        <label className="cx-field">Temporary password<input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required /></label>
        <label className="cx-field">New password<input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required minLength={10} /></label>
        <label className="cx-field">Confirm new password<input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required /></label>
        <button className="cx-button primary wide" disabled={busy}>{busy ? 'Saving…' : 'Save password'}</button>
      </form>
    </div>
  );
}
