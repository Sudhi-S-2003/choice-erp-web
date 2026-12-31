import type { ShipTo } from '../domain/shipTo';
// Domain types mirror the Prisma schema in database-and-seed.md, plus the Phase-1 MVP
// additions listed in its §3 (bill-wise ageing, settings, receipts, priority, IGST).
// Prisma `Decimal` columns are plain `number` here; ISO strings stand in for DateTime.

/**
 * MANAGEMENT = the MD (blueprint Module K dashboard). SECURITY = the gate's load check (C1).
 * PURCHASE = suppliers, purchase orders, supplier bills and payments (E).
 */
/**
 * A role's code. A role is only a label for a group of permissions (any custom role the supervisor makes is one too): it
 * grants nothing by itself, and no code in this app may decide access, visibility or behaviour by it. Every check is on
 * permissions (src/auth). Kept as a name so the places that show a person's roles are easy to find.
 */
export type UserRole = string;

export type CustomerType = 'HORECA' | 'RETAIL' | 'SUPERMARKET' | 'WALKIN';

/**
 * A2: the sales channel, kept apart from the customer type. It picks the invoice series (CTL CW / CR / CLU,
 * FS FW / FR / FLU) and the default price level. Billing may change it on one order, with a reason.
 */
export type Channel = 'INSTITUTIONAL' | 'RETAIL' | 'LULU';

/** A2: where a customer's channel came from (real data): the sampled invoices, a Tally group or name hint, the default, or a person. */
export type ChannelSource = 'SAMPLES' | 'GROUP' | 'DEFAULT' | 'MANUAL';

/**
 * A2: a collection owner — a Tally Sundry Debtors sub-group (the person who chases those customers' dues).
 * Customers directly under Sundry Debtors have none (Unassigned).
 */
export interface CollectionOwner {
  id: string;
  /** Tidied display name ("Rani", "Billing counter"). */
  name: string;
  /** Job title written in the Tally group name, if any ("Accountant"). */
  title: string | null;
  /** The Tally group exactly as named: where A5's sync moves a customer assigned to this owner. */
  tallyGroup: string;
  /** Optional link to a person in Staff & roles, who then gets "My customers". */
  staffUserId: string | null;
}

/** A2: how a CTL product's World Market (WM-) stock item was linked to it. */
export type WmLink = 'EXACT' | 'NORMALISED' | 'MANUAL' | 'WM_ONLY';

/**
 * A1: the two companies (Tally CHOICE TRADE LINKS and FOOD SOLUTIONS). Each has its own book: its own
 * masters, godowns, numbering and documents. Users are shared.
 */
export type CompanyCode = 'CTL' | 'FS';

/** A1: the data source a few older shapes still name: the 'demo' seed or 'real' data from the Tally exports. */
export type DataMode = 'demo' | 'real';

// CREDIT_HOLD is not in the schema enum, but frontend-ui-spec.md §4.9 and the demo
// script route over-limit orders to a manager approval queue, so it is modelled here.
// C1 (post-MVP change list): RECHECK = back with the godown to re-verify; LOADING = on a truck
// waiting for security's load check; LOAD_CHECKED = security signed the load off. Billing's
// release then invoices the order (ASSIGNED_TO_VEHICLE).
// D: RETURNED_TO_DEPOT = the supervisor took an undelivered stop off a trip on the road. It keeps its
// invoice, IRN and e-Way Bill (stock stays billed) and can go out again on another trip.
export type OrderStatus =
  | 'DRAFT'
  | 'CREDIT_HOLD'
  | 'PRICE_HOLD'
  | 'PENDING_INVENTORY'
  | 'DISCREPANCY_FLAGGED'
  | 'RECHECK'
  | 'VERIFIED'
  | 'LOADING'
  | 'LOAD_CHECKED'
  | 'COMPLETED_COUNTER'
  | 'ASSIGNED_TO_VEHICLE'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'RETURNED_TO_DEPOT'
  | 'CANCELLED';

/**
 * C1: LOADING (assigned, goods going on the truck) → LOAD_CHECKED (security signed off) → STAGED
 * (billing released it: invoices, IRN and e-Way Bills exist; the driver may start) → OUT_FOR_DELIVERY
 * → TRIP_CLOSED. CANCELLED = every order was revoked before release.
 */
export type TripStatus = 'LOADING' | 'LOAD_CHECKED' | 'STAGED' | 'OUT_FOR_DELIVERY' | 'TRIP_CLOSED' | 'CANCELLED';

/** S3 A7 (D-B8): WRONG_BRAND_BATCH became WRONG_BRAND, and WRONG_BATCH (another batch or lot of the item was picked) was added. */
export type DiscrepancyReason = 'DAMAGED' | 'SHORTAGE' | 'WRONG_BRAND' | 'WRONG_BATCH' | 'EXPIRED';

export type DamageCategory = 'PEST_DAMAGE' | 'CARTON_CRUSHED' | 'LEAKING' | 'SEAL_BROKEN' | 'EXPIRED';

/** Order payment terms / settlement. SPLIT = more than one component at the counter. */
export type PaymentMode = 'CASH' | 'UPI' | 'CARD' | 'BANK' | 'CHEQUE' | 'CREDIT' | 'SPLIT';

/** Modes that produce a receipt (blueprint Module D: every non-credit component). */
export type TenderMode = 'CASH' | 'UPI' | 'CARD' | 'BANK' | 'CHEQUE';

/** A3: Lulu is Tally's "S" price-level label (the Lulu channel's default). MRP is the item's MRP, not a list. */
/** A price level by its code (0.1.0, P6e: levels are data of each book; domain/priceLevels.ts names them). */
export type PriceLevel = string;

/** A3: the price lists kept per company (every level but MRP). */
export type ListLevel = PriceLevel;

/** A3: which price a line's rate is checked against: the customer's own price, the order's level, or none yet. */
export type PriceSource = 'CUSTOMER' | 'CUSTOMER_RULE' | 'LEVEL' | 'NONE';

/** A3: preset reasons for a rate other than the price that applies (OTHER needs a note). */
export type RateReason = 'CUSTOMER_AGREED' | 'COMPETITOR' | 'BULK' | 'CLEARANCE' | 'DAMAGED_PACK' | 'LIST_OUTDATED' | 'SCHEME' | 'NO_LIST_PRICE' | 'OTHER';

/** A3: preset reasons for an invoice discount (OTHER needs a note). */
export type DiscountReason = 'PROMPT_PAYMENT' | 'CUSTOMER_AGREED' | 'SHORT_OR_DAMAGED' | 'ROUNDING' | 'SCHEME' | 'OTHER';

/** PRD I.1: picking queue is sorted Urgent before Standard. */
export type OrderPriority = 'URGENT' | 'STANDARD';

/** Blueprint sales_orders.credit_status (Approved / Warned / Blocked / Overridden). */
export type CreditStatus = 'APPROVED' | 'WARNED' | 'BLOCKED' | 'OVERRIDDEN';

export interface Company {
  id: string;
  code: string;
  name: string;
  /** May hold `*` for masked digits. */
  gstin: string;
  /** Equals GSTIN characters 3–12 when both are unmasked. */
  pan: string;
  stateCode: string;
  address: string;
  city: string;
  pincode?: string;
  phone: string;
  email: string;
  fssai: string;
  bankName: string;
  bankBranch: string;
  bankAccount: string;
  bankIfsc: string;
  /** A1: the company's name in Tally exactly (SVCURRENTCOMPANY). */
  tallyName?: string;
  /** P9e: the company's IANA business zone (the company master's read only; the printed seller block does not carry it). */
  businessTimeZone?: string;
  /** The open book's block only: an order from several godowns takes an invoice for each. */
  invoicePerGodown?: boolean;
}

/**
 * A1: how a godown's stock is posted to Tally. MAIN_LOCATION = Tally's only godown; WM_ITEMS = the World
 * Market workaround in CTL, where its stock lives in `WM-` stock items (tally-mapping.md §6).
 */
export type GodownTallyPosting = 'MAIN_LOCATION' | 'WM_ITEMS';

export interface Godown {
  id: string;
  /** A1: the company (book) the godown belongs to — a setting the supervisor manages (Company master → Godowns). */
  companyId: string;
  name: string;
  code: string;
  address: string;
  /** Dispatch-from pincode printed on e-Way Bills and challans. */
  pincode: string;
  /** A1: an inactive godown keeps its history but takes no new stock or documents. */
  active?: boolean;
  tallyPosting?: GodownTallyPosting;
  /** A1: the godown was moved to the sister company's book (it is inactive here and keeps its history). */
  movedTo?: CompanyCode | null;
}

/**
 * C2: a person can hold several roles (Biju Thomas: godown and security). `roles[0]` is the primary
 * role, shown where one label is needed. The acting role is switched from the top bar.
 */
export interface User {
  id: string;
  username: string;
  fullName: string;
  roles: UserRole[];
  phone: string;
}

/**
 * 0.1.0 (S2): a customer's credit cycle, as customer-receivables keeps it (`Customer.creditCycle`). Null on the customer means
 * "Days": each bill is due `creditDays` after its date. Weekdays run 0 (Sunday) to 6 (Saturday); a Custom start is `YYYY-MM-DD`.
 * Words for it: domain/creditTerms.ts `termsLabel`.
 */
export type CreditCycle =
  | { kind: 'MONTHLY'; payDay: number }
  | { kind: 'HALF_MONTHLY'; firstPayDay: number; secondPayDay: number }
  | { kind: 'WEEKLY'; periodEndDay: number; payDay: number }
  | { kind: 'CUSTOM'; periodDays: number; payAfterDays: number; startDate: string };

/**
 * 0.1.0 (S2): the supervisor's credit allowance, as order-sales keeps it. TODAY runs on the Indian business date it was
 * given; STANDING a day at a time until its last day, or until revoked. Words and forms: domain/creditAllowance.ts.
 */
export type CreditAllowanceKind = 'TODAY' | 'STANDING';
/** The status a list shows: ACTIVE runs today; ENDED is past its last day or was replaced by a newer one; REVOKED by the supervisor. */
export type CreditAllowanceStatus = 'ACTIVE' | 'ENDED' | 'REVOKED';

export interface Customer {
  id: string;
  code: string;
  name: string;
  customerType: CustomerType;
  gstin: string | null;
  address: string;
  area: string;
  pincode: string;
  /** Road distance from the godowns, used for e-Way Bill validity (approximate). */
  distanceKm: number;
  phone: string;
  /** GST state code used for place of supply (first two digits of the GSTIN when registered). */
  stateCode: string;
  creditLimit: number;
  currentOutstanding: number;
  creditDays: number;
  /** 0.1.0 (S2): the bills' cycle; null means Days, `creditDays` per bill. */
  creditCycle: CreditCycle | null;
  /** 0.1.0 (A7): the fewest days of shelf life a batch must have left for this customer, 0 to 365 (0: none); absent when the service does not say. */
  minShelfLifeDays?: number;
  /** 0.1.0 (M3): false once deactivated (left out of lists, pickers and new orders, kept for history). */
  active: boolean;
  /** The customer's own price level; null: its channel's. */
  priceLevelId: string | null;
  priceLevelCode: PriceLevel | null;
  /** F: where customer e-mails go (invoice copies, receipts, reminders…); null = none on file. */
  email: string | null;
  /** A1: this customer is the sister company (a sale to it arrives on the sister's Purchase desk as Incoming). */
  sisterCompany?: CompanyCode | null;
  /** A1 (real data): the ledger name and parent group (collector) exactly as in Tally. */
  tallyName?: string | null;
  tallyGroup?: string | null;
  /** A2: the customer's default channel and where it came from (absent = inferred from the customer type). */
  channel?: Channel;
  channelSource?: ChannelSource;
  /** A2: collection owner (`owners[].id`); null = Unassigned. */
  ownerId?: string | null;
  /**
   * A2: the Tally group A5's sync must move the ledger to after an owner change (null = no change). `tallyGroup`
   * keeps what Tally has until then; nothing is synced now.
   */
  tallyGroupPending?: string | null;
  /** A5: set when the customer was added in the app after the Tally sync started (absent = came with the book). */
  createdAt?: string;
}

/** Bill-wise outstanding, as Tally's "Bill-wise Details" (New Ref + credit days). */
export interface CustomerBill {
  id: string;
  customerId: string;
  /** Null while its invoice's number is pending from Tally (0.2.0 step 4-3). */
  ref: string | null;
  billDate: string;
  dueDate: string;
  amount: number;
  pending: number;
  orderId: string | null;
  /** A1: an opening outstanding carried in from Tally (seed or the opening balances import). */
  opening?: boolean;
  companyCode?: CompanyCode;
}

export interface StockItem {
  id: string;
  sku: string;
  name: string;
  primaryUom: string;
  uomPrecision: number;
  hsnCode: string;
  gstRate: number;
  mrp: number;
  /** Cost per unit for gross margin (blueprint inventory_ledger.last_purchase_rate). */
  lastPurchaseRate: number;
  /** Low-stock alert when available stock across all godowns falls to or below this. */
  reorderLevel: number;
  /** C2: 3-letter billing shorthand (A–Z, uppercase, unique), typed in the product search. */
  shortCode: string | null;
  /** E: product group, one of the scopes a stock-take count schedule can cover. */
  group: string;
  /**
   * A1 (real data): the stock item's name exactly as in Tally — the Main Location item. A2: null for a product
   * stocked only at World Market (it has no main item in Tally).
   */
  tallyName?: string | null;
  /**
   * A2 (CTL): the World Market stock item (`WM-X`) that holds this product's World Market stock in Tally, and how
   * it was linked. A product with World Market stock and no WM- item posts as `WM-<tallyName>`, which A5 creates.
   */
  wmTallyName?: string | null;
  wmLink?: WmLink | null;
  /** A2: an automatic link the supervisor still has to confirm (normalised name match). */
  wmCheck?: boolean;
  /** A2: why the builder did not link a WM- twin (unit or GST rate differs). */
  wmNote?: string | null;
  /** A2: brand (Tally stock group) and category (Tally category; "Not Applicable" = none); M6: by id too. */
  brandId?: string | null;
  brand?: string | null;
  categoryId?: string | null;
  category?: string | null;
  /** A2: hidden from billing search unless "Show dormant" (real data: never sampled, no estimated stock; or set by the supervisor). */
  dormant?: boolean;
}

/**
 * One price on a list. A3: an item and level can hold several rows with different `effectiveFrom` dates; the row
 * in force is the latest one dated on or before the day (no date = from the start). A later row is a scheduled change.
 */
export interface ItemPrice {
  id: string;
  itemId: string;
  priceLevel: ListLevel;
  unitPrice: number;
  /** A3: first business day (YYYY-MM-DD) the price applies; absent = always. */
  effectiveFrom?: string;
  /** A3: SAMPLES = real data, the latest sampled rate (`sampledAt` its date); else set by a person or the seed. */
  source?: 'SEED' | 'SAMPLES' | 'MANUAL' | 'CSV';
  sampledAt?: string | null;
}

/** A3: a customer's own price for an item; it overrides the level price on that customer's orders. */
export interface CustomerPrice {
  id: string;
  customerId: string;
  itemId: string;
  unitPrice: number;
  /** SAMPLES = real data: the customer's most frequent sampled rate (`sampleCount` invoice lines, last on `lastDate`). */
  source: 'SEED' | 'SAMPLES' | 'MANUAL';
  sampleCount: number | null;
  lastDate: string | null;
  /** The Tally price-level label on those invoices (Cash & Carry, INSTITUTIONAL, S). */
  levelLabel: string | null;
  updatedBy: string | null;
  updatedAt: string;
}

/** A3: one change to a price list or a customer price, kept for the per-item history. */
export interface PriceChange {
  id: string;
  itemId: string;
  /** The list (a level) or, for a customer price, null with `customerId` set. */
  priceLevel: ListLevel | null;
  customerId: string | null;
  oldPrice: number | null;
  /** Null = removed. */
  newPrice: number | null;
  effectiveFrom: string | null;
  reason: string | null;
  source: 'MANUAL' | 'CSV';
  by: string;
  at: string;
}

export interface ItemBatch {
  id: string;
  itemId: string;
  godownId: string;
  batchNumber: string;
  /** S3 A6: the lot within the batch number (1 for the first); shown as "B-123 (lot 2)" when more than 1 (domain/inventory.ts batchLabel). */
  lot?: number;
  expiryDate: string;
  qtyPhysical: number;
  qtyReservedInProgress: number;
  qtyQuarantinedDamaged: number;
  /** A1: ESTIMATE = real-data opening stock estimated from sampled sales; OPENING = from the opening balances import. */
  source?: 'ESTIMATE' | 'OPENING';
}

export interface OrderItem {
  id: string;
  orderId: string;
  itemId: string;
  batchId: string | null;
  godownId: string;
  requestedQty: number;
  verifiedQty: number | null;
  unitPrice: number;
  gstRate: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  lineTotal: number;
  isDiscrepancy: boolean;
  discrepancyReason: DiscrepancyReason | null;
  discrepancyNotes: string | null;
  /** Quantity currently held in the batch's qtyReservedInProgress for this line. */
  reservedQty: number;
  /** Security ticked this line as loaded on the truck (C1 load check). */
  loaded: boolean;
  /** A3: the price that applied when the line was priced (null = none on the lists) and where it came from. */
  listPrice?: number | null;
  priceSource?: PriceSource;
  /** A3: billing's reason for a rate other than the price that applies (audited per line). */
  rateReason?: RateReason | null;
  rateNote?: string | null;
  /** 0.1.0 (A7): the batch chosen at billing (null: earliest expiry), and why a short one is sold anyway. */
  chosenBatchId?: string | null;
  shelfNote?: string | null;
  /** 0.1.0 (A7): on a WRONG_BATCH line, the batch the godown picked; null on any other line. */
  pickedBatch?: PickedBatch | null;
  /** 0.1.0 (A10): the line's claim tag (the order itself only). */
  claim?: ClaimTag | null;
}

/** 0.1.0 (A7): the batch the godown picked on a WRONG_BATCH line; `label` is the service's "B-125 (lot 2)". */
export interface PickedBatch {
  batchId: string;
  batchNumber: string | null;
  lot: number | null;
  label: string | null;
}

/** 0.1.0 (A10): money to claim from a supplier or brand on an invoiced sale or one of its lines. No cost. */
export interface ClaimTag {
  brandId: string | null;
  brand: string | null;
  supplierId: string | null;
  supplierName: string | null;
  expectedAmount: number;
  note: string | null;
  /** Who tagged it (a staff id) and when (an instant). */
  by: string;
  at: string;
}

/** A3: what the supervisor approved on a price hold: these rates (or higher) and this discount (or lower). */
export interface PriceApproval {
  by: string;
  at: string;
  note: string;
  lines: { itemId: string; rate: number }[];
  discount: number;
  /** 0.1.0 (A7): the short-shelf batches the approval covers. */
  shortShelf?: { orderItemId: string; batchId: string }[] | null;
}

export interface SalesOrder {
  /** A5: brought in from an entry made directly in Tally: already there, so it is never queued back. */
  tallyOrigin?: TallyOriginRef | null;
  /** D2-40 (0.2.0 step 4-4): TALLY when typed in Tally and brought in (the "From Tally" badge), CHOICE_ERP when made in the app. */
  origin?: string | null;
  id: string;
  /** A1: the company (book) the document belongs to, stamped when it is saved. */
  companyCode?: CompanyCode;
  orderNo: string;
  invoiceNo: string | null;
  customerId: string;
  billingAgentId: string;
  inventoryCheckerId: string | null;
  priceLevel: PriceLevel;
  status: OrderStatus;
  priority: OrderPriority;
  /** Date the customer wants the goods (YYYY-MM-DD). */
  wantedBy: string;
  deliveryRequired: boolean;
  deliveryTripId: string | null;
  tripStopPriority: number | null;
  /** GST state code of the buyer; differs from the company's → IGST. */
  placeOfSupply: string;
  isInterState: boolean;
  /** Ship to (0.2.0 D2-52, D8): where the goods go when not the customer's address; null without one */
  shipTo?: ShipTo | null;
  /** Third party delivery: the place of supply stays the customer's state (IGST Act section 10(1)(b)) */
  thirdPartyDelivery?: boolean;
  subtotal: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  /** Freight's taxable value: taxed at 18% (SAC 9965) as its own line, its GST in freightCgst/Sgst/Igst (D2-52, piece 9e). */
  extraCharges: number;
  /** Freight's GST as order-sales worked it out (0 with no freight); cgstAmount and the others are the goods' tax only. */
  freightCgst?: number;
  freightSgst?: number;
  freightIgst?: number;
  roundOff: number;
  grandTotal: number;
  paymentMode: PaymentMode | null;
  paymentReference: string | null;
  /** Paid against this invoice through receipts (counter or driver). */
  amountReceived: number;
  /** Portion billed on account (added to the customer's bill-wise outstanding). */
  creditAmount: number;
  receiptIds: string[];
  creditStatus: CreditStatus | null;
  creditReasons: string[];
  /** Why billing is asking for an override (shown to the supervisor). */
  creditRequestNote: string | null;
  creditOverrideApproved: boolean;
  creditOverrideBy: string | null;
  creditOverrideNote: string | null;
  /** Grand total the manager approved; a later re-submit above this re-triggers the hold. */
  creditApprovedAmount: number | null;
  invoicedAt: string | null;
  /** P9: the invoice's business date (YYYY-MM-DD); null until invoiced. Show the invoice date from it, the time from invoicedAt. */
  invoiceDate: string | null;
  dueDate: string | null;
  podPhotoUrl: string | null;
  podReceiverName: string | null;
  podNotes: string | null;
  podGeo: string | null;
  deliveredByDriverId: string | null;
  deliveredAt: string | null;
  discrepancyNote: string | null;
  discrepancyFlaggedAt: string | null;
  /** Why the order is back with the godown for a recheck, who asked and when (cleared once re-verified). */
  recheckReason: string | null;
  recheckRequestedBy: string | null;
  recheckRequestedAt: string | null;
  /** C2: billing clerk responsible at billing stages after a handover (null = the clerk who raised it). */
  billingOwnerId: string | null;
  /** C2: godown person who claimed the pick or recheck (null = unclaimed; cleared once verified). */
  pickerId: string | null;
  /** IRN + signed QR for B2B invoices (blueprint Module E). */
  einvoice: EInvoiceInfo | null;
  /** e-Way Bill for dispatched invoices; Part B carries the trip's vehicle. */
  ewayBill: EwayBillInfo | null;
  /** A2: the order's channel (picks the invoice series); absent = the customer's. */
  channel?: Channel;
  /** A2: billing's reason when the order's channel differs from the customer's. */
  channelReason?: string | null;
  /** A3: the invoice discount after tax (see `discountAmount` in the totals) and billing's reason for it. */
  discountAmount: number;
  discountReason?: DiscountReason | null;
  discountNote?: string | null;
  /** A3: why the order is (or was last) held for price approval — wording billing may read (never a cost). */
  priceHoldReasons?: string[];
  /** A3: the supervisor's latest price approval (covers the same or better rates and a discount up to it). */
  priceApproval?: PriceApproval | null;
  /** 0.1.0 (A7): the customer's minimum shelf life the order was submitted with (0: none). */
  minShelfLifeDays?: number;
  /** 0.1.0 (A10): the claim tag on the whole sale (the order itself only). */
  claim?: ClaimTag | null;
  items: OrderItem[];
  createdAt: string;
  updatedAt: string;
}

export interface PaymentComponent {
  mode: TenderMode;
  amount: number;
  /** Cheque number, UTR or UPI reference. */
  reference: string | null;
  /** Driver-collected cheques (C1): bank, date and the mandatory photo. The cheque number is `reference`. */
  cheque?: ChequeDetails;
}

export interface ChequeDetails {
  bankName: string;
  /** Date written on the cheque (YYYY-MM-DD). */
  chequeDate: string;
  /** Compressed JPEG data URL of the cheque, as for the POD photo. */
  photoUrl: string;
}

/** Part of a collection receipt settled against one bill-wise entry. */
export interface BillAllocation {
  billId: string;
  ref: string | null;
  amount: number;
}

export interface Receipt {
  /** A5: brought in from an entry made directly in Tally: already there, so it is never queued back. */
  tallyOrigin?: TallyOriginRef | null;
  /** D2-40 (0.2.0 step 4-4): TALLY when typed in Tally and brought in (the "From Tally" badge), CHOICE_ERP when made in the app. */
  origin?: string | null;
  id: string;
  /** A1: the company (book) the document belongs to, stamped when it is saved. */
  companyCode?: CompanyCode;
  receiptNo: string | null;
  /** Null for collections against old bills (Module H), which settle bills instead of one invoice. */
  orderId: string | null;
  customerId: string;
  components: PaymentComponent[];
  total: number;
  /** Change returned when cash tendered exceeded the cash component. */
  change: number;
  /** COLLECTION = payment against bill-wise outstanding, taken at the counter. */
  context: 'COUNTER' | 'DELIVERY' | 'COLLECTION';
  allocations: BillAllocation[];
  createdBy: string;
  createdAt: string;
}

export interface Vehicle {
  id: string;
  regNumber: string;
  model: string;
  payloadCapacity: number;
  currentOdometer: number;
  /** D: the yard the vehicle was last parked at (set by each journey's "parked at", or a supervisor correction). */
  currentYardId: string | null;
}

/** D: a parking yard. Removed yards stay (inactive) so old journeys keep their names. */
export interface Yard {
  id: string;
  name: string;
  active: boolean;
  createdAt: string;
}

/** D: the supervisor set a vehicle's current yard by hand, as a correction with a reason. */
export interface YardCorrection {
  id: string;
  vehicleId: string;
  fromYardId: string | null;
  toYardId: string;
  reason: string;
  by: string;
  at: string;
}

export interface DeliveryTrip {
  id: string;
  /** A1: the company (book) the document belongs to, stamped when it is saved. */
  companyCode?: CompanyCode;
  tripNumber: string;
  vehicleId: string;
  driverId: string;
  routeName: string;
  startOdometer: number | null;
  endOdometer: number | null;
  totalDistance: number | null;
  status: TripStatus;
  /** Security's sign-off of the load check (cleared if the load changes before release). */
  loadCheckedBy: string | null;
  loadCheckedAt: string | null;
  /** Billing's release: invoices, IRN and e-Way Bills are minted here. */
  releasedBy: string | null;
  releasedAt: string | null;
  /** C2: security person who claimed the load check (null = unclaimed). */
  securityId: string | null;
  /** C2: who receives the driver's cash when the trip closes; null = the billing counter (one step). */
  collectorId: string | null;
  startedAt: string | null;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /**
   * D: where the driver took the vehicle from at the start, the vehicle's recorded yard at that moment
   * (a different one is a location mismatch for management), and where it was parked at the close.
   */
  takenFromYardId: string | null;
  recordedYardId: string | null;
  parkedAtYardId: string | null;
}

/**
 * Blueprint Module E e-Invoice: the IRN, its acknowledgement and the signed QR (compliance-einvoice-service
 * registers it with the IRP).
 */
export interface EInvoiceInfo {
  irn: string;
  ackNo: string;
  ackDate: string;
  /** What the QR encodes: the IRP's signed JWT. */
  signedQr: string;
}

/** e-Way Bill (form EWB-01). Part A = document and value; Part B = vehicle. */
export interface EwayBillInfo {
  ewbNo: string;
  generatedAt: string;
  /** Midnight at the end of the last valid day (1 day per 200 km or part of it). */
  validUpto: string;
  docType: 'INV' | 'CHL';
  docNo: string | null;
  fromGodownId: string;
  distanceKm: number;
  vehicleNo: string;
  partBUpdatedAt: string;
}

/**
 * A godown transfer's e-Way Bill, compliance's (0.2.0 D2-52, D5): its id and number, its status (PENDING: asked, compliance not
 * answered yet; then PENDING_RETRY while the portal has not, PART_A, ACTIVE, EXPIRED, DEAD_LETTER, CANCELLED), its validity and vehicle.
 */
export interface TransferEwayBill {
  ewayBillId: string | null;
  ewbNo: string | null;
  status: string;
  docNo: string;
  generatedAt: string | null;
  validUpto: string | null;
  vehicleNo: string | null;
}

export type TransferStatus = 'IN_TRANSIT' | 'RECEIVED';

export interface TransferLine {
  itemId: string;
  /** Source batch; the destination gets a batch with the same number and expiry. */
  batchId: string;
  qty: number;
  /** Valued at last purchase rate for the challan and e-Way Bill (stock transfer, no tax charged). */
  value: number;
  /** Batch credited at the destination once received. */
  toBatchId: string | null;
}

/** Godown-to-godown stock transfer under a delivery challan (blueprint Module F / transfers). */
export interface StockTransfer {
  id: string;
  /** A1: the company (book) the document belongs to, stamped when it is saved. */
  companyCode?: CompanyCode;
  challanNo: string;
  fromGodownId: string;
  toGodownId: string;
  vehicleId: string;
  lines: TransferLine[];
  totalValue: number;
  notes: string | null;
  status: TransferStatus;
  ewayBill: TransferEwayBill | null;
  createdBy: string;
  createdAt: string;
  receivedBy: string | null;
  receivedAt: string | null;
  /** D: yards chosen by the godown person dispatching it (taken from) and receiving it (parked at). */
  takenFromYardId: string | null;
  recordedYardId: string | null;
  parkedAtYardId: string | null;
}

export interface DamageAuditLog {
  id: string;
  /** A1: the company (book) the document belongs to, stamped when it is saved. */
  companyCode?: CompanyCode;
  godownId: string;
  batchId: string;
  quantity: number;
  category: DamageCategory;
  remarks: string | null;
  loggedBy: string;
  loggedAt: string;
}

/** One flagged pick line (PRD I.2), kept even after billing adjusts the order. */
export interface PickDiscrepancy {
  id: string;
  orderId: string;
  itemId: string;
  batchId: string | null;
  godownId: string;
  reason: DiscrepancyReason;
  requestedQty: number;
  verifiedQty: number;
  checkerId: string;
  at: string;
}

/**
 * Cash a driver collected on a closed trip (Module H). Step 1: the trip's collector receives it from
 * the driver (`amount`, `receivedBy`, `at`). C2: when the collector is not billing, the cash is then
 * in the collector's custody until billing confirms receipt from them (step 2, `billing*`). For the
 * billing counter both steps are the same moment. Only cash billing has received counts in the drawer.
 */
export interface CashHandover {
  id: string;
  tripId: string;
  driverId: string;
  /** C2: the trip's collector; null = the billing counter. */
  collectorId: string | null;
  /** Cash recorded on the trip's delivery receipts. */
  expected: number;
  /** Cash actually received from the driver; any difference is logged to the audit trail. */
  amount: number;
  note: string | null;
  receivedBy: string;
  at: string;
  /** Cash billing received (from the collector, or straight from the driver); null while a collector holds it. */
  billingAmount: number | null;
  billingNote: string | null;
  billingReceivedBy: string | null;
  billingAt: string | null;
}

/** A4: a line the closing takes out of the drawer: only E's cash supplier payments (petty cash now draws on office cash). */
export interface CashExpense {
  note: string;
  amount: number;
  /** E: cash paid to a supplier from the counter (its PAY voucher). Added by the closing, never typed. */
  paymentId?: string;
}

/**
 * C2: the change float counted at the start of a business day. The float is kept out of the books:
 * it is restored to the same amount every day and never counts as collected cash.
 */
export interface CounterOpening {
  id: string;
  /** Business day (YYYY-MM-DD). */
  date: string;
  counterId: string;
  /** settings.changeFloat when the day opened; the closing must set aside exactly this. */
  changeFloat: number;
  /** Float count by denomination; always totals `changeFloat`. */
  denominations: Record<string, number>;
  openedBy: string;
  openedAt: string;
}

/**
 * Daily counter closing (blueprint counter_closings, Module H). C2: the clerk first sets aside the
 * change float by denomination; everything else is collected cash, counted separately. A4: it moves
 * into the office cash book (it no longer goes straight to the MD). Expected and variance cover
 * collected cash only.
 */
export interface CounterClosing {
  id: string;
  /** Business day closed (YYYY-MM-DD). */
  date: string;
  counterId: string;
  closedBy: string;
  closedAt: string;
  /** The float set aside (same amount as the day's opening count). Not in the books. */
  changeFloat: number;
  /** Float set aside at closing, by denomination; totals `changeFloat`. */
  floatDenominations: Record<string, number>;
  /** Cash parts of counter-sale receipts. */
  cashSales: number;
  /** Cash parts of collections against old bills. */
  cashCollections: number;
  /** Driver cash billing received that day (from drivers or collectors). */
  driverCash: number;
  expenses: CashExpense[];
  /** Collected cash the books expect: sales + collections + driver cash − supplier cash (float excluded). */
  expectedCash: number;
  /** Collected-cash count per denomination, keyed by face value (the float is counted separately). */
  denominations: Record<string, number>;
  countedCash: number;
  /** countedCash − expectedCash: positive = excess, negative = shortage. */
  variance: number;
  /** A4: always the counted collected cash, moved into the office cash book; the float stays in the drawer. */
  cashToOffice: number;
  notes: string | null;
}

export interface AuditEvent {
  id: string;
  at: string;
  userId: string;
  /** C2: the role the person acted as (people can hold several). Older entries fall back to the primary role. */
  role?: UserRole;
  orderId: string | null;
  action: string;
  detail: string;
  /** Phase B: the other records the action touched, so the activity log can link to them. */
  refs?: AuditRefs;
  /** C1: the order's status right after this entry, stamped by the services (replayed by the activity log). */
  status?: OrderStatus;
  /** A1: the company (book) the entry belongs to. */
  companyCode?: CompanyCode;
}

/** Ids only; document numbers (receipt, trip, batch) are looked up when the log is read. */
export interface AuditRefs {
  customerId?: string;
  tripId?: string;
  receiptId?: string;
  batchId?: string;
  closingId?: string;
  /** C2: the counter opening (float count) an entry belongs to. */
  openingId?: string;
  transferId?: string;
  /** E: purchase records (supplier, PO, receiving note, supplier bill, payment voucher) and stock-take. */
  supplierId?: string;
  poId?: string;
  grnId?: string;
  billId?: string;
  paymentId?: string;
  countId?: string;
  scheduleId?: string;
  /** D: a trip override that moved a stop names the trip it came from (`tripId` is where it went). */
  fromTripId?: string;
  /** D: fleet and yards. */
  vehicleId?: string;
  yardId?: string;
  /** A3: a price list or customer price change. */
  itemId?: string;
  /** A4: a credit note, a return inspection, a stock document, a cash voucher. */
  creditNoteId?: string;
  inspectionId?: string;
  stockDocId?: string;
  voucherId?: string;
  /** F: a scanned document, a new-product request, a customer notice, an outbox e-mail. */
  scanId?: string;
  productRequestId?: string;
  noticeId?: string;
  emailId?: string;
}

/** Blueprint Module M: configurable credit / compliance rules. */
export interface Settings {
  /** Stage 1 (Warn): projected utilisation at or above this % of the limit. */
  creditWarnPct: number;
  /** Stage 2 (Block): any bill overdue by more than this many days. */
  overdueGraceDays: number;
  /** Dispatched invoices above this value get an e-Way Bill. 0 (the default) = every dispatched bill. */
  ewayThreshold: number;
  /** Supplier state for place-of-supply / IGST decisions. */
  companyStateCode: string;
  /** Company code every invoice and receipt is issued under (business decision: CTL for now). */
  invoicingCompanyCode: string;
  /** Batches expiring within this many days are flagged near-expiry. */
  nearExpiryDays: number;
  /** 0.1.0 (A9): a rate change of at least this % is big in the rate-change log. */
  rateAlertPct?: number;
  /** C2: change float kept in the counter drawer, outside the books (₹4,000; rarely changes). */
  changeFloat: number;
  /** E: a purchase order with a total above this needs supervisor approval before it is sent (₹50,000). */
  poApprovalLimit: number;
  /** A3: a rate more than this % below the price that applies holds the order for the supervisor (5). */
  rateCutHoldPct: number;
  /** A3: a margin below this % of the rate warns (3); below cost holds the order. */
  minMarginPct: number;
  /** A3: the largest invoice discount billing may give without approval: an amount and a % of the invoice (0 = not used). */
  discountLimitAmount: number;
  discountLimitPct: number;
  /** A3: the Tally ledgers the discount and freight lines post to (CTL Trade Discount / CARRIAGE OUTWARDS). */
  discountLedger: string;
  freightLedger: string;
  /** A4: billing issues a credit note alone up to this total; above it the supervisor approves (₹5,000). */
  creditNoteLimit: number;
  /** A4: billing pays a petty cash voucher alone up to this amount; above it the supervisor approves (₹2,000). */
  pettyCashLimit: number;
  /** A4: the Tally ledgers cash vouchers post to (CASH IN HAND - OFFICE; Payment to CASH TAKEN BY MD). */
  officeCashLedger: string;
  mdCashLedger: string;
  /** 0.3.0 E11: calls to the government portals a day, at which new documents wait for the next (1500). */
  gstCallLimit: number;
  /**
   * Whether the price rules above came from the order service. False for a reader without pricing:view, or when that read
   * failed: the six price fields then hold the service's defaults for display only, and the rules form never saves them.
   */
  priceRulesLoaded: boolean;
}

/**
 * A1: the invoice series of a company's Tally voucher types. INST = Sales (I) Institutions, RET = Sales (R),
 * LULU = Sales - Lulu. CN (Credit Note) is issued from A4.
 */
export type InvoiceSeriesKey = 'INST' | 'RET' | 'LULU';

export interface NumberSeries {
  /**
   * A1: the financial year (Indian business date) the yearly counters belong to, e.g. "26-27". A document
   * dated in a later year restarts them at 1 (gap G5). Running counters (orders, trips, Ack, EWB, NPR, NTC) never restart.
   */
  fy: string;
  /** A1: the company's prefixes from Tally — CTL CW / CR / CLU / CTL/CN, FS FW / FR / FLU / FS/CN. */
  prefix: Record<InvoiceSeriesKey | 'CN', string>;
  orderNo: number;
  tripNo: number;
  INST: number;
  RET: number;
  LULU: number;
  CN: number;
  RCT: number;
  /** e-Invoice acknowledgement, e-Way Bill and delivery challan numbers. */
  ACK: number;
  EWB: number;
  DC: number;
  /** E: purchase orders, receiving notes, supplier bills (internal ref), payment vouchers, stock counts. */
  PO: number;
  GRN: number;
  PB: number;
  PAY: number;
  SC: number;
  /** A4: stock adjustments, write-offs, quarantine releases, cash to the MD, contra and petty cash vouchers (not editable). */
  ADJ: number;
  WO: number;
  REL: number;
  CMD: number;
  CTR: number;
  PCV: number;
  /** F: scanned documents, new-product requests and customer notices (not editable). */
  SCN: number;
  NPR: number;
  NTC: number;
}

/** C2: the responsibility a handover moves — one per stage, each needing its own role. */
export type DutyKind = 'ORDER_BILLING' | 'PICK' | 'LOAD_CHECK' | 'TRIP';

export type HandoverStatus = 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'FORCED';

/** C2: a request to pass a stage's responsibility to a named colleague (who must hold the stage's role). */
export interface HandoverRequest {
  id: string;
  kind: DutyKind;
  /** The order (ORDER_BILLING, PICK) or null. */
  orderId: string | null;
  /** The trip (LOAD_CHECK, TRIP) or null. */
  tripId: string | null;
  fromUserId: string;
  toUserId: string;
  reason: string;
  status: HandoverStatus;
  requestedAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  /** The receiver's reason for declining, or the supervisor's note when forcing. */
  decisionNote: string | null;
}

// ---------------------------------------------------------------------------
// E: purchase (suppliers, POs, two-step receiving, supplier bills, payments) and stock-take
// ---------------------------------------------------------------------------

export interface Supplier {
  /** A5: when a detail Tally holds was last edited here: queues an alteration of the ledger. */
  masterEditedAt?: string;
  id: string;
  code: string;
  name: string;
  /** Validated with the GST check digit; starts with the state code. */
  gstin: string;
  /** Differs from the company's → input IGST instead of CGST + SGST. */
  stateCode: string;
  address: string;
  city: string;
  phone: string;
  email: string;
  /** Credit days the supplier gives: a bill is due this many days after its date. */
  paymentTermsDays: number;
  /** Payable carried in from Tally (an OPENING entry among the supplier's bills). */
  openingBalance: number;
  /** Date the opening balance is as of (YYYY-MM-DD). */
  openingAsOf: string;
  createdBy: string;
  createdAt: string;
  /** A1: this supplier is the sister company (its sales to us arrive as Incoming on the Purchase desk). */
  sisterCompany?: CompanyCode | null;
  tallyName?: string | null;
  bankName?: string | null;
  bankAccountNo?: string | null;
  bankIfsc?: string | null;
  bankBranch?: string | null;
}

/**
 * DRAFT → (AWAITING_APPROVAL → APPROVED when above settings.poApprovalLimit) → SENT → PARTLY_RECEIVED
 * → RECEIVED, or CLOSED (short-closed with a reason) / CANCELLED.
 */
export type PoStatus = 'DRAFT' | 'AWAITING_APPROVAL' | 'APPROVED' | 'SENT' | 'PARTLY_RECEIVED' | 'RECEIVED' | 'CLOSED' | 'CANCELLED';

export interface PoLine {
  id: string;
  itemId: string;
  qty: number;
  /** Purchase rate before GST; defaults to the item's lastPurchaseRate. */
  rate: number;
  gstRate: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  lineTotal: number;
}

export interface PurchaseOrder {
  id: string;
  /** A1: the company (book) the document belongs to, stamped when it is saved. */
  companyCode?: CompanyCode;
  poNo: string;
  supplierId: string;
  /** Godown the goods are received into. */
  godownId: string;
  expectedDate: string;
  notes: string | null;
  isInterState: boolean;
  lines: PoLine[];
  subtotal: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  roundOff: number;
  grandTotal: number;
  status: PoStatus;
  /** Supervisor decision on a PO above the approval limit (the latest one). */
  approvalBy: string | null;
  approvalAt: string | null;
  approvalNote: string | null;
  rejectedBy: string | null;
  rejectedAt: string | null;
  rejectedNote: string | null;
  sentBy: string | null;
  sentAt: string | null;
  /** Short-close or cancel reason. */
  closedReason: string | null;
  closedBy: string | null;
  closedAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  /** A1: the sister company's invoice this PO was raised from (Purchase → Incoming). */
  incomingId?: string | null;
}

/** Why goods were not accepted at inspection. EXCESS = more than the PO still has open (flagged automatically). */
export type RejectReason = 'DAMAGED' | 'WRONG_ITEM' | 'SHORT_EXPIRY' | 'EXCESS';

export type GoodsCondition = 'GOOD' | 'PACKAGING_DAMAGED' | 'DAMAGED';

export interface GrnLine {
  id: string;
  poLineId: string;
  itemId: string;
  /** As per the supplier's delivery note / invoice (step 1, arrival). */
  deliveredQty: number;
  /** Step 2, the assigned godown person's inspection. */
  receivedQty: number | null;
  batchNumber: string | null;
  expiryDate: string | null;
  condition: GoodsCondition | null;
  /** Only this enters stock, as a new or existing batch at the PO's godown. */
  acceptedQty: number | null;
  notAccepted: { reason: RejectReason; qty: number; note: string | null }[];
  /** Batch credited with the accepted quantity. */
  batchId: string | null;
}

export type GrnStatus = 'AWAITING_INSPECTION' | 'INSPECTED';

/** Receiving note (GRN): arrival against a sent PO, then the godown's line-by-line inspection. */
export interface GoodsReceipt {
  id: string;
  /** A1: the company (book) the document belongs to, stamped when it is saved. */
  companyCode?: CompanyCode;
  grnNo: string;
  poId: string;
  supplierId: string;
  godownId: string;
  /** Supplier's delivery note / invoice number and date. */
  supplierDocNo: string;
  supplierDocDate: string;
  vehicleNo: string | null;
  notes: string | null;
  /** Godown person who inspects every line. */
  assignedTo: string;
  status: GrnStatus;
  lines: GrnLine[];
  createdBy: string;
  createdAt: string;
  inspectedBy: string | null;
  inspectedAt: string | null;
  /** Supplier bill this note was billed on (each note is billed once). */
  billId: string | null;
}

/** A 3-way check difference on a supplier bill: PO rate × accepted quantity vs what was billed. */
export interface BillFlag {
  kind: 'QTY' | 'RATE' | 'TAX' | 'TOTAL';
  itemId: string | null;
  expected: number;
  billed: number;
  /** Value effect (billed − expected), GST included. */
  amount: number;
}

export interface PurchaseBillLine {
  poLineId: string;
  itemId: string;
  qty: number;
  rate: number;
  gstRate: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  lineTotal: number;
  /** What the PO and the receiving notes say: accepted quantity at the PO rate and GST. */
  expectedQty: number;
  expectedRate: number;
  expectedGstRate: number;
}

/**
 * MATCHED = no differences; NOTED = differences explained by purchase; AWAITING_ACCEPTANCE = differences
 * left for the supervisor; ACCEPTED = the supervisor accepted them. OPENING = carried in from Tally.
 */
export type PurchaseBillStatus = 'OPENING' | 'MATCHED' | 'NOTED' | 'AWAITING_ACCEPTANCE' | 'ACCEPTED' | 'CANCELLED';

export interface PurchaseBill {
  /** A5: brought in from an entry made directly in Tally: already there, so it is never queued back. */
  tallyOrigin?: TallyOriginRef | null;
  /** D2-40 (0.2.0 step 4-4): TALLY when typed in Tally and brought in (the "From Tally" badge), CHOICE_ERP when made in the app. */
  origin?: string | null;
  id: string;
  /** A1: the company (book) the document belongs to, stamped when it is saved. */
  companyCode?: CompanyCode;
  /** Internal reference PB-00001/26-27 (OPENING/<supplier code> for an opening balance). */
  billRef: string | null;
  supplierId: string;
  supplierBillNo: string;
  billDate: string;
  dueDate: string;
  grnIds: string[];
  lines: PurchaseBillLine[];
  isInterState: boolean;
  subtotal: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  roundOff: number;
  total: number;
  /** Total printed on the supplier's bill, when entered (checked against the computed total). */
  supplierTotal: number | null;
  flags: BillFlag[];
  status: PurchaseBillStatus;
  differenceNote: string | null;
  acceptedBy: string | null;
  acceptedAt: string | null;
  acceptedNote: string | null;
  /** Still to pay. */
  pending: number;
  createdBy: string;
  createdAt: string;
}

export type SupplierPayMode = 'CASH' | 'BANK' | 'CHEQUE';

export interface SupplierPayment {
  /** A5: brought in from an entry made directly in Tally: already there, so it is never queued back. */
  tallyOrigin?: TallyOriginRef | null;
  /** D2-40 (0.2.0 step 4-4): TALLY when typed in Tally and brought in (the "From Tally" badge), CHOICE_ERP when made in the app. */
  origin?: string | null;
  id: string;
  /** A1: the company (book) the document belongs to, stamped when it is saved. */
  companyCode?: CompanyCode;
  voucherNo: string | null;
  supplierId: string;
  mode: SupplierPayMode;
  amount: number;
  /** Cheque number or bank transfer reference. */
  reference: string | null;
  bankName: string | null;
  chequeDate: string | null;
  /** Cash is paid from the billing counter drawer and lowers that day's expected collected cash. */
  fromCounter: boolean;
  allocations: { billId: string; ref: string | null; amount: number }[];
  note: string | null;
  createdBy: string;
  createdAt: string;
}

export type CountScope = 'ITEMS' | 'GROUP' | 'GODOWN';
export type CountFrequency = 'DAILY' | 'WEEKLY' | 'BIWEEKLY' | 'FOURWEEKLY' | 'MONTHLY';

/** A recurring stock-take (point 11): what to count, where, how often and who counts it. */
export interface CountSchedule {
  id: string;
  name: string;
  godownId: string;
  scope: CountScope;
  itemIds: string[];
  group: string | null;
  frequency: CountFrequency;
  startDate: string;
  /** Next date the count is due; rolls forward when a count is completed. */
  nextDue: string;
  assignedTo: string;
  active: boolean;
  createdBy: string;
  createdAt: string;
}

/**
 * OPEN = being counted (blind); AWAITING_APPROVAL = variances wait for the supervisor; APPROVING = approved, its variances
 * going into stock; APPROVED = done (some may be held); MATCHED = no variance.
 */
export type CountStatus = 'OPEN' | 'AWAITING_APPROVAL' | 'APPROVING' | 'APPROVED' | 'REJECTED' | 'MATCHED';

export interface StockCountLine {
  id: string;
  batchId: string;
  itemId: string;
  countedQty: number | null;
  /** qtyPhysical when the count was submitted (never shown to the counter). */
  systemQty: number | null;
  /** counted − system. */
  variance: number | null;
}

export interface StockCount {
  id: string;
  /** A1: the company (book) the document belongs to, stamped when it is saved. */
  companyCode?: CompanyCode;
  countNo: string;
  scheduleId: string;
  godownId: string;
  dueDate: string;
  assignedTo: string;
  status: CountStatus;
  lines: StockCountLine[];
  startedAt: string;
  submittedBy: string | null;
  submittedAt: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
}

export interface Database {
  companies: Company[];
  godowns: Godown[];
  users: User[];
  customers: Customer[];
  /** A2: this company's collection owners (Tally Sundry Debtors sub-groups). */
  owners: CollectionOwner[];
  bills: CustomerBill[];
  items: StockItem[];
  prices: ItemPrice[];
  /** A3: customer prices and the change history of every price. */
  customerPrices: CustomerPrice[];
  priceChanges: PriceChange[];
  batches: ItemBatch[];
  vehicles: Vehicle[];
  /** D: parking yards and the supervisor's manual corrections of a vehicle's yard. */
  yards: Yard[];
  yardCorrections: YardCorrection[];
  orders: SalesOrder[];
  receipts: Receipt[];
  trips: DeliveryTrip[];
  damageLogs: DamageAuditLog[];
  discrepancies: PickDiscrepancy[];
  cashHandovers: CashHandover[];
  counterOpenings: CounterOpening[];
  counterClosings: CounterClosing[];
  handoverRequests: HandoverRequest[];
  transfers: StockTransfer[];
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  goodsReceipts: GoodsReceipt[];
  purchaseBills: PurchaseBill[];
  supplierPayments: SupplierPayment[];
  countSchedules: CountSchedule[];
  stockCounts: StockCount[];
  /** F: scanned customer orders and supplier bills, and products waiting to be approved. */
  scannedDocuments: ScannedDocument[];
  productRequests: ProductRequest[];
  /** A4: credit notes and their godown inspections, stock documents, the office cash book and its vouchers. */
  creditNotes: CreditNote[];
  returnInspections: ReturnInspection[];
  stockDocs: StockDoc[];
  officeCash: OfficeCashEntry[];
  mdCashVouchers: MdCashVoucher[];
  contraVouchers: ContraVoucher[];
  pettyVouchers: PettyVoucher[];
  bankAccounts: BankAccount[];
  expenseHeads: ExpenseHead[];
  audit: AuditEvent[];
  settings: Settings;
  series: NumberSeries;
  /** A1: which company and data mode this book is, and where it came from. */
  meta: DbMeta;
  /** A1: opening balances (imports, cash and bank, the go-live lock). */
  opening: OpeningState;
  /** A5: this company's Tally queue and the simulated Tally. */
  tally: TallyState;
}

/** A1: what a stored book is. One database per company and mode. */
export interface DbMeta {
  company: CompanyCode;
  mode: DataMode;
  /** Storage schema (12 = A1). A book saved under an older schema is rebuilt. */
  schema: number;
  source: 'DEMO_SEED' | 'REAL_DATASET' | 'MIGRATED_V11';
  /** Real data: when the dataset was built from the Tally exports. */
  builtAt: string | null;
  /** Units and their decimals in this company's Tally (FS Nos 2, CTL 3). */
  units: { name: string; decimals: number }[];
}

export type OpeningKind = 'STOCK' | 'CUSTOMER_BILLS' | 'SUPPLIER_BILLS' | 'CASH_BANK';

export interface OpeningImport {
  id: string;
  kind: OpeningKind;
  rows: number;
  total: number;
  /** Replaced earlier opening entries of the same kind (a re-import before go-live). */
  replaced: boolean;
  at: string;
  by: string;
}

export interface CashBankOpening {
  account: string;
  kind: 'CASH' | 'BANK';
  amount: number;
  asOf: string;
}

export interface OpeningState {
  /** Set by the supervisor at go-live: opening balances can no longer be imported. */
  goLiveAt: string | null;
  goLiveBy: string | null;
  /** Stock is still the real-data estimate (no opening stock imported yet). */
  stockEstimated: boolean;
  imports: OpeningImport[];
  cashBank: CashBankOpening[];
}

// ---------------------------------------------------------------------------
// A4: credit notes, returns, stock documents, office cash, petty cash
// ---------------------------------------------------------------------------

/** Goods returned against an invoice; a price correction against an invoice (value only); an on-account credit (no invoice, goods optional). */
export type CreditNoteKind = 'GOODS_RETURN' | 'PRICE_CORRECTION' | 'ON_ACCOUNT';

/** Numbered only when issued, so a rejected note never leaves a gap in the series (Tally's has none). */
export type CreditNoteStatus = 'AWAITING_APPROVAL' | 'ISSUED' | 'REJECTED' | 'REVERSED';

/** Preset reasons; OTHER needs a note. */
export type CreditNoteReason = 'GOODS_RETURNED' | 'DAMAGED_IN_TRANSIT' | 'NEAR_EXPIRY' | 'WRONG_ITEM' | 'RATE_CORRECTION' | 'SCHEME' | 'SHORT_SUPPLY' | 'OTHER';

export interface CreditNoteLine {
  id: string;
  itemId: string;
  /** The invoice line it credits (null on an on-account note). */
  orderItemId: string | null;
  /** Null = value only (a price correction, about 11% of Tally's lines): no quantity, no stock. */
  qty: number | null;
  /** Rate on the invoice, or typed on an on-account note (null when value only). */
  rate: number | null;
  gstRate: number;
  hsnCode: string;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  lineTotal: number;
  /** The godown and batch the goods left from (null on an on-account note: the godown chooses). */
  godownId: string | null;
  batchId: string | null;
  /** What the godown recorded at the return inspection (null until then). */
  goodQty: number | null;
  damagedQty: number | null;
  notReceivedQty: number | null;
}

export interface CreditNote {
  /** A5: brought in from an entry made directly in Tally: already there, so it is never queued back. */
  tallyOrigin?: TallyOriginRef | null;
  /** D2-40 (0.2.0 step 4-4): TALLY when typed in Tally and brought in (the "From Tally" badge), CHOICE_ERP when made in the app. */
  origin?: string | null;
  id: string;
  /** A1: the company (book) the document belongs to, stamped when it is saved. */
  companyCode?: CompanyCode;
  /** CTL/CN-281/26-27. Null until it is issued. */
  cnNo: string | null;
  kind: CreditNoteKind;
  status: CreditNoteStatus;
  customerId: string;
  orderId: string | null;
  invoiceNo: string | null;
  reason: CreditNoteReason;
  note: string | null;
  isInterState: boolean;
  placeOfSupply: string;
  lines: CreditNoteLine[];
  subtotal: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  /** The invoice's after-tax discount, pro rata on the goods credited (never more was collected). */
  discountAmount: number;
  roundOff: number;
  total: number;
  /** Agst Ref: what reduced open bills, at issue and by later set-offs. */
  allocations: BillAllocation[];
  /** New Ref: credit still sitting on the customer's account. */
  onAccount: number;
  /** Billing asked to pay the credit back in cash (cash sales only; the supervisor always approves). */
  refundCash: boolean;
  /** Cash actually paid back from office cash. */
  cashRefunded: number;
  /** Why it waits for the supervisor (the limit, a cash refund). Empty = billing issued it alone. */
  approvalReasons: string[];
  inspectionId: string | null;
  /** Simulated IRN for a GST customer (document type CRN). Returns normally have no e-Way Bill: none is generated. */
  einvoice: EInvoiceInfo | null;
  createdBy: string;
  createdAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  issuedAt: string | null;
}

export interface ReturnInspectionLine {
  id: string;
  creditNoteLineId: string;
  itemId: string;
  returnedQty: number;
  /** Suggested from the invoice line; the godown confirms where the goods actually went. */
  godownId: string | null;
  batchId: string | null;
  goodQty: number | null;
  damagedQty: number | null;
  notReceivedQty: number | null;
  note: string | null;
  /** The stock item it posts to in Tally: the WM- name at World Market. */
  tallyStockItem: string | null;
}

/** A credit note with goods: the godown records what actually came back. Stock moves only at this sign-off. */
export interface ReturnInspection {
  id: string;
  /** A1: the company (book) the document belongs to, stamped when it is saved. */
  companyCode?: CompanyCode;
  creditNoteId: string;
  cnNo: string | null;
  customerId: string;
  status: 'AWAITING_INSPECTION' | 'INSPECTED';
  lines: ReturnInspectionLine[];
  notReceivedQty: number;
  createdAt: string;
  inspectedBy: string | null;
  inspectedAt: string | null;
  /** Billing or the supervisor acknowledged the goods flagged as not received. */
  flagAckBy: string | null;
  flagAckAt: string | null;
  flagAckNote: string | null;
}

/** ADJUSTMENT moves physical stock; WRITE_OFF clears quarantined stock (physical and quarantined fall); RELEASE returns it to sale. */
export type StockDocKind = 'ADJUSTMENT' | 'WRITE_OFF' | 'RELEASE';
/** PICK_SHORTAGE, STOCK_COUNT and COUNTER_SALE are automatic and already checked; MANUAL waits for the supervisor. */
export type StockDocSource = 'PICK_SHORTAGE' | 'STOCK_COUNT' | 'MANUAL' | 'COUNTER_SALE';
export type StockDocStatus = 'AWAITING_APPROVAL' | 'POSTED' | 'REJECTED';
export type StockDocReason = 'PICK_SHORTAGE' | 'COUNT_VARIANCE' | 'COUNTER_SHORTFALL' | 'SHORT_FOUND' | 'EXCESS_FOUND' | 'BATCH_CORRECTION' | 'DAMAGED' | 'EXPIRED' | 'PEST' | 'WRONGLY_QUARANTINED' | 'REPACKED' | 'OTHER';

export interface StockDocLine {
  id: string;
  batchId: string;
  itemId: string;
  godownId: string;
  /** ADJUSTMENT: signed change to physical stock. WRITE_OFF / RELEASE: the quantity leaving quarantine (always positive). */
  qty: number;
  /** Physical and quarantined quantity either side of the posting (null until posted). */
  physicalBefore: number | null;
  physicalAfter: number | null;
  quarantinedBefore: number | null;
  quarantinedAfter: number | null;
  /** Fixed at posting: the last purchase rate and qty × rate. Only the supervisor, the MD and purchase read these. */
  costRate: number | null;
  value: number | null;
  /** The stock item it posts to in Tally's Stock Journal: the WM- name at World Market. */
  tallyStockItem: string | null;
}

export interface StockDoc {
  /** A5: brought in from an entry made directly in Tally: already there, so it is never queued back. */
  tallyOrigin?: TallyOriginRef | null;
  /** D2-40 (0.2.0 step 4-4): TALLY when typed in Tally and brought in (the "From Tally" badge), CHOICE_ERP when made in the app. */
  origin?: string | null;
  id: string;
  /** A1: the company (book) the document belongs to, stamped when it is saved. */
  companyCode?: CompanyCode;
  /** ADJ-00001/26-27, WO-00001/26-27, REL-00001/26-27. */
  docNo: string | null;
  kind: StockDocKind;
  source: StockDocSource;
  status: StockDocStatus;
  reason: StockDocReason;
  note: string | null;
  godownId: string;
  lines: StockDocLine[];
  /** The order (a picking shortage) or the stock count that produced it. */
  orderId: string | null;
  countId: string | null;
  createdBy: string;
  createdAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  postedAt: string | null;
}

export type OfficeCashKind = 'OPENING' | 'COUNTER_CLOSING' | 'CASH_TO_MD' | 'BANK_DEPOSIT' | 'BANK_WITHDRAWAL' | 'PETTY_CASH' | 'CREDIT_NOTE_REFUND' | 'FROM_TALLY';

/** One line of a company's office cash book. The running balance is worked out on read and can never go below zero. */
export interface OfficeCashEntry {
  id: string;
  /** A1: the company (book) the document belongs to, stamped when it is saved. */
  companyCode?: CompanyCode;
  at: string;
  /** Business day (YYYY-MM-DD). */
  date: string;
  kind: OfficeCashKind;
  /** The document: the closing's date, a voucher number, a credit note number. */
  ref: string | null;
  cashIn: number;
  cashOut: number;
  narration: string;
  by: string;
  closingId?: string;
  voucherId?: string;
  creditNoteId?: string;
}

/** Payment: Dr CASH TAKEN BY MD, Cr CASH IN HAND - OFFICE. Any time, any amount (not every day: about 10 times in 17 days in Tally). */
export interface MdCashVoucher {
  /** A5: brought in from an entry made directly in Tally: already there, so it is never queued back. */
  tallyOrigin?: TallyOriginRef | null;
  /** D2-40 (0.2.0 step 4-4): TALLY when typed in Tally and brought in (the "From Tally" badge), CHOICE_ERP when made in the app. */
  origin?: string | null;
  id: string;
  companyCode?: CompanyCode;
  voucherNo: string | null;
  amount: number;
  note: string | null;
  debitLedger: string;
  creditLedger: string;
  createdBy: string;
  createdAt: string;
}

export type ContraType = 'DEPOSIT' | 'WITHDRAWAL' | 'BANK_TO_BANK';

/** Contra: cash to bank (TRANSACTIONTYPE Cash), bank to cash, or bank to bank (no office cash moves). */
export interface ContraVoucher {
  /** A5: brought in from an entry made directly in Tally: already there, so it is never queued back. */
  tallyOrigin?: TallyOriginRef | null;
  /** D2-40 (0.2.0 step 4-4): TALLY when typed in Tally and brought in (the "From Tally" badge), CHOICE_ERP when made in the app. */
  origin?: string | null;
  id: string;
  companyCode?: CompanyCode;
  voucherNo: string | null;
  type: ContraType;
  fromBankId: string | null;
  toBankId: string | null;
  amount: number;
  reference: string | null;
  note: string | null;
  createdBy: string;
  createdAt: string;
}

export type PettyVoucherStatus = 'AWAITING_APPROVAL' | 'PAID' | 'REJECTED';

/** A cash expense from office cash, with an expense head. Bank-paid expenses are out of scope. */
export interface PettyVoucher {
  /** A5: brought in from an entry made directly in Tally: already there, so it is never queued back. */
  tallyOrigin?: TallyOriginRef | null;
  /** D2-40 (0.2.0 step 4-4): TALLY when typed in Tally and brought in (the "From Tally" badge), CHOICE_ERP when made in the app. */
  origin?: string | null;
  id: string;
  companyCode?: CompanyCode;
  voucherNo: string | null;
  headId: string;
  paidTo: string;
  amount: number;
  note: string | null;
  status: PettyVoucherStatus;
  createdBy: string;
  createdAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  paidAt: string | null;
}

/** A per-company bank for Contra vouchers. */
export interface BankAccount {
  id: string;
  name: string;
  /** The ledger exactly as in Tally (real data only). */
  tallyName: string | null;
  active: boolean;
}

/** A per-company expense head: the Tally ledgers under expense groups. */
export interface ExpenseHead {
  id: string;
  name: string;
  tallyName: string | null;
  group: string | null;
  /** Real data: how many sampled cash payments used it (most-used heads list first). */
  sampledCount: number;
  active: boolean;
}

// ---------------------------------------------------------------------------
// F: scan & identify (point 13)
// ---------------------------------------------------------------------------

/** Which desk a document belongs to: a customer's order (billing) or a supplier's bill (purchase). */
export type ScanKind = 'CUSTOMER_ORDER' | 'SUPPLIER_BILL';

/** One line as the reader saw it. Everything is optional: handwriting and chats leave gaps. */
export interface ExtractedLine {
  lineNo: number;
  /** The line exactly as written. */
  raw: string;
  /** The product part of the line (name, code or both). */
  description: string;
  /** A 3-letter code the reader picked out, when one was written. */
  code: string | null;
  qty: number | null;
  /** The unit as written (kg, ltr, pkt, doz, box…), normalised by the matching engine. */
  unit: string | null;
  /** Rate per unit as written (before GST on a supplier bill). */
  rate: number | null;
  gstRate: number | null;
  hsn: string | null;
  /** Line amount as printed (before GST). */
  amount: number | null;
  /** How sure the reader is it read the line right, 0–1 (unclear handwriting is low). */
  legibility: number;
}

/** What a DocumentReader returns. The matching engine works on this alone. */
export interface Extraction {
  kind: ScanKind;
  reader: { name: string; simulated: boolean };
  /** Built-in sample this was read from, if any. */
  sampleId: string | null;
  party: { name: string | null; phone: string | null; gstin: string | null; address: string | null };
  /** Supplier bill number / customer's own order reference. */
  docNo: string | null;
  /** Date on the document (YYYY-MM-DD). */
  docDate: string | null;
  lines: ExtractedLine[];
  /** Printed totals (supplier bills). */
  totals: { taxable: number | null; tax: number | null; total: number | null } | null;
  /** Anything else worth showing (e.g. "Needed tomorrow"). */
  notes: string[];
}

/** READ = everything matched with confidence, waiting for someone to confirm; NEEDS_REVIEW = a person must choose. */
export type ScanStatus = 'READ' | 'NEEDS_REVIEW' | 'CONVERTED' | 'DISCARDED';

/** How each line ended up on what was created: the engine's match, or a person's choice. */
export interface ScanConversionLine {
  lineNo: number;
  itemId: string | null;
  qty: number | null;
  rate: number | null;
  /** AUTO = the engine's match was kept; PERSON = someone chose or changed it; SKIPPED = left off. */
  how: 'AUTO' | 'PERSON' | 'SKIPPED';
  confidence: number | null;
  note: string | null;
}

export interface ScannedDocument {
  id: string;
  /** A1: the company (book) the document belongs to, stamped when it is saved. */
  companyCode?: CompanyCode;
  scanNo: string;
  kind: ScanKind;
  /** The original: a compressed data URL for uploads, or the built-in sample's path. */
  file: { name: string; mimeType: string; url: string; sampleId: string | null };
  extraction: Extraction;
  /** Stored when read; while open, views recompute it from the live catalogue (newly approved products resolve). */
  status: ScanStatus;
  /** What was created from it. */
  createdOrderId: string | null;
  createdBillId: string | null;
  partyId: string | null;
  conversion: ScanConversionLine[];
  scannedBy: string;
  scannedAt: string;
  confirmedBy: string | null;
  confirmedAt: string | null;
  discardedBy: string | null;
  discardedAt: string | null;
  discardReason: string | null;
}

export type ProductRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';

/** An unmatched scanned line asked to become a product. Nothing exists until purchase or the supervisor approves it. */
export interface ProductRequest {
  id: string;
  requestNo: string;
  status: ProductRequestStatus;
  name: string;
  primaryUom: string;
  uomPrecision: number;
  gstRate: number;
  hsnCode: string;
  shortCode: string | null;
  group: string;
  /** Cost and selling price when known; the approver must settle both. */
  purchaseRate: number | null;
  sellingPrice: number | null;
  mrp: number | null;
  /** The scanned line it came from. */
  source: { scanId: string; lineNo: number; raw: string } | null;
  requestedBy: string;
  requestedAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  /** The product created on approval. */
  itemId: string | null;
}

// Customer and staff e-mail (P8, release 0.1.0): the API's shapes are in api/email.ts and the words for its codes in
// domain/email.ts.

// ---------------------------------------------------------------------------
// A1: sister-company goods
// ---------------------------------------------------------------------------

export interface IncomingLine {
  lineNo: number;
  /** The seller's product: SKU, name (and Tally name), HSN and unit, matched to the buyer's item master on arrival. */
  sku: string;
  name: string;
  tallyName: string | null;
  hsnCode: string;
  uom: string;
  qty: number;
  rate: number;
  gstRate: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  lineTotal: number;
}

/**
 * A1: an invoice one company issued to the other, as the buyer's Purchase desk sees it ("Incoming from
 * <sister>"). It lives outside both books (each book stays separate, as in Tally); the buyer turns it into
 * its own receiving note and supplier bill. No stock or ledger moves in the buyer's book until then.
 */
export interface IncomingInvoice {
  id: string;
  mode: DataMode;
  fromCompany: CompanyCode;
  toCompany: CompanyCode;
  sellerName: string;
  sellerGstin: string;
  orderId: string;
  invoiceNo: string;
  /** Indian business date of the invoice (YYYY-MM-DD). */
  invoiceDate: string;
  invoicedAt: string;
  isInterState: boolean;
  lines: IncomingLine[];
  subtotal: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  extraCharges: number;
  /** A3: the seller's invoice discount after tax (absent on invoices before A3). */
  discountAmount?: number;
  roundOff: number;
  grandTotal: number;
  irn: string | null;
  ewbNo: string | null;
  vehicleNo: string | null;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// A5: the Tally sync, simulated. One queue per company (each company's book holds its own). Nothing here touches a
// real Tally: the "Tally" below is a small stand-in that keeps its own copy of what it accepted.
// ---------------------------------------------------------------------------

export type TallyJobKind =
  | 'LEDGER_CUSTOMER' | 'LEDGER_SUPPLIER' | 'STOCK_ITEM' | 'WM_ITEM'
  | 'SALES' | 'RECEIPT' | 'PURCHASE' | 'SUPPLIER_PAYMENT' | 'CREDIT_NOTE' | 'CN_REFUND'
  | 'STOCK_TRANSFER' | 'STOCK_DOC' | 'PETTY_CASH' | 'CASH_TO_MD' | 'CONTRA';
export type TallyAction = 'CREATE' | 'ALTER' | 'CANCEL';
/** Masters are served first. */
export type TallyLane = 'MASTER' | 'VOUCHER';
/** `DLQ` is the needs-a-person list. `RESOLVED`: a person closed a job with a note (it never went to Tally). `WITHDRAWN`: its document was cancelled before it was sent, so nothing went. */
export type TallyJobState = 'QUEUED' | 'HELD' | 'SENDING' | 'SYNCED' | 'VERIFIED' | 'FAILED' | 'DLQ' | 'DRIFT' | 'SUPERSEDED' | 'RESOLVED' | 'WITHDRAWN';
export type TallyErrorCode =
  | 'TALLY_DOWN' | 'COMPANY_NOT_OPEN' | 'NO_REPLY' | 'UNKNOWN_LEDGER' | 'UNKNOWN_ITEM' | 'DATE_LOCKED' | 'DUPLICATE_NUMBER' | 'DUPLICATE_LEFT_OUT'
  | 'NO_TALLY_NAME' | 'UNKNOWN_UNIT' | 'AMOUNT_MISMATCH' | 'BUILD_FAILED' | 'VOUCHER_MISSING'
  // 0.1.0 to 0.2.0 step 4 (tally-sync domain/types.ts); their words are domain/tallyCodes.ts
  | 'REFUSED_BY_CONNECTOR' | 'TALLY_ERROR' | 'WRONG_COMPANY' | 'EXPORT_TOO_LARGE' | 'TALLY_STOPPED_ON_IT' | 'CHANGED_IN_TALLY' | 'VOUCHER_TYPE_UNSAFE'
  | 'IDENTITY_MISMATCH' | 'EXPORT_SHAPE' | 'WRONG_ACTION' | 'NOT_APPLIED' | 'MASTER_CHANGED' | 'MASTER_DIFFERS' | 'PERIOD_NOT_SHOWN' | 'MOVED' | 'CANCEL_FINAL'
  | 'CANCEL_NOT_CONFIRMED' | 'SET_AGAINST' | 'MASTER_NAME_TAKEN' | 'BILL_NOT_IN_TALLY' | 'VOUCHER_TYPE_NOT_READ' | 'TALLY_EXCEPTION' | 'DIRECT_ENTRY_NOT_PROVED'
  | 'MASTER_RENAMED_IN_TALLY' | 'MASTER_NOT_IN_TALLY'
  // 0.2.0 step 5-6: the voucher type is not active in Tally (held until a types read shows it active)
  | 'VOUCHER_TYPE_INACTIVE';

/** What needs a Tally name, for Fix mapping and retry. RENAMED: Tally refused this name; `id` holds the name. */
export interface TallyProblemSubject {
  kind: 'CUSTOMER' | 'SUPPLIER' | 'ITEM' | 'BANK' | 'HEAD' | 'TENDER' | 'LEDGER_SETTING' | 'RENAMED';
  id: string;
  name: string;
  /** The name Tally holds now, when the ledger or item was renamed there. */
  tallyName?: string | null;
}

/** One try at sending a job: the document's whole history on the console. */
export interface TallyAttempt {
  at: string;
  outcome: 'CREATED' | 'ALTERED' | 'CANCELLED' | 'FOUND_ALREADY' | 'RETRY' | 'REJECTED' | 'NOT_SENT' | 'PERSON' | 'BROUGHT_IN';
  code: TallyErrorCode | null;
  text: string;
  by: string | null;
}

export interface TallyIds {
  masterId: number;
  alterId: number;
  guid: string;
}

/** A voucher reduced to what can be compared: ledger lines (debit negative), stock lines, bills. */
export interface ParsedLedgerLine {
  ledger: string;
  amount: number;
  party: boolean;
  bills: { name: string; type: string; amount: number }[];
}
export interface ParsedStockLine {
  item: string;
  /** Stock coming in is positive, stock leaving is negative. */
  qty: number;
  unit: string;
  /** The line's AMOUNT in Tally's sign. */
  amount: number;
  /** The ledger of its accounting allocation (sales and purchases), which carries the same amount. */
  ledger: string | null;
}
export interface ParsedVoucher {
  voucherType: string;
  number: string | null;
  date: string;
  party: string | null;
  narration: string | null;
  ledgers: ParsedLedgerLine[];
  stock: ParsedStockLine[];
}

export interface TallyJob {
  id: string;
  /** Order in which the job was created. */
  seq: number;
  /** kind:documentId. Every job of one document shares it. */
  ref: string;
  kind: TallyJobKind;
  action: TallyAction;
  lane: TallyLane;
  docId: string;
  docNo: string;
  /** The voucher date (Indian business date, YYYY-MM-DD). */
  docDate: string;
  party: string | null;
  /** Each sales or credit-note series posts in number order. */
  seriesKey: string | null;
  seriesNo: number | null;
  dependsOn: string[];
  /** Frozen when the job was made: what will be sent, exactly. */
  payload: { voucherType: string | null; xml: string };
  /** What can change on the document after the job was made (a difference queues an alteration). */
  key: string;
  state: TallyJobState;
  /** Why the job is held, in plain words. */
  heldReason: string | null;
  attempts: number;
  nextAttemptAt: string | null;
  /** The last send's reply was lost: before a re-send, the ERP reference is looked up first. */
  outcomeUnknown: boolean;
  errorCode: TallyErrorCode | null;
  errorText: string | null;
  problem: TallyProblemSubject | null;
  tallyIds: TallyIds | null;
  /** Tally's version this job is judged against, when it is not what the job sent (brought in or accepted). */
  compareTo: ParsedVoucher | null;
  origin: 'APP' | 'BROUGHT_IN';
  createdAt: string;
  leasedAt: string | null;
  syncedAt: string | null;
  verifiedAt: string | null;
  history: TallyAttempt[];
}

export interface TallyOriginRef {
  /** The simulated Tally voucher this document was brought in from. */
  voucherId: string;
  masterId: number;
  number: string | null;
  at: string;
  by: string;
}

/** A voucher the simulated Tally holds. */
export interface SimVoucher {
  id: string;
  masterId: number;
  alterId: number;
  guid: string;
  /** The ERP reference; null for an entry made directly in Tally. */
  remoteId: string | null;
  origin: 'IMPORT' | 'DIRECT';
  parsed: ParsedVoucher;
  /** Exactly as received (imports only). */
  xml: string | null;
  cancelled: boolean;
  deleted: boolean;
  /** How it was changed by hand in Tally, for the console. */
  editNote: string | null;
  enteredAt: string;
}

export interface SimTally {
  /** Faults the console's buttons switch on. */
  closed: boolean;
  companyClosed: boolean;
  backup: boolean;
  /** Vouchers dated on or before this are refused. */
  lockedUpTo: string | null;
  /** One-shot faults: they hit the next voucher sent. */
  renameNextLedger: boolean;
  duplicateNext: boolean;
  loseNextReply: boolean;
  /** A ledger or item renamed in Tally: old name to the name Tally now holds. */
  renamed: Record<string, string>;
  /** Renames a person has confirmed (old to new): older vouchers still carry the old name in their frozen XML. */
  renameHistory: Record<string, string>;
  vouchers: SimVoucher[];
  /** Masters it received from the app. */
  masters: { name: string; type: 'LEDGER' | 'STOCKITEM'; parent: string | null; altered: number }[];
  /** Balance or stock changed in Tally without a voucher (opening balance, master-level change). */
  openingDelta: { name: string; type: 'LEDGER' | 'STOCKITEM'; delta: number; note: string }[];
  nextMasterId: number;
  nextAlterId: number;
}

export type TallyDifferenceKind = 'EDITED' | 'DIRECT' | 'DELETED';
export type TallyDifferenceState = 'OPEN' | 'RESENT' | 'ACCEPTED' | 'BROUGHT_IN' | 'RESOLVED';

/** A difference between the app and Tally. Nothing overwrites either side until a person settles it. */
export interface TallyDifference {
  id: string;
  kind: TallyDifferenceKind;
  state: TallyDifferenceState;
  voucherId: string;
  jobRef: string | null;
  docNo: string | null;
  voucherType: string;
  number: string | null;
  date: string;
  party: string | null;
  foundAt: string;
  foundBy: 'READ' | 'NIGHTLY';
  /** Tally's version when it was found. */
  tally: ParsedVoucher;
  /** Why bringing it in was refused last time, in plain words. */
  refusedReason: string | null;
  note: string | null;
  /** What accepting Tally's version would still need in the app. */
  appEffect: string | null;
  settledBy: string | null;
  settledAt: string | null;
}

export interface NightlyVoucherRow {
  voucherType: string;
  date: string;
  appCount: number;
  appTotal: number;
  tallyCount: number;
  tallyTotal: number;
  cause: string;
}
export interface NightlyPartyRow {
  kind: 'CUSTOMER' | 'SUPPLIER';
  name: string;
  ledger: string;
  app: number;
  tally: number;
  cause: string;
}
export interface NightlyItemRow {
  name: string;
  stockItem: string;
  app: number;
  tally: number;
  unit: string;
  cause: string;
}

export interface NightlyRun {
  id: string;
  at: string;
  by: string;
  compared: { voucherBuckets: number; customers: number; suppliers: number; items: number };
  vouchers: NightlyVoucherRow[];
  parties: NightlyPartyRow[];
  items: NightlyItemRow[];
  verified: number;
  newDifferences: number;
  /** Documents the app holds that never went to Tally, because a person closed the job with a note. */
  unsent?: { docNo: string; note: string }[];
  clean: boolean;
}

/** Per-company names in Tally: exact spelling and spacing matter. */
export interface TallyMapping {
  company: string;
  voucherTypes: { salesInstitutional: string; salesRetail: string; salesLulu: string; creditNote: string; purchase: string; receipt: string; payment: string; contra: string; stockJournal: string };
  ledgers: { sales: string; purchaseLocal: string; purchaseInterstate: string; cgst: string; sgst: string; igst: string; roundOff: string };
  /** Which bank ledger each way of being paid goes to (bank ids; null = not set, so the job waits for a person). */
  tenderBanks: { UPI: string | null; BANK: string | null; CARD: string | null; CHEQUE: string | null };
  batch: string;
  godown: string;
  wmPrefix: string;
  wmStockGroup: string;
  priceUdf: { tag: string; index: number };
  debtorsGroup: string;
  creditorsGroup: string;
}

export interface TallyState {
  /** Only documents created on or after this moment are queued. */
  syncStart: string;
  /** When the book was built: masters from before this are in Tally already, whatever the sync start is moved to. */
  baselineAt: string;
  /** The simulated connector works through the queue by itself unless paused. */
  paused: boolean;
  mapping: TallyMapping;
  jobs: TallyJob[];
  nextSeq: number;
  sim: SimTally;
  differences: TallyDifference[];
  nightly: NightlyRun[];
  /** The highest Tally alteration id read so far. */
  readWatermark: number;
  lastSendAt: string | null;
  lastReadAt: string | null;
}
