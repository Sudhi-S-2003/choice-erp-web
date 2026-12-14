// E: purchase orders and two-step receiving (goods arrive, then the assigned godown person inspects): the status
// and reject-reason labels, the statuses a PO can still be edited in, and the PO and receiving-note views.
import type { Company, GoodsReceipt, GrnLine, GrnStatus, Godown, ItemBatch, PoLine, PoStatus, PurchaseOrder, RejectReason, StockItem, Supplier, User } from '../types';

export const PO_STATUS_LABEL: Record<PoStatus, string> = {
  DRAFT: 'Draft',
  AWAITING_APPROVAL: 'Awaiting approval',
  APPROVED: 'Approved',
  SENT: 'Sent',
  PARTLY_RECEIVED: 'Partly received',
  RECEIVED: 'Received',
  CLOSED: 'Short-closed',
  CANCELLED: 'Cancelled',
};

export const REJECT_REASON_LABEL: Record<RejectReason, string> = {
  DAMAGED: 'Damaged',
  WRONG_ITEM: 'Wrong item / brand',
  SHORT_EXPIRY: 'Short expiry',
  EXCESS: 'Excess over PO',
};

/** Statuses a PO can still be edited in; an edit always takes it back to DRAFT. */
export const EDITABLE_PO: PoStatus[] = ['DRAFT', 'AWAITING_APPROVAL', 'APPROVED'];

/** The opening balance as the supplier has it now: an edit sends it only when it changed (the form of hooks/usePurchaseActions.ts). */
export interface OpeningNow {
  openingBalance: number;
  openingAsOf: string;
}

export interface PoLineProgress {
  poLineId: string;
  itemId: string;
  ordered: number;
  rate: number;
  /** On every receiving note (supplier's delivery notes). */
  delivered: number;
  /** Delivered on notes still waiting for inspection. */
  inspecting: number;
  received: number;
  accepted: number;
  notAccepted: number;
  excess: number;
  /** Ordered − accepted; 0 once the PO is short-closed or cancelled. */
  pending: number;
  /** What a short-close dropped. */
  shortClosed: number;
}

/** A PO line with its item and its progress (ordered / delivered / received / accepted / pending). */
export interface PoLineView extends PoLine {
  item: StockItem;
  progress: PoLineProgress;
}

/** A receiving note as its PO lists it. */
export interface PoGrnRef {
  id: string;
  grnNo: string;
  status: GrnStatus;
  supplierDocNo: string;
  createdAt: string;
  billId: string | null;
}

export interface PoView extends Omit<PurchaseOrder, 'lines'> {
  supplier: Supplier;
  godown: Godown;
  company: Company;
  createdByUser: User | null;
  approvedByUser: User | null;
  rejectedByUser: User | null;
  sentByUser: User | null;
  lines: PoLineView[];
  needsApproval: boolean;
  approvalLimit: number;
  grns: PoGrnRef[];
  pendingQty: number;
}

/** A purchase order as a list row (A7, 0.2.0 step 2a-2): the header with how many lines and receiving notes it has, never them. */
export interface PoRowView extends Omit<PoView, 'lines' | 'grns'> {
  lineCount: number;
  grnCount: number;
}

/** A receiving-note line with its item, what the PO ordered at what rate, and the batches already in that godown. */
export interface GrnLineView extends GrnLine {
  item: StockItem;
  ordered: number;
  rate: number;
  gstRate: PoLine['gstRate'];
  /** Still open on the PO for this line before this note's inspection (accepted can't exceed it). */
  open: number | null;
  batch: ItemBatch | null;
  existingBatches: { batchNumber: string; expiryDate: string }[];
}

export interface GrnView extends Omit<GoodsReceipt, 'lines'> {
  supplier: Supplier;
  po: Pick<PurchaseOrder, 'id' | 'poNo' | 'status' | 'expectedDate'>;
  godown: Godown;
  assignee: User | null;
  createdByUser: User | null;
  inspectedByUser: User | null;
  lines: GrnLineView[];
}
