import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { LiveBar } from './components/LiveBar';
import { LiveSignIn } from './components/LiveSignIn';
import { RoleSwitcherBar } from './components/RoleSwitcherBar';
import { SignIn } from './components/SignIn';
import { LIVE } from './services/live/config';
import { useAuth } from './store/auth';
import { NoteDialog } from './components/NoteDialog';
import { OfflineBanner, UpdatePrompt } from './components/Offline';
import { Toaster } from './components/ui';
import { useLiveData } from './hooks/useApi';
import { AdminLayout, BillingLayout, DriverLayout, InventoryLayout, ManagementLayout, PurchaseLayout, SecurityLayout } from './layouts/Layouts';
import CashLists from './modules/admin/CashLists';
import CashStockApprovals from './modules/admin/CashStockApprovals';
import CreditOverrides from './modules/admin/CreditOverrides';
import CompanyMaster from './modules/admin/CompanyMaster';
import Godowns from './modules/admin/Godowns';
import OpeningBalances from './modules/admin/OpeningBalances';
import WorldMarketItems from './modules/admin/WorldMarketItems';
import CollectionOwners from './modules/admin/CollectionOwners';
import StaffRoles from './modules/admin/StaffRoles';
import DocumentNumbering from './modules/admin/DocumentNumbering';
import FleetBoard from './modules/admin/FleetBoard';
import PurchaseApprovals from './modules/admin/PurchaseApprovals';
import StockTake from './modules/admin/StockTake';
import SettingsPage from './modules/admin/SettingsPage';
import PriceLists from './modules/admin/PriceLists';
import PriceApprovals from './modules/admin/PriceApprovals';
import CounterClosing from './modules/billing/CounterClosing';
import CreditNotes, { NewCreditNote } from './modules/billing/CreditNotes';
import OfficeCash from './modules/billing/OfficeCash';
import CustomerLedger from './modules/billing/CustomerLedger';
import Customers from './modules/billing/Customers';
import Overview from './modules/billing/Overview';
import Receipts from './modules/billing/Receipts';
import DiscrepancyQueue from './modules/billing/DiscrepancyQueue';
import DispatchBoard from './modules/billing/DispatchBoard';
import OrderEntry from './modules/billing/OrderEntry';
import OrderList from './modules/billing/OrderList';
import ProductCodes from './modules/billing/ProductCodes';
import CrewBoard from './modules/staff/CrewBoard';
import RunSheet from './modules/driver/RunSheet';
import StopDelivery from './modules/driver/StopDelivery';
import TripEnd from './modules/driver/TripEnd';
import Alerts from './modules/inventory/Alerts';
import Counts, { CountSheetPage } from './modules/inventory/Counts';
import InspectGrn from './modules/inventory/InspectGrn';
import Inspections from './modules/inventory/Inspections';
import Bills from './modules/purchase/Bills';
import Incoming from './modules/purchase/Incoming';
import Payments from './modules/purchase/Payments';
import PoPage from './modules/purchase/PoPage';
import PurchaseOrders from './modules/purchase/PurchaseOrders';
import Receiving from './modules/purchase/Receiving';
import SupplierLedger from './modules/purchase/SupplierLedger';
import Suppliers from './modules/purchase/Suppliers';
import DamageLogger from './modules/inventory/DamageLogger';
import EmailAdmin from './modules/email/EmailAdmin';
import Outbox from './modules/email/Outbox';
import NewProducts from './modules/scan/NewProducts';
import ScanDesk from './modules/scan/ScanDesk';
import ScanReviewPage from './modules/scan/ScanReview';
import Transfers from './modules/inventory/Transfers';
import ActivityLog from './modules/management/ActivityLog';
import Dashboard from './modules/management/Dashboard';
import Reports from './modules/management/Reports';
import PickingQueue from './modules/inventory/PickingQueue';
import PickVerify from './modules/inventory/PickVerify';
import LoadCheck from './modules/security/LoadCheck';
import LoadingTrips from './modules/security/LoadingTrips';
import Returns, { InspectReturn } from './modules/inventory/Returns';
import StockDocs from './modules/inventory/StockDocs';
import StockView from './modules/inventory/StockView';
import { useBook } from './store/book';
import { ROLE_HOME, useSession } from './store/session';
import { useTallyWorker } from './hooks/useTallyWorker';
import TallySync from './modules/admin/TallySync';

/** Drill-downs jump between long pages: start each new screen at the top (or at its #anchor). */
function useScrollReset() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (!hash) {
      window.scrollTo(0, 0);
      return;
    }
    const t = setTimeout(() => document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'smooth' }), 100); // after the data renders
    return () => clearTimeout(t);
  }, [pathname, hash]);
}

export default function App() {
  useLiveData();
  useScrollReset();
  const role = useSession((s) => s.role);
  // A1: signed out → the company tiles. Each book remounts the screens, so nothing of one company lingers in another.
  const { company, mode } = useBook();
  // Live mode: no screen opens without a session on the server (an expired one lands back here).
  const signedIn = useAuth((s) => !!s.token);
  useTallyWorker(!!company);
  if (!company || (LIVE && !signedIn))
    return (
      <>
        {LIVE ? <LiveSignIn /> : <SignIn />}
        <Toaster />
      </>
    );
  return (
    <div className="min-h-screen">
      {LIVE ? <LiveBar /> : <RoleSwitcherBar />}
      <OfflineBanner />
      <Routes key={`${company}-${mode}`}>
        <Route path="/" element={<Navigate to={ROLE_HOME[role] ?? '/billing/new'} replace />} />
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
          <Route path="/billing/counter" element={<CounterClosing />} />
          {/* A4: credit notes and the office cash book. */}
          <Route path="/billing/credit-notes" element={<CreditNotes />} />
          <Route path="/billing/credit-notes/new" element={<NewCreditNote />} />
          <Route path="/billing/office-cash" element={<OfficeCash />} />
          <Route path="/billing/codes" element={<ProductCodes />} />
          <Route path="/billing/crew" element={<CrewBoard desktop />} />
          {/* F: scan customer orders; the customer e-mail outbox (billing, the supervisor, the MD read-only). */}
          <Route path="/billing/scan" element={<ScanDesk kind="CUSTOMER_ORDER" />} />
          <Route path="/billing/scan/:id" element={<ScanReviewPage kind="CUSTOMER_ORDER" />} />
          <Route path="/billing/email" element={<Outbox />} />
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
          <Route path="/admin/staff" element={<StaffRoles />} />
          <Route path="/admin/purchase-approvals" element={<PurchaseApprovals />} />
          <Route path="/admin/stocktake" element={<StockTake />} />
          <Route path="/admin/cash-stock-approvals" element={<CashStockApprovals />} />
          <Route path="/admin/settings/cash" element={<CashLists />} />
          <Route path="/admin/settings/tally" element={<TallySync />} />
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
          <Route path="/admin/email" element={<EmailAdmin />} />
          <Route path="/admin/email/:tab" element={<EmailAdmin />} />
        </Route>
        <Route path="*" element={<Navigate to={ROLE_HOME[role]} replace />} />
      </Routes>
      <Toaster />
      <NoteDialog />
      <UpdatePrompt />
    </div>
  );
}
