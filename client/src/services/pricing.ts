// A3: price lists, customer prices, rate changes on a line, the margin guard and the invoice discount.
//
// Tally keeps no price lists: every invoice carries a price-level label (Cash & Carry, INSTITUTIONAL, "S" = Lulu) and
// a rate typed by hand. The app keeps one list per level and company (Institutional, Cash & Carry, Retail, Lulu), with
// dated changes, plus a customer's own price for an item, which overrides the level. A line's rate is checked against
// the price that applies:
//  - a different rate needs a reason (presets + a note), audited per line;
//  - more than `rateCutHoldPct` below it holds the order for the supervisor; above it needs a reason only;
//  - below cost holds the order; below `minMarginPct` warns. Cost is the last purchase rate (supplier bills and
//    accepted receiving notes in the book, else the item's purchase rate).
// The invoice discount is one amount after tax (GST on the full value; a separate negative line before the round-off,
// posted to Trade Discount / DISCOUNT ALLOWED). Above billing's limit it holds the order too.
// Cost and margin are only for the supervisor, the MD and purchase: everything billing can read says "below cost"
// or "below minimum margin", never the figure.
import { grossBeforeDiscount, lineAmounts, orderTotals, round2 } from '../lib/calc';
import { parseCsv, toCsv } from '../lib/csv';
import type { CreditNote,
  CustomerPrice, Database, DiscountReason, ItemPrice, ListLevel, PriceApproval, PriceChange, PriceLevel, PriceSource, RateReason, SalesOrder, StockItem, UserRole,
} from '../types';
import { getDb, nowIso, transact, uid } from './db';
import { badRequest, forbidden, notFound } from './errors';
import { filterItems } from './itemMaster';
import { addDays, audit, findCustomer, inr } from './orders';
import { currentActingRole, holds, requireRole } from './roles';
import { parse } from './schemas';
import { rowsByItem } from './stock';
import { z } from 'zod';

export const LIST_LEVELS: ListLevel[] = ['INSTITUTIONAL', 'Cash & Carry', 'Retail', 'Lulu'];

export const LEVEL_LABEL: Record<PriceLevel, string> = { INSTITUTIONAL: 'Institutional', 'Cash & Carry': 'Cash & Carry', Retail: 'Retail', Lulu: 'Lulu (S)', MRP: 'MRP' };

/** The Tally price-level label (UDF) each list stands for; Retail has none (the samples never show it). */
export const LEVEL_TALLY_LABEL: Record<ListLevel, string | null> = { INSTITUTIONAL: 'INSTITUTIONAL', 'Cash & Carry': 'Cash & Carry', Retail: null, Lulu: 'S' };

export const RATE_REASONS: RateReason[] = ['CUSTOMER_AGREED', 'COMPETITOR', 'BULK', 'CLEARANCE', 'DAMAGED_PACK', 'LIST_OUTDATED', 'SCHEME', 'NO_LIST_PRICE', 'OTHER'];
export const RATE_REASON_LABEL: Record<RateReason, string> = {
  CUSTOMER_AGREED: 'Rate agreed with the customer',
  COMPETITOR: 'Matching a competitor',
  BULK: 'Bulk quantity',
  CLEARANCE: 'Short expiry / clearance',
  DAMAGED_PACK: 'Damaged packaging',
  LIST_OUTDATED: 'List price out of date',
  SCHEME: 'Scheme or promotion',
  NO_LIST_PRICE: 'No list price yet',
  OTHER: 'Other (note)',
};

export const DISCOUNT_REASONS: DiscountReason[] = ['PROMPT_PAYMENT', 'CUSTOMER_AGREED', 'SHORT_OR_DAMAGED', 'ROUNDING', 'SCHEME', 'OTHER'];
export const DISCOUNT_REASON_LABEL: Record<DiscountReason, string> = {
  PROMPT_PAYMENT: 'Prompt payment',
  CUSTOMER_AGREED: 'Agreed with the customer',
  SHORT_OR_DAMAGED: 'Short or damaged supply',
  ROUNDING: 'Rounding for the customer',
  SCHEME: 'Scheme or promotion',
  OTHER: 'Other (note)',
};

/** Who may see cost and margin %. */
export const COST_ROLES: UserRole[] = ['ADMIN', 'MANAGEMENT', 'PURCHASE'];
/** Who may edit the price lists (the MD views them). Customer prices: the supervisor only. */
export const PRICE_EDIT_ROLES: UserRole[] = ['ADMIN', 'PURCHASE'];

/**
 * Cost and margin % are for the supervisor, the MD and purchase. Someone who holds one of those roles and also
 * billing (Divya R) sees cost only while acting as the cost role, never on the billing desk.
 */
export const canSeeCost = (db: Readonly<Database>, actorId: string) => {
  const u = db.users.find((x) => x.id === actorId);
  const acting = currentActingRole();
  if (acting && holds(u, acting)) return COST_ROLES.includes(acting);
  return COST_ROLES.some((r) => holds(u, r));
};

const today = () => new Date().toLocaleDateString('en-CA');
const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const EPS = 0.004;

// ---------------------------------------------------------------------------
// Prices in force
// ---------------------------------------------------------------------------

/** The list row in force for an item and level on a day (latest `effectiveFrom` on or before it). */
export function priceRow(db: Readonly<Database>, itemId: string, level: ListLevel, date = today()): ItemPrice | null {
  let best: ItemPrice | null = null;
  for (const p of rowsByItem(db.prices).get(itemId) ?? []) {
    if (p.priceLevel !== level || (p.effectiveFrom ?? '') > date) continue;
    if (!best || (p.effectiveFrom ?? '') >= (best.effectiveFrom ?? '')) best = p;
  }
  return best;
}

/** The next scheduled change (a row dated after the day), if any. */
export function scheduledRow(db: Readonly<Database>, itemId: string, level: ListLevel, date = today()): ItemPrice | null {
  return (
    (rowsByItem(db.prices).get(itemId) ?? [])
      .filter((p) => p.priceLevel === level && (p.effectiveFrom ?? '') > date)
      .sort((a, b) => (a.effectiveFrom ?? '').localeCompare(b.effectiveFrom ?? ''))[0] ?? null
  );
}

/** The level price of an item (MRP = the item's MRP); null = none on the list. */
export function levelPrice(db: Readonly<Database>, item: Pick<StockItem, 'id' | 'mrp'>, level: PriceLevel, date = today()): number | null {
  if (level === 'MRP') return item.mrp > 0 ? item.mrp : null;
  return priceRow(db, item.id, level, date)?.unitPrice ?? null;
}

/** Every level's price in force for an item (the item view's `prices`). */
export function pricesInForce(db: Readonly<Database>, item: StockItem, date = today()): Record<string, number> {
  const out: Record<string, number> = { MRP: item.mrp };
  for (const level of LIST_LEVELS) {
    const p = priceRow(db, item.id, level, date);
    if (p) out[level] = p.unitPrice;
  }
  return out;
}

const cpIndex = new WeakMap<readonly CustomerPrice[], Map<string, CustomerPrice>>();
function customerPriceMap(db: Readonly<Database>) {
  const rows = db.customerPrices ?? [];
  let map = cpIndex.get(rows);
  if (!map || map.size !== rows.length) {
    map = new Map(rows.map((r) => [`${r.customerId}|${r.itemId}`, r]));
    cpIndex.set(rows, map);
  }
  return map;
}

export const customerPriceOf = (db: Readonly<Database>, customerId: string, itemId: string) => customerPriceMap(db).get(`${customerId}|${itemId}`) ?? null;

export interface Applicable {
  source: PriceSource;
  price: number | null;
  /** A customer price's provenance (real data: count and last date of the sampled rate). */
  customer: Pick<CustomerPrice, 'source' | 'sampleCount' | 'lastDate' | 'levelLabel'> | null;
}

/** The price a line's rate is checked against: the customer's own price, else the order's level, else none. */
export function applicablePrice(db: Readonly<Database>, customerId: string, item: Pick<StockItem, 'id' | 'mrp'>, level: PriceLevel, date = today()): Applicable {
  const cp = customerPriceOf(db, customerId, item.id);
  if (cp) return { source: 'CUSTOMER', price: cp.unitPrice, customer: { source: cp.source, sampleCount: cp.sampleCount, lastDate: cp.lastDate, levelLabel: cp.levelLabel } };
  const p = levelPrice(db, item, level, date);
  return p != null ? { source: 'LEVEL', price: p, customer: null } : { source: 'NONE', price: null, customer: null };
}

// ---------------------------------------------------------------------------
// Cost: the last purchase rate in the book
// ---------------------------------------------------------------------------

const costIndex = new WeakMap<object, Map<string, { at: string; rate: number }>>();

/**
 * Cost per unit: the latest purchase rate in the book — a supplier bill line (not an opening or cancelled bill) or
 * an accepted receiving note line (its PO rate) — else the item's purchase rate (Tally's in real mode, the seed's
 * estimate in demo).
 */
export function costOf(db: Readonly<Database>, itemId: string): number {
  let map = costIndex.get(db.purchaseBills);
  if (!map) {
    map = new Map();
    const put = (id: string, at: string, rate: number) => {
      const cur = map!.get(id);
      if (rate > 0 && (!cur || at >= cur.at)) map!.set(id, { at, rate });
    };
    const poLine = new Map(db.purchaseOrders.flatMap((po) => po.lines.map((l) => [l.id, l] as const)));
    for (const g of db.goodsReceipts) {
      if (g.status !== 'INSPECTED') continue;
      for (const l of g.lines) if ((l.acceptedQty ?? 0) > 0) put(l.itemId, g.inspectedAt ?? g.createdAt, poLine.get(l.poLineId)?.rate ?? 0);
    }
    for (const b of db.purchaseBills) {
      if (b.status === 'OPENING' || b.status === 'CANCELLED') continue;
      for (const l of b.lines) put(l.itemId, b.createdAt, l.rate);
    }
    costIndex.set(db.purchaseBills, map);
  }
  return map.get(itemId)?.rate ?? db.items.find((i) => i.id === itemId)?.lastPurchaseRate ?? 0;
}

// ---------------------------------------------------------------------------
// The check on an order's lines and discount
// ---------------------------------------------------------------------------

export interface PriceLineInput {
  lineId?: string;
  itemId: string;
  quantity: number;
  unitPrice: number;
  rateReason?: RateReason | null;
  rateNote?: string | null;
}

export interface PriceCheckInput {
  customerId: string;
  priceLevel: PriceLevel;
  isInterState?: boolean;
  items: PriceLineInput[];
  extraCharges?: number;
  discountAmount?: number;
  discountReason?: DiscountReason | null;
  discountNote?: string | null;
}

export interface LineCheck {
  index: number;
  lineId: string | null;
  itemId: string;
  name: string;
  rate: number;
  listPrice: number | null;
  source: PriceSource;
  customer: Applicable['customer'];
  /** Rate against the price that applies, in % (negative = below); null when there is none. */
  deviationPct: number | null;
  needsReason: boolean;
  reasonMissing: boolean;
  /** More than the setting below the price that applies: held for the supervisor. */
  cutHold: boolean;
  above: boolean;
  belowCost: boolean;
  belowMinMargin: boolean;
  /** Only for the supervisor, the MD and purchase (stripped for everyone else). */
  cost?: number;
  marginPct?: number | null;
}

export interface DiscountCheck {
  amount: number;
  reason: DiscountReason | null;
  note: string | null;
  /** Invoice value before the discount (taxable + GST + freight). */
  gross: number;
  pct: number | null;
  limitAmount: number;
  limitPct: number;
  /** The largest discount billing may give on this invoice without approval (null = no limit set). */
  allowed: number | null;
  over: boolean;
  reasonMissing: boolean;
}

export interface PriceCheck {
  lines: LineCheck[];
  discount: DiscountCheck;
  needsApproval: boolean;
  /** Why the order needs the supervisor — wording billing may read (no cost). */
  holdReasons: string[];
  /** Below the minimum margin (warnings only). */
  warnings: string[];
  /** Reasons still to give before the order can be submitted. */
  missing: string[];
  /** The settings the check used (shown on screen). */
  rules: { rateCutHoldPct: number; minMarginPct: number };
}

const SOURCE_WORD: Record<PriceSource, string> = { CUSTOMER: 'customer', LEVEL: 'list', NONE: '' };

export function limitText(s: Pick<Database['settings'], 'discountLimitAmount' | 'discountLimitPct'>) {
  const parts = [s.discountLimitAmount > 0 ? inr(s.discountLimitAmount) : null, s.discountLimitPct > 0 ? `${s.discountLimitPct}% of the invoice` : null].filter(Boolean);
  return parts.length ? parts.join(' and ') : 'no limit';
}

/** Runs the price rules on a set of lines and a discount (no writes). */
export function checkPrices(db: Readonly<Database>, input: PriceCheckInput, date = today()): PriceCheck {
  const s = db.settings;
  const cutPct = s.rateCutHoldPct ?? 5;
  const minMargin = s.minMarginPct ?? 3;
  const level = input.priceLevel;
  const lines: LineCheck[] = input.items.map((l, index) => {
    const item = db.items.find((i) => i.id === l.itemId);
    if (!item) throw notFound(`Item ${l.itemId}`);
    const ap = applicablePrice(db, input.customerId, item, level, date);
    const rate = round2(l.unitPrice);
    const list = ap.price;
    const needsReason = list == null || Math.abs(rate - list) > EPS;
    const note = l.rateNote?.trim() ?? '';
    const reasonMissing = needsReason && (!l.rateReason || (l.rateReason === 'OTHER' && note.length < 3));
    const cost = costOf(db, item.id);
    const marginPct = rate > 0 ? round2(((rate - cost) / rate) * 100) : null;
    const belowCost = cost > 0 && rate < cost - EPS;
    return {
      index, lineId: l.lineId ?? null, itemId: item.id, name: item.name, rate, listPrice: list, source: ap.source, customer: ap.customer,
      deviationPct: list ? round2(((rate - list) / list) * 100) : null,
      needsReason, reasonMissing,
      cutHold: list != null && rate < list * (1 - cutPct / 100) - EPS,
      above: list != null && rate > list + EPS,
      belowCost,
      belowMinMargin: !belowCost && cost > 0 && marginPct != null && marginPct < minMargin,
      cost, marginPct,
    };
  });

  const totals = orderTotals(input.items.map((l) => {
    const item = db.items.find((i) => i.id === l.itemId)!;
    return lineAmounts(l.quantity, l.unitPrice, item.gstRate, !!input.isInterState);
  }), input.extraCharges ?? 0, 0);
  const gross = grossBeforeDiscount(totals);
  const amount = round2(input.discountAmount ?? 0);
  const limits = [s.discountLimitAmount > 0 ? s.discountLimitAmount : null, s.discountLimitPct > 0 ? round2((gross * s.discountLimitPct) / 100) : null].filter((x): x is number => x != null);
  const allowed = limits.length ? Math.min(...limits) : null;
  const dNote = input.discountNote?.trim() ?? '';
  const discount: DiscountCheck = {
    amount, reason: input.discountReason ?? null, note: dNote || null, gross, pct: gross > 0 ? round2((amount / gross) * 100) : null,
    limitAmount: s.discountLimitAmount ?? 0, limitPct: s.discountLimitPct ?? 0, allowed,
    over: amount > 0 && allowed != null && amount > allowed + EPS,
    reasonMissing: amount > 0 && (!input.discountReason || (input.discountReason === 'OTHER' && dNote.length < 3)),
  };

  const holdReasons: string[] = [];
  const warnings: string[] = [];
  const missing: string[] = [];
  for (const l of lines) {
    if (l.cutHold) holdReasons.push(`${l.name}: ${inr(l.rate)} is ${Math.abs(l.deviationPct!)}% below the ${SOURCE_WORD[l.source]} price ${inr(l.listPrice!)} (more than ${cutPct}%)`);
    if (l.belowCost) holdReasons.push(`${l.name}: ${inr(l.rate)} is below cost`);
    if (l.belowMinMargin) warnings.push(`${l.name}: below the minimum margin (${minMargin}%)`);
    if (l.reasonMissing) missing.push(l.listPrice == null ? `${l.name}: no list price — choose a reason for the rate typed` : `${l.name}: ${inr(l.rate)} differs from the ${SOURCE_WORD[l.source]} price ${inr(l.listPrice)} — choose a reason`);
  }
  if (discount.over) holdReasons.push(`Discount ${inr(amount)} (${discount.pct}% of the invoice) is above billing's limit of ${limitText(s)}`);
  if (discount.reasonMissing) missing.push('Discount: choose a reason');
  if (amount > 0 && amount >= gross) missing.push('Discount: it must be less than the invoice value');
  return { lines, discount, needsApproval: holdReasons.length > 0, holdReasons, warnings, missing, rules: { rateCutHoldPct: cutPct, minMarginPct: minMargin } };
}

/** The check as `actorId` may see it: cost and margin % only for the supervisor, the MD and purchase. */
export function forViewer(db: Readonly<Database>, check: PriceCheck, actorId: string): PriceCheck {
  if (canSeeCost(db, actorId)) return check;
  return { ...check, lines: check.lines.map(({ cost: _c, marginPct: _m, ...l }) => l) };
}

/** The check for a saved order. */
export function checkOrder(db: Readonly<Database>, o: SalesOrder): PriceCheck {
  return checkPrices(db, {
    customerId: o.customerId, priceLevel: o.priceLevel, isInterState: o.isInterState,
    items: o.items.map((l) => ({ lineId: l.id, itemId: l.itemId, quantity: l.requestedQty, unitPrice: l.unitPrice, rateReason: l.rateReason ?? null, rateNote: l.rateNote ?? null })),
    extraCharges: o.extraCharges, discountAmount: o.discountAmount ?? 0, discountReason: o.discountReason ?? null, discountNote: o.discountNote ?? null,
  });
}

/** True when the supervisor's approval covers every exception: the same or higher rates, the same or a lower discount. */
export function approvalCovers(approval: PriceApproval | null | undefined, check: PriceCheck) {
  if (!check.needsApproval) return true;
  if (!approval) return false;
  const linesOk = check.lines.filter((l) => l.cutHold || l.belowCost).every((l) => approval.lines.some((a) => a.itemId === l.itemId && l.rate >= a.rate - EPS));
  return linesOk && (!check.discount.over || check.discount.amount <= approval.discount + EPS);
}

/** POST /api/pricing/preview — order entry's live check (reasons, holds, warnings; cost only for those roles). */
export function pricePreview(input: PriceCheckInput, actorId: string) {
  const db = getDb();
  const customer = db.customers.find((c) => c.id === input.customerId);
  const isInterState = customer ? customer.stateCode !== db.settings.companyStateCode : !!input.isInterState;
  return forViewer(db, checkPrices(db, { ...input, isInterState }), actorId);
}

/** GET /api/orders/:id/price-review — the supervisor's view of a price hold: each line's cost, rate and margin. */
export function priceReview(orderId: string, actorId: string) {
  const db = getDb();
  if (!canSeeCost(db, actorId)) throw forbidden('Only the supervisor, the MD and purchase see cost and margin');
  const o = db.orders.find((x) => x.id === orderId);
  if (!o) throw notFound(`Order ${orderId}`);
  const check = checkOrder(db, o);
  return { check, approval: o.priceApproval ?? null, holdReasons: o.priceHoldReasons ?? [] };
}

// ---------------------------------------------------------------------------
// Price lists (Rules & settings → Price lists): supervisor or purchase edit, the MD views
// ---------------------------------------------------------------------------

export interface PriceListRow {
  item: Pick<StockItem, 'id' | 'sku' | 'name' | 'tallyName' | 'brand' | 'category' | 'primaryUom' | 'gstRate' | 'mrp' | 'dormant' | 'shortCode'>;
  levels: Record<ListLevel, { price: number | null; effectiveFrom: string | null; source: ItemPrice['source'] | null; sampledAt: string | null; scheduled: { price: number; effectiveFrom: string } | null }>;
  customerPrices: number;
}

export interface PriceListQuery {
  search?: string;
  brand?: string;
  category?: string;
  /** Only items with no price on this level. */
  blankOn?: ListLevel;
  showDormant?: boolean;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** GET /api/price-lists — every item with its price per level (in force today and the next scheduled change). */
export function priceLists(q: PriceListQuery = {}) {
  const db = getDb();
  const date = today();
  const tokens = (q.search ?? '').toLowerCase().split(/\s+/).filter(Boolean).map(norm);
  const cpCount = new Map<string, number>();
  for (const c of db.customerPrices ?? []) cpCount.set(c.itemId, (cpCount.get(c.itemId) ?? 0) + 1);
  const items = filterItems(db.items, { brand: q.brand, category: q.category, showDormant: q.showDormant ?? true }).filter((i) => {
    const hay = [i.name, i.sku, i.tallyName ?? '', i.shortCode ?? ''].map(norm).join('|');
    return tokens.every((t) => hay.includes(t));
  });
  const rows: PriceListRow[] = items.map((i) => ({
    item: { id: i.id, sku: i.sku, name: i.name, tallyName: i.tallyName ?? null, brand: i.brand ?? null, category: i.category ?? null, primaryUom: i.primaryUom, gstRate: i.gstRate, mrp: i.mrp, dormant: i.dormant ?? false, shortCode: i.shortCode },
    levels: Object.fromEntries(
      LIST_LEVELS.map((level) => {
        const row = priceRow(db, i.id, level, date);
        const next = scheduledRow(db, i.id, level, date);
        return [level, {
          price: row?.unitPrice ?? null, effectiveFrom: row?.effectiveFrom ?? null, source: row?.source ?? null, sampledAt: row?.sampledAt ?? null,
          scheduled: next ? { price: next.unitPrice, effectiveFrom: next.effectiveFrom! } : null,
        }];
      }),
    ) as PriceListRow['levels'],
    customerPrices: cpCount.get(i.id) ?? 0,
  }));
  const filtered = q.blankOn ? rows.filter((r) => r.levels[q.blankOn!].price == null) : rows;
  const blank = Object.fromEntries(LIST_LEVELS.map((l) => [l, rows.filter((r) => r.levels[l].price == null).length])) as Record<ListLevel, number>;
  return { rows: filtered, total: db.items.length, blank, date };
}

const levelSchema = z.enum(['INSTITUTIONAL', 'Cash & Carry', 'Retail', 'Lulu']);
const setPriceSchema = z.object({
  itemId: z.string().min(1),
  level: levelSchema,
  price: z.number({ invalid_type_error: 'Enter the price' }).finite().positive('The price must be more than zero'),
  effectiveFrom: z.string().regex(isoDate, 'Use a YYYY-MM-DD date'),
  reason: z.string().trim().min(3, 'Give a reason for the change'),
});

/** Records one list change (history row) and applies it: a row for that date is replaced, else added. */
function applyListPrice(db: Database, item: StockItem, level: ListLevel, price: number, effectiveFrom: string, reason: string | null, source: 'MANUAL' | 'CSV', actorId: string) {
  const date = today();
  const old = priceRow(db, item.id, level, effectiveFrom)?.unitPrice ?? null;
  const from = effectiveFrom <= date ? date : effectiveFrom;
  const same = db.prices.find((p) => p.itemId === item.id && p.priceLevel === level && (p.effectiveFrom ?? '') === from);
  if (same) Object.assign(same, { unitPrice: round2(price), source });
  else db.prices.push({ id: uid('price'), itemId: item.id, priceLevel: level, unitPrice: round2(price), effectiveFrom: from, source });
  const change: PriceChange = { id: uid('pch'), itemId: item.id, priceLevel: level, customerId: null, oldPrice: old, newPrice: round2(price), effectiveFrom: from, reason, source, by: actorId, at: nowIso() };
  db.priceChanges.push(change);
  return change;
}

/** PUT /api/price-lists/:itemId — one item's price on one list, from a date (today or later). */
export function setListPrice(input: unknown, actorId: string) {
  const body = parse(setPriceSchema, input);
  return transact((db) => {
    requireRole(db, actorId, PRICE_EDIT_ROLES, 'Only the supervisor or purchase can change price lists');
    const item = db.items.find((i) => i.id === body.itemId);
    if (!item) throw notFound(`Item ${body.itemId}`);
    if (body.effectiveFrom < today()) throw badRequest('PAST_DATE', 'A price change takes effect today or later; it cannot be back-dated.');
    const c = applyListPrice(db, item, body.level, body.price, body.effectiveFrom, body.reason, 'MANUAL', actorId);
    const when = c.effectiveFrom === today() ? 'from today' : `from ${c.effectiveFrom}`;
    audit(db, actorId, null, 'PRICE_CHANGED', `${item.name} · ${LEVEL_LABEL[body.level]}: ${c.oldPrice != null ? inr(c.oldPrice) : 'no price'} → ${inr(c.newPrice!)} ${when}: ${body.reason}`, { itemId: item.id });
    return c;
  });
}

/** DELETE /api/price-lists/:itemId/scheduled — cancels a change that has not taken effect yet. */
export function cancelScheduledPrice(input: unknown, actorId: string) {
  const body = parse(z.object({ itemId: z.string(), level: levelSchema, effectiveFrom: z.string().regex(isoDate) }), input);
  return transact((db) => {
    requireRole(db, actorId, PRICE_EDIT_ROLES, 'Only the supervisor or purchase can change price lists');
    if (body.effectiveFrom <= today()) throw badRequest('IN_FORCE', 'That price is already in force: change it instead.');
    const row = db.prices.find((p) => p.itemId === body.itemId && p.priceLevel === body.level && p.effectiveFrom === body.effectiveFrom);
    if (!row) throw notFound('Scheduled price');
    const item = db.items.find((i) => i.id === body.itemId)!;
    db.prices = db.prices.filter((p) => p !== row);
    db.priceChanges.push({ id: uid('pch'), itemId: item.id, priceLevel: body.level, customerId: null, oldPrice: row.unitPrice, newPrice: null, effectiveFrom: body.effectiveFrom, reason: 'Scheduled change cancelled', source: 'MANUAL', by: actorId, at: nowIso() });
    audit(db, actorId, null, 'PRICE_SCHEDULE_CANCELLED', `${item.name} · ${LEVEL_LABEL[body.level]}: the change to ${inr(row.unitPrice)} from ${body.effectiveFrom} was cancelled`, { itemId: item.id });
    return { ok: true };
  });
}

/** GET /api/price-lists/:itemId/history — every change to the item's list and customer prices, newest first. */
export function priceHistory(itemId: string) {
  const db = getDb();
  const item = db.items.find((i) => i.id === itemId);
  if (!item) throw notFound(`Item ${itemId}`);
  const name = (id: string | null) => (id ? db.customers.find((c) => c.id === id)?.name ?? id : null);
  const user = (id: string) => db.users.find((u) => u.id === id)?.fullName ?? id;
  return {
    item: { id: item.id, name: item.name, sku: item.sku },
    origins: LIST_LEVELS.map((level) => {
      const first = (rowsByItem(db.prices).get(item.id) ?? []).filter((p) => p.priceLevel === level && (p.source === 'SEED' || p.source === 'SAMPLES' || !p.source))[0];
      return { level, price: first?.unitPrice ?? null, source: first?.source ?? null, sampledAt: first?.sampledAt ?? null };
    }),
    changes: db.priceChanges
      .filter((c) => c.itemId === itemId)
      .sort((a, b) => b.at.localeCompare(a.at))
      .map((c) => ({ ...c, customerName: name(c.customerId), byName: user(c.by) })),
  };
}

// ---- CSV export / import --------------------------------------------------

const CSV_LEVEL_COLUMN: Record<ListLevel, string> = { INSTITUTIONAL: 'institutional', 'Cash & Carry': 'cash_and_carry', Retail: 'retail', Lulu: 'lulu' };
export const PRICE_CSV_COLUMNS = ['sku', 'tally_name', 'item', 'brand', 'category', 'unit', ...LIST_LEVELS.map((l) => CSV_LEVEL_COLUMN[l]), 'effective_from'];

/** GET /api/price-lists.csv — today's prices, one row per item, a column per list (blank = no price). */
export function exportPriceCsv() {
  const db = getDb();
  const date = today();
  const rows = db.items.map((i) => [
    i.sku, i.tallyName ?? (i.wmLink === 'WM_ONLY' ? i.wmTallyName : null) ?? '', i.name, i.brand ?? '', i.category ?? '', i.primaryUom,
    ...LIST_LEVELS.map((l) => priceRow(db, i.id, l, date)?.unitPrice ?? null), '',
  ]);
  return toCsv(PRICE_CSV_COLUMNS, rows, [undefined, undefined, undefined, undefined, undefined, undefined, 2, 2, 2, 2, undefined]);
}

/**
 * GET /api/price-lists/sample.csv — a CSV to copy: three example rows from this book's items, showing each way a row
 * may be written (one price today; every list from tomorrow; the item by name, no SKU). Every row passes the import's
 * checks. The prices are examples (2% above today's, ₹100 for an item with none), never derived from cost.
 */
export function priceSampleCsv() {
  const db = getDb();
  const date = today();
  const tomorrow = addDays(date, 1);
  const current = (itemId: string, level: ListLevel) => priceRow(db, itemId, level, date)?.unitPrice ?? null;
  const example = (itemId: string, level: ListLevel) => round2((current(itemId, level) ?? current(itemId, 'Cash & Carry') ?? 100) * 1.02);
  const hasPrice = (i: StockItem) => current(i.id, 'Cash & Carry') != null;
  const [a, b, c] = [...db.items.filter(hasPrice), ...db.items.filter((i) => !hasPrice(i))];
  const describe = (i: StockItem) => [i.tallyName ?? (i.wmLink === 'WM_ONLY' ? i.wmTallyName : null) ?? '', i.name, i.brand ?? '', i.category ?? '', i.primaryUom];
  const prices = (i: StockItem, levels: readonly ListLevel[]) => LIST_LEVELS.map((l) => (levels.includes(l) ? example(i.id, l) : null));
  const rows = [
    a && [a.sku, ...describe(a), ...prices(a, ['Cash & Carry']), ''],
    b && [b.sku, ...describe(b), ...prices(b, LIST_LEVELS), tomorrow],
    c && ['', ...describe(c), ...prices(c, ['Lulu']), ''],
  ].filter((r) => !!r);
  return toCsv(PRICE_CSV_COLUMNS, rows, [undefined, undefined, undefined, undefined, undefined, undefined, 2, 2, 2, 2, undefined]);
}

export interface PriceImportRow {
  line: number;
  ok: boolean;
  error: string | null;
  itemId: string | null;
  item: string;
  changes: { level: ListLevel; old: number | null; price: number; effectiveFrom: string }[];
}

export interface PriceImportPreview {
  rows: PriceImportRow[];
  valid: number;
  invalid: number;
  changes: number;
  unchanged: number;
}

function readPriceCsv(db: Readonly<Database>, text: string): PriceImportPreview {
  const grid = parseCsv(text);
  if (!grid.length) throw badRequest('EMPTY_FILE', 'The file is empty: export the price list, edit it and upload it again.');
  const header = grid[0].map((h) => h.trim().toLowerCase().replace(/^﻿/, '').replace(/[\s-]+/g, '_').replace(/&/g, 'and'));
  const levelCols = LIST_LEVELS.filter((l) => header.includes(CSV_LEVEL_COLUMN[l]));
  if (!header.includes('sku') && !header.includes('tally_name') && !header.includes('item')) throw badRequest('BAD_HEADER', 'The first row must name the columns: sku (or tally_name / item) and at least one price column.');
  if (!levelCols.length) throw badRequest('BAD_HEADER', `Add at least one price column: ${LIST_LEVELS.map((l) => CSV_LEVEL_COLUMN[l]).join(', ')}.`);
  const col = (r: string[], name: string) => (header.indexOf(name) >= 0 ? (r[header.indexOf(name)] ?? '').trim() : '');
  const date = today();
  const seen = new Set<string>();
  const rows: PriceImportRow[] = [];
  let unchanged = 0;
  grid.slice(1).forEach((r, i) => {
    const line = i + 2;
    const ref = col(r, 'sku') || col(r, 'tally_name') || col(r, 'item');
    const k = norm(ref);
    const item = db.items.find((x) => norm(x.sku) === k) ?? db.items.find((x) => norm(x.tallyName ?? '') === k || norm(x.wmTallyName ?? '') === k) ?? db.items.find((x) => norm(x.name) === k);
    const fail = (error: string) => rows.push({ line, ok: false, error, itemId: item?.id ?? null, item: item?.name ?? ref, changes: [] });
    if (!ref) return fail('No SKU, Tally name or item');
    if (!item) return fail(`Unknown item "${ref}"`);
    if (seen.has(item.id)) return fail(`${item.name} is listed twice`);
    seen.add(item.id);
    const from = col(r, 'effective_from') || date;
    if (!isoDate.test(from) || Number.isNaN(Date.parse(from))) return fail(`Bad effective_from "${from}" (use YYYY-MM-DD)`);
    if (from < date) return fail(`effective_from ${from} is in the past`);
    const changes: PriceImportRow['changes'] = [];
    for (const level of levelCols) {
      const raw = col(r, CSV_LEVEL_COLUMN[level]).replace(/[₹,\s]/g, '');
      if (!raw) continue; // blank = leave the price as it is
      const price = Number(raw);
      if (!Number.isFinite(price) || price <= 0) return fail(`${CSV_LEVEL_COLUMN[level]}: "${raw}" is not a price above zero`);
      if (Math.round(price * 100) !== Math.round(price * 1e6) / 1e4) return fail(`${CSV_LEVEL_COLUMN[level]}: at most 2 decimals`);
      const old = priceRow(db, item.id, level, from)?.unitPrice ?? null;
      if (old != null && Math.abs(old - price) < EPS) continue;
      changes.push({ level, old, price: round2(price), effectiveFrom: from });
    }
    if (!changes.length) unchanged++;
    rows.push({ line, ok: true, error: null, itemId: item.id, item: item.name, changes });
  });
  const valid = rows.filter((r) => r.ok).length;
  return { rows, valid, invalid: rows.length - valid, changes: rows.reduce((s, r) => s + r.changes.length, 0), unchanged };
}

/** POST /api/price-lists/import/preview — every row checked; nothing is saved. */
export const previewPriceCsv = (text: string) => readPriceCsv(getDb(), text);

/** POST /api/price-lists/import — applies a file with no refused rows (one audit entry, a history row per change). */
export function importPriceCsv(text: string, input: unknown, actorId: string) {
  const { reason } = parse(z.object({ reason: z.string().trim().min(3, 'Give a reason for the import') }), input);
  return transact((db) => {
    requireRole(db, actorId, PRICE_EDIT_ROLES, 'Only the supervisor or purchase can change price lists');
    const p = readPriceCsv(db, text);
    if (p.invalid) throw badRequest('ROWS_REFUSED', `${p.invalid} row(s) are refused (first: line ${p.rows.find((r) => !r.ok)!.line}, ${p.rows.find((r) => !r.ok)!.error}). Fix the file and upload it again.`);
    if (!p.changes) throw badRequest('NO_CHANGES', 'The file changes no price.');
    for (const r of p.rows) {
      const item = db.items.find((i) => i.id === r.itemId)!;
      for (const c of r.changes) applyListPrice(db, item, c.level, c.price, c.effectiveFrom, reason, 'CSV', actorId);
    }
    const byLevel = LIST_LEVELS.map((l) => [l, p.rows.reduce((s, r) => s + r.changes.filter((c) => c.level === l).length, 0)] as const).filter(([, n]) => n);
    audit(db, actorId, null, 'PRICE_LIST_IMPORTED', `${p.changes} price(s) changed on ${p.rows.filter((r) => r.changes.length).length} item(s) from a CSV (${byLevel.map(([l, n]) => `${LEVEL_LABEL[l]} ${n}`).join(', ')}): ${reason}`);
    return { changes: p.changes, items: p.rows.filter((r) => r.changes.length).length };
  });
}

// ---------------------------------------------------------------------------
// Customer prices: the supervisor adds, edits or removes them (audited)
// ---------------------------------------------------------------------------

/** GET /api/customers/:id/prices — the customer's own prices beside the list price at their level. */
export function customerPrices(customerId: string) {
  const db = getDb();
  const c = findCustomer(db as Database, customerId);
  return (db.customerPrices ?? [])
    .filter((p) => p.customerId === customerId)
    .map((p) => {
      const item = db.items.find((i) => i.id === p.itemId)!;
      return { ...p, item: { id: item.id, sku: item.sku, name: item.name, primaryUom: item.primaryUom }, levelPrice: levelPrice(db, item, c.defaultPriceLevel), level: c.defaultPriceLevel };
    })
    .sort((a, b) => a.item.name.localeCompare(b.item.name));
}

const customerPriceSchema = z.object({
  customerId: z.string().min(1),
  itemId: z.string().min(1, 'Choose an item'),
  price: z.number({ invalid_type_error: 'Enter the price' }).finite().positive('The price must be more than zero'),
  reason: z.string().trim().min(3, 'Give a reason'),
});

/** PUT /api/customers/:id/prices/:itemId — the supervisor sets a customer's price for an item. */
export function setCustomerPrice(input: unknown, actorId: string) {
  const body = parse(customerPriceSchema, input);
  return transact((db) => {
    requireRole(db, actorId, ['ADMIN'], 'Only the supervisor can set customer prices');
    const c = findCustomer(db, body.customerId);
    const item = db.items.find((i) => i.id === body.itemId);
    if (!item) throw notFound(`Item ${body.itemId}`);
    const cur = (db.customerPrices ??= []).find((p) => p.customerId === c.id && p.itemId === item.id);
    const old = cur?.unitPrice ?? null;
    const price = round2(body.price);
    if (cur) Object.assign(cur, { unitPrice: price, source: 'MANUAL', updatedBy: actorId, updatedAt: nowIso() });
    else db.customerPrices.push({ id: uid('cpr'), customerId: c.id, itemId: item.id, unitPrice: price, source: 'MANUAL', sampleCount: null, lastDate: null, levelLabel: null, updatedBy: actorId, updatedAt: nowIso() });
    db.priceChanges.push({ id: uid('pch'), itemId: item.id, priceLevel: null, customerId: c.id, oldPrice: old, newPrice: price, effectiveFrom: today(), reason: body.reason, source: 'MANUAL', by: actorId, at: nowIso() });
    audit(db, actorId, null, 'CUSTOMER_PRICE_SET', `${c.name} · ${item.name}: ${old != null ? inr(old) : 'no customer price'} → ${inr(price)}: ${body.reason}`, { customerId: c.id, itemId: item.id });
    return { ok: true };
  });
}

/** DELETE /api/customers/:id/prices/:itemId — the level price applies again. */
export function removeCustomerPrice(input: unknown, actorId: string) {
  const body = parse(customerPriceSchema.pick({ customerId: true, itemId: true, reason: true }), input);
  return transact((db) => {
    requireRole(db, actorId, ['ADMIN'], 'Only the supervisor can remove customer prices');
    const c = findCustomer(db, body.customerId);
    const cur = (db.customerPrices ?? []).find((p) => p.customerId === c.id && p.itemId === body.itemId);
    if (!cur) throw notFound('Customer price');
    const item = db.items.find((i) => i.id === body.itemId)!;
    db.customerPrices = db.customerPrices.filter((p) => p !== cur);
    db.priceChanges.push({ id: uid('pch'), itemId: item.id, priceLevel: null, customerId: c.id, oldPrice: cur.unitPrice, newPrice: null, effectiveFrom: today(), reason: body.reason, source: 'MANUAL', by: actorId, at: nowIso() });
    audit(db, actorId, null, 'CUSTOMER_PRICE_REMOVED', `${c.name} · ${item.name}: customer price ${inr(cur.unitPrice)} removed (the ${LEVEL_LABEL[c.defaultPriceLevel]} price applies): ${body.reason}`, { customerId: c.id, itemId: item.id });
    return { ok: true };
  });
}

// ---------------------------------------------------------------------------
// Margin views (MD dashboard and reports): by item, brand or customer
// ---------------------------------------------------------------------------

export type MarginBy = 'ITEM' | 'BRAND' | 'CUSTOMER';

export interface MarginRow {
  key: string;
  label: string;
  qty: number | null;
  revenue: number;
  cost: number;
  margin: number;
  pct: number | null;
  /** Invoice discounts after tax (by customer only: a discount belongs to an invoice, not an item). */
  discounts: number;
  belowCost: number;
}

/**
 * Gross margin on taxable value (GST, freight and the after-tax discount excluded) against cost, the dashboard's
 * rule, grouped. Rows sorted by margin, lowest first, so thin and negative margins come first.
 */
/**
 * A4: `credits` are the credit notes dated in the period: goods returned take their value and their cost back out (goods flagged
 * as not received keep their cost, because nothing came back); a value-only correction takes value out and leaves cost alone.
 */
export function marginRows(db: Readonly<Database>, orders: readonly SalesOrder[], by: MarginBy, credits: readonly CreditNote[] = []): MarginRow[] {
  const map = new Map<string, MarginRow>();
  const itemOf = (id: string) => db.items.find((i) => i.id === id);
  for (const o of orders) {
    const customer = db.customers.find((c) => c.id === o.customerId);
    for (const l of o.items) {
      const item = itemOf(l.itemId);
      const key = by === 'ITEM' ? l.itemId : by === 'BRAND' ? item?.brand ?? '—' : o.customerId;
      const label = by === 'ITEM' ? item?.name ?? l.itemId : by === 'BRAND' ? item?.brand ?? 'No brand' : customer?.name ?? o.customerId;
      const row = map.get(key) ?? { key, label, qty: by === 'ITEM' ? 0 : null, revenue: 0, cost: 0, margin: 0, pct: null, discounts: 0, belowCost: 0 };
      const cost = costOf(db, l.itemId);
      row.revenue += l.taxableAmount;
      row.cost += l.requestedQty * cost;
      if (row.qty != null) row.qty += l.requestedQty;
      if (cost > 0 && l.unitPrice < cost - EPS) row.belowCost++;
      map.set(key, row);
    }
    if (by === 'CUSTOMER' && (o.discountAmount ?? 0) > 0) {
      const row = map.get(o.customerId);
      if (row) row.discounts += o.discountAmount;
    }
  }
  for (const n of credits) {
    const customer = db.customers.find((c) => c.id === n.customerId);
    for (const l of n.lines) {
      const item = itemOf(l.itemId);
      const key = by === 'ITEM' ? l.itemId : by === 'BRAND' ? item?.brand ?? '—' : n.customerId;
      const label = by === 'ITEM' ? item?.name ?? l.itemId : by === 'BRAND' ? item?.brand ?? 'No brand' : customer?.name ?? n.customerId;
      const row = map.get(key) ?? { key, label, qty: by === 'ITEM' ? 0 : null, revenue: 0, cost: 0, margin: 0, pct: null, discounts: 0, belowCost: 0 };
      const back = (l.qty ?? 0) - (l.notReceivedQty ?? 0);
      row.revenue -= l.taxableAmount;
      row.cost -= back * costOf(db, l.itemId);
      if (row.qty != null) row.qty -= l.qty ?? 0;
      map.set(key, row);
    }
    if (by === 'CUSTOMER' && n.discountAmount > 0) {
      const row = map.get(n.customerId);
      if (row) row.discounts -= n.discountAmount;
    }
  }
  return [...map.values()]
    .map((r) => {
      const revenue = round2(r.revenue);
      const cost = round2(r.cost);
      const margin = round2(revenue - cost);
      return { ...r, qty: r.qty == null ? null : round2(r.qty), revenue, cost, margin, discounts: round2(r.discounts), pct: revenue > 0 ? round2((margin / revenue) * 100) : null };
    })
    .sort((a, b) => (a.pct ?? 0) - (b.pct ?? 0) || a.label.localeCompare(b.label));
}

/** Throws unless the person may see cost (supervisor, MD, purchase). */
export function assertCostViewer(db: Readonly<Database>, actorId: string | undefined) {
  if (!actorId || !canSeeCost(db, actorId)) throw forbidden('Only the supervisor, the MD and purchase see cost and margin');
}
