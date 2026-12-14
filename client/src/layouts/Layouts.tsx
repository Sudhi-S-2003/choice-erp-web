import {
  ArrowRightLeft,
  BellRing,
  CalendarCheck,
  ClipboardCheck,
  MoreHorizontal,
  Eraser,
  Package,
  PackageOpen,
  PackageSearch,
  PackageX,
  Search,
  ShieldCheck,
  ShieldOff,
  Truck,
  UsersRound,
  X,
} from 'lucide-react';
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAppBar } from '../lib/appTop';
import { usePageTitle } from '../lib/pageTitle';
import { listCount, shortName } from '../lib/format';
import { Avatar, Button, Dialog, EmptyState, cx } from '../components/ui';
import { useActor } from '../hooks/useActor';
import { useMyCountsCount, useMyInspectionsCount, usePickingQueueCount, useOpenScanCount, useGodowns, useNotYetInTally } from '../hooks/useApi';
import { useBadgeCounts, type BadgeKey } from '../hooks/useBadgeCounts';
import { useCreditNoteCount, useOrderCount, usePurchaseOrderCount, useReturnCount, useStockDocCount, useSupplierBillCount, useTransferCount } from '../hooks/usePagedLists';
import { useCountTotal, useRateChangesUnseen } from '../hooks/useSupervisorPages';
import { useProductRequestPage } from '../hooks/useGodownPages';
import { useIncomingCount } from '../hooks/usePurchaseLists';
import { PageReads } from '../hooks/readScope';
import { COUNTS_WAITING } from '../api/approvals';
import { NetworkPill } from '../components/Offline';
import { AboutLine } from '../components/AboutLine';
import { pathOf, screenCatalogue, searchScreens } from '../real/screenSearch';
import { useSession } from '../auth/session';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { ScreenBoundary } from '../components/ErrorScreen';
import { DESK_ACCESS } from '../auth/deskAccess';
import { MyDesk } from '../modules/staff/MyDesk';
import { DESKS, type DeskKey } from '../auth/desks';
import { useShownDesk } from '../lib/currentDesk';
import { deskNav, pageOpens, PHONE_NAV, type NavItem, type PhoneDesk } from './deskNav';
import { ROUTES, type RouteKey } from '../auth/routes.generated';
import { fitTabs } from './fitTabs';
import { useToastLift } from './toastLift';
import { keyHint } from '../keyboard/keys';

/** A bottom tab of the phone desks. */
interface TabItem {
  to: string;
  label: string;
  icon: ReactNode;
  count?: number;
}

/**
 * A phone desk's tabs: its pages and their labels from PHONE_NAV (the list Go To reads too), each with its icon and count
 * from `extra`, keyed by the page. A tab shows only to a person who may read its page (the desk gate also lets the MD in,
 * who reads few of them); `show` leaves a page out of the bar (the godown's transfers with one godown).
 */
function phoneItems(desk: PhoneDesk, canRead: (reads: readonly RouteKey[]) => boolean, extra: Record<string, [ReactNode, number?]>, show: (to: string) => boolean = () => true): TabItem[] {
  return PHONE_NAV[desk]
    .filter((n) => canRead(n.reads) && show(n.to))
    .map(({ to, label }) => ({ to, label, icon: extra[to]?.[0], count: extra[to]?.[1] }));
}

/** May the person read any of these routes (the phone tabs' check). */
function useCanRead() {
  const { allows } = useActor();
  return (reads: readonly RouteKey[]) => reads.some((r) => allows(ROUTES[r].anyOf));
}

/** What opens each desk: its gate rule from the one desk list (auth/desks.ts), never a copy that could drift. */
const deskOpens = (desk: DeskKey) => DESKS.find((d) => d.key === desk)!.rule;

/**
 * A desk's gate: the acting role's permissions open it, as `RequirePermission` does for the main screens. Nothing switches
 * by itself: a person whose other role opens the desk changes their acting role from the top bar.
 */
export function DeskGate({ desk, children }: { desk: DeskKey; children: ReactNode }) {
  const { user, can } = useActor();
  const navigate = useNavigate();
  if (!user) return null;
  if (can(deskOpens(desk))) return <>{children}</>;
  return (
    <div className="mx-auto mt-20 max-w-md px-4 text-center">
      <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-500">
        <ShieldCheck className="h-7 w-7" />
      </div>
      <p className="text-lg font-semibold text-slate-900">You don't have access to this desk.</p>
      <p className="mt-1 text-sm text-slate-500">If another role of yours opens it, switch to it from the top bar.</p>
      <div className="mt-5 flex justify-center">
        <Button variant="secondary" onClick={() => navigate('/')}>
          Back to the main screens
        </Button>
      </div>
    </div>
  );
}

/**
 * One sidebar item. `active` comes from the shell (the longest match of the address, activeIndex), not from NavLink's own
 * prefix test: on /admin/settings/tally that test lit "Rules & settings" and "Tally sync" both, each with aria-current
 * (29 Nov 2026).
 */
const SideNavLink = memo(function SideNavLink({ item, active }: { item: NavItem; active: boolean }) {
  return (
    <Link
      to={item.to}
      aria-current={active ? 'page' : undefined}
      className={cx(
        'group flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500',
        active ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
      )}
    >
      <span className={cx(active ? 'text-brand-600' : 'text-slate-400 group-hover:text-slate-600')}>{item.icon}</span>
      <span className="min-w-0 flex-1 truncate">{item.label}</span>
      {!!item.count && <CountBadge count={item.count} className={cx('rounded-full px-1.5 text-[11px] font-bold leading-5 text-white', item.tone === 'amber' ? 'bg-amber-500' : 'bg-rose-500')} />}
    </Link>
  );
});

/**
 * A menu or tab badge: past 99 it shows "99+", with the figure on hover and for a screen reader ("1,000+" from the services'
 * count cap on; plans/0.2.0/LISTS-AND-QUERIES.md sections 2 and 6b).
 */
export function CountBadge({ count, className }: { count: number; className: string }) {
  if (count <= 99) return <span className={className}>{count}</span>;
  const full = listCount(count);
  return (
    <span className={className} title={full}>
      <span aria-hidden="true">99+</span>
      <span className="sr-only">{full}</span>
    </span>
  );
}

const STRIP_GAP = 4; // gap-1
const stripTab = 'flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium';
const stripBadge = 'rounded-full bg-rose-500 px-1.5 text-[11px] font-bold leading-5 text-white';

/** The open screen's menu item: the longest `to` the address starts with. */
function activeIndex(items: NavItem[], pathname: string): number {
  let best = -1;
  items.forEach((i, n) => {
    if ((pathname === i.to || pathname.startsWith(`${i.to}/`)) && (best < 0 || i.to.length > items[best].to.length)) best = n;
  });
  return best;
}

/**
 * The desk menu under the top bar below 1024 px (the sidebar takes over from there). One line, never cut at the edge: the
 * tabs that fit show (the open screen's tab always among them) and a More button opens the rest, grouped as in the sidebar,
 * with their badges added together on it. Widths come from a hidden copy of every tab, measured again when the bar
 * resizes or a label or badge changes (./fitTabs.ts).
 */
function DeskStrip({ groups }: { groups: ReturnType<typeof deskNav> }) {
  const { pathname } = useLocation();
  const all = groups.flatMap((g) => g.items);
  const active = activeIndex(all, pathname);
  const bar = useRef<HTMLElement | null>(null);
  // The strip is pinned under the desk top bar: screens keep clear of it (lib/appTop.ts)
  const appBar = useAppBar();
  const setBar = useCallback(
    (el: HTMLElement | null) => {
      bar.current = el;
      appBar(el);
    },
    [appBar],
  );
  const ruler = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<number[] | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const shape = all.map((i) => `${i.to}:${i.label}:${i.count ?? 0}`).join('|');

  useLayoutEffect(() => {
    const el = bar.current;
    const r = ruler.current;
    if (!el || !r) return;
    const measure = () => {
      const kids = [...r.children] as HTMLElement[];
      const more = kids.pop();
      const style = getComputedStyle(el);
      const available = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const next = fitTabs(kids.map((k) => k.offsetWidth), available, more?.offsetWidth ?? 0, active, STRIP_GAP);
      setShown((prev) => (prev && prev.length === next.length && prev.every((v, n) => v === next[n]) ? prev : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [shape, active]);

  const visible = new Set(shown ?? all.map((_, n) => n));
  const hidden = all.filter((_, n) => !visible.has(n));
  const hiddenCount = hidden.reduce((s, i) => s + (i.count ?? 0), 0);

  return (
    <nav
      ref={setBar}
      className="sticky top-12 z-30 flex gap-1 overflow-hidden border-b border-slate-200 bg-white/90 px-3 py-2 backdrop-blur lg:hidden no-print"
      aria-label="Desk menu"
      // The ruler below is far wider than the bar, so anything that scrolls an element into view (assistive tools, a test
      // driver) could shift the visible tabs out of sight: the bar never scrolls sideways
      onScroll={(e) => {
        if (e.currentTarget.scrollLeft !== 0) e.currentTarget.scrollLeft = 0;
      }}
    >
      {/* The ruler: every tab and the More button, invisible, for their widths */}
      <div ref={ruler} aria-hidden="true" className="pointer-events-none invisible absolute left-0 top-0 flex">
        {all.map((i) => (
          <span key={i.to} className={stripTab}>
            {i.icon}
            {i.label}
            {!!i.count && <CountBadge count={i.count} className={stripBadge} />}
          </span>
        ))}
        <span className={stripTab}>
          <MoreHorizontal className="h-4 w-4" />
          More
          <span className={stripBadge}>99</span>
        </span>
      </div>
      {all.map((i, n) =>
        visible.has(n) ? (
          // The one active tab is the sidebar's (activeIndex), never every prefix of the address
          <Link
            key={i.to}
            to={i.to}
            aria-current={n === active ? 'page' : undefined}
            className={cx(stripTab, 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500', n === active ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900')}
          >
            {i.icon}
            {i.label}
            {!!i.count && <CountBadge count={i.count} className={stripBadge} />}
          </Link>
        ) : null,
      )}
      {hidden.length > 0 && (
        <button
          type="button"
          onClick={() => setMoreOpen(true)}
          aria-haspopup="dialog"
          aria-label={`More: ${hidden.length} more screens${hiddenCount ? `, ${hiddenCount} waiting` : ''}`}
          className={cx(stripTab, 'ml-auto text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500')}
        >
          <MoreHorizontal className="h-4 w-4" />
          More
          {!!hiddenCount && <CountBadge count={hiddenCount} className={stripBadge} />}
        </button>
      )}
      <Dialog open={moreOpen} onClose={() => setMoreOpen(false)} title="More screens" size="sm">
        {/* Mounted only while open, so a search typed last time is gone when the sheet opens again */}
        {moreOpen && <MoreScreens groups={groups} hidden={hidden} onClose={() => setMoreOpen(false)} />}
      </Dialog>
    </nav>
  );
}

/** A row of the More sheet: a menu page, or once something is typed any screen or part the screen search finds. */
interface MoreRow {
  key: string;
  to: string;
  label: string;
  parent?: string;
  icon?: ReactNode;
  count?: number;
}

/**
 * The More sheet's screens, with a search over them. Nothing typed: the menu's screens that did not fit the strip, grouped as
 * in the sidebar. Typed: the screen search Go To uses (Ctrl+K, real/screenSearch.ts), over every screen the person may open and
 * the pages' parts (Rules & settings › Godowns, Tally sync › Night check), grouped by desk, so one search finds the same
 * screens here and in Go To; "cred appr" finds Credit approvals and a desk's name finds its screens. Enter opens the first one
 * found. On a phone the field is not focused when the sheet opens (the keyboard would cover half the list); with a mouse it
 * is, as in Go To.
 */
function MoreScreens({ groups, hidden, onClose }: { groups: ReturnType<typeof deskNav>; hidden: readonly NavItem[]; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const fieldId = useId();
  const coarse = useMediaQuery('(pointer: coarse)', false);
  const navigate = useNavigate();
  const held = useSession((s) => s.permissions);
  // The open desk's group comes first in the menu (deskNav), so in the search too
  const desk = groups.find((g) => g.desk !== 'blog')?.desk;
  const catalogue = useMemo(() => screenCatalogue(held, desk && desk !== 'blog' ? desk : 'billing'), [held, desk]);
  const found = useMemo(() => {
    if (!query.trim())
      return groups
        .map((g) => ({ title: g.title, items: g.items.filter((i) => hidden.includes(i)).map((i): MoreRow => ({ key: i.to, to: i.to, label: i.label, icon: i.icon, count: i.count })) }))
        .filter((g) => g.items.length > 0);
    const menu = new Map(groups.flatMap((g) => g.items.map((i) => [i.to, i] as const)));
    const out: { title: string; items: MoreRow[] }[] = [];
    for (const e of searchScreens(catalogue, query)) {
      const item = menu.get(e.to);
      const row: MoreRow = { key: e.key, to: e.to, label: e.label, parent: e.parent, icon: (item ?? (e.under ? menu.get(e.under) : undefined))?.icon, count: item?.count };
      const g = out.find((x) => x.title === e.group);
      if (g) g.items.push(row);
      else out.push({ title: e.group, items: [row] });
    }
    return out;
  }, [groups, hidden, query, catalogue]);
  const first = found[0]?.items[0];
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && first) {
      e.preventDefault();
      onClose();
      navigate(first.to);
    } else if (e.key === 'Escape' && query) {
      // The first Esc clears the search; the next one closes the sheet (Dialog)
      e.preventDefault();
      e.stopPropagation();
      setQuery('');
    }
  };

  return (
    // A steady height: the sheet sits at the bottom of a phone, so a shorter list would pull the search box down while typing
    <div className="-mx-2 min-h-[70dvh] space-y-4 sm:min-h-[24rem]">
      <div className="relative px-1">
        <label htmlFor={fieldId} className="sr-only">
          Find a screen
        </label>
        <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
        <input
          id={fieldId}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Find a screen"
          autoComplete="off"
          enterKeyHint="go"
          autoFocus={!coarse}
          className="input-lg w-full pl-10 pr-11 [&::-webkit-search-cancel-button]:hidden"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Clear the search"
            className="absolute right-2 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        )}
      </div>
      <p className="sr-only" role="status">
        {query ? `${found.reduce((s, g) => s + g.items.length, 0)} screens found` : ''}
      </p>
      {found.length === 0 ? (
        <p className="px-3 py-6 text-center text-sm text-slate-500">
          No screen matches “{query.trim()}”. Try one word of its name, such as “credit” or “stock”.
        </p>
      ) : (
        found.map((g) => (
          <section key={g.title} aria-label={g.title}>
            <h3 className="mb-1 px-3 text-label-sm font-semibold uppercase tracking-wider text-slate-500">{g.title}</h3>
            <ul className="space-y-1">
              {g.items.map((i) => (
                <li key={i.key}>
                  <NavLink
                    to={i.to}
                    aria-label={i.parent ? pathOf(i) : undefined}
                    onClick={onClose}
                    className={({ isActive }) =>
                      cx(
                        'flex min-h-[48px] items-center gap-3 rounded-xl px-3 text-base font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500',
                        isActive && !i.parent ? 'bg-brand-50 text-brand-800' : 'text-slate-800 hover:bg-slate-50',
                        query && i === first && 'ring-1 ring-brand-200',
                      )
                    }
                  >
                    <span className="text-slate-500">{i.icon}</span>
                    <span className="flex-1">
                      {i.parent && <span className="font-normal text-slate-500">{i.parent} › </span>}
                      {i.label}
                    </span>
                    {!!i.count && <CountBadge count={i.count} className={cx(stripBadge, 'px-2 text-xs')} />}
                  </NavLink>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}

/**
 * A desk page opened by address or bookmark that the person cannot read (none of the routes its menu item names): a plain
 * "no access" note instead of the page's empty lists, which would claim there is nothing there.
 */
function PageAccess({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const { allows, canByName } = useActor();
  // A menu page by its routes; a section listed under another page (Rules & settings, E-mail) by its own rules (14 Dec 2026)
  if (pageOpens(pathname, { allows, byName: canByName, reads: (r) => allows(ROUTES[r].anyOf) })) return <PageReads>{children}</PageReads>;
  return (
    <EmptyState
      icon={ShieldOff}
      title="Your role can't open this screen"
      description={`What this screen shows needs a permission your acting role does not have. If you have another role, switch to it (${keyHint('goTo')}, then Act as); otherwise ask the supervisor.`}
    />
  );
}

/**
 * The count-route badges each shell shows (hooks/useBadgeCounts.ts): a shell asks only for the ones it shows, and the hook only
 * for those the person may read. A badge shown by two shells is one cache entry.
 */
const DESKTOP_BADGES: readonly BadgeKey[] = ['creditNoteFlags', 'pettyWaiting'];
const INVENTORY_BADGES: readonly BadgeKey[] = ['stockAlerts'];
const SECURITY_BADGES: readonly BadgeKey[] = ['loadingTrips'];

/**
 * The billing, purchase, supervisor and MD desks' shell: sidebar on desktop, a one-line menu with More on narrow screens. Every
 * menu group and link shows by the person's permissions alone (./deskNav.tsx); the acting role is only a label here.
 */
function DesktopShell({ desk }: { desk: DeskKey }) {
  const { roleName, user, id: actorId, can, allows, canByName } = useActor();
  const { data: tallyCount } = useNotYetInTally(actorId, can(DESK_ACCESS.tallyView));
  // The badges count with one-row reads (exact however long the list; no list downloaded for a number)
  const { data: flagged = 0 } = useOrderCount('DISCREPANCY_FLAGGED');
  const { data: creditHolds = 0 } = useOrderCount('CREDIT_HOLD');
  // A3: orders waiting for the supervisor's price approval.
  const { data: priceHolds = 0 } = useOrderCount('PRICE_HOLD');
  // E: the supervisor's purchase approvals, bill differences and stock-take adjustments waiting.
  const { data: poApprovals = 0 } = usePurchaseOrderCount(['AWAITING_APPROVAL']);
  const { data: billApprovals = 0 } = useSupplierBillCount('AWAITING_ACCEPTANCE');
  // Stock counts waiting for approval: the server's total for that status (a one-row page), not the newest 100 counts
  const { data: countsWaiting = 0 } = useCountTotal(COUNTS_WAITING);
  // 0.1.0 (A9): rate changes nobody has marked seen (asked only with pricing:rate_changes_view)
  const { data: rateChangesUnseen = 0 } = useRateChangesUnseen();
  // F: scanned documents waiting to be confirmed, and new products waiting for approval.
  const { data: orderScans = 0 } = useOpenScanCount('CUSTOMER_ORDER');
  const { data: billScans = 0 } = useOpenScanCount('SUPPLIER_BILL');
  const { data: newProducts } = useProductRequestPage({ page: 1, limit: 1, status: 'PENDING' });
  // A1: sister-company invoices waiting to be received or billed.
  const { data: incomingNew } = useIncomingCount('NEW');
  const { data: incomingToBill } = useIncomingCount('TO_BILL');
  // A4: credit notes, petty cash and stock documents waiting for the supervisor; goods credited but not received. The return
  // flags and the petty vouchers come from their services' count routes through the shared badge hook (0.2.0 step 2a-2: no
  // office-cash overview or newest-notes list read for a number)
  const badges = useBadgeCounts(DESKTOP_BADGES);
  const { data: notesWaiting } = useCreditNoteCount({ status: 'AWAITING_APPROVAL' });
  const { data: docsWaiting = 0 } = useStockDocCount('AWAITING_APPROVAL');

  // The desk you are in stays while its menu offers this page (Reports from the MD dashboard keeps the MD's menu)
  const shownDesk = useShownDesk(desk) ?? desk;
  // Every count as a number first, so the menu (about 40 links and their icons) is built again only when the desk, the
  // person's access or a count changes, not on every render of the shell (29 Nov 2026)
  const pendingProducts = newProducts?.total ?? 0;
  const incomingOpen = (incomingNew ?? 0) + (incomingToBill ?? 0);
  const creditNoteFlags = badges.creditNoteFlags?.count ?? 0;
  const cashStockWaiting = (notesWaiting?.total ?? 0) + docsWaiting + (badges.pettyWaiting?.count ?? 0);
  const tallyOpen = tallyCount?.count ?? 0;
  const tallyNeedsPerson = tallyCount?.needsPerson ?? 0;
  const groups = useMemo(
    () =>
      deskNav(
        shownDesk,
        { allows, byName: canByName, reads: (route) => allows(ROUTES[route].anyOf) },
        {
          flagged,
          creditHolds,
          priceHolds,
          poApprovals,
          billApprovals,
          countApprovals: countsWaiting,
          orderScans,
          billScans,
          pendingProducts,
          incomingOpen,
          creditNoteFlags,
          cashStockWaiting,
          tally: { count: tallyOpen, needsPerson: tallyNeedsPerson },
          rateChangesUnseen,
        },
      ),
    [shownDesk, allows, canByName, flagged, creditHolds, priceHolds, poApprovals, billApprovals, countsWaiting, orderScans, billScans, pendingProducts, incomingOpen, creditNoteFlags, cashStockWaiting, tallyOpen, tallyNeedsPerson, rateChangesUnseen],
  );
  // The one item the open page belongs to, across every group shown (the longest match, as the strip finds it)
  const { pathname } = useLocation();
  const activeTo = useMemo(() => {
    const all = groups.flatMap((g) => g.items);
    const n = activeIndex(all, pathname);
    return n >= 0 ? all[n].to : null;
  }, [groups, pathname]);
  // A deep link to an item low in a long menu (Tally sync, Tags) opened with the menu at its top: bring the item into view
  const menu = useRef<HTMLElement>(null);
  useEffect(() => {
    menu.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' });
  }, [activeTo, shownDesk]);
  // The browser tab names the page (29 Nov 2026: every tab read "Choice ERP", and a screen reader heard no page name)
  const activeLabel = useMemo(() => groups.flatMap((g) => g.items).find((i) => i.to === activeTo)?.label, [groups, activeTo]);
  usePageTitle(activeLabel);
  return (
    <div className="lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
      <aside className="sticky top-12 hidden h-[calc(100dvh-3rem)] flex-col border-r border-slate-200/80 bg-white/80 backdrop-blur lg:flex no-print">
        {/* relative: the menu holds its own absolute children (a badge's sr-only count). Without it they are placed against the sticky
            aside, outside this scroll box, and stretch the page with empty space below the content (13 Dec 2026) */}
        <nav ref={menu} className="relative flex-1 space-y-6 overflow-y-auto px-3 py-5" aria-label="Desk menu">
          {/* Each group a labelled list, so a screen reader can move group by group */}
          {groups.map((g) => (
            <div key={g.desk}>
              <div id={`desk-menu-${g.desk}`} className="mb-1.5 px-3 text-label-sm font-semibold uppercase tracking-wider text-slate-500">
                {g.title}
              </div>
              <ul className="space-y-0.5" aria-labelledby={`desk-menu-${g.desk}`}>
                {g.items.map((i) => (
                  <li key={i.to}>
                    <SideNavLink item={i} active={i.to === activeTo} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        {user && (
          <div className="m-3 flex items-center gap-3 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/70">
            <Avatar name={shortName(user.fullName)} />
            <div className="min-w-0 leading-tight">
              <div className="truncate text-sm font-semibold text-slate-900">{shortName(user.fullName)}</div>
              {/* The acting role's name, a label only */}
              <div className="truncate text-xs text-slate-500">{roleName || 'Staff'}</div>
            </div>
          </div>
        )}
        {/* The copyright and version, quiet under the person's card (components/AboutLine.tsx; 13 Dec 2026) */}
        <AboutLine className="mx-3 mb-3 -mt-1 px-1" />
      </aside>
      <DeskStrip groups={groups} />
      <main id="main" tabIndex={-1} className="min-w-0 px-4 py-6 focus:outline-none sm:px-6 lg:px-8">
        {/* Wide enough for a register's columns on a large screen; beyond that, lines get too long to read */}
        <div className="mx-auto max-w-[1680px]">
          <MyDesk className="mb-5" />
          <ScreenBoundary>
            <PageAccess>
              <Outlet />
            </PageAccess>
          </ScreenBoundary>
        </div>
      </main>
    </div>
  );
}

export function BillingLayout() {
  return (
    <DeskGate desk="billing">
      <DesktopShell desk="billing" />
    </DeskGate>
  );
}

/** Module K dashboard: the MD's home; the supervisor may view it too. */
export function ManagementLayout() {
  return (
    <DeskGate desk="management">
      <DesktopShell desk="management" />
    </DeskGate>
  );
}

/** E: the Purchase desk (suppliers, POs, receiving, supplier bills, payments). */
export function PurchaseLayout() {
  return (
    <DeskGate desk="purchase">
      <DesktopShell desk="purchase" />
    </DeskGate>
  );
}

export function AdminLayout() {
  return (
    <DeskGate desk="admin">
      <DesktopShell desk="admin" />
    </DeskGate>
  );
}

/** Bottom tab bar. E: more than six tabs (the godown app) scroll sideways at phone width, each keeping a 64 px target. */
/** How many tabs a phone shows before the rest go under More (four and More share 320 px, about 62 px each). */
const PHONE_TABS = 4;

/**
 * The phone desks' bottom bar. Below 768 px it shows the first four tabs and a More tab: More opens a sheet with the rest,
 * carries their badges added together, and is the active tab while one of them is open (no tab hides off the edge). From
 * 768 px every tab fits in the bar and More goes. Each tab is at least 60 px tall; the tabs share the width and a long label wraps.
 */
function MobileNav({ items }: { items: TabItem[] }) {
  const { pathname } = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);
  // Messages sit above this bar, and above any action bar docked on it, at every width while the desk is open (./toastLift.ts)
  const navRef = useRef<HTMLElement>(null);
  useToastLift(navRef);
  const overflow = items.length > PHONE_TABS + 1;
  const extra = overflow ? items.slice(PHONE_TABS) : [];
  const onExtra = extra.some((i) => pathname === i.to || pathname.startsWith(`${i.to}/`));
  const extraCount = extra.reduce((s, i) => s + (i.count ?? 0), 0);
  // The tab's page names the browser tab (the longest match, as the desktop menu)
  usePageTitle(items.reduce<TabItem | undefined>((best, i) => ((pathname === i.to || pathname.startsWith(`${i.to}/`)) && (!best || i.to.length > best.to.length) ? i : best), undefined)?.label);
  const badge = (count: number | undefined) =>
    !!count && <CountBadge count={count} className="absolute right-[calc(50%-26px)] top-1.5 rounded-full bg-rose-500 px-1.5 text-[11px] font-bold leading-4 text-white" />;
  // Five tabs share the width (at 320 px about 62 px each); a long label wraps onto a second line, never cut
  const tab = 'relative flex min-h-[60px] min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[11px] font-semibold leading-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500';
  const pill = (active: boolean) => cx('flex h-8 w-14 items-center justify-center rounded-full transition-colors', active && 'bg-brand-100');
  return (
    <nav ref={navRef} aria-label="Desk tabs" className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200/80 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur no-print">
      <div className="mx-auto flex max-w-3xl px-1">
        {items.map((i, n) => (
          <NavLink
            key={i.to}
            to={i.to}
            // Past the fourth: only from 768 px, under More below that
            className={({ isActive }) => cx(tab, overflow && n >= PHONE_TABS && 'hidden md:flex', isActive ? 'text-brand-700' : 'text-slate-600')}
          >
            {({ isActive }) => (
              <>
                <span className={pill(isActive)}>{i.icon}</span>
                <span className="max-w-full break-words px-0.5 text-center">{i.label}</span>
                {badge(i.count)}
              </>
            )}
          </NavLink>
        ))}
        {overflow && (
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-haspopup="dialog"
            aria-label={`More: ${extra.map((i) => i.label).join(', ')}${extraCount ? `, ${listCount(extraCount)} waiting` : ''}`}
            className={cx(tab, 'md:hidden', onExtra ? 'text-brand-700' : 'text-slate-600')}
          >
            <span className={pill(onExtra)}>
              <MoreHorizontal className={mIcon} />
            </span>
            More
            {badge(extraCount)}
          </button>
        )}
      </div>
      {overflow && (
        <Dialog open={moreOpen} onClose={() => setMoreOpen(false)} title="More" size="sm">
          <ul className="-mx-2 space-y-1">
            {extra.map((i) => (
              <li key={i.to}>
                <NavLink
                  to={i.to}
                  onClick={() => setMoreOpen(false)}
                  className={({ isActive }) =>
                    cx(
                      'flex min-h-[52px] items-center gap-3 rounded-xl px-3 text-base font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500',
                      isActive ? 'bg-brand-50 text-brand-800' : 'text-slate-800 hover:bg-slate-50',
                    )
                  }
                >
                  <span className="text-slate-500">{i.icon}</span>
                  <span className="flex-1">{i.label}</span>
                  {!!i.count && <CountBadge count={i.count} className="rounded-full bg-rose-500 px-2 text-xs font-bold leading-5 text-white" />}
                </NavLink>
              </li>
            ))}
          </ul>
        </Dialog>
      )}
    </nav>
  );
}

/** Gradient app header for the phone/tablet apps. */
export function MobileHeader({ title, subtitle, variant = 'brand', right }: { title: string; subtitle?: ReactNode; variant?: 'brand' | 'driver'; right?: ReactNode }) {
  return (
    <header className={cx('relative overflow-hidden px-4 pb-16 pt-5 text-white no-print', variant === 'driver' ? 'bg-driver-gradient' : 'bg-brand-gradient')}>
      <div className="pointer-events-none absolute -right-10 -top-16 h-48 w-48 rounded-full bg-white/10" />
      <div className="pointer-events-none absolute -bottom-20 left-10 h-40 w-40 rounded-full bg-white/5" />
      <div className="relative mx-auto flex max-w-3xl items-start justify-between gap-3">
        <div className="min-w-0">
          {/* A back link in the subtitle gets a finger-sized target */}
          <div className="text-label-md font-medium uppercase tracking-wider text-white/70 [&_a]:inline-flex [&_a]:min-h-[48px] [&_a]:items-center">{subtitle}</div>
          <h1 className="mt-0.5 text-headline-sm font-bold">{title}</h1>
        </div>
        {/* D: connection state and the outbox count, on every phone screen. */}
        <div className="flex shrink-0 flex-col items-end gap-2">
          <NetworkPill />
          {right}
        </div>
      </div>
    </header>
  );
}

const mIcon = 'h-5 w-5';

export function InventoryLayout() {
  const canRead = useCanRead();
  // The tab badges read numbers alone (no directories): the lists they count are the same cached answers the screens read
  const { data: queued = 0 } = usePickingQueueCount();
  // The low items and the batches near expiry, counted by the service (GET /inventory/alerts/count), not a page of alerts
  const { stockAlerts } = useBadgeCounts(INVENTORY_BADGES);
  // Badge counts from the server's own total for that status (a one-row page), not from a first page of mixed rows
  const { data: transfersInTransit = 0 } = useTransferCount('IN_TRANSIT');
  // A1: transfers stay within one company, so a company with one godown has none.
  const { data: godowns = [] } = useGodowns();
  const canTransfer = godowns.filter((g) => g.active !== false).length > 1 || transfersInTransit > 0;
  // E: receiving inspections and stock counts for this person (badges match the "for you" on each page).
  const { id: me } = useActor();
  const { data: myInspections = 0 } = useMyInspectionsCount(me);
  const { data: myCounts = 0 } = useMyCountsCount(me);
  // A4: returned goods waiting for the godown's sign-off.
  const { data: returnsWaiting = 0 } = useReturnCount('AWAITING_INSPECTION');
  return (
    <DeskGate desk="inventory">
      <main id="main" tabIndex={-1} className="pb-24 focus:outline-none">
        <ScreenBoundary>
          <PageAccess>
            <Outlet />
          </PageAccess>
        </ScreenBoundary>
      </main>
      <MobileNav
        items={phoneItems(
          'inventory',
          canRead,
          {
            '/inventory/queue': [<ClipboardCheck className={mIcon} />, queued],
            '/inventory/receiving': [<PackageSearch className={mIcon} />, myInspections],
            '/inventory/returns': [<PackageOpen className={mIcon} />, returnsWaiting],
            '/inventory/counts': [<CalendarCheck className={mIcon} />, myCounts],
            '/inventory/alerts': [<BellRing className={mIcon} />, stockAlerts?.count],
            '/inventory/transfers': [<ArrowRightLeft className={mIcon} />, transfersInTransit],
            '/inventory/damaged': [<PackageX className={mIcon} />],
            '/inventory/stock-docs': [<Eraser className={mIcon} />],
            '/inventory/stock': [<Package className={mIcon} />],
            '/inventory/crew': [<UsersRound className={mIcon} />],
          },
          (to) => to !== '/inventory/transfers' || canTransfer,
        )}
      />
    </DeskGate>
  );
}

/** Content sheet that overlaps the gradient header, app-style. */
export function MobileSheet({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return <div className={cx('relative mx-auto -mt-12 px-3', wide ? 'max-w-3xl' : 'max-w-md')}>{children}</div>;
}

/** C1 security load check: a phone app like the godown's, one screen per loading trip. */
export function SecurityLayout() {
  const canRead = useCanRead();
  // The trips loading now, counted by the service (GET /security/loading-trips/count): no board read to count its rows
  const { loadingTrips } = useBadgeCounts(SECURITY_BADGES);
  return (
    <DeskGate desk="security">
      <main id="main" tabIndex={-1} className="pb-40 focus:outline-none">
        <ScreenBoundary>
          <PageAccess>
            <Outlet />
          </PageAccess>
        </ScreenBoundary>
      </main>
      <MobileNav
        items={phoneItems('security', canRead, {
          '/security/trips': [<ShieldCheck className={mIcon} />, loadingTrips?.count],
          '/security/crew': [<UsersRound className={mIcon} />],
        })}
      />
    </DeskGate>
  );
}

export function DriverLayout() {
  const canRead = useCanRead();
  return (
    <DeskGate desk="driver">
      <main id="main" tabIndex={-1} className="pb-24 focus:outline-none">
        <ScreenBoundary>
          <PageAccess>
            <Outlet />
          </PageAccess>
        </ScreenBoundary>
      </main>
      <MobileNav
        items={phoneItems('driver', canRead, {
          '/driver/run-sheet': [<Truck className={mIcon} />],
          '/driver/crew': [<UsersRound className={mIcon} />],
        })}
      />
    </DeskGate>
  );
}
