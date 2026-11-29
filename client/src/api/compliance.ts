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

const text = z.string().nullish();
const n = z.number();

// ---------------------------------------------------------------- e-Invoice

const EInvoiceRowSchema = z.object({
  id: z.string(),
  orderId: text,
  /** INV, or CRN for a credit note (which shares its invoice's orderId). */
  docType: z.string(),
  docNo: z.string(),
  status: z.enum(['NOT_APPLICABLE', 'PENDING_RETRY', 'GENERATED', 'DEAD_LETTER', 'CANCELLED']),
  buyerName: text,
  buyerGstin: text,
  /** P9: the invoice's business date (YYYY-MM-DD), stored with the document; the GST period and the prints read it. */
  invoiceDate: z.string().refine(isRealDate, 'a business date, YYYY-MM-DD'),
  /** P9: the moment the invoice was issued (RFC 3339). */
  invoicedAt: z.string(),
  invoiceValue: n,
  /** 64 hex characters once registered. */
  irn: text,
  ackNo: text,
  ackDate: text,
  attempts: n,
  lastError: text,
  nextAttemptAt: text,
  cancelledAt: text,
  isSandbox: z.boolean(),
  documentNotice: text,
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

/** GET /compliance/einvoices?orderId= (compliance:einvoice_view): the order's invoice row (credit notes share the orderId). */
export async function findOrderEInvoice(orderId: string, signal?: AbortSignal): Promise<ApiEInvoice | null> {
  // NOT_APPLICABLE (B2C) is left out of the list unless asked for
  const res = await request(ENDPOINTS.documents.einvoices, { query: { orderId, status: 'NOT_APPLICABLE,PENDING_RETRY,GENERATED,DEAD_LETTER,CANCELLED', limit: 10 }, signal, schema: EInvoicePageSchema });
  const inv = res.items.find((r) => r.docType === 'INV');
  return inv ? request(pathOf(ENDPOINTS.documents.einvoice, { id: inv.id }), { signal, schema: EInvoiceSchema }) : null;
}

/** POST /compliance/einvoices/:id/retry (compliance:einvoice_irn): a failed registration tried again (invoice under 30 days old). */
export const retryEInvoice = (id: string) => request(pathOf(ENDPOINTS.documents.einvoiceRetry, { id }), { method: 'POST', schema: EInvoiceSchema });

/**
 * GET /compliance/orders/:orderId/einvoice.json (compliance:einvoice_view): the INV-01 payload for registration (no IRN).
 * Kept as the service sends it: every key goes into the file.
 */
export const getEInvoiceJson = (orderId: string) => request(pathOf(ENDPOINTS.documents.einvoiceJson, { orderId }), { schema: z.record(z.string(), z.unknown()) });

/** GET /compliance/invoices/:id/pdf (billing:invoices:read): the tax invoice (any order, B2C too), ORIGINAL, DUPLICATE and TRIPLICATE. */
export const downloadTaxInvoicePdf = (orderId: string) => download(pathOf(ENDPOINTS.documents.invoicePdf, { id: orderId }), { query: { download: 'true', copy: 'ALL' } });

/** GET /compliance/einvoices/:id/pdf (billing:invoices:read): the e-Invoice with its QR (needs the IRN). */
export const downloadEInvoicePdf = (einvoiceId: string) => download(pathOf(ENDPOINTS.documents.einvoicePdf, { id: einvoiceId }), { query: { download: 'true' } });

// ---------------------------------------------------------------- e-Way Bill

const EwayBillSchema = z.object({
  id: z.string(),
  orderId: text,
  docNo: z.string(),
  status: z.enum(['PENDING_RETRY', 'PART_A', 'ACTIVE', 'EXPIRED', 'DEAD_LETTER', 'CANCELLED']),
  /** 12 digits once generated. */
  ewbNo: text,
  partA: z.object({ distanceKm: n.nullish(), toPincode: text }).nullish(),
  partB: z.object({ vehicleNo: text }).nullish(),
  generatedAt: text,
  /** Null while only Part A is filed (no vehicle yet). */
  validUpto: text,
  lastError: text,
  nextAttemptAt: text,
  isSandbox: z.boolean(),
  documentNotice: text,
});
export type ApiEwayBill = z.infer<typeof EwayBillSchema>;
const EwayPageSchema = z.object({ items: z.array(EwayBillSchema), pagination: z.object({ totalItems: n.nullish(), limit: n }), nextCursor: text });

/** GET /compliance/eway-bills?orderId= (compliance:eway_bill_view): the order's e-Way Bill, if one was needed. */
export async function findOrderEwayBill(orderId: string, signal?: AbortSignal): Promise<ApiEwayBill | null> {
  const res = await request(ENDPOINTS.documents.ewayBills, { query: { orderId, limit: 10 }, signal, schema: EwayPageSchema });
  return res.items[0] ?? null;
}

/** POST /compliance/eway-bills/:id/retry (compliance:eway_bill): a failed e-Way Bill tried again. */
export const retryEwayBill = (id: string) => request(pathOf(ENDPOINTS.documents.ewayRetry, { id }), { method: 'POST', schema: EwayBillSchema });

/** GET /compliance/eway-bills/:id/pdf (billing:invoices:read): the e-Way Bill (needs its number). */
export const downloadEwayBillPdf = (ewayBillId: string) => download(pathOf(ENDPOINTS.documents.ewayPdf, { id: ewayBillId }), { query: { download: 'true' } });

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
  checks: z.object({ hsnTaxableMatchesInvoices: z.boolean(), linesWithoutHsn: n, unitsReportedAsOther: z.array(z.string()).nullish(), cancelledInvoicesExcluded: n }),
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
  summary: z.record(z.string(), z.object({ count: n, taxable: n, tax: n })),
  notCovered: z.array(z.string()),
});
export type ApiGstr2b = z.infer<typeof Gstr2bSchema>;

/** GET /compliance/gst/gstr-2b/match?period= (reports:statutory_tax): the imported 2B against the purchase bills, 100 rows. */
/** GET /compliance/gst/gstr-2b/match: one page of the match (numbered pages only, `limit` at most 100); the summary covers every row. */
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
  orderId: text,
  docType: text,
  docNo: z.string(),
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
  lastAttemptAt: text,
  nextAttemptAt: text,
  isSandbox: z.boolean(),
  documentNotice: text,
});
export type ApiEwayRow = z.infer<typeof EwayRowSchema>;
const EwayListSchema = z.object({ items: z.array(EwayRowSchema), pagination: PageMetaSchema, nextCursor: text });
export type ApiEwayPage = z.infer<typeof EwayListSchema>;

/** One Part B change as the service keeps it (newest last). `by` is a staff id. */
const VehicleChangeSchema = z.object({ vehicleNo: text, previousVehicleNo: text, reasonCode: text, remark: text, by: text, at: text });
export type ApiVehicleChange = z.infer<typeof VehicleChangeSchema>;
const EwayDetailSchema = EwayRowSchema.extend({
  // A JSON list on the service (default []): read as none when missing
  vehicleHistory: z.array(VehicleChangeSchema).nullish(),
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
export const updateEwayVehicle = (id: string, body: { vehicleNo: string; reasonCode: string; remark?: string }) =>
  request(pathOf(ENDPOINTS.statutory.ewayVehicle, { id }), {
    method: 'PUT',
    body: { vehicleNo: body.vehicleNo.trim(), reasonCode: body.reasonCode, ...(body.remark?.trim() ? { remark: body.remark.trim() } : {}) },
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
  checks: z.object({ cancelledInvoicesExcluded: n }),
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
export type ApiGstr2bImport = z.infer<typeof Gstr2bImportSchema>;

/**
 * POST /compliance/gst/gstr-2b/import (reports:statutory_export): the month's 2B invoices (1 to 20,000 rows), replacing any
 * import of that month. The rows come from the portal's JSON, read in the browser (domain/statutory.ts readGstr2bFile).
 */
export const importGstr2b = (period: string, rows: readonly Gstr2bRowInput[]) => request(ENDPOINTS.statutory.gstr2bImport, { method: 'POST', body: { period, rows }, schema: Gstr2bImportSchema });
