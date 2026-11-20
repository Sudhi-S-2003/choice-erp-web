// A1: sister-company invoices (Incoming). When one company bills the other, the buyer's purchase desk receives the
// invoice as a purchase order and an arrival for the godown to inspect, then enters the bill. The stages, their
// labels, the receive form and the list row.
import type { IncomingInvoice } from '../types';

export type IncomingStage = 'NEW' | 'AWAITING_INSPECTION' | 'TO_BILL' | 'BILLED';

export const INCOMING_STAGE_LABEL: Record<IncomingStage, string> = {
  NEW: 'To receive',
  AWAITING_INSPECTION: 'Awaiting inspection',
  TO_BILL: 'Inspected · enter bill',
  BILLED: 'Billed',
};

export interface ReceiveIncomingInput {
  godownId: string;
  assignedTo: string;
  /** The buyer's product for each invoice line (by line number), where it was not matched by SKU or name. */
  items: { lineNo: number; itemId: string }[];
}

/** Receiving the sister's invoice: a line chosen by hand names our product; live, by the seller's line id (the form of hooks/usePurchaseActions.ts). */
export interface ReceiveIncomingForm extends Omit<ReceiveIncomingInput, 'items'> {
  items: { lineNo: number; itemId: string; lineId?: string }[];
}

/** GET /api/incoming — a sister invoice addressed to this company, with where it stands here. */
export interface IncomingRow extends IncomingInvoice {
  stage: IncomingStage;
  poNo: string | null;
  grnId: string | null;
  grnNo: string | null;
  billRef: string | null;
  /** The buyer's product matched to each invoice line (by SKU or name), or null. */
  matches: (string | null)[];
}

/** What receiving a sister invoice answers with: the purchase order and the receiving note made for it. */
export interface ReceiveIncomingResult {
  poId: string;
  grnId: string;
  grnNo: string;
}
