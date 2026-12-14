// A3: price lists, customer prices, rate changes on a line, the margin guard and the invoice discount: the labels,
// presets and shapes the billing, price-list and margin screens use. The rules themselves run on the API.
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
import type { CustomerPrice, Database, DiscountReason, ItemPrice, ListLevel, PriceLevel, PriceSource, RateReason, StockItem } from '../types';
import { inr } from './orders';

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

export interface Applicable {
  source: PriceSource;
  price: number | null;
  /** A customer price's provenance (real data: count and last date of the sampled rate). */
  customer: Pick<CustomerPrice, 'source' | 'sampleCount' | 'lastDate' | 'levelLabel'> | null;
}

// ---------------------------------------------------------------------------
// The check on an order's lines and discount
// ---------------------------------------------------------------------------

export interface PriceLineInput {
  lineId?: string;
  itemId: string;
  /** 0.1.0 (A6): the line's godown, so the price guard walks that godown's batches, as the order will. */
  godownId?: string | null;
  quantity: number;
  unitPrice: number;
  rateReason?: RateReason | null;
  rateNote?: string | null;
  /** 0.1.0 (A7): the batch chosen for the line (null: earliest expiry) and why a short one is sold anyway. */
  chosenBatchId?: string | null;
  shelfNote?: string | null;
}

export interface PriceCheckInput {
  customerId: string;
  /** The order being edited, when there is one: a deactivated customer already on it is still priced (0.1.0, M3). */
  orderId?: string;
  priceLevel: PriceLevel;
  isInterState?: boolean;
  items: PriceLineInput[];
  extraCharges?: number;
  discountAmount?: number;
  discountReason?: DiscountReason | null;
  discountNote?: string | null;
  /** 0.2.0 D2-52 (D8): the Ship to's state and "third party delivery", so the preview splits the tax as the order will */
  shipToStateCode?: string | null;
  thirdPartyDelivery?: boolean;
}

export interface LineCheck {
  index: number;
  lineId: string | null;
  itemId: string;
  name: string;
  rate: number;
  listPrice: number | null;
  source: PriceSource;
  /** 0.1.0 (P6e): where the price comes from, in words; the level it was read at, and whether that is a fallback of the order's. */
  priceLabel?: string | null;
  priceLevelCode?: string | null;
  fallback?: boolean;
  /** UPDATING: the saved customer price is behind, this is the one that applies now; STOPPED: and its update stopped. */
  priceState?: 'CURRENT' | 'UPDATING' | 'STOPPED';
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
  /**
   * 0.1.0 (A7): the batch chosen for the line and what billing may read of it (its label, expiry and days left; never a
   * cost); `chosenBatch` is null when the chosen batch is not this item's stock at this godown. `shortShelf`: fewer days left
   * than the customer's minimum, so it needs the shelf note and the supervisor's approval.
   */
  chosenBatchId?: string | null;
  chosenBatch?: { batchId: string; label: string; expiryDate: string; daysLeft: number } | null;
  shelfNote?: string | null;
  shortShelf?: boolean;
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

export function limitText(s: Pick<Database['settings'], 'discountLimitAmount' | 'discountLimitPct'>) {
  const parts = [s.discountLimitAmount > 0 ? inr(s.discountLimitAmount) : null, s.discountLimitPct > 0 ? `${s.discountLimitPct}% of the invoice` : null].filter(Boolean);
  return parts.length ? parts.join(' and ') : 'no limit';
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
  brandId?: string;
  categoryId?: string;
  /** Only items with no price on this level. */
  blankOn?: ListLevel;
  showDormant?: boolean;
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

// ---------------------------------------------------------------------------
// Customer prices: the supervisor adds, edits or removes them (audited)
// ---------------------------------------------------------------------------

/** A customer's own price for an item, beside the list price at their level (GET /api/customers/:id/prices). */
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
