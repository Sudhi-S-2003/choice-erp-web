// Read models: the joined shapes screens consume (orders with their lines, trips with their orders, customers with
// their standing, items with stock and prices). The live API adapters (api/*Views.ts) build these from the API's
// answers.
import type {
  CashHandover,
  Channel,
  ClaimTag,
  CollectionOwner,
  Company,
  CreditAllowanceKind,
  CreditAllowanceStatus,
  Customer,
  DeliveryTrip,
  DiscrepancyReason,
  Godown,
  ItemBatch,
  OrderItem,
  Receipt,
  SalesOrder,
  StockItem,
  User,
  Vehicle,
} from '../types';
import type { CreditAssessment } from './credit';
import type { OrderInvoice } from './orderInvoices';
import type { TallyRequestFields } from './tallyRequest';
import type { GodownStock } from './stock';

export interface OrderLineView extends OrderItem {
  /** A3: the item without its cost — order views reach billing, who never sees the purchase rate. */
  item: Omit<StockItem, 'lastPurchaseRate'>;
  godown: Godown;
  batch: ItemBatch | null;
  /** A pick line only: its place in the godown. */
  binCode?: string | null;
  /** 0.1.0 (A10): the line's claim tag, with the person who tagged it. */
  claim?: ClaimTagView | null;
}

/** 0.1.0 (A10): a claim tag with the person who tagged it (a stand-in named by the id when the staff directory is not loaded). */
export interface ClaimTagView extends ClaimTag {
  byUser: User | null;
}

/** 0.2.0 piece 13a: with its undo (status ACTIVE or REVERSED, when, why) and its request waiting for Tally. */
export interface ReceiptView extends Receipt, TallyRequestFields {
  status?: string | null;
  reversedAt?: string | null;
  reverseReason?: string | null;
  customer: Customer;
  company: Company;
  /** Null for collections against old bills — see `allocations`. */
  order: Pick<SalesOrder, 'id' | 'orderNo' | 'invoiceNo' | 'grandTotal'> | null;
  user: User | null;
}

export interface OrderView extends Omit<SalesOrder, 'items'> {
  customer: Customer;
  company: Company;
  billingAgent: User | null;
  inventoryChecker: User | null;
  creditOverrideUser: User | null;
  deliveredBy: User | null;
  trip: DeliveryTrip | null;
  vehicle: Vehicle | null;
  items: OrderLineView[];
  receipts: Receipt[];
  placeOfSupplyLabel: string;
  /** Amount the driver still has to collect: zero for credit sales and once paid. */
  collectable: number;
  ewayBillRequired: boolean;
  /** Reasons the godown flagged on this order, even after billing adjusted the lines. */
  discrepancyReasons: DiscrepancyReason[];
  /** C1: billing can still edit / revoke / ask for a recheck (nothing is invoiced yet). */
  editable: boolean;
  /** On a truck that is still loading (assigned, not released). */
  onLoadingTruck: boolean;
  recheckRequestedByUser: User | null;
  /** C2: the billing clerk responsible now (after any handover; else the clerk who raised it). */
  billingOwner: User | null;
  /** C2: the godown person who claimed the pick or recheck. */
  picker: User | null;
  /** A row of the live order register carries no lines (`items` is empty): their count. Absent on a full order. */
  itemCount?: number;
  /** The godowns its lines leave from, on the dispatch board's orders still to be invoiced (domain/orderInvoices.ts). */
  godownCount?: number | null;
  /** The 19 Nov 2026 update order-list rows: delivered after the wanted-by day (null: not delivered or no wanted-by day). Absent elsewhere. */
  deliveredLate?: boolean | null;
  /**
   * Release 0.1.0 (S2): passed under the supervisor's allowance (null: not). Only the order itself (GET /orders/:id) carries
   * it; absent on a register row, a pick card or a trip stop.
   */
  passedUnderAllowance?: OrderAllowanceView | null;
  /** 0.1.0 (A10): the claim tag on the whole sale, with the person who tagged it (the order itself only). */
  claim?: ClaimTagView | null;
  /** A pick card only: each godown's share of it, in the order they are walked (0.5.0). */
  shares?: GodownShare[];
  /** Every invoice of an order invoiced godown by godown, the first first. Absent on an order with one invoice: `invoiceNo` is it. */
  invoices?: OrderInvoice[];
}

/** One godown's share of a pick: checked by its own people, whatever the other godowns have done. */
export interface GodownShare {
  godownId: string;
  name: string;
  linesToPick: number;
  done: boolean;
  /** Who checked it, or while it is open who holds it; null when nobody, or not known by name. */
  person: string | null;
  checkedAt: string | null;
}

/** Release 0.1.0 (S2): the supervisor's allowance an order passed under. */
export interface OrderAllowanceView {
  allowanceId: string;
  /** The credit the allowance covers on the order (creditAllowanceAmount). */
  coveredUpTo: number;
  /** The allowance as it is now, with what this order counted against it; null when the service could not read it. */
  allowance: { kind: CreditAllowanceKind; label: string; status: CreditAllowanceStatus; counted: number; leftToday: number } | null;
}

/** A cheque the driver collected on delivery (C1), for the counter to verify at handover. */
export interface TripCheque {
  receiptId: string;
  receiptNo: string | null;
  orderId: string;
  invoiceNo: string | null;
  customer: string;
  number: string;
  bankName: string;
  chequeDate: string;
  amount: number;
  photoUrl: string;
}

export interface TripView extends DeliveryTrip {
  /** The company the trip is of (CTL or FS). */
  companyId: string;
  vehicle: Vehicle;
  driver: User;
  orders: OrderView[];
  /** Cash taken on this trip's delivery receipts (UPI goes straight to the bank). */
  cashCollected: number;
  /** Set once the driver hands the cash over at the billing counter. */
  handover: CashHandover | null;
  /** Cheques collected on this trip's deliveries; never part of the cash to hand over. */
  cheques: TripCheque[];
  chequeTotal: number;
  loadCheckedByUser: User | null;
  releasedByUser: User | null;
  /** C2: security person who claimed the load check. */
  securityUser: User | null;
  /** C2: who receives the driver's cash; null = the billing counter. */
  collector: User | null;
  /** D: yard names for the journey, and whether the taken-from yard differed from the vehicle's record. */
  takenFromYard: string | null;
  parkedAtYard: string | null;
  recordedYard: string | null;
  yardMismatch: boolean;
  /** D: stops the supervisor took off this trip on the road (returned to the depot or moved). */
  removedStops: RemovedStop[];
  /** B10: each stop's invoice, e-Invoice and e-Way Bill as the trip detail gives them, by order id. */
  stopDocuments: Record<string, StopDocuments>;
}

/** A trip stop's statutory documents: what is present, and whether an e-Way Bill is needed at all. */
export interface StopDocuments {
  invoiceNo: string | null;
  /** Invoiced (0.2.0 piece 13): the moment, set while the number may still be pending from Tally. */
  invoicedAt?: string | null;
  /** The e-Invoice's IRN, once generated. */
  irn: string | null;
  ewbNo: string | null;
  /** By compliance's rule, when the service can read it; null when it cannot say (never guessed here). */
  ewayBillNeeded: boolean | null;
  ewayStatus: string | null;
  /** 0.2.0 step 5-11b: the issued bill (its id opens it for Extend), its validity and the end of its extend window. */
  ewayBillId?: string | null;
  ewayValidUpto?: string | null;
  ewayExtendableUntil?: string | null;
  /** EXPIRED, or ACTIVE past its validity: the release is held until it is extended or the order comes off. */
  ewayExpired?: boolean | null;
  /** Invoiced by a release of this trip that did not finish: keeps its invoice, and is no returned order. */
  invoicedByEarlierAttempt?: boolean;
  /**
   * An order invoiced godown by godown: each invoice's own documents, the first first. The fields above are then the first's, but for the
   * e-Way Bill, which is the first one that has expired when one has.
   */
  invoices?: StopInvoiceDocuments[];
}

/** One of a stop's several invoices with its documents: what Tally knows it by, and its godown ("Chackai"). */
export interface StopInvoiceDocuments extends StopDocuments {
  docId: string;
  godown: string | null;
}

/** D: an undelivered stop taken off a trip by a supervisor override. */
export interface RemovedStop {
  orderId: string;
  orderNo: string;
  invoiceNo: string | null;
  /** Every invoice of its order, when it has one per godown. */
  invoices?: OrderInvoice[];
  customer: string;
  /** The trip it was moved to; null = returned to the depot. */
  movedTo: string | null;
  detail: string;
  at: string;
}

export interface CustomerView extends Omit<Customer, 'channel'> {
  /** A2: the customer's channel (stored, else inferred from the customer type). */
  channel: Channel;
  /** A2: the invoice prefix that channel bills on in this company (CW / CR / CLU…). */
  seriesPrefix: string;
  /** A2: the collection owner (null = Unassigned). */
  owner: CollectionOwner | null;
  availableCredit: number;
  isOverdue: boolean;
  /** Credit standing before any new order (cash-only accounts are always GOOD). */
  standing: CreditAssessment;
}

export interface ItemView extends StockItem {
  prices: Record<string, number>;
  stock: GodownStock[];
  totalAvailable: number;
  batches: ItemBatch[];
  /** Earliest expiry among batches that still have sellable stock. */
  nextExpiry: string | null;
  /**
   * 0.1.0 (A8), on an item from the item search: the earliest unexpired batch with free stock in the godown searched for (else
   * the book's active godowns), its expiry date and days left; null when there is none, absent elsewhere.
   */
  earliestExpiry?: string | null;
  earliestDaysLeft?: number | null;
}
