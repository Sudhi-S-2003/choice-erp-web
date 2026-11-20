// The answers the desks read, by name: the list shapes the hooks (hooks/useApi.ts, hooks/usePagedLists.ts) return
// once the live answers are adapted, built from the area types in this folder. `PurchaseActions` is the purchase
// desk's writes (hooks/usePurchaseActions.ts).
import type {
  GoodsReceipt,
  OrderStatus,
  PurchaseOrder,
  Supplier,
  SupplierPayment,
  TenderMode,
} from '../types';
import type { CreditNoteView, InvoiceForCredit, ReturnView } from './creditNotes';
import type { ReceiveIncomingForm, ReceiveIncomingResult } from './intercompany';
import type { DamageLogView } from './inventory';
import type { OrderAuditEntry } from './orders';
import type { BillView, ExpectedLine, PaymentView, SupplierView, UnbilledGrn } from './payables';
import type { CustomerPriceRow } from './pricing';
import type { GrnView, OpeningNow, PoView } from './purchase';
import type { ReorderSuggestion } from './reorder';
import type { StockDocView } from './stockDocs';
import type { TransferView } from './transfers';
import type { OrderView, ReceiptView, TripView } from './views';
import type { YardRow } from './yards';

// ---------------------------------------------------------------------------
// Billing: orders, receipts, the desk overview, prices, credit notes, the counter and office cash
// ---------------------------------------------------------------------------

/** The order register. */
export type OrderList = OrderView[];
/** An order's audit trail. */
export type OrderAudit = OrderAuditEntry[];
/** Every receipt, newest first. */
export type ReceiptList = ReceiptView[];

/** Desk overview: live counts for the billing / supervisor home. */
export interface DeskOverview {
  byStatus: Record<OrderStatus, number>;
  salesToday: number;
  invoicesToday: number;
  creditToday: number;
  collections: Record<TenderMode, number>;
  collectedToday: number;
  receivables: number;
  overdueAmount: number;
  overdueCustomers: number;
  tripsOnRoad: number;
  tripsStaged: number;
  tripsLoading: number;
  /** The latest audit entries, with the order number they touched. */
  recent: (OrderAuditEntry & { orderNo: string | null })[];
}

/** A customer's own prices beside the list price at their level. */
export type CustomerPrices = CustomerPriceRow[];
/** Every credit note, latest first. */
export type CreditNoteList = CreditNoteView[];
/** Invoices that can take a credit note. */
export type CreditableInvoices = InvoiceForCredit[];

// ---------------------------------------------------------------------------
// Godown: picking, damage, returns, stock documents, transfers
// ---------------------------------------------------------------------------

/** The picking queue, in priority order. */
export type PickingQueue = OrderView[];
/** The damage log, newest first. */
export type DamageLogList = DamageLogView[];
/** Returned goods: waiting first, then the latest signed off. */
export type ReturnList = ReturnView[];
/** Stock documents, newest first. */
export type StockDocList = StockDocView[];
/** Godown transfers, newest first. */
export type TransferList = TransferView[];

// ---------------------------------------------------------------------------
// Logistics: staging, trips, yards
// ---------------------------------------------------------------------------

/** Verified delivery orders not yet on a truck, and invoiced orders returned to the depot. */
export type DispatchStaging = OrderView[];
/** Every trip, newest first. */
export type TripList = TripView[];
/** Active yards with their vehicle counts. */
export type YardList = YardRow[];

// ---------------------------------------------------------------------------
// Purchase: suppliers, POs, receiving, bills, payments, reorder
// ---------------------------------------------------------------------------

/** Purchase orders, newest first. */
export type PoList = PoView[];
/** Receiving notes, newest first. */
export type GrnList = GrnView[];
/** Suppliers with their payables. */
export type SupplierList = SupplierView[];
/** Supplier bills, newest first. */
export type BillList = BillView[];
/** Inspected receiving notes not billed yet. */
export type UnbilledGrns = UnbilledGrn[];
/** What the chosen receiving notes say the supplier may bill. */
export type ExpectedLines = ExpectedLine[];
/** Supplier payments, newest first. */
export type PaymentList = PaymentView[];
/** Low-stock items with their reorder suggestions. */
export type ReorderList = ReorderSuggestion[];

// ---------------------------------------------------------------------------
// The purchase desk's writes
// ---------------------------------------------------------------------------

/** The purchase desk's writes, as hooks/usePurchaseActions.ts gives them to the screens. */
export interface PurchaseActions {
  createSupplier: (body: unknown, actorId: string) => Promise<Supplier>;
  updateSupplier: (id: string, body: unknown, actorId: string, _previous?: OpeningNow) => Promise<Supplier>;
  savePo: (body: unknown, actorId: string) => Promise<PurchaseOrder>;
  submitPo: (id: string, actorId: string) => Promise<PurchaseOrder>;
  approvePo: (id: string, note: string, actorId: string) => Promise<PurchaseOrder>;
  rejectPo: (id: string, note: string, actorId: string) => Promise<PurchaseOrder>;
  sendPo: (id: string, actorId: string) => Promise<PurchaseOrder>;
  cancelPo: (id: string, note: string, actorId: string) => Promise<PurchaseOrder>;
  shortClosePo: (id: string, note: string, actorId: string) => Promise<PurchaseOrder>;
  recordArrival: (body: unknown, actorId: string) => Promise<GoodsReceipt>;
  reassignGrn: (id: string, assignedTo: string, actorId: string) => Promise<GoodsReceipt>;
  receiveIncoming: (id: string, input: ReceiveIncomingForm, actorId: string) => Promise<ReceiveIncomingResult>;
  billIncoming: (id: string, note: string | undefined, actorId: string) => Promise<BillView>;
  enterBill: (body: unknown, actorId: string) => Promise<BillView>;
  acceptBill: (id: string, note: string, actorId: string) => Promise<BillView>;
  cancelBill: (id: string, note: string, actorId: string) => Promise<BillView>;
  paySupplier: (body: unknown, actorId: string) => Promise<SupplierPayment>;
}

// The single answers have a name in their area file: OrderView / TripView (views), PriceCheck (pricing), the credit
// note shapes (creditNotes), OfficeCashOverview (officeCash), CustomerLedger (collections), CounterDay / MyCash
// (counter), InventoryAlerts (alerts), GodownCounts / CountSheet (stocktake), the PO and receiving note (purchase),
// SupplierLedger / BillView / BillCheck (payables) and VehicleHistory (yards).
