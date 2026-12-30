'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { FileSignature } from 'lucide-react';
import Image from 'next/image';
import {
  BarChart3, Bell, BookOpenCheck, CalendarDays, HeartHandshake, ChevronDown, ClipboardCheck, Gamepad2, Grid2X2, Handshake, KeyRound, LayoutGrid, LogOut, Mail, Megaphone,
  Monitor, Package, PackageSearch, ReceiptText, Search, Settings, ShoppingBag, SlidersHorizontal, Star, Store, Tag, TimerReset, Trophy, Truck, Tv, UserRound, WalletCards,
} from 'lucide-react';
import { HASH_LOGO_URL, apiRequest, cafeLabel, classNames, registeredName } from './lib';
import { Member, MemberContext, SkeletonRows, initials, useDebounced } from './ui';

export type SectionId =
  | 'overview' | 'analytics' | 'cafes' | 'bookings' | 'leads' | 'winback' | 'approval' | 'followups' | 'delay-strikes'
  | 'hosts'
  | 'payments' | 'plans'
  | 'marketplace' | 'categories' | 'reviews' | 'offers' | 'delivery'
  | 'marketplace-orders' | 'products' | 'partners' | 'partner-verification' | 'marketplace-reports' | 'games'
  | 'whatsapp' | 'newsletter' | 'notification-context'
  | 'kiosk' | 'tv-releases' | 'settings' | 'contracts';

type NavItem = { id: SectionId; label: string; icon: React.ComponentType<{ size?: number }>; keywords?: string };

export const navGroups: Array<{ label: string; items: NavItem[] }> = [
  { label: '', items: [
    { id: 'overview', label: 'Dashboard', icon: Grid2X2, keywords: 'home overview command center' },
    { id: 'analytics', label: 'Analytics', icon: BarChart3, keywords: 'reports retool growth revenue mau retention cohorts transactions' },
    { id: 'contracts', label: 'Contracts', icon: FileSignature, keywords: 'agreement e-sign digital signature partner cloud gaming anygame template draft deal legal' },
  ] },
  {
    label: 'Cafes',
    items: [
      { id: 'cafes', label: 'All cafes', icon: Store, keywords: 'onboarded registry vendors subscription plan next payment' },
      { id: 'bookings', label: 'Bookings and refunds', icon: CalendarDays, keywords: 'slots reservations gamer player discard cancel money back razorpay' },
      { id: 'leads', label: 'Onboarding leads', icon: UserRound, keywords: 'pipeline signups funnel' },
      { id: 'winback', label: 'Win-back', icon: HeartHandshake, keywords: 'churned lost hidden comeback reactivate offer retention' },
      { id: 'approval', label: 'Verification', icon: ClipboardCheck, keywords: 'documents approval kyc review' },
      { id: 'followups', label: 'Follow-ups', icon: BookOpenCheck, keywords: 'tasks reminders chase' },
      { id: 'delay-strikes', label: 'Delay strikes', icon: TimerReset, keywords: 'session overstay push next gamer late booking strike forgive' },
    ],
  },
  {
    label: 'Tournaments',
    items: [
      { id: 'hosts', label: 'Tournament hosts', icon: Trophy, keywords: 'esports organizers organisers verify prizes partner events all tournaments complaints disputes cafe' },
    ],
  },
  {
    label: 'Revenue',
    items: [
      { id: 'payments', label: 'Payouts & invoices', icon: WalletCards, keywords: 'eod settlements utr fees invoice' },
      { id: 'plans', label: 'Plans', icon: SlidersHorizontal, keywords: 'packages pricing' },
    ],
  },
  {
    label: 'Marketplace',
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
  { label: 'Catalog', items: [{ id: 'games', label: 'Games', icon: Gamepad2 }] },
  {
    label: 'Engagement',
    items: [
      { id: 'whatsapp', label: 'WhatsApp', icon: Mail },
      { id: 'newsletter', label: 'Newsletter', icon: Megaphone, keywords: 'email broadcast owners' },
      { id: 'notification-context', label: 'Push notifications', icon: Bell, keywords: 'fcm gamers' },
    ],
  },
  {
    label: 'Platform',
    items: [
      { id: 'kiosk', label: 'Kiosk releases', icon: Monitor },
      { id: 'tv-releases', label: 'TV app releases', icon: Tv, keywords: 'ps tv android apk console lock update version' },
      { id: 'settings', label: 'Settings', icon: Settings, keywords: 'team roles email templates system emails sender deliverability audit password security' },
    ],
  },
];

/** The permission a role needs to change things on each page (see Settings > Team & roles).
 * Pages left out are read-only (Analytics) or mix several permissions (Dashboard, Bookings, Marketplace orders, Delivery, Settings). */
export const SECTION_WRITE_PERMISSION: Partial<Record<string, string>> = {
  cafes: 'cafes.write', leads: 'cafes.write', winback: 'cafes.write', approval: 'cafes.write', followups: 'cafes.write', 'delay-strikes': 'cafes.write',
  hosts: 'cafes.write', contracts: 'cafes.write',
  payments: 'money.write', plans: 'money.write',
  games: 'cafes.write', partners: 'cafes.write', products: 'cafes.write', categories: 'cafes.write', offers: 'cafes.write', reviews: 'cafes.write',
  whatsapp: 'settings.write', newsletter: 'settings.write', 'notification-context': 'settings.write', kiosk: 'settings.write',
  'tv-releases': 'settings.write',
};

export const navItems = navGroups.flatMap((group) => group.items.map((item) => ({ ...item, group: group.label })));
const SECTION_IDS = new Set<string>(navItems.map((item) => item.id));
// Old links keep working.
const ALIASES: Record<string, SectionId> = { 'win-back': 'winback', payouts: 'payments', verification: 'approval', 'cafe-payouts': 'payments', subscriptions: 'cafes', orders: 'marketplace-orders' };

const loading = () => <div className="cx-section-loading"><SkeletonRows rows={5} columns={4} /></div>;
// Each section is its own chunk and loads its own data only when opened.
const sections: Record<SectionId, React.ComponentType<SectionProps>> = {
  overview: dynamic(() => import('./sections/overview'), { loading }),
  analytics: dynamic(() => import('./sections/analytics'), { loading }),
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

  const current = navItems.find((item) => item.id === route.id) || navItems[0];
  const Section = sections[route.id];

  if (authError) {
    return <div className="cx-fullscreen-message"><strong>Can&apos;t open the console</strong><p>{authError}</p><button className="cx-button primary" onClick={() => window.location.reload()}>Try again</button></div>;
  }
  if (!member) {
    return <div className="cx-fullscreen-message"><Image src={HASH_LOGO_URL} alt="" width={44} height={44} unoptimized className="cx-pulse" /><p>Opening the Hash console…</p></div>;
  }

  return (
    <MemberContext.Provider value={member}>
      <div className={classNames('cx-shell', mobileNav && 'nav-open')}>
        <aside className="cx-sidebar">
          <div className="cx-brand">
            <Image src={HASH_LOGO_URL} alt="Hash for Gamers" width={34} height={34} unoptimized priority />
            <div><strong>Hash</strong><span>Super admin</span></div>
          </div>
          <button type="button" className="cx-palette-trigger" onClick={() => setPaletteOpen(true)}>
            <Search size={15} /><span>Search or jump to…</span><kbd>⌘K</kbd>
          </button>
          <nav className="cx-nav" aria-label="Console sections">
            {navGroups.map((group) => (
              <div key={group.label || 'home'} className="cx-nav-group">
                {group.label ? <span className="cx-nav-label">{group.label}</span> : null}
                {group.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button key={item.id} type="button" className={classNames('cx-nav-item', route.id === item.id && 'active')} aria-current={route.id === item.id ? 'page' : undefined} onClick={() => navigate(item.id)}>
                      <Icon size={17} /><span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>
          <div className="cx-sidebar-foot">
            <span className="cx-env-dot" /> hfg-onboard connected
          </div>
        </aside>
        <div className="cx-scrim" onClick={() => setMobileNav(false)} />

        <div className="cx-main">
          <header className="cx-topbar">
            <button type="button" className="cx-icon-button cx-mobile-only" aria-label="Open menu" onClick={() => setMobileNav(true)}><Grid2X2 size={18} /></button>
            <div className="cx-breadcrumb">
              {current.group ? <><span>{current.group}</span><i>/</i></> : null}
              <strong>{current.label}</strong>
            </div>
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
            <Section key={`${route.id}:${route.tab || ''}:${route.vendorId || ''}`} navigate={navigate} openVendorId={route.vendorId} tab={route.tab} />
          </main>
        </div>
        {paletteOpen ? <CommandPalette onClose={() => setPaletteOpen(false)} navigate={navigate} /> : null}
        {member.must_change_password ? <ForcePasswordChange onDone={(next) => setMember(next)} member={member} /> : null}
      </div>
    </MemberContext.Provider>
  );
}

type CafeHit = { vendor_id: number; cafe_name: string; display_name?: string | null; owner_name: string; status: string };

function CommandPalette({ onClose, navigate }: { onClose: () => void; navigate: SectionProps['navigate'] }) {
  const [query, setQuery] = useState('');
  const [cafes, setCafes] = useState<CafeHit[]>([]);
  const [cursor, setCursor] = useState(0);
  const debounced = useDebounced(query.trim(), 250);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => {
    if (debounced.length < 2) { setCafes([]); return; }
    let alive = true;
    apiRequest<{ vendors: CafeHit[] }>(`admin/vendors?lite=1&per_page=6&search=${encodeURIComponent(debounced)}`)
      .then((data) => { if (alive) setCafes(data.vendors || []); })
      .catch(() => { if (alive) setCafes([]); });
    return () => { alive = false; };
  }, [debounced]);

  const sectionHits = useMemo(() => {
    const q = query.trim().toLowerCase();
    return navItems.filter((item) => !q || `${item.label} ${item.group} ${item.keywords || ''}`.toLowerCase().includes(q)).slice(0, 8);
  }, [query]);
  const results = [
    ...sectionHits.map((item) => ({ key: `s-${item.id}`, label: item.label, meta: item.group || 'Home', run: () => navigate(item.id) })),
    ...cafes.map((cafe) => ({ key: `c-${cafe.vendor_id}`, label: cafeLabel(cafe), meta: `Cafe #${cafe.vendor_id}${registeredName(cafe) ? ` · ${registeredName(cafe)}` : ''} · ${cafe.owner_name || ''} · ${cafe.status.replaceAll('_', ' ')}`, run: () => navigate('cafes', { vendorId: cafe.vendor_id }) })),
  ];

  const choose = (index: number) => { const hit = results[index]; if (hit) { hit.run(); onClose(); } };

  return (
    <div className="cx-palette-backdrop" onClick={onClose}>
      <div className="cx-palette" role="dialog" aria-label="Search" onClick={(e) => e.stopPropagation()}>
        <div className="cx-palette-input">
          <Search size={17} />
          <input ref={input} value={query} placeholder="Jump to a section or find a cafe by name, owner, phone or ID…"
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
          {debounced.length >= 2 && !cafes.length ? <p className="cx-muted small">No cafes match yet.</p> : null}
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
