// The one way a long list is paged (paging.ts): page 1's total kept, the cursor past the numbered pages, USE_CURSOR never shown.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './errors';
import { forgetPages, pagedGet, pageMeta, stepsOnly } from './paging';
import { growingSearch, searchTooShort } from '../lib/search';
import { countText, listCount } from '../lib/format';

const capped = { totalItems: 1000, totalPages: 40, currentPage: 1, limit: 25, hasNextPage: true, hasPrevPage: false, totalCapped: true };
const call = (page: number, send: (q: Record<string, unknown>) => Promise<unknown>) => pagedGet({ company: 'CTL', path: '/x', query: { page, limit: 500, status: 'A' }, send }) as Promise<{ items: unknown[]; summary?: unknown; pagination: { totalItems: number; totalCapped: boolean; hasNextPage: boolean } }>;

beforeEach(forgetPages);

describe('paging', () => {
  it('reads past the numbered pages by the cursor the page before gave, keeping page 1 total and summary, exact at the end', async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce({ items: [1], summary: { count: 9 }, pagination: { ...capped, limit: 500 }, nextCursor: 'c2' })
      .mockResolvedValueOnce({ items: [2], summary: null, pagination: { ...capped, limit: 500, totalItems: 1001 }, nextCursor: 'c3' })
      .mockResolvedValueOnce({ items: [3], summary: null, pagination: { ...capped, limit: 500, totalItems: 1501 }, nextCursor: 'c4' })
      .mockResolvedValueOnce({ items: [4, 5], summary: null, pagination: { limit: 500, totalItems: null }, nextCursor: null });
    await call(1, send);
    await call(2, send);
    const third = await call(3, send);
    const last = await call(4, send);
    expect(send.mock.calls.map(([q]) => [q.page, q.cursor])).toEqual([[1, undefined], [2, undefined], [3, undefined], [undefined, 'c4']]);
    expect(third.pagination).toMatchObject({ totalItems: 1001, totalCapped: true, hasNextPage: true });
    expect(last.pagination).toMatchObject({ totalItems: 1502, totalCapped: false, hasNextPage: false });
    expect(last.summary).toEqual({ count: 9 });
  });

  it('a deep page opened afresh is walked to from the last numbered one; past the end it is empty', async () => {
    const send = vi.fn(async (q: Record<string, unknown>) => {
      if (q.cursor) return { items: [9], pagination: { limit: 500, totalItems: null }, nextCursor: null };
      if ((q.page as number) > 3) throw new ApiError({ status: 400, code: 'USE_CURSOR', message: 'x' });
      return { items: [1], pagination: { ...capped, limit: 500 }, nextCursor: 'c4' };
    });
    expect((await call(4, send)).items).toEqual([9]);
    forgetPages();
    expect(await call(6, send)).toMatchObject({ items: [], pagination: { hasNextPage: false } });
  });

  it('a short list without cursors goes by its own total and hasNextPage', () => {
    expect(pageMeta(2, 100, 100, { totalItems: 260, totalCapped: false, hasNextPage: true }, undefined)).toMatchObject({ totalItems: 260, totalPages: 3, hasNextPage: true, totalCapped: false });
    expect(stepsOnly(1000)).toBe(false);
    expect(stepsOnly(1001)).toBe(true);
  });

  it('a count at the cap reads "1,000+"; a search goes once it has three characters, two together', () => {
    expect([listCount(999), listCount(1000), countText(1250, true), countText(1250)]).toEqual(['999', '1,000+', '1,250+', '1,250']);
    expect(growingSearch(' INV 12 ')).toBe('INV 12');
    expect(growingSearch('a.b')).toBeUndefined();
    expect(searchTooShort('ab')).toBe(true);
    expect(searchTooShort('  ')).toBe(false);
  });
});
