// 0.2.0 9c (D2-48): every printed document the web opens is its owner service's one PDF. Each document's route and query, the
// key its offline copy is kept under (one per document and copy), the permission its button asks (the route's own), and the
// kept copy used offline for exactly that document and copy.
import { describe, expect, it } from 'vitest';
import { ApiError } from '../api/errors';
import { ENDPOINTS } from '../api/endpoints';
import { DESK_ACCESS } from '../auth/deskAccess';
import { ROUTES, type RouteKey } from '../auth/routes.generated';
import { loadDocumentPdf, NOT_KEPT_MESSAGE } from './documentPdf';
import {
  challanChoices,
  challanDoc,
  creditNoteChoices,
  einvoiceDoc,
  ewayBillDoc,
  withoutPaidCall,
  invoiceChoices,
  invoiceDoc,
  manifestDoc,
  officeCashVoucherDoc,
  purchaseOrderDoc,
  receiptDoc,
  statementDoc,
  supplierPaymentDoc,
} from './documentRefs';
import { createPdfStore, memoryBackend } from './pdfStore';

describe('each document opens its owner route, with its query', () => {
  it.each([
    ['tax invoice, one copy', invoiceDoc('o1', 'DUPLICATE'), '/compliance/invoices/o1/pdf', { copy: 'DUPLICATE' }, 'invoice:o1:DUPLICATE'],
    ['tax invoice, all three', invoiceDoc('o1'), '/compliance/invoices/o1/pdf', { copy: 'ALL' }, 'invoice:o1:ALL'],
    ['e-Invoice', einvoiceDoc('e1'), '/compliance/einvoices/e1/pdf', undefined, 'einvoice:e1'],
    ['e-Way Bill', ewayBillDoc('w1'), '/compliance/eway-bills/w1/pdf', undefined, 'eway-bill:w1'],
    ["e-Way Bill in a trip's set", withoutPaidCall(ewayBillDoc('w1')), '/compliance/eway-bills/w1/pdf', { fetch: 'false' }, 'eway-bill:w1'],
    ['receipt', receiptDoc('r1'), '/receivables/receipts/r1/pdf', undefined, 'receipt:r1'],
    [
      'statement of account',
      statementDoc('c1', { kind: 'ACCOUNT', from: '2026-11-01', to: '2026-11-30' }),
      '/customers/c1/statement/pdf',
      { kind: 'ACCOUNT', from: '2026-11-01', to: '2026-11-30' },
      'statement:c1:ACCOUNT:2026-11-01:2026-11-30',
    ],
    ['statement of open bills', statementDoc('c1', { kind: 'OPEN_BILLS' }), '/customers/c1/statement/pdf', { kind: 'OPEN_BILLS' }, 'statement:c1:OPEN_BILLS'],
    ['petty cash voucher', officeCashVoucherDoc('petty', 'v1'), '/office-cash/vouchers/petty/v1/pdf', undefined, 'voucher:petty:v1'],
    ['cash to MD voucher', officeCashVoucherDoc('cash-to-md', 'v2'), '/office-cash/vouchers/cash-to-md/v2/pdf', undefined, 'voucher:cash-to-md:v2'],
    ['Contra voucher', officeCashVoucherDoc('contra', 'v3'), '/office-cash/vouchers/contra/v3/pdf', undefined, 'voucher:contra:v3'],
    ['cash refund voucher (the credit note id)', officeCashVoucherDoc('refund', 'cn1'), '/office-cash/vouchers/refund/cn1/pdf', undefined, 'voucher:refund:cn1'],
    ['purchase order', purchaseOrderDoc('p1'), '/purchase/orders/p1/pdf', undefined, 'purchase-order:p1'],
    ['supplier payment voucher', supplierPaymentDoc('s1'), '/payables/payments/s1/pdf', undefined, 'payment-voucher:s1'],
    ['delivery challan, all three by default', challanDoc('t1'), '/inventory/transfers/t1/challan/pdf', { copy: 'ALL' }, 'challan:t1:ALL'],
    ['trip manifest', manifestDoc('trip1'), '/logistics/trips/trip1/manifest/pdf', undefined, 'manifest:trip1'],
  ])('%s', (_what, doc, path, query, docKey) => {
    expect(doc).toEqual({ path, ...(query ? { query } : {}), docKey });
  });

  it('an id is encoded into the path, never breaking it', () => {
    expect(receiptDoc('r 1/x').path).toBe('/receivables/receipts/r%201%2Fx/pdf');
  });

  it('the copies to choose from: all three first, each copy its own kept file', () => {
    const inv = invoiceChoices('o1');
    expect(inv.map((c) => [c.label, c.doc.query?.copy])).toEqual([
      ['All three', 'ALL'],
      ['Original', 'ORIGINAL'],
      ['Duplicate', 'DUPLICATE'],
      ['Triplicate', 'TRIPLICATE'],
    ]);
    expect(new Set(inv.map((c) => c.doc.docKey)).size).toBe(4);
    expect(challanChoices('t1').map((c) => c.doc.query?.copy)).toEqual(['ALL', 'ORIGINAL', 'DUPLICATE', 'TRIPLICATE']);
    // A credit note goes through the invoice route with the note's id; it has no transporter's copy
    const cn = creditNoteChoices('cn1');
    expect(cn.map((c) => [c.label, c.doc.path, c.doc.query?.copy, c.doc.docKey])).toEqual([
      ['Both copies', '/compliance/invoices/cn1/pdf', 'ALL', 'credit-note:cn1:ALL'],
      ['Original', '/compliance/invoices/cn1/pdf', 'ORIGINAL', 'credit-note:cn1:ORIGINAL'],
      ['Duplicate', '/compliance/invoices/cn1/pdf', 'DUPLICATE', 'credit-note:cn1:DUPLICATE'],
    ]);
  });
});

describe('the routes and the buttons’ permissions', () => {
  // Each PDF route, the button's permission set, and what the services answer (routes.generated.ts)
  const PDF_ROUTES: [RouteKey, readonly string[]][] = [
    ['GET /compliance/invoices/:id/pdf', DESK_ACCESS.taxInvoicePdf],
    ['GET /compliance/einvoices/:id/pdf', DESK_ACCESS.einvoicePdf],
    ['GET /compliance/eway-bills/:id/pdf', DESK_ACCESS.ewayPdf],
    ['GET /receivables/receipts/:id/pdf', DESK_ACCESS.receiptPdf],
    ['GET /customers/:id/statement/pdf', DESK_ACCESS.customerStatementPdf],
    ['GET /office-cash/vouchers/:kind/:id/pdf', DESK_ACCESS.officeCashVoucherPdf],
    ['GET /purchase/orders/:id/pdf', DESK_ACCESS.purchaseOrderPdf],
    ['GET /payables/payments/:id/pdf', DESK_ACCESS.supplierPaymentPdf],
    ['GET /inventory/transfers/:id/challan/pdf', DESK_ACCESS.transferChallanPdf],
    ['GET /logistics/trips/:id/manifest/pdf', DESK_ACCESS.tripManifestPdf],
  ];

  it.each(PDF_ROUTES)('%s: the button asks what the route asks', (key, access) => {
    expect([...access].sort()).toEqual([...ROUTES[key].anyOf].sort());
  });

  it('every PDF path in endpoints.ts is one of these routes; the trip bundle is gone', () => {
    const pdfPaths = Object.values(ENDPOINTS.documents).filter((p) => p.endsWith('/pdf'));
    expect(pdfPaths.sort()).toEqual(PDF_ROUTES.map(([k]) => k.slice(4)).sort());
    expect(Object.keys(ROUTES).some((k) => k.includes('/bundle'))).toBe(false);
  });

  it('the receipt route takes the collections desk as well as the ledger; the PO also needs the cost view', () => {
    expect(DESK_ACCESS.receiptPdf).toEqual(expect.arrayContaining(['customer:ledger_view', 'receivables:collect']));
    expect(DESK_ACCESS.purchaseOrderCost).toEqual(['pricing:cost_view']);
  });
});

describe('offline, the copy kept for that document and copy', () => {
  const offline = async () => {
    throw new ApiError({ status: 0, code: 'NETWORK', message: 'offline' });
  };
  const pdf = () => new Blob(['%PDF-1.7'], { type: 'application/pdf' });

  it('reprints the invoice copy opened before, and says plainly that another copy needs a connection', async () => {
    const store = createPdfStore(memoryBackend());
    const duplicate = invoiceDoc('o1', 'DUPLICATE');
    await loadDocumentPdf(duplicate, 'u1', { fetch: async () => ({ blob: pdf(), fileName: 'CW-1-duplicate.pdf', headers: new Headers() }), store });
    const kept = await loadDocumentPdf(duplicate, 'u1', { fetch: offline, store });
    expect([kept.fileName, kept.offline]).toEqual(['CW-1-duplicate.pdf', true]);
    await expect(loadDocumentPdf(invoiceDoc('o1', 'ORIGINAL'), 'u1', { fetch: offline, store })).rejects.toThrow(NOT_KEPT_MESSAGE);
    await expect(loadDocumentPdf(receiptDoc('r1'), 'u1', { fetch: offline, store })).rejects.toThrow(NOT_KEPT_MESSAGE);
  });
});
