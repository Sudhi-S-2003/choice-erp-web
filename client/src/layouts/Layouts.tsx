// What goes around a page: a desk's pages and the main screens inside the one desktop frame (./DesktopFrame.tsx), and the phone
// desks' own full-screen layouts (godown, gate, driver) with their gradient header and bottom tabs.
import {
  ArrowRightLeft,
  BellRing,
  CalendarCheck,
  ClipboardCheck,
  Eraser,
  MoreHorizontal,
  Package,
  PackageOpen,
  PackageSearch,
  PackageX,
  ShieldCheck,
  ShieldOff,
  Truck,
  UsersRound,
  Warehouse,
} from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { DESKS, type DeskKey } from '../auth/desks';
import { ROUTES, type RouteKey } from '../auth/routes.generated';
import { useSession } from '../auth/session';
import { ScreenBoundary } from '../components/ErrorScreen';
import { GodownChoice } from '../components/GodownChoice';
import { NetworkPill } from '../components/Offline';
import { Button, Dialog, EmptyState, cx } from '../components/ui';
import { useActor } from '../hooks/useActor';
import { useGodowns, useMyCountsCount, useMyInspectionsCount, usePickingQueueCount } from '../hooks/useApi';
import { useBadgeCounts, type BadgeKey } from '../hooks/useBadgeCounts';
import { useTripBook } from '../hooks/useTripBook';
import { useReturnCount, useTransferCount } from '../hooks/usePagedLists';
import { PageReads } from '../hooks/readScope';
import { keyHint } from '../keyboard/keys';
import { listCount } from '../lib/format';
import { usePageTitle } from '../lib/pageTitle';
import { CountBadge } from './CountBadge';
import { pageOpens, PHONE_NAV, type PhoneDesk } from './deskNav';
import { useToastLift } from './toastLift';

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
          Go to Home
        </Button>
      </div>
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

/** The count-route badges each phone desk's tabs show (hooks/useBadgeCounts.ts): asked only for the ones the person may read. */
const INVENTORY_BADGES: readonly BadgeKey[] = ['stockAlerts'];
const SECURITY_BADGES: readonly BadgeKey[] = ['loadingTrips'];

/**
 * The pages of one desktop desk, inside the shared frame (./DesktopFrame.tsx): its permission gate and the page. The desk brings no frame of its own, so moving between desks changes only what is inside.
 */
export function DeskPages({ desk }: { desk: DeskKey }) {
  return (
    <DeskGate desk={desk}>
      <ScreenBoundary>
        <PageAccess>
          <Outlet />
        </PageAccess>
      </ScreenBoundary>
    </DeskGate>
  );
}

/** The main screens (Home, Staff, Roles, My account, the blog…), inside the same frame; each has its own permission check. */
export function MainPages() {
  return (
    <ScreenBoundary>
      <PageReads>
        <Outlet />
      </PageReads>
    </ScreenBoundary>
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
  usePageTitle(items.reduce<TabItem | undefined>((best, i) => ((pathname === i.to || pathname.startsWith(`${i.to}/`)) && (!best || i.to.length > best.to.length) ? i : best), undefined)?.label ?? null);
  const badge = (count: number | undefined) =>
    !!count && <CountBadge count={count} className="absolute left-[calc(50%+4px)] top-1 rounded-full bg-rose-500 px-1.5 text-[11px] font-bold leading-4 text-white" />;
  // Five tabs share the width (at 320 px about 62 px each); a long label wraps onto a second line, never cut
  const tab = 'relative flex min-h-[60px] min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[11px] font-semibold leading-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500';
  const pill = (active: boolean) => cx('flex h-8 w-14 items-center justify-center rounded-full transition-colors', active && 'bg-brand-100');
  return (
    <nav ref={navRef} aria-label="Desk tabs" className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200/80 bg-white pb-[env(safe-area-inset-bottom)] no-print">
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

/** How wide a phone app's page grows: the same for its header and its sheet, so their edges line up. */
const SHEET_WIDTH = { narrow: 'max-w-md', wide: 'max-w-3xl', desk: 'max-w-3xl lg:max-w-6xl' } as const;
type SheetWidth = keyof typeof SHEET_WIDTH;

/** Gradient app header for the phone/tablet apps. */
export function MobileHeader({ title, subtitle, variant = 'brand', right, width = 'wide' }: { title: string; subtitle?: ReactNode; variant?: 'brand' | 'driver'; right?: ReactNode; width?: SheetWidth }) {
  return (
    <header className={cx('relative overflow-hidden px-3 pb-16 pt-5 text-white no-print', variant === 'driver' ? 'bg-driver-gradient' : 'bg-brand-gradient')}>
      <div className="pointer-events-none absolute -right-10 -top-16 h-48 w-48 rounded-full bg-white/10" />
      <div className="pointer-events-none absolute -bottom-20 left-10 h-40 w-40 rounded-full bg-white/5" />
      <div className={cx('relative mx-auto flex items-start justify-between gap-3 px-1', SHEET_WIDTH[width])}>
        <div className="min-w-0">
          {/* A back link in the subtitle gets a finger-sized target */}
          <div className="text-label-md font-medium uppercase tracking-wider text-white/70 [&_a]:inline-flex [&_a]:min-h-[48px] [&_a]:items-center">{subtitle}</div>
          <h1 className="mt-1.5 text-headline-sm font-bold">{title}</h1>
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

/** The godown desk works in one godown: without one, which it is comes first and no list is asked for. */
export function InventoryLayout() {
  const godown = useSession((s) => s.activeGodown);
  const holdsOne = useSession((s) => !!s.activeCompany && !!s.me?.godowns[s.activeCompany]?.length);
  if (godown) return <InventoryDesk />;
  return (
    <DeskGate desk="inventory">
      <main id="main" tabIndex={-1} className="mx-auto max-w-lg p-4 focus:outline-none">
        {holdsOne ? (
          <section aria-labelledby="which-godown">
            <h1 id="which-godown" className="text-title-lg font-semibold text-slate-900">
              Which godown?
            </h1>
            <p className="mb-4 mt-1 text-sm text-slate-600">The Godown desk shows one godown at a time. You can switch at the top of the screen.</p>
            <GodownChoice />
          </section>
        ) : (
          <EmptyState icon={Warehouse} title="No godown is set for you" description="Everything here belongs to a godown. Ask the supervisor to choose yours in Staff, then sign in again." />
        )}
      </main>
    </DeskGate>
  );
}

function InventoryDesk() {
  const canRead = useCanRead();
  // The tab badges read numbers alone (no directories): the lists they count are the same cached answers the screens read
  const { data: queued = 0 } = usePickingQueueCount();
  // The low items and the batches near expiry, counted by the service (GET /inventory/alerts/count), not a page of alerts
  const { stockAlerts } = useBadgeCounts(INVENTORY_BADGES);
  // Badge counts from the server's own total for that status (a one-row page), not from a first page of mixed rows
  const { data: toReceive = 0 } = useTransferCount('IN');
  // A1: transfers stay within one company, so a company with one godown has none.
  const { data: godowns = [] } = useGodowns();
  const canTransfer = godowns.filter((g) => g.active !== false).length > 1 || toReceive > 0;
  // E: receiving inspections and stock counts for this person (badges match the "for you" on each page).
  const { id: me } = useActor();
  const { data: myInspections = 0 } = useMyInspectionsCount(me);
  const { data: myCounts = 0 } = useMyCountsCount();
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
            '/inventory/transfers': [<ArrowRightLeft className={mIcon} />, toReceive],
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
export function MobileSheet({ children, wide, desk }: { children: ReactNode; wide?: boolean; desk?: boolean }) {
  // The sheet starts over the header, so a title that comes first lies on its colour and is white
  return (
    <div className="relative -mt-12 px-3">
      <div className={cx('mx-auto [&>section:first-child>h2]:text-white', SHEET_WIDTH[desk ? 'desk' : wide ? 'wide' : 'narrow'])}>{children}</div>
    </div>
  );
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
  useTripBook();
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
