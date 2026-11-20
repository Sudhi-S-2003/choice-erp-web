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

/** The most a list returns per page: these services refuse `limit` above 100. */
export const MASTER_PAGE_SIZE = 100;
/** A directory is read whole for the pickers, page by page, up to this many pages (5,000 rows). */
const MAX_PAGES = 50;

// Customer, inventory and compliance services page as `currentPage`, not auth-staff-service's `page`.
const ServicePaginationSchema = z.object({
  totalItems: z.number(),
  totalPages: z.number(),
  currentPage: z.number(),
  limit: z.number(),
  hasNextPage: z.boolean(),
  hasPrevPage: z.boolean(),
});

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
  ref: z.string(),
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
  utilisationPct: z.number(),
  bills: z.array(StandingBillSchema),
});

const OwnerSchema = z.object({ id: z.string(), name: z.string(), title: text, tallyGroup: text, staffUserId: text });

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
  /** INSTITUTIONAL, CASH_AND_CARRY, RETAIL, LULU or MRP. */
  defaultPriceLevel: z.string(),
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
  brand: text,
  category: text,
  dormant: z.boolean(),
  tallyName: text,
  wmTallyName: text,
  /** EXACT, NORMALISED, MANUAL or WM_ONLY. */
  wmLink: text,
  wmCheck: z.boolean().nullish(),
  wmNote: text,
  primaryUom: z.string(),
  uomPrecision: z.number(),
  hsnCode: text,
  gstRate: z.number(),
  mrp: z.number(),
  /** Left out for anyone without cost visibility (billing). */
  lastPurchaseRate: z.number().nullish(),
  reorderLevel: z.number(),
  shortCode: text,
  group: text,
  storageZone: text,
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

/** GET /customers: the whole directory, or the customers matching `query` (name, code, phone, GSTIN, area). */
export function listCustomers(query?: string, signal?: AbortSignal): Promise<LiveCustomer[]> {
  return allPages((q) => request(ENDPOINTS.customers.list, { query: q, signal, schema: CustomerPageSchema }), { search: searchOf(query), sortBy: 'name', sortOrder: 'asc' });
}

/** GET /customers/:id, with the credit standing. Another book's customer is refused as not found. */
export function getCustomer(customerId: string, signal?: AbortSignal): Promise<LiveCustomer> {
  return request(pathOf(ENDPOINTS.customers.detail, { id: customerId }), { signal, schema: LiveCustomerSchema });
}

/**
 * GET /inventory/items: the whole catalogue with this book's stock per godown, or the items matching `query` (SKU, name,
 * barcode, shortcode). Dormant items are included, as the screens filter them themselves ("Show dormant").
 */
export function listItems(query?: string, signal?: AbortSignal): Promise<LiveItem[]> {
  return allPages((q) => request(ENDPOINTS.inventory.items, { query: q, signal, schema: ItemPageSchema }), { search: searchOf(query), showDormant: true, sortBy: 'name', sortOrder: 'asc' });
}

/** GET /inventory/items, one page by name with the server's filters (SearchItemsQueryDto: search, brand, category, showDormant) and the total. */
export async function listItemStockPage(q: { page: number; limit: number; search?: string; brand?: string; category?: string; showDormant?: boolean }, signal?: AbortSignal) {
  const res = await request(ENDPOINTS.inventory.items, {
    query: { page: q.page, limit: q.limit, search: searchOf(q.search), brand: q.brand, category: q.category, showDormant: q.showDormant ?? true, sortBy: 'name', sortOrder: 'asc' },
    signal,
    schema: ItemPageSchema,
  });
  return { rows: res.items, total: res.pagination.totalItems };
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
}

/** GET /customers?search= (customer:read): name, code, phone or GSTIN; the first PICKER_PAGE by name. */
export async function searchCustomers(query: string, signal?: AbortSignal): Promise<PickerPage<LiveCustomer>> {
  const res = await request(ENDPOINTS.customers.list, { query: { search: searchOf(query), sortBy: 'name', sortOrder: 'asc', page: 1, limit: PICKER_PAGE }, signal, schema: CustomerPageSchema });
  return { rows: res.items, total: res.pagination.totalItems };
}

/** GET /inventory/items?search= (inventory:stock_read or order:create): each word in name, SKU, brand, HSN or 3-letter code. */
export async function searchItems(query: string, signal?: AbortSignal): Promise<PickerPage<LiveItem>> {
  const res = await request(ENDPOINTS.inventory.items, { query: { search: searchOf(query), showDormant: true, sortBy: 'name', sortOrder: 'asc', page: 1, limit: PICKER_PAGE }, signal, schema: ItemPageSchema });
  return { rows: res.items, total: res.pagination.totalItems };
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
