// Scan and identify on document-scan-service (port 4008): upload a customer order or a supplier bill, let the server read
// it, review the analysis, and convert it into a draft sales order or a supplier bill; new products asked for from
// unmatched lines. Shapes are the real answers (the staging traces and the service's DTOs). Paths from ./endpoints.ts.
//
// Where the service differs from 07-CROSS-CUTTING-SERVICES.md (the service is the truth):
// - The upload is POST /documents, multipart, with a `documentType` field (CUSTOMER_ORDER, PURCHASE_BILL and three
//   delivery types), not /documents/upload with `kind`. Nothing is read at upload time: the answer is the new document,
//   UPLOADED; a worker reads it within seconds (PROCESSING, then EXTRACTED or OCR_FAILED). The same bytes again answer the
//   existing document with `duplicate: true`.
// - There is no /confirm: convert-order (order:create) makes a DRAFT order; convert-bill (purchase:bill_match_3way and
//   pricing:cost_view) makes a real supplier bill through procurement's 3-way check. Every read line must be either
//   converted or left off with a reason. Both are idempotent on the document (a repeat after success is 409).
// - A supplier bill is invisible to someone without pricing:cost_view (left out of the list, 404 by id).
// - The screens name some fields differently: unitPrice (rate), taxRate (gstRate), invoiceNumber / invoiceDate
//   (docNo / docDate), and the totals are separate amounts. The analysis names items and parties by id only.
// - No call takes an idempotency key; state guards refuse a repeat (409).
import { z } from 'zod';
import { download, request, upload } from './client';
import { ENDPOINTS, pathOf } from './endpoints';
import { PageMetaSchema, totalOf } from './paging';
import { OPEN_STATUSES } from './scanViews';
import type { CostRule } from './procurement';
import type { ProductRequestStatus } from '../types';

/** A product request's states; WITHDRAWN: the requester took it back while it waited (0.2.0 piece 9d). */
export const PRODUCT_REQUEST_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN'] as const satisfies readonly ProductRequestStatus[];

const text = z.string().nullish();
const amount = z.number().nullish();

export const DOCUMENT_STATUSES = ['UPLOADED', 'PROCESSING', 'EXTRACTED', 'OCR_FAILED', 'VERIFIED', 'REJECTED', 'LINKED_TO_TRANSACTION'] as const;
const StatusSchema = z.enum(DOCUMENT_STATUSES);
export type ApiDocumentStatus = z.infer<typeof StatusSchema>;

/** The desk documents: a customer's order (billing) or a supplier's tax invoice (purchase). */
export type ApiDeskType = 'CUSTOMER_ORDER' | 'PURCHASE_BILL';

// ---------------------------------------------------------------- the desk list

const DocumentRowSchema = z.object({
  id: z.string(),
  docNo: z.string(),
  documentType: z.string(),
  status: StatusSchema,
  fileName: z.string(),
  mimeType: z.string(),
  readerName: text,
  readerSimulated: z.boolean(),
  invoiceNumber: text,
  totalAmount: amount,
  ocrAttempts: z.number(),
  ocrErrorCode: text,
  createdOrderId: text,
  createdBillId: text,
  rejectReason: text,
  uploadedBy: z.string(),
  verifiedAt: text,
  linkedAt: text,
  createdAt: z.string(),
  uploadedByName: text,
  verifiedByName: text,
  /** The matched party once converted, else the name as read. */
  partyName: text,
  discardedByName: text,
  discardReason: text,
  /** Open desk documents only: READ (everything matched with confidence) or NEEDS_REVIEW. */
  reviewStatus: text,
});
export type ApiDocumentRow = z.infer<typeof DocumentRowSchema>;

const DocumentPageSchema = z.object({
  items: z.array(DocumentRowSchema),
  // Page 1 numbered (the count); a page read by cursor has no total (0.2.0 step 2a-2)
  pagination: z.union([PageMetaSchema, z.object({ limit: z.number(), totalItems: z.null(), totalCapped: z.boolean().optional() })]),
  nextCursor: text,
});

/**
 * GET /documents (document:scan_view), one page by cursor (Stage 8; cursor since 0.2.0 step 2a-2): the desk's documents newest first, `statuses`
 * narrowing (null: all). Each open row is analysed on the server for its review state, so pages stay small (25).
 */
/** A scan list's date ranges: scanned (`from`, `to`, createdAt) and the document's own date (`invoiceFrom`, `invoiceTo`). */
export interface ScanDates {
  from?: string;
  to?: string;
  invoiceFrom?: string;
  invoiceTo?: string;
}

/** One page asked by cursor: page 1 sends neither a page nor a cursor, a later page the cursor it was given only. */
export interface ScanListAsk {
  cursor?: string;
  limit: number;
}

// The document's own dates alone make the service list by that date; no sort is sent, so it always picks the one it can serve
// (0.2.0 step 2a-2: by cursor, the page number gone)
export async function listDocuments(type: ApiDeskType, statuses: readonly ApiDocumentStatus[] | null, p: ScanListAsk, signal?: AbortSignal, dates: ScanDates = {}): Promise<{ rows: ApiDocumentRow[]; total: number | null; capped: boolean; nextCursor: string | null }> {
  const size = Math.min(Math.max(1, p.limit), 100);
  const res = await request(ENDPOINTS.scan.documents, { query: { documentType: type, status: statuses?.length ? statuses.join(',') : undefined, ...(p.cursor && { cursor: p.cursor }), limit: size, from: dates.from || undefined, to: dates.to || undefined, invoiceFrom: dates.invoiceFrom || undefined, invoiceTo: dates.invoiceTo || undefined }, signal, schema: DocumentPageSchema });
  return { rows: res.items, total: res.pagination.totalItems, capped: res.pagination.totalCapped === true, nextCursor: res.nextCursor ?? null };
}

/** How many of the desk's documents are still open (the badge and the "to confirm" count). */
export async function countOpenDocuments(type: ApiDeskType, signal?: AbortSignal): Promise<number> {
  const res = await request(ENDPOINTS.scan.documents, { query: { documentType: type, status: OPEN_STATUSES.join(','), page: 1, limit: 1 }, signal, schema: DocumentPageSchema });
  return res.pagination.totalItems ?? 0;
}

// ---------------------------------------------------------------- one document

const LineSchema = z.object({
  lineNo: z.number(),
  raw: text,
  description: z.string(),
  code: text,
  hsn: text,
  qty: amount,
  unit: text,
  unitPrice: amount,
  taxRate: amount,
  amount,
  /** 0..1, how legible the reader found the line (1 for a line typed by a person). */
  legibility: amount,
});
export type ApiScanLine = z.infer<typeof LineSchema>;

const WorkingDataSchema = z.object({
  invoiceNumber: text,
  invoiceDate: text,
  vendorGstin: text,
  vendorName: text,
  taxableAmount: amount,
  cgstAmount: amount,
  sgstAmount: amount,
  igstAmount: amount,
  roundOff: amount,
  totalAmount: amount,
  party: z.object({ name: text, phone: text, gstin: text, address: text }).nullish(),
  lineItems: z.array(LineSchema),
  notes: z.array(z.string()).nullish(),
  /** What its title says it is, when that is an invoice or an e-Way Bill. */
  looksLike: text,
});

const ConversionLineSchema = z.object({ lineNo: z.number(), itemId: text, qty: amount, rate: amount, how: z.string(), confidence: amount, note: text });

const DocumentSchema = z.object({
  id: z.string(),
  docNo: z.string(),
  documentType: z.string(),
  status: StatusSchema,
  fileName: z.string(),
  mimeType: z.string(),
  readerName: text,
  readerSimulated: z.boolean(),
  ocrAttempts: z.number(),
  ocrNextAttemptAt: text,
  ocrErrorCode: text,
  /** The person's verified data, else their saved draft, else what was read. */
  workingData: WorkingDataSchema,
  /** How each line went onto the order or bill; null until converted. */
  conversion: z.array(ConversionLineSchema).nullish(),
  createdOrderId: text,
  createdBillId: text,
  partyId: text,
  rejectReason: text,
  rejectedBy: text,
  rejectedAt: text,
  uploadedBy: z.string(),
  verifiedBy: text,
  verifiedAt: text,
  linkedBy: text,
  linkedAt: text,
  /** What the document is linked to (convert, verify or link): ORDER, PURCHASE_BILL, TRIP, INVOICE… with the record's id. */
  references: z.array(z.object({ referenceType: z.string(), referenceId: z.string() })).nullish(),
  createdAt: z.string(),
});
export type ApiDocument = z.infer<typeof DocumentSchema>;

/** GET /documents/:id (document:scan_view): the document, what was read (or typed), and how it was converted. */
export function getDocument(id: string, signal?: AbortSignal): Promise<ApiDocument> {
  return request(pathOf(ENDPOINTS.scan.document, { id }), { signal, schema: DocumentSchema });
}

/**
 * GET /documents/:id/file (document:scan_view): the original, fetched with the book's header (a plain <img> or <object>
 * cannot send it, and the server forbids framing), for a blob URL.
 */
export const getDocumentFile = (id: string, signal?: AbortSignal) => download(pathOf(ENDPOINTS.scan.file, { id }), { signal });

const LineAnalysisSchema = z.object({
  line: LineSchema,
  itemId: text,
  how: z.enum(['AUTO', 'PERSON', 'NEW_PRODUCT']),
  confidence: z.number(),
  reason: z.string(),
  candidates: z.array(z.object({ itemId: z.string(), score: z.number(), reason: z.string() })),
  qty: amount,
  qtyNote: text,
  qtyProblem: text,
  rate: amount,
  rateNote: text,
  gstRate: amount,
  poLineId: text,
  poNo: text,
  expectedQty: amount,
  expectedRate: amount,
  godownId: text,
  request: z.object({ id: z.string(), requestNo: z.string(), status: z.enum(PRODUCT_REQUEST_STATUSES), decisionNote: text }).nullish(),
  suggestion: z
    .object({
      name: z.string(),
      /** Of inventory's unit list: null (and an empty code) when the document's unit is not on it. */
      unitId: text,
      primaryUom: z.string(),
      gstRate: amount,
      hsnCode: z.string(),
      shortCode: text,
      /** Of inventory's group list; `groupIsNew` when `group` is a name the list does not have. */
      groupId: text,
      group: z.string(),
      groupIsNew: z.boolean().nullish(),
      purchaseRate: amount,
      sellingPrice: amount,
      taxFrom: z.string(),
    })
    .nullish(),
  state: z.enum(['MATCHED', 'NEEDS_CHOICE', 'UNMATCHED', 'PENDING_PRODUCT', 'QTY_PROBLEM', 'NOT_ON_PO']),
});
export type ApiLineAnalysis = z.infer<typeof LineAnalysisSchema>;

const AnalysisSchema = z.object({
  party: z.object({
    partyId: text,
    confidence: z.number(),
    reason: z.string(),
    candidates: z.array(z.object({ partyId: z.string(), score: z.number(), reason: z.string() })),
    needsChoice: z.boolean(),
    chosen: z.boolean(),
  }),
  partyName: text,
  /** Orders: INSTITUTIONAL, CASH_AND_CARRY, RETAIL, LULU or MRP. */
  priceLevel: text,
  lines: z.array(LineAnalysisSchema),
  grn: z
    .object({
      ids: z.array(z.string()),
      nos: z.array(z.string()),
      poNos: z.array(z.string()),
      reason: z.string(),
      available: z.array(z.object({ id: z.string(), grnNo: z.string(), poNo: text, supplierDocNo: text, inspectedAt: text })),
    })
    .nullish(),
  /** A supplier bill with this number is already entered. */
  duplicateOf: text,
  needsReview: z.boolean(),
  threshold: z.number(),
});
export type ApiAnalysis = z.infer<typeof AnalysisSchema>;

/** A person's choices, sent back to the engine, which matches again with them. */
export interface AnalyseBody {
  partyId?: string | null;
  picks?: Record<number, string | null>;
  /** The API's code (INSTITUTIONAL, CASH_AND_CARRY …). */
  priceLevel?: string;
  grnIds?: string[];
}

/** POST /documents/:id/analyse (document:scan_view): the party and product matches with the choices made. Saves nothing. */
export function analyseDocument(id: string, body: AnalyseBody, signal?: AbortSignal): Promise<ApiAnalysis> {
  return request(pathOf(ENDPOINTS.scan.analyse, { id }), { body, signal, schema: AnalysisSchema });
}

// ---------------------------------------------------------------- writes

const UploadedSchema = z.object({ id: z.string(), docNo: z.string(), status: StatusSchema, duplicate: z.boolean() });

/**
 * POST /documents (an upload permission and the desk's own: order:create for orders, purchase:bill_match_3way for bills).
 * The type goes before the file, so the desk check runs before any bytes are stored. JPEG, PNG, WebP or PDF up to 15 MB.
 */
export function uploadDocument(type: ApiDeskType, file: Blob, fileName: string) {
  const form = new FormData();
  form.append('documentType', type);
  form.append('file', file, fileName);
  return upload(ENDPOINTS.scan.documents, form, { schema: UploadedSchema });
}

/** POST /documents/:id/process (document:ocr_process): read it again (after a failed read). The read finishes later. */
export async function processDocument(id: string): Promise<void> {
  await request(pathOf(ENDPOINTS.scan.process, { id }), { method: 'POST', schema: z.object({ id: z.string() }) });
}

/** POST /documents/:id/reject (document:ocr_approve and the desk): discard it, with a reason of 3 to 500 characters. */
export async function rejectDocument(id: string, reason: string): Promise<void> {
  await request(pathOf(ENDPOINTS.scan.reject, { id }), { body: { reason: reason.trim() }, schema: z.object({ id: z.string() }) });
}

export interface ConvertOrderBody {
  customerId: string;
  /** The API's code. */
  priceLevel?: string;
  deliveryRequired: boolean;
  paymentMode: string;
  lines: { lineNo: number; itemId: string; godownId: string; quantity: number; unitPrice: number }[];
  skipped: { lineNo: number; reason: string }[];
}

/** POST /documents/:id/convert-order (order:create): a DRAFT sales order from the reviewed lines. */
export async function convertToOrder(id: string, body: ConvertOrderBody): Promise<{ orderId: string; orderNo: string }> {
  const res = await request(pathOf(ENDPOINTS.scan.convertOrder, { id }), { body, schema: z.object({ createdOrderId: z.string(), orderNo: z.string() }) });
  return { orderId: res.createdOrderId, orderNo: res.orderNo };
}

export interface ConvertBillBody {
  /** S3 A6: `costRule` only on a line procurement's preview marks needsCostRule; `costRuleReason` (3 to 500 characters) beside any rule but AVERAGE. */
  bill: {
    supplierId: string;
    supplierBillNo: string;
    billDate: string;
    grnIds: string[];
    lines: { poLineId: string; qty: number; rate: number; gstRate: number; costRule?: CostRule; costRuleReason?: string }[];
    supplierTotal?: number;
    note?: string;
  };
  lineMap: { lineNo: number; poLineId: string }[];
  skipped: { lineNo: number; reason: string }[];
}

/** POST /documents/:id/convert-bill (purchase:bill_match_3way, pricing:cost_view): the supplier bill, through the 3-way check. */
export async function convertToBill(id: string, body: ConvertBillBody): Promise<{ billId: string; billRef: string | null; billStatus: string }> {
  const res = await request(pathOf(ENDPOINTS.scan.convertBill, { id }), { body, schema: z.object({ createdBillId: z.string(), billRef: z.string().nullish(), billStatus: z.string() }) });
  return { billId: res.createdBillId, billRef: res.billRef ?? null, billStatus: res.billStatus };
}

// ---------------------------------------------------------------- new products

const ProductRequestSchema = z.object({
  id: z.string(),
  requestNo: z.string(),
  status: z.enum(PRODUCT_REQUEST_STATUSES),
  name: z.string(),
  /** The unit of inventory's list it was asked for in (for the requester's correction). */
  unitId: text,
  primaryUom: z.string(),
  uomPrecision: z.number(),
  gstRate: z.number(),
  hsnCode: z.string(),
  shortCode: text,
  /** Null: the group it was asked for with is not on the list yet (`group` is its name). */
  groupId: text,
  group: z.string(),
  sellingPrice: amount,
  mrp: amount,
  /** Only for someone with pricing:cost_view (left out otherwise). */
  purchaseRate: amount,
  documentId: text,
  sourceLineNo: z.number().nullish(),
  sourceRaw: text,
  requestedBy: z.string(),
  requestedAt: z.string(),
  decidedBy: text,
  decidedAt: text,
  decisionNote: text,
  itemId: text,
  sku: text,
  requestedByName: text,
  decidedByName: text,
  scanNo: text,
  scanKind: text,
});
export type ApiProductRequest = z.infer<typeof ProductRequestSchema>;
const ProductRequestPageSchema = z.object({
  items: z.array(ProductRequestSchema),
  pagination: PageMetaSchema,
});

/** GET /products/requests, one page, newest first, with one status (ListProductRequestsQueryDto: status, page, limit) and the total. */
// `from`, `to`: business days it was asked for (requestedAt, the one sort)
export async function listProductRequestPage(q: { page: number; limit: number; status?: ProductRequestStatus; from?: string; to?: string }, signal?: AbortSignal) {
  const res = await request(ENDPOINTS.scan.productRequests, { query: { page: q.page, limit: q.limit, status: q.status, sortOrder: 'desc', from: q.from || undefined, to: q.to || undefined }, signal, schema: ProductRequestPageSchema });
  return { items: res.items, ...totalOf(res.pagination) };
}

const GroupPageSchema = z.object({ items: z.array(z.object({ id: z.string(), name: z.string() })), pagination: PageMetaSchema });
const ProductUnitPageSchema = z.object({ items: z.array(z.object({ id: z.string(), code: z.string(), name: z.string(), decimals: z.number() })), pagination: PageMetaSchema });
export type ApiProductUnit = z.infer<typeof ProductUnitPageSchema>['items'][number];

/** GET /products/groups (document:scan_upload or product:approval_manage): the first `limit` groups in use matching `search`, by name. */
export async function searchProductGroups(search: string, limit: number, signal?: AbortSignal) {
  const res = await request(ENDPOINTS.scan.productGroups, { query: { search: search.trim() || undefined, page: 1, limit }, signal, schema: GroupPageSchema });
  return { items: res.items, ...totalOf(res.pagination) };
}

/** GET /products/units: the first `limit` units in use matching `search` (code or name), by code, with the decimals each allows. */
export async function searchProductUnits(search: string, limit: number, signal?: AbortSignal) {
  const res = await request(ENDPOINTS.scan.productUnits, { query: { search: search.trim() || undefined, page: 1, limit }, signal, schema: ProductUnitPageSchema });
  return { items: res.items, ...totalOf(res.pagination) };
}

export interface ProductRequestBody {
  name: string;
  unitId: string;
  gstRate: number;
  hsnCode: string;
  /** Three letters, or null (never ""). */
  shortCode: string | null;
  /** A group of the list, or the name of one to be added: exactly one of the two. */
  groupId?: string;
  newGroup?: string;
  purchaseRate: number | null;
  sellingPrice: number | null;
  /** A correction sends the MRP back as it was (the form does not ask for it). */
  mrp?: number | null;
  source: { documentId: string; lineNo: number };
}

/** POST /products/requests (document:scan_upload and the document's desk): ask for an unmatched line to become a product. */
export function requestProduct(body: ProductRequestBody) {
  return request(ENDPOINTS.scan.productRequests, { body, schema: ProductRequestSchema });
}

/**
 * POST /products/requests/:id/approve (product:approval_manage, not by whoever asked): inventory creates the item. `groupId`
 * when the group is not the one asked for, or that one is not on the list (409 GROUP_NOT_ON_LIST without it).
 */
export function approveProduct(id: string, body: { purchaseRate: number; sellingPrice: number; mrp: number | null; groupId?: string; note?: string }) {
  return request(pathOf(ENDPOINTS.scan.productApprove, { id }), { body, schema: ProductRequestSchema });
}

/**
 * PUT /products/requests/:id (document:scan_upload, the requester only, while it waits): the same fields as asking for it,
 * without the scanned line, which stays. 403 NOT_YOUR_REQUEST for anyone else's, 409 INVALID_REQUEST_STATE once decided.
 */
export function updateProductRequest(id: string, body: Omit<ProductRequestBody, 'source'>) {
  return request(pathOf(ENDPOINTS.scan.productRequest, { id }), { method: 'PUT', body, schema: ProductRequestSchema });
}

/** POST /products/requests/:id/withdraw (the requester only, while it waits): the line is free to be asked for again. */
export function withdrawProductRequest(id: string, note?: string) {
  return request(pathOf(ENDPOINTS.scan.productWithdraw, { id }), { body: note?.trim() ? { note: note.trim() } : {}, schema: ProductRequestSchema });
}

/** POST /products/requests/:id/reject (product:approval_manage): with a note of 3 to 500 characters. */
export function rejectProduct(id: string, note: string) {
  return request(pathOf(ENDPOINTS.scan.productReject, { id }), { body: { note: note.trim() }, schema: ProductRequestSchema });
}

// ---------------------------------------------------------------- web 0.1.0: link a scan to an entry made already
// documents.controller.ts verify and link (document:ocr_approve), read 26 Nov 2026. A scan whose order or bill was keyed in by
// hand is not converted again: it is verified (POST /documents/:id/verify, no body: the service checks the fields it already
// holds, the person's corrections included; 422 VERIFICATION_INCOMPLETE names what is missing, 409 DUPLICATE_INVOICE a bill
// already verified from another scan), then linked (POST /documents/:id/link) to that record, LINKED_TO_TRANSACTION. The
// link creates nothing and does not look the record up, so the screen offers only records it has just found by search.

export type LinkTarget = { referenceType: 'ORDER' | 'PURCHASE_BILL'; referenceId: string };

/** POST /documents/:id/verify: approve what was read (and corrected) as it stands. */
export const verifyDocument = (id: string) => request(pathOf(ENDPOINTS.screens010.scanVerify, { id }), { body: {}, schema: DocumentSchema });

/** POST /documents/:id/link: a verified document to the record it belongs to. */
export const linkDocument = (id: string, target: LinkTarget) =>
  request(pathOf(ENDPOINTS.screens010.scanLink, { id }), { body: { references: [target] }, schema: DocumentSchema });

/** Verify (unless it is already) and link, in that order: a link failure after the verify leaves the scan VERIFIED, to link again. */
export async function linkToExisting(id: string, verified: boolean, target: LinkTarget): Promise<ApiDocument> {
  if (!verified) await verifyDocument(id);
  return linkDocument(id, target);
}
