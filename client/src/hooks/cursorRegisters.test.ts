// 0.2.0 step 2a-2: the registers moved onto cursor paging (useServerList). For each switched list, what one page sends: page 1
// neither a page nor a cursor (the service counts it), a later page the cursor it was given and no page number, and the sort
// where the route takes one. The orders, reports, activity, staff audit, discrepancy log, outbox and scans have theirs beside
// their calls (api/release010b, stage7, stage8, screens010 and emailEngine tests).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { configureClient } from '../api/client';
import { listCustomersWithoutEmail, listOptOuts, listSuppressions } from '../api/email';
import { listSentNotifications } from '../api/notifications';
import { creditNotePageParams } from '../api/receivables';
import { creditNoteListParams, receiptPageParams } from './usePagedLists';

const JSON_TYPE = { 'Content-Type': 'application/json' };
const answer = (data: unknown) => new Response(JSON.stringify({ success: true, data }), { status: 200, headers: JSON_TYPE });
const fetchMock = vi.fn();
const queryOf = (call: number) => new URL(fetchMock.mock.calls[call][0] as string, 'http://test').searchParams;
const firstPage = { items: [], pagination: { totalItems: 0, totalPages: 0, currentPage: 1, limit: 25, hasNextPage: false, hasPrevPage: false }, nextCursor: 'c2' };
const laterPage = { items: [], pagination: { totalItems: null, limit: 25 }, nextCursor: null };

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  configureClient({ activeCompany: () => 'CTL' });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

describe('receipts', () => {
  it('page 1 has no cursor, a later page its cursor only, the sort always', () => {
    const first = receiptPageParams({ limit: 25, sortBy: 'createdAt', sortOrder: 'desc', context: 'COUNTER' });
    expect(first).toMatchObject({ limit: 25, context: 'COUNTER', sortBy: 'createdAt', sortOrder: 'desc' });
    expect(first).not.toHaveProperty('page');
    expect(first).not.toHaveProperty('cursor');
    const later = receiptPageParams({ cursor: 'c2', limit: 500, sortBy: 'createdAt', sortOrder: 'asc' });
    expect(later).toMatchObject({ cursor: 'c2', limit: 100, sortBy: 'createdAt', sortOrder: 'asc' });
    expect(later).not.toHaveProperty('page');
  });
});

describe('the Tally filter', () => {
  it('is sent as ?tally=; credit notes then sort by the time made, as with a status', () => {
    expect(receiptPageParams({ limit: 25, sortBy: 'createdAt', sortOrder: 'desc', tally: 'REMOVED' })).toMatchObject({ tally: 'REMOVED' });
    expect(creditNotePageParams(creditNoteListParams({ limit: 25, sortBy: 'total', sortOrder: 'asc', tally: 'CANCELLED' }))).toMatchObject({ tally: 'CANCELLED', sortBy: 'createdAt' });
  });
});

describe('credit notes', () => {
  it('page 1 has no cursor, a later page its cursor only, the sort asked for', () => {
    const first = creditNotePageParams(creditNoteListParams({ limit: 25, sortBy: 'total', sortOrder: 'asc' }));
    expect(first).toMatchObject({ limit: 25, sortBy: 'total', sortOrder: 'asc' });
    expect(first).not.toHaveProperty('page');
    expect(first).not.toHaveProperty('cursor');
    const later = creditNotePageParams(creditNoteListParams({ cursor: 'c2', limit: 25, sortBy: 'createdAt', sortOrder: 'desc', status: 'ISSUED' }));
    expect(later).toMatchObject({ cursor: 'c2', status: 'ISSUED', sortBy: 'createdAt', sortOrder: 'desc' });
    expect(later).not.toHaveProperty('page');
  });

  it('the issued days list by the day issued, the only order that range has an index for', () => {
    expect(creditNoteListParams({ limit: 25, sortBy: 'total', sortOrder: 'desc', issuedFrom: '2026-11-01' })).toMatchObject({ sortBy: 'issuedAt', sortOrder: 'desc' });
  });
});

describe('sent announcements (GET /notifications)', () => {
  it('page 1 has no cursor, a later page its cursor only, by the time sent', async () => {
    fetchMock.mockResolvedValueOnce(answer(firstPage)).mockResolvedValueOnce(answer(laterPage));
    const first = await listSentNotifications({ limit: 25, sortOrder: 'desc', category: 'ANNOUNCEMENT' });
    expect(Object.fromEntries(queryOf(0))).toEqual({ limit: '25', sortBy: 'createdAt', sortOrder: 'desc', category: 'ANNOUNCEMENT' });
    expect(first.nextCursor).toBe('c2');
    const later = await listSentNotifications({ cursor: 'c2', limit: 25, sortOrder: 'asc' });
    expect(Object.fromEntries(queryOf(1))).toEqual({ cursor: 'c2', limit: '25', sortBy: 'createdAt', sortOrder: 'asc' });
    expect(later.pagination.totalItems).toBeNull();
  });
});

describe('who does not get e-mail (one order each, the service’s: no sort sent)', () => {
  it('blocked addresses', async () => {
    fetchMock.mockResolvedValueOnce(answer(firstPage)).mockResolvedValueOnce(answer(laterPage));
    await listSuppressions({ reason: 'BOUNCE' }, { limit: 25 });
    expect(Object.fromEntries(queryOf(0))).toEqual({ limit: '25', reason: 'BOUNCE' });
    const later = await listSuppressions({}, { cursor: 'c2', limit: 25 });
    expect(Object.fromEntries(queryOf(1))).toEqual({ cursor: 'c2', limit: '25' });
    expect(later.nextCursor).toBeNull();
  });

  it('notice opt-outs', async () => {
    fetchMock.mockResolvedValueOnce(answer(firstPage)).mockResolvedValueOnce(answer(laterPage));
    await listOptOuts(true, { limit: 50 });
    expect(Object.fromEntries(queryOf(0))).toEqual({ limit: '50', optedOut: 'true' });
    await listOptOuts(undefined, { cursor: 'c2', limit: 50 });
    expect(Object.fromEntries(queryOf(1))).toEqual({ cursor: 'c2', limit: '50' });
  });

  it('customers without an address', async () => {
    fetchMock.mockResolvedValueOnce(answer(firstPage)).mockResolvedValueOnce(answer(laterPage));
    const first = await listCustomersWithoutEmail({ limit: 25 });
    expect(Object.fromEntries(queryOf(0))).toEqual({ limit: '25' });
    expect(first.nextCursor).toBe('c2');
    await listCustomersWithoutEmail({ cursor: 'c2', limit: 25 });
    expect(Object.fromEntries(queryOf(1))).toEqual({ cursor: 'c2', limit: '25' });
  });
});
