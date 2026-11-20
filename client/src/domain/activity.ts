// Activity log (blueprint Module L): the immutable audit trail as one searchable list. Each row carries who, when,
// what it touched (order, customer, trip, receipt, batch, counter closing, supplier, document) and, for orders, the
// status before and after. The areas, their labels and the row shape.
import type { OrderStatus, Receipt, UserRole } from '../types';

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

/** GET /api/activity — `byArea` counts every area under the other filters, for the area chips. */
export interface ActivityLog {
  rows: ActivityRow[];
  total: number;
  byArea: Record<ActivityArea, number>;
}
