// Activity log (blueprint Module L): the immutable audit trail as one searchable list. It is
// read-only: services only ever append to db.audit (see `audit` in orders.ts), and nothing here or
// in the UI edits or removes an entry. Each row carries who, when, what it touched (order, customer,
// trip, receipt, batch, counter closing) and, for orders, the status before and after. E adds the
// Purchase area (suppliers, POs, receiving, supplier bills, payments) and Stock-take (counts, adjustments).
import { toCsv } from '../lib/csv';
import type { AuditEvent, Database, OrderStatus, Receipt, UserRole } from '../types';
import { getDb } from './db';
import { primaryRole } from './roles';
import { localDate } from './orders';
import { activityQuerySchema, parse, type ActivityQuery } from './schemas';

export type ActivityArea =
  | 'ORDERS'
  | 'CREDIT'
  | 'PICKING'
  | 'DAMAGE'
  | 'SALES'
  | 'LOADING'
  | 'DISPATCH'
  | 'DELIVERY'
  | 'COLLECTIONS'
  | 'CASH'
  | 'PURCHASE'
  | 'STOCKTAKE'
  | 'SCAN'
  | 'EMAIL'
  | 'STAFF'
  | 'SETTINGS'
  | 'PRICING'
  | 'CREDIT_NOTES'
  | 'STOCK_DOCS'
  | 'OFFICE_CASH'
  | 'TALLY'
  | 'OTHER';

export const AREAS: { key: ActivityArea; label: string }[] = [
  { key: 'ORDERS', label: 'Orders' },
  { key: 'CREDIT', label: 'Credit control' },
  { key: 'PICKING', label: 'Godown picking' },
  { key: 'DAMAGE', label: 'Damage & quarantine' },
  { key: 'SALES', label: 'Counter sales' },
  { key: 'LOADING', label: 'Security & loading' },
  { key: 'DISPATCH', label: 'Dispatch' },
  { key: 'DELIVERY', label: 'Driver & delivery' },
  { key: 'COLLECTIONS', label: 'Collections' },
  { key: 'CASH', label: 'Cash & counter' },
  { key: 'PURCHASE', label: 'Purchase' },
  { key: 'STOCKTAKE', label: 'Stock-take' },
  { key: 'SCAN', label: 'Scanned documents' },
  { key: 'EMAIL', label: 'Customer e-mail' },
  { key: 'STAFF', label: 'Staff & handovers' },
  { key: 'SETTINGS', label: 'Rules & settings' },
  { key: 'PRICING', label: 'Prices & discounts' },
  { key: 'CREDIT_NOTES', label: 'Credit notes & returns' },
  { key: 'STOCK_DOCS', label: 'Stock adjustments & write-offs' },
  { key: 'OFFICE_CASH', label: 'Office cash' },
  { key: 'TALLY', label: 'Tally sync' },
  { key: 'OTHER', label: 'Other' },
];

export const areaLabel = (a: ActivityArea) => AREAS.find((x) => x.key === a)!.label;

/** Every action the services write, with its area and a readable name. */
export const ACTIONS: Record<string, { label: string; area: ActivityArea }> = {
  TALLY_PAUSED: { label: 'Tally sync paused or resumed', area: 'TALLY' },
  TALLY_SIM_FAULT: { label: 'Simulated Tally problem', area: 'TALLY' },
  TALLY_RETRY: { label: 'Tally job retried', area: 'TALLY' },
  TALLY_MAPPING_FIXED: { label: 'Tally mapping fixed', area: 'TALLY' },
  TALLY_JOB_RESOLVED: { label: 'Tally job resolved with a note', area: 'TALLY' },
  TALLY_RESEND: { label: 'App version re-sent to Tally', area: 'TALLY' },
  TALLY_DIFFERENCE_ACCEPTED: { label: 'Tally version accepted', area: 'TALLY' },
  TALLY_BROUGHT_IN: { label: 'Brought in from Tally', area: 'TALLY' },
  TALLY_BRING_IN_REFUSED: { label: 'Bring-in refused', area: 'TALLY' },
  TALLY_DIFFERENCE_RESOLVED: { label: 'Tally difference resolved', area: 'TALLY' },
  TALLY_NIGHTLY: { label: 'Nightly check run', area: 'TALLY' },
  TALLY_SYNC_START: { label: 'Tally sync start set', area: 'TALLY' },
  DRAFT_SAVED: { label: 'Draft saved', area: 'ORDERS' },
  SUBMITTED: { label: 'Submitted to godown', area: 'ORDERS' },
  ADJUSTED: { label: 'Lines adjusted', area: 'ORDERS' },
  RESTAGED: { label: 'Back in dispatch staging', area: 'ORDERS' },
  CANCELLED: { label: 'Order cancelled', area: 'ORDERS' },
  CREDIT_OVERRIDE_APPROVED: { label: 'Credit override approved', area: 'CREDIT' },
  CREDIT_OVERRIDE_REJECTED: { label: 'Credit override rejected', area: 'CREDIT' },
  VERIFIED: { label: 'Pick verified', area: 'PICKING' },
  PICK_CLAIMED: { label: 'Pick claimed', area: 'PICKING' },
  DISCREPANCY_FLAGGED: { label: 'Discrepancy flagged', area: 'PICKING' },
  DAMAGE_LOGGED: { label: 'Stock quarantined', area: 'DAMAGE' },
  COUNTER_SALE: { label: 'Counter sale', area: 'SALES' },
  COUNTER_COMPLETE: { label: 'Counter pickup paid', area: 'SALES' },
  // C1: assignment, the security load check, rechecks and revokes all happen before any document exists.
  ASSIGNED_FOR_LOADING: { label: 'Assigned for loading', area: 'LOADING' },
  TRIP_ASSIGNED: { label: 'Trip assigned for loading', area: 'LOADING' },
  RECHECK_REQUESTED: { label: 'Recheck requested', area: 'LOADING' },
  LOAD_LINE_FLAGGED: { label: 'Load line flagged', area: 'LOADING' },
  LOAD_RECHECK: { label: 'Security re-check needed', area: 'LOADING' },
  LOAD_CHECKED: { label: 'Load checked', area: 'LOADING' },
  LOAD_CHECK_CLAIMED: { label: 'Load check claimed', area: 'LOADING' },
  TRIP_LOAD_CHECKED: { label: 'Load check signed off', area: 'LOADING' },
  REVOKED_FROM_TRIP: { label: 'Revoked from truck', area: 'LOADING' },
  TRIP_CANCELLED: { label: 'Trip cancelled', area: 'LOADING' },
  ASSIGNED_TO_VEHICLE: { label: 'Invoiced & released', area: 'DISPATCH' },
  TRIP_RELEASED: { label: 'Trip released', area: 'DISPATCH' },
  EINVOICE_GENERATED: { label: 'e-Invoice IRN generated', area: 'DISPATCH' },
  EWAY_BILL_GENERATED: { label: 'e-Way Bill generated', area: 'DISPATCH' },
  TRANSFER_DISPATCHED: { label: 'Transfer dispatched (challan)', area: 'DISPATCH' },
  TRANSFER_RECEIVED: { label: 'Transfer received', area: 'DISPATCH' },
  // D: trip overrides — the supervisor changes a trip that is on the road.
  STOP_ADDED: { label: 'Trip override: stop added', area: 'DISPATCH' },
  STOP_REMOVED: { label: 'Trip override: stop returned to depot', area: 'DISPATCH' },
  STOP_MOVED: { label: 'Trip override: stop moved', area: 'DISPATCH' },
  LOADED_OUTSIDE_GATE: { label: 'Trip override: loaded outside the gate check', area: 'DISPATCH' },
  RERELEASED: { label: 'Out again (already invoiced)', area: 'DISPATCH' },
  EWB_PART_B_UPDATED: { label: 'e-Way Bill Part B updated', area: 'DISPATCH' },
  TRIP_STARTED: { label: 'Trip started', area: 'DELIVERY' },
  OUT_FOR_DELIVERY: { label: 'Out for delivery', area: 'DELIVERY' },
  DELIVERED: { label: 'Delivered with POD', area: 'DELIVERY' },
  TRIP_CLOSED: { label: 'Trip closed', area: 'DELIVERY' },
  COLLECTION: { label: 'Payment against bills', area: 'COLLECTIONS' },
  CASH_HANDOVER: { label: 'Driver cash received', area: 'CASH' },
  COLLECTOR_CASH_RECEIVED: { label: 'Collector cash received by billing', area: 'CASH' },
  COUNTER_OPENED: { label: 'Counter opened (float counted)', area: 'CASH' },
  COUNTER_CLOSED: { label: 'Counter closed', area: 'CASH' },
  CASH_VARIANCE: { label: 'Cash variance', area: 'CASH' },
  // E: purchase — suppliers, purchase orders, two-step receiving, supplier bills and payments.
  SUPPLIER_CREATED: { label: 'Supplier added', area: 'PURCHASE' },
  SUPPLIER_UPDATED: { label: 'Supplier updated', area: 'PURCHASE' },
  PO_SAVED: { label: 'Purchase order saved', area: 'PURCHASE' },
  PO_SUBMITTED: { label: 'PO sent for approval', area: 'PURCHASE' },
  PO_APPROVED: { label: 'PO approved', area: 'PURCHASE' },
  PO_REJECTED: { label: 'PO rejected', area: 'PURCHASE' },
  PO_SENT: { label: 'PO sent to supplier', area: 'PURCHASE' },
  PO_CANCELLED: { label: 'PO cancelled', area: 'PURCHASE' },
  PO_SHORT_CLOSED: { label: 'PO short-closed', area: 'PURCHASE' },
  GRN_RECORDED: { label: 'Goods arrived (receiving note)', area: 'PURCHASE' },
  GRN_REASSIGNED: { label: 'Inspection reassigned', area: 'PURCHASE' },
  GRN_INSPECTED: { label: 'Goods inspected', area: 'PURCHASE' },
  STOCK_RECEIVED: { label: 'Stock received', area: 'PURCHASE' },
  BILL_ENTERED: { label: 'Supplier bill entered', area: 'PURCHASE' },
  BILL_DIFFERENCE_ACCEPTED: { label: 'Bill difference accepted', area: 'PURCHASE' },
  BILL_CANCELLED: { label: 'Supplier bill cancelled', area: 'PURCHASE' },
  SUPPLIER_PAYMENT: { label: 'Supplier paid', area: 'PURCHASE' },
  // E: stock-take reminders, blind counts and approved adjustments.
  COUNT_SCHEDULED: { label: 'Stock count scheduled', area: 'STOCKTAKE' },
  COUNT_SCHEDULE_CHANGED: { label: 'Count schedule paused / resumed', area: 'STOCKTAKE' },
  COUNT_STARTED: { label: 'Stock count started', area: 'STOCKTAKE' },
  COUNT_SUBMITTED: { label: 'Stock count submitted', area: 'STOCKTAKE' },
  STOCK_ADJUSTED: { label: 'Stock adjusted (count)', area: 'STOCKTAKE' },
  STOCK_ADJUSTMENT_APPROVED: { label: 'Stock adjustment approved', area: 'STOCKTAKE' },
  STOCK_ADJUSTMENT_REJECTED: { label: 'Stock adjustment rejected', area: 'STOCKTAKE' },
  // F: scan & identify — documents read, confirmed or discarded; new products asked for and decided.
  SCAN_READ: { label: 'Document scanned', area: 'SCAN' },
  SCAN_CONVERTED: { label: 'Scanned document confirmed', area: 'SCAN' },
  SCAN_DISCARDED: { label: 'Scanned document discarded', area: 'SCAN' },
  PRODUCT_REQUESTED: { label: 'New product asked for', area: 'SCAN' },
  PRODUCT_APPROVED: { label: 'New product approved', area: 'SCAN' },
  PRODUCT_REJECTED: { label: 'New product rejected', area: 'SCAN' },
  // F: customer e-mail — what people change; each e-mail itself is recorded in the outbox.
  CUSTOMER_EMAIL_CHANGED: { label: 'Customer e-mail changed', area: 'EMAIL' },
  EMAIL_SETTINGS_CHANGED: { label: 'E-mail settings changed', area: 'EMAIL' },
  EMAIL_TEMPLATE_SAVED: { label: 'E-mail template saved', area: 'EMAIL' },
  EMAIL_TEMPLATE_RESET: { label: 'E-mail template reset', area: 'EMAIL' },
  NOTICE_SENT: { label: 'Notice sent to customers', area: 'EMAIL' },
  EMAIL_REQUEUED: { label: 'E-mails queued again', area: 'EMAIL' },
  EMAIL_SCHEDULE_RUN: { label: 'Scheduled e-mails queued', area: 'EMAIL' },
  // C2: roles per person and responsibility handovers.
  ROLES_CHANGED: { label: 'Roles changed', area: 'STAFF' },
  HANDOVER_REQUESTED: { label: 'Handover requested', area: 'STAFF' },
  HANDOVER_ACCEPTED: { label: 'Handover accepted', area: 'STAFF' },
  HANDOVER_DECLINED: { label: 'Handover declined', area: 'STAFF' },
  HANDOVER_FORCED: { label: 'Handover forced by supervisor', area: 'STAFF' },
  // D: yards and where each vehicle is (vehicle movements, so the Dispatch area).
  YARD_ADDED: { label: 'Yard added', area: 'DISPATCH' },
  YARD_RENAMED: { label: 'Yard renamed', area: 'DISPATCH' },
  YARD_REMOVED: { label: 'Yard removed', area: 'DISPATCH' },
  VEHICLE_YARD_SET: { label: 'Vehicle yard corrected', area: 'DISPATCH' },
  YARD_MISMATCH: { label: 'Location mismatch', area: 'DISPATCH' },
  SETTINGS_CHANGED: { label: 'Rules changed', area: 'SETTINGS' },
  SHORTCODE_SET: { label: 'Product shorthand set', area: 'SETTINGS' },
  COMPANY_UPDATED: { label: 'Company master updated', area: 'SETTINGS' },
  NUMBERING_CHANGED: { label: 'Document numbering changed', area: 'SETTINGS' },
  // A2: channels, collection owners, World Market links, dormant items.
  ORDER_CHANNEL_SET: { label: 'Order billed on another channel', area: 'ORDERS' },
  CUSTOMER_CHANNEL_CHANGED: { label: 'Customer channel changed', area: 'SETTINGS' },
  CUSTOMER_OWNER_CHANGED: { label: 'Collection owner changed', area: 'COLLECTIONS' },
  OWNER_STAFF_LINKED: { label: 'Collection owner linked to staff', area: 'SETTINGS' },
  WM_LINK_CONFIRMED: { label: 'World Market link confirmed', area: 'SETTINGS' },
  WM_LINK_REMOVED: { label: 'World Market link removed', area: 'SETTINGS' },
  WM_LINK_ADDED: { label: 'World Market item linked', area: 'SETTINGS' },
  ITEM_MARKED_DORMANT: { label: 'Item marked dormant', area: 'SETTINGS' },
  ITEM_MARKED_ACTIVE: { label: 'Item marked active', area: 'SETTINGS' },
  // A3: price lists, customer prices, rates other than the price that applies, discounts and the price hold. No entry
  // names a cost: billing reads the order's trail.
  PRICE_CHANGED: { label: 'List price changed', area: 'PRICING' },
  PRICE_SCHEDULE_CANCELLED: { label: 'Scheduled price cancelled', area: 'PRICING' },
  PRICE_LIST_IMPORTED: { label: 'Price list imported (CSV)', area: 'PRICING' },
  CUSTOMER_PRICE_SET: { label: 'Customer price set', area: 'PRICING' },
  CUSTOMER_PRICE_REMOVED: { label: 'Customer price removed', area: 'PRICING' },
  RATE_OVERRIDE: { label: 'Rate other than the price', area: 'PRICING' },
  DISCOUNT_SET: { label: 'Invoice discount set', area: 'PRICING' },
  PRICE_HOLD: { label: 'Held for price approval', area: 'PRICING' },
  PRICE_APPROVED: { label: 'Prices approved', area: 'PRICING' },
  PRICE_REJECTED: { label: 'Prices rejected', area: 'PRICING' },
  // A4: credit notes and returned goods. No entry names a cost.
  CREDIT_NOTE_RAISED: { label: 'Credit note waiting for approval', area: 'CREDIT_NOTES' },
  CREDIT_NOTE_ISSUED: { label: 'Credit note issued', area: 'CREDIT_NOTES' },
  CREDIT_NOTE_APPROVED: { label: 'Credit note approved', area: 'CREDIT_NOTES' },
  CREDIT_NOTE_REJECTED: { label: 'Credit note rejected', area: 'CREDIT_NOTES' },
  CREDIT_NOTE_SET_OFF: { label: 'Credit set against bills', area: 'CREDIT_NOTES' },
  RETURN_INSPECTED: { label: 'Returned goods signed off', area: 'CREDIT_NOTES' },
  RETURN_NOT_RECEIVED: { label: 'Credited goods not received', area: 'CREDIT_NOTES' },
  RETURN_FLAG_ACKNOWLEDGED: { label: 'Goods not received acknowledged', area: 'CREDIT_NOTES' },
  // A4: stock documents.
  STOCK_DOC_POSTED: { label: 'Stock adjustment posted', area: 'STOCK_DOCS' },
  STOCK_DOC_RAISED: { label: 'Stock document raised', area: 'STOCK_DOCS' },
  STOCK_DOC_APPROVED: { label: 'Stock document approved', area: 'STOCK_DOCS' },
  STOCK_DOC_REJECTED: { label: 'Stock document rejected', area: 'STOCK_DOCS' },
  // A4: the office cash book and its vouchers (the closing's own line stays under Cash & counter).
  CASH_TO_MD: { label: 'Cash to the MD', area: 'OFFICE_CASH' },
  CONTRA: { label: 'Contra (cash and bank)', area: 'OFFICE_CASH' },
  PETTY_RAISED: { label: 'Petty cash waiting for approval', area: 'OFFICE_CASH' },
  PETTY_PAID: { label: 'Petty cash paid', area: 'OFFICE_CASH' },
  PETTY_REJECTED: { label: 'Petty cash rejected', area: 'OFFICE_CASH' },
  BANK_LIST_CHANGED: { label: 'Bank list changed', area: 'SETTINGS' },
  EXPENSE_HEAD_CHANGED: { label: 'Expense heads changed', area: 'SETTINGS' },
};

export const actionMeta = (action: string) =>
  ACTIONS[action] ?? { label: action.charAt(0) + action.slice(1).toLowerCase().replace(/_/g, ' '), area: 'OTHER' as ActivityArea };

/**
 * The order status an action leaves behind, or null when it does not move the order. Entries written
 * since C1 carry the status itself; older ones (and the demo history) are mapped from the action.
 */
export function statusAfter(e: Pick<AuditEvent, 'action' | 'detail' | 'status'>): OrderStatus | null {
  if (e.status) return e.status;
  switch (e.action) {
    case 'DRAFT_SAVED':
    case 'CREDIT_OVERRIDE_REJECTED':
    case 'PRICE_REJECTED':
      return 'DRAFT';
    case 'PRICE_HOLD':
      return 'PRICE_HOLD';
    case 'SUBMITTED':
      return e.detail.startsWith('Credit blocked') ? 'CREDIT_HOLD' : 'PENDING_INVENTORY';
    case 'CREDIT_OVERRIDE_APPROVED':
      return 'PENDING_INVENTORY';
    case 'ASSIGNED_FOR_LOADING':
    case 'LOAD_RECHECK':
      return 'LOADING';
    case 'RECHECK_REQUESTED':
    case 'LOAD_LINE_FLAGGED':
      return 'RECHECK';
    case 'REVOKED_FROM_TRIP':
    case 'RESTAGED':
      return 'VERIFIED';
    case 'STOP_REMOVED':
      return 'RETURNED_TO_DEPOT';
    case 'RERELEASED':
      return 'ASSIGNED_TO_VEHICLE';
    case 'COUNTER_SALE':
    case 'COUNTER_COMPLETE':
      return 'COMPLETED_COUNTER';
    case 'VERIFIED':
    case 'LOAD_CHECKED':
    case 'DISCREPANCY_FLAGGED':
    case 'ASSIGNED_TO_VEHICLE':
    case 'OUT_FOR_DELIVERY':
    case 'DELIVERED':
    case 'CANCELLED':
      return e.action;
    default:
      return null;
  }
}

/** Before → after status for every order event, replayed from the order's own trail in time order. */
export function orderTransitions(audit: AuditEvent[]) {
  const out = new Map<string, { from: OrderStatus | null; to: OrderStatus | null }>();
  const current = new Map<string, OrderStatus>();
  const ordered = audit.map((e, i) => ({ e, i })).sort((a, b) => a.e.at.localeCompare(b.e.at) || a.i - b.i);
  for (const { e } of ordered) {
    if (!e.orderId) continue;
    const from = current.get(e.orderId) ?? null;
    const to = statusAfter(e);
    out.set(e.id, { from, to: to ?? from });
    if (to) current.set(e.orderId, to);
  }
  return out;
}

export interface ActivityRow {
  id: string;
  at: string;
  action: string;
  label: string;
  area: ActivityArea;
  detail: string;
  user: { id: string; name: string; role: UserRole } | null;
  order: { id: string; orderNo: string; invoiceNo: string | null } | null;
  customer: { id: string; name: string } | null;
  trip: { id: string; tripNumber: string } | null;
  receipt: { id: string; receiptNo: string; context: Receipt['context'] } | null;
  batch: { id: string; batchNumber: string; itemName: string; godownId: string; godown: string } | null;
  /** The counter day the entry belongs to: its closing, or (C2) its opening float count. */
  closing: { id: string; date: string; opening?: true } | null;
  /** E: the supplier, and the purchase or stock-take document the entry is about. */
  supplier: { id: string; name: string } | null;
  doc: { kind: 'PO' | 'GRN' | 'BILL' | 'PAYMENT' | 'COUNT' | 'SCHEDULE' | 'SCAN_ORDER' | 'SCAN_BILL' | 'PRODUCT' | 'NOTICE' | 'CREDIT_NOTE' | 'STOCK_DOC' | 'VOUCHER'; id: string; no: string } | null;
  /** D: the vehicle (fleet board) and, for a moved stop, the trip it came from. */
  vehicle: { id: string; regNumber: string } | null;
  fromTrip: { id: string; tripNumber: string } | null;
  statusFrom: OrderStatus | null;
  statusTo: OrderStatus | null;
}

/** Joins each audit entry to the records it touched. Newest first; same-instant entries keep reverse write order. */
export function activityRows(db: Database): ActivityRow[] {
  const orders = new Map(db.orders.map((o) => [o.id, o]));
  const customers = new Map(db.customers.map((c) => [c.id, c]));
  const users = new Map(db.users.map((u) => [u.id, u]));
  const trips = new Map(db.trips.map((t) => [t.id, t]));
  const receipts = new Map(db.receipts.map((r) => [r.id, r]));
  const batches = new Map(db.batches.map((b) => [b.id, b]));
  const items = new Map(db.items.map((i) => [i.id, i]));
  const closings = new Map(db.counterClosings.map((c) => [c.id, c]));
  const openings = new Map(db.counterOpenings.map((o) => [o.id, o]));
  const godowns = new Map(db.godowns.map((g) => [g.id, g.name]));
  const suppliers = new Map(db.suppliers.map((s) => [s.id, s]));
  const pos = new Map(db.purchaseOrders.map((p) => [p.id, p.poNo]));
  const grns = new Map(db.goodsReceipts.map((g) => [g.id, g.grnNo]));
  const bills = new Map(db.purchaseBills.map((b) => [b.id, b.billRef]));
  const payments = new Map(db.supplierPayments.map((p) => [p.id, p.voucherNo]));
  const counts = new Map(db.stockCounts.map((c) => [c.id, c.countNo]));
  const schedules = new Map(db.countSchedules.map((s) => [s.id, s.name]));
  const vehicles = new Map(db.vehicles.map((v) => [v.id, v]));
  const scans = new Map(db.scannedDocuments.map((s) => [s.id, s]));
  const requests = new Map(db.productRequests.map((r) => [r.id, r.requestNo]));
  const notices = new Map(db.notices.map((n) => [n.id, n.noticeNo]));
  const creditNotes = new Map(db.creditNotes.map((n) => [n.id, n.cnNo ?? 'Credit note (not issued)']));
  const stockDocs = new Map(db.stockDocs.map((d) => [d.id, d.docNo]));
  const vouchers = new Map([...db.mdCashVouchers, ...db.contraVouchers, ...db.pettyVouchers].map((v) => [v.id, v.voucherNo]));
  /** The most specific document an entry touched. */
  const docOf = (r: AuditEvent['refs']): ActivityRow['doc'] => {
    if (!r) return null;
    if (r.creditNoteId && creditNotes.has(r.creditNoteId)) return { kind: 'CREDIT_NOTE', id: r.creditNoteId, no: creditNotes.get(r.creditNoteId)! };
    if (r.stockDocId && stockDocs.has(r.stockDocId)) return { kind: 'STOCK_DOC', id: r.stockDocId, no: stockDocs.get(r.stockDocId)! };
    if (r.voucherId && vouchers.has(r.voucherId)) return { kind: 'VOUCHER', id: r.voucherId, no: vouchers.get(r.voucherId)! };
    // F: a new-product request, a notice, or the scanned document an entry is about.
    if (r.productRequestId && requests.has(r.productRequestId)) return { kind: 'PRODUCT', id: r.productRequestId, no: requests.get(r.productRequestId)! };
    if (r.noticeId && notices.has(r.noticeId)) return { kind: 'NOTICE', id: r.noticeId, no: notices.get(r.noticeId)! };
    if (r.scanId && scans.has(r.scanId)) {
      const s = scans.get(r.scanId)!;
      return { kind: s.kind === 'CUSTOMER_ORDER' ? 'SCAN_ORDER' : 'SCAN_BILL', id: s.id, no: s.scanNo };
    }
    if (r.paymentId && payments.has(r.paymentId)) return { kind: 'PAYMENT', id: r.paymentId, no: payments.get(r.paymentId)! };
    if (r.billId && bills.has(r.billId)) return { kind: 'BILL', id: r.billId, no: bills.get(r.billId)! };
    if (r.grnId && grns.has(r.grnId)) return { kind: 'GRN', id: r.grnId, no: grns.get(r.grnId)! };
    if (r.poId && pos.has(r.poId)) return { kind: 'PO', id: r.poId, no: pos.get(r.poId)! };
    if (r.countId && counts.has(r.countId)) return { kind: 'COUNT', id: r.countId, no: counts.get(r.countId)! };
    if (r.scheduleId && schedules.has(r.scheduleId)) return { kind: 'SCHEDULE', id: r.scheduleId, no: schedules.get(r.scheduleId)! };
    return null;
  };
  const transitions = orderTransitions(db.audit);

  return db.audit
    .map((e, i) => {
      const meta = actionMeta(e.action);
      const order = e.orderId ? orders.get(e.orderId) : undefined;
      const receipt = e.refs?.receiptId ? receipts.get(e.refs.receiptId) : undefined;
      const customer = customers.get(e.refs?.customerId ?? order?.customerId ?? receipt?.customerId ?? '');
      const trip = trips.get(e.refs?.tripId ?? '');
      const batch = batches.get(e.refs?.batchId ?? '');
      const closing = closings.get(e.refs?.closingId ?? '');
      const opening = openings.get(e.refs?.openingId ?? '');
      const user = users.get(e.userId);
      const t = transitions.get(e.id);
      const row: ActivityRow = {
        id: e.id,
        at: e.at,
        action: e.action,
        label: meta.label,
        area: meta.area,
        detail: e.detail,
        user: user ? { id: user.id, name: user.fullName.split(' (')[0], role: e.role ?? primaryRole(user) } : null,
        order: order ? { id: order.id, orderNo: order.orderNo, invoiceNo: order.invoiceNo } : null,
        customer: customer ? { id: customer.id, name: customer.name } : null,
        trip: trip ? { id: trip.id, tripNumber: trip.tripNumber } : null,
        receipt: receipt ? { id: receipt.id, receiptNo: receipt.receiptNo, context: receipt.context } : null,
        batch: batch ? { id: batch.id, batchNumber: batch.batchNumber, itemName: items.get(batch.itemId)?.name ?? '', godownId: batch.godownId, godown: godowns.get(batch.godownId) ?? '' } : null,
        closing: closing ? { id: closing.id, date: closing.date } : opening ? { id: opening.id, date: opening.date, opening: true } : null,
        supplier: e.refs?.supplierId && suppliers.has(e.refs.supplierId) ? { id: e.refs.supplierId, name: suppliers.get(e.refs.supplierId)!.name } : null,
        doc: docOf(e.refs),
        vehicle: e.refs?.vehicleId && vehicles.has(e.refs.vehicleId) ? { id: e.refs.vehicleId, regNumber: vehicles.get(e.refs.vehicleId)!.regNumber } : null,
        fromTrip: e.refs?.fromTripId && trips.has(e.refs.fromTripId) ? { id: e.refs.fromTripId, tripNumber: trips.get(e.refs.fromTripId)!.tripNumber } : null,
        statusFrom: t?.from ?? null,
        statusTo: t?.to ?? null,
      };
      return { row, i };
    })
    .sort((a, b) => b.row.at.localeCompare(a.row.at) || b.i - a.i)
    .map((x) => x.row);
}

const haystack = (r: ActivityRow) =>
  [
    r.label,
    r.action,
    r.detail,
    r.user?.name,
    r.order?.orderNo,
    r.order?.invoiceNo,
    r.customer?.name,
    r.trip?.tripNumber,
    r.receipt?.receiptNo,
    r.batch?.batchNumber,
    r.batch?.itemName,
    r.closing?.date,
    r.supplier?.name,
    r.doc?.no,
    r.vehicle?.regNumber,
    r.fromTrip?.tripNumber,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

/** Applies the filters; every word of `q` must appear somewhere in the row. */
export function filterActivity(rows: ActivityRow[], query: ActivityQuery) {
  const f = parse(activityQuerySchema, query);
  const words = (f.q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((r) => {
    const day = localDate(new Date(r.at));
    if (f.from && day < f.from) return false;
    if (f.to && day > f.to) return false;
    if (f.userId && r.user?.id !== f.userId) return false;
    if (f.area && r.area !== f.area) return false;
    if (f.action && r.action !== f.action) return false;
    if (f.orderId && r.order?.id !== f.orderId) return false;
    if (words.length) {
      const text = haystack(r);
      if (!words.every((w) => text.includes(w))) return false;
    }
    return true;
  });
}

/** GET /api/activity — `byArea` counts every area under the other filters, for the area chips. */
export function activityLog(query: ActivityQuery = {}) {
  const db = getDb();
  const all = activityRows(db);
  const others = filterActivity(all, { ...query, area: undefined });
  const rows = query.area ? others.filter((r) => r.area === query.area) : others;
  const byArea = Object.fromEntries(AREAS.map((a) => [a.key, others.filter((r) => r.area === a.key).length])) as Record<ActivityArea, number>;
  return { rows, total: all.length, byArea };
}

const stamp = (iso: string) => {
  const d = new Date(iso);
  return `${localDate(d)} ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
};

/** The filtered log as CSV (Module K lists activity logs among the targeted reports). */
export function activityCsv(rows: ActivityRow[]) {
  return toCsv(
    ['Date & time', 'User', 'Role', 'Area', 'Action', 'Detail', 'Status before', 'Status after', 'Order', 'Invoice', 'Customer', 'Trip', 'Receipt', 'Batch', 'Item', 'Counter closing', 'Supplier', 'Document', 'Entry id'],
    rows.map((r) => [
      stamp(r.at),
      r.user?.name,
      r.user?.role,
      areaLabel(r.area),
      r.label,
      r.detail,
      r.statusFrom !== r.statusTo ? r.statusFrom : null,
      r.statusFrom !== r.statusTo ? r.statusTo : null,
      r.order?.orderNo,
      r.order?.invoiceNo,
      r.customer?.name,
      r.trip?.tripNumber,
      r.receipt?.receiptNo,
      r.batch?.batchNumber,
      r.batch?.itemName,
      r.closing?.date,
      r.supplier?.name,
      r.doc?.no,
      r.id,
    ]),
  );
}
