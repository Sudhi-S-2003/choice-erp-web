// The seven desks' routes, each under its own layout, mounted by real/Desks.tsx.
import { lazy } from 'react';
import { Navigate, Route } from 'react-router-dom';
import { AdminLayout, BillingLayout, DriverLayout, InventoryLayout, ManagementLayout, PurchaseLayout, SecurityLayout } from '../layouts/Layouts';
import { useScrollMemory } from '../lib/scrollMemory';

// Every screen loads the first time it opens, so a desk downloads only the screens it uses (a driver on a phone does not
// fetch the billing and supervisor screens). layouts/Layouts.tsx wraps each screen in ScreenBoundary, which shows a
// skeleton while one loads and the error panel if it cannot be downloaded.
const CashLists = lazy(() => import('../modules/admin/CashLists'));
const CashStockApprovals = lazy(() => import('../modules/admin/CashStockApprovals'));
const CreditOverrides = lazy(() => import('../modules/admin/CreditOverrides'));
const CreditAllowances = lazy(() => import('../modules/admin/CreditAllowances'));
const CompanyMaster = lazy(() => import('../modules/admin/CompanyMaster'));
const Godowns = lazy(() => import('../modules/admin/Godowns'));
const OpeningBalances = lazy(() => import('../modules/admin/OpeningBalances'));
const WorldMarketItems = lazy(() => import('../modules/admin/WorldMarketItems'));
const CollectionOwners = lazy(() => import('../modules/admin/CollectionOwners'));
const DocumentNumbering = lazy(() => import('../modules/admin/DocumentNumbering'));
const FleetBoard = lazy(() => import('../modules/admin/FleetBoard'));
const VehiclePage = lazy(() => import('../modules/admin/VehiclePage'));
const Vehicles = lazy(() => import('../modules/admin/Vehicles'));
const PurchaseApprovals = lazy(() => import('../modules/admin/PurchaseApprovals'));
const StockTake = lazy(() => import('../modules/admin/StockTake'));
const SettingsPage = lazy(() => import('../modules/admin/SettingsPage'));
const PriceLists = lazy(() => import('../modules/admin/PriceLists'));
const PriceApprovals = lazy(() => import('../modules/admin/PriceApprovals'));
const TallySync = lazy(() => import('../modules/admin/TallySync'));
const ExternalApps = lazy(() => import('../modules/admin/ExternalApps'));
const CounterClosing = lazy(() => import('../modules/billing/CounterClosing'));
const CreditNotes = lazy(() => import('../modules/billing/CreditNotes'));
const NewCreditNote = lazy(() => import('../modules/billing/CreditNotes').then((m) => ({ default: m.NewCreditNote })));
const OfficeCash = lazy(() => import('../modules/billing/OfficeCash'));
const CustomerLedger = lazy(() => import('../modules/billing/CustomerLedger'));
const Customers = lazy(() => import('../modules/billing/Customers'));
// 0.2.0 step 5-11: customer groups and one group with its members
const CustomerGroups = lazy(() => import('../modules/billing/CustomerGroups'));
const CustomerGroupPage = lazy(() => import('../modules/billing/CustomerGroups').then((m) => ({ default: m.CustomerGroupPage })));
const Overview = lazy(() => import('../modules/billing/Overview'));
const Receipts = lazy(() => import('../modules/billing/Receipts'));
const DiscrepancyQueue = lazy(() => import('../modules/billing/DiscrepancyQueue'));
const DispatchBoard = lazy(() => import('../modules/billing/DispatchBoard'));
const OrderEntry = lazy(() => import('../modules/billing/OrderEntry'));
const OrderList = lazy(() => import('../modules/billing/OrderList'));
const ProductCodes = lazy(() => import('../modules/billing/ProductCodes'));
// 0.1.0 step 3 (W1, A8): billing's near-expiry list
const NearExpiry = lazy(() => import('../modules/billing/NearExpiry'));
// Web 0.1.0 (26 Nov 2026): billing's e-Invoices & e-Way Bills (the statutory registers and the retry queues)
const StatutoryRegister = lazy(() => import('../modules/billing/StatutoryRegister'));
const CrewBoard = lazy(() => import('../modules/staff/CrewBoard'));
const RunSheet = lazy(() => import('../modules/driver/RunSheet'));
const StopDelivery = lazy(() => import('../modules/driver/StopDelivery'));
const TripEnd = lazy(() => import('../modules/driver/TripEnd'));
const Alerts = lazy(() => import('../modules/inventory/Alerts'));
const Counts = lazy(() => import('../modules/inventory/Counts'));
const CountSheetPage = lazy(() => import('../modules/inventory/Counts').then((m) => ({ default: m.CountSheetPage })));
const InspectGrn = lazy(() => import('../modules/inventory/InspectGrn'));
const Inspections = lazy(() => import('../modules/inventory/Inspections'));
const Bills = lazy(() => import('../modules/purchase/Bills'));
const Incoming = lazy(() => import('../modules/purchase/Incoming'));
const Payments = lazy(() => import('../modules/purchase/Payments'));
const PoPage = lazy(() => import('../modules/purchase/PoPage'));
const PurchaseOrders = lazy(() => import('../modules/purchase/PurchaseOrders'));
const Receiving = lazy(() => import('../modules/purchase/Receiving'));
const SupplierLedger = lazy(() => import('../modules/purchase/SupplierLedger'));
const Suppliers = lazy(() => import('../modules/purchase/Suppliers'));
const Items = lazy(() => import('../modules/purchase/Items'));
const ItemLists = lazy(() => import('../modules/purchase/ItemLists'));
const DamageLogger = lazy(() => import('../modules/inventory/DamageLogger'));
// P8 phase 3: the e-mail screens (templates, layouts, settings, the outbox and its frozen messages)
const EmailArea = lazy(() => import('../modules/email/EmailArea'));
const EmailSettings = lazy(() => import('../modules/email/EmailSettings'));
const EmailCopies = lazy(() => import('../modules/email/EmailCopies'));
const EmailLayoutEditor = lazy(() => import('../modules/email/LayoutEditor'));
const EmailLayouts = lazy(() => import('../modules/email/LayoutList'));
const EmailMessage = lazy(() => import('../modules/email/MessagePage'));
const EmailTemplateEditor = lazy(() => import('../modules/email/TemplateEditor'));
const EmailTemplates = lazy(() => import('../modules/email/TemplateList'));
const Outbox = lazy(() => import('../modules/email/Outbox'));
const NewProducts = lazy(() => import('../modules/scan/NewProducts'));
const ScanDesk = lazy(() => import('../modules/scan/ScanDesk'));
const ScanReviewPage = lazy(() => import('../modules/scan/ScanReview'));
const Transfers = lazy(() => import('../modules/inventory/Transfers'));
const ActivityLog = lazy(() => import('../modules/management/ActivityLog'));
const Dashboard = lazy(() => import('../modules/management/Dashboard'));
const Reports = lazy(() => import('../modules/management/Reports'));
const PickingQueue = lazy(() => import('../modules/inventory/PickingQueue'));
const PickVerify = lazy(() => import('../modules/inventory/PickVerify'));
const LoadCheck = lazy(() => import('../modules/security/LoadCheck'));
const LoadingTrips = lazy(() => import('../modules/security/LoadingTrips'));
const Returns = lazy(() => import('../modules/inventory/Returns'));
const InspectReturn = lazy(() => import('../modules/inventory/Returns').then((m) => ({ default: m.InspectReturn })));
const StockDocs = lazy(() => import('../modules/inventory/StockDocs'));
const StockView = lazy(() => import('../modules/inventory/StockView'));
// 0.1.0 step 3 (W2): the neutral near-expiry link, Supervisor > Rate changes and Supervisor > Jobs
const NearExpiryRedirect = lazy(() => import('./NearExpiryRedirect'));
const LicenceRedirect = lazy(() => import('./LicenceRedirect'));
const RateChanges = lazy(() => import('../modules/admin/RateChanges'));
const Jobs = lazy(() => import('../modules/admin/Jobs'));
const ParkedMessages = lazy(() => import('../modules/admin/ParkedMessages'));
// Web 0.1.0 (26 Nov 2026): the screens for routes the web had none for
const StaffAudit = lazy(() => import('../modules/management/StaffAudit'));
const StaffAnnouncements = lazy(() => import('../modules/notifications/StaffAnnouncements'));
const DayEndFigures = lazy(() => import('../modules/management/DayEndFigures'));
// Web 0.1.0 (support-service): Help's manage pages
const GuideList = lazy(() => import('../modules/admin/guides/GuideList'));
const GuideEditor = lazy(() => import('../modules/admin/guides/GuideEditor'));
const GuideTags = lazy(() => import('../modules/admin/guides/GuideTags'));
// 0.2.0 part 5-20b: the blog's searches that found nothing
const SearchMisses = lazy(() => import('../modules/admin/guides/SearchMisses'));

/**
 * Drill-downs jump between long pages: each new screen starts at the top (or at its #anchor), and Back returns to where the
 * list was left (lib/scrollMemory.ts; 29 Nov 2026, it used to go to the top on Back too).
 */
export const useScrollReset = useScrollMemory;

/**
 * The desks' routes, to put inside a <Routes>. Staff and roles are main screens (/admin/staff, /admin/roles in
 * real/RealApp.tsx), which outrank these, as does its /admin index.
 */
export function deskRoutes() {
  return (
    <>
      <Route element={<BillingLayout />}>
        <Route path="/billing" element={<Navigate to="/billing/new" replace />} />
        <Route path="/billing/overview" element={<Overview />} />
        <Route path="/billing/receipts" element={<Receipts />} />
        <Route path="/billing/new" element={<OrderEntry />} />
        <Route path="/billing/orders" element={<OrderList />} />
        <Route path="/billing/discrepancies" element={<DiscrepancyQueue />} />
        <Route path="/billing/dispatch" element={<DispatchBoard />} />
        <Route path="/billing/customers" element={<Customers />} />
        <Route path="/billing/customers/:id" element={<CustomerLedger />} />
        <Route path="/billing/customer-groups" element={<CustomerGroups />} />
        <Route path="/billing/customer-groups/:id" element={<CustomerGroupPage />} />
        <Route path="/billing/counter" element={<CounterClosing />} />
        {/* A4: credit notes and the office cash book. */}
        <Route path="/billing/credit-notes" element={<CreditNotes />} />
        <Route path="/billing/credit-notes/new" element={<NewCreditNote />} />
        <Route path="/billing/office-cash" element={<OfficeCash />} />
        <Route path="/billing/codes" element={<ProductCodes />} />
        <Route path="/billing/near-expiry" element={<NearExpiry />} />
        <Route path="/billing/statutory" element={<StatutoryRegister />} />
        <Route path="/billing/crew" element={<CrewBoard desktop />} />
        {/* F: scan customer orders; the customer e-mail outbox (billing, the supervisor, the MD read-only). */}
        <Route path="/billing/scan" element={<ScanDesk kind="CUSTOMER_ORDER" />} />
        <Route path="/billing/scan/:id" element={<ScanReviewPage kind="CUSTOMER_ORDER" />} />
        <Route path="/billing/email" element={<Outbox />} />
        <Route path="/billing/email/:id" element={<EmailMessage />} />
        {/* Billing, the supervisor and the MD; the page offers each role its own reports. */}
        <Route path="/reports" element={<Reports />} />
      </Route>
      {/* E: the Purchase desk. */}
      <Route element={<PurchaseLayout />}>
        <Route path="/purchase" element={<Navigate to="/purchase/orders" replace />} />
        <Route path="/purchase/orders" element={<PurchaseOrders />} />
        <Route path="/purchase/orders/new" element={<PoPage />} />
        <Route path="/purchase/orders/:id" element={<PoPage />} />
        <Route path="/purchase/receiving" element={<Receiving />} />
        {/* A1: invoices from the sister company, pre-filled for receiving and the supplier bill. */}
        <Route path="/purchase/incoming" element={<Incoming />} />
        <Route path="/purchase/bills" element={<Bills />} />
        <Route path="/purchase/payments" element={<Payments />} />
        <Route path="/purchase/items" element={<Items />} />
        <Route path="/purchase/item-lists" element={<ItemLists />} />
        <Route path="/purchase/suppliers" element={<Suppliers />} />
        <Route path="/purchase/suppliers/:id" element={<SupplierLedger />} />
        <Route path="/purchase/reports" element={<Reports />} />
        {/* F: scan supplier bills; new products asked for from scanned lines. */}
        <Route path="/purchase/scan" element={<ScanDesk kind="SUPPLIER_BILL" />} />
        <Route path="/purchase/scan/:id" element={<ScanReviewPage kind="SUPPLIER_BILL" />} />
        <Route path="/purchase/new-products" element={<NewProducts />} />
        <Route path="/purchase/prices" element={<PriceLists />} />
      </Route>
      <Route element={<ManagementLayout />}>
        <Route path="/management" element={<Navigate to="/management/dashboard" replace />} />
        <Route path="/management/dashboard" element={<Dashboard />} />
        {/* Web 0.1.0: day-end figures (GET /analytics/snapshots) */}
        <Route path="/management/day-end" element={<DayEndFigures />} />
      </Route>
      <Route element={<InventoryLayout />}>
        <Route path="/inventory" element={<Navigate to="/inventory/queue" replace />} />
        <Route path="/inventory/queue" element={<PickingQueue />} />
        <Route path="/inventory/verify/:id" element={<PickVerify />} />
        <Route path="/inventory/receiving" element={<Inspections />} />
        <Route path="/inventory/receiving/:id" element={<InspectGrn />} />
        <Route path="/inventory/counts" element={<Counts />} />
        <Route path="/inventory/counts/:id" element={<CountSheetPage />} />
        <Route path="/inventory/alerts" element={<Alerts />} />
        <Route path="/inventory/damaged" element={<DamageLogger />} />
        {/* A4: returned goods to inspect; adjustments, write-offs and releases. */}
        <Route path="/inventory/returns" element={<Returns />} />
        <Route path="/inventory/returns/:id" element={<InspectReturn />} />
        <Route path="/inventory/stock-docs" element={<StockDocs />} />
        <Route path="/inventory/transfers" element={<Transfers />} />
        <Route path="/inventory/stock" element={<StockView />} />
        <Route path="/inventory/crew" element={<CrewBoard />} />
      </Route>
      <Route element={<SecurityLayout />}>
        <Route path="/security" element={<Navigate to="/security/trips" replace />} />
        <Route path="/security/trips" element={<LoadingTrips />} />
        <Route path="/security/trips/:id" element={<LoadCheck />} />
        <Route path="/security/crew" element={<CrewBoard />} />
      </Route>
      <Route element={<DriverLayout />}>
        <Route path="/driver" element={<Navigate to="/driver/run-sheet" replace />} />
        <Route path="/driver/run-sheet" element={<RunSheet />} />
        <Route path="/driver/stops/:id" element={<StopDelivery />} />
        <Route path="/driver/trip-end" element={<TripEnd />} />
        <Route path="/driver/crew" element={<CrewBoard />} />
      </Route>
      <Route element={<AdminLayout />}>
        <Route path="/admin" element={<Navigate to="/admin/overrides" replace />} />
        <Route path="/admin/overrides" element={<CreditOverrides />} />
        {/* 0.1.0 (S2): the supervisor's credit allowances (the MD reads them) */}
        <Route path="/admin/credit-allowances" element={<CreditAllowances />} />
        <Route path="/admin/purchase-approvals" element={<PurchaseApprovals />} />
        <Route path="/admin/stocktake" element={<StockTake />} />
        <Route path="/admin/cash-stock-approvals" element={<CashStockApprovals />} />
        <Route path="/admin/settings/cash" element={<CashLists />} />
        <Route path="/admin/settings/tally" element={<TallySync />} />
        <Route path="/admin/settings/external-apps" element={<ExternalApps />} />
        <Route path="/admin/stock" element={<StockView desktop />} />
        <Route path="/admin/settings" element={<SettingsPage />} />
        <Route path="/admin/settings/company" element={<CompanyMaster />} />
        <Route path="/admin/settings/numbering" element={<DocumentNumbering />} />
        <Route path="/admin/settings/godowns" element={<Godowns />} />
        <Route path="/admin/settings/opening" element={<OpeningBalances />} />
        <Route path="/admin/settings/world-market" element={<WorldMarketItems />} />
        <Route path="/admin/settings/prices" element={<PriceLists inSettings />} />
        <Route path="/admin/price-approvals" element={<PriceApprovals />} />
        <Route path="/admin/settings/owners" element={<CollectionOwners />} />
        <Route path="/admin/activity" element={<ActivityLog />} />
        <Route path="/admin/fleet" element={<FleetBoard />} />
        <Route path="/admin/vehicles" element={<Vehicles />} />
        <Route path="/admin/vehicles/:id" element={<VehiclePage />} />
        {/* P8 phase 3: E-mail. The service's own alerts link to /admin/email/settings, /templates and /outbox */}
        <Route path="/admin/email" element={<EmailArea />} />
        <Route path="/admin/email/templates" element={<EmailTemplates />} />
        <Route path="/admin/email/templates/:key" element={<EmailTemplateEditor />} />
        <Route path="/admin/email/layouts" element={<EmailLayouts />} />
        <Route path="/admin/email/layouts/:key" element={<EmailLayoutEditor />} />
        <Route path="/admin/email/settings" element={<EmailSettings />} />
        {/* 0.2.0 step 5-12: CC and BCC per message type; the service's notice of a change links here */}
        <Route path="/admin/email/copies" element={<EmailCopies />} />
        <Route path="/admin/email/outbox" element={<Outbox />} />
        <Route path="/admin/email/outbox/:id" element={<EmailMessage />} />
        {/* 0.1.0 step 3 (A9, jobs): the rate-change log and each service's background jobs */}
        <Route path="/admin/rate-changes" element={<RateChanges />} />
        <Route path="/admin/jobs" element={<Jobs />} />
        {/* 0.2.0 piece 9d (M1): each service's parked messages, replayed or dismissed */}
        <Route path="/admin/parked-messages" element={<ParkedMessages />} />
        {/* Web 0.1.0: the staff audit log (GET /staff/audit) */}
        <Route path="/admin/staff-audit" element={<StaffAudit />} />
        {/* Web 0.1.0: staff announcements (GET and POST /notifications), off the notifications page */}
        <Route path="/admin/announcements" element={<StaffAnnouncements />} />
        {/* Web 0.1.0 (support-service): Help's manage pages: the guides, their editor and the tags (blog:post_manage; the groups that choose readers are Staff groups since 0.2.0) */}
        <Route path="/admin/blogs" element={<GuideList />} />
        <Route path="/admin/blogs/new" element={<GuideEditor />} />
        <Route path="/admin/blogs/tags" element={<GuideTags />} />
        <Route path="/admin/blogs/search-misses" element={<SearchMisses />} />
        <Route path="/admin/blogs/:id" element={<GuideEditor />} />
      </Route>
      {/* 0.1.0 (A8): the stock notes' and "Push these" link, resolved per person to billing's or the godown's list */}
      <Route path="/near-expiry" element={<NearExpiryRedirect />} />
      {/* 0.1.0 (M13): the licence reminder's link, to the person's staff page for whoever manages staff */}
      <Route path="/licence" element={<LicenceRedirect />} />
    </>
  );
}
