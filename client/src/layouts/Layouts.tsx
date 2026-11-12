import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowRightLeft,
  BarChart3,
  BellRing,
  BookUser,
  Building2,
  CalendarCheck,
  CarFront,
  ClipboardCheck,
  ClipboardList,
  FileCheck2,
  FilePlus2,
  FileSpreadsheet,
  History,
  Keyboard,
  LayoutDashboard,
  Mail,
  MailPlus,
  PackagePlus,
  Package,
  PackageSearch,
  PackageX,
  ReceiptText,
  ScanLine,
  Settings2,
  ShieldCheck,
  Truck,
  Users,
  UsersRound,
  Vault,
  Wallet,
  Warehouse,
  BadgePercent,
  Banknote,
  Eraser,
  FileMinus2,
  PackageOpen,
  Scale,
  Tags, RefreshCw } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { shortName } from '../components/RoleSwitcherBar';
import { Avatar, Button, cx } from '../components/ui';
import { useActor } from '../hooks/useActor';
import {
  useGodownCounts,
  useInspectionQueue,
  useInventoryAlerts,
  useLoadingTrips,
  useOrders,
  usePickingQueue,
  useProductRequests,
  usePurchaseOrders,
  useScans,
  useStockTake,
  useSupplierBills,
  useTransfers,
  useGodowns,
  useIncoming,
  useCreditNotes,
  useOfficeCash,
  useReturns,
  useStockDocs,
  useNotYetInTally,
} from '../hooks/useApi';
import { NetworkPill } from '../components/Offline';
import { useDeskPersona } from '../components/RoleSwitcherBar';
import type { Permission } from '../auth/permissions.generated';
import { DEMO_ACCESS, DEMO_BY_NAME } from '../data/demoAccess';
import { MyDesk } from '../modules/staff/MyDesk';
import { useSession, type DeskKey } from '../store/session';
import type { UserRole } from '../types';

interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  count?: number;
  tone?: 'rose' | 'amber';
}

// The acting role's name under the menu, and the desk's in its gate: labels only, never a check.
const ROLE_LABEL: Record<UserRole, string> = { BILLING: 'Billing desk', INVENTORY: 'Godown', DRIVER: 'Driver', ADMIN: 'Supervisor', MANAGEMENT: 'Management', SECURITY: 'Security', PURCHASE: 'Purchase desk' };

/** What opens each desk (data/demoAccess.ts). PRD §1: the Supervisor and the MD can view every screen. */
const DESK_OPENS: Record<DeskKey, readonly Permission[]> = {
  billing: DEMO_ACCESS.billingDesk,
  purchase: DEMO_ACCESS.purchaseDesk,
  inventory: DEMO_ACCESS.inventoryDesk,
  security: DEMO_ACCESS.securityDesk,
  driver: DEMO_ACCESS.driverDesk,
  admin: DEMO_ACCESS.supervisorDesk,
  management: DEMO_ACCESS.managementDesk,
};

/**
 * A desk's gate: the acting role's permissions open it. C2: a person who holds the desk's own persona but acts as another
 * is switched to it by the persona bar, so the menus and the audit trail follow (Biju opening a load check acts as Security).
 */
export function DeskGate({ desk, children }: { desk: DeskKey; children: ReactNode }) {
  const { user, can } = useActor();
  const persona = useDeskPersona(desk);
  const home = useSession((s) => s.home);
  // In the real app the acting role menu switches roles; the persona bar's switching is the demo's alone
  const inRealApp = useSession((s) => s.real !== null);
  const navigate = useNavigate();
  const opens = can(DESK_OPENS[desk]);
  const switchToHeld = !inRealApp && !!user && !opens && persona.mine;
  const { actHere } = persona;
  useEffect(() => {
    if (switchToHeld) actHere();
  }, [switchToHeld, actHere]);
  if (!user) return null;
  if (opens || (!inRealApp && persona.mine)) return <>{children}</>;
  if (inRealApp)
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
  const label = ROLE_LABEL[persona.role].toLowerCase();
  return (
    <div className="mx-auto mt-20 max-w-md px-4 text-center">
      <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-500">
        <ShieldCheck className="h-7 w-7" />
      </div>
      <p className="text-lg font-semibold text-slate-900">This screen belongs to the {label}.</p>
      <p className="mt-1 text-sm text-slate-500">Switch persona in the bar above to continue.</p>
      <div className="mt-5 flex justify-center gap-2">
        <Button disabled={!persona.someone} onClick={persona.switchToSomeone}>
          Switch to {label}
        </Button>
        <Button variant="secondary" onClick={() => navigate(home)}>
          Back to my screens
        </Button>
      </div>
    </div>
  );
}

const icon = 'h-[18px] w-[18px]';

function SideNavLink({ item }: { item: NavItem }) {
  return (
    <NavLink
      to={item.to}
      className={({ isActive }) =>
        cx(
          'group flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors',
          isActive ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
        )
      }
    >
      {({ isActive }) => (
        <>
          <span className={cx(isActive ? 'text-brand-600' : 'text-slate-400 group-hover:text-slate-600')}>{item.icon}</span>
          <span className="flex-1">{item.label}</span>
          {!!item.count && (
            <span className={cx('rounded-full px-1.5 text-[11px] font-bold leading-5 text-white', item.tone === 'amber' ? 'bg-amber-500' : 'bg-rose-500')}>{item.count}</span>
          )}
        </>
      )}
    </NavLink>
  );
}

/** Billing desk + supervisor shell: sidebar on desktop, scrollable tab strip on narrow screens. */
function DesktopShell() {
  const { role, user, id: actorId, can, canByName } = useActor();
  // A desk's own items go by name, so the supervisor's wildcard does not bring them along (data/demoAccess.ts DEMO_BY_NAME)
  const purchaseOwn = canByName(DEMO_BY_NAME.purchaseWork);
  const mdOwn = canByName(DEMO_BY_NAME.mdOwn);
  const { data: tallyCount } = useNotYetInTally(actorId, can(DEMO_ACCESS.tallyView));
  const { data: flagged = [] } = useOrders(['DISCREPANCY_FLAGGED']);
  const { data: holds = [] } = useOrders(['CREDIT_HOLD']);
  // A3: orders waiting for the supervisor's price approval.
  const { data: priceHolds = [] } = useOrders(['PRICE_HOLD']);
  // E: the supervisor's purchase approvals and stock-take adjustments waiting.
  const { data: poApprovals = [] } = usePurchaseOrders(['AWAITING_APPROVAL']);
  const { data: bills = [] } = useSupplierBills();
  const { data: stockTake } = useStockTake();
  const billApprovals = bills.filter((b) => b.status === 'AWAITING_ACCEPTANCE').length;
  const countApprovals = stockTake?.counts.filter((c) => c.status === 'AWAITING_APPROVAL').length ?? 0;
  // F: scanned documents waiting to be confirmed, and new products waiting for approval.
  const { data: orderScans = [] } = useScans('CUSTOMER_ORDER');
  const { data: billScans = [] } = useScans('SUPPLIER_BILL');
  const { data: productRequests = [] } = useProductRequests();
  const openScans = (rows: typeof orderScans) => rows.filter((r) => r.status === 'READ' || r.status === 'NEEDS_REVIEW').length;
  const pendingProducts = productRequests.filter((r) => r.status === 'PENDING').length;
  // A1: sister-company invoices waiting to be received or billed.
  const { data: incoming = [] } = useIncoming();
  const incomingOpen = incoming.filter((r) => r.stage === 'NEW' || r.stage === 'TO_BILL').length;
  // A4: credit notes, petty cash and stock documents waiting for the supervisor; goods credited but not received.
  const { data: creditNotes = [] } = useCreditNotes();
  const { data: officeCash } = useOfficeCash();
  const { data: stockDocs = [] } = useStockDocs(user?.id ?? '', role);
  const cnFlags = creditNotes.filter((n) => n.inspection && n.inspection.notReceivedQty > 0 && !n.inspection.flagAckAt).length;
  const cashStockWaiting = creditNotes.filter((n) => n.status === 'AWAITING_APPROVAL').length + stockDocs.filter((d) => d.status === 'AWAITING_APPROVAL').length + (officeCash?.pettyWaiting.length ?? 0);

  const management: { title: string; items: NavItem[] } = {
    title: 'Management',
    items: [
      { to: '/management/dashboard', label: 'MD dashboard', icon: <BarChart3 className={icon} /> },
      { to: '/reports', label: 'Reports', icon: <FileSpreadsheet className={icon} /> },
      { to: '/admin/activity', label: 'Activity log', icon: <History className={icon} /> },
      { to: '/admin/fleet', label: 'Fleet board', icon: <CarFront className={icon} /> },
    ],
  };
  // E: the Purchase desk (Purchase role; the supervisor and the MD see it too).
  const purchase: { title: string; items: NavItem[] } = {
    title: 'Purchase',
    items: [
      { to: '/purchase/orders', label: 'Purchase orders', icon: <ClipboardList className={icon} />, count: purchaseOwn ? poApprovals.length : undefined, tone: 'amber' },
      { to: '/purchase/receiving', label: 'Receiving', icon: <PackageSearch className={icon} /> },
      { to: '/purchase/incoming', label: 'Incoming (sister)', icon: <ArrowDownToLine className={icon} />, count: incomingOpen, tone: 'amber' },
      { to: '/purchase/bills', label: 'Supplier bills', icon: <FileCheck2 className={icon} /> },
      { to: '/purchase/scan', label: 'Scan bill', icon: <ScanLine className={icon} />, count: openScans(billScans), tone: 'amber' },
      { to: '/purchase/new-products', label: 'New products', icon: <PackagePlus className={icon} />, count: pendingProducts, tone: 'amber' },
      { to: '/purchase/prices', label: 'Price lists', icon: <Tags className={icon} /> },
      { to: '/purchase/payments', label: 'Supplier payments', icon: <Wallet className={icon} /> },
      { to: '/purchase/suppliers', label: 'Suppliers', icon: <Truck className={icon} /> },
      ...(purchaseOwn ? [{ to: '/purchase/reports', label: 'Reports', icon: <FileSpreadsheet className={icon} /> }] : []),
    ],
  };
  // The menus follow the acting role's permissions
  const groups: { title: string; items: NavItem[] }[] = purchaseOwn ? [purchase] : [
    ...(mdOwn ? [management] : []),
    {
      title: 'Sales desk',
      items: [
        { to: '/billing/overview', label: 'Overview', icon: <LayoutDashboard className={icon} /> },
        { to: '/billing/new', label: 'New order', icon: <FilePlus2 className={icon} /> },
        { to: '/billing/scan', label: 'Scan order', icon: <ScanLine className={icon} />, count: openScans(orderScans), tone: 'amber' },
        { to: '/billing/orders', label: 'Orders', icon: <ClipboardList className={icon} /> },
        { to: '/billing/discrepancies', label: 'Discrepancies', icon: <AlertTriangle className={icon} />, count: flagged.length, tone: 'amber' },
        { to: '/billing/dispatch', label: 'Dispatch', icon: <Truck className={icon} /> },
        { to: '/billing/receipts', label: 'Receipts', icon: <ReceiptText className={icon} /> },
        { to: '/billing/customers', label: 'Customers & dues', icon: <BookUser className={icon} /> },
        { to: '/billing/counter', label: 'Counter closing', icon: <Vault className={icon} /> },
        { to: '/billing/credit-notes', label: 'Credit notes', icon: <FileMinus2 className={icon} />, count: cnFlags, tone: 'amber' },
        { to: '/billing/office-cash', label: 'Office cash', icon: <Banknote className={icon} /> },
        { to: '/billing/codes', label: 'Product codes', icon: <Keyboard className={icon} /> },
        { to: '/billing/crew', label: 'Crew board', icon: <UsersRound className={icon} /> },
        { to: '/billing/email', label: 'E-mail outbox', icon: <Mail className={icon} /> },
        ...(canByName(DEMO_BY_NAME.billingWork) ? [{ to: '/reports', label: 'Reports', icon: <FileSpreadsheet className={icon} /> }] : []),
      ],
    },
    {
      title: 'Supervisor',
      items: [
        { to: '/admin/overrides', label: 'Credit approvals', icon: <ShieldCheck className={icon} />, count: holds.length },
        { to: '/admin/price-approvals', label: 'Price approvals', icon: <BadgePercent className={icon} />, count: priceHolds.length },
        { to: '/admin/cash-stock-approvals', label: 'Cash & stock approvals', icon: <Scale className={icon} />, count: cashStockWaiting, tone: 'amber' },
        ...(can(DEMO_ACCESS.supervisorMenu)
          ? [
              { to: '/admin/purchase-approvals', label: 'Purchase approvals', icon: <ShieldCheck className={icon} />, count: poApprovals.length + billApprovals, tone: 'amber' as const },
              { to: '/admin/stocktake', label: 'Stock-take', icon: <CalendarCheck className={icon} />, count: countApprovals, tone: 'amber' as const },
              { to: '/admin/staff', label: 'Staff & roles', icon: <Users className={icon} /> },
              { to: '/admin/stock', label: 'Stock ledger', icon: <Warehouse className={icon} /> },
              { to: '/admin/settings', label: 'Rules & settings', icon: <Settings2 className={icon} /> },
              { to: '/admin/settings/tally', label: 'Tally sync', icon: <RefreshCw className={icon} />, count: tallyCount?.needsPerson || tallyCount?.count || 0, tone: tallyCount?.needsPerson ? ('rose' as const) : ('amber' as const) },
              { to: '/admin/email', label: 'Customer e-mail', icon: <MailPlus className={icon} /> },
            ]
          : []),
        ...(mdOwn
          ? [
              { to: '/admin/stock', label: 'Stock ledger', icon: <Warehouse className={icon} /> },
              { to: '/admin/settings/company', label: 'Company master', icon: <Building2 className={icon} /> },
              { to: '/admin/settings/tally', label: 'Tally sync', icon: <RefreshCw className={icon} />, count: tallyCount?.needsPerson || tallyCount?.count || 0, tone: tallyCount?.needsPerson ? ('rose' as const) : ('amber' as const) },
            ]
          : []),
      ],
    },
    // The supervisor and the MD view the purchase desk too; the supervisor gets the MD's menu last.
    ...(can(DEMO_ACCESS.managementDesk) ? [purchase] : []),
    ...(can(DEMO_ACCESS.supervisorMenu) ? [management] : []),
  ];
  const all = groups.flatMap((g) => g.items);

  return (
    <div className="lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
      <aside className="sticky top-12 hidden h-[calc(100vh-3rem)] flex-col border-r border-slate-200/80 bg-white/80 backdrop-blur lg:flex no-print">
        <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-5">
          {groups.map((g) => (
            <div key={g.title}>
              <div className="mb-1.5 px-3 text-label-sm font-semibold uppercase tracking-wider text-slate-400">{g.title}</div>
              <div className="space-y-0.5">
                {g.items.map((i) => (
                  <SideNavLink key={i.to} item={i} />
                ))}
              </div>
            </div>
          ))}
        </nav>
        {user && (
          <div className="m-3 flex items-center gap-3 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/70">
            <Avatar name={shortName(user.fullName)} />
            <div className="min-w-0 leading-tight">
              <div className="truncate text-sm font-semibold text-slate-900">{shortName(user.fullName)}</div>
              <div className="text-xs text-slate-500">{ROLE_LABEL[role]}</div>
            </div>
          </div>
        )}
      </aside>
      <nav className="sticky top-12 z-30 flex gap-1 overflow-x-auto border-b border-slate-200 bg-white/90 px-3 py-2 backdrop-blur scrollbar-none lg:hidden no-print">
        {all.map((i) => (
          <NavLink
            key={i.to}
            to={i.to}
            className={({ isActive }) =>
              cx('flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium', isActive ? 'bg-brand-50 text-brand-700' : 'text-slate-600')
            }
          >
            {i.icon}
            {i.label}
            {!!i.count && <span className="rounded-full bg-rose-500 px-1.5 text-[11px] font-bold text-white">{i.count}</span>}
          </NavLink>
        ))}
      </nav>
      <main className="min-w-0 px-4 py-6 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-[1360px]">
          <MyDesk className="mb-5" />
          <Outlet />
        </div>
      </main>
    </div>
  );
}

export function BillingLayout() {
  return (
    <DeskGate desk="billing">
      <DesktopShell />
    </DeskGate>
  );
}

/** Module K dashboard: the MD's home; the supervisor may view it too. */
export function ManagementLayout() {
  return (
    <DeskGate desk="management">
      <DesktopShell />
    </DeskGate>
  );
}

/** E: the Purchase desk (suppliers, POs, receiving, supplier bills, payments). */
export function PurchaseLayout() {
  return (
    <DeskGate desk="purchase">
      <DesktopShell />
    </DeskGate>
  );
}

export function AdminLayout() {
  return (
    <DeskGate desk="admin">
      <DesktopShell />
    </DeskGate>
  );
}

/** Bottom tab bar. E: more than six tabs (the godown app) scroll sideways at phone width, each keeping a 64 px target. */
function MobileNav({ items }: { items: NavItem[] }) {
  const many = items.length > 6;
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200/80 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur no-print">
      <div className={cx('mx-auto flex max-w-3xl px-2', many && 'overflow-x-auto scrollbar-none')}>
        {items.map((i) => (
          <NavLink
            key={i.to}
            to={i.to}
            className={({ isActive }) =>
              cx('relative flex min-h-[60px] flex-1 flex-col items-center justify-center gap-1 text-[11px] font-semibold', many && 'min-w-[64px] shrink-0', isActive ? 'text-brand-700' : 'text-slate-500')
            }
          >
            {({ isActive }) => (
              <>
                <span className={cx('flex h-8 w-14 items-center justify-center rounded-full transition-colors', isActive && 'bg-brand-100')}>{i.icon}</span>
                {i.label}
                {!!i.count && <span className="absolute right-[calc(50%-26px)] top-1.5 rounded-full bg-rose-500 px-1.5 text-[11px] font-bold text-white">{i.count}</span>}
              </>
            )}
          </NavLink>
        ))}
      </div>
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
          <div className="text-label-md font-medium uppercase tracking-wider text-white/70">{subtitle}</div>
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
  const { data: queue = [] } = usePickingQueue();
  const { data: alerts } = useInventoryAlerts();
  const { data: transfers = [] } = useTransfers();
  const transfersInTransit = transfers.filter((t) => t.status === 'IN_TRANSIT').length;
  // A1: transfers stay within one company, so a company with one godown has none.
  const { data: godowns = [] } = useGodowns();
  const canTransfer = godowns.filter((g) => g.active !== false).length > 1 || transfersInTransit > 0;
  // E: receiving inspections and stock counts for this person (badges match the "for you" on each page).
  const { id: me } = useActor();
  const { data: inspections = [] } = useInspectionQueue();
  const { data: counts } = useGodownCounts();
  const myInspections = inspections.filter((g) => g.assignedTo === me).length;
  const myCounts = counts ? [...counts.due, ...counts.open].filter((c) => c.assignedTo === me).length : 0;
  // A4: returned goods waiting for the godown's sign-off.
  const { data: returns = [] } = useReturns();
  const returnsWaiting = returns.filter((r) => r.status === 'AWAITING_INSPECTION').length;
  return (
    <DeskGate desk="inventory">
      <div className="pb-24">
        <Outlet />
      </div>
      <MobileNav
        items={[
          { to: '/inventory/queue', label: 'Pick queue', icon: <ClipboardCheck className={mIcon} />, count: queue.length },
          { to: '/inventory/receiving', label: 'Receive', icon: <PackageSearch className={mIcon} />, count: myInspections },
          { to: '/inventory/returns', label: 'Returns', icon: <PackageOpen className={mIcon} />, count: returnsWaiting },
          { to: '/inventory/counts', label: 'Counts', icon: <CalendarCheck className={mIcon} />, count: myCounts },
          { to: '/inventory/alerts', label: 'Alerts', icon: <BellRing className={mIcon} />, count: alerts?.count },
          ...(canTransfer ? [{ to: '/inventory/transfers', label: 'Transfers', icon: <ArrowRightLeft className={mIcon} />, count: transfersInTransit }] : []),
          { to: '/inventory/damaged', label: 'Damage', icon: <PackageX className={mIcon} /> },
          { to: '/inventory/stock-docs', label: 'Write-offs', icon: <Eraser className={mIcon} /> },
          { to: '/inventory/stock', label: 'Stock', icon: <Package className={mIcon} /> },
          { to: '/inventory/crew', label: 'Crew', icon: <UsersRound className={mIcon} /> },
        ]}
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
  const { data: loading = [] } = useLoadingTrips();
  return (
    <DeskGate desk="security">
      <div className="pb-40">
        <Outlet />
      </div>
      <MobileNav
        items={[
          { to: '/security/trips', label: 'Load check', icon: <ShieldCheck className={mIcon} />, count: loading.filter((t) => t.status === 'LOADING').length },
          { to: '/security/crew', label: 'Crew', icon: <UsersRound className={mIcon} /> },
        ]}
      />
    </DeskGate>
  );
}

export function DriverLayout() {
  return (
    <DeskGate desk="driver">
      <div className="pb-24">
        <Outlet />
      </div>
      <MobileNav
        items={[
          { to: '/driver/run-sheet', label: 'Run sheet', icon: <Truck className={mIcon} /> },
          { to: '/driver/crew', label: 'Crew', icon: <UsersRound className={mIcon} /> },
        ]}
      />
    </DeskGate>
  );
}
