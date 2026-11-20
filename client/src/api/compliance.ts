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

const text = z.string().nullish();
const n = z.number();
const PageMetaSchema = z.object({ totalItems: n, totalPages: n, currentPage: n, limit: n, hasNextPage: z.boolean(), hasPrevPage: z.boolean() });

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
  invoiceDate: z.string(),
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
  hsn: z.array(z.object({ supplyType: z.string(), hsnCode: z.string(), uom: text, gstRate: n, quantity: n, taxable: n, totalTax: n, value: n })),
  totals: TaxBlockSchema,
  creditNotes: z.object({ totals: NoteBlockSchema, irnRefused: n, irnPending: n }),
  checks: z.object({ hsnTaxableMatchesInvoices: z.boolean(), linesWithoutHsn: n, cancelledInvoicesExcluded: n }),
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
export const getGstr2bMatch = (period: string, signal?: AbortSignal, paging: { page: number; limit: number } = { page: 1, limit: 100 }) =>
  request(ENDPOINTS.documents.gstr2bMatch, { query: { period, page: paging.page, limit: Math.min(paging.limit, 100) }, signal, schema: Gstr2bSchema });
