import { keepPreviousData, useMutation, useQueries, useQuery, useQueryClient, type QueryKey, type UseQueryResult } from '@tanstack/react-query';
import { searchCustomers, searchItems } from '../api/masters';
import { isApiError } from '../api/errors';
import { useCallback, useMemo, useRef } from 'react';
import {
  summaryToOrderView,
  toApiLevel,
  toAuditEvent,
  toCounterDay,
  toCreditableInvoice,
  toCreditAssessment,
  toCreditNotePreview,
  toCreditNoteView,
  toCustomerPriceRow,
  toMyCash,
  toOfficeCash,
  toOrderView,
  toOverview,
  toPriceCheck,
  type OrderLookups,
} from '../api/billingViews';
import type { liveMasters, NumberingRow } from '../api/masterViews';
import type { ApiAuditEntry, ApiOrderDetail, ApiOrderSummary, ApiOverview, ApiPriceCheck, PricePreviewBody } from '../api/orders';
import type { ApiCounterDay, ApiCreditableInvoice, ApiCreditNote, ApiCreditNotePreview, ApiCustomerCreditCheck, ApiCustomerPrice, ApiMyCash, ApiOfficeCash, CreditNoteBody } from '../api/receivables';
import type { ApiAlerts, ApiCountSheet, ApiCountsDue, ApiDamageRow, ApiPickTask, ApiReturnInspection, ApiTransferVehicle, ApiYard } from '../api/inventory';
import { pickTaskToOrderView, toAlerts, toCountSheet, toDamageLog, toReturnView, toTransferVehicle, toYard, type TransferVehicle } from '../api/inventoryViews';
import type { ApiBill, ApiBillCheck, ApiExpectedLine, ApiGrn, ApiIncoming, ApiPayment, ApiPo, ApiReorderRow, ApiRules, ApiSupplier, ApiUnbilledGrn, BillBody } from '../api/procurement';
import { toBillCheck, toBillView, toExpectedLine, toGrnView, toIncomingView, toPaymentView, toPoView, toReorderSuggestion, toRules, toSupplierView, type CompanyRules, type IncomingView } from '../api/procurementViews';
import type { CrewBoardView, DutyHandover, HandoverQuery, MyHandover, StaffRow } from '../api/staff';
import type { ApiCreditOverride, ApiPriceReview, ApiStockTake } from '../api/approvals';
import type { AllSettings, ApiAdminGodown, ApiOwners, ApiPriceHistory } from '../api/settings';
import { toCreditHoldRow, toManageGodowns, toOwners, toPriceHistory, toPriceReview, toSettings, toStockTake, type CreditHoldRow, type ManageGodownsView, type OwnersView, type PriceHistoryView, type PriceReviewView, type StockTakeView } from '../api/adminViews';
import type { ApiBoardVehicle, ApiDispatchFleet, ApiFleetBoard, ApiLocationRow, ApiOverrideOptions, ApiStagingRow, ApiTripDetail, OverrideOptionsQuery } from '../api/logistics';
import { stagingToOrderView, toBoardVehicle, toDispatchFleet, toFleetBoard, toLocationRow, toOverrideOptions, toTripView, type DispatchFleetView, type FleetBoardView, type OverrideOptionsView } from '../api/logisticsViews';
import type { CreditAssessment } from '../domain/credit';
import { allows } from '../auth/can';
import { ROUTES, type RouteKey } from '../auth/routes.generated';
import { useSession } from '../auth/session';
import { companyName } from '../real/companies';
import type { DashboardPeriod } from '../domain/dashboard';
import type { CustomerView, ItemView, OrderView, TripView } from '../domain/views';
import type {
  BillList,
  CreditableInvoices,
  CreditNoteList,
  CustomerPrices,
  DamageLogList,
  DeskOverview,
  DispatchStaging,
  ExpectedLines,
  GrnList,
  OrderAudit,
  OrderList,
  PaymentList,
  PickingQueue,
  PoList,
  ReorderList,
  SupplierList,
  TripList,
  UnbilledGrns,
  YardList,
} from '../domain/answers';
import type { InventoryAlerts } from '../domain/alerts';
import type { CounterDay, MyCash } from '../domain/counter';
import type { CreditNotePreview, CreditNoteView, InvoiceForCredit, ReturnView } from '../domain/creditNotes';
import type { OfficeCashOverview } from '../domain/officeCash';
import type { BillCheck, BillView } from '../domain/payables';
import type { GrnView, PoView } from '../domain/purchase';
import type { CountSheet, GodownCounts } from '../domain/stocktake';
import type { VehicleHistory } from '../domain/yards';
import { toast } from '../store/toast';
import type { OutboxQuery } from '../domain/email';
import type { ApiDashboard, ApiReportMeta } from '../api/analytics';
import { toDashboardView, toReportMeta, type DashboardView, type ReportMetaView } from '../api/analyticsViews';
import type { MarginBy, PriceCheck } from '../domain/pricing';
import type { ApiCustomerWithoutEmail, ApiEmailMessage, ApiEmailSettings, ApiEmailTemplate, ApiNotice, ApiNoticePreview, ApiOutbox, ApiTemplatePreview, NoticeBody } from '../api/email';
import {
  toEmailMessageView,
  toEmailSettingsView,
  toEmailTemplateView,
  toNoticePreviewView,
  toNoticeView,
  toOutboxView,
  toTemplatePreviewView,
  toWithoutEmailView,
  type EmailMessageView,
  type EmailSettingsView,
  type EmailTemplateView,
  type NoticePreviewView,
  type NoticeView,
  type OutboxView,
  type TemplatePreviewView,
  type WithoutEmailView,
} from '../api/emailViews';
import type { ScanOverrides } from '../domain/scan';
import type { ApiTallyChip, ApiTallyConsole, ApiTallyJob, ApiTallyJobRow } from '../api/tally';
import { toConsoleView, toJobDetail, toJobRow, type TallyConsoleView, type TallyJobDetailView, type TallyJobRowView } from '../api/tallyViews';
import type { TallyChipView } from '../domain/tally';
import type { AnalyseBody, ApiAnalysis, ApiDeskType, ApiDocument, ApiDocumentRow, ApiDocumentStatus, ApiProductRequest } from '../api/scan';
import { OPEN_STATUSES, toProductRequest, toScanDetail, toScanRow, type ProductRequestView, type ScanDetailView, type ScanRowView } from '../api/scanViews';
import type { PriceCheckInput } from '../domain/pricing';
import type { Company, CompanyCode, EmailEvent, Godown, OrderStatus, PoStatus, ScanKind, Settings, TallyJobKind, User, UserRole } from '../types';
import type { Permission } from '../auth/permissions.generated';
import { DESK_BY_NAME } from '../auth/deskAccess';
// Stage 9: the supervisor's lists, World Market links, opening balances and item movements
import type { ApiItemMovements } from '../api/inventory';
import type { ApiOpeningStatus } from '../api/opening';
import type { ApiCashLists } from '../api/settings';

// ---------------------------------------------------------------- master data
// Each hook asks for the open book (the session's active company) only when the person holds the route's permission (an
// empty list, never a refusal, for those who do not: GET /compliance/numbering is the supervisor's alone,
// GET /compliance/companies needs admin:settings:view), with a key of its own per book, and answers in the shapes the
// screens read (api/masterViews.ts).

/** The first part of every live query's key: every live write refreshes all of them. */
export const LIVE = 'live';
type LiveMasters = typeof liveMasters;

/** The master calls load the first time a desk reads one (a chunk of their own). */
const loadLive = () => import('../api/masterViews').then((m) => m.liveMasters);

/** Retry only when the server could not be reached; a refusal is an answer. */
const liveRetry = (failures: number, error: Error) => failures < 2 && (error as { isUnreachable?: boolean }).isUnreachable === true;

/** The open book and the acting role's permissions, from the signed-in session. */
const useBook = () => ({ company: useSession((s) => s.activeCompany), held: useSession((s) => s.permissions) });

/** A master read: its route (for the permission), its key within the book, and how it is read. */
interface MasterRead<T> {
  route: RouteKey;
  key: QueryKey;
  live: (m: LiveMasters, signal: AbortSignal) => Promise<T>;
}

/** The query for a master read in one book: the same for a hook (useMaster) and for a read outside render (useLookupsLoader). */
const masterQuery = <T>(read: MasterRead<T>, company: string | null) => ({
  queryKey: [LIVE, company, ...read.key] as QueryKey,
  queryFn: async ({ signal }: { signal: AbortSignal }) => read.live(await loadLive(), signal),
  staleTime: 30_000,
  retry: liveRetry,
  networkMode: 'online' as const,
});

/** `enabled` false: the hook only watches the cache and asks nothing (useBillingLookups for a read that needs no names). */
function useMaster<T>(route: RouteKey, key: QueryKey, live: (m: LiveMasters, signal: AbortSignal) => Promise<T>, enabled = true) {
  const { company, held } = useBook();
  return useQuery<T>({ ...masterQuery({ route, key, live }, company), enabled: enabled && !!company && allows(held, ROUTES[route].anyOf) });
}

// The directories a read's answer is joined against (useBillingLookups), defined once for the hooks and the loader
const customersRead = (search: string): MasterRead<CustomerView[]> => ({ route: 'GET /customers', key: ['customers', search], live: (m, signal) => m.customers(search, signal) });
const itemsRead = (search: string, withBatches: boolean): MasterRead<ItemView[]> => ({ route: 'GET /inventory/items', key: ['items', search, withBatches], live: (m, signal) => m.items(search, signal, withBatches) });
const GODOWNS_READ: MasterRead<Godown[]> = { route: 'GET /inventory/godowns', key: ['godowns'], live: (m, signal) => m.godowns(signal) };
const COMPANIES_READ: MasterRead<Company[]> = { route: 'GET /compliance/companies', key: ['companies'], live: (m, signal) => m.companies(signal) };
const USERS_READ: MasterRead<User[]> = {
  route: 'GET /staff/users',
  key: ['users'],
  live: async (_m, signal) => (await (await loadBilling()).crewApi.everyone(signal)).map(staffAsUser),
};
const useRead = <T>(read: MasterRead<T>, enabled = true) => useMaster<T>(read.route, read.key, read.live, enabled);

/** GET /customers (customer:read): the directory, or the customers matching `search`. */
export const useCustomers = (search: string, enabled = true) => useRead(customersRead(search), enabled);
/** GET /customers/:id (customer:read): one customer, for a screen that shows a few by id instead of the whole directory. */
export function useCustomer(id: string | null | undefined) {
  const { company, held } = useBook();
  return useQuery<CustomerView>({
    queryKey: [LIVE, company, 'customer', id],
    queryFn: async ({ signal }) => (await loadLive()).customer(id!, signal),
    enabled: !!id && !!company && allows(held, ROUTES['GET /customers/:id'].anyOf),
    staleTime: 30_000,
    retry: liveRetry,
    networkMode: 'online',
  });
}
/** GET /inventory/items (inventory:stock_read or order:create): the catalogue with this book's stock, dormant items too. */
/**
 * GET /inventory/items, each item with its batches from GET /inventory/batches when the role may read them (that route's
 * own permission, not the item list's: Purchase reads items but not batches, U19).
 */
export function useItems(search: string, enabled = true) {
  const withBatches = allows(useSession((s) => s.permissions), ROUTES['GET /inventory/batches'].anyOf);
  return useRead(itemsRead(search, withBatches), enabled);
}

// ---------------------------------------------------------------- searchable dropdowns that search the server
// For a SearchSelect over a master that can run to thousands (customers, items): one page of matches per term typed
// (components/SearchSelect.tsx waits 250 ms after the last key before passing the text on), each term cached on its own,
// and the last answer kept on screen while the next one loads, so the list never flashes empty.

/** GET /customers?search= (customer:read): the first PICKER_PAGE customers matching `text`, and how many match in all. */
export function useCustomerSearch(text: string, enabled = true) {
  const { company, held } = useBook();
  return useQuery({
    queryKey: [LIVE, company, 'customer-search', text.trim()],
    queryFn: ({ signal }) => searchCustomers(text, signal),
    enabled: enabled && !!company && allows(held, ROUTES['GET /customers'].anyOf),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    retry: liveRetry,
    networkMode: 'online',
  });
}

/** GET /inventory/items?search=: the first PICKER_PAGE items matching `text` (name, SKU, brand, HSN or 3-letter code). */
export function useItemSearch(text: string, enabled = true) {
  const { company, held } = useBook();
  return useQuery({
    queryKey: [LIVE, company, 'item-search', text.trim()],
    queryFn: ({ signal }) => searchItems(text, signal),
    enabled: enabled && !!company && allows(held, ROUTES['GET /inventory/items'].anyOf),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    retry: liveRetry,
    networkMode: 'online',
  });
}

// The same searches in the screens' shapes (CustomerView, ItemView), for pickers that need the customer's standing or an
// item's stock and prices (billing's order entry, credit notes, discrepancies). The record a picker holds is read by id
// (useCustomer above, useItemViews below), whatever the last search found.

/** GET /customers?search=: the first PICKER_PAGE customers matching `text`, as CustomerView. */
export function useCustomerPicker(text: string, enabled = true) {
  const { company, held } = useBook();
  return useQuery({
    queryKey: [LIVE, company, 'customer-picker', text.trim()],
    queryFn: async ({ signal }) => (await loadLive()).customerPicker(text, signal),
    enabled: enabled && !!company && allows(held, ROUTES['GET /customers'].anyOf),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    retry: liveRetry,
    networkMode: 'online',
  });
}

export interface ItemPickerFilter {
  brand?: string;
  category?: string;
  /** Dormant items stay out unless asked for (the server's default). */
  showDormant?: boolean;
}

/** GET /inventory/items?search=&brand=&category=&showDormant=: the first PICKER_PAGE matches, as ItemView (stock and prices). */
export function useItemPicker(text: string, filter: ItemPickerFilter = {}, enabled = true) {
  const { company, held } = useBook();
  return useQuery({
    queryKey: [LIVE, company, 'item-picker', text.trim(), filter.brand ?? '', filter.category ?? '', !!filter.showDormant],
    queryFn: async ({ signal }) => (await loadLive()).itemPicker(text, filter, signal),
    enabled: enabled && !!company && allows(held, ROUTES['GET /inventory/items'].anyOf),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    retry: liveRetry,
    networkMode: 'online',
  });
}

/**
 * GET /inventory/items/:id for each id: the items a document's lines hold, as ItemView with live stock by godown and the
 * next expiry (order entry, a flagged order's lines). `items` holds the ones read so far; `loading` while any is on its way.
 */
export function useItemViews(ids: readonly string[]) {
  const { company, held } = useBook();
  const unique = [...new Set(ids.filter(Boolean))].sort();
  const results = useQueries({
    queries: unique.map((id) => ({
      queryKey: [LIVE, company, 'item', id],
      queryFn: async ({ signal }: { signal: AbortSignal }) => (await loadLive()).item(id, signal),
      enabled: !!company && allows(held, ROUTES['GET /inventory/items/:id'].anyOf),
      staleTime: 30_000,
      retry: liveRetry,
      networkMode: 'online' as const,
    })),
  });
  const stamp = results.map((r) => r.dataUpdatedAt).join(',');
  const items = useMemo(() => {
    const m = new Map<string, ItemView>();
    for (const r of results) if (r.data) m.set(r.data.id, r.data);
    return m;
    // Rebuilt when an answer arrives, not on every render (useQueries gives a new array each time)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stamp]);
  // An item the catalogue no longer has (404) is not a failed read: asking again cannot help, so it is reported apart
  const gone = new Set(unique.filter((_, i) => { const e = results[i]?.error; return isApiError(e) && e.status === 404; }));
  const failed = results.find((r, i) => r.error && !gone.has(unique[i]))?.error ?? null;
  return { items, loading: results.some((r) => r.isLoading), error: failed, notFound: gone, refetch: () => Promise.all(results.map((r) => r.refetch())) };
}
/** GET /inventory/godowns: this book's godowns, inactive ones too (screens keep the active ones). */
export const useGodowns = (enabled = true) => useRead(GODOWNS_READ, enabled);
/** GET /compliance/companies (admin:settings:view or manage): both books' legal profiles. */
export const useCompanies = (enabled = true) => useRead(COMPANIES_READ, enabled);
/** The first part of the open book's seller block key: outside LIVE, so a desk write does not ask for it again. */
export const OPEN_BOOK_PROFILE = 'company-current';

/**
 * GET /compliance/companies/current (anyone signed in): the open book's seller block, for the documents shown on screen.
 * null when the service answers 404 (a book with no profile, or the service not yet released with the route). Asked once
 * per book and session (the session clears the cache): no refetch on a new screen or after a desk write, and a failure is
 * not asked again on each screen. An admin write asks again (useAdminActions), as the company master may have changed.
 */
const currentCompanyQuery = (company: string | null) => ({
  queryKey: [OPEN_BOOK_PROFILE, company] as QueryKey,
  queryFn: async ({ signal }: { signal: AbortSignal }) => (await loadLive()).currentCompany(signal),
  staleTime: Infinity,
  retry: liveRetry,
  networkMode: 'online' as const,
});
export function useCurrentCompany(enabled = true) {
  const { company, held } = useBook();
  return useQuery<Company | null>({
    ...currentCompanyQuery(company),
    enabled: enabled && !!company && allows(held, ROUTES['GET /compliance/companies/current'].anyOf),
    retryOnMount: false,
    refetchOnWindowFocus: false,
  });
}
/** GET /compliance/numbering (admin:numbering:manage): this book's series. Order entry shows its prefix only when it is there. */
export const useNumbering = () => useMaster<NumberingRow[]>('GET /compliance/numbering', ['numbering'], (m, signal) => m.numbering(signal));
/**
 * GET /staff/users (staff:crew_view, which every role holds, or admin:users:manage): everyone on the staff, those no
 * longer active too, for the names on screens. Roles come back as codes: a label only, never checked.
 */
export const useUsers = (enabled = true) => useRead(USERS_READ, enabled);

// ---------------------------------------------------------------- the billing desk (Stage 2)
// Each hook reads the API's answer and turns it into the shape the screen reads (api/billingViews.ts), joining what the
// desk already has loaded (customers, godowns, items, people). It asks only when the person holds the route's
// permission. Writes go through hooks/useBillingActions.ts.

/** The desk calls load the first time a desk needs one (a chunk of their own). */
const loadBilling = () => import('../api/billingLive');
type LiveBilling = Awaited<ReturnType<typeof loadBilling>>;

const byId = <T extends { id: string }>(rows: readonly T[] | undefined) => new Map((rows ?? []).map((r) => [r.id, r] as const));

/** No directories: what a read that names nothing gets, the same object every time (so nothing is adapted again). */
const NO_LOOKUPS: OrderLookups = Object.freeze({});

/**
 * The lookups from the directories. The open book's seller block for the sheets on screen: the profile; without it
 * (loading, 404, failed) the settings list for those who may read it, else the book's name alone, and the sheet says the
 * PDF carries the rest.
 */
function buildLookups(
  book: string | null,
  rows: { customers?: CustomerView[]; godowns?: Godown[]; items?: ItemView[]; users?: User[]; profile?: Company | null; companies?: Company[] },
): OrderLookups {
  const company = (rows.profile?.code === book ? rows.profile : null) ?? rows.companies?.find((c) => c.code === book) ?? (book ? bookOnly(book) : null);
  return { customers: byId(rows.customers), godowns: byId(rows.godowns), items: byId(rows.items), users: byId(rows.users), company };
}

/**
 * What the billing answers are joined against: the masters and people of the book (every customer, item with its
 * batches, godown and person, each list read whole, page after page). Read only where a screen needs the names:
 * `enabled` false watches the cache and asks nothing, and answers NO_LOOKUPS; a list of kinds (`['items']`) reads only
 * those. useSourced turns it on only for a read whose adapter takes the lookups (`lookups: true`, or the kinds it reads);
 * a write's answer reads them when it comes (useLookupsLoader). Until 20 Nov 2026 every read and every screen that could
 * write loaded all of them, the customer ledger included, and asked again on each new screen once they were 30 seconds
 * old.
 */
export function useBillingLookups(enabled: boolean | readonly LookupKind[] = true): OrderLookups {
  const wants = (kind: LookupKind) => enabled === true || (Array.isArray(enabled) && enabled.includes(kind));
  const { data: customers } = useCustomers('', wants('customers'));
  const { data: godowns } = useGodowns(wants('godowns'));
  const { data: items } = useItems('', wants('items'));
  const { data: users } = useUsers(wants('users'));
  const book = useSession((s) => s.activeCompany);
  const profileQuery = useCurrentCompany(wants('company'));
  const profile = profileQuery.data;
  // The settings list only stands in for a profile that did not come (it was asked even when the profile was there):
  // asked once the profile's read has ended (answered, failed, or not asked at all), and only without a match
  const profileSettled = profileQuery.status !== 'pending' || profileQuery.fetchStatus === 'idle';
  const { data: companies } = useCompanies(wants('company') && profileSettled && profile?.code !== book);
  const lookups = useMemo(() => buildLookups(book, { customers, godowns, items, users, profile, companies }), [book, customers, godowns, items, users, profile, companies]);
  return enabled === false || (Array.isArray(enabled) && enabled.length === 0) ? NO_LOOKUPS : lookups;
}

/** The directories a read can join against; `lookups: ['items']` reads that one alone. */
export type LookupKind = 'customers' | 'godowns' | 'items' | 'users' | 'company';

/**
 * The same lookups for a write's answer, read when the answer comes instead of when the screen opens: from the cache
 * when the directories are there (a screen that shows names has them), else asked once. A screen that can write (the
 * customer ledger's payment) no longer loads every directory just by opening. A directory that fails leaves its names as
 * ids, as before; the write itself is never undone by it.
 */
export function useLookupsLoader(): () => Promise<OrderLookups> {
  const qc = useQueryClient();
  const { company, held } = useBook();
  return useCallback(async () => {
    if (!company) return NO_LOOKUPS;
    const may = (route: RouteKey) => allows(held, ROUTES[route].anyOf);
    const read = <T,>(r: MasterRead<T>): Promise<T | undefined> => (may(r.route) ? qc.ensureQueryData<T>(masterQuery(r, company)).catch(() => undefined) : Promise.resolve(undefined));
    const withBatches = may('GET /inventory/batches');
    const [customers, godowns, items, users, profile] = await Promise.all([
      read(customersRead('')),
      read(GODOWNS_READ),
      read(itemsRead('', withBatches)),
      read(USERS_READ),
      may('GET /compliance/companies/current') ? qc.ensureQueryData<Company | null>(currentCompanyQuery(company)).catch(() => null) : Promise.resolve(null),
    ]);
    const companies = profile?.code === company ? undefined : await read(COMPANIES_READ);
    return buildLookups(company, { customers, godowns, items, users, profile, companies });
  }, [qc, company, held]);
}

/** A book known by its code and name alone: the sheets leave out what is empty. */
const bookOnly = (code: string): Company => ({ id: code, code, name: companyName(code), gstin: '', pan: '', stateCode: '', address: '', city: '', phone: '', email: '', fssai: '', bankName: '', bankBranch: '', bankAccount: '', bankIfsc: '' });

/**
 * How the answer becomes what the screen reads. An adapter that names things from the directories (a customer, an item,
 * a person, the book's seller block) says so with `lookups: true` and takes them as its second argument; every other
 * adapter takes the answer alone, and its screen loads no directory. The types hold it: an adapter with a second
 * parameter and no `lookups` does not compile. A short adapter that plainly reads one directory may name it
 * (`lookups: ['items']`) so the others are not read; when in doubt, `true` (all of them), so no name goes missing.
 */
type SourcedAdapt<T, R> = { lookups?: false; adapt: (raw: R) => T } | { lookups: true | readonly LookupKind[]; adapt: (raw: R, lookups: OrderLookups) => T };

export type Sourced<T, R> = SourcedRead<R> & SourcedAdapt<T, R>;

interface SourcedRead<R> {
  route: RouteKey;
  key: QueryKey;
  live: (b: LiveBilling, signal: AbortSignal) => Promise<R>;
  enabled?: boolean;
  /** Keep the last answer on screen while new inputs load (the price check). */
  keepPrevious?: boolean;
  /** No retry: an invalid input surfaces at once as `error`. */
  noRetry?: boolean;
  /** Ask again every `ms` while the last answer says work is still moving on the server (mail queued, a scan being read). */
  poll?: { ms: number; while: (raw: R) => boolean };
}

/** One read of the open book: asked only with a company and the route's permission, keyed `[LIVE, company, ...key]`. */
export function useSourced<T, R>(o: Sourced<T, R>): UseQueryResult<T, Error> {
  const { company, held } = useBook();
  const asked = (o.enabled ?? true) && !!company && allows(held, ROUTES[o.route].anyOf);
  const poll = o.poll;
  // The cache holds the raw answer (R); a generic R cannot be shown not to be a function, which placeholderData needs
  const query = useQuery<unknown, Error>({
    queryKey: [LIVE, company, ...o.key],
    queryFn: async ({ signal }) => o.live(await loadBilling(), signal),
    enabled: asked,
    ...(o.keepPrevious && { placeholderData: (prev: unknown) => prev }),
    staleTime: 30_000,
    retry: o.noRetry ? false : liveRetry,
    networkMode: 'online',
    ...(poll && { refetchInterval: (q: { state: { data: unknown } }) => (q.state.data !== undefined && poll.while(q.state.data as R) ? poll.ms : false) }),
  });
  // Read through a ref: an adapter written inline is a new function each render, and must not make new data each render
  // The directories only for an adapter that names things from them, while the read is asked or its answer is on
  // screen; else a constant, so they never re-adapt the answer
  const lookups = useBillingLookups(o.lookups && (asked || query.data !== undefined) ? o.lookups : false);
  const adaptRef = useRef(o.adapt as (raw: R, lookups: OrderLookups) => T);
  adaptRef.current = o.adapt as (raw: R, lookups: OrderLookups) => T;
  const raw = query.data;
  const data = useMemo(() => (raw !== undefined ? adaptRef.current(raw as R, lookups) : undefined), [raw, lookups]);
  return { ...query, data } as UseQueryResult<T, Error>;
}

/** GET /orders (order:read): the register, newest first. Rows carry no lines (`itemCount` says how many). */
export const useOrders = (statuses?: OrderStatus[], enabled = true) =>
  useSourced<OrderList, ApiOrderSummary[]>({
    route: 'GET /orders',
    key: ['orders', statuses?.join(',') ?? 'all'],
    // The whole register is long: the newest 500, or up to 1000 of the statuses asked for
    live: (b, signal) => b.listAllOrders({ status: statuses?.join(','), sortBy: 'createdAt', sortOrder: 'desc' }, signal, statuses ? 1000 : 500),
    lookups: true,
    adapt: adaptSummaries,
    enabled,
  });
const adaptSummaries = (rows: ApiOrderSummary[], lookups: OrderLookups) => rows.map((r) => summaryToOrderView(r, lookups));

/** GET /orders/:id (order:read): the full order with its lines and receipts. */
export const useOrder = (id: string | undefined) =>
  useSourced<OrderView, ApiOrderDetail>({
    route: 'GET /orders/:id',
    key: ['order', id],
    live: (b, signal) => b.getOrder(id!, signal),
    lookups: true,
    adapt: adaptOrder,
    enabled: !!id,
  });
const adaptOrder = (o: ApiOrderDetail, lookups: OrderLookups) => toOrderView(o, lookups);

/** GET /orders/:id/audit (order:read): the order's history, oldest first. */
export const useOrderAudit = (id: string | undefined) =>
  useSourced<OrderAudit, { orderId: string; items: ApiAuditEntry[] }>({
    route: 'GET /orders/:id/audit',
    key: ['audit', id],
    live: async (b, signal) => ({ orderId: id!, items: (await b.getOrderAudit(id!, signal)).items }),
    lookups: true,
    adapt: adaptAudit,
    enabled: !!id,
  });
const adaptAudit = (a: { orderId: string; items: ApiAuditEntry[] }, lookups: OrderLookups) => a.items.map((e) => toAuditEvent(e, a.orderId, lookups));
/**
 * The stock ledger (the godown's stock tab, the supervisor's /admin/stock): every item with its batches. GET
 * /inventory/stock answers per-godown totals only (no batches, Tally names or World Market link), so this is the same
 * read as useItems(''): GET /inventory/items and GET /inventory/batches (inventory:stock_read).
 */
export const useStock = () => useItems('');

/** GET /orders/overview (order:read): the desk's pipeline and today's figures. */
export const useOverview = () =>
  useSourced<DeskOverview, ApiOverview>({
    route: 'GET /orders/overview',
    key: ['overview'],
    live: (b, signal) => b.getOrderOverview(signal),
    lookups: true,
    adapt: adaptOverview,
  });
const adaptOverview = (o: ApiOverview, lookups: OrderLookups) => toOverview(o, lookups);
// A1: godowns per company, sister-company invoices, opening balances.
/** GET /inventory/opening/status (admin:settings:manage): every owner's kinds in one answer, the imports, the go-live. */
export const useOpeningStatus = () =>
  useSourced<ApiOpeningStatus, ApiOpeningStatus>({ route: 'GET /inventory/opening/status', key: ['opening'], live: (b, signal) => b.getOpeningStatus(signal), adapt: (s) => s });
// A3: price lists, customer prices, the live price check on order entry, the supervisor's price review.

/** GET /customers/:id/prices (pricing:view): the customer's own prices, which override the price level. */
export const useCustomerPrices = (customerId: string | null | undefined) =>
  useSourced<CustomerPrices, ApiCustomerPrice[]>({
    route: 'GET /customers/:id/prices',
    key: ['customer-prices', customerId],
    live: (b, signal) => b.getCustomerPrices(customerId!, signal),
    lookups: true,
    adapt: (rows, lookups) => rows.map((p) => toCustomerPriceRow(p, lookups)),
    enabled: !!customerId,
  });

/**
 * GET /customers/:id/credit-check (customer:read or order:create): the customer's standing with this order added, as the
 * API assesses it.
 */
export const useCreditCheck = (customerId: string | null | undefined, orderAmount: number, onCredit: boolean) => {
  const amount = Math.max(0, Math.round(orderAmount * 100) / 100);
  return useSourced<CreditAssessment, ApiCustomerCreditCheck>({
    route: 'GET /customers/:id/credit-check',
    key: ['credit-check', customerId, amount, onCredit],
    live: (b, signal) => b.checkCredit(customerId!, amount, signal),
    adapt: onCredit ? adaptCreditOnAccount : adaptCreditPaidNow,
    enabled: !!customerId,
    keepPrevious: true,
  });
};
const adaptCreditOnAccount = (c: ApiCustomerCreditCheck) => toCreditAssessment(c, true);
const adaptCreditPaidNow = (c: ApiCustomerCreditCheck) => toCreditAssessment(c, false);

/** The price check as the API takes it: its level codes, no godown on a line. */
export const pricePreviewBody = (input: PriceCheckInput): PricePreviewBody => ({
  customerId: input.customerId,
  priceLevel: toApiLevel(input.priceLevel),
  extraCharges: input.extraCharges,
  discountAmount: input.discountAmount,
  discountReason: input.discountReason ?? null,
  discountNote: input.discountNote ?? null,
  items: input.items.map((l) => ({ lineId: l.lineId, itemId: l.itemId, quantity: l.quantity, unitPrice: l.unitPrice, rateReason: l.rateReason ?? null, rateNote: l.rateNote ?? null })),
});

/**
 * POST /orders/price-preview (order:create): every rate and the discount checked, nothing written. Cost and margin
 * come back only with pricing:cost_view; a role switch empties the cache, so no role is needed in the key.
 */
export const usePricePreview = (input: PriceCheckInput | null, actorId: string) =>
  useSourced<PriceCheck, ApiPriceCheck>({
    route: 'POST /orders/price-preview',
    key: ['price-preview', input, actorId],
    live: (b, signal) => b.previewPrice(pricePreviewBody(input!), signal),
    adapt: adaptPriceCheck,
    enabled: !!input,
    keepPrevious: true,
    noRetry: true,
  });
const adaptPriceCheck = (c: ApiPriceCheck) => toPriceCheck(c);
// A4: credit notes, returned goods, stock documents (cost only comes back for those who may see it), office cash.

/** GET /receivables/credit-notes (customer:credit_note_view): newest 100. */
/** The newest notes. Only the menu badge's fallback, for a receivables service without the `flag` filter. */
export const useCreditNotes = (enabled = true) =>
  useSourced<CreditNoteList, ApiCreditNote[]>({
    route: 'GET /receivables/credit-notes',
    key: ['credit-notes'],
    live: async (b, signal) => (await b.listCreditNotes({}, signal)).items,
    lookups: true,
    adapt: (rows, lookups) => rows.map((n) => toCreditNoteView(n, lookups)),
    enabled,
  });
export const useCreditNote = (id: string | undefined) =>
  useSourced<CreditNoteView, ApiCreditNote>({
    route: 'GET /receivables/credit-notes/:id',
    key: ['credit-note', id],
    live: (b, signal) => b.getCreditNote(id!, signal),
    lookups: true,
    adapt: (n, lookups) => toCreditNoteView(n, lookups),
    enabled: !!id,
  });
/** GET /receivables/credit-notes/invoices: delivered invoices and counter sales a note can go against. */
export const useCreditableInvoices = (search: string) =>
  useSourced<CreditableInvoices, ApiCreditableInvoice[]>({
    route: 'GET /receivables/credit-notes/invoices',
    key: ['creditable-invoices', search],
    live: async (b, signal) => (await b.listCreditableInvoices(search, signal)).items,
    lookups: true,
    adapt: (rows, lookups) => rows.map((i) => toCreditableInvoice(i, lookups)),
    keepPrevious: true,
  });
/** One invoice to raise a note against (from the creditable list, which carries what is left on each line); null when it is not there. */
export const useInvoiceForCredit = (orderId: string | null, invoiceNo: string | null = null) =>
  useSourced<InvoiceForCredit | null, ApiCreditableInvoice | null>({
    route: 'GET /receivables/credit-notes/invoices',
    key: ['invoice-for-credit', orderId, invoiceNo],
    // Searched by its number when known: the list is one page of the latest, and an older invoice is not on it
    live: async (b, signal) => (await b.listCreditableInvoices(invoiceNo ?? '', signal)).items.find((i) => i.id === orderId) ?? null,
    lookups: true,
    adapt: (i, lookups) => (i ? toCreditableInvoice(i, lookups) : null),
    enabled: !!orderId,
  });
/** POST /receivables/credit-notes/preview: the figures and whether it would wait for the supervisor. */
export const useCreditNotePreview = (input: unknown | null) =>
  useSourced<CreditNotePreview, ApiCreditNotePreview>({
    route: 'POST /receivables/credit-notes/preview',
    key: ['credit-note-preview', input],
    live: (b, signal) => b.previewCreditNote(input as CreditNoteBody, signal),
    adapt: toCreditNotePreview,
    enabled: !!input,
    keepPrevious: true,
    noRetry: true,
  });

/** GET /office-cash (office_cash:view): the balance, the book and the vouchers (the same shape the screen reads). */
export const useOfficeCash = () =>
  useSourced<OfficeCashOverview & { hasMore: boolean; nextCursor: string | null }, ApiOfficeCash>({
    route: 'GET /office-cash',
    key: ['office-cash'],
    live: (b, signal) => b.getOfficeCashSummary(signal),
    adapt: toOfficeCash,
  });
/** GET /office-cash/lists (office cash, contra, petty cash or cash_lists:manage): this book's banks and expense heads, retired ones too. */
export const useCashLists = () =>
  useSourced<ApiCashLists, ApiCashLists>({ route: 'GET /office-cash/lists', key: ['cash-lists'], live: (b, signal) => b.getCashLists(signal), adapt: (l) => l });

/** GET /counter/day (cash_desk:reconcile; the supervisor's wildcard may read it): the cash counter's day. */
export const useCounterDay = (date?: string) =>
  useSourced<CounterDay, ApiCounterDay>({
    route: 'GET /counter/day',
    key: ['counter-day', date ?? 'today'],
    live: (b, signal) => b.getCounterDay(date, signal),
    lookups: true,
    adapt: (d, lookups) => toCounterDay(d, lookups),
  });
// ---------------------------------------------------------------- the MD's figures (Stage 7)

/** GET /analytics/dashboard (reports:executive_dashboard): the open book; cost only for those who may see it. */
export const useDashboard = (period: DashboardPeriod) =>
  useSourced<DashboardView, ApiDashboard>({
    route: 'GET /analytics/dashboard',
    key: ['dashboard', period],
    live: (b, signal) => b.getDashboard(period, signal),
    adapt: toDashboardView,
    keepPrevious: true,
  });
// C2: crew board, a collector's cash, responsibility handovers (auth-staff-service and customer-receivables-service).

/** GET /staff/crew-board (staff:crew_view): today's orders and trips by stage, never money. */
export const useCrewBoard = () =>
  useSourced<CrewBoardView, CrewBoardView>({ route: 'GET /staff/crew-board', key: ['crew-board'], live: (b, signal) => b.crewApi.crewBoard(signal), adapt: (board) => board });

/**
 * GET /counter/my-cash (anyone signed in): drivers' cash this person collects and holds for billing. The trips take the
 * shape the counter's handover row reads, as GET /counter/day's do (api/billingViews.ts toMyCash).
 */
export const useMyCash = (userId: string) =>
  useSourced<MyCash, ApiMyCash>({
    route: 'GET /counter/my-cash',
    key: ['my-cash', userId],
    live: (b, signal) => b.getMyCash(signal),
    // No directories: the answer names the drivers and collectors itself, and that is all MyDesk (on every desk page)
    // and the run sheet show; it loaded every customer, item and person on each desk page for those names
    adapt: (c) => toMyCash(c),
    enabled: !!userId,
  });

/** GET /staff/handovers (staff:crew_view): this book's handovers, newest first (the latest 100), narrowed by `filter`. */
export const useHandovers = (filter: Pick<HandoverQuery, 'status' | 'kind' | 'orderId' | 'tripId'> = {}, enabled = true) =>
  useSourced<DutyHandover[], DutyHandover[]>({
    route: 'GET /staff/handovers',
    key: ['handovers', filter.status ?? '', filter.kind ?? '', filter.orderId ?? '', filter.tripId ?? ''],
    live: async (b, signal) => (await b.crewApi.handovers({ ...filter, limit: 100 }, signal)).items,
    adapt: (rows) => rows,
    enabled,
  });

/** GET /staff/handovers/my (staff:crew_view): the person's pending handovers, to them and from them. */
export const useMyHandovers = (userId: string) =>
  useSourced<{ incoming: DutyHandover[]; outgoing: DutyHandover[] }, MyHandover[]>({
    route: 'GET /staff/handovers/my',
    key: ['my-handovers', userId],
    live: async (b, signal) => (await b.crewApi.myHandovers({ limit: 100 }, signal)).items,
    adapt: (rows) => ({ incoming: rows.filter((r) => r.direction === 'INCOMING'), outgoing: rows.filter((r) => r.direction === 'OUTGOING') }),
    enabled: !!userId,
  });
/** GET /reports (anyone signed in): the reports this person may run (the service answers only those). */
export const useReportCatalog = () =>
  useSourced<ReportMetaView[], ApiReportMeta[]>({
    route: 'GET /reports',
    key: ['report-catalog'],
    live: (b, signal) => b.listReports(signal),
    adapt: (rows) => rows.map(toReportMeta),
  });

/** One report asked for (the service reads who asks from the session). */
export interface ReportRequest {
  report: string;
  from: string;
  to: string;
  /** Collections and ageing: an owner id or UNASSIGNED. */
  owner?: string;
  marginBy?: MarginBy;
}

// The report and the activity log read numbered pages: useReportPage and useActivityPage in hooks/usePagedLists.ts.

// E: stock-take (the purchase hooks are at the end: Stage 4).
/** GET /inventory/items/:id/movements (inventory:stock_read): what changed the item's physical stock, oldest first. */
export const useItemMovements = (itemId: string | null, godownId: string | null) =>
  useSourced<ApiItemMovements, ApiItemMovements>({
    route: 'GET /inventory/items/:id/movements',
    key: ['item-movements', itemId, godownId],
    live: (b, signal) => b.getItemMovements(itemId!, godownId, signal),
    adapt: (m) => m,
    enabled: !!itemId,
  });

// D: trip overrides, yards, the fleet board and vehicle location history.
/**
 * GET /dispatch/override-options (dispatch:trip_override): one page of the orders a stop can be added from and one page of
 * the open trips a stop can move to, each list paged on its own (the 19 Nov 2026 update; api/logistics.ts getOverrideOptions).
 */
export const useOverrideOptions = (q: OverrideOptionsQuery, enabled = true) =>
  useSourced<OverrideOptionsView, ApiOverrideOptions>({
    route: 'GET /dispatch/override-options',
    key: ['override-options', q.page, q.limit, q.addablePage, q.addableLimit],
    live: (b, signal) => b.getOverrideOptions(q, signal),
    lookups: true,
    adapt: (o, lookups) => toOverrideOptions(o, lookups),
    enabled,
    keepPrevious: true,
  });

// ---------------------------------------------------------------- scan & identify (Stage 7)
// document-scan-service reads an upload by itself within seconds: a document still being read is asked again every few
// seconds until it is read (or could not be).

export type ScanFilter = 'OPEN' | 'CONVERTED' | 'DISCARDED' | 'ALL';
const SCAN_FILTER_STATUSES: Record<ScanFilter, readonly ApiDocumentStatus[] | null> = { OPEN: OPEN_STATUSES, CONVERTED: ['LINKED_TO_TRANSACTION'], DISCARDED: ['REJECTED'], ALL: null };
export const deskType = (kind: ScanKind): ApiDeskType => (kind === 'SUPPLIER_BILL' ? 'PURCHASE_BILL' : 'CUSTOMER_ORDER');
const beingRead = (d: { status: string; readerName?: string | null; ocrAttempts: number }) => d.status === 'PROCESSING' || (d.status === 'UPLOADED' && !d.readerName && d.ocrAttempts === 0);
interface ScanPage<R> {
  rows: R[];
  total: number;
  more: boolean;
}

/** GET /documents (document:scan_view): one page of the desk's documents under a filter, newest first (Stage 8). */
export const useScans = (kind: ScanKind, filter: ScanFilter, page = 1, limit = 25) =>
  useSourced<ScanPage<ScanRowView>, ScanPage<ApiDocumentRow>>({
    route: 'GET /documents',
    key: ['scans', kind, filter, page, limit],
    live: (b, signal) => b.listDocuments(deskType(kind), SCAN_FILTER_STATUSES[filter], page, limit, signal),
    adapt: (p) => ({ rows: p.rows.map(toScanRow), total: p.total, more: p.more }),
    keepPrevious: true,
    poll: { ms: 4000, while: (p) => p.rows.some(beingRead) },
  });

/** How many of the desk's documents are still open. */
export const useOpenScanCount = (kind: ScanKind) =>
  useSourced<number, number>({
    route: 'GET /documents',
    key: ['scans-open', kind],
    live: (b, signal) => b.countOpenDocuments(deskType(kind), signal),
    adapt: (n) => n,
  });

const analyseBody = (o: ScanOverrides): AnalyseBody => ({
  ...(o.partyId !== undefined && { partyId: o.partyId }),
  ...(o.picks && { picks: o.picks }),
  ...(o.priceLevel && { priceLevel: toApiLevel(o.priceLevel) }),
  ...(o.grnIds && { grnIds: o.grnIds }),
});

/**
 * GET /documents/:id and POST /documents/:id/analyse (document:scan_view): the document and its matches with a person's
 * choices. Keeps the last analysis on screen while a changed choice re-runs the engine.
 */
export const useScan = (id: string | undefined, overrides: ScanOverrides = {}) =>
  useSourced<ScanDetailView, { doc: ApiDocument; analysis: ApiAnalysis }>({
    route: 'GET /documents/:id',
    key: ['scan', id, overrides],
    live: async (b, signal) => {
      const [doc, analysis] = await Promise.all([b.getDocument(id!, signal), b.analyseDocument(id!, analyseBody(overrides), signal)]);
      return { doc, analysis };
    },
    lookups: true,
    adapt: toScanDetail,
    enabled: !!id,
    keepPrevious: true,
    noRetry: true,
    poll: { ms: 3000, while: (r) => r.doc.status === 'PROCESSING' || (beingRead(r.doc) && !!r.doc.ocrNextAttemptAt) },
  });

/** GET /products/requests (document:scan_view or product:approval_manage): new products asked for, newest first. */
export const useProductRequests = () =>
  useSourced<ProductRequestView[], ApiProductRequest[]>({
    route: 'GET /products/requests',
    key: ['product-requests'],
    live: (b, signal) => b.listProductRequests(signal),
    adapt: (rows) => rows.map(toProductRequest),
  });
/** GET /products/groups: the groups on the item master, for the new-product form. */
export const useProductGroups = () =>
  useSourced<string[], string[]>({ route: 'GET /products/groups', key: ['product-groups'], live: (b, signal) => b.listProductGroups(signal), adapt: (g) => g });

// ---------------------------------------------------------------- customer e-mail (Stage 7)
// notification-email-service. The server queues, sends and sweeps by itself, so the screens only read and ask; mail
// still moving (queued or sending, a notice being written out) is asked again every few seconds.

const moving = (s: string) => s === 'QUEUED' || s === 'SENDING';

/** GET /email/outbox (email:outbox_view): newest first, `pages` × 100 rows; page 1 carries the book's counts. */
export const useEmailOutbox = (query: OutboxQuery, pages = 1) =>
  useSourced<OutboxView, ApiOutbox>({
    route: 'GET /email/outbox',
    key: ['email-outbox', query, pages],
    live: (b, signal) => b.getOutbox({ event: query.event, customerId: query.customerId, status: query.status ? [query.status] : undefined, search: query.search }, pages, signal),
    adapt: toOutboxView,
    keepPrevious: true,
    poll: { ms: 5000, while: (o) => o.rows.some((r) => moving(r.status)) },
  });
/** GET /email/outbox/:id (email:outbox_view): one message whole, with its history. */
export const useEmailMessage = (id: string | null) =>
  useSourced<EmailMessageView, ApiEmailMessage>({
    route: 'GET /email/outbox/:id',
    key: ['email-message', id],
    live: (b, signal) => b.getEmailMessage(id!, signal),
    adapt: toEmailMessageView,
    enabled: !!id,
    poll: { ms: 5000, while: (m) => moving(m.status) },
  });
/** GET /email/customers-without-email (email:outbox_view): the book's customers with no address. */
export const useCustomersWithoutEmail = () =>
  useSourced<WithoutEmailView, { rows: ApiCustomerWithoutEmail[]; total: number }>({
    route: 'GET /email/customers-without-email',
    key: ['customers-without-email'],
    live: (b, signal) => b.listCustomersWithoutEmail(signal),
    adapt: toWithoutEmailView,
  });
/** GET /email/settings (email:template_manage): the sender, the switches and the reminder rules. */
export const useEmailSettings = () =>
  useSourced<EmailSettingsView, ApiEmailSettings>({
    route: 'GET /email/settings',
    key: ['email-settings'],
    live: (b, signal) => b.getEmailSettings(signal),
    adapt: toEmailSettingsView,
  });
/** GET /email/templates (email:template_manage): one per event, with its merge fields and the built-in text. */
export const useEmailTemplates = () =>
  useSourced<EmailTemplateView[], ApiEmailTemplate[]>({
    route: 'GET /email/templates',
    key: ['email-templates'],
    live: (b, signal) => b.listEmailTemplates(signal),
    adapt: (rows) => rows.map(toEmailTemplateView),
  });
/** POST /email/templates/:event/preview (email:template_manage): the draft filled in, with the problems a save would refuse. */
export const useEmailPreview = (event: EmailEvent, draft: { subject: string; body: string } | null) =>
  useSourced<TemplatePreviewView, ApiTemplatePreview>({
    route: 'POST /email/templates/:event/preview',
    key: ['email-preview', event, draft],
    live: (b, signal) => b.previewEmailTemplate(event, draft!, signal),
    adapt: toTemplatePreviewView,
    enabled: !!draft,
    keepPrevious: true,
    noRetry: true,
  });
/** GET /notices (email:notice_send or email:outbox_view): newest first; a notice's counts fill in as it goes out. */
export const useNotices = () =>
  useSourced<NoticeView[], ApiNotice[]>({
    route: 'GET /notices',
    key: ['notices'],
    live: (b, signal) => b.listNotices(signal),
    adapt: (rows) => rows.map(toNoticeView),
    poll: { ms: 5000, while: (rows) => rows.some((n) => n.status === 'PENDING' || n.status === 'DELIVERING') },
  });
/** POST /notices/preview (email:notice_send): who a notice reaches and how it reads. Saves nothing. */
export const useNoticePreview = (input: NoticeBody, enabled: boolean) =>
  useSourced<NoticePreviewView, ApiNoticePreview>({
    route: 'POST /notices/preview',
    key: ['notice-preview', input],
    live: (b, signal) => b.previewNotice(input, signal),
    adapt: toNoticePreviewView,
    enabled,
    keepPrevious: true,
    noRetry: true,
  });

// ---------------------------------------------------------------- the Tally sync (Stage 7)
// Chips for everyone; the console for the supervisor and the MD (the service refuses anyone else). The agent on the
// Tally PC moves the queue by itself: the console is asked again while jobs are waiting or a nightly check is running.

/** GET /tally/chips (anyone signed in): one document's chip, or none (a document from before the sync start has no job). */
export const useTallyChip = (kind: TallyJobKind, docId: string | null | undefined) =>
  useSourced<TallyChipView | null, ApiTallyChip | null>({
    route: 'GET /tally/chips',
    key: ['tally-chip', kind, docId],
    live: (b) => b.getTallyChip(`${kind}:${docId}`),
    adapt: (c) => c,
    enabled: !!docId,
  });
/** GET /tally/not-yet (tally:view): the small "not yet in Tally" count. */
export const useNotYetInTally = (actorId: string, enabled: boolean) =>
  useSourced<{ count: number; masters: number; needsPerson: number; differences: number }, { count: number; masters: number; needsPerson: number; differences: number }>({
    route: 'GET /tally/not-yet',
    key: ['tally-count', actorId],
    live: (b, signal) => b.getNotYetInTally(signal),
    adapt: (c) => c,
    enabled: enabled && !!actorId,
  });
/** GET /tally/console (tally:view): the open book's sync, whole. */
export const useTallyConsole = (actorId: string) =>
  useSourced<TallyConsoleView, ApiTallyConsole>({
    route: 'GET /tally/console',
    key: ['tally-console', actorId],
    live: (b, signal) => b.getTallyConsole(signal),
    adapt: toConsoleView,
    enabled: !!actorId,
    noRetry: true,
    poll: { ms: 8000, while: (c) => c.queue.length > 0 || c.nightly[0]?.state === 'WAITING_FOR_TALLY' },
  });
/** GET /tally/sister (tally:view): the other book in brief. */
export const useTallySister = (actorId: string) =>
  useSourced<{ company: string; reachable: boolean; companyOpen: boolean; pending: number; needsPerson: number } | null, { company: string; reachable: boolean; companyOpen: boolean; pending: number; needsPerson: number } | null>({
    route: 'GET /tally/sister',
    key: ['tally-sister', actorId],
    live: (b, signal) => b.getTallySister(signal),
    adapt: (s) => s,
    enabled: !!actorId,
    noRetry: true,
  });
/** GET /tally/jobs/:id (tally:view): one job whole. */
export const useTallyJob = (id: string | null, actorId: string) =>
  useSourced<TallyJobDetailView, ApiTallyJob>({
    route: 'GET /tally/jobs/:id',
    key: ['tally-job', id, actorId],
    live: (b, signal) => b.getTallyJob(id!, signal),
    adapt: toJobDetail,
    enabled: !!id && !!actorId,
  });
/** GET /tally/search (tally:view): the latest 50 jobs matching the words. */
export const useTallySearch = (q: string, actorId: string) =>
  useSourced<TallyJobRowView[], ApiTallyJobRow[]>({
    route: 'GET /tally/search',
    key: ['tally-search', q, actorId],
    live: (b, signal) => b.searchTally(q, signal),
    adapt: (rows) => rows.map(toJobRow),
    enabled: !!q.trim() && !!actorId,
    keepPrevious: true,
  });

/** Mutation with error toasts; success handling stays with the caller. */
export function useAction<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>) {
  return useMutation({
    mutationFn: fn,
    // The server's sentence with its Ref (store/toast.ts), for support
    onError: (e: Error) => toast.error(e),
  });
}

// ---------------------------------------------------------------- the godown desk (Stage 3)
// As for billing: each hook reads the API and answers in the screen's shape (api/inventoryViews.ts). The godown's
// writes go through the phone outbox (store/outbox.ts), which sends them to the API.

/** GET /inventory/queue (inventory:pick_view): PENDING and RECHECK cards, each as an order whose lines are its pick lines. */
export const usePickingQueue = () =>
  useSourced<PickingQueue, ApiPickTask[]>({
    route: 'GET /inventory/queue',
    key: ['picking-queue'],
    live: (b, signal) => b.getPickingQueue(signal),
    lookups: true,
    adapt: (rows, lookups) => rows.map((t) => pickTaskToOrderView(t, lookups)),
  });
/** How many orders wait to be picked, for the godown's tab badge: usePickingQueue's read (one cached answer), no names. */
export const usePickingQueueCount = () =>
  useSourced<number, ApiPickTask[]>({ route: 'GET /inventory/queue', key: ['picking-queue'], live: (b, signal) => b.getPickingQueue(signal), adapt: (rows) => rows.length });

/**
 * The order to pick: its picking card (GET /inventory/orders/:orderId), whose lines are the reserved batches the picker
 * verifies.
 */
export const usePickOrder = (orderId: string | undefined) =>
  useSourced<OrderView, ApiPickTask>({
    route: 'GET /inventory/orders/:id',
    key: ['pick-order', orderId],
    live: (b, signal) => b.getPickCard(orderId!, signal),
    lookups: true,
    adapt: (t, lookups) => pickTaskToOrderView(t, lookups),
    enabled: !!orderId,
  });

export const useDamageLogs = () =>
  useSourced<DamageLogList, ApiDamageRow[]>({
    route: 'GET /inventory/damage-log',
    key: ['damage-logs'],
    live: async (b, signal) => (await b.listDamage({}, signal)).items,
    lookups: true,
    adapt: (rows, lookups) => rows.map((d) => toDamageLog(d, lookups)),
  });

export const useInventoryAlerts = () =>
  useSourced<InventoryAlerts, ApiAlerts>({
    route: 'GET /inventory/alerts',
    key: ['inventory-alerts'],
    live: (b, signal) => b.getAlerts(signal),
    adapt: toAlerts,
  });
export const useReturnInspection = (id: string | undefined) =>
  useSourced<ReturnView, ApiReturnInspection>({
    route: 'GET /inventory/returns/:id',
    key: ['return', id],
    live: (b, signal) => b.getReturn(id!, signal),
    adapt: toReturnView,
    enabled: !!id,
  });

/** GET /inventory/stocktake/counts-due: schedules due and counts in progress, the person's own. */
export const useGodownCounts = () =>
  useSourced<GodownCounts, ApiCountsDue>({
    route: 'GET /inventory/stocktake/counts-due',
    key: ['godown-counts'],
    live: (b, signal) => b.getCountsDue(signal),
    // A count or schedule names its person; where the answer has no name, the loaded staff record's
    lookups: ['users'],
    adapt: (c, lookups) => {
      const who = (r: { assignedTo: string; assigneeName?: string | null }) => r.assigneeName ?? lookups.users?.get(r.assignedTo)?.fullName ?? 'another person';
      return { ...c, open: c.open.map((r) => ({ ...r, assigneeName: who(r) })), due: c.due.map((r) => ({ ...r, assigneeName: who(r) })) };
    },
  });
/** How many counts due or open are this person's, for the godown's tab badge: useGodownCounts' read, no names. */
export const useMyCountsCount = (userId: string) =>
  useSourced<number, ApiCountsDue>({
    route: 'GET /inventory/stocktake/counts-due',
    key: ['godown-counts'],
    live: (b, signal) => b.getCountsDue(signal),
    adapt: (c) => [...c.due, ...c.open].filter((r) => r.assignedTo === userId).length,
  });
/** One count sheet (blind for the counter). Each line's id is its batch, which the submit is keyed by. */
export const useCountSheet = (id: string | undefined) =>
  useSourced<CountSheet, ApiCountSheet>({
    route: 'GET /inventory/stocktake/counts/:id',
    key: ['count-sheet', id],
    live: (b, signal) => b.getCount(id!, signal),
    lookups: true,
    adapt: (s, lookups) => ({ ...toCountSheet(s), assigneeName: s.assigneeName ?? lookups.users?.get(s.assignedTo)?.fullName ?? 'another person' }),
    enabled: !!id,
  });

/** GET /fleet/yards (a godown transfer may read it). */
export const useYards = () =>
  useSourced<YardList, ApiYard[]>({
    route: 'GET /fleet/yards',
    key: ['yards'],
    live: async (b, signal) => (await b.listYards(signal)).items,
    // Only parking yards: a driver starts from and parks at one, a transfer is taken from one (staging bays are for loading)
    adapt: (rows) => rows.filter((y) => y.kind === 'PARKING').map(toYard),
  });

/** GET /fleet/transfer-vehicles (inventory:transfer): the vehicles a G2G transfer may go on, a busy one with what it is on. */
export const useTransferVehicles = () =>
  useSourced<TransferVehicle[], ApiTransferVehicle[]>({
    route: 'GET /fleet/transfer-vehicles',
    key: ['transfer-vehicles'],
    live: async (b, signal) => (await b.getTransferVehicles(signal)).vehicles,
    adapt: (rows) => rows.map(toTransferVehicle),
  });

// ---------------------------------------------------------------- the purchase desk (Stage 4)
// Each hook reads procurement-payables-service and turns the answer into the screens' shape (api/procurementViews.ts).
// The godown's receiving screens read the same notes. Writes go through hooks/usePurchaseActions.ts (the godown's
// inspection through the phone outbox).

/** The 3-way check, with the service's own wording of each difference. */
export type BillCheckView = BillCheck & { flagTexts?: string[] };

/** The company's rules the purchase and godown screens apply: the PO approval limit, its state, near-expiry days. */
export const useCompanyRules = () =>
  useSourced<CompanyRules, ApiRules>({
    route: 'GET /compliance/settings',
    key: ['company-rules'],
    live: (b, signal) => b.getRules(signal),
    adapt: toRules,
  });

/** The reorder figures for chosen items (a new PO pre-filled from the reorder list). */
export const useReorderFor = (itemIds: string[]) =>
  useSourced<ReorderList, ApiReorderRow[]>({
    route: 'POST /inventory/reorder-preview',
    key: ['reorder-for', itemIds],
    live: async (b, signal) => (await b.previewReorder(itemIds, signal)).items,
    adapt: (rows) => rows.map(toReorderSuggestion),
    enabled: itemIds.length > 0,
  });

export const useSuppliers = () =>
  useSourced<SupplierList, ApiSupplier[]>({
    route: 'GET /purchase/suppliers',
    key: ['suppliers'],
    live: (b, signal) => b.listSuppliers(signal),
    adapt: (rows) => rows.map(toSupplierView),
  });

export const usePurchaseOrders = (statuses?: PoStatus[]) =>
  useSourced<PoList, ApiPo[]>({
    route: 'GET /purchase/orders',
    key: ['purchase-orders', statuses?.join(',') ?? 'all'],
    live: (b, signal) => b.listPos(statuses, signal),
    lookups: true,
    adapt: (rows, lookups) => rows.map((p) => toPoView(p, lookups)),
  });

export const usePurchaseOrder = (id: string | undefined) =>
  useSourced<PoView, ApiPo>({
    route: 'GET /purchase/orders/:id',
    key: ['purchase-order', id],
    live: (b, signal) => b.getPo(id!, signal),
    lookups: true,
    adapt: (p, lookups) => toPoView(p, lookups),
    enabled: !!id,
  });

export const useReceivingNote = (id: string | undefined) =>
  useSourced<GrnView, ApiGrn>({
    route: 'GET /purchase/receiving/:id',
    key: ['receiving-note', id],
    live: (b, signal) => b.getGrn(id!, signal),
    lookups: true,
    adapt: (g, lookups) => toGrnView(g, lookups),
    enabled: !!id,
  });

/** Every note waiting for inspection in the book, oldest first (each person sees all, works only their own). */
export const useInspectionQueue = () =>
  useSourced<GrnList, ApiGrn[]>({
    route: 'GET /purchase/receiving/inspection-queue',
    key: ['inspection-queue'],
    live: (b, signal) => b.getInspectionQueue(signal),
    lookups: true,
    adapt: (rows, lookups) => rows.map((g) => toGrnView(g, lookups)),
  });
/** How many receiving notes wait for this person's inspection, for the godown's tab badge: useInspectionQueue's read, no names. */
export const useMyInspectionsCount = (userId: string) =>
  useSourced<number, ApiGrn[]>({
    route: 'GET /purchase/receiving/inspection-queue',
    key: ['inspection-queue'],
    live: (b, signal) => b.getInspectionQueue(signal),
    adapt: (rows) => rows.filter((g) => g.assignedTo === userId).length,
  });

export const useIncoming = () =>
  useSourced<IncomingView[], ApiIncoming[]>({
    route: 'GET /purchase/incoming',
    key: ['incoming'],
    live: (b, signal) => b.listIncoming(signal),
    adapt: (rows) => rows.map(toIncomingView),
  });

export const useSupplierBills = () =>
  useSourced<BillList, ApiBill[]>({
    route: 'GET /payables/bills',
    key: ['supplier-bills'],
    live: (b, signal) => b.listBills(signal),
    lookups: true,
    adapt: (rows, lookups) => rows.map((x) => toBillView(x, lookups)),
  });

/** One bill with the payments against it (the list leaves them out). */
export const useSupplierBill = (id: string | undefined) =>
  useSourced<BillView, ApiBill>({
    route: 'GET /payables/bills/:id',
    key: ['supplier-bill', id],
    live: (b, signal) => b.getBill(id!, signal),
    lookups: true,
    adapt: (x, lookups) => toBillView(x, lookups),
    enabled: !!id,
  });

export const useUnbilledGrns = (supplierId: string) =>
  useSourced<UnbilledGrns, ApiUnbilledGrn[]>({
    route: 'GET /purchase/suppliers/:id/unbilled-grns',
    key: ['unbilled-grns', supplierId],
    live: (b, signal) => b.listUnbilledGrns(supplierId, signal),
    adapt: (rows) => rows.map((g) => ({ ...g, inspectedAt: g.inspectedAt ?? null })),
    enabled: !!supplierId,
  });

/** What the chosen receiving notes let the supplier bill: accepted quantities at the PO rate and GST, per PO line. */
export const useExpectedBillLines = (supplierId: string, grnIds: string[]) =>
  useSourced<ExpectedLines, ApiExpectedLine[]>({
    route: 'POST /payables/bills/expected-lines',
    key: ['expected-lines', supplierId, grnIds],
    live: (b, signal) => b.getExpectedLines(supplierId, grnIds, signal),
    adapt: (rows) => rows.map(toExpectedLine),
    enabled: !!supplierId && grnIds.length > 0,
    noRetry: true,
  });

/** The 3-way check of the bill being entered (nothing is saved). Keeps the last answer while a figure changes. */
export const useBillPreview = (body: BillBody | null) =>
  useSourced<BillCheckView, ApiBillCheck>({
    route: 'POST /payables/bills/preview',
    key: ['bill-check', body],
    live: (b, signal) => b.previewBill(body!, signal),
    adapt: toBillCheck,
    enabled: !!body,
    keepPrevious: true,
    noRetry: true,
  });

/**
 * GET /payables/payments/:id: one payment for a `?pay=` link, with the supplier's address for the voucher
 * (a payment names only the supplier; its ledger's first entry carries the supplier). null when this book has no such
 * payment. From an older service (no such route) the payment is found in the register (api/procurement.ts findPayment).
 */
export const useSupplierPayment = (id: string | null | undefined) =>
  useSourced<PaymentList[number] | null, { payment: ApiPayment | null; supplier: ApiSupplier | null }>({
    route: 'GET /payables/payments/:id',
    key: ['supplier-payment', id],
    live: async (b, signal) => {
      const payment = await b.findPayment(id!, signal);
      const supplier = payment ? await b.getSupplierLedgerPage(payment.supplierId, { page: 1, limit: 1 }, signal).then((l) => l.supplier).catch(() => null) : null;
      return { payment, supplier };
    },
    lookups: true,
    adapt: ({ payment, supplier }, lookups) => (payment ? toPaymentView(payment, { ...lookups, suppliers: new Map(supplier ? [[supplier.id, supplier] as const] : []) }) : null),
    enabled: !!id,
  });

const staffAsUser = (r: StaffRow): User => ({ id: r.id, username: r.username, fullName: r.fullName, roles: r.roles as UserRole[], phone: r.phone ?? '' });

/**
 * The active staff of this book, from the staff list (GET /staff/users: purchase and the supervisor may read it). None
 * until a book is open.
 */
export function useStaffDirectory(enabled = true): User[] {
  const { company, held } = useBook();
  const { data: staff } = useQuery({
    queryKey: [LIVE, company, 'staff-directory'],
    queryFn: async ({ signal }) => (await loadBilling()).staffApi.list({ isActive: true, limit: 100, sortBy: 'name', sortOrder: 'asc' }, signal),
    enabled: enabled && !!company && allows(held, ROUTES['GET /staff/users'].anyOf),
    staleTime: 5 * 60_000,
  });
  return useMemo(() => (company ? (staff?.items ?? []).filter((r) => r.isActive && r.companies.includes(company)).map(staffAsUser) : []), [company, staff]);
}

/**
 * Who may be given work that needs one of `codes` by name (the wildcard does not count): GET /staff/users?holds=<code>
 *, the active people of this book whose roles grant the code itself, one read per code. A service older
 * than that does not know `holds` (400): then every active person of this book is offered, as before, and the service
 * refuses anyone else with its own sentence.
 */
export function useStaffHolding(codes: readonly Permission[]): User[] {
  const { company, held } = useBook();
  const { data: holders } = useQuery({
    queryKey: [LIVE, company, 'staff-directory', 'holds', codes.join(',')],
    queryFn: async ({ signal }) => {
      const b = await loadBilling();
      return b.mergeHolders(await Promise.all(codes.map((c) => b.crewApi.holding(c, signal))));
    },
    enabled: codes.length > 0 && !!company && allows(held, ROUTES['GET /staff/users'].anyOf),
    staleTime: 5 * 60_000,
  });
  // Only an older service (null) falls back to the whole directory
  const everyone = useStaffDirectory(holders === null);
  return useMemo(() => {
    if (holders === null) return everyone;
    return company ? (holders ?? []).filter((r) => r.isActive && r.companies.includes(company)).map(staffAsUser) : [];
  }, [holders, everyone, company]);
}

/** The people an inspection may be given to (purchase:grn_inward by name, in this book; the service checks). */
export const useInspectors = (): User[] => useStaffHolding(DESK_BY_NAME.goodsInspector);

// ---------------------------------------------------------------- dispatch, the security gate, the driver and the fleet (Stage 5)
// Each hook reads logistics-dispatch-service and answers in the screens' shape (api/logisticsViews.ts, typed against
// those shapes). The gate's and the driver's changes go through the phone outbox (store/outbox.ts); billing's trip
// creation and release through hooks/useLogisticsActions.ts.

/** Orders ready for a truck: verified by the godown, or invoiced and brought back. Rows already on a loading truck are left out. */
export const useDispatchStaging = () =>
  useSourced<DispatchStaging, ApiStagingRow[]>({
    route: 'GET /dispatch/staging',
    key: ['dispatch-staging'],
    live: (b, signal) => b.getDispatchStaging(signal),
    lookups: true,
    adapt: (rows, lookups) => rows.filter((r) => !r.assignedTrip).map((r) => stagingToOrderView(r, lookups)),
  });

export const useCounterPickups = () =>
  useSourced<DispatchStaging, ApiStagingRow[]>({
    route: 'GET /dispatch/counter-pickups',
    key: ['counter-pickups'],
    live: (b, signal) => b.getCounterPickups(signal),
    lookups: true,
    adapt: (rows, lookups) => rows.map((r) => stagingToOrderView(r, lookups)),
  });

/** The trips on the board: every open one, and the last closed ones, each with its stops. */
export const useTrips = () =>
  useSourced<TripList, ApiTripDetail[]>({
    route: 'GET /dispatch/trips',
    key: ['trips'],
    live: (b, signal) => b.getTrips(signal),
    lookups: true,
    adapt: (rows, lookups) => rows.map((t) => toTripView(t, lookups)),
  });

export const useTrip = (id: string | undefined) =>
  useSourced<TripView, ApiTripDetail>({
    route: 'GET /dispatch/trips/:id',
    key: ['trip', id],
    live: (b, signal) => b.getTrip(id!, signal),
    lookups: true,
    adapt: (t, lookups) => toTripView(t, lookups),
    enabled: !!id,
  });

/** The gate's queue: trips loading or load-checked, each read whole for its checklist. */
export const useLoadingTrips = () =>
  useSourced<TripList, ApiTripDetail[]>({
    route: 'GET /security/loading-trips',
    key: ['loading-trips'],
    live: (b, signal) => b.getLoadingTrips(signal),
    lookups: true,
    adapt: (rows, lookups) => rows.map((t) => toTripView(t, lookups)),
  });

/** The signed-in driver's own trips: the open ones and the last closed one, as run sheets. */
export const useDriverTrips = (driverId: string) =>
  useSourced<TripList, ApiTripDetail[]>({
    route: 'GET /driver/trips',
    key: ['driver-trips', driverId],
    live: (b, signal) => b.getDriverTrips(signal),
    lookups: true,
    adapt: (rows, lookups) => rows.map((t) => toTripView(t, lookups)),
  });

/** Vehicles, drivers and this book's collectors (the dispatch board, the transfer form, the handover). */
export function useFleet() {
  const company = useSession((s) => s.activeCompany) ?? '';
  return useSourced<DispatchFleetView, ApiDispatchFleet>({
    route: 'GET /dispatch/fleet',
    key: ['fleet'],
    live: (b, signal) => b.getDispatchFleet(signal),
    lookups: true,
    adapt: (f, lookups) => toDispatchFleet(f, company, lookups),
  });
}

export const useFleetBoard = () =>
  useSourced<FleetBoardView, ApiFleetBoard>({
    route: 'GET /fleet/board',
    key: ['fleet-board'],
    live: (b, signal) => b.getFleetBoard(signal),
    adapt: toFleetBoard,
  });

/** A vehicle's journeys and yard corrections, newest first. */
export const useVehicleHistory = (vehicleId: string | null) =>
  useSourced<VehicleHistory, { vehicle: ApiBoardVehicle; rows: ApiLocationRow[] }>({
    route: 'GET /fleet/vehicles/:id/locations',
    key: ['vehicle-history', vehicleId],
    live: (b, signal) => b.getVehicleLocations(vehicleId!, signal),
    adapt: (h) => ({ vehicle: toBoardVehicle(h.vehicle), rows: h.rows.map(toLocationRow) }),
    enabled: !!vehicleId,
  });

// ---------------------------------------------------------------- the supervisor desk (Stage 6)
// Each hook reads the service that owns the data and answers in the screens' shape (api/adminViews.ts, typed
// against those shapes). Writes go through hooks/useAdminActions.ts.

/** Every rule the screens apply (the company's settings and billing's price rules), for this book. */
export const useSettings = () =>
  useSourced<Settings, AllSettings>({
    route: 'GET /compliance/settings',
    key: ['settings'],
    live: (b, signal) => b.getAllSettings(signal),
    adapt: toSettings,
  });

/** Credit holds waiting for the supervisor, oldest first (each card reads its order for the lines). */
export const useCreditOverrides = () =>
  useSourced<CreditHoldRow[], ApiCreditOverride[]>({
    route: 'GET /orders/credit-overrides',
    key: ['credit-overrides'],
    live: (b, signal) => b.listCreditOverrides(signal),
    adapt: (rows) => rows.map(toCreditHoldRow),
  });

/** An order's prices checked now, with cost and margin (pricing:cost_view: the route itself needs it). */
export const usePriceReview = (orderId: string, actorId: string) =>
  useSourced<PriceReviewView, ApiPriceReview>({
    route: 'GET /orders/:id/price-review',
    key: ['price-review', orderId, actorId],
    live: (b, signal) => b.getPriceReview(orderId, signal),
    adapt: toPriceReview,
    noRetry: true,
  });

/** Schedules, recent counts (the waiting ones with their variance lines) and the product groups. */
export const useStockTake = () =>
  useSourced<StockTakeView, ApiStockTake>({
    route: 'GET /inventory/stocktake/overview',
    key: ['stock-take'],
    live: (b, signal) => b.getStockTake(signal),
    lookups: true,
    adapt: (t, lookups) => toStockTake(t, lookups),
  });

/** This book's godowns, inactive ones too, with what keeps each from being deactivated or moved. */
export function useManageGodowns() {
  const book = useSession((s) => s.activeCompany);
  const { data: companies } = useCompanies();
  // The open book as the screen names it (a godown moves to the sister book): asked only for a book it knows
  const code: CompanyCode | null = book === 'CTL' || book === 'FS' ? book : null;
  const name = companies?.find((c) => c.code === code)?.name ?? code ?? '';
  return useSourced<ManageGodownsView, ApiAdminGodown[]>({
    route: 'GET /inventory/godowns',
    key: ['manage-godowns'],
    live: (b, signal) => b.listAdminGodowns(signal),
    adapt: (rows) => toManageGodowns(rows, { code: code ?? 'CTL', name }),
    enabled: code !== null,
  });
}

/** Collection owners (the Tally groups that chase dues) with their totals, and the customers with none. */
export const useOwners = () =>
  useSourced<OwnersView, ApiOwners>({
    route: 'GET /owners',
    key: ['owners'],
    live: (b, signal) => b.listOwners(signal),
    // No directories: the answer names each owner, and the screens show the name and id alone (owner filters, the
    // customer's owner, reports, the owners screen); this read loaded every customer, item and person for them
    adapt: (o) => toOwners(o),
  });

export const usePriceHistory = (itemId: string | null) =>
  useSourced<PriceHistoryView, ApiPriceHistory>({
    route: 'GET /inventory/price-lists/:itemId/history',
    key: ['price-history', itemId],
    live: (b, signal) => b.getPriceHistory(itemId!, signal),
    lookups: true,
    adapt: (h, lookups) => toPriceHistory(h, lookups),
    enabled: !!itemId,
  });
