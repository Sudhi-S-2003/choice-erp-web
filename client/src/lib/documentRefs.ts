// Every printed document the web shows, prints or saves, as the owner service's one PDF (0.2.0 D2-48): the route (from
// endpoints.ts), its query, and the key its offline copy is kept under (one per document and copy). The web draws no document
// of its own; components/DocumentButton.tsx and components/DocumentPdfView.tsx open these.
import { ENDPOINTS, pathOf } from '../api/endpoints';
import type { DocumentRef } from './documentPdf';

/** The copies of a tax invoice (Rule 48: original for the recipient, duplicate for the transporter, triplicate for the supplier). */
export type InvoiceCopy = 'ALL' | 'ORIGINAL' | 'DUPLICATE' | 'TRIPLICATE';

/** A choice of the same document: what the button or the dialog's switch says, and the PDF it opens. */
export interface DocumentChoice {
  label: string;
  doc: DocumentRef;
}

/**
 * A tax invoice: `id` is the order's id (or the document's). The copy is the one asked for, or all three in one file.
 * GET /compliance/invoices/:id/pdf (billing:invoices:read).
 */
export const invoiceDoc = (id: string, copy: InvoiceCopy = 'ALL'): DocumentRef => ({
  path: pathOf(ENDPOINTS.documents.invoicePdf, { id }),
  query: { copy },
  docKey: `invoice:${id}:${copy}`,
});

/** The invoice's copies as a choice, all three first (what is printed for a delivery). */
export const invoiceChoices = (id: string): DocumentChoice[] => [
  { label: 'All three', doc: invoiceDoc(id, 'ALL') },
  { label: 'Original', doc: invoiceDoc(id, 'ORIGINAL') },
  { label: 'Duplicate', doc: invoiceDoc(id, 'DUPLICATE') },
  { label: 'Triplicate', doc: invoiceDoc(id, 'TRIPLICATE') },
];

/**
 * A credit note, through the invoice route with the note's id. A note has no transporter's copy: the original for the
 * recipient and the duplicate for the supplier (the service prints the duplicate for a third ask as well).
 */
export const creditNoteChoices = (creditNoteId: string): DocumentChoice[] => [
  { label: 'Both copies', doc: { ...invoiceDoc(creditNoteId, 'ALL'), docKey: `credit-note:${creditNoteId}:ALL` } },
  { label: 'Original', doc: { ...invoiceDoc(creditNoteId, 'ORIGINAL'), docKey: `credit-note:${creditNoteId}:ORIGINAL` } },
  { label: 'Duplicate', doc: { ...invoiceDoc(creditNoteId, 'DUPLICATE'), docKey: `credit-note:${creditNoteId}:DUPLICATE` } },
];

/** A trip's whole set at once (0.3.0 part C): the government PDF only where it was opened before, else our own print, never a paid call. */
export const withoutPaidCall = (doc: DocumentRef): DocumentRef => ({ ...doc, query: { ...doc.query, fetch: 'false' } });

/** An e-Invoice with its QR (it needs the IRN): GET /compliance/einvoices/:id/pdf. */
export const einvoiceDoc = (einvoiceId: string): DocumentRef => ({ path: pathOf(ENDPOINTS.documents.einvoicePdf, { id: einvoiceId }), docKey: `einvoice:${einvoiceId}` });

/** An e-Way Bill (it needs its number): GET /compliance/eway-bills/:id/pdf. */
export const ewayBillDoc = (ewayBillId: string): DocumentRef => ({ path: pathOf(ENDPOINTS.documents.ewayPdf, { id: ewayBillId }), docKey: `eway-bill:${ewayBillId}` });

/** A receipt, at the counter, on delivery or against old bills: GET /receivables/receipts/:id/pdf. */
export const receiptDoc = (receiptId: string): DocumentRef => ({ path: pathOf(ENDPOINTS.documents.receiptPdf, { id: receiptId }), docKey: `receipt:${receiptId}` });

/** A statement of account for a period (business days, both ends), or of the open bills today. */
export type StatementOf = { kind: 'ACCOUNT'; from: string; to: string } | { kind: 'OPEN_BILLS' };

/** A customer's statement: GET /customers/:id/statement/pdf?kind=ACCOUNT&from&to, or ?kind=OPEN_BILLS. */
export const statementDoc = (customerId: string, of: StatementOf): DocumentRef => ({
  path: pathOf(ENDPOINTS.documents.statementPdf, { id: customerId }),
  query: of.kind === 'ACCOUNT' ? { kind: 'ACCOUNT', from: of.from, to: of.to } : { kind: 'OPEN_BILLS' },
  docKey: of.kind === 'ACCOUNT' ? `statement:${customerId}:ACCOUNT:${of.from}:${of.to}` : `statement:${customerId}:OPEN_BILLS`,
});

/** The office cash vouchers that print, as the route names them. */
export type OfficeCashVoucherKind = 'petty' | 'cash-to-md' | 'contra' | 'refund';

/** An office cash voucher (a refund's id is the credit note's): GET /office-cash/vouchers/:kind/:id/pdf. */
export const officeCashVoucherDoc = (kind: OfficeCashVoucherKind, id: string): DocumentRef => ({
  path: pathOf(ENDPOINTS.documents.officeCashVoucherPdf, { kind, id }),
  docKey: `voucher:${kind}:${id}`,
});

/** A purchase order, with its prices: GET /purchase/orders/:id/pdf (purchase:po_read and pricing:cost_view). */
export const purchaseOrderDoc = (poId: string): DocumentRef => ({ path: pathOf(ENDPOINTS.documents.purchaseOrderPdf, { id: poId }), docKey: `purchase-order:${poId}` });

/** A supplier payment voucher: GET /payables/payments/:id/pdf. */
export const supplierPaymentDoc = (paymentId: string): DocumentRef => ({ path: pathOf(ENDPOINTS.documents.supplierPaymentPdf, { id: paymentId }), docKey: `payment-voucher:${paymentId}` });

/** A stock transfer's delivery challan, one copy or all three (Rule 55): GET /inventory/transfers/:id/challan/pdf. */
export const challanDoc = (transferId: string, copy: InvoiceCopy = 'ALL'): DocumentRef => ({
  path: pathOf(ENDPOINTS.documents.transferChallanPdf, { id: transferId }),
  query: { copy },
  docKey: `challan:${transferId}:${copy}`,
});

/** The challan's copies as a choice, all three first. */
export const challanChoices = (transferId: string): DocumentChoice[] => [
  { label: 'All three', doc: challanDoc(transferId, 'ALL') },
  { label: 'Original', doc: challanDoc(transferId, 'ORIGINAL') },
  { label: 'Duplicate', doc: challanDoc(transferId, 'DUPLICATE') },
  { label: 'Triplicate', doc: challanDoc(transferId, 'TRIPLICATE') },
];

/** A trip's manifest (the loading list before release): GET /logistics/trips/:id/manifest/pdf. */
export const manifestDoc = (tripId: string): DocumentRef => ({ path: pathOf(ENDPOINTS.documents.tripManifestPdf, { id: tripId }), docKey: `manifest:${tripId}` });
