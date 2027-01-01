// The crew calls without a server: staff names, who may take a duty, handovers, claims, the crew board and a person's own
// cash send what auth-staff-service and customer-receivables-service take, and read their answers as staging sent them
// (traces of 11 and 12 Nov 2026).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { configureClient } from './client';
import { getMyCash } from './receivables';
import { crewApi } from './staff';

let fetchMock: ReturnType<typeof vi.fn>;
const JSON_TYPE = { 'Content-Type': 'application/json' };
const init = (call = 0) => fetchMock.mock.calls[call][1] as RequestInit;
const sent = (call = 0) => JSON.parse(init(call).body as string);
const urlOf = (call = 0) => new URL(fetchMock.mock.calls[call][0] as string, 'http://localhost');
const answer = (data: unknown) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data, timestamp: '' }), { status: 200, headers: JSON_TYPE }));

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'CTL' });
});
afterEach(() => vi.unstubAllGlobals());

const page = (hasNextPage: boolean, n = 1) => ({ page: n, limit: 100, totalItems: 2, totalPages: 2, hasNextPage, hasPrevPage: n > 1 });
const staff = (id: string, isActive = true) => ({
  id,
  username: `${id}.code`,
  fullName: 'Divya R (Counter & Purchase)',
  isActive,
  role: { id: 'r1', code: 'BILLING', name: 'Billing Counter Operator', isCustom: false },
  roles: ['BILLING', 'PURCHASE'],
  companies: ['CTL', 'FS'],
  phone: '9800000000',
});
const handover = {
  id: 'h1',
  companyId: 'CTL',
  kind: 'ORDER_BILLING',
  orderId: 'o1',
  tripId: null,
  fromUserId: 'usr-anjali',
  toUserId: 'usr-divya',
  reason: 'Going off shift',
  status: 'PENDING',
  requestedAt: '2026-11-12T11:43:23.038Z',
  decidedBy: null,
  decidedAt: null,
  decisionNote: null,
  doc: 'ORD-2026-0070',
  from: 'Anjali M',
  to: 'Divya R',
  label: 'Billing',
};

describe('staff names and who may take a duty', () => {
  it('asks for the duty by its kind, every page, in the open book', async () => {
    answer({ items: [staff('usr-divya')], pagination: page(true), nextCursor: 'c2' });
    answer({ items: [staff('usr-biju')], pagination: page(false, 2), nextCursor: null });
    const rows = await crewApi.receivers('PICK');
    expect(rows.map((r) => r.id)).toEqual(['usr-divya', 'usr-biju']);
    const u = urlOf();
    expect(u.pathname).toBe('/api/staff/users');
    expect(u.searchParams.get('eligibleFor')).toBe('PICK');
    expect(u.searchParams.get('limit')).toBe('100');
    expect(urlOf(1).searchParams.get('cursor')).toBe('c2');
    expect(init().headers).toMatchObject({ 'X-Company-Id': 'CTL' });
  });
});

describe('handovers and claims', () => {
  it('sends a request with the order, the colleague and the reason', async () => {
    answer(handover);
    const r = await crewApi.createHandover({ kind: 'ORDER_BILLING', orderId: 'o1', toUserId: 'usr-divya', reason: 'Going off shift' });
    expect(urlOf().pathname).toBe('/api/staff/handovers');
    expect(init().method).toBe('POST');
    expect(sent()).toEqual({ kind: 'ORDER_BILLING', orderId: 'o1', toUserId: 'usr-divya', reason: 'Going off shift' });
    expect(r).toMatchObject({ to: 'Divya R', doc: 'ORD-2026-0070', label: 'Billing' });
  });

  it('accepts with no body, and declines or forces with a note only when there is one', async () => {
    answer({ ...handover, status: 'ACCEPTED' });
    await crewApi.acceptHandover('h1');
    expect(urlOf(0).pathname).toBe('/api/staff/handovers/h1/accept');
    expect(init(0).method).toBe('POST');
    expect(init(0).body).toBeUndefined();
    answer({ ...handover, status: 'DECLINED', decisionNote: 'On leave' });
    await crewApi.declineHandover('h1', '  On leave ');
    expect(urlOf(1).pathname).toBe('/api/staff/handovers/h1/decline');
    expect(sent(1)).toEqual({ note: 'On leave' });
    answer({ ...handover, status: 'FORCED' });
    await crewApi.forceHandover('h1', '   ');
    expect(urlOf(2).pathname).toBe('/api/staff/handovers/h1/force');
    expect(sent(2)).toEqual({});
  });

  it('reads the pending request on a document, and the person own ones by direction', async () => {
    answer({ items: [handover], pagination: page(false), nextCursor: null });
    const list = await crewApi.handovers({ status: 'PENDING', kind: 'ORDER_BILLING', orderId: 'o1', limit: 100 });
    expect(urlOf(0).searchParams.get('status')).toBe('PENDING');
    expect(urlOf(0).searchParams.get('orderId')).toBe('o1');
    expect(list.items[0]).toMatchObject({ id: 'h1', status: 'PENDING', tripId: null });
    answer({ items: [{ ...handover, direction: 'INCOMING' }], pagination: page(false), nextCursor: null });
    const mine = await crewApi.myHandovers({ limit: 100 });
    expect(urlOf(1).pathname).toBe('/api/staff/handovers/my');
    expect(mine.items[0].direction).toBe('INCOMING');
  });

  it('claims a pick by the order id', async () => {
    answer({ kind: 'PICK', id: 'o1', holder: 'usr-manoj' });
    const r = await crewApi.claim('PICK', 'o1');
    expect(urlOf().pathname).toBe('/api/staff/duty/claim');
    expect(sent()).toEqual({ kind: 'PICK', id: 'o1' });
    expect(r.holder).toBe('usr-manoj');
  });
});

describe('the crew board and my cash', () => {
  it('reads the board with an order that names no wanted-by date: its line count, no lines (0.2.0 A5)', async () => {
    const order = { id: 'o1', orderNo: 'ORD-2026-0002', invoiceNo: null, stage: 'WAITING_PICK', customer: 'Hotel Royal Suites', area: 'Statue', phone: '+91 98470 22334', itemCount: 1, pickChanged: false, urgent: false, wantedBy: null, counterPickup: false, returned: false, picker: null, trip: null };
    answer({ date: '2026-11-12', stages: [{ key: 'WAITING_PICK', label: 'Waiting for pick', orders: [order], trips: [] }] });
    const board = await crewApi.crewBoard();
    expect(urlOf().pathname).toBe('/api/staff/crew-board');
    expect(board.stages[0].orders[0]).toMatchObject({ orderNo: 'ORD-2026-0002', wantedBy: null, itemCount: 1, pickChanged: false });
    expect(board.stages[0].orders[0]).not.toHaveProperty('lines');
  });

  it("reads one order's lines from their own route, by the order's id", async () => {
    const line = { id: 'oi-003', code: null, name: 'Sunflower Oil 15L Tin', qty: 4, orderedQty: 5, uom: 'Nos', precision: 0, godown: 'Main' };
    answer({ orderId: 'o1', items: [line], truncated: false });
    const lines = await crewApi.crewBoardOrderLines('o1');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(urlOf().pathname).toBe('/api/staff/crew-board/orders/o1/lines');
    expect(lines.items).toEqual([line]);
    expect(lines.truncated).toBe(false);
  });

  it('reads my cash', async () => {
    answer({ userId: 'usr-rajesh', toReceive: [], onRoad: [], holding: [], trips: 0, unhandedAmount: 126, driverTrips: [], receiptCount: 1, receipts: ['r1'] });
    const cash = await getMyCash();
    expect(urlOf().pathname).toBe('/api/counter/my-cash');
    expect(cash).toMatchObject({ toReceive: [], unhandedAmount: 126, driverTrips: [] });
    expect(cash.holding).toEqual([]);
  });
});
