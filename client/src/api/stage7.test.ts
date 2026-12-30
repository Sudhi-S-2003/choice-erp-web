// Stage 7's live layer without a server: the analytics, scan, Tally and compliance clients send exactly what each service
// takes (paths, query keys, bodies, the multipart upload, blob downloads), and their answers become the screens' views
// without casts: missing cost stays null, a live-only status gets its label, a nightly check still waiting shows so. The
// e-mail layer moved to the template engine's API in release 0.1.0 (P8): api/emailEngine.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { toActivityView, toDashboardView, toReportView } from './analyticsViews';
import { CARD_KEYS, downloadReportCsv, getActivityPage, getDashboard, getReportPage, type ApiCard, type ApiDashboard } from './analytics';
import { configureClient, fileNameOf } from './client';
import { findOrderEInvoices } from './compliance';
import { analyseDocument, convertToBill, uploadDocument } from './scan';
import { toScanDetail, toScanRow } from './scanViews';
import { getTallyChip, startNightly } from './tally';
import type { User } from '../types';
import { toConsoleView, toDifference } from './tallyViews';

let fetchMock: ReturnType<typeof vi.fn>;
const JSON_TYPE = { 'Content-Type': 'application/json' };
const init = (call = 0) => fetchMock.mock.calls[call][1] as RequestInit;
const sent = (call = 0) => JSON.parse(init(call).body as string);
const urlOf = (call = 0) => new URL(fetchMock.mock.calls[call][0] as string, 'http://localhost');
const answer = (data: unknown, status = 200) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data, timestamp: '' }), { status, headers: JSON_TYPE }));

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'FS' });
});
afterEach(() => vi.unstubAllGlobals());

// ---------------------------------------------------------------- analytics

const dashboard = (cost: boolean): ApiDashboard => {
  const margin = cost ? { revenue: 100, cost: 80, margin: 20, pct: 20 } : undefined;
  const ok: ApiCard = { state: 'OK', asOf: '2026-11-17T05:00:00.000Z', cached: false, message: null };
  return {
    cards: Object.fromEntries(CARD_KEYS.filter((k) => cost || k !== 'margin').map((k) => [k, ok])),
    today: '2026-11-17',
    from: '2026-11-01',
    to: '2026-11-17',
    period: 'MTD',
    kpis: { salesToday: 1, invoicesToday: 1, salesMtd: 2, invoicesMtd: 2, grossMtd: 2, returnsMtd: 0, returnsToday: 0, marginToday: margin, marginMtd: margin, collectionsToday: 0, receiptsToday: 0, collectionsMtd: 0, receivables: 0, overdue: 0, overdueCustomers: 0 },
    trend: [{ date: '2026-11-17', total: 1, invoices: 1, byType: { HORECA: 1 } }],
    typeSplit: [{ type: 'HORECA', total: 1, invoices: 1, margin }, { type: 'NEW_KIND', total: 0, invoices: 0 }],
    marginViews: cost ? { ITEM: [{ key: 'i', label: 'Item', revenue: 1, cost: 0, margin: 0, pct: null, belowCost: 0, costNote: 'No cost' }], BRAND: [], CUSTOMER: [] } : undefined,
    discountsGiven: { total: 0, invoices: 0 },
    ageing: [{ key: 'CURRENT', label: 'Not yet due', amount: 5, bills: 1 }],
    topRisk: [{ customer: { id: 'c', name: 'C', creditLimit: 10, currentOutstanding: 20 }, overdueAmount: 5, oldestOverdueDays: 9 }],
    byOwner: [],
    flow: { byStatus: { DELIVERED: 2, SOMETHING_NEW: 1 }, byStatusCapped: [], stageTimes: { billedToVerified: { minutes: null, orders: 0 }, verifiedToDispatched: { minutes: null, orders: 0 }, dispatchedToDelivered: { minutes: null, orders: 0 } }, onTime: { delivered: 0, onTime: 0, late: 0, pct: null } },
    godowns: [{ godown: { id: 'g', name: 'Main' }, stockValue: cost ? 10 : undefined, nearExpiryBatches: 1 }],
    lowStock: [],
    lowStockCapped: false,
    fleet: { vehicles: 4, tripsOnRoad: 0, tripsStaged: 0, tripsLoading: 0, tripsClosedToday: 0, kmToday: 0, cashWithDrivers: 0, cashWithCollectors: 0, custody: [] },
    staff: { billing: [{ user: { id: 'u', name: 'Anjali M' }, orders: 1, invoices: 1, value: 1 }], checkers: [], drivers: [], capped: false },
    exceptions: { tripOverrides: { count: 0, added: 0, removed: 0, moved: 0 }, locationMismatches: { count: 0, latest: [] }, creditOverrides: { count: 0, value: 0 }, passedUnderAllowance: { count: 3, value: 12500 }, discrepancies: [{ reason: 'SHORTAGE', count: 1 }], damage: [], cashVariance: { closings: 0, withVariance: 0, shortage: 0, excess: 0 }, creditHolds: 0 },
    purchase: { payables: 0, payablesOverdue: 0, overdueSuppliers: 0, payablesAgeing: [], posAwaitingApproval: 1, grnsAwaitingInspection: 0, billsAwaitingAcceptance: 0, countsAwaitingApproval: 0 },
    returns: { gross: 0, returns: 0, net: 0, pct: null, byKind: [], awaitingApproval: 0, awaitingApprovalValue: 0, withGodown: 0, notReceivedOpen: 0, notReceivedOpenCapped: false, onAccount: 0 },
    stockDocs: { adjustments: { count: 0, auto: 0 }, writeOffs: { count: 0 }, releases: { count: 0 }, waiting: 0, manualCapped: false, manual: [] },
    cash: { officeBalance: 0, inDrawer: 0, withDrivers: 0, withCollectors: 0, fromClosings: 0, toMd: 0, toMdVouchers: 0, deposited: 0, withdrawn: 0, petty: 0, refunds: 0 },
  };
};

describe('analytics', () => {
  it('a caller without cost gets no margin and no values, never zeros', () => {
    const d = toDashboardView(dashboard(false));
    expect(d.costShown).toBe(false);
    expect(d.kpis.marginMtd).toBeNull();
    expect(d.marginViews).toBeNull();
    expect(d.godowns[0].stockValue).toBeNull();
    expect(d.exceptions.discrepancies[0].value).toBeNull();
    expect(d.purchase.posAwaitingApprovalValue).toBeNull();
  });

  it('renames staff names, keeps only known keys, and leaves the credit stage off', () => {
    const d = toDashboardView(dashboard(true));
    expect(d.costShown).toBe(true);
    expect(d.staff.billing[0].user.fullName).toBe('Anjali M');
    expect(d.typeSplit.map((t) => t.type)).toEqual(['HORECA']);
    expect(d.flow.byStatus).toEqual({ DELIVERED: 2 });
    expect(d.trend[0].byType).toEqual({ HORECA: 1, SUPERMARKET: 0, RETAIL: 0, WALKIN: 0 });
    expect(d.topRisk[0].stage).toBeNull();
    expect(d.marginViews?.ITEM[0].costNote).toBe('No cost');
  });

  it('reads the days never closed, the batches without expiry and the levels, and an answer without them', () => {
    const old = toDashboardView(dashboard(true));
    expect([old.cash.unclosedDays, old.godowns[0].noExpiryBatches, old.reorderLevelsSet]).toEqual([[], 0, null]);
    const d = dashboard(true);
    const now = toDashboardView({ ...d, reorderLevelsSet: false, godowns: [{ ...d.godowns[0], noExpiryBatches: 9 }], cash: { ...d.cash, unclosedDays: [{ date: '2026-11-13', cash: 765 }] } });
    expect([now.cash.unclosedDays, now.godowns[0].noExpiryBatches, now.reorderLevelsSet]).toEqual([[{ date: '2026-11-13', cash: 765 }], 9, false]);
  });

  it('asks the dashboard for the period of the open book', async () => {
    answer(dashboard(true));
    await getDashboard('TODAY');
    expect(urlOf().pathname).toBe('/api/analytics/dashboard');
    expect(urlOf().searchParams.get('period')).toBe('TODAY');
  });

  it('carries the bills passed under the supervisor’s allowance (0.1.0, S2) apart from the overrides, with or without cost', async () => {
    expect(toDashboardView(dashboard(false)).exceptions.passedUnderAllowance).toEqual({ count: 3, value: 12500 });
    answer(dashboard(true));
    const d = toDashboardView(await getDashboard('MTD'));
    expect(d.exceptions.passedUnderAllowance).toEqual({ count: 3, value: 12500 });
    expect(d.exceptions.creditOverrides).toEqual({ count: 0, value: 0 });
  });

  it('a card whose service did not answer keeps the others: its figures are blank, and the card says so', async () => {
    const d = dashboard(true);
    answer({ ...d, cards: { ...d.cards, flow: { ...d.cards.flow, state: 'UNAVAILABLE', message: 'down' } }, flow: null, exceptions: { ...d.exceptions, creditHolds: null }, staff: null, purchase: { ...d.purchase, payables: null } });
    const v = toDashboardView(await getDashboard('MTD'));
    expect(v.cards.flow?.state).toBe('UNAVAILABLE');
    expect(v.flow.byStatus).toEqual({});
    expect(v.exceptions.creditHolds).toBe(0);
    expect(v.exceptions.passedUnderAllowance.count).toBe(3);
    expect(v.kpis.salesMtd).toBe(2);
  });

  it('refuses a dashboard answer without the allowance figure: the service always sends it', async () => {
    const full = dashboard(true);
    const exceptions: Record<string, unknown> = { ...full.exceptions };
    delete exceptions.passedUnderAllowance;
    answer({ ...full, exceptions });
    await expect(getDashboard('MTD')).rejects.toThrow();
  });

  it('a report pages by 100 and sends no actor; the margin grouping only for the margin report', async () => {
    const page = (n: number, next: boolean) => ({
      id: 'MARGIN',
      title: 'Margin',
      description: '',
      snapshot: false,
      from: '2026-11-01',
      to: '2026-11-17',
      asOf: '',
      columns: [{ key: 'label', label: 'Item' }, { key: 'margin', label: 'Margin', kind: 'money', total: true }],
      items: [{ label: `row ${n}`, margin: n }],
      pagination: { totalItems: 101, totalPages: 2, currentPage: n, limit: 100, hasNextPage: next, hasPrevPage: n > 1 },
      totals: { margin: 3 },
      summary: [{ label: 'Margin', value: 3, kind: 'money', hint: null }],
      notes: [],
      byOwner: null,
    });
    answer({ ...page(1, true), nextCursor: 'c1' });
    const first = toReportView(await getReportPage({ reportId: 'MARGIN', from: '2026-11-01', to: '2026-11-17', marginBy: 'BRAND' }, { limit: 100 }));
    // A later page (0.2.0 step 2a-2: by cursor) carries no count, totals, cards or notes: the screen keeps page 1's
    answer({ ...page(2, false), pagination: { limit: 100, totalItems: null }, nextCursor: null, totals: null, summary: null, notes: null, byOwner: null, reconciliation: null });
    const r = toReportView(await getReportPage({ reportId: 'MARGIN', from: '2026-11-01', to: '2026-11-17', marginBy: 'BRAND' }, { cursor: 'c1', limit: 100, sortBy: 'margin', sortOrder: 'desc' }));
    expect(urlOf(0).searchParams.get('marginBy')).toBe('BRAND');
    expect(urlOf(0).searchParams.get('actorId')).toBeNull();
    // Page 1 sends neither a page nor a cursor; the later page its cursor only, with the sort
    expect(urlOf(0).searchParams.has('page')).toBe(false);
    expect(urlOf(0).searchParams.has('cursor')).toBe(false);
    expect(urlOf(1).searchParams.get('cursor')).toBe('c1');
    expect(urlOf(1).searchParams.has('page')).toBe(false);
    expect(urlOf(1).searchParams.get('sortBy')).toBe('margin');
    expect(urlOf(1).searchParams.get('sortOrder')).toBe('desc');
    expect(first).toMatchObject({ totalRows: 101, nextCursor: 'c1', headIncluded: true, totals: { margin: 3 } });
    expect(r.rows).toHaveLength(1);
    expect(r).toMatchObject({ totalRows: null, nextCursor: null, headIncluded: false });
    expect(first.summary[0]).not.toHaveProperty('hint');
  });

  it('a CSV comes back as the bytes sent, BOM included, with the server name', async () => {
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, 0x41]);
    fetchMock.mockResolvedValueOnce(new Response(bytes, { status: 200, headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="sales-register_2026-11-11.csv"' } }));
    const r = await downloadReportCsv({ reportId: 'SALES', from: '2026-11-11', to: '2026-11-11' });
    expect(urlOf().pathname).toBe('/api/reports/SALES/export.csv');
    expect(init().headers).toMatchObject({ 'X-Company-Id': 'FS' });
    expect(r.fileName).toBe('sales-register_2026-11-11.csv');
    expect(new Uint8Array(await r.blob.arrayBuffer())).toEqual(bytes);
    expect(fileNameOf("attachment; filename=\"a.csv\"; filename*=UTF-8''%E0%B4%85.csv")).toBe('അ.csv');
  });

  it('the activity log keeps page 1 totals and falls back for an unknown area or role', async () => {
    const entry = (id: string, area: string) => ({ id, at: '2026-11-12T12:31:42.724Z', action: 'X', label: 'X', area, detail: '', user: { id: 'u', name: 'U', role: null }, order: null, customer: null, trip: null, receipt: null, batch: null, closing: null, supplier: null, doc: { kind: null, id: 'd', no: 'D-1' }, vehicle: null, fromTrip: null, statusFrom: null, statusTo: 'BOGUS' });
    answer({ items: [entry('a', 'STAFF')], pagination: { totalItems: 1000, totalPages: 10, currentPage: 1, limit: 100, hasNextPage: true, hasPrevPage: false, totalCapped: true }, nextCursor: 'c1', total: 1000, totalCapped: true, byArea: { STAFF: 349, NOPE: 1 }, byAreaCapped: [] });
    const head = toActivityView(await getActivityPage({ q: ' order ' }, { limit: 100 }));
    // A later page by cursor (0.2.0 step 2a-2) has no counts: the screen keeps page 1's
    answer({ items: [entry('a', 'STAFF'), entry('b', 'NEW_AREA')], pagination: { limit: 100, totalItems: null }, nextCursor: null, total: null, totalCapped: null, byArea: null, byAreaCapped: null });
    const v = toActivityView(await getActivityPage({ q: ' order ' }, { cursor: 'c1', limit: 100, sortOrder: 'desc' }));
    expect(urlOf(0).searchParams.get('q')).toBe('order');
    expect(urlOf(1).searchParams.get('cursor')).toBe('c1');
    expect(urlOf(1).searchParams.has('page')).toBe(false);
    expect(head).toMatchObject({ total: 1000, totalCapped: true, matched: 1000, matchedCapped: true, nextCursor: 'c1', byArea: { STAFF: 349 } });
    expect(v).toMatchObject({ total: null, matched: null, nextCursor: null, byArea: null });
    expect(v.rows[1].area).toBe('OTHER');
    expect(v.rows[0].statusTo).toBeNull();
    expect(v.rows[0].doc?.kind).toBeNull();
  });
});

// ---------------------------------------------------------------- scan

const line = { lineNo: 1, raw: '1 Cuisine Mayo 1 Kg 103.00', description: 'Cuisine Mayo', code: null, hsn: '2103', qty: 1, unit: 'Kg', unitPrice: 103, taxRate: 12, amount: 103, legibility: 0.99 };

describe('scan', () => {
  it('uploads multipart, the type before the file, with no JSON content type', async () => {
    answer({ id: 'd1', docNo: 'SCN-00005/26-27', documentType: 'PURCHASE_BILL', status: 'UPLOADED', duplicate: false }, 201);
    const r = await uploadDocument('PURCHASE_BILL', new Blob(['%PDF-1.4'], { type: 'application/pdf' }), 'bill.pdf');
    const form = init().body as FormData;
    expect(init().method).toBe('POST');
    expect([...form.keys()]).toEqual(['documentType', 'file']);
    expect(form.get('documentType')).toBe('PURCHASE_BILL');
    expect((init().headers as Record<string, string>)['Content-Type']).toBeUndefined();
    expect(r).toMatchObject({ docNo: 'SCN-00005/26-27', duplicate: false });
  });

  it('an analysis sends the choices; a bill conversion reads the bill status, not the document status', async () => {
    answer({ party: { partyId: 's1', confidence: 1, reason: 'GSTIN', candidates: [], needsChoice: false, chosen: false }, partyName: 'S', priceLevel: 'CASH_AND_CARRY', lines: [], grn: null, duplicateOf: null, needsReview: false, threshold: 0.8 });
    await analyseDocument('d1', { partyId: 's1', picks: { 1: 'item-1' }, priceLevel: 'CASH_AND_CARRY' });
    expect(sent()).toEqual({ partyId: 's1', picks: { 1: 'item-1' }, priceLevel: 'CASH_AND_CARRY' });
    answer({ documentId: 'd1', status: 'LINKED_TO_TRANSACTION', createdBillId: 'b1', billRef: 'PB-00003/26-27', billStatus: 'MATCHED', conversion: [] });
    expect(await convertToBill('d1', { bill: { supplierId: 's1', supplierBillNo: 'INV-1', billDate: '2026-11-11', grnIds: ['g1'], lines: [] }, lineMap: [], skipped: [] })).toEqual({ billId: 'b1', billRef: 'PB-00003/26-27', billStatus: 'MATCHED' });
  });

  it('maps live states: a queued upload is being read, a failed read is unreadable, a converted one names its bill', () => {
    const base = { id: 'd', docNo: 'SCN-1', documentType: 'PURCHASE_BILL', fileName: 'b.pdf', mimeType: 'application/pdf', readerName: null, readerSimulated: false, invoiceNumber: null, ocrAttempts: 0, ocrErrorCode: null, uploadedBy: 'u', createdAt: '2026-11-11T05:26:02Z', reviewStatus: null };
    expect(toScanRow({ ...base, status: 'UPLOADED' }).status).toBe('READING');
    const failed = toScanRow({ ...base, status: 'OCR_FAILED', readerName: 'tesseract', ocrAttempts: 3, ocrErrorCode: 'PDF_NO_TEXT_LAYER' });
    expect(failed.status).toBe('UNREADABLE');
    expect(failed.readError).toMatch(/no text/);
    expect(failed.kind).toBe('SUPPLIER_BILL');
    const done = toScanRow({ ...base, status: 'LINKED_TO_TRANSACTION', readerName: 'tesseract', createdBillId: 'b1' });
    expect(done).toMatchObject({ status: 'CONVERTED', created: { kind: 'BILL', id: 'b1', no: null } });
    expect(toScanRow({ ...base, status: 'EXTRACTED', readerName: 'tesseract', ocrAttempts: 1, reviewStatus: 'READ' }).status).toBe('READ');
  });

  it('a detail renames the read fields and the price level, and names people from the desk', () => {
    const d = toScanDetail(
      {
        doc: {
          id: 'd',
          docNo: 'SCN-1',
          documentType: 'PURCHASE_BILL',
          status: 'EXTRACTED',
          fileName: 'b.pdf',
          mimeType: 'application/pdf',
          readerName: 'tesseract',
          readerSimulated: false,
          ocrAttempts: 1,
          uploadedBy: 'usr-divya',
          createdAt: '',
          workingData: { invoiceNumber: 'INV-1', invoiceDate: '2026-11-11', vendorGstin: '32ZZ', vendorName: 'Vendor', taxableAmount: 103, cgstAmount: 6.18, sgstAmount: 6.18, igstAmount: null, roundOff: null, totalAmount: 115.36, party: null, lineItems: [line], notes: [] },
        },
        analysis: { party: { partyId: 's1', confidence: 1, reason: 'GSTIN', candidates: [], needsChoice: false, chosen: false }, partyName: 'Supplier One', priceLevel: 'CASH_AND_CARRY', lines: [], grn: null, duplicateOf: null, needsReview: false, threshold: 0.8 },
      },
      { users: new Map<string, User>([['usr-divya', { id: 'usr-divya', username: 'divya.purchase', fullName: 'Divya R (Purchase)', roles: ['PURCHASE'], phone: '' }]]) },
    );
    expect(d.extraction.lines[0]).toMatchObject({ rate: 103, gstRate: 12, raw: line.raw });
    expect(d.extraction.party).toMatchObject({ name: 'Vendor', gstin: '32ZZ' });
    expect(d.extraction.totals).toEqual({ taxable: 103, tax: 12.36, total: 115.36 });
    expect(d.analysis.priceLevel).toBe('CASH_AND_CARRY');
    expect(d.scannedBy).toBe('Divya R');
    expect(d.status).toBe('READ');
  });
});

// ---------------------------------------------------------------- Tally and compliance

describe('Tally', () => {
  it('asks the chips of one moment together', async () => {
    answer({ 'SALES:o1': { label: 'In Tally', tone: 'emerald' } });
    const [a, b] = await Promise.all([getTallyChip('SALES:o1'), getTallyChip('RECEIPT:r1')]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(urlOf().searchParams.get('refs')).toBe('SALES:o1,RECEIPT:r1');
    expect(a).toEqual({ label: 'In Tally', tone: 'emerald' });
    expect(b).toBeNull();
  });

  it('the nightly check only starts (202); a half-done bring-in is still open', async () => {
    answer({ runId: 'n1', state: 'WAITING_FOR_TALLY', requests: 1 }, 202);
    expect(await startNightly()).toEqual({ runId: 'n1', state: 'WAITING_FOR_TALLY', requests: 1 });
    expect(init().method).toBe('POST');
    const d = toDifference({ id: 'x', kind: 'DIRECT', kindLabel: 'Entered only in Tally', state: 'BRINGING_IN', tallyLines: [], bringIn: { steps: ['a', 'b'], done: [{ step: 'a', docNo: 'PCV-1' }], failedStep: 'b' } });
    expect(d).toMatchObject({ open: true, tallyTotal: null, bringIn: { done: ['a (PCV-1)'], failedStep: 'b' } });
  });

  it('a REAL pairing has no banner and no simulator; counts default to 0', () => {
    const c = toConsoleView({
      banner: null,
      xmlHonesty: 'x',
      company: 'CTL',
      tallyCompany: 'CHOICE',
      mode: 'REAL',
      health: { connector: true, connectorVersion: '1.0.0', reachable: true, companyOpen: true, backup: false, paused: false },
      counts: { SYNCED: 3, VERIFIED: 2 },
      lanes: { MASTER: 0, VOUCHER: 0 },
      needsPerson: [],
      queue: [],
      recent: [],
      differences: [],
      nightly: [{ id: 'n', state: 'FAILED', at: '', compared: {}, vouchers: [], parties: [], items: [], verified: 0, newDifferences: 0, clean: false, failedReason: 'No connector connected.' }],
      series: [],
      mapping: { voucherTypes: {}, ledgers: {}, tenderBanks: { UPI: 'bank-1' } },
      systemLedgers: null,
      banks: [],
    });
    expect(c.banner).toBeNull();
    expect(c.simulator).toBeNull();
    expect(c.health.connectorLabel).toBe('Connector connected (v1.0.0)');
    expect(c.counts.QUEUED).toBe(0);
    expect(c.inTally).toEqual({ sent: 5, direct: null });
    expect(c.nightly[0]).toMatchObject({ state: 'FAILED', failedReason: 'No connector connected.', compared: { voucherBuckets: null } });
    expect(c.mapping.tenderBanks).toEqual({ UPI: 'bank-1' });
  });
});

describe('compliance', () => {
  it("finds the order's invoice (not its credit notes) and reads its signed QR", async () => {
    const item = (id: string, docType: string) => ({ id, orderId: 'o1', docType, docNo: 'FW-1', status: 'GENERATED', invoiceDate: '2026-11-18', invoicedAt: '2026-11-18T05:00:00.000Z', invoiceValue: 142, attempts: 1, isSandbox: true });
    answer({ items: [item('cn1', 'CRN'), item('e1', 'INV')], pagination: { totalItems: 2, limit: 10 }, nextCursor: null });
    answer({ ...item('e1', 'INV'), irn: 'c34c'.repeat(16), ackNo: '261849961269736', signedQr: 'SANDBOX.e30.UNSIGNED', documentNotice: 'SANDBOX: NOT A VALID TAX DOCUMENT' });
    const [e] = await findOrderEInvoices('o1');
    expect(urlOf(0).searchParams.get('orderId')).toBe('o1');
    expect(urlOf(0).searchParams.get('status')).toContain('NOT_APPLICABLE');
    expect(urlOf(1).pathname).toBe('/api/compliance/einvoices/e1');
    expect(e?.irn).toHaveLength(64);
    expect(e?.signedQr).toBe('SANDBOX.e30.UNSIGNED');
  });

  it('reads the invoice’s business date and its moment (P9), and refuses an answer without either or with a moment as the date', async () => {
    const row = { id: 'e1', orderId: 'o1', docType: 'INV', docNo: 'FW-1', status: 'GENERATED', invoiceValue: 142, attempts: 1, isSandbox: true };
    answer({ items: [{ ...row, invoiceDate: '2026-11-18', invoicedAt: '2026-11-17T18:40:00.000Z' }], pagination: { totalItems: 1, limit: 10 }, nextCursor: null });
    answer({ ...row, invoiceDate: '2026-11-18', invoicedAt: '2026-11-17T18:40:00.000Z' });
    const [e] = await findOrderEInvoices('o1');
    // 18:40 UTC on 17 Nov is 00:10 on 18 Nov in India: the stored date, never worked out again here
    expect([e?.invoiceDate, e?.invoicedAt]).toEqual(['2026-11-18', '2026-11-17T18:40:00.000Z']);
    for (const bad of [{ invoiceDate: '2026-11-18' }, { invoicedAt: '2026-11-17T18:40:00.000Z' }, { invoiceDate: '2026-11-17T18:40:00.000Z', invoicedAt: '2026-11-17T18:40:00.000Z' }]) {
      answer({ items: [{ ...row, ...bad }], pagination: { totalItems: 1, limit: 10 }, nextCursor: null });
      await expect(findOrderEInvoices('o1')).rejects.toThrow();
    }
  });
});
