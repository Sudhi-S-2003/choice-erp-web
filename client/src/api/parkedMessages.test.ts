// Parked messages (0.2.0 piece 9d, M1): what the calls send to each service and how the answers read. The 11 services serve
// the same shared controller (parked-events.controller.ts) under their own prefix, so the service chosen is the path's prefix.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { DESK_ACCESS } from '../auth/deskAccess';
import { ROUTES } from '../auth/routes.generated';
import { PARKED_SERVICES } from '../domain/parkedMessages';
import { parkedRoutes } from '../hooks/useParkedMessages';
import { configureClient } from './client';
import { dismissParked, getParked, listParked, parkedQuery, replayParked } from './parkedMessages';

let fetchMock: ReturnType<typeof vi.fn>;
const urlOf = (call = 0) => new URL(fetchMock.mock.calls[call][0] as string, 'http://localhost');
const initOf = (call = 0) => fetchMock.mock.calls[call][1] as RequestInit;
const answer = (data: unknown) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'CTL' });
});
afterEach(() => vi.unstubAllGlobals());

const ROW = {
  id: '0193a1b2-0000-7000-8000-000000000001',
  groupId: 'notification-email-service-order-lifecycle-events',
  topic: 'order-lifecycle-events',
  partition: 2,
  kafkaOffset: '18446744073709',
  key: 'ord-1',
  headers: { 'x-company-id': 'CTL' },
  payload: '{"type":"ORDER_CONFIRMED","orderId":"ord-1"}',
  kind: 'REFUSED',
  errorCode: 'INVOICE_DATE_MISSING',
  error: 'The invoice has no date',
  attempts: 1,
  status: 'PARKED',
  parkedAt: '2026-12-02T05:30:00.000Z',
  resolvedAt: null,
  resolvedBy: null,
  note: null,
};

describe('the list', () => {
  it('sends exactly the controller keys: status, topic, cursor and limit (at most 100)', () => {
    expect(parkedQuery({ status: 'PARKED', limit: 25 })).toEqual({ status: 'PARKED', topic: undefined, cursor: undefined, limit: 25 });
    expect(parkedQuery({ status: 'DISMISSED', topic: '  order-lifecycle-events ', cursor: 'abc', limit: 500 })).toEqual({ status: 'DISMISSED', topic: 'order-lifecycle-events', cursor: 'abc', limit: 100 });
    expect(parkedQuery({ status: 'PARKED', topic: '   ', limit: 0 }).topic).toBeUndefined();
    expect(parkedQuery({ status: 'PARKED', topic: 'x'.repeat(300), limit: 25 }).topic).toHaveLength(200);
  });

  it('reads a page with its next cursor, the offset as text', async () => {
    answer({ items: [{ ...ROW, kafkaOffset: 42 }], nextCursor: 'MjAyNi0xMi0wMlQwNTozMDowMC4wMDBafDE' });
    const page = await listParked('notifications', { status: 'PARKED', topic: 'order-lifecycle-events', limit: 25 });
    expect(urlOf().pathname).toBe('/api/notifications/failed-events');
    expect(Object.fromEntries(urlOf().searchParams)).toEqual({ status: 'PARKED', topic: 'order-lifecycle-events', limit: '25' });
    expect(page.items[0].kafkaOffset).toBe('42');
    expect(page.items[0].headers).toEqual({ 'x-company-id': 'CTL' });
    expect(page.nextCursor).toBe('MjAyNi0xMi0wMlQwNTozMDowMC4wMDBafDE');
  });

  it('reads the last page (no next cursor) and a message with no body, key or headers', async () => {
    answer({ items: [{ ...ROW, payload: null, key: null, headers: {}, status: 'REPLAYED', resolvedAt: '2026-12-02T06:00:00.000Z', resolvedBy: 'usr-1', note: 'Date fixed' }], nextCursor: null });
    const page = await listParked('orders', { status: 'REPLAYED', limit: 10 });
    expect(page.nextCursor).toBeNull();
    expect(page.items[0]).toMatchObject({ payload: null, key: null, status: 'REPLAYED', note: 'Date fixed' });
  });
});

describe('one message', () => {
  it('reads the row from the chosen service', async () => {
    answer(ROW);
    const m = await getParked('tally', ROW.id);
    expect(urlOf().pathname).toBe(`/api/tally/failed-events/${ROW.id}`);
    expect(m).toMatchObject({ topic: 'order-lifecycle-events', kind: 'REFUSED', errorCode: 'INVOICE_DATE_MISSING', attempts: 1 });
  });
});

describe('replay and dismiss', () => {
  it('replays with a POST to the service of the message', async () => {
    answer({ id: ROW.id, status: 'REPLAYED' });
    await expect(replayParked('inventory', ROW.id)).resolves.toEqual({ id: ROW.id, status: 'REPLAYED' });
    expect(urlOf().pathname).toBe(`/api/inventory/failed-events/${ROW.id}/replay`);
    expect(initOf().method).toBe('POST');
  });

  it('a dismissal needs a reason: blank or shorter than 3 letters is refused here, and nothing is sent', async () => {
    await expect(dismissParked('orders', ROW.id, '')).rejects.toThrow('Say why');
    await expect(dismissParked('orders', ROW.id, '  ab  ')).rejects.toThrow('Say why');
    await expect(dismissParked('orders', ROW.id, 'x'.repeat(501))).rejects.toThrow('Say why');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends the reason, trimmed', async () => {
    answer({ id: ROW.id, status: 'DISMISSED' });
    await dismissParked('payables', ROW.id, '  A test message, not to be applied ');
    expect(urlOf().pathname).toBe(`/api/payables/failed-events/${ROW.id}/dismiss`);
    expect(JSON.parse(String(initOf().body))).toEqual({ reason: 'A test message, not to be applied' });
  });
});

describe('the service picker drives the path prefix', () => {
  it.each(PARKED_SERVICES)('%s: the list, the message, replay and dismiss are its own routes', async (service) => {
    const r = parkedRoutes(service);
    expect(r).toEqual({
      list: `GET /${service}/failed-events`,
      one: `GET /${service}/failed-events/:id`,
      replay: `POST /${service}/failed-events/:id/replay`,
      dismiss: `POST /${service}/failed-events/:id/dismiss`,
    });
    // Each is a real route, with the shared controller's permissions
    expect(ROUTES[r.list].anyOf).toEqual(['admin:settings:manage', 'admin:settings:view']);
    expect(ROUTES[r.one].anyOf).toEqual(['admin:settings:manage', 'admin:settings:view']);
    expect(ROUTES[r.replay].anyOf).toEqual(['admin:settings:manage']);
    expect(ROUTES[r.dismiss].anyOf).toEqual(['admin:settings:manage']);
    answer({ items: [], nextCursor: null });
    await listParked(service, { status: 'PARKED', limit: 25 });
    expect(urlOf().pathname).toBe(`/api/${service}/failed-events`);
  });

  it('the access entries are exactly those permissions, so one check stands for every service', () => {
    expect([...DESK_ACCESS.parkedMessagesView].sort()).toEqual(['admin:settings:manage', 'admin:settings:view']);
    expect([...DESK_ACCESS.parkedMessagesManage]).toEqual(['admin:settings:manage']);
  });
});
