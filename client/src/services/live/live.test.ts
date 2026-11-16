// Live mode's HTTP client and adapters, against a stubbed fetch (no server needed).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '../../store/auth';
import { useBook } from '../../store/book';
import { ApiError } from '../errors';
import { priceLevel, toItemView, toOrderView, withApiLevel } from './adapters';
import { http, listAll, onLiveWrite } from './http';

type Call = { url: string; init: RequestInit };
let calls: Call[];
let answers: (Response | (() => Response))[];

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const ok = (data: unknown, status = 200) => json(status, { success: true, data, timestamp: 'now' });
const fail = (status: number, code: string, message: string) => json(status, { success: false, error: { code, message, details: null } });
const headers = (c: Call) => c.init.headers as Record<string, string>;

beforeEach(() => {
  calls = [];
  answers = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const next = answers.shift();
    if (!next) throw new Error(`no answer queued for ${url}`);
    return typeof next === 'function' ? next() : next;
  });
  useAuth.setState({ token: 'tok-1', refreshToken: 'ref-1', user: null });
  useBook.setState({ company: 'FS' });
});

afterEach(() => {
  vi.unstubAllGlobals();
  useAuth.setState({ token: null, refreshToken: null, user: null });
});

describe('http', () => {
  it('sends the token and the open company, and unwraps the envelope', async () => {
    answers.push(ok({ id: 'o1' }));
    expect(await http.get('/orders/o1')).toEqual({ id: 'o1' });
    expect(calls[0].url).toBe('/api/orders/o1');
    expect(headers(calls[0]).Authorization).toBe('Bearer tok-1');
    expect(headers(calls[0])['X-Company-Id']).toBe('FS');
  });

  it('joins array query values and drops empty ones', async () => {
    answers.push(ok({ items: [] }));
    await http.get('/orders', { status: ['DRAFT', 'CREDIT_HOLD'], search: '', cursor: undefined });
    expect(calls[0].url).toBe('/api/orders?status=DRAFT%2CCREDIT_HOLD');
  });

  it("turns an error answer into the app's ApiError", async () => {
    answers.push(fail(409, 'COUNTER_ALREADY_CLOSED', "Today's counter is already closed"));
    const err = await http.post('/counter/handover', {}).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 409, code: 'COUNTER_ALREADY_CLOSED', message: "Today's counter is already closed" });
  });

  it('renews the access token once on a 401 and retries with the new one', async () => {
    answers.push(fail(401, 'Unauthorized', 'expired'), ok({ token: 'tok-2', refreshToken: 'ref-2' }, 201), ok({ fine: true }));
    expect(await http.get('/auth/me')).toEqual({ fine: true });
    expect(calls.map((c) => c.url)).toEqual(['/api/auth/me', '/api/auth/refresh', '/api/auth/me']);
    expect(JSON.parse(calls[1].init.body as string)).toEqual({ refreshToken: 'ref-1' });
    expect(headers(calls[1]).Authorization).toBeUndefined();
    expect(headers(calls[2]).Authorization).toBe('Bearer tok-2');
    expect(useAuth.getState()).toMatchObject({ token: 'tok-2', refreshToken: 'ref-2' });
  });

  it('signs out when the refresh is refused', async () => {
    answers.push(fail(401, 'Unauthorized', 'expired'), fail(401, 'Unauthorized', 'refresh token used'));
    await expect(http.get('/orders')).rejects.toBeInstanceOf(ApiError);
    expect(useAuth.getState().token).toBeNull();
  });

  it('shares one refresh between parallel 401s (a refresh token works once)', async () => {
    answers.push(fail(401, 'Unauthorized', 'expired'), fail(401, 'Unauthorized', 'expired'), ok({ token: 'tok-2', refreshToken: 'ref-2' }, 201), ok('a'), ok('b'));
    const [a, b] = await Promise.all([http.get('/a'), http.get('/b')]);
    expect([a, b].sort()).toEqual(['a', 'b']);
    expect(calls.filter((c) => c.url === '/api/auth/refresh')).toHaveLength(1);
  });

  it('tells listeners about writes, not reads', async () => {
    const seen = vi.fn();
    const off = onLiveWrite(seen);
    answers.push(ok({}), ok({}));
    await http.get('/orders');
    await http.post('/orders', {});
    off();
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it('reports a network failure as an ApiError', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(http.get('/orders')).rejects.toMatchObject({ code: 'NETWORK', status: 0 });
  });
});

describe('listAll', () => {
  it('follows keyset cursors to the end', async () => {
    answers.push(ok({ items: [1, 2], nextCursor: 'c2' }), ok({ items: [3], nextCursor: null }));
    expect(await listAll('/orders', { status: ['DRAFT'] })).toEqual([1, 2, 3]);
    expect(calls[0].url).toBe('/api/orders?status=DRAFT&limit=100');
    expect(calls[1].url).toBe('/api/orders?status=DRAFT&limit=100&cursor=c2');
  });

  it('pages by number where the route has no cursor', async () => {
    answers.push(ok({ items: ['a'], pagination: { hasNextPage: true } }), ok({ items: ['b'], pagination: { hasNextPage: false } }));
    expect(await listAll('/inventory/godowns')).toEqual(['a', 'b']);
    expect(calls[1].url).toBe('/api/inventory/godowns?limit=100&page=2');
  });
});

describe('adapters', () => {
  it("translates the API's price levels both ways", () => {
    expect(priceLevel('CASH_AND_CARRY')).toBe('Cash & Carry');
    expect(priceLevel('INSTITUTIONAL')).toBe('INSTITUTIONAL');
    expect(withApiLevel({ customerId: 'c', priceLevel: 'Cash & Carry' })).toEqual({ customerId: 'c', priceLevel: 'CASH_AND_CARRY' });
    expect(withApiLevel({ customerId: 'c' })).toEqual({ customerId: 'c' });
  });

  it('turns an API item into the item view (stock per godown, prices by level name)', () => {
    const view = toItemView({
      id: 'item-1',
      name: 'Milk',
      primaryUom: 'LTR',
      prices: { CASH_AND_CARRY: 259.2, RETAIL: 270 },
      stock: { totalPhysical: 20, totalAvailable: 18, godowns: { 'gdn-1': { godownId: 'gdn-1', name: 'Main', physical: 20, reserved: 2, quarantined: 0, available: 18 } } },
    });
    expect(view.prices).toEqual({ 'Cash & Carry': 259.2, Retail: 270 });
    expect(view.stock).toEqual([{ godownId: 'gdn-1', physical: 20, reserved: 2, quarantined: 0, available: 18 }]);
    expect(view.totalAvailable).toBe(18);
    expect(view.batches).toEqual([]);
  });

  it('nests the customer, lines and trip the screens read from a flat API order', () => {
    const o = toOrderView({
      id: 'o1',
      orderNo: 'ORD-1',
      customerId: 'cust-x',
      customerName: 'Sea Breeze Cafe',
      priceLevel: 'CASH_AND_CARRY',
      deliveryTripId: 't1',
      tripNumber: 'TRIP-9',
      vehicleReg: 'KL-07-AB-1234',
      items: [{ id: 'l1', itemId: 'item-1', itemName: 'Milk', sku: 'MILK', uom: 'LTR', godownId: 'gdn-1', requestedQty: 2, unitPrice: 50, gstRate: 5 }],
    });
    expect(o.customer.name).toBe('Sea Breeze Cafe');
    expect(o.priceLevel).toBe('Cash & Carry');
    expect(o.items[0].item.name).toBe('Milk');
    expect(o.items[0].godown.id).toBe('gdn-1');
    expect(o.trip?.tripNumber).toBe('TRIP-9');
    expect(o.vehicle?.regNumber).toBe('KL-07-AB-1234');
  });

  it('gives a list summary placeholder lines, so line counts stay right', () => {
    const o = toOrderView({ id: 'o2', customerId: 'c', customerName: 'C', itemCount: 3 });
    expect(o.items).toHaveLength(3);
  });
});
