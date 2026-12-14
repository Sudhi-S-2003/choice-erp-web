// The purchase desk's live layer without a server: the bodies procurement-payables-service takes (it refuses unknown
// fields), the godown's inspection through the outbox, and the answers read as the screens' views.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { arrivalBody, billBody, paymentBody, poBody, supplierBody } from '../hooks/usePurchaseActions';
import { configureClient } from './client';
import { inspectBody, liveOutboxOps } from './inventoryLive';
import { listPoPage, type ApiIncoming, type ApiPo, type ApiSupplierLedger } from './procurement';
import { toIncomingView, toPoRowView, toPoView, toSupplierLedger } from './procurementViews';

let fetchMock: ReturnType<typeof vi.fn>;
const JSON_TYPE = { 'Content-Type': 'application/json' };
const urlOf = (call = 0) => new URL(fetchMock.mock.calls[call][0] as string, 'http://localhost');
const answer = (data: unknown, status = 200) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: status < 400, data, timestamp: '' }), { status, headers: JSON_TYPE }));
const refuse = (code: string, status = 409) =>
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: false, error: { code, message: code, details: null }, timestamp: '', path: '', requestId: 'r1' }), { status, headers: JSON_TYPE }));

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'CTL' });
});
afterEach(() => vi.unstubAllGlobals());

describe('the bodies the service takes', () => {
  it('a purchase order keeps only its fields; GST left out falls back to the item', () => {
    expect(poBody({ supplierId: 'sup-1', godownId: 'gdn-chk', expectedDate: '2026-11-20', notes: '  ', lines: [{ itemId: 'i1', qty: 5, rate: 103 }, { itemId: 'i2', qty: 1, rate: 50, gstRate: 18 }] })).toEqual({
      supplierId: 'sup-1',
      godownId: 'gdn-chk',
      expectedDate: '2026-11-20',
      lines: [{ itemId: 'i1', qty: 5, rate: 103 }, { itemId: 'i2', qty: 1, rate: 50, gstRate: 18 }],
    });
    expect(poBody({ poId: 'po-1', supplierId: 's', godownId: 'g', expectedDate: '2026-11-20', notes: ' Cold chain ', lines: [{ itemId: 'i1', qty: 1, rate: 1 }] })).toMatchObject({ poId: 'po-1', notes: 'Cold chain' });
  });

  it('an arrival drops lines that did not come and blank optional text', () => {
    expect(
      arrivalBody({ poId: 'po-1', supplierDocNo: ' DN-4471 ', supplierDocDate: '2026-11-16', vehicleNo: '', notes: undefined, assignedTo: 'usr-manoj', lines: [{ poLineId: 'pl-1', qty: 4 }, { poLineId: 'pl-2', qty: 0 }] }),
    ).toEqual({ poId: 'po-1', supplierDocNo: 'DN-4471', supplierDocDate: '2026-11-16', assignedTo: 'usr-manoj', lines: [{ poLineId: 'pl-1', qty: 4 }] });
  });

  it('a bill is keyed by PO line; the printed total and the note go only when given', () => {
    expect(billBody({ supplierId: 's', supplierBillNo: ' B-1 ', billDate: '2026-11-16', grnIds: ['g1'], lines: [{ poLineId: 'pl-1', qty: 2, rate: 105, gstRate: 12 }], note: '' })).toEqual({
      supplierId: 's',
      supplierBillNo: 'B-1',
      billDate: '2026-11-16',
      grnIds: ['g1'],
      lines: [{ poLineId: 'pl-1', qty: 2, rate: 105, gstRate: 12 }],
    });
    expect(billBody({ supplierId: 's', supplierBillNo: 'B-1', billDate: '2026-11-16', grnIds: ['g1'], lines: [], supplierTotal: 396, note: 'Rate agreed' })).toMatchObject({ supplierTotal: 396, note: 'Rate agreed' });
  });

  it('a payment sends the reference by mode, and bills only when chosen', () => {
    expect(paymentBody({ supplierId: 's', mode: 'CASH', amount: 500, reference: 'x', bankName: 'SIB', allocation: 'OLDEST_FIRST', billIds: ['b1'] })).toEqual({ supplierId: 's', mode: 'CASH', amount: 500, allocation: 'OLDEST_FIRST' });
    expect(paymentBody({ supplierId: 's', mode: 'CHEQUE', amount: 500, reference: '004512', bankName: 'SIB', chequeDate: '2026-11-16', allocation: 'SELECTED', billIds: ['b1'] })).toEqual({
      supplierId: 's',
      mode: 'CHEQUE',
      amount: 500,
      reference: '004512',
      bankName: 'SIB',
      chequeDate: '2026-11-16',
      allocation: 'SELECTED',
      billIds: ['b1'],
    });
    expect(paymentBody({ supplierId: 's', mode: 'BANK', amount: 1, reference: ' UTR1 ', bankName: 'SIB', allocation: 'OLDEST_FIRST' })).toEqual({ supplierId: 's', mode: 'BANK', amount: 1, reference: 'UTR1', allocation: 'OLDEST_FIRST' });
  });

  it('an edited supplier sends the opening balance only when it changed (a paid opening bill refuses any change)', () => {
    const form = { name: 'Malabar', gstin: '32aakfs7707q1zk', address: 'Market Rd', city: 'Kozhikode', phone: '9847000111', email: 'a@b.in', paymentTermsDays: 30, openingBalance: 1000, openingAsOf: '2026-10-01' };
    expect(supplierBody(form, { openingBalance: 1000, openingAsOf: '2026-10-01' })).not.toHaveProperty('openingBalance');
    expect(supplierBody(form, { openingBalance: 0, openingAsOf: '2026-10-01' })).toMatchObject({ openingBalance: 1000, openingAsOf: '2026-10-01', gstin: '32AAKFS7707Q1ZK' });
    expect(supplierBody(form)).toMatchObject({ openingBalance: 1000 });
  });
});

describe('the godown inspection through the outbox', () => {
  const body = {
    lines: [
      { grnLineId: 'gl-1', receivedQty: 4, acceptedQty: 3, batchNumber: ' bdib9ax ', expiryDate: '2029-12-31', condition: 'PACKAGING_DAMAGED' as const, reason: 'DAMAGED' as const, note: ' torn ' },
      { grnLineId: 'gl-2', receivedQty: 0, acceptedQty: 0, batchNumber: '', expiryDate: '', condition: 'GOOD' as const, note: '' },
    ],
  };

  it('sends batch and expiry only for what was received, upper-cased, with no blank text', () => {
    expect(inspectBody(body)).toEqual({
      lines: [
        { grnLineId: 'gl-1', receivedQty: 4, acceptedQty: 3, condition: 'PACKAGING_DAMAGED', batchNumber: 'BDIB9AX', expiryDate: '2029-12-31', reason: 'DAMAGED', note: 'torn' },
        { grnLineId: 'gl-2', receivedQty: 0, acceptedQty: 0, condition: 'GOOD' },
      ],
    });
  });

  it('a replay the service already applied counts as done; a first try that is refused is reported', async () => {
    refuse('GRN_ALREADY_INSPECTED');
    await expect(liveOutboxOps.inspectGrn({ requestKey: 'obx-1' }, 'grn-1', body, 'usr-manoj')).resolves.toBeNull();
    expect(urlOf().pathname).toBe('/api/purchase/receiving/grn-1/inspect');
    refuse('GRN_ALREADY_INSPECTED');
    await expect(liveOutboxOps.inspectGrn({ requestKey: 'now-1' }, 'grn-1', body, 'usr-manoj')).rejects.toMatchObject({ code: 'GRN_ALREADY_INSPECTED' });
    refuse('GRN_NOT_ASSIGNED', 403);
    await expect(liveOutboxOps.inspectGrn({ requestKey: 'obx-2' }, 'grn-1', body, 'usr-manoj')).rejects.toMatchObject({ code: 'GRN_NOT_ASSIGNED' });
  });
});

const page = (items: unknown[], hasNextPage: boolean, currentPage = 1) => ({ items, pagination: { totalItems: 2, totalPages: 2, currentPage, limit: 100, hasNextPage, hasPrevPage: currentPage > 1 }, nextCursor: null });

const po: ApiPo = {
  id: 'po-1',
  poNo: 'PO-00017/26-27',
  supplierId: 'sup-6',
  supplier: { id: 'sup-6', code: 'SUP-006', name: 'Supplier', gstin: '32ZZABNRL8LZZZA', stateCode: '32', address: 'Addr', city: 'Town', phone: '0', email: 'e@x.in', paymentTermsDays: 45 },
  godownId: 'gdn-chk',
  godown: { id: 'gdn-chk', name: 'Main (Chackai)' },
  expectedDate: '2026-11-19',
  notes: null,
  isInterState: false,
  status: 'AWAITING_APPROVAL',
  needsApproval: true,
  approvalLimit: 50000,
  subtotal: 55002,
  cgstAmount: 3300.12,
  sgstAmount: 3300.12,
  igstAmount: 0,
  roundOff: -0.24,
  grandTotal: 61602,
  lines: [
    {
      id: 'pl-1',
      itemId: 'item-cuismayo',
      sku: 'CUIS-MAYO',
      itemName: 'CUISINARY VALUE MAYO REGULAR 1KG',
      uom: 'Kg',
      uomPrecision: 3,
      hsnCode: '21039040',
      qty: 534,
      gstRate: 12,
      rate: 103,
      taxableAmount: 55002,
      cgstAmount: 3300.12,
      sgstAmount: 3300.12,
      igstAmount: 0,
      lineTotal: 61602.24,
      progress: { poLineId: 'pl-1', ordered: 534, delivered: 0, inspecting: 0, received: 0, accepted: 0, notAccepted: 0, excess: 0, pending: 534, shortClosed: 0 },
    },
  ],
  grns: [],
  pendingQty: 534,
  createdBy: 'usr-divya',
  createdByUser: { id: 'usr-divya', fullName: 'Divya R (Counter & Purchase)' },
  createdAt: '2026-11-12T12:11:40.758Z',
  updatedAt: '2026-11-12T12:11:43.704Z',
};

describe('the answers read as the screens views', () => {
  it('lists one page of purchase orders by cursor: rows carry line and note counts, never the lines (A7)', async () => {
    const header = { ...po, lines: undefined, grns: undefined };
    answer({ ...page([{ ...header, lineCount: 1, grnCount: 0 }], true), nextCursor: 'c2' });
    answer({ items: [{ ...header, id: 'po-2', lineCount: 3, grnCount: 1 }], pagination: { limit: 25, totalItems: null }, nextCursor: null });
    const first = await listPoPage({ limit: 25, sortBy: 'expectedDate', sortOrder: 'asc', status: 'AWAITING_APPROVAL,SENT' });
    expect(first.items[0]).toMatchObject({ id: 'po-1', lineCount: 1, grnCount: 0 });
    expect(first.items[0]).not.toHaveProperty('lines');
    expect(first.nextCursor).toBe('c2');
    const q0 = urlOf(0).searchParams;
    expect(q0.get('status')).toBe('AWAITING_APPROVAL,SENT');
    expect(q0.get('sortBy')).toBe('expectedDate');
    expect(q0.get('sortOrder')).toBe('asc');
    expect(q0.has('page') || q0.has('cursor')).toBe(false);
    const next = await listPoPage({ cursor: 'c2', limit: 25, sortBy: 'expectedDate', sortOrder: 'asc' });
    expect(next.pagination.totalItems).toBeNull();
    expect(toPoRowView(next.items[0])).toMatchObject({ id: 'po-2', lineCount: 3, grnCount: 1 });
    expect(urlOf(1).searchParams.get('cursor')).toBe('c2');
    expect(urlOf(1).searchParams.has('page')).toBe(false);
  });

  it('a PO above the limit carries the approval figures; the godown (no cost) sees zeros, not gaps', () => {
    const v = toPoView(po);
    expect(v).toMatchObject({ needsApproval: true, approvalLimit: 50000, grandTotal: 61602, pendingQty: 534 });
    expect(v.lines[0].item).toMatchObject({ name: 'CUISINARY VALUE MAYO REGULAR 1KG', primaryUom: 'Kg', uomPrecision: 3, lastPurchaseRate: 103 });
    expect(v.lines[0].progress).toMatchObject({ itemId: 'item-cuismayo', pending: 534, rate: 103 });
    expect(v.createdByUser?.fullName).toBe('Divya R (Counter & Purchase)');
    const blind = { ...po, subtotal: undefined, grandTotal: undefined, needsApproval: undefined, approvalLimit: undefined, lines: po.lines.map((l) => ({ ...l, rate: undefined, lineTotal: undefined })) };
    expect(toPoView(blind)).toMatchObject({ grandTotal: 0, needsApproval: false });
    expect(toPoView(blind).lines[0]).toMatchObject({ rate: 0, lineTotal: 0 });
  });

  it('an incoming invoice numbers its lines and keeps the seller line ids for receiving', () => {
    const inc: ApiIncoming = {
      id: 'ord-2026-0007',
      invoiceNo: 'CW-05696/26-27',
      fromCompany: 'CTL',
      toCompany: 'FS',
      sellerName: 'Choice Trade Links',
      invoiceDate: '2026-11-07',
      isInterState: false,
      grandTotal: 3255,
      stage: 'NEW',
      lines: [
        { lineId: 'oi-011', itemId: 'item-ctl1001', sku: 'CTL1001', name: 'Chicken', uom: 'Pack', hsnCode: '02071200', qty: 5, rate: 620, gstRate: 5, match: 'item-ctl1001' },
        { lineId: 'oi-012', itemId: 'x', sku: 'X', name: 'Unknown', uom: 'Kg', qty: 1.5, gstRate: 5, match: null },
      ],
    };
    const v = toIncomingView(inc);
    expect(v.lines.map((l) => [l.lineNo, l.lineId, l.taxableAmount])).toEqual([
      [1, 'oi-011', 3100],
      [2, 'oi-012', 0],
    ]);
    expect(v.matches).toEqual(['item-ctl1001', null]);
    expect(v).toMatchObject({ fromCompany: 'CTL', toCompany: 'FS', stage: 'NEW', poNo: null });
  });

  it('a supplier ledger keeps its ageing buckets and open bills', () => {
    const l: ApiSupplierLedger = {
      supplier: {
        id: 'sup-6', code: 'SUP-006', name: 'S', tallyName: null, gstin: '32ZZ', stateCode: '32', address: 'a', city: 'c', phone: '0', email: 'e', paymentTermsDays: 45, openingBalance: 0, openingAsOf: '2026-11-11',
        sisterCompany: null, active: true, interState: false, outstanding: 146, overdue: 0, oldestOverdueDays: 0, openBills: 1, awaitingAcceptance: 0, nextDue: '2026-12-26', lastPaymentAt: null, openPos: 0, createdAt: '2026-11-11T05:08:20.302Z',
      },
      closingBalance: 146,
      buckets: [{ key: 'CURRENT', label: 'Not yet due', amount: 146, bills: 1 }],
      openBills: [{ id: 'b1', billRef: 'PB-00002/26-27', supplierBillNo: 'B-1', billDate: '2026-11-11', dueDate: '2026-12-26', status: 'MATCHED', total: 346, pending: 146, overdueDays: 0, bucket: 'CURRENT' }],
      items: [{ id: 'b1', date: '2026-11-11', kind: 'BILL', ref: 'PB-00002/26-27', detail: 'Bill B-1', credit: 346, debit: 0, balance: 346, billId: 'b1', paymentId: null }],
    };
    const v = toSupplierLedger(l);
    expect(v.buckets[0]).toEqual({ key: 'CURRENT', label: 'Not yet due', amount: 146, bills: 1 });
    expect(v.openBills[0]).toMatchObject({ id: 'b1', supplierId: 'sup-6', pending: 146, bucket: 'CURRENT', status: 'MATCHED' });
    expect(v.entries[0]).toMatchObject({ kind: 'BILL', balance: 346, paymentId: null });
  });
});
