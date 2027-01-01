// The shared list plumbing of 0.2.0 step 2a-2 (brief items 1 and 3): the cursor page bar, what the address bar may say (sort,
// size, cursor), the cursors remembered for Previous, a filter change dropping the cursor, and the names read by id in
// batches (hooks/useNames.ts). Pure functions and the real API module against a fake fetch; no screen.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { configureClient } from '../api/client';
import { readFilters, text, withoutKeys, writeFilter } from './useListFilters';
import { cursorBar, cursorPageOf, forgetListCursors, readCursor, readSize, readSort, recallList, rememberList } from './useServerList';
import { askable, loadNamed } from './useNames';

describe('the cursor page bar', () => {
  it('page 1 with a total: the exact total, Next by the cursor', () => {
    expect(cursorBar(1, 25, 25, 'c2', { total: 60, capped: false })).toEqual({ page: 1, total: 60, more: false });
  });
  it('the last page: what was seen is the total, whatever page 1 said', () => {
    expect(cursorBar(3, 25, 10, null, { total: 60, capped: false })).toEqual({ page: 3, total: 60, more: false });
    expect(cursorBar(2, 25, 3, null, undefined)).toEqual({ page: 2, total: 28, more: false });
  });
  it('a capped total ("1,000+") or none remembered: "N+" while a next page exists', () => {
    expect(cursorBar(1, 100, 100, 'c2', { total: 1000, capped: true })).toEqual({ page: 1, total: 1000, more: true });
    expect(cursorBar(12, 100, 100, 'c13', { total: 1000, capped: true })).toEqual({ page: 12, total: 1201, more: true });
    expect(cursorBar(2, 25, 25, 'c3', undefined)).toEqual({ page: 2, total: 51, more: true });
  });
  it('a service answer as a cursor page: the total on page 1 only, null on a cursor page', () => {
    expect(cursorPageOf({ items: [1, 2], pagination: { totalItems: 2, totalCapped: false }, nextCursor: null }, (n) => n * 10)).toEqual({ rows: [10, 20], total: 2, capped: false, nextCursor: null });
    expect(cursorPageOf({ items: [3], pagination: { totalItems: null }, nextCursor: 'c3' }, (n) => n)).toEqual({ rows: [3], total: null, capped: false, nextCursor: 'c3' });
  });
});

describe('what the address bar may say', () => {
  const p = (q: string) => new URLSearchParams(q);
  const keys = { sort: 'sort', order: 'order' };
  it('a sort the route serves, with its order; anything else is the default', () => {
    expect(readSort(p('sort=total&order=asc'), keys, ['createdAt', 'total'], { by: 'createdAt', order: 'desc' })).toEqual({ by: 'total', order: 'asc' });
    expect(readSort(p('sort=total&order=sideways'), keys, ['createdAt', 'total'], { by: 'createdAt', order: 'desc' })).toEqual({ by: 'total', order: 'desc' });
    expect(readSort(p('sort=customerName'), keys, ['createdAt', 'total'], { by: 'createdAt', order: 'desc' })).toEqual({ by: 'createdAt', order: 'desc' });
  });
  it('a page size from the bar’s choices only (never more than 100)', () => {
    expect(readSize(p('size=50'), 'size', [25, 50, 100], 25)).toBe(50);
    expect(readSize(p('size=5000'), 'size', [25, 50, 100], 25)).toBe(25);
    expect(readSize(p(''), 'size', [25, 50, 100], 25)).toBe(25);
  });
  it('a cursor in the services’ base64url only; anything else is page 1', () => {
    expect(readCursor(p('cursor=eyJpZCI6IjEifQ'), 'cursor')).toBe('eyJpZCI6IjEifQ');
    expect(readCursor(p('cursor=a%20b'), 'cursor')).toBeUndefined();
    expect(readCursor(p(`cursor=${'a'.repeat(513)}`), 'cursor')).toBeUndefined();
    expect(readCursor(p('notes.cursor=abc'), 'notes.cursor')).toBe('abc');
  });
  it('a filter change drops the cursor (and only the keys named), keeping every other param', () => {
    const before = p('q=old&cursor=abc&sort=total&report=r1');
    const after = withoutKeys(writeFilter(before, text(), 'q', 'new'), ['cursor']);
    expect(Object.fromEntries(after)).toEqual({ q: 'new', sort: 'total', report: 'r1' });
    expect(readFilters({ q: text() }, after)).toEqual({ q: 'new' });
    // The params given are never changed
    expect(before.get('cursor')).toBe('abc');
  });
});

describe('the cursors remembered for Previous (sessionStorage)', () => {
  let store: Map<string, string>;
  beforeEach(() => {
    store = new Map();
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('each cursor remembers the page it came from and its number, and page 1’s total', () => {
    rememberList('/billing/orders|', (l) => ({ ...l, total: { total: 60, capped: false }, cursors: { ...l.cursors, c2: { prev: '', page: 2 } } }));
    rememberList('/billing/orders|', (l) => ({ ...l, cursors: { ...l.cursors, c3: { prev: 'c2', page: 3 } } }));
    const m = recallList('/billing/orders|');
    expect(m.total).toEqual({ total: 60, capped: false });
    expect(m.cursors.c3).toEqual({ prev: 'c2', page: 3 });
    expect(recallList('/billing/receipts|')).toEqual({ cursors: {} });
  });

  it('stays bounded: 40 lists, the oldest going first', () => {
    for (let i = 0; i < 45; i++) rememberList(`list-${i}`, (l) => ({ ...l, cursors: { c: { prev: '', page: 2 } } }));
    expect(Object.keys(JSON.parse(store.get('choice.listCursors')!))).toHaveLength(40);
    expect(recallList('list-0')).toEqual({ cursors: {} });
    expect(recallList('list-44').cursors.c).toEqual({ prev: '', page: 2 });
  });

  it('is forgotten on sign-out or another book, and a broken store reads as nothing', () => {
    rememberList('a', (l) => ({ ...l, cursors: { c: { prev: '', page: 2 } } }));
    forgetListCursors();
    expect(recallList('a')).toEqual({ cursors: {} });
    store.set('choice.listCursors', '{not json');
    expect(recallList('a')).toEqual({ cursors: {} });
  });
});

describe('names by id, batched (hooks/useNames.ts)', () => {
  const uuid = (n: number) => `0190f3a0-0000-7000-8000-${String(n).padStart(12, '0')}`;
  let fetchMock: ReturnType<typeof vi.fn>;
  const urls = () => fetchMock.mock.calls.map(([u]) => new URL(String(u), 'http://web'));
  const ok = (data: unknown) => new Response(JSON.stringify({ success: true, data, timestamp: '2026-12-05T05:00:00.000Z' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  const person = (id: string) => ({ id, username: id.slice(-4), fullName: `Person ${id.slice(-4)}`, isActive: true, role: { id: 'r1', code: 'BILLING', name: 'Billing' }, roles: ['BILLING'], companies: ['FS'], phone: null });

  beforeEach(() => {
    setConfigForTests({ apiBaseUrl: '/api' });
    configureClient({ activeCompany: () => 'FS' });
    // Answers the people whose ids were asked, except the last id (one the book does not have)
    fetchMock = vi.fn(async (url: string) => {
      const ids = (new URL(String(url), 'http://web').searchParams.get('ids') ?? '').split(',').filter((id) => id !== uuid(999));
      return ok({ items: ids.map(person), pagination: { page: 1, limit: 100, totalItems: ids.length, totalPages: 1, hasNextPage: false, hasPrevPage: false }, nextCursor: null });
    });
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('only uuids, each once, in a steady order', () => {
    expect(askable([uuid(2), 'system', null, uuid(1), uuid(2), '', undefined])).toEqual([uuid(1), uuid(2)]);
  });

  it('every id asked in the same moment goes out together, at most 100 a read; an id the book lacks is null', async () => {
    const ids = [...Array.from({ length: 149 }, (_, i) => uuid(i + 1)), uuid(999)];
    const found = await Promise.all(ids.map((id) => loadNamed('users', 'FS', id)));
    expect(urls().map((u) => u.pathname)).toEqual(['/api/staff/users', '/api/staff/users']);
    expect(urls().map((u) => u.searchParams.get('ids')!.split(',').length)).toEqual([100, 50]);
    for (const u of urls()) expect(u.searchParams.has('page')).toBe(false);
    expect(found[0]?.fullName).toBe('Person 0001');
    expect(found[149]).toBeNull();
  });

  it('two books are two batches (a record belongs to the book it was read in)', async () => {
    await Promise.all([loadNamed('users', 'FS', uuid(1)), loadNamed('users', 'WM', uuid(1))]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
