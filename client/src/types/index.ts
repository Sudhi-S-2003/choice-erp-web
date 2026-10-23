// Domain types mirror the Prisma schema in database-and-seed.md, plus the Phase-1 MVP
// additions listed in its §3 (bill-wise ageing, settings, receipts, priority, IGST).
// Prisma `Decimal` columns are plain `number` here; ISO strings stand in for DateTime.

/** MANAGEMENT = the MD persona (blueprint Module K dashboard). SECURITY = the gate's load check (C1). */
export type UserRole = 'BILLING' | 'INVENTORY' | 'DRIVER' | 'ADMIN' | 'MANAGEMENT' | 'SECURITY';

export type CustomerType = 'HORECA' | 'RETAIL' | 'SUPERMARKET' | 'WALKIN';

// CREDIT_HOLD is not in the schema enum, but frontend-ui-spec.md §4.9 and the demo
// script route over-limit orders to a manager approval queue, so it is modelled here.
// C1 (post-MVP change list): RECHECK = back with the godown to re-verify; LOADING = on a truck
// waiting for security's load check; LOAD_CHECKED = security signed the load off. Billing's
// release then invoices the order (ASSIGNED_TO_VEHICLE).
export type OrderStatus =
  | 'DRAFT'
  | 'CREDIT_HOLD'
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
  | 'CANCELLED';

/**
 * C1: LOADING (assigned, goods going on the truck) → LOAD_CHECKED (security signed off) → STAGED
 * (billing released it: invoices, IRN and e-Way Bills exist; the driver may start) → OUT_FOR_DELIVERY
 * → TRIP_CLOSED. CANCELLED = every order was revoked before release.
 */
export type TripStatus = 'LOADING' | 'LOAD_CHECKED' | 'STAGED' | 'OUT_FOR_DELIVERY' | 'TRIP_CLOSED' | 'CANCELLED';

export type DiscrepancyReason = 'DAMAGED' | 'SHORTAGE' | 'WRONG_BRAND_BATCH' | 'EXPIRED';

export type DamageCategory = 'PEST_DAMAGE' | 'CARTON_CRUSHED' | 'LEAKING' | 'SEAL_BROKEN' | 'EXPIRED';

/** Order payment terms / settlement. SPLIT = more than one component at the counter. */
export type PaymentMode = 'CASH' | 'UPI' | 'CARD' | 'BANK' | 'CHEQUE' | 'CREDIT' | 'SPLIT';

/** Modes that produce a receipt (blueprint Module D: every non-credit component). */
export type TenderMode = 'CASH' | 'UPI' | 'CARD' | 'BANK' | 'CHEQUE';

export type PriceLevel = 'INSTITUTIONAL' | 'Cash & Carry' | 'Retail' | 'MRP';

/** PRD I.1: picking queue is sorted Urgent before Standard. */
export type OrderPriority = 'URGENT' | 'STANDARD';

/** Blueprint sales_orders.credit_status (Approved / Warned / Blocked / Overridden). */
export type CreditStatus = 'APPROVED' | 'WARNED' | 'BLOCKED' | 'OVERRIDDEN';

export interface Company {
  id: string;
  code: string;
  name: string;
  /** May hold `*` for digits kept out of the repo and the public demo (masked values). */
  gstin: string;
  /** Equals GSTIN characters 3–12 when both are unmasked. */
  pan: string;
  stateCode: string;
  address: string;
  city: string;
  phone: string;
  email: string;
  fssai: string;
  bankName: string;
  bankBranch: string;
  bankAccount: string;
  bankIfsc: string;
}

export interface Godown {
  id: string;
  companyId: string;
  name: string;
  code: string;
  address: string;
  /** Dispatch-from pincode printed on e-Way Bills and challans. */
  pincode: string;
}

/**
 * C2: a person can hold several roles (Biju Thomas: godown and security). `roles[0]` is the primary
 * role, shown where one label is needed. The persona bar picks the person and the role they act as.
 */
export interface User {
  id: string;
  username: string;
  fullName: string;
  roles: UserRole[];
  phone: string;
}

export interface Customer {
  id: string;
  code: string;
  name: string;
  customerType: CustomerType;
  gstin: string | null;
  address: string;
  area: string;
  pincode: string;
  /** Road distance from the godowns, used for e-Way Bill validity (approximate, DEMO). */
  distanceKm: number;
  phone: string;
  /** GST state code used for place of supply (first two digits of the GSTIN when registered). */
  stateCode: string;
  creditLimit: number;
  currentOutstanding: number;
  creditDays: number;
  defaultPriceLevel: PriceLevel;
}

/** Bill-wise outstanding, as Tally's "Bill-wise Details" (New Ref + credit days). */
export interface CustomerBill {
  id: string;
  customerId: string;
  ref: string;
  billDate: string;
  dueDate: string;
  amount: number;
  pending: number;
  orderId: string | null;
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
  /** Cost per unit for gross margin (blueprint inventory_ledger.last_purchase_rate). DEMO estimate until Tally purchase rates sync. */
  lastPurchaseRate: number;
  /** Low-stock alert when available stock across all godowns falls to or below this. */
  reorderLevel: number;
  /** C2: 3-letter billing shorthand (A–Z, uppercase, unique), typed in the product search. */
  shortCode: string | null;
}

export interface ItemPrice {
  id: string;
  itemId: string;
  priceLevel: Exclude<PriceLevel, 'MRP'>;
  unitPrice: number;
}

export interface ItemBatch {
  id: string;
  itemId: string;
  godownId: string;
  batchNumber: string;
  expiryDate: string;
  qtyPhysical: number;
  qtyReservedInProgress: number;
  qtyQuarantinedDamaged: number;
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
}

export interface SalesOrder {
  id: string;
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
  subtotal: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  extraCharges: number;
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
  ref: string;
  amount: number;
}

export interface Receipt {
  id: string;
  receiptNo: string;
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
}

export interface DeliveryTrip {
  id: string;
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
}

/**
 * Blueprint Module E e-Invoice. DEMO: the IRN is computed the way the IRP does (SHA-256 of
 * supplier GSTIN + financial year + document type + number), but the Ack and the QR are
 * generated locally and the QR is unsigned until the licensed GSP API is wired in (Phase 2).
 */
export interface EInvoiceInfo {
  irn: string;
  ackNo: string;
  ackDate: string;
  /** What the QR encodes. The IRP returns a signed JWT; here an unsigned DEMO token. */
  signedQr: string;
}

/** e-Way Bill (form EWB-01). Part A = document and value; Part B = vehicle. DEMO number until the EWB API lands. */
export interface EwayBillInfo {
  ewbNo: string;
  generatedAt: string;
  /** Midnight at the end of the last valid day (1 day per 200 km or part of it). */
  validUpto: string;
  docType: 'INV' | 'CHL';
  docNo: string;
  fromGodownId: string;
  distanceKm: number;
  vehicleNo: string;
  partBUpdatedAt: string;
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
  challanNo: string;
  fromGodownId: string;
  toGodownId: string;
  vehicleId: string;
  lines: TransferLine[];
  totalValue: number;
  notes: string | null;
  status: TransferStatus;
  ewayBill: EwayBillInfo | null;
  createdBy: string;
  createdAt: string;
  receivedBy: string | null;
  receivedAt: string | null;
}

export interface DamageAuditLog {
  id: string;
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

export interface CashExpense {
  note: string;
  amount: number;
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
 * change float by denomination; everything else is collected cash, counted separately and handed to
 * the MD. Expected and variance cover collected cash only.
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
  /** Collected cash the books expect: sales + collections + driver cash − expenses (float excluded). */
  expectedCash: number;
  /** Collected-cash count per denomination, keyed by face value (the float is counted separately). */
  denominations: Record<string, number>;
  countedCash: number;
  /** countedCash − expectedCash: positive = excess, negative = shortage. */
  variance: number;
  /** Always the counted collected cash: the float stays in the drawer. */
  cashHandedToMd: number;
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
  /** C2: change float kept in the counter drawer, outside the books (₹4,000; rarely changes). */
  changeFloat: number;
}

export interface NumberSeries {
  orderNo: number;
  tripNo: number;
  FW: number;
  FR: number;
  RCT: number;
  /** e-Invoice acknowledgement, e-Way Bill and delivery challan numbers (DEMO series). */
  ACK: number;
  EWB: number;
  DC: number;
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

export interface Database {
  companies: Company[];
  godowns: Godown[];
  users: User[];
  customers: Customer[];
  bills: CustomerBill[];
  items: StockItem[];
  prices: ItemPrice[];
  batches: ItemBatch[];
  vehicles: Vehicle[];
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
  audit: AuditEvent[];
  settings: Settings;
  series: NumberSeries;
}
