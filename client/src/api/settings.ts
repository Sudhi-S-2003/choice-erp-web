// The supervisor's settings across the services: the company master, document numbering and the company's rules
// (compliance-einvoice-service), price rules (order-sales-service), godowns and price lists (inventory-godown-service),
// customer prices and collection owners (customer-receivables-service). Shapes are the real answers, read from the
// staging traces and the services' DTOs. Paths come from ./endpoints.ts.
//
// Where the API differs from 05-ADMIN-AND-SUPERVISOR-DESK.md (the services are the truth):
// - Numbering is one PUT /compliance/numbering with a flat map of series → the NEXT number (no per-series route, no
//   prefix, padding or year format: those are fixed). A next number at or below the highest issued is refused (409
//   NUMBERING_BELOW_ISSUED, with the lowest allowed). Internal series (CMD, CTR, PCV, ADJ, WO, REL) cannot be set, and
//   order numbers are not numbered here at all.
// - A company edit sends only what changed, under that company's own book (X-Company-Id); a new GSTIN also rewrites the
//   PAN and state.
// - The rules are split: GET/PUT /compliance/settings (limits and ledgers) and GET/PUT /orders/price-settings (rate cut,
//   margin and discount limits, discount and freight ledgers).
// - Price lists never carry cost. The CSV import is JSON `{ csv, reason }` (not a file upload); the exports answer
//   text/csv. A scheduled price is cancelled with DELETE and a JSON body; an in-force price can only be replaced.
import { z } from 'zod';
import { request } from './client';
import { ENDPOINTS, pathOf } from './endpoints';
import { PageMetaSchema } from './paging';
import { isApiError } from './errors';
import { newRequestId } from './receivables';

const text = z.string().nullish();
const byId = (id: string) => ({ id });

// ---------------------------------------------------------------- the company master

/** PUT /compliance/companies/:id: only the fields that changed (every field optional). */
export interface CompanyBody {
  name?: string;
  tallyName?: string;
  gstin?: string;
  pan?: string;
  stateCode?: string;
  address?: string;
  city?: string;
  pincode?: string;
  phone?: string;
  email?: string;
  fssai?: string;
  bankName?: string;
  bankBranch?: string;
  bankAccount?: string;
  bankIfsc?: string;
}
const CompanySavedSchema = z.object({ id: z.string(), code: z.string(), name: z.string() });

/** The company is edited under its own book (comp-fs needs X-Company-Id FS, else 404). */
export const updateCompany = (id: string, code: string, body: CompanyBody) =>
  request(pathOf(ENDPOINTS.compliance.company, byId(id)), { method: 'PUT', body, company: code, schema: CompanySavedSchema });

// ---------------------------------------------------------------- document numbering

/** The next number per series key (CW, FW, CN, PO ...): many at once, all or nothing. */
export type NumberingBody = Record<string, number>;
export const updateNumbering = (body: NumberingBody) =>
  request(ENDPOINTS.compliance.numbering, { method: 'PUT', body, schema: z.object({ companyId: z.string(), fy: z.string() }) });

/** What 422 DOC_NO_TOO_LONG says about the series refused: the next number would make too long a document number. */
export interface DocNoTooLong {
  /** The service's series key (CW, FR, CN ...). */
  key: string;
  fy: string | null;
  requested: number | null;
  docNo: string | null;
  length: number | null;
  maxLength: number | null;
  /** The highest next number the series can take; 0 when none fits. */
  highestAllowed: number | null;
  /** The service's full sentence. */
  message: string;
}

/** The DOC_NO_TOO_LONG refusal of a numbering save, read from its details; null for any other answer. */
export function docNoTooLong(e: unknown): DocNoTooLong | null {
  if (!isApiError(e) || e.code !== 'DOC_NO_TOO_LONG') return null;
  const d = (typeof e.details === 'object' && e.details !== null ? e.details : {}) as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === 'number' ? v : null);
  const str = (v: unknown) => (typeof v === 'string' ? v : null);
  return {
    key: str(d.key) ?? '',
    fy: str(d.fy),
    requested: num(d.requested),
    docNo: str(d.docNo),
    length: num(d.length),
    maxLength: num(d.maxLength),
    highestAllowed: num(d.highestAllowed),
    message: e.message,
  };
}

// ---------------------------------------------------------------- the company's rules

const ComplianceSettingsSchema = z.object({
  companyStateCode: text,
  invoicingCompanyCode: z.string(),
  creditWarnPct: z.number(),
  overdueGraceDays: z.number(),
  ewayThreshold: z.number(),
  nearExpiryDays: z.number(),
  /** A rate change of at least this % is big in the rate-change log (an older service leaves it out: 10). */
  rateAlertPct: z.number().optional(),
  changeFloat: z.number(),
  poApprovalLimit: z.number(),
  creditNoteLimit: z.number(),
  pettyCashLimit: z.number(),
  officeCashLedger: z.string(),
  mdCashLedger: z.string(),
  /** 0.3.0 E11: calls to the government portals a day, at which the queue stops (an older service leaves it out: 1500). */
  gstCallLimit: z.number().optional(),
});
export type ApiComplianceSettings = z.infer<typeof ComplianceSettingsSchema>;
const PriceSettingsSchema = z.object({
  rateCutHoldPct: z.number(),
  minMarginPct: z.number(),
  discountLimitAmount: z.number(),
  discountLimitPct: z.number(),
  discountLedger: z.string(),
  freightLedger: z.string(),
});
export type ApiPriceRules = z.infer<typeof PriceSettingsSchema>;

export type AllSettings = ApiComplianceSettings & Partial<ApiPriceRules> & { priceRulesLoaded: boolean };

/**
 * Every rule the screens apply: the compliance settings and the price rules, one book. The price rules need pricing:view,
 * which the godown and the driver do not hold and need none of; a refused or failed read leaves them out, and
 * `priceRulesLoaded` says so, so the rules form never saves stand-in values over the real ones.
 */
export async function getAllSettings(signal?: AbortSignal): Promise<AllSettings> {
  const [settings, prices] = await Promise.all([
    request(ENDPOINTS.compliance.settings, { signal, schema: ComplianceSettingsSchema }),
    request(ENDPOINTS.orders.priceSettings, { signal, schema: PriceSettingsSchema }).catch(() => null),
  ]);
  return { ...settings, ...(prices ?? {}), priceRulesLoaded: prices !== null };
}

export type ComplianceSettingsBody = Partial<Pick<ApiComplianceSettings, 'creditWarnPct' | 'overdueGraceDays' | 'ewayThreshold' | 'nearExpiryDays' | 'rateAlertPct' | 'changeFloat' | 'poApprovalLimit' | 'creditNoteLimit' | 'pettyCashLimit' | 'officeCashLedger' | 'mdCashLedger' | 'gstCallLimit'>>;
export type PriceRulesBody = Partial<ApiPriceRules>;
/** admin:rules:manage. */
export const updateComplianceSettings = (body: ComplianceSettingsBody) => request(ENDPOINTS.compliance.settings, { method: 'PUT', body, schema: ComplianceSettingsSchema });
export const updatePriceRules = (body: PriceRulesBody) => request(ENDPOINTS.orders.priceSettings, { method: 'PUT', body, schema: PriceSettingsSchema });

const GstStatusSchema = z.object({
  /** LIVE: the real portals; TEST: Sandbox's test host; LOCAL: stand-ins made in the service. */
  connection: z.enum(['LIVE', 'TEST', 'LOCAL']),
  today: z.object({ calls: z.number(), failed: z.number(), limit: z.number() }),
  monthCalls: z.number(),
  lastOkAt: text,
  lastFailedAt: text,
  /** Why the last call failed, in plain words. */
  lastFailure: text,
  waiting: z.object({ count: z.number(), oldestAt: text }),
  refused: z.number(),
});
export type ApiGstStatus = z.infer<typeof GstStatusSchema>;
/** GET /compliance/gst-status (admin:settings:view, 0.3.0 E11). */
export const getGstStatus = (signal?: AbortSignal) => request(ENDPOINTS.compliance.gstStatus, { signal, schema: GstStatusSchema });

// ---------------------------------------------------------------- godowns

export const AdminGodownSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  address: z.string(),
  pincode: z.string(),
  /** 0.3.0 E9: its place on e-Way Bills; empty, the company's city is printed. */
  city: z.string().nullish(),
  companyId: z.string(),
  tallyPosting: z.enum(['MAIN_LOCATION', 'WM_ITEMS']),
  /** 0.1.0 (M2): the temperature zones its bins may take, and how many bins it has. */
  zones: z.array(z.string()).nullish(),
  binCount: z.number().nullish(),
  isActive: z.boolean(),
  movedTo: z.enum(['CTL', 'FS']).nullish(),
  /** What keeps it from being deactivated or moved (only with includeInactive). */
  blockers: z.array(z.string()).optional(),
});
export type ApiAdminGodown = z.infer<typeof AdminGodownSchema>;
const AdminGodownPageSchema = z.object({ items: z.array(AdminGodownSchema), pagination: PageMetaSchema });

export interface GodownBody {
  code?: string;
  name?: string;
  address?: string;
  pincode?: string;
  /** Blank clears it. */
  city?: string;
  tallyPosting?: 'MAIN_LOCATION' | 'WM_ITEMS';
  /** 0.1.0 (M2): a zone an active bin uses cannot be left out (409 ZONE_IN_USE). */
  zones?: string[];
  isActive?: boolean;
}

/** GET /inventory/godowns?includeInactive=true: this book's godowns with what blocks each, every page (a handful in all). */
export async function listAdminGodowns(signal?: AbortSignal): Promise<ApiAdminGodown[]> {
  const out: ApiAdminGodown[] = [];
  for (let page = 1; page <= 10; page++) {
    const res = await request(ENDPOINTS.inventory.godowns, { query: { includeInactive: true, page, limit: 100 }, signal, schema: AdminGodownPageSchema });
    out.push(...res.items);
    if (!res.pagination.hasNextPage) break;
  }
  return out;
}
export const createGodown = (body: GodownBody) => request(ENDPOINTS.inventory.godowns, { body, schema: AdminGodownSchema });
export const updateGodown = (id: string, body: GodownBody) => request(pathOf(ENDPOINTS.settings.godown, byId(id)), { method: 'PUT', body, schema: AdminGodownSchema });
/** Only an active, empty godown moves; the copy in the other book gets a new id. */
export const moveGodown = (id: string, to: 'CTL' | 'FS') => request(pathOf(ENDPOINTS.settings.godownMove, byId(id)), { body: { to }, schema: AdminGodownSchema });

// ---------------------------------------------------------------- price lists

/** A price level's code (0.1.0, P6e): the lists are the book's active levels. */
export type ApiListLevel = string;
const LevelCellSchema = z.object({
  price: z.number().nullable(),
  effectiveFrom: text,
  source: text,
  sampledAt: text,
  scheduled: z.object({ price: z.number(), effectiveFrom: z.string() }).nullish(),
});
const PriceListRowSchema = z.object({
  item: z.object({
    id: z.string(),
    sku: z.string(),
    name: z.string(),
    brand: text,
    category: text,
    primaryUom: z.string(),
    gstRate: z.number(),
    mrp: z.number(),
    dormant: z.boolean(),
    shortCode: text,
    tallyName: text,
  }),
  levels: z.record(z.string(), LevelCellSchema),
  customerPrices: z.number().nullable(),
});
export type ApiPriceListRow = z.infer<typeof PriceListRowSchema>;
const LevelCountSchema = z.record(z.string(), z.number());
const ListLevelSchema = z.object({ id: z.string(), code: z.string(), name: z.string() });
/** A list's page envelope: page 1's count, or none on a page read by cursor. */
const ListPaginationSchema = z.union([PageMetaSchema, z.object({ limit: z.number(), totalItems: z.null() })]);
// The tiles' counts (`total`, `blank`) come with page 1 only (0.2.0 step 2a-2): null on a page read by cursor
const PriceListPageSchema = z.object({
  date: z.string(),
  total: z.number().nullable(),
  levels: z.array(ListLevelSchema),
  blank: LevelCountSchema.nullable(),
  items: z.array(PriceListRowSchema),
  pagination: ListPaginationSchema,
  nextCursor: z.string().nullish(),
});
export interface ApiPriceLists {
  date: string;
  /** Every item of the book, and per list the items with no price in force: page 1 only (null on a cursor page). */
  total: number | null;
  levels: z.infer<typeof ListLevelSchema>[];
  blank: z.infer<typeof LevelCountSchema> | null;
  rows: ApiPriceListRow[];
}

/** The orders GET /inventory/price-lists serves (price-list.dto.ts): by name (its natural one) or by the unique SKU. */
export const PRICE_LIST_SORTS = ['name', 'sku'] as const;
export type PriceListSort = (typeof PRICE_LIST_SORTS)[number];

export interface PriceListParams {
  search?: string;
  brandId?: string;
  categoryId?: string;
  blankOn?: ApiListLevel;
}

/** One page of the price lists: page 1's count of every item matching the filters (null by cursor) and the next page's cursor. */
export interface ApiPriceListPage extends ApiPriceLists {
  pagination: z.infer<typeof ListPaginationSchema>;
  nextCursor: string | null;
}

/**
 * GET /inventory/price-lists (pricing:view), one page by cursor (none on page 1; never a page number) in the order asked for,
 * `limit` at most 100: the screen pages on the server.
 */
export async function listPriceListPage(
  params: PriceListParams & { cursor?: string; limit: number; sortBy: PriceListSort; sortOrder: 'asc' | 'desc' },
  signal?: AbortSignal,
): Promise<ApiPriceListPage> {
  const query = { ...params, cursor: params.cursor || undefined, search: params.search?.trim() || undefined, limit: Math.min(Math.max(1, params.limit), 100) };
  const res = await request(ENDPOINTS.settings.priceLists, { query, signal, schema: PriceListPageSchema });
  return { date: res.date, total: res.total, levels: res.levels, blank: res.blank, rows: res.items, pagination: res.pagination, nextCursor: res.nextCursor ?? null };
}

const HistoryRowSchema = z.object({
  id: z.string(),
  itemId: z.string(),
  priceLevel: z.string().nullable(),
  customerId: text,
  customerName: text,
  oldPrice: z.number().nullable(),
  newPrice: z.number().nullable(),
  effectiveFrom: text,
  reason: text,
  source: z.string(),
  by: z.string(),
  at: z.string(),
});
const PriceHistorySchema = z.object({
  item: z.object({ id: z.string(), sku: z.string(), name: z.string() }),
  origins: z.array(z.object({ level: z.string(), price: z.number().nullable(), source: text, sampledAt: text })),
  items: z.array(HistoryRowSchema),
  pagination: PageMetaSchema,
});
export type ApiPriceHistory = Omit<z.infer<typeof PriceHistorySchema>, 'pagination'>;

/** GET /inventory/price-lists/:itemId/history: list and customer price changes, newest first (first 100). */
// `range`: business days of the change, both included (the newest 100 changes inside it)
export async function getPriceHistory(itemId: string, signal?: AbortSignal, range: { from?: string; to?: string } = {}): Promise<ApiPriceHistory> {
  const res = await request(pathOf(ENDPOINTS.settings.priceHistory, { itemId }), { query: { page: 1, limit: 100, from: range.from || undefined, to: range.to || undefined }, signal, schema: PriceHistorySchema });
  return { item: res.item, origins: res.origins, items: res.items };
}

export interface SetPriceBody {
  level: ApiListLevel;
  price: number;
  /** Today or later: a price cannot be back-dated. */
  effectiveFrom: string;
  reason: string;
}
export const setListPrice = (itemId: string, body: SetPriceBody) =>
  request(pathOf(ENDPOINTS.settings.priceSet, { itemId }), { method: 'PUT', body, schema: z.object({ id: z.string(), newPrice: z.number().nullable(), effectiveFrom: text }) });
export const cancelScheduledPrice = (itemId: string, level: ApiListLevel, effectiveFrom: string) =>
  request(pathOf(ENDPOINTS.settings.priceScheduled, { itemId }), { method: 'DELETE', body: { level, effectiveFrom }, schema: z.object({ ok: z.boolean() }) });

/** The price lists as a CSV file (text/csv, with a BOM). */
export const exportPriceCsv = () => request(ENDPOINTS.settings.priceListsCsv, { schema: z.string() });
export const priceSampleCsv = () => request(ENDPOINTS.settings.priceSampleCsv, { schema: z.string() });

const PreviewRowSchema = z.object({
  line: z.number(),
  ok: z.boolean(),
  error: text,
  itemId: text,
  item: z.string(),
  changes: z.array(z.object({ level: z.string(), old: z.number().nullable(), price: z.number(), effectiveFrom: z.string() })),
});
const PreviewSchema = z.object({ valid: z.number(), invalid: z.number(), changes: z.number(), unchanged: z.number(), items: z.array(PreviewRowSchema) });
export type ApiPricePreview = z.infer<typeof PreviewSchema>;

/** Nothing is saved; refused rows come first (the first 100 rows of the answer). */
export const previewPriceCsv = (csv: string) => request(ENDPOINTS.settings.priceImportPreview, { body: { csv }, query: { page: 1, limit: 100 }, schema: PreviewSchema });
/** All or nothing: any refused row refuses the file (400 ROWS_REFUSED); a file that changes nothing gives 400 NO_CHANGES. */
export const importPriceCsv = (csv: string, reason: string) => request(ENDPOINTS.settings.priceImport, { body: { csv, reason: reason.trim() }, schema: z.object({ changes: z.number(), items: z.number() }) });

// ---------------------------------------------------------------- collection owners

// owners.service.ts listOwners: `customers` with dues, and `buckets` (not yet due, 0-7, 8-15, 16-30, 30+ days past due)
const OwnerTotalsSchema = z.object({ outstanding: z.number(), overdue: z.number(), customers: z.number().nullish(), buckets: z.array(z.number()).nullish() });
const OwnerSchema = z.object({
  id: z.string(),
  name: z.string(),
  title: text,
  tallyGroup: z.string(),
  staffUserId: text,
  staff: z.object({ id: z.string(), fullName: z.string() }).nullish(),
  // 0.1.0 (M1): whether it is in use and, when not, since when and why
  active: z.boolean(),
  deactivatedAt: text,
  deactivateReason: text,
  customerCount: z.number(),
  totals: OwnerTotalsSchema,
});
export const OwnersPageSchema = z.object({ items: z.array(OwnerSchema), pagination: PageMetaSchema, unassigned: z.object({ customerCount: z.number(), totals: OwnerTotalsSchema }) });
export type ApiOwners = Omit<z.infer<typeof OwnersPageSchema>, 'pagination'>;


/** admin:users:manage; null unlinks. One owner per person per book (409 STAFF_LINKED). */
export const setOwnerStaff = (ownerId: string, staffUserId: string | null) =>
  request(pathOf(ENDPOINTS.settings.ownerStaff, byId(ownerId)), { method: 'PUT', body: { staffUserId }, schema: z.object({ ownerId: z.string(), staffUserId: text }) });

// ---------------------------------------------------------------- banks and expense heads (customer-receivables-service)

const CashBankSchema = z.object({ id: z.string(), name: z.string(), tallyName: text, active: z.boolean() });
const ExpenseHeadSchema = CashBankSchema.extend({ group: text, sampledCount: z.number().nullish() });
const CashListsSchema = z.object({ banks: z.array(CashBankSchema), heads: z.array(ExpenseHeadSchema) });
export type ApiCashLists = z.infer<typeof CashListsSchema>;

/** GET /office-cash/lists: this book's banks and expense heads, retired ones too (they stay on old vouchers). */
export const getCashLists = (signal?: AbortSignal) => request(ENDPOINTS.officeCash.lists, { signal, schema: CashListsSchema });

/**
 * Without id it adds; with id it changes: the name (at most 120 characters), the Tally ledger it posts to and, for a head, its
 * Tally group (200 each; M11), or retires and brings back (active). What is left out stays; an empty Tally name or group clears it.
 */
export interface CashListBody {
  id?: string;
  name: string;
  active?: boolean;
  tallyName?: string;
  group?: string;
}
const listBody = (b: CashListBody, sourceRequestId: string, withGroup: boolean) => ({
  sourceRequestId,
  ...(b.id ? { id: b.id } : {}),
  name: b.name.trim(),
  ...(b.active !== undefined ? { active: b.active } : {}),
  ...(b.tallyName !== undefined ? { tallyName: b.tallyName.trim() || null } : {}),
  ...(withGroup && b.group !== undefined ? { group: b.group.trim() || null } : {}),
});
/** cash_lists:manage. A retried add with the same key returns the first; the same values again change nothing. */
export const saveBank = (b: CashListBody, sourceRequestId = newRequestId('bank')) =>
  request(ENDPOINTS.officeCash.banks, { method: 'PUT', body: listBody(b, sourceRequestId, false), schema: CashBankSchema });
export const saveExpenseHead = (b: CashListBody, sourceRequestId = newRequestId('head')) =>
  request(ENDPOINTS.officeCash.heads, { method: 'PUT', body: listBody(b, sourceRequestId, true), schema: ExpenseHeadSchema });

// ---------------------------------------------------------------- World Market (WM-) links and dormant items (inventory-godown-service)

const WM_LINKS = ['EXACT', 'NORMALISED', 'MANUAL', 'WM_ONLY', 'NONE'] as const;
const WmLinkRowSchema = z.object({
  itemId: z.string(),
  sku: z.string(),
  name: z.string(),
  primaryUom: z.string(),
  link: z.enum(WM_LINKS),
  /** Null for a World Market-only product (it has no Main Location item). */
  mainTallyName: text,
  /** For NONE, the name the sync will create. */
  wmTallyName: z.string(),
  check: z.boolean(),
  note: text,
  stockMain: z.number(),
  stockWm: z.number(),
  /** The 19 Nov 2026 update: the unit's decimal places and the GST rate, for the review screen. An older service leaves them out. */
  uomPrecision: z.number().optional(),
  gstRate: z.number().optional(),
});
export type ApiWmLinkRow = z.infer<typeof WmLinkRowSchema>;
const WmCountsSchema = z.object({ EXACT: z.number(), NORMALISED: z.number(), MANUAL: z.number(), WM_ONLY: z.number(), NONE: z.number(), check: z.number() });
// The link counts come with page 1 only (0.2.0 step 2a-2): null on a page read by cursor
const WmLinksPageSchema = z.object({ applies: z.boolean(), counts: WmCountsSchema.nullable(), items: z.array(WmLinkRowSchema), pagination: ListPaginationSchema, nextCursor: z.string().nullish() });
export interface ApiWmLinks {
  /** False when the book has no World Market godown: then there is nothing to review. */
  applies: boolean;
  /** The whole book's count per link: page 1 only (null on a cursor page). */
  counts: z.infer<typeof WmCountsSchema> | null;
  rows: ApiWmLinkRow[];
}

/** Which links a World Market page holds: every link, the flagged ones, or one kind. */
export type WmShow = 'ALL' | 'CHECK' | 'WM_ONLY' | 'NONE';
/** The orders the route serves (world-market.dto.ts): the desk's (flagged links first, its default: no sortBy sent), by name or by SKU. */
export const WM_SORTS = ['deskOrder', 'name', 'sku'] as const;
export type WmSort = (typeof WM_SORTS)[number];
export interface ApiWmLinkPage extends ApiWmLinks {
  /** Page 1's count of every link matching the filters (null by cursor). */
  pagination: z.infer<typeof ListPaginationSchema>;
  nextCursor: string | null;
}

export interface WmPageParams {
  cursor?: string;
  limit: number;
  search?: string;
  show: WmShow;
  sortBy: WmSort;
  sortOrder: 'asc' | 'desc';
}

/**
 * The query one World Market page sends: the service's own search, link and check filters (world-market.dto.ts), the cursor
 * (none on page 1; never a page number) and the order. The desk's order is the route's default, so it sends no sortBy.
 */
export const worldMarketQuery = (p: WmPageParams) => ({
  cursor: p.cursor || undefined,
  limit: Math.min(Math.max(1, p.limit), 100),
  search: p.search?.trim().slice(0, 100) || undefined,
  link: p.show === 'WM_ONLY' || p.show === 'NONE' ? p.show : undefined,
  check: p.show === 'CHECK' ? true : undefined,
  sortBy: p.sortBy === 'deskOrder' ? undefined : p.sortBy,
  sortOrder: p.sortBy === 'deskOrder' ? undefined : p.sortOrder,
});

/** GET /inventory/items/world-market (admin:settings:manage or view), one page by cursor, flagged links first unless sorted. */
export async function listWorldMarketPage(p: WmPageParams, signal?: AbortSignal): Promise<ApiWmLinkPage> {
  const res = await request(ENDPOINTS.inventory.worldMarket, { query: worldMarketQuery(p), signal, schema: WmLinksPageSchema });
  return { applies: res.applies, counts: res.counts, rows: res.items, pagination: res.pagination, nextCursor: res.nextCursor ?? null };
}

/** The item a World Market change answers with (for a link: the main product the WM- item joined). */
const WmItemSchema = z.object({ id: z.string(), name: z.string() });
/** Only a link flagged for a check (409 NOT_FLAGGED otherwise). */
export const confirmWmLink = (itemId: string) => request(pathOf(ENDPOINTS.inventory.worldMarketConfirm, byId(itemId)), { method: 'POST', schema: WmItemSchema });
/** The WM- item becomes its own World Market-only product, while its stock is unused (409 WM_STOCK_USED). Reason 3 to 200 characters. */
export const unlinkWm = (itemId: string, reason: string) => request(pathOf(ENDPOINTS.inventory.worldMarketUnlink, byId(itemId)), { body: { reason: reason.trim() }, schema: WmItemSchema });
/** `wmItemId` is the World Market-only product; it is merged into the target, which must share its unit and GST rate. */
export const linkWm = (wmItemId: string, targetItemId: string) => request(pathOf(ENDPOINTS.inventory.worldMarketLink, byId(wmItemId)), { body: { targetItemId }, schema: WmItemSchema });

/** admin:settings:manage. A dormant item is hidden from billing's search; the reason (up to 200 characters) is audited. */
export const setItemDormant = (itemId: string, dormant: boolean, reason?: string) =>
  request(pathOf(ENDPOINTS.inventory.itemDormant, byId(itemId)), {
    method: 'PUT',
    body: { dormant, ...(reason?.trim() ? { reason: reason.trim() } : {}) },
    schema: z.object({ id: z.string(), name: z.string(), dormant: z.boolean() }),
  });
