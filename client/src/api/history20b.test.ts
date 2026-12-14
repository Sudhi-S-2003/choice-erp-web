// 0.2.0 part 5-20b without a server: the records' trails (one reader for ten history routes: the path, the record as a filter
// where the route takes one, the limit and the cursor), the blog's manager reads and writes (a version's words, the posts linking
// to one, an old address removed, the searches that found nothing), the search click (fire and forget: a failure is swallowed,
// nothing waits), and the notices' duplicate protection (a resend's Idempotency-Key, a notice's clientRequestId, the preview's
// capped counts and `sendable`).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { ROUTES } from '../auth/routes.generated';
import { listLinkedFrom, listRevisionSections, listSearchMisses, removeOldSlug, searchMissQuery, sendSearchClick } from './blogs';
import { configureClient } from './client';
import { resendMessage, sendNotice } from './email';
import { NOTICE_NOT_SENDABLE, toNoticePreview } from './emailViews';
import { HISTORY_KINDS, historyPath, historyQuery, readHistory, type HistoryKind } from './history';

let fetchMock: ReturnType<typeof vi.fn>;
const JSON_TYPE = { 'Content-Type': 'application/json' };
const urlOf = (call = 0) => new URL(fetchMock.mock.calls[call][0] as string, 'http://localhost');
const initOf = (call = 0) => fetchMock.mock.calls[call][1] as RequestInit;
const headersOf = (call = 0) => new Headers(initOf(call).headers);
const sent = (call = 0) => JSON.parse(initOf(call).body as string);
const answer = (data: unknown) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data, timestamp: '' }), { status: 200, headers: JSON_TYPE }));

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'CTL' });
});
afterEach(() => vi.unstubAllGlobals());

describe('the trails', () => {
  it('every kind reads a route the gateway knows, and the panel is gated by that route', () => {
    for (const k of Object.keys(HISTORY_KINDS) as HistoryKind[]) expect(ROUTES[HISTORY_KINDS[k].route], k).toBeDefined();
    expect(ROUTES[HISTORY_KINDS.statutoryBook.route].anyOf).toEqual(['admin:settings:view']);
    expect(ROUTES[HISTORY_KINDS.customer.route].anyOf).toEqual(['customer:ledger_view', 'customer:manage']);
  });

  it('puts the record in the path, or as the filter the route takes', () => {
    expect(historyPath({ kind: 'customer', id: 'c1' })).toBe('/customers/c1/history');
    expect(historyPath({ kind: 'purchaseOrder', id: 'p1' })).toBe('/purchase/orders/p1/history');
    expect(historyPath({ kind: 'receivingNote', id: 'g1' })).toBe('/purchase/receiving/g1/history');
    expect(historyPath({ kind: 'bill', id: 'b1' })).toBe('/payables/bills/b1/history');
    expect(historyPath({ kind: 'einvoice', id: 'e1' })).toBe('/compliance/einvoices/e1/history');
    expect(historyPath({ kind: 'ewayBill', id: 'w1' })).toBe('/compliance/eway-bills/w1/history');
    expect(historyPath({ kind: 'trip', id: 't1' })).toBe('/dispatch/trips/t1/history');
    expect(historyPath({ kind: 'statutoryBook' })).toBe('/compliance/history');
    expect(historyPath({ kind: 'orderDispatch', id: 'o1' })).toBe('/dispatch/history');
    expect(historyQuery({ kind: 'orderDispatch', id: 'o1' }, undefined)).toEqual({ limit: 20, orderId: 'o1' });
    expect(historyQuery({ kind: 'guide', id: 'a1' }, 'cur')).toEqual({ limit: 20, cursor: 'cur', entity: 'ARTICLE', entityId: 'a1' });
    expect(historyQuery({ kind: 'bill', id: 'b1' }, undefined, 500)).toEqual({ limit: 50 });
  });

  it('reads a part newest first as the service gives it, the wording kept ([amount hidden])', async () => {
    answer({
      items: [{ id: 'h2', action: 'BILL_POSTED', entityType: 'BILL', entityId: 'b1', detail: 'Bill posted for [amount hidden]', actorId: 'u1', actorName: 'A buyer', actorRole: 'PURCHASE', at: '2026-12-10T05:00:00.000Z' }],
      pagination: { totalItems: 21, limit: 20 },
      nextCursor: 'n1',
    });
    const page = await readHistory({ kind: 'bill', id: 'b1' }, 'c0');
    expect(urlOf().pathname).toBe('/api/payables/bills/b1/history');
    expect(Object.fromEntries(urlOf().searchParams)).toEqual({ limit: '20', cursor: 'c0' });
    expect(page.items[0].detail).toBe('Bill posted for [amount hidden]');
    expect(page.nextCursor).toBe('n1');
  });

  it('takes a compliance row with no actor name and its details as fields', async () => {
    answer({ items: [{ id: 'h1', action: 'EINVOICE_CANCELLED', entity: 'EINVOICE', entityId: 'e1', actorId: 'u9', details: { docNo: 'INV/1', reasonCode: '2' }, at: '2026-12-10T05:00:00.000Z' }], pagination: { totalItems: null }, nextCursor: null });
    const page = await readHistory({ kind: 'einvoice', id: 'e1' }, undefined);
    expect(page.items[0].actorName).toBeUndefined();
    expect(page.items[0].details).toEqual({ docNo: 'INV/1', reasonCode: '2' });
  });
});

describe('the blog managers', () => {
  it('reads a version\'s words, 20 a part', async () => {
    answer({ version: 3, revisionId: 'r3', items: [{ id: 's1', position: 1, title: 'Start', textLength: 10, subheadings: [], blocks: [{ type: 'paragraph', text: 'Hello' }] }], nextCursor: null });
    const page = await listRevisionSections('a1', 3, undefined);
    expect(urlOf().pathname).toBe('/api/blogs/manage/a1/revisions/3/sections');
    expect(urlOf().searchParams.get('limit')).toBe('20');
    expect(page.version).toBe(3);
    expect(page.items[0].title).toBe('Start');
  });

  it('reads the posts linking to one, by cursor', async () => {
    answer({ items: [{ id: 'a2', slug: 'other', title: 'Other post', lastPublishedAt: null }], pagination: { totalItems: 1 }, nextCursor: null });
    const page = await listLinkedFrom('a1', 'c1');
    expect(urlOf().pathname).toBe('/api/blogs/manage/a1/linked-from');
    expect(Object.fromEntries(urlOf().searchParams)).toEqual({ limit: '10', cursor: 'c1' });
    expect(page.items[0].slug).toBe('other');
  });

  it('removes an old address with DELETE, answering what is left', async () => {
    answer({ removed: 'old-name', oldSlugs: ['older-name'] });
    const left = await removeOldSlug('a1', 'old-name');
    expect(urlOf().pathname).toBe('/api/blogs/manage/a1/old-slugs/old-name');
    expect(initOf().method).toBe('DELETE');
    expect(left.oldSlugs).toEqual(['older-name']);
  });

  it('asks for the searches that found nothing with exactly the keys the route takes', async () => {
    expect(searchMissQuery({ kind: 'none' }, undefined)).toEqual({ kind: 'none', limit: 20 });
    expect(searchMissQuery({ kind: 'no-click', from: '2026-12-01', to: '2026-12-10' }, 'c2')).toEqual({ kind: 'no-click', limit: 20, from: '2026-12-01', to: '2026-12-10', cursor: 'c2' });
    answer({ items: [{ id: 'm1', at: '2026-12-10T05:00:00.000Z', query: 'tally port', found: 0, more: false, groups: [{ id: 'g1', name: null }] }], pagination: { limit: 20, totalItems: null }, nextCursor: null });
    const page = await listSearchMisses({ kind: 'none' }, undefined);
    expect(urlOf().pathname).toBe('/api/blogs/manage/search-misses');
    expect(page.items[0].groups?.[0].name).toBeNull();
    expect(page.pagination?.totalItems).toBeNull();
  });
});

describe('the search click is fire and forget', () => {
  it('posts to the search, and a refused or failed call is swallowed', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const done = sendSearchClick('s-1');
    expect(done).toBeInstanceOf(Promise);
    await expect(done).resolves.toBeUndefined();
    expect(urlOf().pathname).toBe('/api/blogs/searches/s-1/click');
    expect(initOf().method).toBe('POST');

    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: false, error: { code: 'NOT_FOUND', message: 'No such search' } }), { status: 404, headers: JSON_TYPE }));
    await expect(sendSearchClick('s-2')).resolves.toBeUndefined();
  });

  it('answers 204 with nothing to read', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(sendSearchClick('s-3')).resolves.toBeUndefined();
  });
});

describe('the notices are sent once', () => {
  it('a resend carries the screen\'s Idempotency-Key and reads a repeat as the first copy', async () => {
    answer({ id: 'm2', messageNo: 'MSG-00421/26-27', status: 'QUEUED', resentFrom: null, duplicate: true });
    const r = await resendMessage('m1', 'resend-abc-1');
    expect(urlOf().pathname).toBe('/api/email/messages/m1/resend');
    expect(headersOf().get('Idempotency-Key')).toBe('resend-abc-1');
    expect(r.duplicate).toBe(true);
  });

  it('a resend with no key sends no header', async () => {
    answer({ id: 'm2', messageNo: 'MSG-00421/26-27', status: 'QUEUED', resentFrom: 'm1' });
    await resendMessage('m1');
    expect(headersOf().has('Idempotency-Key')).toBe(false);
  });

  it('a notice carries its clientRequestId and reads the capped counts and a repeat', async () => {
    answer({ id: 'n1', noticeNo: 'NOT-7', title: 'Holiday', status: 'SENDING', queued: 10000, skipped: 4, unsubscribed: 0, countsCapped: true, duplicate: false, createdAt: '2026-12-10T05:00:00.000Z' });
    const r = await sendNotice({ title: ' Holiday ', body: 'Closed on Monday.', audience: { kind: 'ALL' } }, 'notice-x1');
    expect(sent()).toEqual({ title: 'Holiday', body: 'Closed on Monday.', audience: { kind: 'ALL' }, clientRequestId: 'notice-x1' });
    expect(r).toMatchObject({ noticeNo: 'NOT-7', countsCapped: true, duplicate: false });
  });

  it('the preview says a capped count and holds Send when the service cannot send', () => {
    const base = { matchingCustomerCount: 10000, withEmailCount: 9000, subject: 'S', preheader: '', body: 'B', frameUrl: null, sample: [] };
    const v = toNoticePreview({ ...base, matchingCustomerCountCapped: true, withEmailCountCapped: false, sendable: false });
    expect(v).toMatchObject({ totalCapped: true, withEmailCapped: false, sendable: false });
    // An older service sends neither: nothing capped, and Send is not held
    expect(toNoticePreview(base)).toMatchObject({ totalCapped: false, withEmailCapped: false, sendable: true });
    expect(NOTICE_NOT_SENDABLE).toMatch(/unsubscribe link/);
  });
});
