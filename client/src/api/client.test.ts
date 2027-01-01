// The client against a fake fetch: the envelope, the book header, the refresh-and-retry path, and no token kept.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { setConfigForTests } from '../config';
import { configureClient, download, request } from './client';
import { ENDPOINTS, pathOf } from './endpoints';
import { ApiError, errorFromResponse } from './errors';

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

const ok = (data: unknown) => json(200, { success: true, data, timestamp: '2026-11-11T00:00:00Z' });
const refused = (status: number, code: string, message = 'Refused.') => json(status, { success: false, error: { code, message, details: null }, requestId: 'req-1' });

let fetchMock: ReturnType<typeof vi.fn>;
const refresh = vi.fn();
const sessionEnded = vi.fn();
const companyRejected = vi.fn();

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  refresh.mockReset();
  sessionEnded.mockReset();
  companyRejected.mockReset();
  configureClient({ activeCompany: () => 'FS', activeGodown: () => null, refresh, sessionEnded, companyRejected });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const headersOf = (call: number) => (fetchMock.mock.calls[call][1] as RequestInit).headers as Record<string, string>;

describe('request', () => {
  it('unwraps the envelope and keeps only the fields the schema names', async () => {
    fetchMock.mockResolvedValueOnce(ok({ expiresIn: 10800, token: 'eyJ.secret.token', refreshToken: 'rft_x' }));
    const data = await request(ENDPOINTS.auth.refresh, { body: {}, schema: z.object({ expiresIn: z.number() }) });
    expect(data).toEqual({ expiresIn: 10800 });
    expect(JSON.stringify(data)).not.toContain('secret');
  });

  it('sends cookies, the book, and the path under the API base', async () => {
    fetchMock.mockResolvedValueOnce(ok([]));
    await request(ENDPOINTS.customers.list, { query: { limit: 5, empty: '', none: undefined } });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/customers?limit=5');
    expect(init.credentials).toBe('include');
    expect(headersOf(0)['X-Company-Id']).toBe('FS');
    expect(headersOf(0).Authorization).toBeUndefined();
  });

  it('names the open godown, and never for the other book', async () => {
    configureClient({ activeGodown: () => 'gdn-1' });
    for (const opts of [{}, { company: 'CTL' }, { company: null }, { godown: 'gdn-2' }]) {
      fetchMock.mockResolvedValueOnce(ok([]));
      await request(ENDPOINTS.inventory.queue, opts);
    }
    expect([0, 1, 2, 3].map((call) => headersOf(call)['X-Godown-Id'])).toEqual(['gdn-1', undefined, undefined, 'gdn-2']);
  });

  it('names no godown on a company-level call, an order among them', async () => {
    configureClient({ activeGodown: () => 'gdn-1' });
    fetchMock.mockResolvedValueOnce(ok({}));
    await request(ENDPOINTS.orders.list, { body: {} });
    expect(headersOf(0)['X-Company-Id']).toBe('FS');
    expect(headersOf(0)['X-Godown-Id']).toBeUndefined();
  });

  // 15 Dec 2026: no-store on the call made Chromium ask (OPTIONS) before every call to the API's host, polls included
  it('leaves the browser cache to the answer, except for a file', async () => {
    fetchMock.mockResolvedValueOnce(ok([]));
    await request(ENDPOINTS.customers.list);
    fetchMock.mockResolvedValueOnce(new Response('a,b'));
    await download(ENDPOINTS.customers.list);
    expect(fetchMock.mock.calls.map(([, init]) => (init as RequestInit).cache)).toEqual([undefined, 'no-store']);
  });

  it('sends no book on the public auth routes', async () => {
    fetchMock.mockResolvedValueOnce(ok({ message: 'sent' }));
    await request(ENDPOINTS.auth.forgotPassword, { body: { identifier: 'x' } });
    expect(headersOf(0)['X-Company-Id']).toBeUndefined();
  });

  it('refreshes once after a 401 and repeats the call', async () => {
    fetchMock.mockResolvedValueOnce(refused(401, 'Unauthorized')).mockResolvedValueOnce(ok({ id: 1 }));
    refresh.mockResolvedValueOnce('ok');
    await expect(request(pathOf(ENDPOINTS.customers.detail, { id: '1' }))).resolves.toEqual({ id: 1 });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('ends the session when the refresh fails for good', async () => {
    fetchMock.mockResolvedValueOnce(refused(401, 'Unauthorized'));
    refresh.mockResolvedValueOnce('ended');
    await expect(request(pathOf(ENDPOINTS.customers.detail, { id: '1' }))).rejects.toBeInstanceOf(ApiError);
    expect(sessionEnded).toHaveBeenCalledTimes(1);
  });

  it('keeps the session when the refresh cannot reach the server', async () => {
    fetchMock.mockResolvedValueOnce(refused(401, 'Unauthorized'));
    refresh.mockResolvedValueOnce('offline');
    await expect(request(pathOf(ENDPOINTS.customers.detail, { id: '1' }))).rejects.toMatchObject({ status: 0, code: 'NETWORK' });
    expect(sessionEnded).not.toHaveBeenCalled();
  });

  it('never refreshes after a wrong password', async () => {
    fetchMock.mockResolvedValueOnce(refused(401, 'AUTH_INVALID_CREDENTIALS', 'The username or password is wrong.'));
    await expect(request(ENDPOINTS.auth.login, { body: {} })).rejects.toMatchObject({ code: 'AUTH_INVALID_CREDENTIALS', message: 'The username or password is wrong.', requestId: 'req-1' });
    expect(refresh).not.toHaveBeenCalled();
  });

  it('never refreshes when asked not to', async () => {
    fetchMock.mockResolvedValueOnce(refused(401, 'Unauthorized'));
    await expect(request(ENDPOINTS.auth.me, { noRefresh: true })).rejects.toMatchObject({ status: 401 });
    expect(refresh).not.toHaveBeenCalled();
  });

  it('resets the book the server refuses', async () => {
    fetchMock.mockResolvedValueOnce(refused(403, 'COMPANY_NOT_ALLOWED'));
    await expect(request(ENDPOINTS.customers.list)).rejects.toMatchObject({ code: 'COMPANY_NOT_ALLOWED' });
    expect(companyRejected).toHaveBeenCalledTimes(1);
  });

  it('reads how long to wait from details, else from Retry-After', async () => {
    fetchMock.mockResolvedValueOnce(json(429, { success: false, error: { code: 'AUTH_TOO_MANY_ATTEMPTS', message: 'Too many.', details: { retryAfterSeconds: 240 } } }));
    await expect(request(ENDPOINTS.auth.login, { body: {} })).rejects.toMatchObject({ retryAfterSeconds: 240 });
    fetchMock.mockResolvedValueOnce(new Response('busy', { status: 429, headers: { 'Retry-After': '30' } }));
    await expect(request(ENDPOINTS.customers.list)).rejects.toMatchObject({ status: 429, retryAfterSeconds: 30 });
  });

  it('turns a dropped connection into NETWORK', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const error = await request(ENDPOINTS.customers.list).catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 0, code: 'NETWORK' });
    expect((error as ApiError).isUnreachable).toBe(true);
  });

  it('refuses an answer of the wrong shape', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    fetchMock.mockResolvedValueOnce(ok({ expiresIn: 'soon' }));
    await expect(request(ENDPOINTS.auth.refresh, { body: {}, schema: z.object({ expiresIn: z.number() }) })).rejects.toMatchObject({ code: 'BAD_RESPONSE' });
  });
});

// O32 (13 Dec 2026): a read cancelled after its headers came (the screen was left while the body was on its way) was handed
// on as a null answer, logged as "Expected object, received null" and thrown as BAD_RESPONSE; a call with no schema got null.
describe('reading the answer', () => {
  /** A successful answer whose body fails part-way with `reason`: what fetch gives when the read is cut short. */
  const cutShort = (reason: unknown, status = 200) =>
    new Response(
      new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(new TextEncoder().encode('{"success":true,"data":{"ite'));
          c.error(reason);
        },
      }),
      { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } },
    );
  const Page = z.object({ items: z.array(z.unknown()), pagination: z.object({ totalItems: z.number() }) });
  const quietConsole = () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    logged.mockClear();
    return logged;
  };
  afterEach(() => vi.restoreAllMocks());

  it('a read cancelled while its answer is read is ABORTED, never a wrong shape, and logs nothing', async () => {
    const logged = quietConsole();
    fetchMock.mockResolvedValueOnce(cutShort(new DOMException('This operation was aborted', 'AbortError')));
    const error = await request(ENDPOINTS.inventory.batches, { query: { estimated: true, limit: 1 }, schema: Page }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 0, code: 'ABORTED' });
    // Not an outage: never retried, no "can't reach the server"
    expect((error as ApiError).isUnreachable).toBe(false);
    expect(logged).not.toHaveBeenCalled();
  });

  it('a read with no schema is ABORTED too, never resolved as null', async () => {
    fetchMock.mockResolvedValueOnce(cutShort(new DOMException('This operation was aborted', 'AbortError')));
    await expect(request(ENDPOINTS.inventory.batches, { query: { estimated: true, limit: 1 } })).rejects.toMatchObject({ status: 0, code: 'ABORTED' });
  });

  it('a read cancelled with a reason of its own (the signal says so) is ABORTED', async () => {
    const logged = quietConsole();
    const ac = new AbortController();
    const reason = new Error('left the screen');
    fetchMock.mockImplementationOnce(async () => {
      ac.abort(reason);
      return cutShort(reason);
    });
    await expect(request(ENDPOINTS.inventory.batches, { query: { estimated: true, limit: 1 }, signal: ac.signal, schema: Page })).rejects.toMatchObject({ status: 0, code: 'ABORTED' });
    expect(logged).not.toHaveBeenCalled();
  });

  it('a successful answer cut off by the connection is NETWORK (retried as an outage), never a wrong shape', async () => {
    const logged = quietConsole();
    fetchMock.mockResolvedValueOnce(cutShort(new TypeError('network error')));
    const error = await request(ENDPOINTS.inventory.batches, { query: { estimated: true, limit: 1 }, schema: Page }).catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 0, code: 'NETWORK' });
    expect((error as ApiError).isUnreachable).toBe(true);
    expect(logged).not.toHaveBeenCalled();
  });

  it('a refusal whose body cannot be read keeps its own status', async () => {
    fetchMock.mockResolvedValueOnce(cutShort(new TypeError('network error'), 503));
    await expect(request(ENDPOINTS.inventory.batches, { query: { limit: 1 } })).rejects.toMatchObject({ status: 503, code: 'HTTP_503' });
    fetchMock.mockResolvedValueOnce(cutShort(new TypeError('network error'), 404));
    await expect(request(ENDPOINTS.inventory.batches, { query: { limit: 1 } })).rejects.toMatchObject({ status: 404, code: 'HTTP_404' });
  });

  it('a successful answer that is not JSON stays BAD_RESPONSE', async () => {
    const logged = quietConsole();
    fetchMock.mockResolvedValueOnce(new Response('{"success":tru', { status: 200, headers: { 'Content-Type': 'application/json' } }));
    await expect(request(ENDPOINTS.inventory.batches, { query: { limit: 1 }, schema: Page })).rejects.toMatchObject({ status: 200, code: 'BAD_RESPONSE' });
    expect(logged).toHaveBeenCalledTimes(1);
  });

  it('a well-formed empty page (what staging answers for both books) passes', async () => {
    fetchMock.mockResolvedValueOnce(ok({ items: [], pagination: { totalItems: 0, totalPages: 1, currentPage: 1, limit: 1, hasNextPage: false, hasPrevPage: false, totalCapped: false }, nextCursor: null }));
    await expect(request(ENDPOINTS.inventory.batches, { query: { estimated: true, limit: 1 }, schema: Page })).resolves.toEqual({ items: [], pagination: { totalItems: 0 } });
  });
});

describe('a "not found" answer', () => {
  const said = (message: string) => errorFromResponse(404, { success: false, error: { code: 'TRIP_NOT_FOUND', message, details: null } }, new Headers()).message;

  it('never shows the long id', () => {
    const id = '01a2b269-31d9-7e52-beaa-04ee425734a3';
    expect(said(`Trip ${id} does not exist`)).toBe("This trip could not be found. It may have been removed, or be another company's.");
    expect(said(`e-Way Bill ${id} not found`)).toBe("This e-Way Bill could not be found. It may have been removed, or be another company's.");
    expect(said(`Godown ${id} not found in FS`)).toContain('This godown could not be found.');
  });

  it("keeps the service's own sentence otherwise", () => {
    for (const s of ['No such photo', 'Item CTL-101 not found', 'TRIP-2026-0003 is assigned to another driver.']) expect(said(s)).toBe(s);
  });
});
