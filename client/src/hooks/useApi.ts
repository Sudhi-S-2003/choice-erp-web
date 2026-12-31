import { keepPreviousData, useMutation, useQueries, useQuery, useQueryClient, type QueryKey, type UseQueryResult } from '@tanstack/react-query';
import { searchCustomers, searchItems } from '../api/masters';
import { isApiError } from '../api/errors';
import { pollWhile, retryRead, type Poll } from './readPolicy';
import { useReadMeta } from './readScope';
import { useCallback, useMemo, useRef } from 'react';
import {
  toAuditEvent,
  toCounterDay,
  toCreditableInvoice,
  toCreditAssessment,
  toCreditNotePreview,
  toCreditNoteView,
  toMyCash,
  toOfficeCash,
  toOrderView,
  toOverview,
  toPriceCheck,
  type OrderLookups,
} from '../api/billingViews';
import { toOrderInvoices } from '../api/invoiceParts';
import type { liveMasters, NumberingRow } from '../api/masterViews';
import type { ApiAuditEntry, ApiOrderDetail, ApiOverview, ApiPriceCheck, PricePreviewBody } from '../api/orders';
import type { ApiCounterDay, ApiCreditableInvoice, ApiCreditableInvoiceRow, ApiCreditNote, ApiCreditNotePreview, ApiCustomerCreditCheck, ApiMyCash, ApiOfficeCash, CreditNoteBody } from '../api/receivables';
import type { ApiCountSheet, ApiCountsDue, CountSheetFilter, ApiPickTask, ApiReturnInspection, ApiTransferVehicle, ApiYard, PickingQueueQuery } from '../api/inventory';
import { pickTaskToOrderView, toCountSheet, toReturnView, toTransferVehicle, toYard, type TransferVehicle } from '../api/inventoryViews';
import type { ApiBill, ApiBillCheck, ApiExpectedLine, ApiGrn, ApiPayment, ApiPo, ApiReorderRow, ApiRules, ApiSupplier, ApiUnbilledGrn, BillBody } from '../api/procurement';
import { toBillCheck, toBillView, toExpectedLine, toGrnView, toPaymentView, toPoView, toReorderSuggestion, toRules, type CompanyRules } from '../api/procurementViews';
import type { CrewBoardView, CrewOrderLines, DutyHandover, HandoverQuery, MyHandover } from '../api/staff';
import type { ApiCreditOverride, ApiPriceReview, ApiStockTake, CreditOverridePageQuery } from '../api/approvals';
import type { ApiAllowanceLeft } from '../api/creditAllowances';
import type { AllSettings, ApiAdminGodown, ApiGstStatus, ApiPriceHistory } from '../api/settings';
import { toCreditHoldRow, toManageGodowns, toPriceHistory, toPriceReview, toSettings, toStockTake, type CreditHoldRow, type ManageGodownsView, type PriceHistoryView, type PriceReviewView, type StockTakeView } from '../api/adminViews';
import type { ApiBoardVehicle, ApiDispatchFleet, ApiFleetBoard, ApiLocationRow, ApiOverrideOptions, ApiStagingRow, ApiTripBoard, ApiTripDetail, OverrideOptionsQuery } from '../api/logistics';
import { stagingToOrderView, toBoardVehicle, toDispatchFleet, toFleetBoard, toLocationRow, toOverrideOptions, toTripBoard, toTripView, type DispatchFleetView, type FleetBoardView, type OverrideOptionsView, type TripBoardList } from '../api/logisticsViews';
import type { CreditAssessment } from '../domain/credit';
import { allows } from '../auth/can';
import { ROUTES, type RouteKey } from '../auth/routes.generated';
import { useSession } from '../auth/session';
import { companyName } from '../real/companies';
import { NAME_ROUTE, namesFor, useNamesById } from './useNames';
import type { DashboardPeriod } from '../domain/dashboard';
import { allNumbered } from '../domain/orderInvoices';
import type { CustomerView, ItemView, OrderView, TripView } from '../domain/views';
import type {
  CreditableInvoices,
  DeskOverview,
  DispatchStaging,
  ExpectedLines,
  OrderAudit,
  PaymentList,
  ReorderList,
  TripList,
  UnbilledGrns,
  YardList,
} from '../domain/answers';
import type { CounterDay, MyCash } from '../domain/counter';
import type { CreditNotePreview, CreditNoteView, InvoiceForCredit, ReturnView } from '../domain/creditNotes';
import type { OfficeCashOverview } from '../domain/officeCash';
import type { BillCheck, BillView } from '../domain/payables';
import type { BillCostQuestion } from '../domain/costRule';
import type { GrnView, PoView } from '../domain/purchase';
import type { CountSheet, GodownCounts } from '../domain/stocktake';
import type { VehicleHistory } from '../domain/yards';
import { toast } from '../store/toast';
import type { ApiDashboard, ApiReportMeta } from '../api/analytics';
import { toDashboardView, toReportMeta, type DashboardView, type ReportMetaView } from '../api/analyticsViews';
import type { MarginBy, PriceCheck } from '../domain/pricing';
import type { ScanOverrides } from '../domain/scan';
import type { ApiNotYet, ApiTallyChip, ApiTallyConsole, ApiTallyJob } from '../api/tally';
import { toConsoleView, toJobDetail, type TallyConsoleView, type TallyJobDetailView } from '../api/tallyViews';
import type { TallyChipView } from '../domain/tally';
import type { AnalyseBody, ApiAnalysis, ApiDeskType, ApiDocument, ApiDocumentRow, ApiDocumentStatus, ScanDates } from '../api/scan';
import { OPEN_STATUSES, toScanDetail, toScanRow, type ScanDetailView, type ScanRowView } from '../api/scanViews';
import type { PriceCheckInput } from '../domain/pricing';
import type { Company, CompanyCode, Godown, ScanKind, Settings, TallyJobKind, User } from '../types';
// Stage 9: the supervisor's lists, World Market links, opening balances and item movements
import type { ApiItemMovements } from '../api/inventory';
import type { ApiOpeningStatus } from '../api/opening';
import type { ApiCashLists } from '../api/settings';
import { hasNumber, isInvoiced } from '../lib/docNo';

// ---------------------------------------------------------------- master data
// Each hook asks for the open book (the session's active company) only when the person holds the route's permission (an
// empty list, never a refusal, for those who do not: GET /compliance/numbering is the supervisor's alone,
// GET /compliance/companies needs admin:settings:view), with a key of its own per book, and answers in the shapes the
// screens read (api/masterViews.ts).

/** The first part of every live query's key ([LIVE, book, name, ...]): a write refreshes the names of its scopes (hooks/liveCache.ts). */
export const LIVE = 'live';
type LiveMasters = typeof liveMasters;

/** The master calls load the first time a desk reads one (a chunk of their own). */
const loadLive = () => import('../api/masterViews').then((m) => m.liveMasters);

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
  retry: retryRead,
  networkMode: 'online' as const,
});

/** `enabled` false: the hook only watches the cache and asks nothing. */
function useMaster<T>(route: RouteKey, key: QueryKey, live: (m: LiveMasters, signal: AbortSignal) => Promise<T>, enabled = true) {
  const { company, held } = useBook();
  const meta = useReadMeta();
  return useQuery<T>({ ...masterQuery({ route, key, live }, company), meta, enabled: enabled && !!company && allows(held, ROUTES[route].anyOf) });
}

// The small book lists a read's answer is joined against (godowns, the company), defined once for the hooks and the loader.
// Customers, items and people are never read whole to label rows: they are read by id (./useNames.ts, 0.2.0 step 2a-2).
const GODOWNS_READ: MasterRead<Godown[]> = { route: 'GET /inventory/godowns', key: ['godowns'], live: (m, signal) => m.godowns(signal) };
const COMPANIES_READ: MasterRead<Company[]> = { route: 'GET /compliance/companies', key: ['companies'], live: (m, signal) => m.companies(signal) };
const useRead = <T>(read: MasterRead<T>, enabled = true) => useMaster<T>(read.route, read.key, read.live, enabled);

/** GET /customers/:id (customer:read): one customer, for a screen that shows a few by id instead of the whole directory. */
export function useCustomer(id: string | null | undefined) {
  const { company, held } = useBook();
  return useQuery<CustomerView>({
    queryKey: [LIVE, company, 'customer', id],
    queryFn: async ({ signal }) => (await loadLive()).customer(id!, signal),
    enabled: !!id && !!company && allows(held, ROUTES['GET /customers/:id'].anyOf),
    staleTime: 30_000,
    retry: retryRead,
    networkMode: 'online',
  });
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
    retry: retryRead,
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
    retry: retryRead,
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
    retry: retryRead,
    networkMode: 'online',
  });
}

export interface ItemPickerFilter {
  /** Dormant items stay out unless asked for (the server's default). */
  showDormant?: boolean;
  /** 0.1.0 (A8): the order's godown, for each item's near-expiry badge (earliestExpiry, earliestDaysLeft) there. */
  godownId?: string;
}

/** GET /inventory/items?search=&showDormant=: the first PICKER_PAGE matches, as ItemView (stock and prices). */
export function useItemPicker(text: string, filter: ItemPickerFilter = {}, enabled = true) {
  const { company, held } = useBook();
  return useQuery({
    queryKey: [LIVE, company, 'item-picker', text.trim(), !!filter.showDormant, filter.godownId ?? ''],
    queryFn: async ({ signal }) => (await loadLive()).itemPicker(text, filter, signal),
    enabled: enabled && !!company && allows(held, ROUTES['GET /inventory/items'].anyOf),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    retry: retryRead,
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
      retry: retryRead,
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
 * null when the service answers 404 (a book with no profile, or the service not yet released with the route). Kept for
 * SELLER_BLOCK_FRESH_MS (0.2.0 C2; until then the whole session): no refetch on a new screen or after a desk write, and a
 * failure is not asked again on each screen. An admin write asks again (useAdminActions); since 0.2.0 D2-48 no printed
 * document reads it (the PDFs carry the seller block the owner service reads).
 */
export const SELLER_BLOCK_FRESH_MS = 10 * 60_000;
const currentCompanyQuery = (company: string | null) => ({
  queryKey: [OPEN_BOOK_PROFILE, company] as QueryKey,
  queryFn: async ({ signal }: { signal: AbortSignal }) => (await loadLive()).currentCompany(signal),
  staleTime: SELLER_BLOCK_FRESH_MS,
  retry: retryRead,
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
/** Whether an order from several godowns takes an invoice for each in the open book; false until it is known. */
export const useInvoicePerGodown = (): boolean => useCurrentCompany().data?.invoicePerGodown === true;
/** GET /compliance/numbering (admin:numbering:manage): this book's series. Order entry shows its prefix only when it is there. */
export const useNumbering = () => useMaster<NumberingRow[]>('GET /compliance/numbering', ['numbering'], (m, signal) => m.numbering(signal));

// ---------------------------------------------------------------- the billing desk (Stage 2)
// Each hook reads the API's answer and turns it into the shape the screen reads (api/billingViews.ts), joining the
// customers, items and people it names, read by id (./useNames.ts), and the book's godowns. It asks only when the person holds the route's
// permission. Writes go through hooks/useBillingActions.ts.

/** The desk calls load the first time a desk needs one (a chunk of their own). */
const loadBilling = () => import('../api/billingLive');
type LiveBilling = Awaited<ReturnType<typeof loadBilling>>;

const byId = <T extends { id: string }>(rows: readonly T[] | undefined) => new Map((rows ?? []).map((r) => [r.id, r] as const));

/** No directories: what a read that names nothing gets, the same object every time (so nothing is adapted again). */
const NO_LOOKUPS: OrderLookups = Object.freeze({});

/**
 * The open book's seller block for the sheets on screen: the profile; without it (loading, 404, failed) the settings list for
 * those who may read it, else the book's name alone, and the sheet says the PDF carries the rest.
 */
const companyOf = (book: string | null, profile: Company | null | undefined, companies: Company[] | undefined): Company | null =>
  (profile?.code === book ? profile : null) ?? companies?.find((c) => c.code === book) ?? (book ? bookOnly(book) : null);

/** The directories a read can join against; `lookups: ['items']` reads that one alone. */
export type LookupKind = 'customers' | 'godowns' | 'items' | 'users' | 'company';
const wantsKind = (enabled: boolean | readonly LookupKind[], kind: LookupKind) => enabled === true || (Array.isArray(enabled) && enabled.includes(kind));

/**
 * The small lists a read joins against whole: the book's godowns (a handful, read once) and its seller block. Customers, items and
 * people are never loaded whole (0.2.0 B2): they are read by id for the rows on screen (useLookupsFor, useSourced; hooks/useNames.ts).
 */
function useBookLookups(enabled: boolean | readonly LookupKind[]): Pick<OrderLookups, 'godowns' | 'company'> {
  const { data: godowns } = useGodowns(wantsKind(enabled, 'godowns'));
  const book = useSession((s) => s.activeCompany);
  const profileQuery = useCurrentCompany(wantsKind(enabled, 'company'));
  const profile = profileQuery.data;
  // The settings list only stands in for a profile that did not come: asked once the profile's read has ended (answered,
  // failed, or not asked at all), and only without a match
  const profileSettled = profileQuery.status !== 'pending' || profileQuery.fetchStatus === 'idle';
  const { data: companies } = useCompanies(wantsKind(enabled, 'company') && profileSettled && profile?.code !== book);
  return useMemo(() => ({ godowns: byId(godowns), company: companyOf(book, profile, companies) }), [godowns, book, profile, companies]);
}

/** The ids of each kind a screen's rows name. */
export interface NamedIds {
  customers?: readonly string[];
  items?: readonly string[];
  users?: readonly string[];
}
const NO_IDS: Required<NamedIds> = Object.freeze({ customers: [], items: [], users: [] });

/**
 * What a screen's rows are joined against, read for those rows only: the customers, items and people they name, by id (batched,
 * cached by record: hooks/useNames.ts), and the book's godowns and seller block. `kinds` false reads nothing (NO_LOOKUPS).
 */
export function useLookupsFor(ids: NamedIds, kinds: boolean | readonly LookupKind[] = true): OrderLookups {
  const book = useBookLookups(kinds);
  const customers = useNamesById('customers', ids.customers ?? NO_IDS.customers, wantsKind(kinds, 'customers'));
  const items = useNamesById('items', ids.items ?? NO_IDS.items, wantsKind(kinds, 'items'));
  const users = useNamesById('users', ids.users ?? NO_IDS.users, wantsKind(kinds, 'users'));
  const lookups = useMemo(() => ({ ...book, customers, items, users }), [book, customers, items, users]);
  return kinds === false || (Array.isArray(kinds) && kinds.length === 0) ? NO_LOOKUPS : lookups;
}

/** A Map that answers nothing and remembers every id it was asked for: the first pass of an adapter, to learn what it names. */
class Asked<V> extends Map<string, V> {
  constructor(private readonly seen: Set<string>) {
    super();
  }
  override get(key: string): V | undefined {
    this.seen.add(key);
    return undefined;
  }
  override has(key: string): boolean {
    this.seen.add(key);
    return false;
  }
}

/**
 * The ids an adapter names, learnt by running it once over the answer with lookups that know nothing and note what is asked. An
 * adapter written against the old directories reads them by id (`lookups.items?.get(l.itemId)`), so every name it would show
 * is found without a list of ids kept by hand beside each of the reads. An adapter that throws on the empty pass names nothing.
 */
export function namedIdsOf<R>(raw: R, adapt: (raw: R, lookups: OrderLookups) => unknown, base: Pick<OrderLookups, 'godowns' | 'company'> = {}): Required<NamedIds> {
  const customers = new Set<string>();
  const items = new Set<string>();
  const users = new Set<string>();
  try {
    adapt(raw, { ...base, customers: new Asked<CustomerView>(customers), items: new Asked<ItemView>(items), users: new Asked<User>(users) });
  } catch {
    // the real pass reports what is wrong with the answer
  }
  return { customers: [...customers], items: [...items], users: [...users] };
}

/**
 * The same for a write's answer, outside render: learns the ids the adapter names, reads them by id (from the cache when fresh,
 * else batched), and adapts with them. A screen that can write no longer loads a directory to name what the write answered. A
 * kind that fails leaves its names as the answer gives them; the write itself is never undone by it.
 */
/** Adapts a write's answer with the names it shows, read by id (useLookupsLoader). */
export type NamedLoader = <R, T>(raw: R, adapt: (raw: R, lookups: OrderLookups) => T) => Promise<T>;

export function useLookupsLoader(): NamedLoader {
  const qc = useQueryClient();
  const { company, held } = useBook();
  return useCallback(
    async <R, T>(raw: R, adapt: (raw: R, lookups: OrderLookups) => T): Promise<T> => {
      if (!company) return adapt(raw, NO_LOOKUPS);
      const may = (route: RouteKey) => allows(held, ROUTES[route].anyOf);
      const read = <V,>(r: MasterRead<V>): Promise<V | undefined> => (may(r.route) ? qc.ensureQueryData<V>(masterQuery(r, company)).catch(() => undefined) : Promise.resolve(undefined));
      const [godowns, profile] = await Promise.all([
        read(GODOWNS_READ),
        may('GET /compliance/companies/current') ? qc.ensureQueryData<Company | null>(currentCompanyQuery(company)).catch(() => null) : Promise.resolve(null),
      ]);
      const companies = profile?.code === company ? undefined : await read(COMPANIES_READ);
      const base = { godowns: byId(godowns), company: companyOf(company, profile, companies) };
      const ids = namedIdsOf(raw, adapt, base);
      const [customers, items, users] = await Promise.all([
        namesFor(qc, 'customers', company, ids.customers, may(NAME_ROUTE.customers)),
        namesFor(qc, 'items', company, ids.items, may(NAME_ROUTE.items)),
        namesFor(qc, 'users', company, ids.users, may(NAME_ROUTE.users)),
      ]);
      return adapt(raw, { ...base, customers, items, users });
    },
    [qc, company, held],
  );
}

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
  /** Ask again while the last answer says work is still moving on the server, slower the longer it takes (./readPolicy.ts). */
  poll?: Poll<R>;
}

/** One read of the open book: asked only with a company and the route's permission, keyed `[LIVE, company, ...key]`. */
export function useSourced<T, R>(o: Sourced<T, R>): UseQueryResult<T, Error> {
  const { company, held } = useBook();
  const asked = (o.enabled ?? true) && !!company && allows(held, ROUTES[o.route].anyOf);
  const poll = o.poll;
  const meta = useReadMeta();
  // The cache holds the raw answer (R); a generic R cannot be shown not to be a function, which placeholderData needs
  const query = useQuery<unknown, Error>({
    queryKey: [LIVE, company, ...o.key],
    queryFn: async ({ signal }) => o.live(await loadBilling(), signal),
    enabled: asked,
    ...(o.keepPrevious && { placeholderData: (prev: unknown) => prev }),
    staleTime: 30_000,
    retry: o.noRetry ? false : retryRead,
    networkMode: 'online',
    meta,
    ...(poll && { refetchInterval: pollWhile(poll) }),
  });
  // Read through a ref: an adapter written inline is a new function each render, and must not make new data each render
  const adaptRef = useRef(o.adapt as (raw: R, lookups: OrderLookups) => T);
  adaptRef.current = o.adapt as (raw: R, lookups: OrderLookups) => T;
  const raw = query.data;
  // The names only for an adapter that shows them, while the read is asked or its answer is on screen; else a constant, so
  // they never re-adapt the answer. Which customers, items and people: the ones this answer names (namedIdsOf), read by id
  const kinds = o.lookups && (asked || raw !== undefined) ? o.lookups : false;
  const kindsKey = Array.isArray(kinds) ? kinds.join(',') : String(kinds);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const ids = useMemo(() => (raw !== undefined && kinds !== false ? namedIdsOf(raw as R, adaptRef.current) : NO_IDS), [raw, kindsKey]);
  const lookups = useLookupsFor(ids, kinds);
  const data = useMemo(() => (raw !== undefined ? adaptRef.current(raw as R, lookups) : undefined), [raw, lookups]);
  return { ...query, data } as UseQueryResult<T, Error>;
}

/**
 * GET /orders/:id (order:read): the full order with its lines and receipts. `untilNumbered` (0.2.0 step 4-5, the counter
 * sale's invoice): while the order is invoiced and Tally's number has not come, it is read again every 5 seconds (slower in a long wait), and no
 * more once the number is there; the read stays the one cached `['order', id]` that the order's writes invalidate.
 */
export const useOrder = (id: string | undefined, opts: { untilNumbered?: boolean } = {}) =>
  useSourced<OrderView, ApiOrderDetail>({
    route: 'GET /orders/:id',
    key: ['order', id],
    live: (b, signal) => b.getOrder(id!, signal),
    lookups: true,
    adapt: adaptOrder,
    enabled: !!id,
    ...(opts.untilNumbered && { poll: { ms: 5000, while: waitsForNumber } }),
  });
/** An invoiced order with a number still to come from Tally (any of its invoices', when it has one per godown), or a receipt on it with one. */
const waitsForNumber = (o: ApiOrderDetail): boolean => (isInvoiced(o) && !allNumbered({ invoiceNo: o.invoiceNo, ...toOrderInvoices(o.invoices) })) || o.receipts.some((r) => !hasNumber(r.receiptNo));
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


/**
 * GET /customers/:id/credit-check (customer:read or order:create): the customer's standing with this order added, as the
 * API assesses it. A cash or UPI order never adds to what the customer owes, so it is asked with no amount.
 */
export const useCreditCheck = (customerId: string | null | undefined, orderAmount: number, onCredit: boolean) => {
  const amount = onCredit ? Math.max(0, Math.round(orderAmount * 100) / 100) : 0;
  return useSourced<CreditAssessment, ApiCustomerCreditCheck>({
    route: 'GET /customers/:id/credit-check',
    key: ['credit-check', customerId, amount, onCredit],
    live: (b, signal) => b.checkCredit(customerId!, amount, signal),
    adapt: onCredit ? adaptCreditOnAccount : adaptCreditPaidNow,
    enabled: !!customerId,
    keepPrevious: true,
  });
};
/**
 * GET /orders/credit-allowances/left?customerId= (order:create; release 0.1.0, S2): what the customer's supervisor's
 * allowance has left today. `allowance` is null when none runs today (or the customer has no credit facility): show nothing.
 */
export const useAllowanceLeft = (customerId: string | null | undefined) =>
  useSourced<ApiAllowanceLeft, ApiAllowanceLeft>({
    route: 'GET /orders/credit-allowances/left',
    key: ['credit-allowance-left', customerId],
    live: (b, signal) => b.getAllowanceLeft(customerId!, signal),
    adapt: (r) => r,
    enabled: !!customerId,
  });

const adaptCreditOnAccount = (c: ApiCustomerCreditCheck) => toCreditAssessment(c, true);
const adaptCreditPaidNow = (c: ApiCustomerCreditCheck) => toCreditAssessment(c, false);

/**
 * The price check as the API takes it: its level codes; each line with its godown (0.1.0 A6, so the guard walks the same
 * godown as the order) and its batch choice and shelf note (A7), each only when it has one.
 */
export const pricePreviewBody = (input: PriceCheckInput): PricePreviewBody => ({
  customerId: input.customerId,
  ...(input.orderId ? { orderId: input.orderId } : {}),
  priceLevel: input.priceLevel,
  extraCharges: input.extraCharges,
  discountAmount: input.discountAmount,
  discountReason: input.discountReason ?? null,
  discountNote: input.discountNote ?? null,
  // The Ship to's state and the tick (0.2.0 D2-52), only when the form has a state: the tax splits as the order will
  ...(input.shipToStateCode ? { shipToStateCode: input.shipToStateCode, thirdPartyDelivery: !!input.thirdPartyDelivery } : {}),
  items: input.items.map((l) => ({
    lineId: l.lineId,
    itemId: l.itemId,
    ...(l.godownId ? { godownId: l.godownId } : {}),
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    rateReason: l.rateReason ?? null,
    rateNote: l.rateNote ?? null,
    ...(l.chosenBatchId ? { chosenBatchId: l.chosenBatchId, shelfNote: l.shelfNote?.trim() || null } : {}),
  })),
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
  useSourced<CreditableInvoices, ApiCreditableInvoiceRow[]>({
    route: 'GET /receivables/credit-notes/invoices',
    key: ['creditable-invoices', search],
    live: async (b, signal) => (await b.listCreditableInvoices(search, signal)).items,
    lookups: true,
    adapt: (rows, lookups) => rows.map((i) => toCreditableInvoice(i, lookups)),
    keepPrevious: true,
  });
/** GET /receivables/credit-notes/invoices/:orderId (A8): one invoice to raise a note against, with what is left on each line. */
export const useInvoiceForCredit = (orderId: string | null) =>
  useSourced<InvoiceForCredit | null, ApiCreditableInvoice>({
    route: 'GET /receivables/credit-notes/invoices/:orderId',
    key: ['invoice-for-credit', orderId],
    live: (b, signal) => b.getCreditableInvoice(orderId!, signal),
    lookups: true,
    adapt: (i, lookups) => toCreditableInvoice(i, lookups),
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

/** GET /staff/crew-board/orders/:id/lines (staff:crew_view): one order's lines, read only once the board opens that order (0.2.0 A5). */
export const useCrewOrderLines = (orderId: string | null) =>
  useSourced<CrewOrderLines, CrewOrderLines>({
    route: 'GET /staff/crew-board/orders/:id/lines',
    key: ['crew-board', 'lines', orderId],
    live: (b, signal) => b.crewApi.crewBoardOrderLines(orderId!, signal),
    adapt: (lines) => lines,
    enabled: !!orderId,
  });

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
/** GET /inventory/items/:id/movements (inventory:stock_read): what changed the item's physical stock, one page, newest first. */
export const useItemMovements = (itemId: string | null, godownId: string | null, page: number, limit: number, range: { from: string; to: string } = { from: '', to: '' }) =>
  useSourced<ApiItemMovements, ApiItemMovements>({
    route: 'GET /inventory/items/:id/movements',
    key: ['item-movements', itemId, godownId, range.from, range.to, page, limit],
    live: (b, signal) => b.getItemMovements(itemId!, godownId, page, limit, signal, range),
    adapt: (m) => m,
    enabled: !!itemId,
    keepPrevious: true,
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
  /** Page 1's count; null on a page read by cursor. */
  total: number | null;
  capped: boolean;
  nextCursor: string | null;
}

/**
 * GET /documents (document:scan_view): one page of the desk's documents under a filter, newest first (Stage 8), by cursor
 * (0.2.0 step 2a-2: page 1 sends neither a page nor a cursor, a later page its cursor only; the service picks the order).
 */
export const useScans = (kind: ScanKind, filter: ScanFilter, q: { cursor?: string; limit: number }, dates: ScanDates = {}) =>
  useSourced<ScanPage<ScanRowView>, ScanPage<ApiDocumentRow>>({
    route: 'GET /documents',
    key: ['scans', kind, filter, q.cursor ?? '', q.limit, `${dates.from ?? ''}~${dates.to ?? ''}|${dates.invoiceFrom ?? ''}~${dates.invoiceTo ?? ''}`],
    live: (b, signal) => b.listDocuments(deskType(kind), SCAN_FILTER_STATUSES[filter], { cursor: q.cursor, limit: q.limit }, signal, dates),
    adapt: (p) => ({ rows: p.rows.map(toScanRow), total: p.total, capped: p.capped, nextCursor: p.nextCursor }),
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
  ...(o.priceLevel && { priceLevel: o.priceLevel }),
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

// Customer and staff e-mail (P8 phase 3): the reads are in hooks/useEmail.ts, the writes in hooks/useEmailActions.ts.

// ---------------------------------------------------------------- the Tally sync (Stage 7)
// Chips for everyone; the console for the supervisor and the MD (the service refuses anyone else). The connector on the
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
  useSourced<ApiNotYet, ApiNotYet>({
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
/**
 * Mutation with error toasts; success handling stays with the caller. `toastKey` gives repeats of one write a single toast, the
 * newest (0.2.0 step 5-11b: a release refused twice shows once).
 */
export function useAction<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>, explain?: (e: Error) => string | null, toastKey?: (args: TArgs) => string) {
  return useMutation({
    mutationFn: fn,
    // The server's sentence with its Ref (store/toast.ts), for support; or the screen's own words for a refusal it explains
    onError: (e: Error, args: TArgs) => toast.error(explain?.(e) ?? e, toastKey ? { key: toastKey(args) } : undefined),
  });
}

// ---------------------------------------------------------------- the godown desk (Stage 3)
// As for billing: each hook reads the API and answers in the screen's shape (api/inventoryViews.ts). The godown's
// writes go through the phone outbox (store/outbox.ts), which sends them to the API.

/**
 * How many orders wait to be picked (the godown's tab badge, the queue's header): GET /inventory/queue asked for one row and
 * its total read, never the queue itself. `filter` narrows it (the cards that need attention first). A total of more than
 * 1,000 reads as 1,000 (the service counts that far).
 */
export const usePickingQueueCount = (filter: Pick<PickingQueueQuery, 'priority' | 'deliveryRequired' | 'status'> = {}) =>
  useSourced<number, { total: number; capped: boolean }>({
    route: 'GET /inventory/queue',
    key: ['picking-queue', 'count', filter.priority?.join(',') ?? '', filter.deliveryRequired ?? '', filter.status?.join(',') ?? ''],
    live: (b, signal) => b.countPickingQueue(filter, signal),
    adapt: adaptCount,
  });
const adaptCount = (c: { total: number }) => c.total;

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
/** One page of a count sheet (blind for the counter). Each line's id is its batch, which the saved parts are keyed by. */
export const useCountSheet = (id: string | undefined, q: { page: number; limit: number; only?: CountSheetFilter }) =>
  useSourced<CountSheet, ApiCountSheet>({
    route: 'GET /inventory/stocktake/counts/:id',
    key: ['count-sheet', id, q.only ?? '', q.page, q.limit],
    live: (b, signal) => b.getCount(id!, q, signal),
    lookups: ['users'],
    adapt: (s, lookups) => ({ ...toCountSheet(s), assigneeName: s.assigneeName ?? lookups.users?.get(s.assignedTo)?.fullName ?? 'another person' }),
    enabled: !!id,
    keepPrevious: true,
  });

/** GET /fleet/yards?kind=PARKING: the parking yards in use (a godown transfer may read it). */
export const useYards = () =>
  useSourced<YardList, ApiYard[]>({
    route: 'GET /fleet/yards',
    key: ['yards'],
    // Only parking yards: a driver starts from and parks at one, a transfer is taken from one (staging bays are for loading)
    live: (b, signal) => b.listParkingYards(signal),
    adapt: (rows) => rows.map(toYard),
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
/** S3 A6: `costQuestions` are the lines whose cost rule must be asked (domain/costRule.ts); empty or absent when none. */
export type BillCheckView = BillCheck & { flagTexts?: string[]; costQuestions?: BillCostQuestion[] };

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

/**
 * How many receiving notes wait for this person's inspection, for the godown's tab badge: the service counts them
 * (`assignedTo`, one row asked for, its total read); the queue itself pages by cursor (usePagedLists useInspectionQueuePage).
 */
export const useMyInspectionsCount = (userId: string) =>
  useSourced<number, number>({
    route: 'GET /purchase/receiving/inspection-queue',
    key: ['inspection-queue', 'count', userId],
    live: async (b, signal) => (await b.listInspectionQueuePage({ page: 1, limit: 1, assignedTo: userId }, signal)).pagination.totalItems ?? 0,
    adapt: (n) => n,
    enabled: !!userId,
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
 * (a payment names only the supplier, read by its id). null when this book has no such
 * payment (api/procurement.ts findPayment).
 */
export const useSupplierPayment = (id: string | null | undefined) =>
  useSourced<PaymentList[number] | null, { payment: ApiPayment | null; supplier: ApiSupplier | null }>({
    route: 'GET /payables/payments/:id',
    key: ['supplier-payment', id],
    live: async (b, signal) => {
      const payment = await b.findPayment(id!, signal);
      const supplier = payment ? await (await import('../api/suppliers')).getSupplier(payment.supplierId, signal).catch(() => null) : null;
      return { payment, supplier };
    },
    lookups: true,
    adapt: ({ payment, supplier }, lookups) => (payment ? toPaymentView(payment, { ...lookups, suppliers: new Map(supplier ? [[supplier.id, supplier] as const] : []) }) : null),
    enabled: !!id,
  });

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

/**
 * The dispatch board (GET /dispatch/board, 0.2.0 A6): every open trip with its stops summarised and the last closed ones, in one
 * read (it was one GET /dispatch/trips/:id a trip). A trip's lines, cash and documents are useTrip's, when one is opened.
 */
export const useTripBoard = () =>
  useSourced<TripBoardList, ApiTripBoard>({
    route: 'GET /dispatch/board',
    key: ['trips', 'board'],
    live: (b, signal) => b.getTripBoard(signal),
    lookups: true,
    adapt: (board, lookups) => toTripBoard(board, lookups),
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

/**
 * The gate's board (GET /security/loading-board, 0.2.0 A6): the trips loading or load-checked with their stops and load counts, in
 * one read (it was one GET /dispatch/trips/:id a trip). A truck's checklist is useTrip's, when it is opened.
 */
export const useLoadingBoard = () =>
  useSourced<TripBoardList, ApiTripBoard>({
    route: 'GET /security/loading-board',
    key: ['loading-trips', 'board'],
    live: (b, signal) => b.getLoadingBoard(signal),
    lookups: true,
    adapt: (board, lookups) => toTripBoard(board, lookups),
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
export const useVehicleHistory = (vehicleId: string | null, range: { from: string; to: string } = { from: '', to: '' }) =>
  useSourced<VehicleHistory, { vehicle: ApiBoardVehicle; rows: ApiLocationRow[] }>({
    route: 'GET /fleet/vehicles/:id/locations',
    key: ['vehicle-history', vehicleId, range.from, range.to],
    live: (b, signal) => b.getVehicleLocations(vehicleId!, signal, range),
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

/** The connection to the government portals (0.3.0 E11), looked at again every minute. */
export const useGstStatus = () =>
  useSourced<ApiGstStatus, ApiGstStatus>({
    route: 'GET /compliance/gst-status',
    key: ['gst-status'],
    live: (b, signal) => b.getGstStatus(signal),
    adapt: (s) => s,
    poll: { ms: 60_000, while: () => true },
  });

/**
 * Credit holds waiting for the supervisor, one page at a time from the server, oldest first, with its customer and request
 * days and its count (each card reads its order for the lines). The last page stays on screen while the next loads.
 */
export const useCreditOverridePage = (q: CreditOverridePageQuery) =>
  useSourced<{ rows: CreditHoldRow[]; total: number; capped: boolean }, { items: ApiCreditOverride[]; total: number; capped: boolean }>({
    route: 'GET /orders/credit-overrides',
    key: ['credit-overrides', q.customerId ?? '', q.from ?? '', q.to ?? '', q.page, q.limit],
    live: (b, signal) => b.listCreditOverridePage(q, signal),
    adapt: (r) => ({ rows: r.items.map(toCreditHoldRow), total: r.total, capped: r.capped }),
    keepPrevious: true,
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

/** The counts going into stock and those with held variances (GET /inventory/stocktake/overview); asked again while one goes in. */
export const useStockTake = () =>
  useSourced<StockTakeView, ApiStockTake>({
    route: 'GET /inventory/stocktake/overview',
    key: ['stock-take'],
    live: (b, signal) => b.getStockTake(signal),
    lookups: ['users'],
    adapt: (t, lookups) => toStockTake(t, lookups),
    poll: { ms: 4000, while: (t) => t.approving.length > 0 },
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

export const usePriceHistory = (itemId: string | null, range: { from: string; to: string } = { from: '', to: '' }) =>
  useSourced<PriceHistoryView, ApiPriceHistory>({
    route: 'GET /inventory/price-lists/:itemId/history',
    key: ['price-history', itemId, range.from, range.to],
    live: (b, signal) => b.getPriceHistory(itemId!, signal, range),
    lookups: true,
    adapt: (h, lookups) => toPriceHistory(h, lookups),
    enabled: !!itemId,
  });
