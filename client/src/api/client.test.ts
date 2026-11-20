// The client against a fake fetch: the envelope, the book header, the refresh-and-retry path, and no token kept.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { setConfigForTests } from '../config';
import { configureClient, request } from './client';
import { ENDPOINTS, pathOf } from './endpoints';
import { ApiError } from './errors';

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
  configureClient({ activeCompany: () => 'FS', refresh, sessionEnded, companyRejected });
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
