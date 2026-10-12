import { Navigate, Route, Routes } from 'react-router-dom';
import { RoleSwitcherBar } from './components/RoleSwitcherBar';
import { Toaster } from './components/ui';
import { useLiveData } from './hooks/useApi';
import { AdminLayout, BillingLayout, DriverLayout, InventoryLayout } from './layouts/Layouts';
import CreditOverrides from './modules/admin/CreditOverrides';
import SettingsPage from './modules/admin/SettingsPage';
import Overview from './modules/billing/Overview';
import Receipts from './modules/billing/Receipts';
import DiscrepancyQueue from './modules/billing/DiscrepancyQueue';
import DispatchBoard from './modules/billing/DispatchBoard';
import OrderEntry from './modules/billing/OrderEntry';
import OrderList from './modules/billing/OrderList';
import RunSheet from './modules/driver/RunSheet';
import StopDelivery from './modules/driver/StopDelivery';
import TripEnd from './modules/driver/TripEnd';
import DamageLogger from './modules/inventory/DamageLogger';
import PickingQueue from './modules/inventory/PickingQueue';
import PickVerify from './modules/inventory/PickVerify';
import StockView from './modules/inventory/StockView';
import { ROLE_HOME, useSession } from './store/session';

export default function App() {
  useLiveData();
  const role = useSession((s) => s.role);
  return (
    <div className="min-h-screen">
      <RoleSwitcherBar />
      <Routes>
        <Route path="/" element={<Navigate to={ROLE_HOME[role]} replace />} />
        <Route element={<BillingLayout />}>
          <Route path="/billing" element={<Navigate to="/billing/new" replace />} />
          <Route path="/billing/overview" element={<Overview />} />
          <Route path="/billing/receipts" element={<Receipts />} />
          <Route path="/billing/new" element={<OrderEntry />} />
          <Route path="/billing/orders" element={<OrderList />} />
          <Route path="/billing/discrepancies" element={<DiscrepancyQueue />} />
          <Route path="/billing/dispatch" element={<DispatchBoard />} />
        </Route>
        <Route element={<InventoryLayout />}>
          <Route path="/inventory" element={<Navigate to="/inventory/queue" replace />} />
          <Route path="/inventory/queue" element={<PickingQueue />} />
          <Route path="/inventory/verify/:id" element={<PickVerify />} />
          <Route path="/inventory/damaged" element={<DamageLogger />} />
          <Route path="/inventory/stock" element={<StockView />} />
        </Route>
        <Route element={<DriverLayout />}>
          <Route path="/driver" element={<Navigate to="/driver/run-sheet" replace />} />
          <Route path="/driver/run-sheet" element={<RunSheet />} />
          <Route path="/driver/stops/:id" element={<StopDelivery />} />
          <Route path="/driver/trip-end" element={<TripEnd />} />
        </Route>
        <Route element={<AdminLayout />}>
          <Route path="/admin" element={<Navigate to="/admin/overrides" replace />} />
          <Route path="/admin/overrides" element={<CreditOverrides />} />
          <Route path="/admin/stock" element={<StockView desktop />} />
          <Route path="/admin/settings" element={<SettingsPage />} />
        </Route>
        <Route path="*" element={<Navigate to={ROLE_HOME[role]} replace />} />
      </Routes>
      <Toaster />
    </div>
  );
}
