// Domain types mirror the Prisma schema in database-and-seed.md, plus the Phase-1 MVP
// additions listed in its §3 (bill-wise ageing, settings, receipts, priority, IGST).
// Prisma `Decimal` columns are plain `number` here; ISO strings stand in for DateTime.

/** MANAGEMENT = the MD persona (blueprint Module K dashboard). */
export type UserRole = 'BILLING' | 'INVENTORY' | 'DRIVER' | 'ADMIN' | 'MANAGEMENT';

export type CustomerType = 'HORECA' | 'RETAIL' | 'SUPERMARKET' | 'WALKIN';

// CREDIT_HOLD is not in the schema enum, but frontend-ui-spec.md §4.9 and the demo
// script route over-limit orders to a manager approval queue, so it is modelled here.
export type OrderStatus =
  | 'DRAFT'
  | 'CREDIT_HOLD'
  | 'PENDING_INVENTORY'
  | 'DISCREPANCY_FLAGGED'
  | 'VERIFIED'
  | 'COMPLETED_COUNTER'
  | 'ASSIGNED_TO_VEHICLE'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export type TripStatus = 'STAGED' | 'OUT_FOR_DELIVERY' | 'TRIP_CLOSED';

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
  gstin: string;
  stateCode: string;
  address: string;
  city: string;
  phone: string;
  email: string;
  fssai: string;
  bankName: string;
  bankAccount: string;
  bankIfsc: string;
}

export interface Godown {
  id: string;
  companyId: string;
  name: string;
  code: string;
  address: string;
}

export interface User {
  id: string;
  username: string;
  fullName: string;
  role: UserRole;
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
  items: OrderItem[];
  createdAt: string;
  updatedAt: string;
}

export interface PaymentComponent {
  mode: TenderMode;
  amount: number;
  reference: string | null;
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
  startedAt: string | null;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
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

/** Cash a driver collected on a closed trip, received at the billing counter (Module H). */
export interface CashHandover {
  id: string;
  tripId: string;
  driverId: string;
  /** Cash recorded on the trip's delivery receipts. */
  expected: number;
  /** Cash actually received; any difference is logged to the audit trail. */
  amount: number;
  note: string | null;
  receivedBy: string;
  at: string;
}

export interface CashExpense {
  note: string;
  amount: number;
}

/** Daily counter closing (blueprint counter_closings, Module H). */
export interface CounterClosing {
  id: string;
  /** Business day closed (YYYY-MM-DD). */
  date: string;
  counterId: string;
  closedBy: string;
  closedAt: string;
  openingFloat: number;
  /** Cash parts of counter-sale receipts. */
  cashSales: number;
  /** Cash parts of collections against old bills. */
  cashCollections: number;
  /** Driver cash handed over at the counter. */
  driverCash: number;
  expenses: CashExpense[];
  expectedCash: number;
  /** Note / coin count per denomination, keyed by face value. */
  denominations: Record<string, number>;
  countedCash: number;
  /** countedCash − expectedCash: positive = excess, negative = shortage. */
  variance: number;
  cashHandedToMd: number;
  /** Left in the drawer as tomorrow's opening float. */
  carryForward: number;
  notes: string | null;
}

export interface AuditEvent {
  id: string;
  at: string;
  userId: string;
  orderId: string | null;
  action: string;
  detail: string;
}

/** Blueprint Module M: configurable credit / compliance rules. */
export interface Settings {
  /** Stage 1 (Warn): projected utilisation at or above this % of the limit. */
  creditWarnPct: number;
  /** Stage 2 (Block): any bill overdue by more than this many days. */
  overdueGraceDays: number;
  /** Delivery invoices above this value need an e-Way Bill. */
  ewayThreshold: number;
  /** Supplier state for place-of-supply / IGST decisions. */
  companyStateCode: string;
  /** Company code every invoice and receipt is issued under (business decision: CTL for now). */
  invoicingCompanyCode: string;
  /** Batches expiring within this many days are flagged near-expiry. */
  nearExpiryDays: number;
  /** Opening cash float when there is no earlier counter closing to carry forward from. */
  counterOpeningFloat: number;
}

export interface NumberSeries {
  orderNo: number;
  tripNo: number;
  FW: number;
  FR: number;
  RCT: number;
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
  counterClosings: CounterClosing[];
  audit: AuditEvent[];
  settings: Settings;
  series: NumberSeries;
}
