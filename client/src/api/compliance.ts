// Statutory documents on compliance-einvoice-service (port 4007): an order's e-Invoice (IRN, acknowledgement and signed
// QR) and e-Way Bill, the e-Invoice JSON, the server's PDFs, and the GST returns (GSTR-1 summary, GSTR-2B match). Shapes
// are the real answers (the staging traces and the service's DTOs). Paths come from ./endpoints.ts.
//
// Where the service differs from 07-CROSS-CUTTING-SERVICES.md (the service is the truth):
// - There are no per-order POST routes for an e-Invoice or an e-Way Bill: both are made by POST
//   /compliance/generate-documents when a trip is released (or a counter sale is paid). After that the client reads them
//   (`?orderId=`), retries a failed one, or cancels within the legal window.
// - The QR field is `signedQr` (detail only); statuses are NOT_APPLICABLE, PENDING_RETRY, GENERATED, DEAD_LETTER and
//   CANCELLED (an e-Way Bill: PENDING_RETRY, PART_A, ACTIVE, EXPIRED, DEAD_LETTER, CANCELLED). A failed IRP attempt is a
//   PENDING_RETRY row, not an error.
// - Staging is the IRP sandbox: every IRN, acknowledgement, QR (SANDBOX.<…>.UNSIGNED) and e-Way Bill number is a stand-in,
//   and each document says so in `documentNotice`.
// - PDFs and CSVs are files: fetched with the book's header (./client `download`), never by a plain link.
import { z } from 'zod';
import { download, request } from './client';
import { ENDPOINTS, pathOf } from './endpoints';
import { PageMetaSchema } from './paging';
import { isRealDate } from '../lib/time';
import { TallyAlterShape } from './tallyRequests';

const text = z.string().nullish();
const n = z.number();

/** The most documents read for one order: its invoices, their e-Way Bills, and its credit notes (which share the orderId). */
const ORDER_DOCUMENTS = 50;

// ---------------------------------------------------------------- e-Invoice

const EInvoiceRowSchema = z.object({
  id: z.string(),
  orderId: text,
  /** Which of its order's invoices it is, from 1: an order can have one for each godown. Absent from an older service. */
  partNo: n.nullish(),
  /** INV, or CRN for a credit note (which shares its invoice's orderId). */
  docType: z.string(),
  /** Null while the number is pending from Tally (0.2.0 step 4-1): no print, IRN or e-Way Bill until it comes. */
  docNo: text,
  /** 0.2.0 step 4-1: what the document is comes from its series (CW, CR, CLU, FW, FR, FLU, CN), never from its number's prefix. */
  seriesKey: text,
  /** The sales channel of an invoice series (INSTITUTIONAL, RETAIL or LULU); null for a credit note. */
  seriesChannel: text,
  numberPending: z.boolean().nullish(),
  /** D2-40: CHOICE_ERP made in the app, TALLY typed in Tally and brought in (the "From Tally" badge). */
  origin: text,
  status: z.enum(['NOT_APPLICABLE', 'PENDING_RETRY', 'GENERATED', 'DEAD_LETTER', 'CANCELLED']),
  buyerName: text,
  buyerGstin: text,
  /** P9: the invoice's business date (YYYY-MM-DD), stored with the document; the GST period and the prints read it. */
  invoiceDate: z.string().refine(isRealDate, 'a business date, YYYY-MM-DD'),
  /** P9: the moment the invoice was issued (RFC 3339). */
  invoicedAt: z.string(),
  invoiceValue: n,
  /** Issued as a Bill of Supply (every line 0%, no taxable charge; D2-52, piece 9e): no IRN. The server's flag, never recomputed. */
  billOfSupply: z.boolean().nullish(),
  /** Freight's taxable value (SAC 9965, 18%), already inside taxableValue; its tax is inside cgst/sgst/igst. */
  freightValue: n.nullish(),
  /** 64 hex characters once registered. */
  irn: text,
  ackNo: text,
  ackDate: text,
  attempts: n,
  lastError: text,
  /** Why, in plain words; null when nothing failed. */
  errorText: text,
  nextAttemptAt: text,
  cancelledAt: text,
  isSandbox: z.boolean(),
  documentNotice: text,
  // 0.2.0 piece 13a: the sale's voucher in Tally altered after the portal act (REQUESTED, DONE or REFUSED with its reason)
  ...TallyAlterShape,
});
const EInvoicePageSchema = z.object({ items: z.array(EInvoiceRowSchema), pagination: z.object({ totalItems: n.nullish(), limit: n }), nextCursor: text });

const EInvoiceSchema = EInvoiceRowSchema.extend({
  /** The signed QR (JWT-shaped; SANDBOX.<…>.UNSIGNED on staging). Detail only. */
  signedQr: text,
  cancelReasonCode: text,
  cancelRemark: text,
  ewayBillId: text,
  ewbNo: text,
});
export type ApiEInvoice = z.infer<typeof EInvoiceSchema>;
/** A retry's answer (0.3.0 D3-11): the details corrected before it was queued; null (or an older service) when sent as it was. */
const Corrected = { corrected: z.array(z.string()).nullish() };

/**
 * GET /compliance/einvoices?orderId= (compliance:einvoice_view): the order's invoice rows (credit notes share the orderId), without
 * their signed QR. One, or one per godown when the order is invoiced so.
 */
export async function findOrderEInvoiceRows(orderId: string, signal?: AbortSignal) {
  // NOT_APPLICABLE (B2C) is left out of the list unless asked for
  const res = await request(ENDPOINTS.documents.einvoices, { query: { orderId, status: 'NOT_APPLICABLE,PENDING_RETRY,GENERATED,DEAD_LETTER,CANCELLED', limit: ORDER_DOCUMENTS }, signal, schema: EInvoicePageSchema });
  return res.items.filter((r) => r.docType === 'INV');
}

/** The same, then GET /compliance/einvoices/:id for each: with its signed QR. */
export async function findOrderEInvoices(orderId: string, signal?: AbortSignal): Promise<ApiEInvoice[]> {
  const rows = await findOrderEInvoiceRows(orderId, signal);
  return Promise.all(rows.map((r) => request(pathOf(ENDPOINTS.documents.einvoice, { id: r.id }), { signal, schema: EInvoiceSchema })));
}

/**
 * POST /compliance/einvoices/:id/retry (compliance:einvoice_irn): a failed registration tried again (invoice under 30 days old). One
 * the portal refused is sent with today's customer, item and godown details (`corrected`).
 */
export const retryEInvoice = (id: string) => request(pathOf(ENDPOINTS.documents.einvoiceRetry, { id }), { method: 'POST', schema: EInvoiceSchema.extend(Corrected) });

/**
 * GET /compliance/orders/:orderId/einvoice.json (compliance:einvoice_view), by the order's id or, for one of several invoices, its
 * docId: the INV-01 payload for registration (no IRN).
 * Kept as the service sends it: every key goes into the file.
 */
export const getEInvoiceJson = (orderId: string) => request(pathOf(ENDPOINTS.documents.einvoiceJson, { orderId }), { schema: z.record(z.string(), z.unknown()) });

// ---------------------------------------------------------------- e-Way Bill

const EwayBillSchema = z.object({
  id: z.string(),
  orderId: text,
  /** The invoice it goes with: its place among the order's invoices, and its e-Invoice row. */
  partNo: n.nullish(),
  einvoiceId: text,
  /** Null while the invoice's number is pending from Tally (0.2.0 step 4-1). */
  docNo: text,
  /** NUMBER or IRN while the bill waits for its invoice's number from Tally or (B2B) its IRN; null when due, tried or done. */
  waitingFor: z.enum(['NUMBER', 'IRN']).nullish(),
  status: z.enum(['PENDING_RETRY', 'PART_A', 'ACTIVE', 'EXPIRED', 'DEAD_LETTER', 'CANCELLED']),
  /** 12 digits once generated. */
  ewbNo: text,
  partA: z.object({ distanceKm: n.nullish(), toPincode: text }).nullish(),
  partB: z.object({ vehicleNo: text }).nullish(),
  generatedAt: text,
  /** Null while only Part A is filed (no vehicle yet). */
  validUpto: text,
  lastError: text,
  /** Why, in plain words; null when nothing failed. */
  errorText: text,
  nextAttemptAt: text,
  isSandbox: z.boolean(),
  documentNotice: text,
  // 0.2.0 piece 13a: the sale's voucher in Tally altered after the portal act (REQUESTED, DONE or REFUSED with its reason)
  ...TallyAlterShape,
});
export type ApiEwayBill = z.infer<typeof EwayBillSchema>;
const EwayPageSchema = z.object({ items: z.array(EwayBillSchema), pagination: z.object({ totalItems: n.nullish(), limit: n }), nextCursor: text });

/** GET /compliance/eway-bills?orderId= (compliance:eway_bill_view): the order's e-Way Bills, one for each invoice that needed one. */
export async function findOrderEwayBills(orderId: string, signal?: AbortSignal): Promise<ApiEwayBill[]> {
  const res = await request(ENDPOINTS.documents.ewayBills, { query: { orderId, limit: ORDER_DOCUMENTS }, signal, schema: EwayPageSchema });
  return res.items;
}

/** POST /compliance/eway-bills/:id/retry (compliance:eway_bill): a failed e-Way Bill tried again, one refused with today's details. */
export const retryEwayBill = (id: string) => request(pathOf(ENDPOINTS.documents.ewayRetry, { id }), { method: 'POST', schema: EwayBillSchema.extend(Corrected) });

// ---------------------------------------------------------------- GST returns

const TaxBlockSchema = z.object({ invoiceCount: n, taxable: n, cgst: n, sgst: n, igst: n, tax: n, invoiceValue: n });
const NoteBlockSchema = z.object({ noteCount: n, taxable: n, cgst: n, sgst: n, igst: n, tax: n, noteValue: n });

const Gstr1Schema = z.object({
  period: z.string(),
  b2b: TaxBlockSchema,
  b2c: TaxBlockSchema.extend({ large: TaxBlockSchema, small: TaxBlockSchema, largeThreshold: n }),
  hsn: z.array(z.object({ supplyType: z.string(), hsnCode: z.string(), uqc: z.string(), gstRate: n, quantity: n, taxable: n, totalTax: n, value: n })),
  totals: TaxBlockSchema,
  creditNotes: z.object({ totals: NoteBlockSchema, irnRefused: n, irnPending: n }),
  // Table 8 (D2-52, piece 9e): the nil-rated values, by registered or not and within or across states; bills of supply
  // are only here, not in B2B or B2C. Absent from an older answer
  nilRated: z.object({ interRegistered: n, intraRegistered: n, interUnregistered: n, intraUnregistered: n, total: n, billsOfSupply: n }).nullish(),
  // numberPendingExcluded (0.2.0 step 4-1): documents still waiting for their number from Tally, left out until numbered
  checks: z.object({ hsnTaxableMatchesInvoices: z.boolean(), linesWithoutHsn: n, unitsReportedAsOther: z.array(z.string()).nullish(), cancelledInvoicesExcluded: n, numberPendingExcluded: n.nullish() }),
  notCovered: z.array(z.string()),
});
export type ApiGstr1 = z.infer<typeof Gstr1Schema>;

/** GET /compliance/gst/gstr-1/summary?period=YYYY-MM (reports:statutory_tax): the month's outward supplies by section. */
export const getGstr1Summary = (period: string, signal?: AbortSignal) => request(ENDPOINTS.documents.gstr1, { query: { period }, signal, schema: Gstr1Schema });

const MatchStatusSchema = z.enum(['MATCHED', 'VALUE_MISMATCH', 'MISSING_IN_BOOKS', 'MISSING_IN_2B']);
const MoneyPairSchema = z.object({ taxable: n.nullable(), tax: n.nullable() }).nullish();
const Gstr2bSchema = z.object({
  items: z.array(
    z.object({
      // 0.2.0 step 5-15: each match line has its own id (the stored match); an older service gave none
      id: text,
      status: MatchStatusSchema,
      supplierGstin: z.string(),
      supplierName: text,
      invoiceNo: z.string(),
      invoiceDate: text,
      billRef: text,
      portal: MoneyPairSchema,
      books: MoneyPairSchema,
      difference: MoneyPairSchema,
    }),
  ),
  pagination: PageMetaSchema,
  period: z.string(),
  imported: z.boolean(),
  importedAt: text,
  // When the match was worked out against the purchase bills (0.2.0 step 5-15); Match again works it out anew (rematchGstr2b)
  matchedAt: text,
  // Past the first 1,000 lines the page is read by this cursor (api/paging.ts, through client.ts)
  nextCursor: text,
  summary: z.record(z.string(), z.object({ count: n, taxable: n, tax: n })),
  notCovered: z.array(z.string()),
});
export type ApiGstr2b = z.infer<typeof Gstr2bSchema>;

/**
 * GET /compliance/gst/gstr-2b/match: one page of the stored match (`limit` at most 100; past the first 1,000 lines by cursor, which
 * api/paging.ts follows for the page bar); the summary covers every row.
 */
export const getGstr2bMatch = (period: string, signal?: AbortSignal, paging: { page: number; limit: number } = { page: 1, limit: 100 }, filters: { status?: string; search?: string } = {}) =>
  request(ENDPOINTS.documents.gstr2bMatch, {
    query: { period, page: paging.page, limit: Math.min(paging.limit, 100), status: filters.status || undefined, search: filters.search?.trim() || undefined },
    signal,
    schema: Gstr2bSchema,
  });

// ---------------------------------------------------------------- web 0.1.0: the registers, the actions, the rest of GST
// (26 Nov 2026; verified against choice-compliance-einvoice-service/src/modules/{einvoices,eway-bills,gst}). The registers
// page on the server (page and limit, past 1,000 rows by cursor: ./paging.ts through ./client), filtered there: from/to are
// business dates on the invoice date, search covers the number, IRN or e-Way Bill number, buyer and vehicle.

const EInvoiceListRowSchema = EInvoiceRowSchema.extend({
  channel: text,
  customerId: text,
  taxableValue: n.nullish(),
  cgst: n.nullish(),
  sgst: n.nullish(),
  igst: n.nullish(),
  discountAmount: n.nullish(),
  lastAttemptAt: text,
});
export type ApiEInvoiceRow = z.infer<typeof EInvoiceListRowSchema>;
const EInvoiceListSchema = z.object({ items: z.array(EInvoiceListRowSchema), pagination: PageMetaSchema, nextCursor: text });
export type ApiEInvoicePage = z.infer<typeof EInvoiceListSchema>;

/** A Ship to or a godown on an issued document (0.2.0 D2-52). */
const PlaceSchema = z.object({ name: z.string(), gstin: text, address: text, city: text, pincode: text, stateCode: text, state: text });

const EInvoiceDetailSchema = EInvoiceListRowSchema.extend({
  signedQr: text,
  cancelReasonCode: text,
  cancelRemark: text,
  cancelledBy: text,
  ewayBillId: text,
  ewbNo: text,
  refDocNo: text,
  placeOfSupply: text,
  isInterState: z.boolean().nullish(),
  // Where the goods went and left from, as issued (0.2.0 D2-52): the bill's Ship to (null without one) and the dispatching godown
  shipTo: PlaceSchema.nullish(),
  dispatchFrom: PlaceSchema.nullish(),
});
export type ApiEInvoiceDetail = z.infer<typeof EInvoiceDetailSchema>;

/** The filters both e-Invoice lists take; `status` is one status or several (CSV). */
export interface DocFilters {
  search?: string;
  status?: string;
  from?: string;
  to?: string;
  channel?: string;
}
export interface Paging {
  page: number;
  limit: number;
}
// No `sortBy` ever (0.2.0 step 5-15): each list and queue keeps the service's own order for its filters (a narrowed queue reads by
// invoice date), so no refused sort and filter pair is sent; if one were, 400 SORT_NOT_SUPPORTED reads in plain words (errors.ts)
const docQuery = (f: DocFilters, p: Paging) => ({
  page: p.page,
  limit: Math.min(p.limit, 100),
  search: f.search?.trim() || undefined,
  status: f.status || undefined,
  from: f.from || undefined,
  to: f.to || undefined,
  channel: f.channel || undefined,
});

/** GET /compliance/einvoices (compliance:einvoice_view): the register, newest invoice date first (B2C only when asked for by status). */
export const listEInvoices = (f: DocFilters, p: Paging, signal?: AbortSignal) => request(ENDPOINTS.documents.einvoices, { query: docQuery(f, p), signal, schema: EInvoiceListSchema });

/** GET /compliance/einvoices/queue (compliance:einvoice_view): the ones waiting to register or failed, latest next try first. */
export const listEInvoiceQueue = (f: DocFilters, p: Paging, signal?: AbortSignal) => request(ENDPOINTS.statutory.einvoiceQueue, { query: docQuery(f, p), signal, schema: EInvoiceListSchema });

/** GET /compliance/einvoices/:id (compliance:einvoice_view): one e-Invoice with its QR, cancellation and e-Way Bill link. */
export const getEInvoice = (id: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.documents.einvoice, { id }), { signal, schema: EInvoiceDetailSchema });

/**
 * POST /compliance/einvoices/:id/cancel (compliance:einvoice_cancel): the IRN cancelled at the IRP, within 24 hours of the
 * acknowledgement. Refused while a live e-Way Bill stands on it (EINVOICE_HAS_ACTIVE_EWAY_BILL), after the window
 * (EINVOICE_CANCEL_WINDOW_EXPIRED) and once the invoice is on the customer's bills (INVOICE_BILLED).
 */
export const cancelEInvoice = (id: string, body: { reasonCode: string; remark: string }) =>
  request(pathOf(ENDPOINTS.statutory.einvoiceCancel, { id }), { method: 'POST', body: { reasonCode: body.reasonCode, remark: body.remark.trim() }, schema: EInvoiceDetailSchema });

const EwayPartASchema = z.object({
  supplierGstin: text,
  fromGodownId: text,
  // A godown transfer's receiving godown (0.2.0 D2-52, D5)
  toGodownId: text,
  buyerName: text,
  buyerGstin: text,
  fromPincode: text,
  toPincode: text,
  taxableValue: n.nullish(),
  taxAmount: n.nullish(),
  otherValue: n.nullish(),
  invoiceValue: n.nullish(),
  distanceKm: n.nullish(),
});
const EwayRowSchema = z.object({
  id: z.string(),
  // SALE: an invoice's; TRANSFER: a godown transfer's, outward for own use (0.2.0 D2-52, D5). Absent from an older answer
  kind: z.enum(['SALE', 'TRANSFER']).nullish(),
  transferId: text,
  // "Tax Invoice", "Bill of Supply" or "Delivery Challan"
  docTypeLabel: text,
  billOfSupply: z.boolean().nullish(),
  orderId: text,
  docType: text,
  /** Null while the invoice's number is pending from Tally (0.2.0 step 4-1). */
  docNo: text,
  numberPending: z.boolean().nullish(),
  /** NUMBER or IRN while the bill waits for its invoice's number from Tally or (B2B) its IRN; null when due, tried or done. */
  waitingFor: z.enum(['NUMBER', 'IRN']).nullish(),
  status: z.enum(['PENDING_RETRY', 'PART_A', 'ACTIVE', 'EXPIRED', 'DEAD_LETTER', 'CANCELLED']),
  ewbNo: text,
  channel: text,
  invoiceDate: z.string().refine(isRealDate, 'a business date, YYYY-MM-DD'),
  invoicedAt: text,
  partA: EwayPartASchema.nullish(),
  partB: z.object({ vehicleNo: text, updatedAt: text }).nullish(),
  generatedAt: text,
  validUpto: text,
  extensionCount: n.nullish(),
  lastExtendedAt: text,
  cancelledAt: text,
  attempts: n,
  lastError: text,
  /** Why, in plain words; null when nothing failed. */
  errorText: text,
  lastAttemptAt: text,
  nextAttemptAt: text,
  isSandbox: z.boolean(),
  documentNotice: text,
  // 0.2.0 piece 13a: the sale's voucher in Tally altered after the portal act (REQUESTED, DONE or REFUSED with its reason)
  ...TallyAlterShape,
});
export type ApiEwayRow = z.infer<typeof EwayRowSchema>;
const EwayListSchema = z.object({ items: z.array(EwayRowSchema), pagination: PageMetaSchema, nextCursor: text });
export type ApiEwayPage = z.infer<typeof EwayListSchema>;

/** One Part B change as the service keeps it (newest last). `by` is a staff id. */
const VehicleChangeSchema = z.object({ vehicleNo: text, previousVehicleNo: text, reasonCode: text, remark: text, fromPlace: text, fromStateCode: text, by: text, at: text });
const EwayDetailSchema = EwayRowSchema.extend({
  // A JSON list on the service (default []): read as none when missing
  vehicleHistory: z.array(VehicleChangeSchema).nullish(),
  /** Where the goods left from. Absent from an older service, which takes no place with a vehicle change. */
  dispatchPlace: z.object({ place: text, stateCode: text }).nullish(),
  lastExtendReasonCode: text,
  cancelReasonCode: text,
  cancelRemark: text,
  cancelledBy: text,
});
export type ApiEwayDetail = z.infer<typeof EwayDetailSchema>;

/** The e-Way Bill register's filters: the invoice dates, and `validFrom`/`validTo` on the day its validity ends. */
export interface EwayFilters extends DocFilters {
  validFrom?: string;
  validTo?: string;
}

/** GET /compliance/eway-bills (compliance:eway_bill_view): every e-Way Bill, newest invoice first (by validity with validity dates alone). */
export const listEwayBills = (f: EwayFilters, p: Paging, signal?: AbortSignal) =>
  request(ENDPOINTS.documents.ewayBills, { query: { ...docQuery(f, p), validFrom: f.validFrom || undefined, validTo: f.validTo || undefined }, signal, schema: EwayListSchema });

/** GET /compliance/eway-bills/queue (compliance:eway_bill_view): the ones waiting to generate or failed. */
export const listEwayQueue = (f: DocFilters, p: Paging, signal?: AbortSignal) => request(ENDPOINTS.statutory.ewayQueue, { query: docQuery(f, p), signal, schema: EwayListSchema });

/** GET /compliance/eway-bills/:id (compliance:eway_bill_view): one e-Way Bill with its vehicle history. */
export const getEwayBill = (id: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.statutory.ewayBill, { id }), { signal, schema: EwayDetailSchema });

/** PUT /compliance/eway-bills/:id/vehicle (compliance:eway_bill_update): Part B, the goods on another vehicle (here only while the number is pending). */
export const updateEwayVehicle = (id: string, body: { vehicleNo: string; reasonCode: string; remark?: string; from?: { place: string; stateCode: string } }) =>
  request(pathOf(ENDPOINTS.statutory.ewayVehicle, { id }), {
    method: 'PUT',
    body: {
      vehicleNo: body.vehicleNo.trim(),
      reasonCode: body.reasonCode,
      ...(body.remark?.trim() ? { remark: body.remark.trim() } : {}),
      // Where the goods are now, both or neither: without them the portal is told the dispatch place
      ...(body.from ? { fromPlace: body.from.place.trim(), fromStateCode: body.from.stateCode } : {}),
    },
    schema: EwayDetailSchema,
  });

/** POST /compliance/eway-bills/:id/extend (compliance:eway_bill_update): more validity for the distance left, from 8 hours before to 8 after expiry. */
export const extendEwayBill = (id: string, body: { remainingDistanceKm: number; reasonCode: string; remark?: string; vehicleNo?: string }) =>
  request(pathOf(ENDPOINTS.statutory.ewayExtend, { id }), {
    method: 'POST',
    body: {
      remainingDistanceKm: body.remainingDistanceKm,
      reasonCode: body.reasonCode,
      ...(body.remark?.trim() ? { remark: body.remark.trim() } : {}),
      ...(body.vehicleNo?.trim() ? { vehicleNo: body.vehicleNo.trim() } : {}),
    },
    schema: EwayDetailSchema,
  });

/** POST /compliance/eway-bills/:id/cancel (compliance:eway_bill_update): cancelled on the portal, within 24 hours of generation. */
export const cancelEwayBill = (id: string, body: { reasonCode: string; remark: string }) =>
  request(pathOf(ENDPOINTS.statutory.ewayCancel, { id }), { method: 'POST', body: { reasonCode: body.reasonCode, remark: body.remark.trim() }, schema: EwayDetailSchema });

// ---------------------------------------------------------------- GSTR-3B, exports, the 2B import

const Gst3Schema = z.object({ igst: n, cgst: n, sgst: n });
const Gstr3bSchema = z.object({
  period: z.string(),
  outwardTaxable: TaxBlockSchema,
  outwardBeforeCreditNotes: TaxBlockSchema,
  creditNotes: NoteBlockSchema,
  interStateToUnregistered: z.array(z.object({ placeOfSupply: z.string(), taxable: n, igst: n })),
  itcAsPerBooks: Gst3Schema.extend({ billCount: n, total: n }),
  itcAsPer2b: Gst3Schema.extend({ imported: z.boolean(), rowCount: n, total: n }),
  indicativeCash: Gst3Schema,
  checks: z.object({ cancelledInvoicesExcluded: n, numberPendingExcluded: n.nullish() }),
  notCovered: z.array(z.string()),
});
export type ApiGstr3b = z.infer<typeof Gstr3bSchema>;

/** GET /compliance/gst/gstr-3b/summary?period=YYYY-MM (reports:statutory_tax): output tax, ITC by books and by 2B, indicative cash. */
export const getGstr3bSummary = (period: string, signal?: AbortSignal) => request(ENDPOINTS.statutory.gstr3b, { query: { period }, signal, schema: Gstr3bSchema });

export const GSTR1_SECTIONS = ['B2B', 'B2C', 'HSN', 'CDNR', 'CDNUR'] as const;
export type Gstr1Section = (typeof GSTR1_SECTIONS)[number];

/** GET /compliance/gst/gstr-1/export?period&section (reports:statutory_export): one section of GSTR-1 as CSV. */
export const downloadGstr1Csv = (period: string, section: Gstr1Section) => download(ENDPOINTS.statutory.gstr1Export, { query: { period, section } });
/** GET /compliance/gst/gstr-3b/export?period (reports:statutory_export): the 3B heads as CSV. */
export const downloadGstr3bCsv = (period: string) => download(ENDPOINTS.statutory.gstr3bExport, { query: { period } });
/** GET /compliance/gst/gstr-2b/export?period&status? (reports:statutory_export): the 2B match as CSV, every row or the statuses asked for. */
export const downloadGstr2bCsv = (period: string, status?: string) => download(ENDPOINTS.statutory.gstr2bExport, { query: { period, status: status || undefined } });

export interface Gstr2bRowInput {
  supplierGstin: string;
  supplierName?: string;
  invoiceNo: string;
  invoiceDate: string;
  taxableValue: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess?: number;
  invoiceValue: number;
  itcAvailable?: boolean;
}
const Gstr2bImportSchema = z.object({ importId: z.string(), period: z.string(), receivedRows: n, storedInvoices: n, importedAt: z.string() });

/**
 * POST /compliance/gst/gstr-2b/import (reports:statutory_export): the month's 2B invoices (1 to 20,000 rows), replacing any
 * import of that month. The rows come from the portal's JSON, read in the browser (domain/statutory.ts readGstr2bFile).
 */
export const importGstr2b = (period: string, rows: readonly Gstr2bRowInput[]) => request(ENDPOINTS.statutory.gstr2bImport, { method: 'POST', body: { period, rows }, schema: Gstr2bImportSchema });

const Gstr2bRematchSchema = z.object({ period: z.string(), matchedAt: z.string(), summary: z.record(z.string(), z.object({ count: n, taxable: n, tax: n })) });
export type ApiGstr2bRematch = z.infer<typeof Gstr2bRematchSchema>;
/**
 * POST /compliance/gst/gstr-2b/rematch { period } (reports:statutory_export, 0.2.0 step 5-15): the month's stored match worked out
 * again against the purchase bills as they are now; the portal rows stay as imported. 404 GSTR2B_NOT_IMPORTED when the month has
 * no import; 409 GSTR2B_IMPORT_REPLACED when it was imported again meanwhile (its match is new already: read it again).
 */
export const rematchGstr2b = (period: string) => request(ENDPOINTS.statutory.gstr2bRematch, { method: 'POST', body: { period }, schema: Gstr2bRematchSchema });
