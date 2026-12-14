// The collection owners' reads (0.2.0 9d): one page or one search from the server, with the filters it takes, never every page.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { configureClient } from './client';
import { listOwnerPage } from './owners';

let fetchMock: ReturnType<typeof vi.fn>;
const JSON_TYPE = { 'Content-Type': 'application/json' };
const urlOf = (call = 0) => new URL(fetchMock.mock.calls[call][0] as string, 'http://localhost');
const queryOf = (call = 0) => Object.fromEntries(urlOf(call).searchParams);
const page = (more: boolean) => ({
  items: [],
  pagination: { totalItems: more ? 200 : 0, totalPages: more ? 2 : 1, currentPage: 1, limit: 100, hasNextPage: more, hasPrevPage: false },
  unassigned: { customerCount: 0, totals: { outstanding: 0, overdue: 0, customers: 0, buckets: [0, 0, 0, 0, 0] } },
});
const answer = (data: unknown) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data, timestamp: '' }), { status: 200, headers: JSON_TYPE }));

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'CTL' });
});
afterEach(() => vi.unstubAllGlobals());

describe('GET /owners, one page at a time (lists rule)', () => {
  it('sends withDues, the linked person and one id as the service takes them, and reads one page even when more follow', async () => {
    answer(page(true));
    await listOwnerPage({ page: 1, limit: 25, withDues: true });
    expect(urlOf().pathname).toBe('/api/owners');
    expect(queryOf()).toEqual({ page: '1', limit: '25', withDues: 'true' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    answer(page(false));
    await listOwnerPage({ page: 1, limit: 1, staffUserId: 'usr-1', withDues: true });
    expect(queryOf(1)).toEqual({ page: '1', limit: '1', staffUserId: 'usr-1', withDues: 'true' });
    answer(page(false));
    await listOwnerPage({ page: 1, limit: 1, id: '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b' });
    expect(queryOf(2)).toEqual({ page: '1', limit: '1', id: '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b' });
  });

  it('a search is trimmed and the page at most 100; unset filters are left out', async () => {
    answer(page(false));
    await listOwnerPage({ page: 2, limit: 500, search: '  lekha ', withDues: false, includeInactive: false });
    expect(queryOf()).toEqual({ page: '2', limit: '100', search: 'lekha' });
  });

  it('no other way to read the owners: the every-page helper is gone', async () => {
    expect(Object.keys(await import('./owners'))).not.toContain('listOwners');
  });
});
