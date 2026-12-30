// The billing desk's order routes (order-sales-service, port 4003). Shapes are the real answers, read from the staging
// traces (choice-doc/api-integration/services/order-sales-service/orders.md) and checked against the service's DTOs
// and view mapper. The schemas name only what the app reads; anything else is dropped. Paths come from ./endpoints.ts.
//
// Where the API differs from 01-BILLING-DESK.md (the spec was written before the service; the service is the truth):
// - POST /orders takes `items` and `submitToInventory` (false = draft), not `lines` / `isDraft`; paymentMode is CASH, UPI or
//   CREDIT; channel is INSTITUTIONAL, RETAIL or LULU; priceLevel is a level's code (P6e).
// - A price hold or a credit hold is not an error: POST /orders answers 201 with status PRICE_HOLD or CREDIT_HOLD.
// - The price check answers needsApproval / holdReasons / missing, and per line listPrice and cutHold (no floor price:
//   approval is needed past a % cut, rules.rateCutHoldPct). cost and marginPct come only with pricing:cost_view.
// - POST /orders/counter-sale is { order, payment }. On a 503 the sale is kept: retry POST /orders/:id/counter-complete
//   with the same payment, never enter the sale again.
// - Real error codes: PRICE_REASON 400, ORDER_INSUFFICIENT_STOCK 422, CREDIT_BLOCKED 409, NO_CREDIT 400,
//   PRICE_APPROVAL_NEEDED 409, UNBALANCED / CASH_SHORT / REFERENCE_REQUIRED 400.
// - Release 0.1.0: preview lines carry their godown (A6); order, adjust, counter and preview lines carry the batch choice and
//   shelf note (A7); a counter sale with a short batch is 409 SHELF_LIFE_SHORT; the discrepancy queue's two wrong-batch
//   actions (A7) and the claim tags with their prefill (A10) are at the end of this file.
import { z } from 'zod';
import { request, type Query } from './client';
import { ENDPOINTS, pathOf } from './endpoints';
import { InvoicePartsSchema } from './invoiceParts';
import { PageMetaSchema } from './paging';
import { isApiError, refusesParam } from './errors';
import { isRealDate } from '../lib/time';

const text = z.string().nullish();

export const ORDER_STATUSES = [
  'DRAFT',
  'CREDIT_HOLD',
  'PRICE_HOLD',
  'PENDING_INVENTORY',
  'DISCREPANCY_FLAGGED',
  'RECHECK',
  'VERIFIED',
  'LOADING',
  'LOAD_CHECKED',
  'COMPLETED_COUNTER',
  'ASSIGNED_TO_VEHICLE',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'RETURNED_TO_DEPOT',
  'CANCELLED',
] as const;
const OrderStatusSchema = z.enum(ORDER_STATUSES);

/** The API's price levels (the screens name them INSTITUTIONAL, Cash & Carry, Retail, Lulu, MRP). */
/** A price level's code (0.1.0, P6e: levels are data of each book). */
export type ApiPriceLevel = string;
export type ApiChannel = 'INSTITUTIONAL' | 'RETAIL' | 'LULU';
export type TenderMode = 'CASH' | 'UPI' | 'CARD' | 'BANK' | 'CHEQUE';

// The page path (no cursor sent) and the cursor path answer different pagination objects.
const ListPaginationSchema = z.union([PageMetaSchema, z.object({ limit: z.number(), totalItems: z.null() })]);

// ---------------------------------------------------------------- shared pieces

const CreditCheckSchema = z.object({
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
  utilisationPct: z.number().nullable(),
  previousOutstanding: z.number(),
  newProjectedOutstanding: z.number(),
  creditLimitExceeded: z.boolean(),
  overrideRequired: z.boolean(),
});
export type ApiCreditCheck = z.infer<typeof CreditCheckSchema>;

const WarningSchema = z.object({ code: z.string(), orderId: z.string(), orderNo: z.string(), status: z.string(), at: z.string() });
export type OrderWarning = z.infer<typeof WarningSchema>;

/**
 * Release 0.1.0 (A7): what the godown picked on a WRONG_BATCH line (order-view.mapper.ts toItemView `pickedBatch`), offered as
 * "Use the picked batch". `label` is the service's own "B-125 (lot 2)"; null on any other line.
 */
const PickedBatchSchema = z.object({ batchId: z.string(), batchNumber: z.string().nullable(), lot: z.number().nullable(), label: z.string().nullable() });

/**
 * Release 0.1.0 (A10): a claim tag on an invoiced sale or one of its lines (order-view.mapper.ts toClaimView). `by` is the
 * person's id, `at` an instant. No cost.
 */
export const ClaimSchema = z.object({
  /** The brand by its id in the brands list (M6), and its name as it was tagged. */
  brandId: z.string().nullable(),
  brand: z.string().nullable(),
  supplierId: z.string().nullable(),
  supplierName: z.string().nullable(),
  expectedAmount: z.number(),
  note: z.string().nullable(),
  by: z.string(),
  at: z.string(),
});
export type ApiClaim = z.infer<typeof ClaimSchema>;

const OrderLineSchema = z.object({
  id: z.string(),
  itemId: z.string(),
  sku: z.string(),
  itemName: z.string(),
  uom: z.string(),
  hsnCode: text,
  godownId: z.string(),
  batchId: text,
  requestedQty: z.number(),
  verifiedQty: z.number().nullable(),
  unitPrice: z.number(),
  listPrice: z.number().nullable(),
  priceSource: z.string(),
  rateReason: text,
  rateNote: text,
  gstRate: z.number(),
  taxableAmount: z.number(),
  cgstAmount: z.number(),
  sgstAmount: z.number(),
  igstAmount: z.number(),
  lineTotal: z.number(),
  reservedQty: z.number(),
  isDiscrepancy: z.boolean(),
  discrepancyReason: text,
  discrepancyNotes: text,
  loaded: z.boolean(),
  // Release 0.1.0 (A7): the batch chosen for the line (null: earliest expiry), the reason a short one is sold anyway, and on a
  // WRONG_BATCH line what the godown picked. Optional: an older service leaves them out
  chosenBatchId: text,
  shelfNote: text,
  pickedBatch: PickedBatchSchema.nullish(),
  // Release 0.1.0 (A10): the line's claim tag (GET /orders/:id only)
  claim: ClaimSchema.nullish(),
});

const PriceApprovalSchema = z.object({
  by: z.string(),
  at: z.string(),
  note: z.string(),
  lines: z.array(z.object({ itemId: z.string(), rate: z.number() })),
  discount: z.number(),
  // Release 0.1.0 (A7): the short-shelf batches the approval covers, so those lines are not held again
  shortShelf: z.array(z.object({ orderItemId: z.string(), batchId: z.string() })).nullish(),
});

/** The full order, as POST /orders, the counter sale and GET /orders/:id give it. */
export const ApiOrderSchema = z.object({
  id: z.string(),
  companyId: z.string(),
  orderNo: z.string(),
  invoiceNo: text,
  // D2-40 (0.2.0 step 4-4): CHOICE_ERP made in the app, TALLY typed in Tally and brought in (the "From Tally" badge)
  origin: text,
  channel: z.string(),
  channelReason: text,
  seriesPrefix: z.string(),
  sisterCompany: text,
  customerId: z.string(),
  customerName: z.string(),
  customerGstin: text,
  billingAgentId: z.string(),
  billingOwnerId: z.string(),
  inventoryCheckerId: text,
  priceLevel: z.string(),
  status: OrderStatusSchema,
  priority: z.string(),
  wantedBy: text,
  deliveryRequired: z.boolean(),
  deliveryTripId: text,
  tripNumber: text,
  vehicleReg: text,
  tripStopPriority: z.number().nullish(),
  placeOfSupply: z.string(),
  placeOfSupplyLabel: z.string(),
  isInterState: z.boolean(),
  // Ship to (0.2.0 D2-52, D8): absent from an older answer, null without one
  shipTo: z.object({ name: z.string(), address: text, city: text, pincode: text, stateCode: text, stateLabel: text, gstin: text }).nullish(),
  thirdPartyDelivery: z.boolean().nullish(),
  subtotal: z.number(),
  cgstAmount: z.number(),
  sgstAmount: z.number(),
  igstAmount: z.number(),
  extraCharges: z.number(),
  // Freight's GST at 18% (D2-52, piece 9e); absent from an older answer
  freightCgst: z.number().nullish(),
  freightSgst: z.number().nullish(),
  freightIgst: z.number().nullish(),
  discountAmount: z.number(),
  discountReason: text,
  discountNote: text,
  roundOff: z.number(),
  grandTotal: z.number(),
  priceHoldReasons: z.array(z.string()),
  priceApproval: PriceApprovalSchema.nullish(),
  paymentMode: text,
  paymentReference: text,
  amountReceived: z.number(),
  creditAmount: z.number(),
  creditStatus: text,
  creditReasons: z.array(z.string()),
  creditRequestNote: text,
  creditOverrideApproved: z.boolean(),
  creditOverrideBy: text,
  creditOverrideNote: text,
  creditApprovedAmount: z.number().nullish(),
  receiptNo: text,
  invoicedAt: text,
  // P9: the invoice's business date (YYYY-MM-DD), stored with invoicedAt; null until the order is invoiced
  invoiceDate: z.string().refine(isRealDate, 'a business date, YYYY-MM-DD').nullable(),
  dueDate: text,
  discrepancyNote: text,
  discrepancyFlaggedAt: text,
  discrepancyReasons: z.array(z.string()),
  recheckReason: text,
  recheckRequestedBy: text,
  recheckRequestedAt: text,
  deliveredAt: text,
  podReceiverName: text,
  podPhotoUrl: text,
  podNotes: text,
  podGeo: text,
  deliveredByDriverId: text,
  cancelReason: text,
  cancelledAt: text,
  editable: z.boolean(),
  onLoadingTruck: z.boolean(),
  collectable: z.number(),
  items: z.array(OrderLineSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
  // Release 0.1.0 (A7): the customer's minimum shelf life the order was submitted with (0: none)
  minShelfLifeDays: z.number().nullish(),
  // Release 0.1.0 (A10): the claim tag on the whole sale (GET /orders/:id only)
  claim: ClaimSchema.nullish(),
  // One order, one invoice per godown: every invoice of it. `invoiceNo` above stays the first one's
  invoices: InvoicePartsSchema,
});
export type ApiOrder = z.infer<typeof ApiOrderSchema>;

const ReceiptOnOrderSchema = z.object({
  id: z.string(),
  receiptNo: text,
  context: z.string(),
  total: z.number(),
  createdAt: z.string(),
  components: z.array(z.object({ mode: z.string(), amount: z.number() })),
});

/**
 * Release 0.1.0 (S2): the supervisor's allowance an order passed under (credit-allowance.service.ts orderAllowance): which
 * one, in the service's words, its status now, what this order counted against it (net of a same-day give-back), the credit
 * it covers on the order, and what it has left today.
 */
const OrderAllowanceSchema = z.object({
  id: z.string(),
  kind: z.enum(['TODAY', 'STANDING']),
  label: z.string(),
  status: z.enum(['ACTIVE', 'ENDED', 'REVOKED']),
  counted: z.number(),
  coveredUpTo: z.number(),
  leftToday: z.number(),
});

const OrderDetailSchema = ApiOrderSchema.extend({
  receipts: z.array(ReceiptOnOrderSchema),
  ewayBillRequired: z.boolean(),
  // Release 0.1.0 (S2), always sent on GET /orders/:id: the allowance the order passed under (null: none), and the credit it covers
  creditAllowanceId: z.string().nullable(),
  creditAllowanceAmount: z.number(),
  allowance: OrderAllowanceSchema.nullable(),
});
export type ApiOrderDetail = z.infer<typeof OrderDetailSchema>;

const CreateOrderResultSchema = ApiOrderSchema.extend({
  creditCheck: CreditCheckSchema.nullable(),
  message: z.string(),
  warnings: z.array(WarningSchema),
});

// ---------------------------------------------------------------- the order list

/** A row of the order register: a summary, not the full order (no lines; their count). */
export const OrderSummarySchema = z.object({
  id: z.string(),
  companyId: z.string(),
  orderNo: z.string(),
  invoiceNo: text,
  origin: text,
  invoicedAt: text,
  // P9: the invoice's business date (YYYY-MM-DD); null until the order is invoiced
  invoiceDate: z.string().refine(isRealDate, 'a business date, YYYY-MM-DD').nullable(),
  channel: z.string(),
  channelReason: text,
  seriesPrefix: z.string(),
  customerId: z.string(),
  customerName: z.string(),
  status: OrderStatusSchema,
  priority: z.string(),
  paymentMode: text,
  deliveryRequired: z.boolean(),
  wantedBy: text,
  discountAmount: z.number(),
  grandTotal: z.number(),
  amountReceived: z.number(),
  creditAmount: z.number(),
  priceHoldReasons: z.array(z.string()),
  creditStatus: text,
  creditReasons: z.array(z.string()),
  creditRequestNote: text,
  discrepancyNote: text,
  discrepancyReasons: z.array(z.string()),
  recheckReason: text,
  deliveryTripId: text,
  tripNumber: text,
  vehicleReg: text,
  itemCount: z.number(),
  billingAgentId: z.string(),
  billingOwnerId: z.string(),
  editable: z.boolean(),
  onLoadingTruck: z.boolean(),
  collectable: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
  // The 19 Nov 2026 update: who checked and who delivered the order, with their names, and whether it was delivered late. An older
  // service leaves them out (undefined: the row does not say)
  inventoryCheckerId: text,
  inventoryChecker: z.object({ id: z.string(), fullName: z.string().nullable() }).nullish(),
  deliveredByDriverId: text,
  deliveredByDriver: z.object({ id: z.string(), fullName: z.string().nullable() }).nullish(),
  deliveredAt: text,
  deliveredLate: z.boolean().nullish(),
  // Every invoice of the order, as on the order itself
  invoices: InvoicePartsSchema,
});
export type ApiOrderSummary = z.infer<typeof OrderSummarySchema>;

const OrderPageSchema = z.object({ items: z.array(OrderSummarySchema), pagination: ListPaginationSchema, nextCursor: z.string().nullable() });

export interface ListOrdersParams extends Query {
  /** One status or several, comma-separated (at most 20). */
  status?: string;
  priority?: 'URGENT' | 'STANDARD';
  channel?: ApiChannel;
  customerId?: string;
  paymentMode?: string;
  deliveryRequired?: boolean;
  search?: string;
  from?: string;
  to?: string;
  /** Business days on invoicedAt (ListOrdersQueryDto invoiceFrom / invoiceTo). */
  invoiceFrom?: string;
  invoiceTo?: string;
  /** The 19 Nov 2026 update: the godown person who verified or flagged the pick (a user id). */
  checkedBy?: string;
  /** The 19 Nov 2026 update: the driver who delivered it, or the driver of the trip it is on until then. */
  driverId?: string;
  /** The 19 Nov 2026 update: business days (IST) on deliveredAt. */
  deliveredFrom?: string;
  deliveredTo?: string;
  /** The 19 Nov 2026 update: delivered after (true) or by (false) the wanted-by day; needs both delivered dates, at most 366 days. */
  late?: boolean;
  /** 0.2.0 step 2a-1 (B4), the dashboard's drill-downs: the customer's type as the order keeps it, the credit status, one issue the godown flagged, who raised it. */
  customerType?: 'HORECA' | 'SUPERMARKET' | 'RETAIL' | 'WALKIN';
  creditStatus?: 'APPROVED' | 'WARNED' | 'BLOCKED' | 'OVERRIDDEN';
  issue?: 'DAMAGED' | 'SHORTAGE' | 'WRONG_BRAND' | 'WRONG_BATCH' | 'EXPIRED';
  billingAgentId?: string;
  /** Where its invoice is in Tally now. */
  tally?: 'IN_TALLY' | 'CANCELLED' | 'REMOVED';
  sortBy?: 'createdAt' | 'invoicedAt' | 'orderNo' | 'deliveredAt';
  sortOrder?: 'asc' | 'desc';
  limit?: number;
  cursor?: string;
}

// ---------------------------------------------------------------- overview, audit, receipts, settings

const OverviewSchema = z.object({
  date: z.string(),
  draftCount: z.number(),
  creditHoldCount: z.number(),
  priceHoldCount: z.number(),
  discrepancyCount: z.number(),
  pickingCount: z.number(),
  stagingCount: z.number(),
  outForDeliveryCount: z.number(),
  deliveredToday: z.number(),
  todayOrderCount: z.number(),
  todayTotalValue: z.number(),
  /** Only the statuses that have orders. */
  byStatus: z.record(z.number()),
  /** The statuses with more than the 1,000 counted. */
  byStatusCapped: z.array(z.string()).optional(),
  salesToday: z.number(),
  invoicesToday: z.number(),
  creditToday: z.number(),
  collections: z.record(z.number()),
  collectedToday: z.number(),
  receivables: z.number(),
  overdueAmount: z.number(),
  overdueCustomers: z.number(),
  tripsOnRoad: z.number(),
  tripsStaged: z.number(),
  tripsLoading: z.number(),
  recent: z.array(
    z.object({
      id: z.string(),
      at: z.string(),
      userId: z.string(),
      user: z.object({ id: z.string(), fullName: z.string() }).nullish(),
      orderId: z.string(),
      orderNo: z.string(),
      action: z.string(),
      detail: z.string(),
      fromStatus: z.string(),
      toStatus: z.string(),
    }),
  ),
});
export type ApiOverview = z.infer<typeof OverviewSchema>;

const AuditPageSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      fromStatus: z.string(),
      toStatus: z.string(),
      actorId: z.string(),
      actorRole: z.string(),
      user: z.object({ id: z.string(), fullName: z.string() }).nullish(),
      timestamp: z.string(),
      note: text,
      action: z.string(),
      detail: z.string(),
    }),
  ),
  pagination: ListPaginationSchema,
  nextCursor: z.string().nullish(),
});
export type ApiAuditEntry = z.infer<typeof AuditPageSchema>['items'][number];

const PriceSettingsSchema = z.object({
  companyId: z.string(),
  rateCutHoldPct: z.number(),
  minMarginPct: z.number(),
  discountLimitAmount: z.number(),
  discountLimitPct: z.number(),
  discountLedger: z.string(),
  freightLedger: z.string(),
  updatedBy: text,
  updatedAt: text,
});

// ---------------------------------------------------------------- price check

export const PriceCheckSchema = z.object({
  lines: z.array(
    z.object({
      index: z.number(),
      lineId: z.string().nullable(),
      itemId: z.string(),
      name: z.string(),
      rate: z.number(),
      listPrice: z.number().nullable(),
      source: z.enum(['CUSTOMER', 'CUSTOMER_RULE', 'LEVEL', 'NONE']),
      // 0.1.0 (P6e): where the price comes from in words, the level it was read at (`fallback`: not the order's own), and
      // whether the saved customer price is being worked out again (the price here is the one that applies now)
      priceLabel: text,
      priceLevelCode: text,
      fallback: z.boolean().nullish(),
      priceState: z.enum(['CURRENT', 'UPDATING', 'STOPPED']).nullish(),
      customer: z.object({ source: text, sampleCount: z.number().nullish(), lastDate: text, levelLabel: text }).nullish(),
      deviationPct: z.number().nullable(),
      needsReason: z.boolean(),
      reasonMissing: z.boolean(),
      rateReason: text,
      rateNote: text,
      cutHold: z.boolean(),
      above: z.boolean(),
      belowCost: z.boolean(),
      belowMinMargin: z.boolean(),
      // Release 0.1.0 (A7): the batch chosen for the line as the service read it (null when it is not this item's stock at
      // this godown), the shelf note, and whether it is short of the customer's minimum. Never a cost
      chosenBatchId: text,
      chosenBatch: z.object({ batchId: z.string(), label: z.string(), expiryDate: z.string(), daysLeft: z.number() }).nullish(),
      shelfNote: text,
      shortShelf: z.boolean().nullish(),
      cost: z.number().optional(),
      marginPct: z.number().nullable().optional(),
    }),
  ),
  discount: z.object({
    amount: z.number(),
    reason: text,
    note: text,
    gross: z.number(),
    pct: z.number().nullable(),
    limitAmount: z.number(),
    limitPct: z.number(),
    allowed: z.number().nullable(),
    over: z.boolean(),
    reasonMissing: z.boolean(),
  }),
  needsApproval: z.boolean(),
  holdReasons: z.array(z.string()),
  warnings: z.array(z.string()),
  missing: z.array(z.string()),
  rules: z.object({ rateCutHoldPct: z.number(), minMarginPct: z.number() }),
});
export type ApiPriceCheck = z.infer<typeof PriceCheckSchema>;

// ---------------------------------------------------------------- counter sales

const CounterSaleResultSchema = ApiOrderSchema.extend({
  orderId: z.string(),
  paymentStatus: z.string(),
  changeDue: z.number(),
  cashTendered: z.number(),
  changeReturned: z.number(),
  paymentComponents: z.array(z.object({ mode: z.string(), amount: z.number(), reference: text })),
  warnings: z.array(WarningSchema),
});

const CounterCompleteResultSchema = z.object({
  id: z.string(),
  orderId: z.string(),
  orderNo: z.string(),
  invoiceNo: text,
  invoices: InvoicePartsSchema,
  receiptNo: text,
  status: OrderStatusSchema,
  grandTotal: z.number(),
  paymentStatus: z.string(),
  changeDue: z.number(),
  changeReturned: z.number(),
  completedAt: text,
});

// ---------------------------------------------------------------- request bodies

export interface OrderLineBody {
  lineId?: string;
  itemId: string;
  godownId: string;
  quantity: number;
  unitPrice: number;
  rateReason?: string | null;
  rateNote?: string | null;
  /**
   * Release 0.1.0 (A7): the batch chosen from GET /inventory/order-batches, taken first and topped up from the next-earliest.
   * Absent or null: earliest expiry first. An edit must send a kept line's choice again, or the choice is removed.
   */
  chosenBatchId?: string | null;
  /** A chosen batch with fewer days left than the customer's minimum: why it is sold anyway (at least 3 characters). */
  shelfNote?: string | null;
}

/** A Ship to as order-sales takes it (ShipToDto, 0.2.0 D2-52): a 6-digit pincode, a GST state code, a GSTIN of that state or null. */
export interface ShipToBody {
  name: string;
  address: string;
  city: string;
  pincode: string;
  stateCode: string;
  gstin: string | null;
}

export interface CreateOrderBody {
  /** Re-save an existing draft (only while it is DRAFT). */
  orderId?: string;
  customerId: string;
  priceLevel?: ApiPriceLevel;
  channel?: ApiChannel;
  channelReason?: string;
  deliveryRequired: boolean;
  paymentMode: 'CASH' | 'UPI' | 'CREDIT';
  priority?: 'URGENT' | 'STANDARD';
  wantedBy?: string;
  creditRequestNote?: string;
  /** false saves a draft; true submits (price reasons, stock, price rules, then credit). */
  submitToInventory: boolean;
  discountAmount?: number;
  discountReason?: string | null;
  discountNote?: string | null;
  /** Ship to (0.2.0 D2-52, D8): absent or null, the customer's ledger address. The whole form: a draft saved again without it has none */
  shipTo?: ShipToBody | null;
  /** Goods sent to another person on the customer's instruction: the place of supply stays the customer's state. Needs a Ship to */
  thirdPartyDelivery?: boolean;
  items: OrderLineBody[];
}

export interface PricePreviewBody {
  customerId: string;
  /** 0.1.0 (M3): the order being edited, when there is one. */
  orderId?: string;
  priceLevel?: ApiPriceLevel;
  channel?: ApiChannel;
  extraCharges?: number;
  discountAmount?: number;
  discountReason?: string | null;
  discountNote?: string | null;
  /** The Ship to's state and the tick as the form has them (0.2.0 D2-52), so the tax splits as the order will */
  shipToStateCode?: string | null;
  thirdPartyDelivery?: boolean;
  /**
   * Release 0.1.0: a line's godown (A6), so the price guard walks the same godown's batches as the order will, and its batch
   * choice and shelf note (A7), so a short or expired choice shows before the order is sent.
   */
  items: {
    lineId?: string;
    itemId: string;
    godownId?: string | null;
    quantity: number;
    unitPrice: number;
    rateReason?: string | null;
    rateNote?: string | null;
    chosenBatchId?: string | null;
    shelfNote?: string | null;
  }[];
}

export interface CounterPaymentBody {
  components: { mode: TenderMode; amount: number; reference?: string }[];
  /** The part on account. */
  creditAmount?: number;
  /** Notes handed over; change is worked out from it. Extra cash goes here, never in a component. */
  cashTendered?: number;
}

export interface CounterSaleBody {
  /**
   * A counter sale is always a pickup: deliveryRequired is accepted but ignored, so it is not sent. `orderId` is the saved draft
   * the sale is made from: it becomes the sale.
   */
  order: Omit<CreateOrderBody, 'submitToInventory' | 'wantedBy' | 'creditRequestNote' | 'deliveryRequired'>;
  payment: CounterPaymentBody;
}

// ---------------------------------------------------------------- the calls

const id = (orderId: string) => ({ id: orderId });

export function listOrders(params: ListOrdersParams = {}, signal?: AbortSignal) {
  return request(ENDPOINTS.orders.list, { query: params, signal, schema: OrderPageSchema });
}

/** The order list's filters that came with the 19 Nov 2026 update: an older service refuses each (400 "should not exist"). */
export const ORDER_PEOPLE_FILTERS = ['checkedBy', 'driverId', 'deliveredFrom', 'deliveredTo', 'late'] as const;

/**
 * One page of the order list, or `unsupported` when the service is from before 19 Nov 2026 and refuses a filter on who checked or
 * delivered an order, or on late delivery: the screen then says the drill-down comes with the update instead of an empty
 * list. Any other refusal is thrown with the service's sentence (late needs no delivered dates since 0.2.0 step 5-15; with a filter only
 * the order of creation serves and no days it is 400 SORT_NOT_SUPPORTED, which the register never sends: usePagedLists lateNeedsDates).
 */
export async function listOrdersFor(
  params: ListOrdersParams,
  signal?: AbortSignal,
): Promise<{ items: ApiOrderSummary[]; pagination: { totalItems: number | null; totalCapped?: boolean } | null; nextCursor: string | null; unsupported: boolean }> {
  try {
    const r = await listOrders(params, signal);
    // A page read by cursor (0.2.0 step 2a-2) counts nothing: totalItems is null there
    return { items: r.items, pagination: r.pagination, nextCursor: r.nextCursor ?? null, unsupported: false };
  } catch (e) {
    if (refusesParam(e, ...ORDER_PEOPLE_FILTERS)) return { items: [], pagination: null, nextCursor: null, unsupported: true };
    throw e;
  }
}

export const getOrderOverview = (signal?: AbortSignal) => request(ENDPOINTS.orders.overview, { signal, schema: OverviewSchema });

export const getOrder = (orderId: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.orders.detail, id(orderId)), { signal, schema: OrderDetailSchema });

/** Saves a draft or submits an order. A price or credit hold comes back as the status, never as an error. */
export const createOrder = (body: CreateOrderBody) => request(ENDPOINTS.orders.list, { body, schema: CreateOrderResultSchema });

export const previewPrice = (body: PricePreviewBody, signal?: AbortSignal) => request(ENDPOINTS.orders.pricePreview, { body, signal, schema: PriceCheckSchema });

/** A walk-in sale in one go: invoice and receipt. On 503 retry completeCounterSale(details.orderId), never sell again. */
export const createCounterSale = (body: CounterSaleBody) => request(ENDPOINTS.orders.counterSale, { body, schema: CounterSaleResultSchema });

/** Settles a verified counter pickup, or finishes a counter sale a 503 interrupted. */
export const completeCounterSale = (orderId: string, payment: CounterPaymentBody) =>
  request(pathOf(ENDPOINTS.orders.counterComplete, id(orderId)), { body: payment, schema: CounterCompleteResultSchema });

const AdjustResultSchema = z.object({
  id: z.string(),
  orderNo: z.string(),
  status: OrderStatusSchema,
  grandTotal: z.number(),
  priceHoldReasons: z.array(z.string()),
  creditStatus: text,
  creditReasons: z.array(z.string()),
  creditCheck: CreditCheckSchema.nullish(),
  message: z.string(),
});

export interface AdjustOrderBody {
  adjustedItems: OrderLineBody[];
  /** A draft is submitted only when true; a submitted order is always re-routed (changed lines back to the godown). */
  resubmitToInventory: boolean;
  priceLevel?: ApiPriceLevel;
  creditRequestNote?: string;
  discountAmount?: number;
  discountReason?: string | null;
  discountNote?: string | null;
  /** Ship to (0.2.0 D2-52), before invoicing: absent, as it is; null clears it; an object replaces it */
  shipTo?: ShipToBody | null;
  thirdPartyDelivery?: boolean;
}

/** PUT /orders/:id/adjust (order:update): edit an order before it is invoiced. Answers a slim summary, not the order. */
export const adjustOrder = (orderId: string, body: AdjustOrderBody) =>
  request(pathOf(ENDPOINTS.orders.adjust, id(orderId)), { method: 'PUT', body, schema: AdjustResultSchema });

/** What cancel and recheck answer: the order (only these fields are read). */
const OrderStatusResultSchema = z.object({ id: z.string(), orderNo: z.string(), status: OrderStatusSchema });

/** POST /orders/:id/cancel (order:cancel): DRAFT, holds, PENDING_INVENTORY, DISCREPANCY_FLAGGED or VERIFIED, not invoiced. */
export const cancelOrder = (orderId: string, reason?: string) =>
  request(pathOf(ENDPOINTS.orders.cancel, id(orderId)), { body: { reason: reason?.trim() || undefined }, schema: OrderStatusResultSchema });

/**
 * POST /orders/:id/recheck (order:update, inventory:pick_verify or dispatch:gate_check): back to the godown from VERIFIED,
 * LOADING or LOAD_CHECKED, before it is invoiced. The pick card resets through the order service's event.
 */
export const recheckOrder = (orderId: string, reason: string) =>
  request(pathOf(ENDPOINTS.orders.recheck, id(orderId)), { body: { reason }, schema: OrderStatusResultSchema });

export async function getOrderAudit(orderId: string, signal?: AbortSignal) {
  const read = (cursor?: string) => request(pathOf(ENDPOINTS.orders.audit, id(orderId)), { query: { limit: 100, cursor }, signal, schema: AuditPageSchema });
  const first = await read();
  const items = [...first.items];
  for (let next = first.nextCursor ?? null, n = 1; next && n < AUDIT_PAGES; n++) {
    const page = await read(next);
    items.push(...page.items);
    next = page.nextCursor ?? null;
  }
  return { ...first, items };
}
/** The most pages of 100 an order's trail is read. */
const AUDIT_PAGES = 10;

export const getPriceSettings = (signal?: AbortSignal) => request(ENDPOINTS.orders.priceSettings, { signal, schema: PriceSettingsSchema });

/** Why a deactivated customer (M3) cannot be billed, in plain words: no new order, no change of customer on a draft, no counter sale. */
export const customerInactiveWords = (name?: string | null) =>
  `${name?.trim() || 'This customer'} is deactivated, so no new order or counter sale can be made for them. Someone who manages customers can reactivate them on the customer's page.`;

/** 409 CUSTOMER_INACTIVE (release 0.1.0, M3) in plain words (orders already placed for the customer go on); null for any other error. */
export function customerInactiveMessage(e: unknown, name?: string | null): string | null {
  return isApiError(e) && e.code === 'CUSTOMER_INACTIVE' ? customerInactiveWords(name) : null;
}

// ---------------------------------------------------------------- release 0.1.0 (A7): a wrong batch in the discrepancy queue

const lineParams = (orderId: string, lineId: string) => ({ id: orderId, lineId });

/**
 * POST /orders/:id/lines/:lineId/use-picked-batch (order:update): on a WRONG_BATCH line of a DISCREPANCY_FLAGGED order, the
 * line takes the batch the godown picked and the order goes back to the godown, as an edit (it re-prices, re-checks credit
 * and re-routes). A batch with fewer days left than the customer's minimum needs `shelfNote` (at least 3 characters) and
 * waits for the supervisor's price approval. Refusals: 422 BATCH_EXPIRED, 400 SHELF_NOTE_REQUIRED (details: daysLeft,
 * minShelfLifeDays), 409 CHOSEN_BATCH_GONE, 409 NOT_WRONG_BATCH. Answers the edit's slim summary.
 */
export const takePickedBatch = (orderId: string, lineId: string, shelfNote?: string) =>
  request(pathOf(ENDPOINTS.orders.usePickedBatch, lineParams(orderId, lineId)), { body: shelfNote?.trim() ? { shelfNote: shelfNote.trim() } : {}, schema: AdjustResultSchema });

/** POST /orders/:id/lines/:lineId/pick-again (order:update): the line keeps its choice and goes back to the godown to be picked again. */
export const pickLineAgain = (orderId: string, lineId: string) =>
  request(pathOf(ENDPOINTS.orders.pickAgain, lineParams(orderId, lineId)), { body: {}, schema: AdjustResultSchema });

// ---------------------------------------------------------------- release 0.1.0 (A10): claim tags on an invoiced sale

/** POST /orders/:id/claim and /orders/:id/lines/:lineId/claim: a second tag replaces the first. No cost. */
export interface ClaimTagBody {
  /** One of the brands list, in use (422 TAXON_NOT_FOUND, TAXON_INACTIVE, TAXON_MERGED). */
  brandId?: string;
  supplierId?: string;
  /** Above 0, two decimals at most. */
  expectedAmount: number;
  note?: string;
}

const ClaimTagResultSchema = z.object({ orderId: z.string(), orderItemId: z.string().nullable(), claim: ClaimSchema.nullable() });

/** The tag's path: the whole sale (lineId null) or one line. */
const claimPath = (orderId: string, lineId: string | null) =>
  lineId === null ? pathOf(ENDPOINTS.orders.claim, { id: orderId }) : pathOf(ENDPOINTS.orders.lineClaim, lineParams(orderId, lineId));

/**
 * Tags the whole sale (lineId null) or one line for a claim (order:claim_tag), audited on the order. Refusals: 409
 * ORDER_NOT_INVOICED, 404 LINE_NOT_FOUND, 422 SUPPLIER_NOT_FOUND or SUPPLIER_INACTIVE. Only the fields with a value are sent.
 */
export const tagClaim = (orderId: string, lineId: string | null, body: ClaimTagBody) =>
  request(claimPath(orderId, lineId), {
    body: {
      ...(body.brandId ? { brandId: body.brandId } : {}),
      ...(body.supplierId ? { supplierId: body.supplierId } : {}),
      expectedAmount: body.expectedAmount,
      ...(body.note?.trim() ? { note: body.note.trim() } : {}),
    },
    schema: ClaimTagResultSchema,
  });

/** Untags the whole sale or one line (order:claim_tag): 404 CLAIM_NOT_FOUND when there is no tag. */
export const untagClaim = (orderId: string, lineId: string | null) => request(claimPath(orderId, lineId), { method: 'DELETE', schema: ClaimTagResultSchema });

const ClaimSuggestionSchema = z.object({
  orderId: z.string(),
  orderItemId: z.string(),
  itemId: z.string(),
  itemName: z.string(),
  /** The item master's brand, null when it has none. */
  brandId: z.string().nullable(),
  brand: z.string().nullable(),
  /** Exactly one supplier found: that one; otherwise null and the person chooses from `suppliers`. */
  supplier: z.object({ supplierId: z.string(), supplierName: z.string() }).nullable(),
  /** Every supplier the line's lots lead to, latest receipt first, each with its receiving notes (latest first). */
  suppliers: z.array(
    z.object({
      supplierId: z.string(),
      supplierName: z.string(),
      receipts: z.array(z.object({ grnId: z.string(), grnNo: z.string(), receivedOn: z.string() })),
    }),
  ),
  /** The lots the line was sold from, and how many lead to no receiving note (opening stock, a Tally bring-in). */
  lots: z.number(),
  lotsWithoutReceipt: z.number(),
});
export type ApiClaimSuggestion = z.infer<typeof ClaimSuggestionSchema>;

/** GET /orders/:id/lines/:lineId/claim-suggestion (order:claim_tag): the supplier and brand prefill for a line's tag. */
export const getClaimSuggestion = (orderId: string, lineId: string, signal?: AbortSignal) =>
  request(pathOf(ENDPOINTS.orders.claimSuggestion, lineParams(orderId, lineId)), { signal, schema: ClaimSuggestionSchema });

/**
 * The whole sale's prefill (GET /orders/:id/claim-suggestion): the line's shape with the line fields null. `brand` only when
 * every line's item has the same brand, `supplier` only when there is exactly one, `suppliers` across every line (latest
 * receipt first). 409 ORDER_NOT_INVOICED; 404 for another company's or an unknown order.
 */
const OrderClaimSuggestionSchema = ClaimSuggestionSchema.extend({ orderItemId: z.null(), itemId: z.null(), itemName: z.null() });
export type ApiOrderClaimSuggestion = z.infer<typeof OrderClaimSuggestionSchema>;

export const getOrderClaimSuggestion = (orderId: string, signal?: AbortSignal) =>
  request(pathOf(ENDPOINTS.orders.orderClaimSuggestion, { id: orderId }), { signal, schema: OrderClaimSuggestionSchema });
