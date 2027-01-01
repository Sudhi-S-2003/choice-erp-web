// The app's one desktop frame: the menu beside every page of the billing, purchase, supervisor and MD desks and of the main
// screens (Staff, Roles, My account, the blog). It is the layout route above all of them (real/Workspace.tsx), so it is drawn
// once and stays while the pages inside it change: its width, order and scroll never move under the person's hand.
//
// 23 Dec 2026 (owner): until then each desk mounted a frame of its own and the main screens had a second, different sidebar, so a
// click from one desk into another built the menu again (the item clicked jumped 354 px) and Staff swapped it for another one.
// The phone desks (godown, gate, driver) keep their own full-screen layout: layouts/Layouts.tsx.
import { MoreHorizontal, PanelLeftClose, PanelLeftOpen, Search, X } from 'lucide-react';
import { memo, useCallback, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { COUNTS_WAITING } from '../api/approvals';
import { DESK_ACCESS } from '../auth/deskAccess';
import { homeDeskKey } from '../auth/desks';
import { useSession } from '../auth/session';
import { AboutLine } from '../components/AboutLine';
import { Avatar, Dialog, cx } from '../components/ui';
import { useActor } from '../hooks/useActor';
import { useNotYetInTally, useOpenScanCount } from '../hooks/useApi';
import { useBadgeCounts, type BadgeKey } from '../hooks/useBadgeCounts';
import { useProductRequestPage } from '../hooks/useGodownPages';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useCreditNoteCount, useOrderCount, usePurchaseOrderCount, useStockDocCount, useSupplierBillCount } from '../hooks/usePagedLists';
import { useIncomingCount } from '../hooks/usePurchaseLists';
import { useCountTotal, useRateChangesUnseen } from '../hooks/useSupervisorPages';
import { useTasksForMe } from '../hooks/useTasksForMe';
import { keyHint } from '../keyboard/keys';
import { useAppBar } from '../lib/appTop';
import { shortName } from '../lib/format';
import { usePageTitle } from '../lib/pageTitle';
import { pathOf, screenCatalogue, searchScreens } from '../real/screenSearch';
import { CountBadge } from './CountBadge';
import { menuFor, openItem, type NavGroup, type NavItem } from './deskNav';
import { fitTabs } from './fitTabs';
import { MenuProvider } from './menuHere';
import { MENU_TOGGLE, useMenuShown } from './menuShown';
import { revealItem } from './revealItem';

/**
 * One sidebar item. `active` comes from the frame (the longest match of the address, deskNav.tsx openItem), not from NavLink's own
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
      <span className="min-w-0 flex-1 break-words leading-5">{item.label}</span>
      {!!item.count && <CountBadge count={item.count} className={cx('rounded-full px-1.5 text-[11px] font-bold leading-5 text-white', item.tone === 'amber' ? 'bg-amber-500' : 'bg-rose-500')} />}
    </Link>
  );
});

const STRIP_GAP = 4; // gap-1
const stripTab = 'flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium';
const stripBadge = 'rounded-full bg-rose-500 px-1.5 text-[11px] font-bold leading-5 text-white';

/**
 * The menu under the top bar below 1024 px (the sidebar takes over from there). One line, never cut at the edge: of the open
 * page's own group, the tabs that fit show (the open screen's tab always among them), and a More button opens everything else,
 * grouped as in the sidebar, with the badges added together on it. Widths come from a hidden copy of every tab, measured again
 * when the bar resizes or a label or badge changes (./fitTabs.ts).
 */
function DeskStrip({ groups }: { groups: readonly NavGroup[] }) {
  const { pathname } = useLocation();
  const open = openItem(groups, pathname);
  const own = open?.group ?? groups[0];
  const all = own.items;
  const active = open ? all.indexOf(open.item) : -1;
  // The other groups are only under More, so it stays even when every tab here fits
  const moreAlways = groups.length > 1;
  // In the sidebar's place on a wide screen too, once the person has hidden it (./menuShown.ts)
  const menuHidden = useMenuShown((s) => s.hidden);
  const setMenuHidden = useMenuShown((s) => s.setHidden);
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
      const next = fitTabs(kids.map((k) => k.offsetWidth), available, more?.offsetWidth ?? 0, active, STRIP_GAP, moreAlways);
      setShown((prev) => (prev && prev.length === next.length && prev.every((v, n) => v === next[n]) ? prev : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [shape, active, moreAlways]);

  const visible = new Set(shown ?? all.map((_, n) => n));
  const hidden = groups.flatMap((g) => (g === own ? all.filter((_, n) => !visible.has(n)) : g.items));
  const hiddenCount = hidden.reduce((s, i) => s + (i.count ?? 0), 0);

  return (
    <nav
      ref={setBar}
      className={cx('sticky top-12 z-30 flex gap-1 overflow-hidden border-b border-slate-200 bg-white/90 px-3 py-2 backdrop-blur no-print', menuHidden ? 'lg:pl-28' : 'lg:hidden')}
      aria-label="Main menu"
      // The ruler below is far wider than the bar, so anything that scrolls an element into view (assistive tools, a test
      // driver) could shift the visible tabs out of sight: the bar never scrolls sideways
      onScroll={(e) => {
        if (e.currentTarget.scrollLeft !== 0) e.currentTarget.scrollLeft = 0;
      }}
    >
      {/* Over the bar's own left padding, so the tabs' sum below (the width between the paddings) needs no change */}
      {menuHidden && (
        <button
          type="button"
          id={MENU_TOGGLE}
          onClick={() => setMenuHidden(false)}
          title="Show the menu at the side"
          className={cx(stripTab, 'absolute left-3 top-2 !hidden text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 lg:!flex')}
        >
          <PanelLeftOpen className="h-4 w-4" aria-hidden="true" /> Menu
        </button>
      )}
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
          // The one active tab is the sidebar's (openItem), never every prefix of the address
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
function MoreScreens({ groups, hidden, onClose }: { groups: readonly NavGroup[]; hidden: readonly NavItem[]; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const fieldId = useId();
  const coarse = useMediaQuery('(pointer: coarse)', false);
  const navigate = useNavigate();
  const held = useSession((s) => s.permissions);
  // The person's own desk first, as in the menu (deskNav.tsx menuFor)
  const catalogue = useMemo(() => screenCatalogue(held, homeDeskKey(held) ?? 'billing'), [held]);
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

/** The count-route badges the menu shows (hooks/useBadgeCounts.ts); the hook asks only for those the person may read. */
const BADGES: readonly BadgeKey[] = ['creditNoteFlags', 'pettyWaiting'];

/** The person's menu with the work waiting on each item. Every count is one cheap read, made only when their permissions allow it. */
function useMenu(): NavGroup[] {
  const { id: actorId, can } = useActor();
  const held = useSession((s) => s.permissions);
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
  const { data: newProducts } = useProductRequestPage({ limit: 1, status: 'PENDING' });
  // A1: sister-company invoices waiting to be received or billed.
  const { data: incomingNew } = useIncomingCount('NEW');
  const { data: incomingToBill } = useIncomingCount('TO_BILL');
  // A4: credit notes, petty cash and stock documents waiting for the supervisor; goods credited but not received. The return
  // flags and the petty vouchers come from their services' count routes through the shared badge hook (0.2.0 step 2a-2: no
  // office-cash overview or newest-notes list read for a number)
  const badges = useBadgeCounts(BADGES);
  const { data: notesWaiting } = useCreditNoteCount({ status: 'AWAITING_APPROVAL' });
  const { data: docsWaiting = 0 } = useStockDocCount('AWAITING_APPROVAL');
  const forYou = useTasksForMe(actorId).count;

  // Every count as a number first, so the menu (about 60 links and their icons) is built again only when the person's access or a
  // count changes, not on every render of the frame (29 Nov 2026)
  const pendingProducts = newProducts?.total ?? 0;
  const incomingOpen = (incomingNew ?? 0) + (incomingToBill ?? 0);
  const creditNoteFlags = badges.creditNoteFlags?.count ?? 0;
  const cashStockWaiting = (notesWaiting?.total ?? 0) + docsWaiting + (badges.pettyWaiting?.count ?? 0);
  const tallyOpen = tallyCount?.count ?? 0;
  const tallyNeedsPerson = tallyCount?.needsPerson ?? 0;
  return useMemo(
    () =>
      menuFor(held, {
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
        forYou,
        tally: { count: tallyOpen, needsPerson: tallyNeedsPerson },
        rateChangesUnseen,
      }),
    [held, flagged, creditHolds, priceHolds, poApprovals, billApprovals, countsWaiting, orderScans, billScans, pendingProducts, incomingOpen, creditNoteFlags, cashStockWaiting, forYou, tallyOpen, tallyNeedsPerson, rateChangesUnseen],
  );
}

/** The menu beside the page from 1024 px. */
function Sidebar({ groups, activeTo }: { groups: readonly NavGroup[]; activeTo: string | null }) {
  const setMenuHidden = useMenuShown((s) => s.setHidden);
  const { user, roleName } = useActor();
  const menu = useRef<HTMLElement>(null);
  // Before the browser paints, so a menu opened low (a deep link to Tally sync) is never seen at its top first
  useLayoutEffect(() => {
    const nav = menu.current;
    const item = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    const group = item?.closest<HTMLElement>('[data-menu-group]');
    // Not drawn below 1024 px: nothing to measure
    if (!nav?.clientHeight || !item || !group) return;
    // 12 px above the heading, so it does not touch the edge
    const top = revealItem({ top: item.offsetTop, height: item.offsetHeight }, Math.max(0, group.offsetTop - 12), { scrollTop: nav.scrollTop, height: nav.clientHeight });
    if (top !== nav.scrollTop) nav.scrollTop = top;
  }, [activeTo]);

  return (
    <aside className="sticky top-12 hidden h-[calc(100dvh-3rem)] flex-col border-r border-slate-200/80 bg-white/80 backdrop-blur lg:flex no-print">
      {/* relative: the menu holds its own absolute children (a badge's sr-only count). Without it they are placed against the sticky
          aside, outside this scroll box, and stretch the page with empty space below the content (13 Dec 2026) */}
      <nav ref={menu} className="scroll-thin relative flex-1 space-y-6 overflow-y-auto px-3 py-5" aria-label="Main menu">
        {/* Each group a labelled list, so a screen reader can move group by group */}
        {groups.map((g) => (
          <div key={g.desk} data-menu-group={g.desk}>
            <div id={`menu-${g.desk}`} className="mb-1.5 px-3 text-label-sm font-semibold uppercase tracking-wider text-slate-500">
              {g.title}
            </div>
            <ul className="space-y-0.5" aria-labelledby={`menu-${g.desk}`}>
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
      <div className="mx-3 mb-3 space-y-1 px-1">
        <button
          type="button"
          id={MENU_TOGGLE}
          onClick={() => setMenuHidden(true)}
          title="More room for wide lists. Menu, at the top left, brings it back"
          className="-mx-1 flex items-center gap-1.5 rounded-lg px-1 py-1 text-xs font-medium text-slate-600 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
        >
          <PanelLeftClose className="h-4 w-4" aria-hidden="true" /> Hide menu
        </button>
        <p className="text-xs text-slate-500">
          <kbd className="kbd">{keyHint('goTo')}</kbd> Go To · <kbd className="kbd">F1</kbd> keys
        </p>
        {/* The copyright and version, quiet at the menu's foot (components/AboutLine.tsx; 13 Dec 2026) */}
        <AboutLine />
      </div>
    </aside>
  );
}

/** The menu (a sidebar from 1024 px unless hidden, else a one-line strip with More) and the page beside it. */
export function DesktopFrame() {
  const groups = useMenu();
  const { pathname } = useLocation();
  const menuHidden = useMenuShown((s) => s.hidden);
  const open = openItem(groups, pathname);
  // The browser tab names the page (29 Nov 2026: every tab read "Choice ERP", and a screen reader heard no page name). A blog
  // post names itself (modules/help/readerParts.tsx), so its title is left alone
  usePageTitle(pathname.startsWith('/blogs/') ? undefined : (open?.item.label ?? null));
  return (
    <div className={menuHidden ? undefined : 'lg:grid lg:grid-cols-[256px_minmax(0,1fr)]'}>
      {!menuHidden && <Sidebar groups={groups} activeTo={open?.item.to ?? null} />}
      <DeskStrip groups={groups} />
      <main id="main" tabIndex={-1} className="min-w-0 px-4 py-6 focus:outline-none sm:px-6 lg:px-8">
        {/* Wide enough for a register's columns on a large screen; beyond that, lines get too long to read */}
        <div className="mx-auto max-w-[1680px]">
          <MenuProvider value={groups}>
            <Outlet />
          </MenuProvider>
        </div>
      </main>
    </div>
  );
}
