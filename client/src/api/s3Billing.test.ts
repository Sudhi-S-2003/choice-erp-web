// Release 0.1.0, step 3 on the billing desk's live layer (choice-doc plans/0.1.0/S3-BUILD-CONTRACT.md sections 5a, 6.2 and
// 7.7), without a server: what each call sends and how each real answer (the shapes of the services' DTOs and view mappers)
// adapts. The price preview's godown and batch choice (A6, A7), the order's batch fields and claim tags, the two wrong-batch
// actions, the claim routes and their prefill (A10), the batch list and the near-expiry list (A7, A8), the customer's
// minimum shelf life, and the item search's near-expiry badge (A8).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { lineBody } from '../hooks/useBillingActions';
import { pricePreviewBody } from '../hooks/useApi';
import { toPriceReview } from './adminViews';
import { approvePrice, getPriceReview } from './approvals';
import { listNearExpiry, listOrderBatches } from './billingStock';
import { toOrderView, toPriceCheck } from './billingViews';
import { configureClient } from './client';
import { setShelfLife, shelfLifeRefusal } from './customerMaster';
import { ApiError } from './errors';
import { listItemStockPage } from './masters';
import { toCustomerView, toItemView } from './masterViews';
import { getClaimSuggestion, getOrder, getOrderClaimSuggestion, pickLineAgain, previewPrice, tagClaim, takePickedBatch, untagClaim } from './orders';

let fetchMock: ReturnType<typeof vi.fn>;
const JSON_TYPE = { 'Content-Type': 'application/json' };
const init = (call = 0) => fetchMock.mock.calls[call][1] as RequestInit;
const sent = (call = 0) => JSON.parse(init(call).body as string);
const urlOf = (call = 0) => new URL(fetchMock.mock.calls[call][0] as string, 'http://localhost');
const answer = (data: unknown) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data, timestamp: '' }), { status: 200, headers: JSON_TYPE }));
const refuse = (status: number, code: string, details: unknown = null) =>
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: false, error: { code, message: `${code} from the service`, details }, requestId: 'req-1' }), { status, headers: JSON_TYPE }));

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'CTL' });
});
afterEach(() => vi.unstubAllGlobals());

/** A line as order-view.mapper.ts toItemView sends it, with the A7 fields and the A10 claim. */
const line = (patch: Record<string, unknown> = {}) => ({
  id: 'oi-1', itemId: 'item-rice', sku: 'RICE-25', itemName: 'Basmati Rice 25 kg', uom: 'BAG', hsnCode: '1006', godownId: 'gdn-chk', batchId: null,
  requestedQty: 4, verifiedQty: 0, unitPrice: 2100, listPrice: 2100, priceSource: 'LEVEL', rateReason: null, rateNote: null, gstRate: 5,
  taxableAmount: 8400, cgstAmount: 210, sgstAmount: 210, igstAmount: 0, lineTotal: 8820, reservedQty: 0, isDiscrepancy: true,
  discrepancyReason: 'WRONG_BATCH', discrepancyNotes: 'B-125 on the shelf', loaded: false,
  pickedBatch: { batchId: 'bat-125-2', batchNumber: 'B-125', lot: 2, label: 'B-125 (lot 2)' },
  chosenBatchId: 'bat-123-1', shelfNote: null, claim: null,
  ...patch,
});

/** GET /orders/:id as the service's toOrderView sends it, with what the detail adds. */
const detail = (patch: Record<string, unknown> = {}) => ({
  id: 'ord-9', companyId: 'CTL', orderNo: 'ORD-2026-0061', invoiceNo: null, channel: 'INSTITUTIONAL', seriesPrefix: 'CW', customerId: 'cust-002', customerName: 'ABC Food Services',
  billingAgentId: 'usr-anjali', billingOwnerId: 'usr-anjali', priceLevel: 'INSTITUTIONAL', status: 'DISCREPANCY_FLAGGED', priority: 'STANDARD', deliveryRequired: true,
  placeOfSupply: '32', placeOfSupplyLabel: 'Kerala (32)', isInterState: false, subtotal: 8400, cgstAmount: 210, sgstAmount: 210, igstAmount: 0, extraCharges: 0,
  discountAmount: 0, roundOff: 0, grandTotal: 8820, priceHoldReasons: [], priceApproval: null, minShelfLifeDays: 30, paymentMode: 'CREDIT', amountReceived: 0, creditAmount: 0,
  creditReasons: [], creditOverrideApproved: false, discrepancyReasons: ['WRONG_BATCH'], editable: true, onLoadingTruck: false, collectable: 0, claim: null,
  items: [line()], createdAt: '2026-11-22T06:00:00.000Z', updatedAt: '2026-11-22T06:00:00.000Z', receipts: [], ewayBillRequired: false, invoiceDate: null,
  creditAllowanceId: null, creditAllowanceAmount: 0, allowance: null,
  ...patch,
});

/** A claim tag as order-view.mapper.ts toClaimView sends it. */
const CLAIM = { brandId: 'brd-daawat', brand: 'Daawat', supplierId: 'sup-7', supplierName: 'Fresh Farms Traders', expectedAmount: 1250.5, note: 'Bags torn on arrival', by: 'usr-anjali', at: '2026-11-23T05:30:00.000Z' };

describe('POST /orders/price-preview: each line with its godown (A6) and its batch choice (A7)', () => {
  it('sends the godown, and the chosen batch with its shelf note, only where a line has them', async () => {
    const body = pricePreviewBody({
      customerId: 'cust-002',
      priceLevel: 'INSTITUTIONAL',
      items: [
        { lineId: 'ln-1', itemId: 'item-rice', godownId: 'gdn-chk', quantity: 4, unitPrice: 2100, chosenBatchId: 'bat-123-1', shelfNote: '  customer agreed  ' },
        { lineId: 'ln-2', itemId: 'item-oil', godownId: 'gdn-wm', quantity: 1, unitPrice: 180, chosenBatchId: null, shelfNote: 'left over' },
      ],
    });
    expect(body.items[0]).toEqual({ lineId: 'ln-1', itemId: 'item-rice', godownId: 'gdn-chk', quantity: 4, unitPrice: 2100, rateReason: null, rateNote: null, chosenBatchId: 'bat-123-1', shelfNote: 'customer agreed' });
    // No choice: no batch keys at all (the note means nothing without a batch)
    expect(body.items[1]).toEqual({ lineId: 'ln-2', itemId: 'item-oil', godownId: 'gdn-wm', quantity: 1, unitPrice: 180, rateReason: null, rateNote: null });
  });

  it('reads a line’s chosen batch, its shelf note and the short flag, never a cost', async () => {
    answer({
      lines: [
        {
          index: 0, lineId: 'ln-1', itemId: 'item-rice', name: 'Basmati Rice 25 kg', rate: 2100, listPrice: 2100, source: 'LEVEL', customer: null, deviationPct: 0,
          needsReason: false, reasonMissing: false, rateReason: null, rateNote: null, cutHold: false, above: false, belowCost: false, belowMinMargin: false,
          chosenBatchId: 'bat-123-1', chosenBatch: { batchId: 'bat-123-1', label: 'B-123 (lot 2)', expiryDate: '2026-12-05', daysLeft: 12 }, shelfNote: null, shortShelf: true,
        },
      ],
      discount: { amount: 0, reason: null, note: null, gross: 8820, pct: null, limitAmount: 0, limitPct: 0, allowed: null, over: false, reasonMissing: false },
      needsApproval: true,
      holdReasons: ['Basmati Rice 25 kg: short shelf life — batch B-123 (lot 2) has 12 days left, the customer takes at least 30 days'],
      warnings: [],
      missing: ["Basmati Rice 25 kg: batch B-123 (lot 2) has 12 days left, under the customer's minimum of 30 days — give the reason for it (shelf note)"],
      rules: { rateCutHoldPct: 10, minMarginPct: 5 },
    });
    const c = toPriceCheck(await previewPrice({ customerId: 'cust-002', items: [{ itemId: 'item-rice', godownId: 'gdn-chk', quantity: 4, unitPrice: 2100, chosenBatchId: 'bat-123-1' }] }));
    expect(urlOf().pathname).toBe('/api/orders/price-preview');
    expect(sent().items[0]).toMatchObject({ godownId: 'gdn-chk', chosenBatchId: 'bat-123-1' });
    expect(c.lines[0]).toMatchObject({ chosenBatchId: 'bat-123-1', chosenBatch: { label: 'B-123 (lot 2)', daysLeft: 12 }, shortShelf: true, shelfNote: null });
    expect(c.lines[0]).not.toHaveProperty('cost');
  });

  it('an older service’s answer without the batch fields still reads, as no choice', async () => {
    answer({
      lines: [{ index: 0, lineId: null, itemId: 'item-rice', name: 'Rice', rate: 2100, listPrice: 2100, source: 'LEVEL', customer: null, deviationPct: 0, needsReason: false, reasonMissing: false, cutHold: false, above: false, belowCost: false, belowMinMargin: false }],
      discount: { amount: 0, reason: null, note: null, gross: 2205, pct: null, limitAmount: 0, limitPct: 0, allowed: null, over: false, reasonMissing: false },
      needsApproval: false, holdReasons: [], warnings: [], missing: [], rules: { rateCutHoldPct: 10, minMarginPct: 5 },
    });
    const c = toPriceCheck(await previewPrice({ customerId: 'cust-002', items: [{ itemId: 'item-rice', quantity: 1, unitPrice: 2100 }] }));
    expect(c.lines[0]).toMatchObject({ chosenBatchId: null, chosenBatch: null, shortShelf: false });
  });
});

describe('Supervisor > Price approvals on a short-shelf hold (A7)', () => {
  const reviewLine = {
    index: 0, lineId: 'oi-1', itemId: 'item-rice', name: 'Basmati Rice 25 kg', rate: 2100, listPrice: 2100, source: 'LEVEL', customer: null, deviationPct: 0,
    needsReason: false, reasonMissing: false, rateReason: null, rateNote: null, cutHold: false, above: false, belowCost: false, belowMinMargin: false,
    chosenBatchId: 'bat-123', chosenBatch: { batchId: 'bat-123', label: 'B-123 (lot 2)', expiryDate: '2026-12-05', daysLeft: 12 }, shelfNote: 'hotel takes it this week', shortShelf: true,
    cost: 1800, marginPct: 14.29,
  };

  it('the price review reads each line’s chosen batch, short flag and shelf note', async () => {
    answer({
      check: {
        lines: [reviewLine],
        discount: { amount: 0, reason: null, note: null, gross: 8820, pct: null, limitAmount: 0, limitPct: 0, allowed: null, over: false, reasonMissing: false },
        needsApproval: true, holdReasons: ['Basmati Rice 25 kg: short shelf life — batch B-123 (lot 2) has 12 days left, the customer takes at least 30 days'], warnings: [], missing: [],
        rules: { rateCutHoldPct: 10, minMarginPct: 5 },
      },
      approval: null,
      holdReasons: ['Basmati Rice 25 kg: short shelf life — batch B-123 (lot 2) has 12 days left, the customer takes at least 30 days'],
    });
    const v = toPriceReview(await getPriceReview('ord-9'));
    expect(urlOf().pathname).toBe('/api/orders/ord-9/price-review');
    expect(v.check.lines[0]).toMatchObject({ lineId: 'oi-1', shortShelf: true, shelfNote: 'hotel takes it this week', chosenBatch: { label: 'B-123 (lot 2)', daysLeft: 12 } });
  });

  it('the approval sends the note alone: the service records the short batches from its own re-run check', async () => {
    answer({ id: 'ord-9', orderNo: 'ORD-2026-0061', status: 'PENDING_INVENTORY' });
    await approvePrice('ord-9', ' short batch agreed with the hotel ');
    expect(urlOf().pathname).toBe('/api/orders/ord-9/price-approve');
    expect(sent()).toEqual({ note: 'short batch agreed with the hotel' });
  });
});

describe('order lines on POST /orders, PUT /orders/:id/adjust and the counter sale (A7)', () => {
  it('always send the batch choice (null for earliest expiry), so an edit never removes a kept line’s choice', () => {
    expect(lineBody({ itemId: 'item-rice', godownId: 'gdn-chk', quantity: 4, unitPrice: 2100 })).toMatchObject({ chosenBatchId: null, shelfNote: null });
    expect(lineBody({ lineId: 'oi-1', itemId: 'item-rice', godownId: 'gdn-chk', quantity: 4, unitPrice: 2100, chosenBatchId: 'bat-123-1', shelfNote: ' agreed by phone ' })).toMatchObject({
      lineId: 'oi-1',
      chosenBatchId: 'bat-123-1',
      shelfNote: 'agreed by phone',
    });
  });

  it('a shelf note without a chosen batch is not sent (the service keeps none)', () => {
    expect(lineBody({ itemId: 'item-rice', godownId: 'gdn-chk', quantity: 4, unitPrice: 2100, chosenBatchId: null, shelfNote: 'stray' }).shelfNote).toBeNull();
  });
});

describe('GET /orders/:id: the batch fields (A7) and the claim tags (A10)', () => {
  it('reads the chosen batch, the shelf note, what the godown picked and the minimum the order was submitted with', async () => {
    answer(detail());
    const o = toOrderView(await getOrder('ord-9'));
    expect(o.minShelfLifeDays).toBe(30);
    expect(o.items[0]).toMatchObject({
      chosenBatchId: 'bat-123-1',
      shelfNote: null,
      discrepancyReason: 'WRONG_BATCH',
      pickedBatch: { batchId: 'bat-125-2', batchNumber: 'B-125', lot: 2, label: 'B-125 (lot 2)' },
      claim: null,
    });
    expect(o.claim).toBeNull();
  });

  it('reads the claim on the whole sale and on a line, the tagger named from the staff directory', async () => {
    answer(detail({ status: 'DELIVERED', invoiceNo: 'CW-00412/26-27', invoiceDate: '2026-11-20', claim: CLAIM, items: [line({ isDiscrepancy: false, discrepancyReason: null, pickedBatch: null, claim: { ...CLAIM, supplierId: null, supplierName: null, expectedAmount: 300 } })] }));
    const users = new Map([['usr-anjali', { id: 'usr-anjali', username: 'anjali', fullName: 'Anjali Nair', roles: [], phone: '' }]]);
    const o = toOrderView(await getOrder('ord-9'), { users });
    expect(o.claim).toMatchObject({ brand: 'Daawat', supplierName: 'Fresh Farms Traders', expectedAmount: 1250.5, byUser: { fullName: 'Anjali Nair' } });
    expect(o.items[0].claim).toMatchObject({ supplierId: null, expectedAmount: 300 });
  });

  it('an older service’s order without the new fields still reads: no choice, no tag, the minimum not said', async () => {
    const old: Record<string, unknown> = detail({ items: [line()] });
    delete old.minShelfLifeDays;
    delete old.claim;
    const l = old.items as Record<string, unknown>[];
    for (const k of ['pickedBatch', 'chosenBatchId', 'shelfNote', 'claim']) delete l[0][k];
    answer(old);
    const o = toOrderView(await getOrder('ord-9'));
    expect(o.minShelfLifeDays).toBeUndefined();
    expect(o.items[0]).toMatchObject({ chosenBatchId: null, shelfNote: null, pickedBatch: null, claim: null });
  });
});

describe('the discrepancy queue’s wrong-batch actions (A7)', () => {
  const adjusted = { id: 'ord-9', orderNo: 'ORD-2026-0061', status: 'PENDING_INVENTORY', grandTotal: 8820, priceHoldReasons: [], creditStatus: 'APPROVED', creditReasons: [], creditCheck: null, message: 'Order adjusted and sent back to the godown.' };

  it('"Use the picked batch" posts to the line, with no body until a shelf note is asked for, then the note trimmed', async () => {
    answer(adjusted);
    const r = await takePickedBatch('ord-9', 'oi-1');
    expect(init().method).toBe('POST');
    expect(urlOf().pathname).toBe('/api/orders/ord-9/lines/oi-1/use-picked-batch');
    expect(sent()).toEqual({});
    expect(r.status).toBe('PENDING_INVENTORY');
    answer({ ...adjusted, status: 'PRICE_HOLD', priceHoldReasons: ['short shelf life'] });
    await takePickedBatch('ord-9', 'oi-1', '  customer takes it this week ');
    expect(sent(1)).toEqual({ shelfNote: 'customer takes it this week' });
  });

  it('"Pick again" posts to the line', async () => {
    answer(adjusted);
    await pickLineAgain('ord-9', 'oi-1');
    expect(urlOf().pathname).toBe('/api/orders/ord-9/lines/oi-1/pick-again');
    expect(init().method).toBe('POST');
  });

  it('the refusals come back with their code and details for the screen to say', async () => {
    refuse(400, 'SHELF_NOTE_REQUIRED', { orderItemId: 'oi-1', batchId: 'bat-125-2', daysLeft: 12, minShelfLifeDays: 30 });
    const e = await takePickedBatch('ord-9', 'oi-1').catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect((e as ApiError).code).toBe('SHELF_NOTE_REQUIRED');
    expect((e as ApiError).details).toMatchObject({ daysLeft: 12, minShelfLifeDays: 30 });
  });
});

describe('claim tags (A10)', () => {
  it('tags the whole sale and a line, sending only the fields with a value', async () => {
    answer({ orderId: 'ord-9', orderItemId: null, claim: CLAIM });
    const r = await tagClaim('ord-9', null, { brandId: 'brd-daawat', supplierId: 'sup-7', expectedAmount: 1250.5, note: '  Bags torn on arrival ' });
    expect(urlOf().pathname).toBe('/api/orders/ord-9/claim');
    expect(init().method).toBe('POST');
    expect(sent()).toEqual({ brandId: 'brd-daawat', supplierId: 'sup-7', expectedAmount: 1250.5, note: 'Bags torn on arrival' });
    expect(r.claim?.supplierName).toBe('Fresh Farms Traders');
    answer({ orderId: 'ord-9', orderItemId: 'oi-1', claim: { ...CLAIM, brandId: null, brand: null, supplierId: null, supplierName: null, note: null } });
    await tagClaim('ord-9', 'oi-1', { brandId: '', expectedAmount: 300, note: '' });
    expect(urlOf(1).pathname).toBe('/api/orders/ord-9/lines/oi-1/claim');
    expect(sent(1)).toEqual({ expectedAmount: 300 });
  });

  it('untags with DELETE on the same paths', async () => {
    answer({ orderId: 'ord-9', orderItemId: null, claim: null });
    await untagClaim('ord-9', null);
    expect(init().method).toBe('DELETE');
    expect(urlOf().pathname).toBe('/api/orders/ord-9/claim');
    answer({ orderId: 'ord-9', orderItemId: 'oi-1', claim: null });
    await untagClaim('ord-9', 'oi-1');
    expect(urlOf(1).pathname).toBe('/api/orders/ord-9/lines/oi-1/claim');
  });

  it('reads the line’s prefill: the brand, one supplier or a list, each with its receiving notes', async () => {
    answer({
      orderId: 'ord-9', orderItemId: 'oi-1', itemId: 'item-rice', itemName: 'Basmati Rice 25 kg', brandId: 'brd-daawat', brand: 'Daawat', supplier: null,
      suppliers: [
        { supplierId: 'sup-7', supplierName: 'Fresh Farms Traders', receipts: [{ grnId: 'grn-3', grnNo: 'GRN-0003', receivedOn: '2026-11-10' }] },
        { supplierId: 'sup-9', supplierName: 'Kerala Grains', receipts: [{ grnId: 'grn-1', grnNo: 'GRN-0001', receivedOn: '2026-10-28' }] },
      ],
      lots: 3, lotsWithoutReceipt: 1,
    });
    const s = await getClaimSuggestion('ord-9', 'oi-1');
    expect(urlOf().pathname).toBe('/api/orders/ord-9/lines/oi-1/claim-suggestion');
    expect(s.suppliers.map((x) => x.supplierName)).toEqual(['Fresh Farms Traders', 'Kerala Grains']);
    expect(s).toMatchObject({ brand: 'Daawat', supplier: null, lots: 3, lotsWithoutReceipt: 1 });
  });
});

describe('GET /orders/:id/claim-suggestion: the whole sale’s prefill in one call (A10)', () => {
  const WHOLE = {
    orderId: 'ord-9', orderItemId: null, itemId: null, itemName: null, brandId: 'brd-daawat', brand: 'Daawat', supplier: null,
    suppliers: [
      { supplierId: 'sup-7', supplierName: 'Fresh Farms Traders', receipts: [{ grnId: 'grn-3', grnNo: 'GRN-0003', receivedOn: '2026-11-10' }] },
      { supplierId: 'sup-9', supplierName: 'Kerala Grains', receipts: [{ grnId: 'grn-2', grnNo: 'GRN-0002', receivedOn: '2026-11-02' }, { grnId: 'grn-1', grnNo: 'GRN-0001', receivedOn: '2026-10-28' }] },
    ],
    lots: 5, lotsWithoutReceipt: 0,
  };

  it('reads the brand every line shares and the suppliers across all lines, with their receiving notes', async () => {
    answer(WHOLE);
    const s = await getOrderClaimSuggestion('ord-9');
    expect(urlOf().pathname).toBe('/api/orders/ord-9/claim-suggestion');
    expect(init().method ?? 'GET').toBe('GET');
    expect(s).toMatchObject({ orderItemId: null, itemId: null, brand: 'Daawat', supplier: null, lots: 5 });
    expect(s.suppliers.map((x) => x.supplierName)).toEqual(['Fresh Farms Traders', 'Kerala Grains']);
    expect(s.suppliers[1].receipts.map((r) => r.grnNo)).toEqual(['GRN-0002', 'GRN-0001']);
  });

  it('one supplier is given as `supplier` too; a sale not invoiced is refused with its code', async () => {
    answer({ ...WHOLE, brandId: null, brand: null, supplier: { supplierId: 'sup-7', supplierName: 'Fresh Farms Traders' }, suppliers: WHOLE.suppliers.slice(0, 1) });
    expect((await getOrderClaimSuggestion('ord-9')).supplier?.supplierId).toBe('sup-7');
    refuse(409, 'ORDER_NOT_INVOICED');
    const e = await getOrderClaimSuggestion('ord-9').catch((x: unknown) => x);
    expect((e as ApiError).code).toBe('ORDER_NOT_INVOICED');
  });
});

describe('GET /inventory/order-batches: a line’s batch picker (A7)', () => {
  it('asks for the first 100 batches of the item at the godown, with the customer’s minimum when there is one', async () => {
    answer({
      items: [
        { batchId: 'bat-123-1', batchNumber: 'B-123', lot: 1, expiryDate: '2026-12-05', daysLeft: 12, qtyFree: 20, short: true, preselected: false },
        { batchId: 'bat-130-2', batchNumber: 'B-130', lot: 2, expiryDate: '2027-02-01', daysLeft: 70, qtyFree: 40, short: false, preselected: true },
      ],
      pagination: { totalItems: 2, totalPages: 1, currentPage: 1, limit: 100, hasNextPage: false, hasPrevPage: false },
      preselectedBatchId: 'bat-130-2',
    });
    const r = await listOrderBatches({ itemId: 'item-rice', godownId: 'gdn-chk', minShelfLifeDays: 30 });
    expect(urlOf().pathname).toBe('/api/inventory/order-batches');
    expect(Object.fromEntries(urlOf().searchParams)).toEqual({ itemId: 'item-rice', godownId: 'gdn-chk', minShelfLifeDays: '30', page: '1', limit: '100' });
    expect(r.preselectedBatchId).toBe('bat-130-2');
    expect(r.items[0]).not.toHaveProperty('costRate');
    answer({ items: [], pagination: { totalItems: 0, totalPages: 0, currentPage: 1, limit: 100, hasNextPage: false, hasPrevPage: false }, preselectedBatchId: null });
    await listOrderBatches({ itemId: 'item-rice', godownId: 'gdn-chk', minShelfLifeDays: 0 });
    expect(urlOf(1).searchParams.has('minShelfLifeDays')).toBe(false);
  });
});

describe('GET /inventory/near-expiry: billing’s near-expiry list by keyset (A8)', () => {
  const page = (nextCursor: string | null) => ({
    businessDate: '2026-11-23',
    nearExpiryDays: 30,
    items: [
      { batchId: 'bat-1', batchNumber: 'B-77', lot: 2, itemId: 'item-rice', sku: 'RICE-25', itemName: 'Basmati Rice 25 kg', uom: 'BAG', uomPrecision: 0, godownId: 'gdn-chk', godownName: 'Main, Chackai', binCode: 'A-3', expiryDate: '2026-11-24', daysLeft: 1, stage: 'LAST_DAY', qtyFree: 6 },
    ],
    pagination: { limit: 25, totalItems: null },
    nextCursor,
  });

  it('sends only what the route takes: the limit, the cursor exactly as it came, a partial stage list, godown and item', async () => {
    answer(page('MjAyNi0xMS0yNHxiYXQtMQ'));
    const r = await listNearExpiry({ stages: ['LAST_DAY', 'EXPIRED'], godownId: 'gdn-chk', itemId: 'item-rice', limit: 25, cursor: 'MjAyNi0xMS0yM3xiYXQtMA' });
    expect(urlOf().pathname).toBe('/api/inventory/near-expiry');
    expect(Object.fromEntries(urlOf().searchParams)).toEqual({ limit: '25', cursor: 'MjAyNi0xMS0yM3xiYXQtMA', stage: 'LAST_DAY,EXPIRED', godownId: 'gdn-chk', itemId: 'item-rice' });
    expect(urlOf().searchParams.has('page')).toBe(false);
    expect(r.nextCursor).toBe('MjAyNi0xMS0yNHxiYXQtMQ');
    expect(r.items[0]).toMatchObject({ lot: 2, daysLeft: 1, stage: 'LAST_DAY' });
  });

  it('every stage is the route’s default (no stage sent); the limit stays within 1 to 100', async () => {
    answer(page(null));
    await listNearExpiry({ stages: ['NEAR_EXPIRY', 'LAST_DAY', 'EXPIRED'], limit: 500 });
    expect(Object.fromEntries(urlOf().searchParams)).toEqual({ limit: '100' });
  });
});

describe('PUT /customers/:id/shelf-life: the customer’s minimum shelf life (A7)', () => {
  /** A customer as customers.service.ts toCustomerView sends it, with the minimum. */
  const CUSTOMER = {
    id: 'cust-002', companyId: 'CTL', code: 'CUST-002', name: 'ABC Food Services', customerType: 'HORECA', channel: 'INSTITUTIONAL', channelSource: 'DEFAULT', seriesPrefix: 'CW',
    sisterCompany: null, active: true, ownerId: null, owner: null, tallyName: null, tallyGroup: null, tallyGroupPending: null, gstin: null, address: 'MG Road', area: 'Pattom',
    pincode: '695004', distanceKm: 4, phone: '0471 2555555', stateCode: '32', creditLimit: 50000, currentOutstanding: 12000, availableCredit: 38000, isOverdue: false,
    creditDays: 30, creditCycle: null, minShelfLifeDays: 45, priceLevelId: null, priceLevelCode: null, email: null,
    standing: { stage: 'GOOD', reasons: [], applies: true, limit: 50000, outstanding: 12000, overdueAmount: 0, oldestOverdueDays: 0, available: 38000, orderAmount: 0, projected: 12000, availableAfter: 38000, utilisationPct: 24, bills: [] },
    updatedAt: '2026-11-23T05:00:00.000Z',
  };

  it('sends the minimum and the reason, trimmed, and reads the customer with it', async () => {
    answer(CUSTOMER);
    const r = await setShelfLife('cust-002', { minShelfLifeDays: 45, reason: '  hotel chain asks for 45 days ' });
    expect(init().method).toBe('PUT');
    expect(urlOf().pathname).toBe('/api/customers/cust-002/shelf-life');
    expect(sent()).toEqual({ minShelfLifeDays: 45, reason: 'hotel chain asks for 45 days' });
    expect(toCustomerView(r).minShelfLifeDays).toBe(45);
  });

  it('a customer from an older service has no minimum said (absent), not "none"', () => {
    const old: Record<string, unknown> = { ...CUSTOMER };
    delete old.minShelfLifeDays;
    expect(toCustomerView(old as never)).not.toHaveProperty('minShelfLifeDays');
    expect(toCustomerView({ ...CUSTOMER, minShelfLifeDays: 0 } as never).minShelfLifeDays).toBe(0);
  });

  it('the sister company’s ledger is refused in plain words; any other refusal keeps the service’s sentence', () => {
    expect(shelfLifeRefusal(new ApiError({ status: 400, code: 'SISTER_SHELF_LIFE', message: 'x' }))).toContain("sister company's own ledger");
    expect(shelfLifeRefusal(new ApiError({ status: 400, code: 'VALIDATION_ERROR', message: 'x' }))).toBeNull();
  });
});

describe('GET /inventory/items: the item search’s near-expiry badge (A8)', () => {
  const ITEM = {
    id: 'item-rice', sku: 'RICE-25', barcode: null, name: 'Basmati Rice 25 kg', brand: 'Daawat', category: null, dormant: false, tallyName: null, wmTallyName: null, wmLink: null,
    wmCheck: false, wmNote: null, primaryUom: 'BAG', uomPrecision: 0, hsnCode: '1006', gstRate: 5, mrp: 2400, reorderLevel: 10, shortCode: 'BSM', group: 'Rice', storageZone: null,
    prices: { INSTITUTIONAL: 2100 }, stock: { totalPhysical: 40, totalAvailable: 30, godowns: { 'gdn-chk': { godownId: 'gdn-chk', physical: 40, reserved: 10, quarantined: 0, available: 30 } } },
  };
  const pageOf = (items: unknown[]) => ({ items, pagination: { totalItems: items.length, totalPages: 1, currentPage: 1, limit: 50, hasNextPage: false, hasPrevPage: false } });

  it('asks for the order’s godown and reads the earliest expiry and days left', async () => {
    answer(pageOf([{ ...ITEM, earliestExpiry: '2026-11-28', earliestDaysLeft: 5 }]));
    const r = await listItemStockPage({ page: 1, limit: 50, search: 'rice', godownId: 'gdn-chk' });
    expect(urlOf().searchParams.get('godownId')).toBe('gdn-chk');
    expect(toItemView(r.rows[0])).toMatchObject({ earliestExpiry: '2026-11-28', earliestDaysLeft: 5 });
  });

  it('no godown asked: none sent; no batch with free stock: null; an older service: not said (absent)', async () => {
    answer(pageOf([{ ...ITEM, earliestExpiry: null, earliestDaysLeft: null }, ITEM]));
    const r = await listItemStockPage({ page: 1, limit: 50, search: 'rice' });
    expect(urlOf().searchParams.has('godownId')).toBe(false);
    expect(toItemView(r.rows[0])).toMatchObject({ earliestExpiry: null, earliestDaysLeft: null });
    expect(toItemView(r.rows[1])).not.toHaveProperty('earliestDaysLeft');
  });
});
