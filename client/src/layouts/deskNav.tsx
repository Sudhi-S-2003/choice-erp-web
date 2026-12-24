// The desks' side menu (billing, supervisor, purchase, management), as data. Every group and every item names the
// permission rule that lets a person in: the rule of the desk gate its page sits behind (auth/deskAccess.ts, built from
// the backend routes), and for one desk's own work a rule held BY NAME, where the supervisor's wildcard does not count.
// Nothing here knows a role: a custom role sees exactly the menus its permissions open (rule.md, section 1).
//
// One menu per person, and it never rearranges (23 Dec 2026, owner): their own desk's group first, then the others in one
// fixed order, on every page. Until then the group of whichever desk was open jumped to the top, so the same person met four
// different menus. The desk shown in the top bar is read from the open item (lib/currentDesk.ts), never the other way round.
import {
  AlertTriangle,
  ArrowDownToLine,
  BadgeCheck,
  BadgePercent,
  Banknote,
  BarChart3,
  Bell,
  BookOpen,
  BookUser,
  Building2,
  CalendarCheck,
  CalendarClock,
  CalendarX2,
  CarFront,
  ClipboardList,
  Command,
  FileCheck2,
  FileMinus2,
  FilePen,
  FilePlus2,
  FileSpreadsheet,
  HandCoins,
  History,
  Home,
  Keyboard,
  KeyRound,
  LayoutDashboard,
  ListTree,
  LogOut,
  Mail,
  MailPlus,
  Package,
  PackagePlus,
  PackageSearch,
  ReceiptText,
  RefreshCw,
  Scale,
  ScanLine,
  Settings2,
  ShieldCheck,
  SearchX,
  Tags,
  TrendingUp,
  Truck,
  UserCog,
  UserRound,
  Users,
  UsersRound,
  Vault,
  Wallet,
  Warehouse,
  Cog,
  Megaphone,
  PauseCircle,
} from 'lucide-react';
import { useCallback, type ReactNode } from 'react';
import type { Permission } from '../auth/permissions.generated';
import { ACCESS } from '../auth/access';
import { DESK_ACCESS, DESK_BY_NAME } from '../auth/deskAccess';
import { allows as rulePasses, heldByName } from '../auth/can';
import { homeDeskKey, homeFor, type Desk, type DeskKey } from '../auth/desks';
import { ROUTES, type RouteKey } from '../auth/routes.generated';
import { useActor } from '../hooks/useActor';
import { STATUTORY_SECTIONS, statutorySectionTo } from '../domain/statutorySections';
import { SETTINGS_HOME, SETTINGS_SECTIONS } from '../modules/admin/settingsSections';
import { TALLY_TABS, tallyTabTo } from '../modules/admin/tally/tallyTabs';
import { PRICE_TABS, priceTabTo } from '../modules/admin/prices/priceTabs';
import { EMAIL_AREA_SECTIONS, OUTBOX_TABS } from '../modules/email/emailSections';
import { DISCREPANCY_VIEWS, discrepancyViewTo } from '../modules/billing/discrepancyViews';

type Rule = readonly Permission[];

/**
 * A part of a page that the screen search finds (real/screenSearch.ts), never the menu: a sub-page, a "new" page or a tab
 * (?tab=). It shows only where its page shows, and only to a person who also passes its own checks, which can be stricter
 * (rule.md, section 1). The lists come from each screen's own tab data, so they cannot drift from the screen.
 */
export interface NavChild {
  to: string;
  label: string;
  /** Other words people type in the search. */
  keywords?: string;
  /** Every one of these rules must pass too (any one permission of each; the wildcard counts). */
  needs?: readonly Rule[];
  /** …and one of these held by name (the wildcard does not count). */
  byName?: Rule;
  /** The routes that fill it: shown only to a person who may read one of them. */
  reads?: readonly RouteKey[];
}

export interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  /**
   * The backend routes that fill the page: it shows only to a person who may read one of them. The desk gate opens on any
   * one of the desk's permissions, so without this the MD (who reads invoices and customers, not orders) was offered
   * Orders, Dispatch and Credit approvals, which then showed empty lists.
   */
  reads?: readonly RouteKey[];
  /** Shown when the person passes this rule (any one permission; the wildcard counts). */
  rule: Rule;
  /** …and also holds one of these by name (the wildcard does not count). */
  byName?: Rule;
  count?: number;
  tone?: 'rose' | 'amber';
  /**
   * Left out of the menu when the person may also open this other item, which holds the same screen (29 Nov 2026: the sales
   * desk's "E-mail outbox" is the supervisor's "E-mail" > Outbox; a supervisor saw both). The page itself stays at its address.
   */
  notWith?: string;
  /** Other words that find it in the screen search (Go To and the phone's More screens). */
  keywords?: string;
  /** Its parts the screen search finds once something is typed (never in the menu or the browse list). */
  children?: readonly NavChild[];
}

export interface NavGroup {
  /** The desk the group's pages belong to. 'you' and 'blog' belong to no desk: a person's own pages, then the Blog, always last. */
  desk: DeskKey | 'you' | 'blog';
  title: string;
  /** The whole group is hidden without it. */
  rule: Rule;
  items: NavItem[];
}

export interface NavChecks {
  allows(rule: Rule): boolean;
  byName(rule: Rule): boolean;
  /** May the person call this route (its permissions, from auth/routes.generated.ts)? */
  reads(route: RouteKey): boolean;
}

/** The badge counts the menu shows (work waiting). */
export interface NavCounts {
  flagged: number;
  creditHolds: number;
  priceHolds: number;
  poApprovals: number;
  billApprovals: number;
  countApprovals: number;
  orderScans: number;
  billScans: number;
  pendingProducts: number;
  incomingOpen: number;
  creditNoteFlags: number;
  cashStockWaiting: number;
  /** Tally jobs waiting to be sent, and those that failed and need a person (that count shows first, in rose). */
  tally: { count: number; needsPerson: number };
  /** 0.1.0 (A9): rate changes nobody has marked seen (GET /inventory/rate-changes/unseen-count). */
  rateChangesUnseen?: number;
}

// ---------------------------------------------------------------- the pages' parts, for the screen search
// Each list is read from the screen's own data (its tabs or sections), so a tab added to a screen is found by search too.

/** Rules & settings: every settings section but the page itself, each by its own permission. */
const SETTINGS_PARTS: readonly NavChild[] = SETTINGS_SECTIONS.filter((s) => s.to !== SETTINGS_HOME).map((s) => ({ to: s.to, label: s.label, keywords: s.keywords, needs: [s.need] }));
/** Tally sync: each tab but the overview (the page itself); Connections only for whoever runs the sync. */
const TALLY_PARTS: readonly NavChild[] = TALLY_TABS.filter((t) => t.value !== 'overview').map((t) => ({ to: tallyTabTo(t.value), label: t.label, keywords: t.keywords, needs: t.run ? [DESK_ACCESS.tallyRun] : undefined }));
/** The supervisor's E-mail area: its pages. */
const EMAIL_AREA_PARTS: readonly NavChild[] = EMAIL_AREA_SECTIONS.map((s) => ({ to: s.to, label: s.label, keywords: s.keywords, needs: [s.need] }));
/** An outbox's tabs on its page (the sales desk's /billing/email). */
const outboxParts = (base: string): readonly NavChild[] => OUTBOX_TABS.map((t) => ({ to: `${base}?tab=${t.value}`, label: t.label, keywords: t.keywords, needs: [t.need] }));
/** The statutory register's sections, each by the route that fills it. */
const STATUTORY_PARTS: readonly NavChild[] = STATUTORY_SECTIONS.map((s) => ({ to: statutorySectionTo('/billing/statutory', s), label: s.label, keywords: s.keywords, reads: [s.reads] }));
/** Price lists' tabs but the first (the page itself); Customer prices as the page offers it. */
const priceParts = (base: string): readonly NavChild[] =>
  PRICE_TABS.filter((t) => t.value !== 'LISTS').map((t) => ({ to: priceTabTo(base, t.value), label: t.label, keywords: t.keywords, needs: t.customers ? [DESK_ACCESS.customerRead, DESK_ACCESS.customerPricesView] : undefined }));
const DISCREPANCY_PARTS: readonly NavChild[] = DISCREPANCY_VIEWS.filter((v) => v.value !== 'queue').map((v) => ({ to: discrepancyViewTo(v.value), label: v.label, keywords: v.keywords, needs: [DESK_ACCESS.pickDiscrepancyLog] }));

/** The groups after the person's own desk, in this order. */
const GROUP_ORDER: readonly DeskKey[] = ['billing', 'admin', 'purchase', 'management'];

const icon = 'h-[18px] w-[18px]';

/**
 * The order inside a group (23 Dec 2026, owner): the day's work first, in the order it is done, then what it is looked up in, then
 * setup. Pages of one kind stand together: a new page goes beside its kind, never at the end.
 */
function groups(checks: NavChecks, c: NavCounts): NavGroup[] {
  const tallyCount = c.tally.needsPerson || c.tally.count || 0;
  const tallyTone = c.tally.needsPerson ? ('rose' as const) : ('amber' as const);
  return [
    {
      desk: 'billing',
      title: 'Sales desk',
      rule: DESK_ACCESS.billingDesk,
      items: [
        { to: '/billing/overview', label: 'Overview', icon: <LayoutDashboard className={icon} />, reads: ['GET /orders/overview'], rule: DESK_ACCESS.billingDesk },
        { to: '/billing/new', label: 'New order', icon: <FilePlus2 className={icon} />, reads: ['POST /orders'], rule: DESK_ACCESS.billingDesk },
        { to: '/billing/scan', label: 'Scan order', icon: <ScanLine className={icon} />, reads: ['GET /documents'], rule: DESK_ACCESS.billingDesk, count: c.orderScans, tone: 'amber' },
        { to: '/billing/orders', label: 'Orders', icon: <ClipboardList className={icon} />, reads: ['GET /orders'], rule: DESK_ACCESS.billingDesk },
        { to: '/billing/discrepancies', label: 'Discrepancies', icon: <AlertTriangle className={icon} />, reads: ['GET /orders'], rule: DESK_ACCESS.billingDesk, count: c.flagged, tone: 'amber', children: DISCREPANCY_PARTS },
        { to: '/billing/dispatch', label: 'Dispatch', icon: <Truck className={icon} />, reads: ['GET /dispatch/trips'], rule: DESK_ACCESS.billingDesk },
        // Web 0.1.0 (26 Nov 2026): the statutory registers and retry queues (compliance:einvoice_view or compliance:eway_bill_view)
        { to: '/billing/statutory', label: 'e-Invoices & e-Way Bills', icon: <FileCheck2 className={icon} />, reads: ['GET /compliance/einvoices', 'GET /compliance/eway-bills'], rule: DESK_ACCESS.billingDesk, children: STATUTORY_PARTS },
        { to: '/billing/receipts', label: 'Receipts', icon: <ReceiptText className={icon} />, reads: ['GET /receivables/receipts'], rule: DESK_ACCESS.billingDesk },
        { to: '/billing/customers', label: 'Customers & dues', icon: <BookUser className={icon} />, reads: ['GET /receivables'], rule: DESK_ACCESS.billingDesk },
        // 0.2.0 step 5-11: customer groups, the sets a notice or a statement goes to (viewed with customer:read, kept with customer:group_manage)
        { to: '/billing/customer-groups', label: 'Customer groups', icon: <UsersRound className={icon} />, reads: ['GET /customers/groups'], rule: DESK_ACCESS.billingDesk },
        { to: '/billing/credit-notes', label: 'Credit notes', icon: <FileMinus2 className={icon} />, reads: ['GET /receivables/credit-notes'], rule: DESK_ACCESS.billingDesk, count: c.creditNoteFlags, tone: 'amber', children: [{ to: '/billing/credit-notes/new', label: 'New credit note', keywords: 'raise return refund', byName: DESK_BY_NAME.creditNoteRaise }] },
        { to: '/billing/office-cash', label: 'Office cash', icon: <Banknote className={icon} />, reads: ['GET /office-cash'], rule: DESK_ACCESS.billingDesk },
        { to: '/billing/counter', label: 'Counter closing', icon: <Vault className={icon} />, reads: ['GET /counter/day'], rule: DESK_ACCESS.billingDesk },
        { to: '/billing/codes', label: 'Product codes', icon: <Keyboard className={icon} />, reads: ['GET /inventory/items'], rule: DESK_ACCESS.billingDesk },
        // 0.1.0 (A8): batches near expiry, on their last day or expired, to sell first
        { to: '/billing/near-expiry', label: 'Near expiry', icon: <CalendarX2 className={icon} />, reads: ['GET /inventory/near-expiry'], rule: DESK_ACCESS.billingDesk },
        { to: '/billing/crew', label: 'Crew board', icon: <UsersRound className={icon} />, reads: ['GET /staff/crew-board'], rule: DESK_ACCESS.billingDesk },
        // P8 phase 3: the outbox and its tabs (blocked addresses, notice opt-outs, notices), each by its own read
        { to: '/billing/email', label: 'E-mail outbox', icon: <Mail className={icon} />, reads: ['GET /email/messages', 'GET /email/suppressions', 'GET /email/opt-outs', 'GET /notices'], rule: DESK_ACCESS.billingDesk, notWith: '/admin/email', children: outboxParts('/billing/email') },
        { to: '/reports', label: 'Reports', icon: <FileSpreadsheet className={icon} />, rule: DESK_ACCESS.billingDesk, byName: [...DESK_BY_NAME.billingWork, ...DESK_BY_NAME.accountsWork] },
        // 0.1.0 (A10): a role holding only reports:claims_view reaches the sales desk for Possible claims (DESK_ACCESS.billingDesk)
        // By name, as the line above: the supervisor's Reports is Management's, so opening it never leaves that group
        { to: '/reports', label: 'Reports', icon: <FileSpreadsheet className={icon} />, reads: ['GET /reports/CLAIMS'], rule: DESK_ACCESS.claimsView, byName: DESK_ACCESS.claimsView },
      ],
    },
    {
      desk: 'admin',
      title: 'Supervisor',
      // The staff records open without the desk (a role that only keeps staff accounts); every item has its own rule
      rule: [...DESK_ACCESS.supervisorDesk, ...ACCESS.staffScreen, ...ACCESS.rolesScreen, ...ACCESS.designationsScreen, ...ACCESS.leavingReasonsScreen, ...ACCESS.staffGroupsScreen],
      items: [
        { to: '/admin/overrides', label: 'Credit approvals', icon: <ShieldCheck className={icon} />, reads: ['GET /orders/credit-overrides'], rule: DESK_ACCESS.supervisorDesk, count: c.creditHolds },
        { to: '/admin/price-approvals', label: 'Price approvals', icon: <BadgePercent className={icon} />, reads: ['GET /orders'], rule: DESK_ACCESS.supervisorDesk, count: c.priceHolds },
        { to: '/admin/purchase-approvals', label: 'Purchase approvals', icon: <ShieldCheck className={icon} />, reads: ['GET /purchase/orders', 'GET /payables/bills'], rule: DESK_ACCESS.supervisorMenu, count: c.poApprovals + c.billApprovals, tone: 'amber' },
        { to: '/admin/cash-stock-approvals', label: 'Cash & stock approvals', icon: <Scale className={icon} />, reads: ['GET /receivables/credit-notes', 'GET /office-cash', 'GET /stock-docs'], rule: DESK_ACCESS.supervisorDesk, count: c.cashStockWaiting, tone: 'amber' },
        // 0.1.0 (S2): the supervisor manages them (order:credit_override), the MD reads them (order:credit_allowance_view)
        { to: '/admin/credit-allowances', label: 'Credit allowances', icon: <HandCoins className={icon} />, reads: ['GET /orders/credit-allowances'], rule: DESK_ACCESS.supervisorDesk },
        // 0.1.0 step 3: the rate-change log (pricing:rate_changes_view; the MD too) and each service's jobs (admin:settings:manage or :view)
        { to: '/admin/rate-changes', label: 'Rate changes', icon: <TrendingUp className={icon} />, reads: ['GET /inventory/rate-changes'], rule: DESK_ACCESS.supervisorDesk, count: c.rateChangesUnseen, tone: 'amber' },
        { to: '/admin/stocktake', label: 'Stock-take', icon: <CalendarCheck className={icon} />, reads: ['GET /inventory/stocktake/overview'], rule: DESK_ACCESS.supervisorMenu, count: c.countApprovals, tone: 'amber' },
        { to: '/admin/stock', label: 'Stock ledger', icon: <Warehouse className={icon} />, reads: ['GET /inventory/items'], rule: DESK_ACCESS.supervisorMenu },
        // The MD's own line for it (viewed, not edited), as Company master below
        { to: '/admin/stock', label: 'Stock ledger', icon: <Warehouse className={icon} />, reads: ['GET /inventory/items'], rule: DESK_ACCESS.supervisorDesk, byName: DESK_BY_NAME.mdOwn },
        // The vehicle master: the supervisor adds and edits (logistics:vehicle_manage), the MD reads it
        { to: '/admin/vehicles', label: 'Vehicles', icon: <CarFront className={icon} />, reads: ['GET /fleet/vehicles'], rule: DESK_ACCESS.supervisorDesk },
        { to: '/admin/staff', label: 'Staff', icon: <Users className={icon} />, rule: ACCESS.staffScreen },
        // 0.2.0 part 3: staff groups, used wherever people are chosen (staff:group_manage)
        { to: '/admin/staff-groups', label: 'Staff groups', icon: <UsersRound className={icon} />, rule: ACCESS.staffGroupsScreen },
        // 0.2.0 part 8: the staff records' managed lists
        { to: '/admin/designations', label: 'Designations', icon: <BadgeCheck className={icon} />, rule: ACCESS.designationsScreen },
        { to: '/admin/leaving-reasons', label: 'Leaving reasons', icon: <LogOut className={icon} />, rule: ACCESS.leavingReasonsScreen },
        { to: '/admin/roles', label: 'Roles and permissions', icon: <KeyRound className={icon} />, rule: ACCESS.rolesScreen },
        // Web 0.1.0: staff announcements, off the notifications page (send: notification:broadcast; the sent list: notification:view_all)
        { to: '/admin/announcements', label: 'Staff announcements', icon: <Megaphone className={icon} />, reads: ['GET /notifications', 'POST /notifications'], rule: DESK_ACCESS.supervisorDesk },
        { to: '/admin/settings', label: 'Rules & settings', icon: <Settings2 className={icon} />, rule: DESK_ACCESS.supervisorMenu, keywords: 'credit compliance rules limits', children: SETTINGS_PARTS },
        { to: '/admin/settings/company', label: 'Company master', icon: <Building2 className={icon} />, reads: ['GET /compliance/companies'], rule: DESK_ACCESS.supervisorDesk, byName: DESK_BY_NAME.mdOwn },
        { to: '/admin/settings/tally', label: 'Tally sync', icon: <RefreshCw className={icon} />, reads: ['GET /tally/console'], rule: DESK_ACCESS.tallyView, count: tallyCount, tone: tallyTone, children: TALLY_PARTS },
        // P8 phase 3: templates and layouts (email:template_manage), the outbox, the settings (email:settings_manage)
        { to: '/admin/email', label: 'E-mail', icon: <MailPlus className={icon} />, reads: ['GET /email/templates', 'GET /email/messages', 'GET /email/settings'], rule: DESK_ACCESS.supervisorDesk, children: EMAIL_AREA_PARTS },
        { to: '/admin/jobs', label: 'Jobs', icon: <Cog className={icon} />, reads: ['GET /inventory/jobs', 'GET /analytics/jobs', 'GET /notifications/jobs', 'GET /customer-price-jobs'], rule: DESK_ACCESS.supervisorDesk },
        // 0.2.0 piece 9d (M1): each service's parked messages (admin:settings:view or :manage, the same in all 11 services)
        {
          to: '/admin/parked-messages',
          label: 'Parked messages',
          icon: <PauseCircle className={icon} />,
          reads: ['GET /orders/failed-events', 'GET /receivables/failed-events', 'GET /inventory/failed-events', 'GET /logistics/failed-events', 'GET /payables/failed-events', 'GET /notifications/failed-events', 'GET /compliance/failed-events', 'GET /tally/failed-events', 'GET /documents/failed-events', 'GET /analytics/failed-events', 'GET /auth/failed-events'],
          rule: DESK_ACCESS.supervisorDesk,
        },
      ],
    },
    {
      desk: 'purchase',
      title: 'Purchase',
      rule: DESK_ACCESS.purchaseDesk,
      items: [
        // The approvals count is purchase's own work, so it shows for those who raise purchase orders by name
        { to: '/purchase/orders', label: 'Purchase orders', icon: <ClipboardList className={icon} />, reads: ['GET /purchase/orders'], rule: DESK_ACCESS.purchaseDesk, count: checks.byName(DESK_BY_NAME.purchaseWork) ? c.poApprovals : undefined, tone: 'amber', children: [{ to: '/purchase/orders/new', label: 'New purchase order', keywords: 'raise po', needs: [DESK_ACCESS.poWork] }] },
        { to: '/purchase/receiving', label: 'Receiving', icon: <PackageSearch className={icon} />, reads: ['GET /purchase/receiving'], rule: DESK_ACCESS.purchaseDesk },
        { to: '/purchase/incoming', label: 'Incoming (sister)', icon: <ArrowDownToLine className={icon} />, reads: ['GET /purchase/incoming'], rule: DESK_ACCESS.purchaseDesk, count: c.incomingOpen, tone: 'amber' },
        { to: '/purchase/scan', label: 'Scan bill', icon: <ScanLine className={icon} />, reads: ['GET /documents'], rule: DESK_ACCESS.purchaseDesk, count: c.billScans, tone: 'amber' },
        { to: '/purchase/bills', label: 'Supplier bills', icon: <FileCheck2 className={icon} />, reads: ['GET /payables/bills'], rule: DESK_ACCESS.purchaseDesk },
        { to: '/purchase/payments', label: 'Supplier payments', icon: <Wallet className={icon} />, reads: ['GET /payables/payments'], rule: DESK_ACCESS.purchaseDesk },
        { to: '/purchase/suppliers', label: 'Suppliers', icon: <Truck className={icon} />, reads: ['GET /purchase/suppliers'], rule: DESK_ACCESS.purchaseDesk },
        { to: '/purchase/new-products', label: 'New products', icon: <PackagePlus className={icon} />, reads: ['GET /products/requests'], rule: DESK_ACCESS.purchaseDesk, count: c.pendingProducts, tone: 'amber' },
        // The item master: purchase and the supervisor edit it (product:master_manage), anyone who reads stock sees it
        { to: '/purchase/items', label: 'Items', icon: <Package className={icon} />, reads: ['GET /inventory/items'], rule: DESK_ACCESS.purchaseDesk },
        // 0.1.0 (M6, M7): brands, categories, groups and units, for those who keep the item master
        { to: '/purchase/item-lists', label: 'Brands, groups & units', icon: <ListTree className={icon} />, reads: ['POST /inventory/taxa'], rule: DESK_ACCESS.purchaseDesk },
        { to: '/purchase/prices', label: 'Price lists', icon: <Tags className={icon} />, reads: ['GET /inventory/price-lists'], rule: DESK_ACCESS.purchaseDesk, children: priceParts('/purchase/prices') },
        { to: '/purchase/reports', label: 'Reports', icon: <FileSpreadsheet className={icon} />, rule: DESK_ACCESS.purchaseDesk, byName: DESK_BY_NAME.purchaseWork },
      ],
    },
    {
      desk: 'management',
      title: 'Management',
      rule: DESK_ACCESS.managementDesk,
      items: [
        { to: '/management/dashboard', label: 'MD dashboard', icon: <BarChart3 className={icon} />, reads: ['GET /analytics/dashboard'], rule: DESK_ACCESS.managementDesk },
        // Reports sits behind the sales desk's gate; the activity log and the fleet board behind the supervisor's
        { to: '/reports', label: 'Reports', icon: <FileSpreadsheet className={icon} />, rule: DESK_ACCESS.billingDesk },
        { to: '/management/day-end', label: 'Day-end figures', icon: <CalendarClock className={icon} />, reads: ['GET /analytics/snapshots'], rule: DESK_ACCESS.managementDesk },
        { to: '/admin/fleet', label: 'Fleet board', icon: <CarFront className={icon} />, reads: ['GET /fleet/board'], rule: DESK_ACCESS.supervisorDesk },
        { to: '/admin/activity', label: 'Activity log', icon: <History className={icon} />, reads: ['GET /activity'], rule: DESK_ACCESS.supervisorDesk },
        // Web 0.1.0: the staff audit log and the day-end figures
        { to: '/admin/staff-audit', label: 'Staff audit', icon: <UserCog className={icon} />, reads: ['GET /staff/audit'], rule: DESK_ACCESS.supervisorDesk },
      ],
    },
    // Everyone's own pages (23 Dec 2026: they had a separate sidebar until then)
    {
      desk: 'you',
      title: 'You',
      rule: [],
      items: [
        { to: '/', label: 'Home', icon: <Home className={icon} />, rule: [] },
        { to: '/notifications', label: 'Notifications', icon: <Bell className={icon} />, rule: [] },
        { to: '/account', label: 'My account', icon: <UserRound className={icon} />, rule: [] },
        { to: '/help/shortcuts', label: 'Keyboard shortcuts', icon: <Command className={icon} />, rule: [] },
      ],
    },
    // Web 0.1.0 (support-service): Blog, last on every menu (owner 27 Nov 2026: posts, not help). The blog for everyone signed in (/blogs);
    // its manage list and the tags for whoever holds blog:post_manage (supervisor pages under /admin; the groups that choose readers
    // are Staff groups since 0.2.0)
    {
      desk: 'blog',
      title: 'Blog',
      rule: [],
      items: [
        { to: '/blogs', label: 'Posts', icon: <BookOpen className={icon} />, rule: [] },
        { to: '/admin/blogs', label: 'Manage posts', icon: <FilePen className={icon} />, reads: ['GET /blogs/manage'], rule: DESK_ACCESS.guidesManage, children: [{ to: '/admin/blogs/new', label: 'New post', keywords: 'write blog' }] },
        { to: '/admin/blogs/tags', label: 'Tags', icon: <Tags className={icon} />, reads: ['GET /blogs/manage/tags'], rule: DESK_ACCESS.guidesManage },
        // 0.2.0 part 5-20b (D2-59 B12): what readers searched for and did not find, beside the manage list and the tags
        { to: '/admin/blogs/search-misses', label: 'No-result searches', icon: <SearchX className={icon} />, reads: ['GET /blogs/manage/search-misses'], rule: DESK_ACCESS.guidesManage },
      ],
    },
  ];
}

/** No work counts: for a list of the pages alone (Go To, F10). */
export const NO_COUNTS: NavCounts = {
  flagged: 0,
  creditHolds: 0,
  priceHolds: 0,
  poApprovals: 0,
  billApprovals: 0,
  countApprovals: 0,
  orderScans: 0,
  billScans: 0,
  pendingProducts: 0,
  incomingOpen: 0,
  creditNoteFlags: 0,
  cashStockWaiting: 0,
  tally: { count: 0, needsPerson: 0 },
};


/** Every group with every item and part, no permission checked: for the screen search's guard test (each route is findable). */
export const everyMenuGroup = (): readonly NavGroup[] => groups(ANYONE, NO_COUNTS);

/**
 * The menu item the open page belongs to, and its group: the longest address that starts the page's (on /admin/settings/tally
 * "Tally sync", not "Rules & settings" too). Null for a page no menu item leads to.
 */
export function openItem(menu: readonly NavGroup[], pathname: string): { group: NavGroup; item: NavItem } | null {
  let best: { group: NavGroup; item: NavItem } | null = null;
  for (const group of menu)
    for (const item of group.items)
      if ((pathname === item.to || pathname.startsWith(`${item.to}/`)) && (!best || item.to.length > best.item.to.length)) best = { group, item };
  return best;
}

/** Whether a page's part shows to a person its page already shows to: its own stricter checks (NavChild). */
export const childOpens = (c: NavChild, checks: NavChecks) =>
  (c.needs ?? []).every((r) => checks.allows(r)) && (!c.byName || checks.byName(c.byName)) && (!c.reads || c.reads.some((r) => checks.reads(r)));

export type PhoneDesk = 'inventory' | 'security' | 'driver';

/**
 * The phone desks' pages (godown, gate, driver) in their bottom-bar order. The layouts add each one's icon and count
 * (layouts/Layouts.tsx); Go To lists them for whoever passes the desk's gate. The godown's transfers show in its bar only
 * when the book has more than one godown.
 */
export interface PhonePage {
  to: string;
  label: string;
  /** The route that fills the page: the tab, Go To and the page check show it only to a person who may read it. */
  reads: readonly RouteKey[];
}

export const PHONE_NAV: Record<PhoneDesk, readonly PhonePage[]> = {
  inventory: [
    { to: '/inventory/queue', label: 'Pick queue', reads: ['GET /inventory/queue'] },
    { to: '/inventory/receiving', label: 'Receive', reads: ['GET /purchase/receiving/inspection-queue'] },
    { to: '/inventory/returns', label: 'Returns', reads: ['GET /inventory/returns'] },
    { to: '/inventory/counts', label: 'Counts', reads: ['GET /inventory/stocktake/counts-due'] },
    // 0.1.0 (A8): the near-expiry part reads GET /inventory/near-expiry, which the godown's pick_verify also opens
    { to: '/inventory/alerts', label: 'Alerts', reads: ['GET /inventory/alerts', 'GET /inventory/near-expiry'] },
    { to: '/inventory/transfers', label: 'Transfers', reads: ['GET /inventory/transfers'] },
    { to: '/inventory/damaged', label: 'Damage', reads: ['GET /inventory/damage-log'] },
    { to: '/inventory/stock-docs', label: 'Write-offs', reads: ['GET /stock-docs'] },
    { to: '/inventory/stock', label: 'Stock', reads: ['GET /inventory/items'] },
    { to: '/inventory/crew', label: 'Crew', reads: ['GET /staff/crew-board'] },
  ],
  security: [
    { to: '/security/trips', label: 'Load check', reads: ['GET /security/loading-trips'] },
    { to: '/security/crew', label: 'Crew', reads: ['GET /staff/crew-board'] },
  ],
  driver: [
    { to: '/driver/run-sheet', label: 'Run sheet', reads: ['GET /driver/trips'] },
    { to: '/driver/crew', label: 'Crew', reads: ['GET /staff/crew-board'] },
  ],
};

/** A page with routes to read shows when the person may read one of them; a page without `reads` follows its rules alone. */
const pageReadable = (item: Pick<NavItem, 'reads'>, checks: Pick<NavChecks, 'reads'>) => !item.reads || item.reads.some((r) => checks.reads(r));

const ANYONE: NavChecks = { allows: () => true, byName: () => true, reads: () => true };

/**
 * The routes a desk page reads, by its address (the first menu item for it), for the page check of a screen opened by
 * address or bookmark (layouts/Layouts.tsx): undefined for a page the menus do not list.
 */
export function pageReads(path: string): readonly RouteKey[] | undefined {
  for (const g of groups(ANYONE, NO_COUNTS)) for (const i of g.items) if (i.to === path) return i.reads;
  for (const pages of Object.values(PHONE_NAV)) for (const p of pages) if (p.to === path) return p.reads;
  return undefined;
}

/**
 * May this person open the desk page at this address (opened by address or bookmark)? A menu page by the routes it reads; a
 * page listed only under another (a Rules & settings or E-mail section, "New purchase order") by that entry's own rules
 * and routes. Not by its `byName`: that keeps a duty's link out of the menu, while the page itself may open to look (a
 * supervisor on /billing/credit-notes/new sees the total, without the Issue button). True for a page the menus do not list.
 * 14 Dec 2026: only the menu pages were checked, so the MD opening /admin/settings/external-apps by address saw
 * "No external app" and a "New external app" button instead of the refusal.
 */
export function pageOpens(path: string, checks: NavChecks): boolean {
  const reads = pageReads(path);
  if (reads) return reads.some((r) => checks.reads(r));
  for (const g of groups(ANYONE, NO_COUNTS))
    for (const i of g.items)
      for (const c of i.children ?? [])
        if (c.to === path) return (c.needs ?? []).every((n) => checks.allows(n)) && pageReadable(c, checks);
  return true;
}

/**
 * Where a desk opens for this person: the first page of it they may read (its own menu group, or its phone tabs, in order),
 * else its usual entry. The desk gates open on any one of a desk's permissions (the MD views every desk through the
 * dashboard's), so the usual entry can be a page the person cannot read; this never opens on a refusal.
 */
export function deskEntry(desk: Desk, checks: NavChecks): string {
  if (desk.phone) return PHONE_NAV[desk.key as PhoneDesk].find((p) => pageReadable(p, checks))?.to ?? desk.entry;
  const all = groups(checks, NO_COUNTS);
  const opens = (i: NavItem) => checks.allows(i.rule) && (!i.byName || checks.byName(i.byName)) && pageReadable(i, checks);
  const first = all.find((g) => g.desk === desk.key)?.items.find(opens);
  // Web 0.1.0: a role given only the blog's manage permission opens the supervisor desk on its manage pages (Blog, under /admin)
  const blog = desk.key === 'admin' ? all.find((g) => g.desk === 'blog')?.items.find((i) => i.to.startsWith('/admin/') && opens(i)) : undefined;
  return first?.to ?? blog?.to ?? desk.entry;
}

/**
 * The groups and items the person's permissions open: `first`'s group, then GROUP_ORDER, the person's own pages and the Blog;
 * each page once (the first group that offers it keeps it). The app's menu is `menuFor`, which puts the person's own desk first.
 */
export function deskNav(first: DeskKey, checks: NavChecks, counts: NavCounts): NavGroup[] {
  const seen = new Set<string>();
  const visible = (item: NavItem) => checks.allows(item.rule) && (!item.byName || checks.byName(item.byName)) && pageReadable(item, checks);
  const order: NavGroup['desk'][] = [first, ...GROUP_ORDER.filter((d) => d !== first), 'you', 'blog'];
  const all = groups(checks, counts);
  // An item with `notWith` gives way to that item when the person may open it (the same screen, in an area they hold)
  const offered = new Set(all.filter((g) => checks.allows(g.rule)).flatMap((g) => g.items.filter(visible).map((i) => i.to)));
  const shows = (item: NavItem) => visible(item) && !(item.notWith && offered.has(item.notWith));
  return all
    .filter((g) => checks.allows(g.rule))
    .sort((a, b) => order.indexOf(a.desk) - order.indexOf(b.desk))
    .map((g) => ({
      ...g,
      items: g.items.filter((i) => {
        if (!shows(i) || seen.has(i.to)) return false;
        seen.add(i.to);
        return true;
      }),
    }))
    .filter((g) => g.items.length > 0);
}

/** The person's menu: the same groups in the same order on every page (their own desk first), whichever desk is open. */
export const menuFor = (held: ReadonlySet<string>, counts: NavCounts = NO_COUNTS) => deskNav(homeDeskKey(held) ?? 'billing', checksFor(held), counts);

/** The menu checks for a set of held permissions, outside React (sign-in, redirects). */
export function checksFor(held: ReadonlySet<string>): NavChecks {
  return {
    allows: (rule) => rulePasses(held, rule),
    byName: (rule) => rule.some((p) => heldByName(held, p)),
    reads: (route) => rulePasses(held, ROUTES[route].anyOf),
  };
}

/** The person's home screen, opening their desk on its first page they may read (never on a refusal). */
export const homeEntry = (held: ReadonlySet<string>) => homeFor(held, (d) => deskEntry(d, checksFor(held)));

/** Where each desk opens for the signed-in person: for desk links, the desk switcher and Go To. */
export function useDeskEntry(): (desk: Desk) => string {
  const { allows, canByName } = useActor();
  return useCallback((desk: Desk) => deskEntry(desk, { allows, byName: canByName, reads: (route) => allows(ROUTES[route].anyOf) }), [allows, canByName]);
}
