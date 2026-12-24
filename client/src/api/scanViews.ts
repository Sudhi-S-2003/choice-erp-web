// The scan screens' view shapes, built from document-scan-service (api/scan.ts), so the desk
// list, the review and the new-product list read one shape. Typed against the screens' needs, without
// casts. What the live service does not keep on a row (the line count, the created document's number) is null.
import type { LineAnalysis, ScanAnalysis } from '../domain/scan';
import type { ExtractedLine, ProductRequestStatus, ScanConversionLine, ScanKind, ScanStatus } from '../types';
import type { OrderLookups } from './billingViews';
import type { ApiAnalysis, ApiDocument, ApiDocumentRow, ApiDocumentStatus, ApiLineAnalysis, ApiProductRequest, ApiScanLine } from './scan';

/** The scan statuses, and the service's two more: still being read, and could not be read. */
export type ScanState = ScanStatus | 'READING' | 'UNREADABLE';

/** A document still open for review and conversion (kept here, not in ./scan, so this file imports only types from it). */
export const OPEN_STATUSES: readonly ApiDocumentStatus[] = ['UPLOADED', 'PROCESSING', 'EXTRACTED', 'OCR_FAILED', 'VERIFIED'];

export interface ScanRowView {
  id: string;
  scanNo: string;
  kind: ScanKind;
  fileName: string;
  mimeType: string;
  /** A built-in sample document: always false (the service has none). */
  sample: boolean;
  simulated: boolean;
  status: ScanState;
  partyName: string | null;
  docNo: string | null;
  /** Lines read; not on a live list row. */
  lines: number | null;
  created: { kind: 'ORDER' | 'BILL'; id: string; no: string | null } | null;
  scannedBy: string | null;
  scannedAt: string;
  confirmedBy: string | null;
  confirmedAt: string | null;
  discardedBy: string | null;
  discardReason: string | null;
  /** Why the reader could not read it, or that it is retrying. */
  readError: string | null;
}

export interface ScanDetailView extends ScanRowView {
  /** Web 0.1.0: approved as read (VERIFIED) but not yet linked or converted: a link goes straight to the record. */
  verified?: boolean;
  /** `url` is null: the original is fetched on its own with the book's header (api/scan getDocumentFile). */
  file: { name: string; mimeType: string; url: string | null };
  extraction: {
    reader: { name: string | null; simulated: boolean };
    party: { name: string | null; phone: string | null; gstin: string | null; address: string | null };
    docNo: string | null;
    docDate: string | null;
    lines: ExtractedLine[];
    totals: { taxable: number | null; tax: number | null; total: number | null } | null;
    notes: string[];
    /** Said when its title is another document's than the one it was scanned as. */
    wrongDocument: string | null;
  };
  conversion: ScanConversionLine[];
  analysis: ScanAnalysis;
  /** Live: the server is still reading it; ask again shortly. */
  reading: boolean;
}

export interface ProductRequestView {
  id: string;
  requestNo: string;
  status: ProductRequestStatus;
  name: string;
  /** The unit of the list it was asked for in; null from an older service. */
  unitId: string | null;
  primaryUom: string;
  uomPrecision: number;
  gstRate: number;
  hsnCode: string;
  shortCode: string | null;
  /** Null: not on the list yet. */
  groupId: string | null;
  group: string;
  /** Only for someone who may see cost. */
  purchaseRate: number | null;
  sellingPrice: number | null;
  mrp: number | null;
  source: { scanId: string; lineNo: number; raw: string } | null;
  scanNo: string | null;
  scanKind: ScanKind | null;
  requestedBy: string;
  requestedAt: string;
  requestedByName: string | null;
  decidedByName: string | null;
  decisionNote: string | null;
  sku: string | null;
}

const READ_ERROR: Record<string, string> = {
  NOTHING_READABLE: 'Nothing readable was found on it.',
  PDF_NO_TEXT_LAYER: 'The PDF is a scanned picture with no text in it: upload a photo of the page instead.',
  PDF_UNREADABLE: 'The PDF could not be opened.',
  IMAGE_TOO_LARGE: 'The picture is over 40 megapixels: take it again at a lower resolution.',
  IMAGE_UNREADABLE: 'The picture could not be opened.',
  MAX_ATTEMPTS: 'The reader gave up after three tries.',
  FILE_MISSING: 'The original is missing on the server.',
  OCR_TIMEOUT: 'Reading is taking longer than usual; it is trying again.',
};
const readError = (code: string | null | undefined) => (code ? (READ_ERROR[code] ?? `The reader stopped (${code}).`) : null);

const OWN_SALE = 'If it is one of our own, the sale is already entered: discard this scan. If the customer wants the same goods again, choose the customer and check every line.';
const WRONG_DOCUMENT: Record<ScanKind, Record<string, string>> = {
  CUSTOMER_ORDER: { TAX_INVOICE: `This looks like an invoice, not an order. ${OWN_SALE}`, E_WAY_BILL: `This looks like an e-Way Bill, not an order. ${OWN_SALE}` },
  SUPPLIER_BILL: { E_WAY_BILL: 'This looks like an e-Way Bill, not the supplier’s bill. Discard it and scan the tax invoice.' },
};

const kindOf = (documentType: string): ScanKind => (documentType === 'PURCHASE_BILL' ? 'SUPPLIER_BILL' : 'CUSTOMER_ORDER');

function stateOf(status: ApiDocument['status'], reading: boolean, needsReview: boolean): ScanState {
  if (status === 'LINKED_TO_TRANSACTION') return 'CONVERTED';
  if (status === 'REJECTED') return 'DISCARDED';
  if (status === 'PROCESSING' || reading) return 'READING';
  if (status === 'OCR_FAILED') return 'UNREADABLE';
  return needsReview ? 'NEEDS_REVIEW' : 'READ';
}

/** What was made from the scan, or (web 0.1.0) the order or bill it was linked to (its references). */
const createdOf = (d: { createdOrderId?: string | null; createdBillId?: string | null; references?: { referenceType: string; referenceId: string }[] | null }): ScanRowView['created'] =>
  d.createdOrderId ? { kind: 'ORDER', id: d.createdOrderId, no: null } : d.createdBillId ? { kind: 'BILL', id: d.createdBillId, no: null } : linkedOf(d.references);

function linkedOf(refs: { referenceType: string; referenceId: string }[] | null | undefined): ScanRowView['created'] {
  const r = refs?.find((x) => x.referenceType === 'ORDER' || x.referenceType === 'PURCHASE_BILL');
  return r ? { kind: r.referenceType === 'ORDER' ? 'ORDER' : 'BILL', id: r.referenceId, no: null } : null;
}

/** A live list row. An upload not yet claimed by the reader (never read, no reader) counts as being read. */
export function toScanRow(r: ApiDocumentRow): ScanRowView {
  const queued = r.status === 'UPLOADED' && !r.readerName && r.ocrAttempts === 0;
  return {
    id: r.id,
    scanNo: r.docNo,
    kind: kindOf(r.documentType),
    fileName: r.fileName,
    mimeType: r.mimeType,
    sample: false,
    simulated: r.readerSimulated,
    status: stateOf(r.status, queued, r.reviewStatus !== 'READ'),
    partyName: r.partyName ?? null,
    docNo: r.invoiceNumber ?? null,
    lines: null,
    created: createdOf(r),
    scannedBy: r.uploadedByName ?? null,
    scannedAt: r.createdAt,
    confirmedBy: r.verifiedByName ?? null,
    confirmedAt: r.linkedAt ?? r.verifiedAt ?? null,
    discardedBy: r.discardedByName ?? null,
    discardReason: r.discardReason ?? r.rejectReason ?? null,
    readError: r.status === 'OCR_FAILED' || r.status === 'PROCESSING' ? readError(r.ocrErrorCode) : null,
  };
}

export const toExtractedLine = (l: ApiScanLine): ExtractedLine => ({
  lineNo: l.lineNo,
  raw: l.raw ?? l.description,
  description: l.description,
  code: l.code ?? null,
  qty: l.qty ?? null,
  unit: l.unit ?? null,
  rate: l.unitPrice ?? null,
  gstRate: l.taxRate ?? null,
  hsn: l.hsn ?? null,
  amount: l.amount ?? null,
  legibility: l.legibility ?? 1,
});

const toLineAnalysis = (l: ApiLineAnalysis): LineAnalysis => ({
  line: toExtractedLine(l.line),
  itemId: l.itemId ?? null,
  how: l.how,
  confidence: l.confidence,
  reason: l.reason,
  candidates: l.candidates,
  qty: l.qty ?? null,
  qtyNote: l.qtyNote ?? null,
  qtyProblem: l.qtyProblem ?? null,
  rate: l.rate ?? null,
  rateNote: l.rateNote ?? null,
  gstRate: l.gstRate ?? null,
  poLineId: l.poLineId ?? null,
  poNo: l.poNo ?? null,
  expectedQty: l.expectedQty ?? null,
  expectedRate: l.expectedRate ?? null,
  godownId: l.godownId ?? null,
  request: l.request ? { id: l.request.id, requestNo: l.request.requestNo, status: l.request.status, decisionNote: l.request.decisionNote ?? null } : null,
  suggestion: l.suggestion
    ? {
        name: l.suggestion.name,
        unitId: l.suggestion.unitId ?? null,
        primaryUom: l.suggestion.primaryUom,
        gstRate: l.suggestion.gstRate ?? null,
        hsnCode: l.suggestion.hsnCode,
        shortCode: l.suggestion.shortCode ?? null,
        groupId: l.suggestion.groupId ?? null,
        group: l.suggestion.group,
        groupIsNew: l.suggestion.groupIsNew ?? false,
        purchaseRate: l.suggestion.purchaseRate ?? null,
        sellingPrice: l.suggestion.sellingPrice ?? null,
        taxFrom: l.suggestion.taxFrom,
      }
    : null,
  state: l.state,
});

export const toScanAnalysis = (a: ApiAnalysis): ScanAnalysis => ({
  party: { partyId: a.party.partyId ?? null, confidence: a.party.confidence, reason: a.party.reason, candidates: a.party.candidates, needsChoice: a.party.needsChoice, chosen: a.party.chosen },
  priceLevel: a.priceLevel ?? null,
  lines: a.lines.map(toLineAnalysis),
  grn: a.grn
    ? {
        ids: a.grn.ids,
        nos: a.grn.nos,
        poNos: a.grn.poNos,
        reason: a.grn.reason,
        available: a.grn.available.map((g) => ({ id: g.id, grnNo: g.grnNo, poNo: g.poNo ?? '', supplierDocNo: g.supplierDocNo ?? '', inspectedAt: g.inspectedAt ?? null })),
      }
    : null,
  duplicateOf: a.duplicateOf ?? null,
  needsReview: a.needsReview,
  threshold: a.threshold,
});

const HOW: Record<string, ScanConversionLine['how']> = { AUTO: 'AUTO', PERSON: 'PERSON', SKIPPED: 'SKIPPED', NEW_PRODUCT: 'PERSON' };

/** A live document with its analysis; names come from the people the desk has loaded (the detail carries ids only). */
export function toScanDetail({ doc: d, analysis }: { doc: ApiDocument; analysis: ApiAnalysis }, lookups: OrderLookups): ScanDetailView {
  const person = (id: string | null | undefined) => (id ? (lookups.users?.get(id)?.fullName.split(' (')[0] ?? null) : null);
  const w = d.workingData;
  const isBill = d.documentType === 'PURCHASE_BILL';
  const reading = d.status === 'PROCESSING' || (d.status === 'UPLOADED' && !d.readerName && d.ocrAttempts === 0 && !!d.ocrNextAttemptAt);
  const taxes = [w.cgstAmount, w.sgstAmount, w.igstAmount].filter((x): x is number => x != null);
  const totals = w.taxableAmount == null && w.totalAmount == null && taxes.length === 0 ? null : { taxable: w.taxableAmount ?? null, tax: taxes.length ? taxes.reduce((s, x) => s + x, 0) : null, total: w.totalAmount ?? null };
  const party = w.party ?? { name: null, phone: null, gstin: null, address: null };
  const a = toScanAnalysis(analysis);
  return {
    id: d.id,
    scanNo: d.docNo,
    kind: kindOf(d.documentType),
    fileName: d.fileName,
    mimeType: d.mimeType,
    sample: false,
    simulated: d.readerSimulated,
    status: stateOf(d.status, reading, a.needsReview),
    partyName: analysis.partyName ?? (isBill ? w.vendorName : party.name) ?? null,
    docNo: w.invoiceNumber ?? null,
    lines: w.lineItems.length,
    created: createdOf(d),
    verified: d.status === 'VERIFIED',
    scannedBy: person(d.uploadedBy),
    scannedAt: d.createdAt,
    confirmedBy: person(d.linkedBy ?? d.verifiedBy),
    confirmedAt: d.linkedAt ?? d.verifiedAt ?? null,
    discardedBy: person(d.rejectedBy),
    discardReason: d.rejectReason ?? null,
    readError: d.status === 'OCR_FAILED' || d.status === 'PROCESSING' ? readError(d.ocrErrorCode) : null,
    file: { name: d.fileName, mimeType: d.mimeType, url: null },
    extraction: {
      reader: { name: d.readerName ?? null, simulated: d.readerSimulated },
      // A bill's supplier is the vendor name and GSTIN (what the analysis matches on)
      party: isBill ? { name: w.vendorName ?? party.name ?? null, phone: party.phone ?? null, gstin: w.vendorGstin ?? party.gstin ?? null, address: party.address ?? null } : { name: party.name ?? null, phone: party.phone ?? null, gstin: party.gstin ?? null, address: party.address ?? null },
      docNo: w.invoiceNumber ?? null,
      docDate: w.invoiceDate ?? null,
      lines: w.lineItems.map(toExtractedLine),
      totals,
      notes: w.notes ?? [],
      wrongDocument: WRONG_DOCUMENT[kindOf(d.documentType)][w.looksLike ?? ''] ?? null,
    },
    conversion: (d.conversion ?? []).map((c) => ({ lineNo: c.lineNo, itemId: c.itemId ?? null, qty: c.qty ?? null, rate: c.rate ?? null, how: HOW[c.how] ?? 'AUTO', confidence: c.confidence ?? null, note: c.note ?? null })),
    analysis: a,
    reading,
  };
}

export const toProductRequest = (r: ApiProductRequest): ProductRequestView => ({
  id: r.id,
  requestNo: r.requestNo,
  status: r.status,
  name: r.name,
  unitId: r.unitId ?? null,
  primaryUom: r.primaryUom,
  uomPrecision: r.uomPrecision,
  gstRate: r.gstRate,
  hsnCode: r.hsnCode,
  shortCode: r.shortCode ?? null,
  groupId: r.groupId ?? null,
  group: r.group,
  purchaseRate: r.purchaseRate ?? null,
  sellingPrice: r.sellingPrice ?? null,
  mrp: r.mrp ?? null,
  source: r.documentId && r.sourceLineNo != null ? { scanId: r.documentId, lineNo: r.sourceLineNo, raw: r.sourceRaw ?? '' } : null,
  scanNo: r.scanNo ?? null,
  scanKind: r.scanKind === 'PURCHASE_BILL' ? 'SUPPLIER_BILL' : r.scanKind === 'CUSTOMER_ORDER' ? 'CUSTOMER_ORDER' : null,
  requestedBy: r.requestedBy,
  requestedAt: r.requestedAt,
  requestedByName: r.requestedByName ?? null,
  decidedByName: r.decidedByName ?? null,
  decisionNote: r.decisionNote ?? null,
  sku: r.sku ?? null,
});

