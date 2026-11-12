import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { api } from '../services/api';
import type { DashboardPeriod } from '../services/dashboard';
import { subscribe } from '../services/db';
import type { ActivityQuery, ReportQuery } from '../services/schemas';
import { toast } from '../store/toast';
import type { OutboxQuery } from '../services/email';
import type { ScanOverrides } from '../services/scan';
import type { PriceCheckInput, PriceListQuery } from '../services/pricing';
import type { OrderStatus, PoStatus, ScanKind } from '../types';

/** Any committed write (this tab or another) refreshes every query. */
export function useLiveData() {
  const qc = useQueryClient();
  useEffect(() => {
    const off = subscribe(() => void qc.invalidateQueries());
    return () => {
      off();
    };
  }, [qc]);
}

export const useCustomers = (search: string) => useQuery({ queryKey: ['customers', search], queryFn: () => api.customers(search) });
export const useItems = (search: string) => useQuery({ queryKey: ['items', search], queryFn: () => api.items(search) });
export const useGodowns = () => useQuery({ queryKey: ['godowns'], queryFn: api.godowns });
export const useCompanies = () => useQuery({ queryKey: ['companies'], queryFn: api.companies });
export const useUsers = () => useQuery({ queryKey: ['users'], queryFn: api.users });
export const useOrders = (statuses?: OrderStatus[]) =>
  useQuery({ queryKey: ['orders', statuses?.join(',') ?? 'all'], queryFn: () => api.orders(statuses) });
export const useOrder = (id: string | undefined) =>
  useQuery({ queryKey: ['order', id], queryFn: () => api.order(id!), enabled: !!id });
export const useOrderAudit = (id: string | undefined) =>
  useQuery({ queryKey: ['audit', id], queryFn: () => api.orderAudit(id!), enabled: !!id });
export const usePickingQueue = () => useQuery({ queryKey: ['picking-queue'], queryFn: api.pickingQueue });
export const useDamageLogs = () => useQuery({ queryKey: ['damage-logs'], queryFn: api.damageLogs });
export const useStock = () => useQuery({ queryKey: ['stock'], queryFn: api.stock });
export const useDispatchStaging = () => useQuery({ queryKey: ['dispatch-staging'], queryFn: api.dispatchStaging });
export const useCounterPickups = () => useQuery({ queryKey: ['counter-pickups'], queryFn: api.counterPickups });
export const useFleet = () => useQuery({ queryKey: ['fleet'], queryFn: api.fleet });
export const useLoadingTrips = () => useQuery({ queryKey: ['loading-trips'], queryFn: api.loadingTrips });
export const useTrips = () => useQuery({ queryKey: ['trips'], queryFn: api.trips });
export const useTrip = (id: string | undefined) => useQuery({ queryKey: ['trip', id], queryFn: () => api.trip(id!), enabled: !!id });
export const useReceipts = () => useQuery({ queryKey: ['receipts'], queryFn: api.receipts });
export const useOverview = () => useQuery({ queryKey: ['overview'], queryFn: api.overview });
export const useSettings = () => useQuery({ queryKey: ['settings'], queryFn: api.settings });
export const useNumbering = () => useQuery({ queryKey: ['numbering'], queryFn: api.numbering });
// A1: godowns per company, sister-company invoices, opening balances.
export const useManageGodowns = () => useQuery({ queryKey: ['manage-godowns'], queryFn: api.manageGodowns });
export const useIncoming = () => useQuery({ queryKey: ['incoming'], queryFn: api.incoming });
export const useOpeningStatus = () => useQuery({ queryKey: ['opening'], queryFn: api.openingStatus });
// A2: collection owners and World Market items.
export const useOwners = () => useQuery({ queryKey: ['owners'], queryFn: api.owners });
export const useWorldMarketLinks = () => useQuery({ queryKey: ['world-market-links'], queryFn: api.worldMarketLinks });
// A3: price lists, customer prices, the live price check on order entry, the supervisor's price review.
export const usePriceLists = (q: PriceListQuery) => useQuery({ queryKey: ['price-lists', q], queryFn: () => api.priceLists(q) });
export const usePriceHistory = (itemId: string | null) => useQuery({ queryKey: ['price-history', itemId], queryFn: () => api.priceHistory(itemId!), enabled: !!itemId });
export const useCustomerPrices = (customerId: string | null | undefined) =>
  useQuery({ queryKey: ['customer-prices', customerId], queryFn: () => api.customerPrices(customerId!), enabled: !!customerId });
// The acting role is part of the key: cost comes back only while acting as the supervisor, the MD or purchase.
export const usePricePreview = (input: PriceCheckInput | null, actorId: string, role?: string) =>
  useQuery({ queryKey: ['price-preview', input, actorId, role], queryFn: () => api.pricePreview(input!, actorId), enabled: !!input, placeholderData: (prev) => prev, retry: false });
export const usePriceReview = (orderId: string, actorId: string, role?: string) => useQuery({ queryKey: ['price-review', orderId, actorId, role], queryFn: () => api.priceReview(orderId, actorId), retry: false });
// A4: credit notes, returned goods, stock documents (cost only comes back for those who may see it), office cash.
export const useCreditNotes = () => useQuery({ queryKey: ['credit-notes'], queryFn: api.creditNotes });
export const useCreditNote = (id: string | undefined) => useQuery({ queryKey: ['credit-note', id], queryFn: () => api.creditNote(id!), enabled: !!id });
export const useCreditableInvoices = (search: string) => useQuery({ queryKey: ['creditable-invoices', search], queryFn: () => api.creditableInvoices(search), placeholderData: (prev) => prev });
export const useInvoiceForCredit = (orderId: string | null) => useQuery({ queryKey: ['invoice-for-credit', orderId], queryFn: () => api.invoiceForCredit(orderId!), enabled: !!orderId });
export const useCreditNotePreview = (input: unknown | null) => useQuery({ queryKey: ['credit-note-preview', input], queryFn: () => api.previewCreditNote(input), enabled: !!input, placeholderData: (prev) => prev, retry: false });
export const useReturns = () => useQuery({ queryKey: ['returns'], queryFn: api.returns });
export const useReturnInspection = (id: string | undefined) => useQuery({ queryKey: ['return', id], queryFn: () => api.returnInspection(id!), enabled: !!id });
export const useStockDocs = (actorId: string, role?: string) => useQuery({ queryKey: ['stock-docs', actorId, role], queryFn: () => api.stockDocs(actorId) });
export const useOfficeCash = () => useQuery({ queryKey: ['office-cash'], queryFn: api.officeCash });
export const useCashLists = () => useQuery({ queryKey: ['cash-lists'], queryFn: api.cashLists });
export const useDriverTrips = (driverId: string) =>
  useQuery({ queryKey: ['driver-trips', driverId], queryFn: () => api.driverTrips(driverId) });
export const useReceivables = () => useQuery({ queryKey: ['receivables'], queryFn: api.receivables });
export const useCustomerLedger = (id: string | undefined) =>
  useQuery({ queryKey: ['ledger', id], queryFn: () => api.customerLedger(id!), enabled: !!id });
export const useCounterDay = (date?: string) => useQuery({ queryKey: ['counter-day', date ?? 'today'], queryFn: () => api.counterDay(date) });
export const useDashboard = (period: DashboardPeriod) => useQuery({ queryKey: ['dashboard', period], queryFn: () => api.dashboard(period) });
export const useInventoryAlerts = () => useQuery({ queryKey: ['inventory-alerts'], queryFn: api.inventoryAlerts });
// C2: crew board, a collector's cash, responsibility handovers.
export const useCrewBoard = () => useQuery({ queryKey: ['crew-board'], queryFn: api.crewBoard });
export const useMyCash = (userId: string) => useQuery({ queryKey: ['my-cash', userId], queryFn: () => api.myCash(userId), enabled: !!userId });
export const useHandovers = () => useQuery({ queryKey: ['handovers'], queryFn: api.handovers });
export const useMyHandovers = (userId: string) => useQuery({ queryKey: ['my-handovers', userId], queryFn: () => api.myHandovers(userId), enabled: !!userId });
export const useTransfers = () => useQuery({ queryKey: ['transfers'], queryFn: api.transfers });
/** Keeps the last table on screen while a new range loads; an invalid range surfaces as `error`. */
export const useReport = (query: ReportQuery) =>
  useQuery({ queryKey: ['report', query], queryFn: () => api.report(query), placeholderData: (prev) => prev, retry: false });
export const useActivity = (query: ActivityQuery) =>
  useQuery({ queryKey: ['activity', query], queryFn: () => api.activity(query), placeholderData: (prev) => prev, retry: false });

// E: purchase and stock-take.
export const useSuppliers = () => useQuery({ queryKey: ['suppliers'], queryFn: api.suppliers });
export const useSupplierLedger = (id: string | undefined) => useQuery({ queryKey: ['supplier-ledger', id], queryFn: () => api.supplierLedger(id!), enabled: !!id });
export const usePurchaseOrders = (statuses?: PoStatus[]) => useQuery({ queryKey: ['purchase-orders', statuses?.join(',') ?? 'all'], queryFn: () => api.purchaseOrders(statuses) });
export const usePurchaseOrder = (id: string | undefined) => useQuery({ queryKey: ['purchase-order', id], queryFn: () => api.purchaseOrder(id!), enabled: !!id });
export const useReceivingNotes = () => useQuery({ queryKey: ['receiving-notes'], queryFn: api.receivingNotes });
export const useReceivingNote = (id: string | undefined) => useQuery({ queryKey: ['receiving-note', id], queryFn: () => api.receivingNote(id!), enabled: !!id });
export const useItemMovements = (itemId: string | null, godownId: string | null) =>
  useQuery({ queryKey: ['item-movements', itemId, godownId], queryFn: () => api.itemMovements(itemId!, godownId), enabled: !!itemId });
export const useReorderList = () => useQuery({ queryKey: ['reorder-list'], queryFn: api.reorderList });
export const useReorderFor = (itemIds: string[]) => useQuery({ queryKey: ['reorder-for', itemIds], queryFn: () => api.reorderFor(itemIds), enabled: itemIds.length > 0 });
export const useInspectionQueue = () => useQuery({ queryKey: ['inspection-queue'], queryFn: api.inspectionQueue });
export const useSupplierBills = () => useQuery({ queryKey: ['supplier-bills'], queryFn: api.supplierBills });
export const useUnbilledGrns = (supplierId: string) => useQuery({ queryKey: ['unbilled-grns', supplierId], queryFn: () => api.unbilledGrns(supplierId), enabled: !!supplierId });
export const useSupplierPayments = () => useQuery({ queryKey: ['supplier-payments'], queryFn: api.supplierPayments });
export const useStockTake = () => useQuery({ queryKey: ['stock-take'], queryFn: api.stockTake });
export const useGodownCounts = () => useQuery({ queryKey: ['godown-counts'], queryFn: api.godownCounts });
export const useCountSheet = (id: string | undefined) => useQuery({ queryKey: ['count-sheet', id], queryFn: () => api.countSheet(id!), enabled: !!id });

// D: trip overrides, yards, the fleet board and vehicle location history.
export const useOverrideOptions = () => useQuery({ queryKey: ['override-options'], queryFn: api.overrideOptions });
export const useYards = () => useQuery({ queryKey: ['yards'], queryFn: api.yards });
export const useFleetBoard = () => useQuery({ queryKey: ['fleet-board'], queryFn: api.fleetBoard });
export const useVehicleHistory = (vehicleId: string | null) =>
  useQuery({ queryKey: ['vehicle-history', vehicleId], queryFn: () => api.vehicleHistory(vehicleId!), enabled: !!vehicleId });

// F: scan & identify, customer e-mail.
export const useScans = (kind: ScanKind) => useQuery({ queryKey: ['scans', kind], queryFn: () => api.scans(kind) });
/** Keeps the last analysis on screen while a changed choice re-runs the engine. */
export const useScan = (id: string | undefined, overrides: ScanOverrides = {}) =>
  useQuery({ queryKey: ['scan', id, overrides], queryFn: () => api.scan(id!, overrides), enabled: !!id, placeholderData: (prev) => prev, retry: false });
export const useProductRequests = () => useQuery({ queryKey: ['product-requests'], queryFn: api.productRequests });
export const useProductGroups = () => useQuery({ queryKey: ['product-groups'], queryFn: api.productGroups });
export const useEmailSettings = () => useQuery({ queryKey: ['email-settings'], queryFn: api.emailSettings });
export const useEmailTemplates = () => useQuery({ queryKey: ['email-templates'], queryFn: api.emailTemplates });
export const useEmailOutbox = (query: OutboxQuery) => useQuery({ queryKey: ['email-outbox', query], queryFn: () => api.emailOutbox(query), placeholderData: (prev) => prev });
export const useEmailMessage = (id: string | null) => useQuery({ queryKey: ['email-message', id], queryFn: () => api.emailMessage(id!), enabled: !!id });
export const useCustomersWithoutEmail = () => useQuery({ queryKey: ['customers-without-email'], queryFn: api.customersWithoutEmail });
export const useNotices = () => useQuery({ queryKey: ['notices'], queryFn: api.notices });

/** Mutation with error toasts; success handling stays with the caller. */
// A5: the Tally sync. Chips for everyone; the console for the supervisor and the MD (the service refuses anyone else).
export const useTallyChips = () => useQuery({ queryKey: ['tally-chips'], queryFn: api.tallyChips });
export const useNotYetInTally = (actorId: string, enabled: boolean) => useQuery({ queryKey: ['tally-count', actorId], queryFn: () => api.notYetInTally(actorId), enabled: enabled && !!actorId });
export const useTallyConsole = (actorId: string) => useQuery({ queryKey: ['tally-console', actorId], queryFn: () => api.tallyConsole(actorId), enabled: !!actorId, retry: false });
export const useTallySister = (actorId: string) => useQuery({ queryKey: ['tally-sister', actorId], queryFn: () => api.tallySister(actorId), enabled: !!actorId, retry: false });
export const useTallyJob = (id: string | null, actorId: string) => useQuery({ queryKey: ['tally-job', id, actorId], queryFn: () => api.tallyJob(id!, actorId), enabled: !!id && !!actorId });
export const useTallySearch = (q: string, actorId: string) => useQuery({ queryKey: ['tally-search', q, actorId], queryFn: () => api.tallySearch(q, actorId), enabled: !!q.trim() && !!actorId });

export function useAction<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>) {
  return useMutation({
    mutationFn: fn,
    onError: (e: Error) => toast.error(e.message),
  });
}
