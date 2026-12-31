// The master data routes Stage 1 reads: customers, items, godowns, the company profiles and the numbering series. Shapes are
// the real answers, read from the verified traces in choice-doc/api-integration (staging, 11-12 Nov 2026):
// customer-receivables-service/customers.md, inventory-godown-service/inventory.md, compliance-einvoice-service/compliance.md.
// The schemas name only what the app reads; anything else in an answer is dropped. The book (X-Company-Id), the cookies and
// every refusal are client.ts's work.
//
// Who may call what (the routes' guards, routes.generated.ts): customers need customer:read; items need inventory:stock_read
// or order:create (billing gets them without lastPurchaseRate); godowns need inventory:stock_read, pick_view or transfer;
// the company profiles need admin:settings:view or manage; the numbering series need admin:numbering:manage (the
// supervisor only, not billing and not the MD). Callers check before they ask (hooks/useApi.ts).
import { z } from 'zod';
import { request, type Query } from './client';
import { ENDPOINTS, pathOf } from './endpoints';
import { PageMetaSchema, totalOf } from './paging';

/** The most a list returns per page: these services refuse `limit` above 100. */
export const MASTER_PAGE_SIZE = 100;
/** A directory is read whole for the pickers, page by page, up to this many pages (5,000 rows). */
const MAX_PAGES = 50;

// Customer, inventory and compliance services page as `currentPage`, not auth-staff-service's `page`.
const ServicePaginationSchema = PageMetaSchema;

type ServicePagination = z.infer<typeof ServicePaginationSchema>;

/**
 * Every page of a list, in order. Stops at the last page, or at MAX_PAGES so a runaway list cannot hang a screen. Each
 * caller passes its own concrete page schema: request() types its answer from the schema, which a generic one would blur.
 */
async function allPages<T>(fetchPage: (query: Query) => Promise<{ items: T[]; pagination: ServicePagination }>, query: Query): Promise<T[]> {
  const out: T[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const res = await fetchPage({ ...query, page, limit: MASTER_PAGE_SIZE });
    out.push(...res.items);
    if (!res.pagination.hasNextPage) break;
  }
  return out;
}

const text = z.string().nullish();

// ---------------------------------------------------------------- customers (customer-receivables-service)

const StandingBillSchema = z.object({
  id: z.string(),
  /** Null while the sale waits for its number from Tally: a required one closed the customer's ledger page till it came (16 Dec 2026). */
  ref: text,
  billDate: z.string(),
  dueDate: z.string(),
  amount: z.number(),
  pending: z.number(),
  orderId: text,
  overdueDays: z.number(),
});

/** The credit standing the service works out for the customer before any new order. */
const StandingSchema = z.object({
  stage: z.enum(['GOOD', 'WARN', 'BLOCK']),
  reasons: z.array(z.string()),
  applies: z.boolean(),
  limit: z.number(),
  outstanding: z.number(),
  overdueAmount: z.number(),
  oldestOverdueDays: z.number(),
  available: z.number(),
  orderAmount: z.number(),
  projected: z.number(),
  availableAfter: z.number(),
  /** Null when money is owed with no credit limit: there is no percentage of nothing (the service's credit-standing). */
  utilisationPct: z.number().nullable(),
  bills: z.array(StandingBillSchema).optional(),
  /** How many open bills in all (0.2.0 A1 and A4): `bills` holds the 20 most overdue of one customer and is left out of a list row (step 2a-2). */
  billsTotal: z.number().optional(),
});

const OwnerSchema = z.object({ id: z.string(), name: z.string(), title: text, tallyGroup: text, staffUserId: text });

/** 0.1.0 (S2): the customer's credit cycle (`Customer.creditCycle`, S2-BUILD-CONTRACT.md section 1); null means Days. */
export const CreditCycleSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('MONTHLY'), payDay: z.number() }),
  z.object({ kind: z.literal('HALF_MONTHLY'), firstPayDay: z.number(), secondPayDay: z.number() }),
  z.object({ kind: z.literal('WEEKLY'), periodEndDay: z.number(), payDay: z.number() }),
  z.object({ kind: z.literal('CUSTOM'), periodDays: z.number(), payAfterDays: z.number(), startDate: z.string() }),
]);

export const LiveCustomerSchema = z.object({
  id: z.string(),
  companyId: z.string(),
  code: z.string(),
  name: z.string(),
  /** HORECA, RETAIL, SUPERMARKET or WALKIN. Kept as text: a new type must not stop the whole directory from loading. */
  customerType: z.string(),
  /** INSTITUTIONAL, RETAIL or LULU. */
  channel: z.string(),
  channelSource: text,
  seriesPrefix: z.string(),
  sisterCompany: text,
  ownerId: text,
  owner: OwnerSchema.nullish(),
  tallyName: text,
  tallyGroup: text,
  tallyGroupPending: text,
  gstin: text,
  address: text,
  area: text,
  pincode: text,
  distanceKm: z.number().nullish(),
  phone: text,
  stateCode: text,
  creditLimit: z.number(),
  currentOutstanding: z.number(),
  availableCredit: z.number(),
  isOverdue: z.boolean(),
  creditDays: z.number(),
  /** Null for Days (`creditDays` per bill). */
  creditCycle: CreditCycleSchema.nullable(),
  /** 0.1.0 (A7): the fewest days of shelf life a batch must have left for this customer, 0 to 365 (0: none). An older service leaves it out. */
  minShelfLifeDays: z.number().nullish(),
  /** 0.1.0 (M3): false once deactivated (left out of lists, pickers and new orders, kept for history). */
  active: z.boolean(),
  /** The customer's own price level; null: its channel's (P6e). */
  priceLevelId: text,
  priceLevelCode: text,
  email: text,
  standing: StandingSchema,
  updatedAt: text,
});
export type LiveCustomer = z.infer<typeof LiveCustomerSchema>;

// ---------------------------------------------------------------- items (inventory-godown-service)

const GodownStockSchema = z.object({
  godownId: z.string(),
  code: text,
  name: text,
  physical: z.number(),
  reserved: z.number(),
  quarantined: z.number(),
  available: z.number(),
});

export const LiveItemSchema = z.object({
  id: z.string(),
  sku: z.string(),
  barcode: text,
  name: z.string(),
  /** 0.1.0 (M6): the brand, category and group by id, and their names as the lists have them now. */
  brandId: text,
  brand: text,
  categoryId: text,
  category: text,
  dormant: z.boolean(),
  tallyName: text,
  wmTallyName: text,
  /** EXACT, NORMALISED, MANUAL or WM_ONLY. */
  wmLink: text,
  wmCheck: z.boolean().nullish(),
  wmNote: text,
  /** 0.1.0 (M7): the unit by id, its code and its decimals. */
  unitId: text,
  primaryUom: z.string(),
  uomPrecision: z.number(),
  hsnCode: text,
  gstRate: z.number(),
  mrp: z.number(),
  /** Left out for anyone without cost visibility (billing). */
  lastPurchaseRate: z.number().nullish(),
  reorderLevel: z.number(),
  shortCode: text,
  groupId: text,
  group: text,
  storageZone: text,
  /**
   * 0.1.0 (A8), the item search only (GET /inventory/items): the expiry date (YYYY-MM-DD) and days left of the earliest
   * unexpired batch with free stock, in the godown asked for (else the book's active godowns); null when there is none.
   */
  earliestExpiry: text,
  earliestDaysLeft: z.number().nullish(),
  /** The price in force per level: MRP, INSTITUTIONAL, CASH_AND_CARRY, RETAIL, LULU. */
  prices: z.record(z.number().nullable()),
  stock: z.object({
    totalPhysical: z.number(),
    totalAvailable: z.number(),
    /** Keyed by godown id. */
    godowns: z.record(GodownStockSchema),
  }),
});
export type LiveItem = z.infer<typeof LiveItemSchema>;

const LiveBatchSchema = z.object({
  id: z.string(),
  batchNumber: z.string(),
  /** 0.1.0 (A6): the lot within the batch number; shown as "B-123 (lot 2)" when more than 1. */
  lot: z.number().optional(),
  expiryDate: z.string(),
  godown: z.object({ id: z.string() }),
  physical: z.number(),
  reserved: z.number(),
  quarantined: z.number(),
  available: z.number(),
});

/** One item, as GET /inventory/items/:id gives it: the list's shape plus its batches and the next expiry. */
export const LiveItemDetailSchema = LiveItemSchema.extend({
  batches: z.array(LiveBatchSchema).nullish(),
  nextExpiry: text,
});
export type LiveItemDetail = z.infer<typeof LiveItemDetailSchema>;

// ---------------------------------------------------------------- godowns (inventory-godown-service)

export const LiveGodownSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  address: text,
  pincode: text,
  companyId: z.string(),
  zones: z.array(z.string()).nullish(),
  /** MAIN_LOCATION or WM_ITEMS. */
  tallyPosting: text,
  isActive: z.boolean(),
  movedTo: text,
  movedFromId: text,
});
export type LiveGodown = z.infer<typeof LiveGodownSchema>;

// ---------------------------------------------------------------- company profiles and numbering (compliance-einvoice-service)

export const LiveCompanySchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  // P9e (choice-doc plans/DATES-AND-TIME.md section 12): the company's IANA business zone, set for the deployment
  businessTimeZone: z.string(),
  tallyName: text,
  gstin: text,
  pan: text,
  fssai: text,
  address: text,
  city: text,
  state: text,
  stateCode: text,
  pincode: text,
  phone: text,
  email: text,
  bankName: text,
  bankBranch: text,
  bankAccount: text,
  bankIfsc: text,
  updatedAt: text,
  updatedBy: text,
});
export type LiveCompany = z.infer<typeof LiveCompanySchema>;

/** The open book's seller block: what its documents print (heading, PAN, bank line). No row id, Tally name or audit fields. */
export const LivePrintedCompanySchema = LiveCompanySchema.pick({
  code: true,
  name: true,
  address: true,
  city: true,
  pincode: true,
  state: true,
  stateCode: true,
  gstin: true,
  pan: true,
  fssai: true,
  phone: true,
  email: true,
  bankName: true,
  bankBranch: true,
  bankAccount: true,
  bankIfsc: true,
}).extend({
  /** An order from several godowns takes an invoice for each (compliance's INVOICE_PER_GODOWN). Absent from an older service: it does not. */
  invoicePerGodown: z.boolean().nullish(),
});
export type LivePrintedCompany = z.infer<typeof LivePrintedCompanySchema>;

const LiveSeriesSchema = z.object({
  /** The series as the service names it: the invoice series by their prefix (CW, CR, CLU in CTL; FW, FR, FLU in FS). */
  key: z.string(),
  prefix: z.string(),
  label: z.string(),
  fy: z.string(),
  next: z.number(),
  highestIssued: z.number().nullish(),
  highestUsed: z.number(),
  lastUsed: text,
  lastIssued: text,
  preview: z.string(),
  lowestAllowed: z.number().nullish(),
  internal: z.boolean().nullish(),
  editable: z.boolean().nullish(),
  // 0.2.0 step 4-1: who numbers the series (TALLY, ERP or UNKNOWN), its Tally voucher type, and the last number Tally gave with
  // its date (YYYY-MM-DD). A series Tally numbers, or not known yet, is read only (editable false; PUT 409 SERIES_NUMBERED_BY_TALLY)
  numberedBy: text,
  tallyVoucherType: text,
  lastInTally: text,
  lastInTallyDate: text,
  updatedBy: text,
  updatedAt: text,
});

export const LiveNumberingSchema = z.object({
  companyId: z.string(),
  fy: z.string(),
  counters: z.record(z.number()),
  series: z.array(LiveSeriesSchema),
});
export type LiveNumbering = z.infer<typeof LiveNumberingSchema>;

// ---------------------------------------------------------------- the calls

const CustomerPageSchema = z.object({ items: z.array(LiveCustomerSchema), pagination: ServicePaginationSchema });
export const ItemPageSchema = z.object({ items: z.array(LiveItemSchema), pagination: ServicePaginationSchema });
const GodownPageSchema = z.object({ items: z.array(LiveGodownSchema), pagination: ServicePaginationSchema });
const CompanyListSchema = z.array(LiveCompanySchema);

/** An empty search is no search: the service would match everything anyway, and the URL stays cacheable. */
const searchOf = (query?: string) => query?.trim() || undefined;

/** GET /customers/:id, with the credit standing. Another book's customer is refused as not found. */
export function getCustomer(customerId: string, signal?: AbortSignal): Promise<LiveCustomer> {
  return request(pathOf(ENDPOINTS.customers.detail, { id: customerId }), { signal, schema: LiveCustomerSchema });
}

/** GET /inventory/items, one page by name with the server's filters (SearchItemsQueryDto: search, brandId, categoryId, showDormant) and the total. */
export async function listItemStockPage(q: { page: number; limit: number; search?: string; brandId?: string; categoryId?: string; showDormant?: boolean; godownId?: string; heldIn?: string }, signal?: AbortSignal) {
  const res = await request(ENDPOINTS.inventory.items, {
    // godownId (0.1.0, A8): the order line's godown, for each item's earliest expiry there
    query: { page: q.page, limit: q.limit, search: searchOf(q.search), brandId: q.brandId, categoryId: q.categoryId, showDormant: q.showDormant ?? true, ...(q.godownId ? { godownId: q.godownId } : {}), ...(q.heldIn ? { heldIn: q.heldIn } : {}), sortBy: 'name', sortOrder: 'asc' },
    signal,
    schema: ItemPageSchema,
  });
  return { rows: res.items, ...totalOf(res.pagination) };
}

// ---------------------------------------------------------------- searchable dropdowns (one page of matches)
// A dropdown that searches the server asks for one page of matches per term typed (the field waits 250 ms after the last
// key), instead of reading every page of the master up front: typing narrows, so the first PICKER_PAGE matches are enough.

/** How many matches a searchable dropdown shows for a term. */
export const PICKER_PAGE = 50;

export interface PickerPage<T> {
  rows: T[];
  /** Every match on the server: more than `rows` means "type to narrow". */
  total: number;
  /** That many or more. */
  capped?: boolean;
}

/** GET /customers?search= (customer:read): name, code, phone or GSTIN; the first PICKER_PAGE by name. */
export async function searchCustomers(query: string, signal?: AbortSignal): Promise<PickerPage<LiveCustomer>> {
  const res = await request(ENDPOINTS.customers.list, { query: { search: searchOf(query), sortBy: 'name', sortOrder: 'asc', page: 1, limit: PICKER_PAGE }, signal, schema: CustomerPageSchema });
  return { rows: res.items, ...totalOf(res.pagination) };
}

/** GET /inventory/items?search= (inventory:stock_read or order:create): each word in name, SKU, brand, HSN or 3-letter code. */
export async function searchItems(query: string, signal?: AbortSignal): Promise<PickerPage<LiveItem>> {
  const res = await request(ENDPOINTS.inventory.items, { query: { search: searchOf(query), showDormant: true, sortBy: 'name', sortOrder: 'asc', page: 1, limit: PICKER_PAGE }, signal, schema: ItemPageSchema });
  return { rows: res.items, ...totalOf(res.pagination) };
}

/** GET /inventory/items/:id, with its batches and next expiry. */
export function getItem(itemId: string, signal?: AbortSignal): Promise<LiveItemDetail> {
  return request(pathOf(ENDPOINTS.inventory.item, { id: itemId }), { signal, schema: LiveItemDetailSchema });
}

/** GET /inventory/godowns: this book's godowns, inactive ones too (they keep their history; screens show the active ones). */
export function listGodowns(signal?: AbortSignal): Promise<LiveGodown[]> {
  return allPages((q) => request(ENDPOINTS.inventory.godowns, { query: q, signal, schema: GodownPageSchema }), { includeInactive: true });
}

/** GET /compliance/companies: every book the caller may work in, whichever book is open. */
export function getCompanies(signal?: AbortSignal): Promise<LiveCompany[]> {
  return request(ENDPOINTS.compliance.companies, { signal, schema: CompanyListSchema });
}

/** GET /compliance/companies/current (anyone signed in to the book): the open book's seller block, as documents print it. */
export function getCurrentCompany(signal?: AbortSignal): Promise<LivePrintedCompany> {
  return request(ENDPOINTS.compliance.currentCompany, { signal, schema: LivePrintedCompanySchema });
}

/** GET /compliance/numbering: this book's series for the current financial year (or `fy`, as 26-27). */
export function getNumbering(signal?: AbortSignal, fy?: string): Promise<LiveNumbering> {
  return request(ENDPOINTS.compliance.numbering, { query: { fy }, signal, schema: LiveNumberingSchema });
}

// ---------------------------------------------------------------- names by id (0.2.0 B2)
// The customers and items a page of rows names, read by id (`ids=`, 1 to 100 uuids, deactivated and dormant ones included), so
// no screen loads the whole directory to label its rows. hooks/useNames.ts batches and caches them by id.

/** At most this many ids in one `ids=` read (the services' cap). */
export const IDS_PER_READ = 100;
/** Only real ids are asked for: the services refuse a list holding anything that is not a uuid (an actor 'system', a stand-in). */
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** GET /customers?ids= (customer:read): these customers, deactivated ones too. */
export async function customersByIds(ids: readonly string[], signal?: AbortSignal): Promise<LiveCustomer[]> {
  if (ids.length === 0) return [];
  const res = await request(ENDPOINTS.customers.list, { query: { ids: ids.join(','), includeInactive: true, limit: IDS_PER_READ }, signal, schema: CustomerPageSchema });
  return res.items;
}

/** GET /inventory/items?ids= (inventory:stock_read or order:create): these items, dormant ones too (no batches: see useItemBatchesEverywhere). */
export async function itemsByIds(ids: readonly string[], signal?: AbortSignal): Promise<LiveItem[]> {
  if (ids.length === 0) return [];
  const res = await request(ENDPOINTS.inventory.items, { query: { ids: ids.join(','), showDormant: true, limit: IDS_PER_READ }, signal, schema: ItemPageSchema });
  return res.items;
}
