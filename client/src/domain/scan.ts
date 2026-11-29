// F: scan & identify (point 13): a scanned customer order or supplier bill, read line by line and matched to the
// item master. The status and line-state labels, the permission each desk's scans need, and the analysis the
// review screen reads, with the two match types it shows. The reading and matching run on the API.
import type { Permission } from '../auth/permissions.generated';
import { DESK_ACCESS } from '../auth/deskAccess';
import type { ExtractedLine, PriceLevel, ProductRequest, ScanKind, ScanStatus } from '../types';

export const SCAN_STATUS_LABEL: Record<ScanStatus, string> = { READ: 'Read', NEEDS_REVIEW: 'Needs review', CONVERTED: 'Converted', DISCARDED: 'Discarded' };

/** What a desk's scans need: a scanned order becomes a sales order, a scanned bill a supplier bill. The screens read it too. */
export const SCAN_DESK: Record<ScanKind, readonly Permission[]> = { CUSTOMER_ORDER: DESK_ACCESS.scanCustomerOrders, SUPPLIER_BILL: DESK_ACCESS.scanSupplierBills };

// ---------------------------------------------------------------------------
// Matching: a product candidate and the party match
// ---------------------------------------------------------------------------

export interface Candidate {
  itemId: string;
  score: number;
  reason: string;
}

export interface PartyMatch {
  partyId: string | null;
  confidence: number;
  reason: string;
  candidates: { partyId: string; score: number; reason: string }[];
  needsChoice: boolean;
}

// ---------------------------------------------------------------------------
// Analysis: the engine's reading of a scan against today's masters (plus a person's choices)
// ---------------------------------------------------------------------------

export type LineState = 'MATCHED' | 'NEEDS_CHOICE' | 'UNMATCHED' | 'PENDING_PRODUCT' | 'QTY_PROBLEM' | 'NOT_ON_PO';

export const LINE_STATE_LABEL: Record<LineState, string> = {
  MATCHED: 'Matched',
  NEEDS_CHOICE: 'Choose the product',
  UNMATCHED: 'Not on the item master',
  PENDING_PRODUCT: 'New product waiting for approval',
  QTY_PROBLEM: 'Check the quantity',
  NOT_ON_PO: 'Not on the PO / receiving note',
};

export interface ProductSuggestion {
  name: string;
  /** A unit of inventory's list, and its code; null and '' when the document's unit is not on it. */
  unitId: string | null;
  primaryUom: string;
  gstRate: number | null;
  hsnCode: string;
  shortCode: string | null;
  /** A group of inventory's list, or (`groupIsNew`) a name to be added there. */
  groupId: string | null;
  group: string;
  groupIsNew: boolean;
  purchaseRate: number | null;
  sellingPrice: number | null;
  /** Where the GST / HSN came from, so the person knows what to check. */
  taxFrom: string;
}

export interface LineAnalysis {
  line: ExtractedLine;
  itemId: string | null;
  /** AUTO = the engine; PERSON = chosen on the review screen; NEW_PRODUCT = an approved request. */
  how: 'AUTO' | 'PERSON' | 'NEW_PRODUCT';
  confidence: number;
  reason: string;
  candidates: Candidate[];
  /** In the item's unit. */
  qty: number | null;
  qtyNote: string | null;
  qtyProblem: string | null;
  /** The rate the order / bill will carry (price level for orders, as billed for supplier bills). */
  rate: number | null;
  rateNote: string | null;
  gstRate: number | null;
  /** Supplier bills: the PO line it is billed against. */
  poLineId: string | null;
  poNo: string | null;
  expectedQty: number | null;
  expectedRate: number | null;
  godownId: string | null;
  request: Pick<ProductRequest, 'id' | 'requestNo' | 'status' | 'decisionNote'> | null;
  suggestion: ProductSuggestion | null;
  state: LineState;
}

export interface ScanOverrides {
  partyId?: string | null;
  /** lineNo → the product a person chose (null = no product). */
  picks?: Record<number, string | null>;
  priceLevel?: PriceLevel;
  grnIds?: string[];
}

export interface ScanAnalysis {
  party: PartyMatch & { chosen: boolean };
  priceLevel: PriceLevel | null;
  lines: LineAnalysis[];
  /** Supplier bills: the receiving notes the bill is checked against. */
  grn: { ids: string[]; nos: string[]; poNos: string[]; reason: string; available: { id: string; grnNo: string; poNo: string; supplierDocNo: string; inspectedAt: string | null }[] } | null;
  /** A supplier bill with the same number is already entered. */
  duplicateOf: string | null;
  needsReview: boolean;
  threshold: number;
}
