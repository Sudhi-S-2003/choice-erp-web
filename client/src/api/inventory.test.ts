// The godown desk's live layer without a server: the bodies the inventory service takes (it refuses unknown fields), the
// outbox's request key reaching the API, a picking card read as an order, and what a scanner sends.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { matchesScan, scannable } from '../lib/scan';
import { configureClient } from './client';
import type { ApiPickTask } from './inventory';
import { allows } from '../auth/can';
import { ROUTES } from '../auth/routes.generated';
import { getTransferVehicles } from './inventory';
import { liveOutboxOps } from './inventoryLive';
import { pickTaskToOrderView, toAlerts, toCountSheet, toTransferVehicle } from './inventoryViews';

let fetchMock: ReturnType<typeof vi.fn>;
const sent = (call = 0) => JSON.parse((fetchMock.mock.calls[call][1] as RequestInit).body as string);
const urlOf = (call = 0) => new URL(fetchMock.mock.calls[call][0] as string, 'http://localhost');
const refuse = () => fetchMock.mockResolvedValueOnce(new Response('{}', { status: 400 }));

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'CTL' });
});
afterEach(() => vi.unstubAllGlobals());

const ctx = { requestKey: 'obx-abc123' };

describe('the outbox’s live calls', () => {
  it('verify names pick lines, sends a reason only on a flagged line, and passes the scan', async () => {
    refuse();
    await liveOutboxOps
      .verifyOrder(ctx, 'ord-1', {
        verificationResults: [
          { orderItemId: 'pl-1', verifiedQty: 5, isDiscrepancy: false, reason: 'DAMAGED', notes: 'ignored', scannedBarcode: '8901234510035' },
          { orderItemId: 'pl-2', verifiedQty: 2, isDiscrepancy: true, reason: 'SHORTAGE', notes: '  two short  ' },
        ],
      }, 'usr-manoj')
      .catch(() => undefined);
    expect(urlOf().pathname).toBe('/api/inventory/orders/ord-1/verify');
    expect(sent()).toEqual({
      verificationResults: [
        { lineId: 'pl-1', verifiedQty: 5, isDiscrepancy: false, scannedBarcode: '8901234510035' },
        { lineId: 'pl-2', verifiedQty: 2, isDiscrepancy: true, reason: 'SHORTAGE', notes: 'two short' },
      ],
    });
  });

  it('an answer that another godown is still to check its share is no error, and names it', async () => {
    const answer = { orderId: 'ord-1', orderNo: 'ORD-1', status: 'PENDING', waitingFor: ['World Market'], quarantinedQty: 0, shortageQty: 0, releasedQty: 0, notification: '' };
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data: answer, timestamp: '' }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    const r = await liveOutboxOps.verifyOrder(ctx, 'ord-1', { verificationResults: [{ orderItemId: 'pl-1', verifiedQty: 5, isDiscrepancy: false }] }, 'usr-manoj');
    expect(r.waitingFor).toEqual(['World Market']);
  });

  it('a part of a count is saved by batch under its own key; the submit has no body', async () => {
    const part = { sourceRequestId: 'cl-1', countedLines: [{ batchId: 'bat-1', countedQty: 12 }, { batchId: 'bat-2', countedQty: 0 }] };
    refuse();
    await liveOutboxOps.saveCountLines(ctx, 'cnt-1', part, 'usr-manoj').catch(() => undefined);
    expect(urlOf().pathname).toBe('/api/inventory/stocktake/counts/cnt-1/lines');
    expect(sent()).toEqual(part);
    refuse();
    await liveOutboxOps.submitCount(ctx, 'cnt-1', 'usr-manoj').catch(() => undefined);
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toContain('/inventory/stocktake/counts/cnt-1/submit');
    expect(init.method).toBe('POST');
    expect(init.body).toBeUndefined();
  });

  it('work that waited goes to the godown it was done in, whichever is open now', async () => {
    configureClient({ activeCompany: () => 'CTL', activeGodown: () => 'gdn-wm' });
    const part = { sourceRequestId: 'cl-1', countedLines: [{ batchId: 'bat-1', countedQty: 12 }] };
    const godownOf = (call: number) => ((fetchMock.mock.calls[call][1] as RequestInit).headers as Record<string, string>)['X-Godown-Id'];
    refuse();
    await liveOutboxOps.saveCountLines({ ...ctx, godown: 'gdn-chk' }, 'cnt-1', part, 'usr-manoj').catch(() => undefined);
    refuse();
    await liveOutboxOps.saveCountLines(ctx, 'cnt-1', part, 'usr-manoj').catch(() => undefined);
    expect([godownOf(0), godownOf(1)]).toEqual(['gdn-chk', 'gdn-wm']);
  });

  it('a stock document and a return carry the outbox item’s key, so a replay is not a duplicate', async () => {
    refuse();
    await liveOutboxOps.raiseStockDoc(ctx, { kind: 'WRITE_OFF', reason: 'DAMAGED', lines: [{ batchId: 'bat-1', qty: 2 }] }, 'usr-manoj').catch(() => undefined);
    expect(urlOf().pathname).toBe('/api/stock-docs');
    expect(sent().sourceRequestId).toBe('obx-abc123');
    refuse();
    await liveOutboxOps.inspectReturn(ctx, 'ret-1', { lines: [{ lineId: 'l1', goodQty: 1, damagedQty: 0, notReceivedQty: 0, godownId: 'gdn-chk', batchId: 'bat-1' }] }, 'usr-manoj').catch(() => undefined);
    expect(urlOf(1).pathname).toBe('/api/inventory/returns/ret-1/inspect');
    expect(sent(1).sourceRequestId).toBe('obx-abc123');
  });

  it('a recheck goes to the order service', async () => {
    refuse();
    await liveOutboxOps.requestRecheck(ctx, 'ord-1', 'Carton count looks wrong', 'usr-manoj').catch(() => undefined);
    expect(urlOf().pathname).toBe('/api/orders/ord-1/recheck');
    expect(sent()).toEqual({ reason: 'Carton count looks wrong' });
  });
});

describe('the godown’s screens read live answers', () => {
  const card: ApiPickTask = {
    id: 'task-1', orderId: 'ord-1', orderNo: 'ORD-2026-0090', customerId: 'cust-002', customerName: 'ABC Food Services', customerArea: 'Kazhakkoottam',
    priority: 'URGENT', deliveryRequired: true, wantedBy: '2026-11-17', dueToday: false, status: 'PENDING', billingAgentId: 'usr-anjali', billingAgentName: 'Anjali',
    claimedBy: 'usr-manoj', claimedAt: '2026-11-16T05:00:00Z', godowns: [{ godownId: 'gdn-chk', godownName: 'Main (Chackai)', linesToPick: 2, done: false, claimedBy: 'usr-manoj', verifiedBy: null, verifiedAt: null }], recheckReason: null, recheckBy: null, verifiedBy: null, verifiedAt: null, discrepancyNote: null,
    linesToPick: 2, createdAt: '2026-11-16T04:00:00Z', updatedAt: '2026-11-16T05:00:00Z',
    items: [
      { lineId: 'pl-1', orderItemId: 'oi-1', itemId: 'item-mcc9mm', sku: 'MCC-9MM', barcode: '8901234510035', itemName: 'MCCAIN 9MM', uom: 'Kg', uomPrecision: 3, batchId: 'bat-1', batchNumber: 'MC-881', expiryDate: '2027-10-31', daysToExpiry: 349, godownId: 'gdn-chk', godownName: 'Main (Chackai)', binCode: 'CHK-FZ-02', zone: 'FROZEN', requestedQty: 3, reservedQty: 3, verifiedQty: null, isDiscrepancy: false, reason: null, notes: null },
      { lineId: 'pl-2', orderItemId: 'oi-1', itemId: 'item-mcc9mm', sku: 'MCC-9MM', barcode: '8901234510035', itemName: 'MCCAIN 9MM', uom: 'Kg', uomPrecision: 3, batchId: 'bat-2', batchNumber: 'MC-882', expiryDate: '2027-11-30', daysToExpiry: 379, godownId: 'gdn-chk', godownName: 'Main (Chackai)', binCode: null, zone: null, requestedQty: 2, reservedQty: 2, verifiedQty: null, isDiscrepancy: false, reason: null, notes: null },
    ],
  };

  it('a picking card is an order whose lines are its reserved batches', () => {
    const o = pickTaskToOrderView(card);
    expect(o.id).toBe('ord-1');
    expect(o.status).toBe('PENDING_INVENTORY');
    expect(o.items.map((l) => l.id)).toEqual(['pl-1', 'pl-2']);
    expect(o.items[0].batch?.batchNumber).toBe('MC-881');
    expect(o.pickerId).toBe('usr-manoj');
    expect(o.shares).toEqual([{ godownId: 'gdn-chk', name: 'Chackai', linesToPick: 2, done: false, person: null, checkedAt: null }]);
    expect(o.items[0].binCode).toBe('CHK-FZ-02');
    expect(o.customer.area).toBe('Kazhakkoottam');
  });

  it('a count sheet’s lines are keyed by batch', () => {
    const s = toCountSheet({
      id: 'cnt-1', countNo: 'SC-00004/26-27', scheduleId: 'sch-1', name: 'Oils', scope: 'GROUP', scopeText: 'Oils at Main (Chackai)', godown: { id: 'gdn-chk', code: 'MAIN', name: 'Main (Chackai)' },
      dueDate: '2026-11-16', status: 'OPEN', assignedTo: 'usr-manoj', assigneeName: 'Manoj', startedAt: '2026-11-16T05:00:00Z', submittedBy: null, submittedAt: null, blind: true, lineCount: 1, countedLines: 0,
      pagination: { totalItems: 1, limit: 50, totalCapped: false }, nextCursor: null,
      lines: [{ id: 'cl-1', lineNo: 1, batchId: 'bat-1', batchNumber: 'MC-881', expiryDate: '2027-10-31', binCode: null, itemId: 'i1', sku: 'S1', itemName: 'Oil', uom: 'Ltr', uomPrecision: 0, countedQty: null }],
    });
    expect(s.godown).toBe('Main (Chackai)');
    expect(s.scope).toBe('Oils at Main (Chackai)');
    expect(s.lines[0]).toMatchObject({ id: 'bat-1', precision: 0 });
  });
});

describe('the transfer form’s vehicles', () => {
  it('the godown (inventory:transfer) may ask GET /fleet/transfer-vehicles, but not the fleet lists', () => {
    const manoj = new Set(['inventory:transfer', 'inventory:stock_read']);
    expect(allows(manoj, ROUTES['GET /fleet/transfer-vehicles'].anyOf)).toBe(true);
    expect(allows(manoj, ROUTES['GET /fleet/vehicles'].anyOf)).toBe(false);
    expect(allows(manoj, ROUTES['GET /dispatch/fleet'].anyOf)).toBe(false);
  });

  it('reads the route and greys a vehicle on a trip, on another transfer or under maintenance', async () => {
    const vehicle = { model: 'Tata Ace', currentYardId: 'yrd-chk', yardName: 'Chackai Yard', onTrip: null, onTransfer: null };
    const data = {
      vehicles: [
        { ...vehicle, id: 'v1', regNumber: 'KL-01-AB-1234', status: 'AVAILABLE' },
        { ...vehicle, id: 'v2', regNumber: 'KL-01-CD-5678', status: 'ON_TRIP', currentYardId: null, yardName: null, onTrip: 'TRIP-2026-0007' },
        { ...vehicle, id: 'v3', regNumber: 'KL-01-EF-9012', status: 'AVAILABLE', onTransfer: 'DC-2026-0003' },
        { ...vehicle, id: 'v4', regNumber: 'KL-01-GH-3456', status: 'MAINTENANCE' },
      ],
    };
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data, timestamp: '' }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    const { vehicles } = await getTransferVehicles();
    expect(urlOf().pathname).toBe('/api/fleet/transfer-vehicles');
    const views = vehicles.map(toTransferVehicle);
    expect(views[0]).toEqual({ id: 'v1', regNumber: 'KL-01-AB-1234', model: 'Tata Ace', currentYardId: 'yrd-chk', yardName: 'Chackai Yard', busy: '' });
    expect(views[1]).toMatchObject({ currentYardId: null, yardName: null, busy: 'on TRIP-2026-0007' });
    expect(views.slice(2).map((v) => v.busy)).toEqual(['on DC-2026-0003', 'under maintenance']);
  });
});

describe('scanning', () => {
  it('reads a GS1 carton code as its EAN, and tidies typed codes', () => {
    expect(scannable('(01)08901234510035')).toBe('8901234510035');
    expect(scannable('0108901234510035')).toBe('8901234510035');
    expect(scannable(' mcc-9mm ')).toBe('MCC-9MM');
  });

  it('matches a line by its carton barcode or SKU', () => {
    const line = { item: { sku: 'MCC-9MM' }, barcode: '8901234510035' };
    expect(matchesScan(line, '8901234510035')).toBe(true);
    expect(matchesScan(line, 'MCC-9MM')).toBe(true);
    expect(matchesScan(line, 'WCC')).toBe(false);
  });
});

describe('stock alerts', () => {
  it('read as the alerts screen lists them: low stock and expiring batches, each with its unit precision', () => {
    const a = toAlerts({
      nearExpiryWindowDays: 30,
      count: 9,
      lowStock: {
        items: [{ itemId: 'i1', sku: 'S1', name: 'Oil', uom: 'Ltr', uomPrecision: 0, currentStock: 5, available: 4, reorderLevel: 10, shortfall: 6, onOrder: 0, byGodown: [{ godownId: 'gdn-chk', godown: 'Main', available: 4 }] }],
        pagination: { totalItems: 1, limit: 100 },
        nextCursor: null,
      },
      nearExpiry: {
        items: [{ batchId: 'b1', batchNumber: 'MC-1', itemId: 'i2', sku: 'S2', itemName: 'Fries', uom: 'Kg', uomPrecision: 3, godownId: 'gdn-chk', godownName: 'Main', binCode: null, expiryDate: '2026-11-20', daysRemaining: 4, expired: false, onShelf: 10, physical: 10, reserved: 2, quarantined: 0, available: 8 }],
        pagination: { totalItems: 1, limit: 100 },
        nextCursor: null,
      },
    });
    expect(a.count).toBe(2);
    expect(a.lowStock[0]).toMatchObject({ precision: 0, shortfall: 6, byGodown: [{ godownId: 'gdn-chk' }] });
    expect(a.expiring[0]).toMatchObject({ name: 'Fries', godown: 'Main', daysLeft: 4, precision: 3, valueAtCost: 0 });
    expect(a.expiring.filter((x) => x.godownId === 'gdn-chk')).toHaveLength(1);
  });
});
