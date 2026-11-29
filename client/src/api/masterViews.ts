// The live master data in the shapes the desk screens read (domain/views.ts CustomerView and ItemView, the Godown and
// Company rows of types/index.ts, and the numbering row below). hooks/useApi.ts calls these.
//
// Where the API and the screens name things differently, this is the one place that says how they meet:
// - price levels are their codes (P6e); domain/priceLevels.ts names them.
// - invoice series: the API keys them by prefix (CW, CR, CLU in CTL; FW, FR, FLU in FS), the screens by channel (INST,
//   RET, LULU); the API's internal series (CMD, CTR, PCV, ADJ, WO, REL, SCN, NPR, NTC) have no row on the screens;
// - cost: billing's answers leave lastPurchaseRate out; it reads 0 here, and every screen that shows cost checks
//   pricing:cost_view first;
// - a godown's companyId is the book's code (CTL, FS), as the API sends it.
import type { CustomerView, ItemView } from '../domain/views';
import type { EditableSeries } from '../domain/schemas';
import type { Channel, ChannelSource, Company, CompanyCode, CustomerType, Godown, GodownTallyPosting, ItemBatch, WmLink } from '../types';
import { isExpired } from '../lib/time';
import { listAllBatches } from './inventory';
import { getCompanies, getCurrentCompany, getCustomer, getItem, getNumbering, listCustomers, listGodowns, listItems, listItemStockPage, PICKER_PAGE, searchCustomers } from './masters';
import type { LiveCompany, LiveCustomer, LiveGodown, LiveItem, LiveItemDetail, LiveNumbering, LivePrintedCompany } from './masters';

/** One numbering series as the settings screens and order entry read it. */
export interface NumberingRow {
  key: EditableSeries;
  prefix: string;
  label: string;
  next: number;
  preview: string;
  highestUsed: number;
  lastUsed: string | null;
}

/** `value` when it is one of `allowed`, else `fallback`: an unknown code from the API never breaks a screen's types. */
function oneOf<T extends string>(allowed: readonly T[], value: string | null | undefined, fallback: T): T {
  return value != null && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

const CUSTOMER_TYPES = ['HORECA', 'RETAIL', 'SUPERMARKET', 'WALKIN'] as const satisfies readonly CustomerType[];
const CHANNELS = ['INSTITUTIONAL', 'RETAIL', 'LULU'] as const satisfies readonly Channel[];
const CHANNEL_SOURCES = ['SAMPLES', 'GROUP', 'DEFAULT', 'MANUAL'] as const satisfies readonly ChannelSource[];
const COMPANY_CODES = ['CTL', 'FS'] as const satisfies readonly CompanyCode[];
const WM_LINKS = ['EXACT', 'NORMALISED', 'MANUAL', 'WM_ONLY'] as const satisfies readonly WmLink[];
const TALLY_POSTINGS = ['MAIN_LOCATION', 'WM_ITEMS'] as const satisfies readonly GodownTallyPosting[];

/** The API's invoice series (by prefix, both books) and the screens' series keys (by channel). */
const INVOICE_SERIES: Readonly<Partial<Record<string, EditableSeries>>> = { CW: 'INST', FW: 'INST', CR: 'RET', FR: 'RET', CLU: 'LULU', FLU: 'LULU' };
/** The other series both name alike. */
const SAME_SERIES = ['CN', 'RCT', 'DC', 'PO', 'GRN', 'PB', 'PAY', 'SCN', 'NPR', 'NTC'] as const satisfies readonly EditableSeries[];

const orEmpty = (value: string | null | undefined) => value ?? '';

// ---------------------------------------------------------------- customers

export function toCustomerView(c: LiveCustomer): CustomerView {
  return {
    id: c.id,
    code: c.code,
    name: c.name,
    customerType: oneOf(CUSTOMER_TYPES, c.customerType, 'HORECA'),
    gstin: c.gstin ?? null,
    address: orEmpty(c.address),
    area: orEmpty(c.area),
    pincode: orEmpty(c.pincode),
    distanceKm: c.distanceKm ?? 0,
    phone: orEmpty(c.phone),
    stateCode: orEmpty(c.stateCode),
    creditLimit: c.creditLimit,
    currentOutstanding: c.currentOutstanding,
    creditDays: c.creditDays,
    creditCycle: c.creditCycle,
    // 0.1.0 (A7): absent from an older service, so the screens say nothing rather than "no minimum"
    ...(c.minShelfLifeDays != null ? { minShelfLifeDays: c.minShelfLifeDays } : {}),
    active: c.active,
    priceLevelId: c.priceLevelId ?? null,
    priceLevelCode: c.priceLevelCode ?? null,
    email: c.email ?? null,
    sisterCompany: c.sisterCompany ? oneOf(COMPANY_CODES, c.sisterCompany, 'CTL') : null,
    tallyName: c.tallyName ?? null,
    tallyGroup: c.tallyGroup ?? null,
    channelSource: c.channelSource ? oneOf(CHANNEL_SOURCES, c.channelSource, 'DEFAULT') : undefined,
    ownerId: c.ownerId ?? null,
    tallyGroupPending: c.tallyGroupPending ?? null,
    channel: oneOf(CHANNELS, c.channel, 'INSTITUTIONAL'),
    seriesPrefix: c.seriesPrefix,
    owner: c.owner
      ? { id: c.owner.id, name: c.owner.name, title: c.owner.title ?? null, tallyGroup: orEmpty(c.owner.tallyGroup), staffUserId: c.owner.staffUserId ?? null }
      : null,
    availableCredit: c.availableCredit,
    isOverdue: c.isOverdue,
    standing: { ...c.standing, bills: c.standing.bills.map((b) => ({ ...b, customerId: c.id, orderId: b.orderId ?? null })) },
  };
}

// ---------------------------------------------------------------- items

function prices(item: LiveItem): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [code, price] of Object.entries(item.prices)) if (price != null) out[code] = price;
  return out;
}

export function toItemView(item: LiveItem | LiveItemDetail): ItemView {
  const stock = Object.values(item.stock.godowns).map((g) => ({
    godownId: g.godownId,
    physical: g.physical,
    reserved: g.reserved,
    quarantined: g.quarantined,
    available: g.available,
  }));
  const batches: ItemBatch[] =
    'batches' in item && item.batches
      ? item.batches.map((b) => ({
          id: b.id,
          itemId: item.id,
          godownId: b.godown.id,
          batchNumber: b.batchNumber,
          ...(b.lot !== undefined ? { lot: b.lot } : {}),
          expiryDate: b.expiryDate,
          qtyPhysical: b.physical,
          qtyReservedInProgress: b.reserved,
          qtyQuarantinedDamaged: b.quarantined,
        }))
      : [];
  return {
    id: item.id,
    sku: item.sku,
    name: item.name,
    primaryUom: item.primaryUom,
    uomPrecision: item.uomPrecision,
    hsnCode: orEmpty(item.hsnCode),
    gstRate: item.gstRate,
    mrp: item.mrp,
    lastPurchaseRate: item.lastPurchaseRate ?? 0,
    reorderLevel: item.reorderLevel,
    shortCode: item.shortCode ?? null,
    group: orEmpty(item.group),
    tallyName: item.tallyName ?? null,
    wmTallyName: item.wmTallyName ?? null,
    wmLink: item.wmLink ? oneOf(WM_LINKS, item.wmLink, 'MANUAL') : null,
    wmCheck: item.wmCheck ?? false,
    wmNote: item.wmNote ?? null,
    brandId: item.brandId ?? null,
    brand: item.brand ?? null,
    categoryId: item.categoryId ?? null,
    category: item.category ?? null,
    dormant: item.dormant,
    prices: prices(item),
    stock,
    totalAvailable: item.stock.totalAvailable,
    batches,
    nextExpiry: 'nextExpiry' in item ? (item.nextExpiry ?? null) : null,
    // 0.1.0 (A8): the item search's near-expiry badge (the earliest unexpired batch with free stock in the godown asked for);
    // absent on an item read by id, and from an older service
    ...(item.earliestDaysLeft !== undefined ? { earliestExpiry: item.earliestExpiry ?? null, earliestDaysLeft: item.earliestDaysLeft } : {}),
  };
}

// ---------------------------------------------------------------- godowns, companies, numbering

export function toGodown(g: LiveGodown): Godown {
  return {
    id: g.id,
    companyId: g.companyId,
    name: g.name,
    code: g.code,
    address: orEmpty(g.address),
    pincode: orEmpty(g.pincode),
    active: g.isActive,
    tallyPosting: oneOf(TALLY_POSTINGS, g.tallyPosting, 'MAIN_LOCATION'),
    movedTo: g.movedTo ? oneOf(COMPANY_CODES, g.movedTo, 'CTL') : null,
  };
}

export function toCompany(c: LiveCompany): Company {
  return { ...toPrintedCompany(c), id: c.id, tallyName: c.tallyName ?? undefined, pincode: c.pincode ?? undefined, businessTimeZone: c.businessTimeZone };
}

/** The open book's seller block (GET /compliance/companies/current). It has no row id, so the book's code stands in. */
export function toPrintedCompany(c: LivePrintedCompany): Company {
  return {
    id: c.code,
    code: c.code,
    name: c.name,
    gstin: orEmpty(c.gstin),
    pan: orEmpty(c.pan),
    stateCode: orEmpty(c.stateCode),
    address: orEmpty(c.address),
    city: orEmpty(c.city),
    phone: orEmpty(c.phone),
    email: orEmpty(c.email),
    fssai: orEmpty(c.fssai),
    bankName: orEmpty(c.bankName),
    bankBranch: orEmpty(c.bankBranch),
    bankAccount: orEmpty(c.bankAccount),
    bankIfsc: orEmpty(c.bankIfsc),
  };
}

/** The series the screens know, in the API's order; the API's internal series are left out. */
export function toNumberingRows(n: LiveNumbering): NumberingRow[] {
  const rows: NumberingRow[] = [];
  for (const s of n.series) {
    const key = INVOICE_SERIES[s.key] ?? oneOf<EditableSeries | 'NONE'>(SAME_SERIES, s.key, 'NONE');
    if (key === 'NONE') continue;
    rows.push({ key, prefix: s.prefix, label: s.label, next: s.next, preview: s.preview, highestUsed: s.highestUsed, lastUsed: s.lastUsed ?? null });
  }
  return rows;
}

// ---------------------------------------------------------------- the calls, as the screens read them

export const liveMasters = {
  // The directory that names documents: deactivated customers too (M3), so their old orders and invoices keep the details
  customers: async (search: string, signal?: AbortSignal) => (await listCustomers(search, signal, { includeInactive: true })).map(toCustomerView),
  customer: async (customerId: string, signal?: AbortSignal) => toCustomerView(await getCustomer(customerId, signal)),
  // The list carries no batches: they come from GET /inventory/batches (every batch with stock), so the batch pickers
  // (damage, stock documents, transfers) and the near-expiry chips work. `withBatches` is false for a role that may not
  // read them (useItems checks the route's permission), so no refused call is made and items have none (U19). A 403 all
  // the same (the role changed on the server) still gives items without batches.
  items: async (search: string, signal?: AbortSignal, withBatches = true) => {
    const batchRows = withBatches ? listAllBatches(signal).catch((e: { status?: number }) => (e?.status === 403 ? [] : Promise.reject(e))) : Promise.resolve([]);
    const [items, batches] = await Promise.all([listItems(search, signal), batchRows]);
    const byItem = new Map<string, ItemBatch[]>();
    for (const b of batches) {
      const row: ItemBatch = { id: b.id, itemId: b.item.id, godownId: b.godown.id, batchNumber: b.batchNumber, lot: b.lot, expiryDate: b.expiryDate, qtyPhysical: b.physical, qtyReservedInProgress: b.reserved, qtyQuarantinedDamaged: b.quarantined };
      byItem.set(row.itemId, [...(byItem.get(row.itemId) ?? []), row]);
    }
    return items.map((i) => {
      const own = byItem.get(i.id) ?? [];
      // Where the next pick goes: free stock in a batch that has not expired (an expired batch is never allocated)
      const selling = own.filter((b) => b.qtyPhysical - b.qtyReservedInProgress - b.qtyQuarantinedDamaged > 0 && !isExpired(b.expiryDate)).sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
      return { ...toItemView(i), batches: own, nextExpiry: selling[0]?.expiryDate ?? null };
    });
  },
  item: async (itemId: string, signal?: AbortSignal) => toItemView(await getItem(itemId, signal)),
  // Searchable pickers in the screens' shapes: one page of matches per term (billing's order entry, credit notes)
  customerPicker: async (search: string, signal?: AbortSignal) => {
    const r = await searchCustomers(search, signal);
    return { rows: r.rows.map(toCustomerView), total: r.total, capped: r.capped };
  },
  itemPicker: async (search: string, f: { showDormant?: boolean; godownId?: string }, signal?: AbortSignal) => {
    const r = await listItemStockPage({ page: 1, limit: PICKER_PAGE, search, showDormant: f.showDormant ?? false, godownId: f.godownId || undefined }, signal);
    return { rows: r.rows.map(toItemView), total: r.total, capped: r.capped };
  },
  godowns: async (signal?: AbortSignal) => (await listGodowns(signal)).map(toGodown),
  companies: async (signal?: AbortSignal) => (await getCompanies(signal)).map(toCompany),
  // null on a 404: no profile for the book, or a service not yet released with the route. The sheets then fall back
  currentCompany: (signal?: AbortSignal): Promise<Company | null> =>
    getCurrentCompany(signal).then(toPrintedCompany, (e: { status?: number }) => (e?.status === 404 ? null : Promise.reject(e))),
  numbering: async (signal?: AbortSignal) => toNumberingRows(await getNumbering(signal)),
};
