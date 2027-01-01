// The purchase, management and staff fixes of the 19 Nov 2026 review (U5, U6, U7, U9, U10, U11): the one-page reads send
// exactly what the services take, and the pure rules behind the forms, the payment confirmation and the
// dashboard's capped list.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { configureClient } from './client';
import { findBills, getReorderListCounted, getSupplierLedgerPage, listIncomingPage, listSupplierPage, paymentReferenceProblem, searchSuppliers, type ApiSupplier } from './procurement';
import { expectedLinesKey, linesFromExpected, paymentConfirmation, poFormOf, poSourceKey, type PoSource } from '../modules/purchase/purchaseRules';
import { lowStockTitle } from '../modules/management/dashboardWords';

let fetchMock: ReturnType<typeof vi.fn>;
const JSON_TYPE = { 'Content-Type': 'application/json' };
const urlOf = (call = 0) => new URL(fetchMock.mock.calls[call][0] as string, 'http://localhost');
const answer = (data: unknown) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data, timestamp: '' }), { status: 200, headers: JSON_TYPE }));
const meta = (totalItems: number | null, hasNextPage = false, currentPage = 1) => ({ totalItems, totalPages: totalItems == null ? null : 1, currentPage, limit: 100, hasNextPage, hasPrevPage: currentPage > 1 });

const supplier: ApiSupplier = {
  id: 'sup-6', code: 'SUP-006', name: 'Malabar Spices', tallyName: null, gstin: '32AAKFS7707Q1ZK', stateCode: '32', address: 'Market Rd', city: 'Kozhikode', phone: '9847000111', email: 'a@b.in', paymentTermsDays: 45, openingBalance: 0,
  openingAsOf: '2026-11-11', sisterCompany: null, active: true, deactivatedAt: null, deactivateReason: null, interState: false, outstanding: 146, overdue: 0, oldestOverdueDays: 0, openBills: 1, awaitingAcceptance: 0, nextDue: '2026-12-26', lastPaymentAt: null, openPos: 0,
  createdAt: '2026-11-11T05:08:20.302Z',
};

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'CTL' });
});
afterEach(() => vi.unstubAllGlobals());

describe('one page at a time from the server (U5, U7, U10)', () => {
  it("a supplier's ledger asks page 1 counted, then a later page by its cursor alone (no ageing or open bills on it)", async () => {
    answer({ supplier, closingBalance: 146, buckets: [], openBills: [], items: [{ id: 'p1', date: '2026-11-18', kind: 'PAYMENT', ref: 'PAY-1', detail: 'bank', credit: 0, debit: 200, balance: 146, billId: null, paymentId: 'p1' }], pagination: meta(41), nextCursor: 'c2' });
    const first = await getSupplierLedgerPage('sup-6', { limit: 25, sortOrder: 'desc' });
    expect(urlOf().pathname).toBe('/api/purchase/suppliers/sup-6/ledger');
    expect(Object.fromEntries(urlOf().searchParams)).toEqual({ limit: '25', sortOrder: 'desc' });
    expect(first.supplier.name).toBe('Malabar Spices');
    expect(first.pagination.totalItems).toBe(41);
    expect(first.nextCursor).toBe('c2');
    answer({ supplier, closingBalance: 146, buckets: null, openBills: null, items: [], pagination: { limit: 25, totalItems: null }, nextCursor: null });
    const later = await getSupplierLedgerPage('sup-6', { cursor: 'c2', limit: 25, sortOrder: 'desc' });
    expect(Object.fromEntries(urlOf(1).searchParams)).toEqual({ cursor: 'c2', limit: '25', sortOrder: 'desc' });
    expect(later.buckets).toBeNull();
    expect(later.pagination.totalItems).toBeNull();
  });

  it('the supplier list sends its search trimmed and never more than 100 a page; the picker asks 50 by name', async () => {
    answer({ items: [supplier], pagination: meta(1), nextCursor: null });
    await listSupplierPage({ limit: 500, search: '  malabar ' });
    expect(Object.fromEntries(urlOf().searchParams)).toEqual({ limit: '100', search: 'malabar' });
    answer({ items: [supplier], pagination: meta(7), nextCursor: null });
    const found = await searchSuppliers('mal');
    expect(Object.fromEntries(urlOf(1).searchParams)).toEqual({ limit: '50', search: 'mal', sortBy: 'name', sortOrder: 'asc' });
    expect(found).toEqual({ rows: [supplier], total: 7, capped: false });
    answer({ items: [], pagination: meta(0), nextCursor: null });
    await listSupplierPage({ limit: 25, search: '   ' });
    expect(urlOf(2).searchParams.has('search')).toBe(false);
  });

  it('supplier bills page with the status and the search the service filters on: page 1 sends the sort, a later page its cursor', async () => {
    answer({ items: [], pagination: meta(0) });
    await findBills({ limit: 25, sortBy: 'billDate', sortOrder: 'desc', status: 'AWAITING_ACCEPTANCE', search: ' PB-0001 ' });
    expect(urlOf().pathname).toBe('/api/payables/bills');
    expect(Object.fromEntries(urlOf().searchParams)).toEqual({ limit: '25', sortBy: 'billDate', sortOrder: 'desc', status: 'AWAITING_ACCEPTANCE', search: 'PB-0001' });
    answer({ items: [], pagination: { limit: 25, totalItems: null }, nextCursor: null });
    await findBills({ cursor: 'c3', limit: 25, sortBy: 'billDate', sortOrder: 'desc', status: 'AWAITING_ACCEPTANCE' });
    expect(Object.fromEntries(urlOf(1).searchParams)).toEqual({ cursor: 'c3', limit: '25', sortBy: 'billDate', sortOrder: 'desc', status: 'AWAITING_ACCEPTANCE' });
  });

  it('the incoming invoices page by stage, and an uncounted page (NEW with a search) is read, not refused', async () => {
    answer({ items: [], pagination: { limit: 10, totalItems: null, totalCapped: true }, nextCursor: null });
    const page = await listIncomingPage({ limit: 10, stage: 'NEW', search: 'INV' });
    expect(Object.fromEntries(urlOf().searchParams)).toEqual({ limit: '10', stage: 'NEW', search: 'INV' });
    expect(page.pagination).toMatchObject({ totalCapped: true });
  });

  it("the reorder list reads up to 5 pages and keeps the service's own count", async () => {
    const row = { itemId: 'i1', sku: 'S1', name: 'Mayo', uom: 'Kg', gstRate: 5, currentStock: 1, reorderLevel: 10, onOrder: 0, suggestedQty: 19, supplierId: null, supplierName: null };
    for (let p = 1; p <= 5; p++) answer({ items: [{ ...row, itemId: `i${p}` }], pagination: { limit: 100, totalItems: p === 1 ? 1000 : null, totalCapped: p === 1 }, nextCursor: `c${p + 1}` });
    const r = await getReorderListCounted();
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(r.items).toHaveLength(5);
    expect(r.total).toBe(1000);
    expect(r.capped).toBe(true);
  });
});

describe('a supplier payment (U6)', () => {
  it("needs the service's reference: the UTR for a bank transfer, six digits for a cheque, nothing for cash", () => {
    expect(paymentReferenceProblem('BANK', '')).toBe('Enter the bank transfer reference (UTR)');
    expect(paymentReferenceProblem('BANK', '   ')).toBe('Enter the bank transfer reference (UTR)');
    expect(paymentReferenceProblem('BANK', 'NEFT/SIB/88231')).toBeNull();
    expect(paymentReferenceProblem('CHEQUE', '4512')).toBe('Enter the 6-digit cheque number');
    expect(paymentReferenceProblem('CHEQUE', '004512')).toBeNull();
    expect(paymentReferenceProblem('CASH', undefined)).toBeNull();
  });

  it('is confirmed with the amount, the supplier, the mode and the reference, in Indian figures', () => {
    const c = paymentConfirmation({ amount: 124500, supplierName: 'Malabar Spices', mode: 'BANK', reference: ' UTR77 ', billCount: 2 });
    expect(c.title).toBe('Pay ₹1,24,500.00 to Malabar Spices?');
    expect(c.message).toContain('by bank transfer (reference UTR77), against 2 bills');
    expect(c.message).toContain('cannot be cancelled or reversed');
    expect(c.confirmLabel).toBe('Pay ₹1,24,500.00');
    expect(paymentConfirmation({ amount: 500, supplierName: 'S', mode: 'CASH', reference: 'x', billCount: 1 }).message).toContain('in cash from the billing counter drawer, against 1 bill.');
  });
});

describe('forms start again only for a new record (U9)', () => {
  const po = { id: 'po-1', updatedAt: '2026-11-18T10:00:00Z', supplierId: 's1', godownId: 'g1', expectedDate: '2026-11-21', notes: null, lines: [{ itemId: 'i1', qty: 5, rate: 103, gstRate: 5 }] };

  it('the same PO read again (a lookups refresh) keeps its key; a new save or another PO changes it', () => {
    const a: PoSource = { po, reorder: [], supplierId: '' };
    expect(poSourceKey({ ...a, po: { ...po, lines: [...po.lines] } })).toBe(poSourceKey(a));
    expect(poSourceKey({ ...a, po: { ...po, updatedAt: '2026-11-18T10:05:00Z' } })).not.toBe(poSourceKey(a));
    expect(poSourceKey({ ...a, po: { ...po, id: 'po-2' } })).not.toBe(poSourceKey(a));
    expect(poFormOf(a, '2026-11-22')).toEqual({ supplierId: 's1', godownId: 'g1', expectedDate: '2026-11-21', notes: '', lines: [{ itemId: 'i1', qty: '5', rate: '103', gstRate: 5 }] });
  });

  it('a new PO from the reorder list takes its supplier, quantities and the default date', () => {
    const reorder = [{ itemId: 'i1', suggestedQty: 19, rate: 103, gstRate: 5, supplierId: 's9' }, { itemId: 'i2', suggestedQty: 0, rate: 0, gstRate: 12, supplierId: null }];
    const src: PoSource = { po: null, reorder, supplierId: '' };
    expect(poFormOf(src, '2026-11-22')).toEqual({
      supplierId: 's9',
      godownId: '',
      expectedDate: '2026-11-22',
      notes: 'Reorder: stock at or below reorder level.',
      lines: [{ itemId: 'i1', qty: '19', rate: '103', gstRate: 5 }, { itemId: 'i2', qty: '', rate: '0', gstRate: 12 }],
    });
    expect(poSourceKey({ ...src, reorder: reorder.map((r) => ({ ...r })) })).toBe(poSourceKey(src));
    expect(poFormOf({ po: null, reorder: [], supplierId: 's3' }, '2026-11-22')).toMatchObject({ supplierId: 's3', notes: '', lines: [{ itemId: '', qty: '', rate: '', gstRate: 5 }] });
  });

  it("a bill's expected lines keep their key when read again, and give the lines to bill", () => {
    const expected = [{ poLineId: 'pl-1', poNo: 'PO-1', itemId: 'i1', itemName: 'Mayo', expectedQty: 4, expectedRate: 103, expectedGstRate: 5 }];
    expect(expectedLinesKey(expected.map((e) => ({ ...e })))).toBe(expectedLinesKey(expected));
    expect(expectedLinesKey([{ ...expected[0], expectedQty: 3 }])).not.toBe(expectedLinesKey(expected));
    expect(linesFromExpected(expected)).toEqual({ 'pl-1': { qty: '4', rate: '103', gstRate: 5 } });
  });
});

describe("the dashboard's capped low-stock list (U10)", () => {
  it('counts a whole list and says "the 100 lowest" at the cap', () => {
    expect(lowStockTitle(3)).toBe('Low stock · 3 items at or below reorder level');
    expect(lowStockTitle(1)).toBe('Low stock · 1 item at or below reorder level');
    expect(lowStockTitle(100)).toBe('Low stock · the 100 lowest at or below reorder level');
  });
});
