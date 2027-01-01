// How a list is read (paging.ts): a page by the cursor of the page before, every row of a short list a hundred at a time.
import { describe, expect, it, vi } from 'vitest';
import { cursorPageOf, cursorQuery, everyRow, totalOf } from './paging';
import { growingSearch, searchTooShort } from '../lib/search';
import { countText, listCount } from '../lib/format';

describe('paging', () => {
  it('asks a page by cursor, none on page 1, and at most 100 rows', () => {
    expect(cursorQuery({ limit: 500 })).toEqual({ cursor: undefined, limit: 100 });
    expect(cursorQuery({ cursor: 'c2', limit: 25 })).toEqual({ cursor: 'c2', limit: 25 });
  });

  it('keeps page 1 its count, and no count on a later page', () => {
    expect(cursorPageOf({ items: [1, 2], pagination: { totalItems: 1000, totalCapped: true }, nextCursor: 'c2' }, String)).toEqual({ rows: ['1', '2'], total: 1000, capped: true, nextCursor: 'c2' });
    expect(cursorPageOf({ items: [3], pagination: { totalItems: null }, nextCursor: null }, String)).toEqual({ rows: ['3'], total: null, capped: false, nextCursor: null });
    expect(totalOf({ totalItems: null })).toEqual({ total: 0, capped: false });
  });

  it('reads every row of a list a screen needs whole, page after page, and stops at its bound', async () => {
    const read = vi.fn(async ({ cursor }: { cursor?: string }) => (cursor ? { items: [3], nextCursor: null } : { items: [1, 2], nextCursor: 'c2' }));
    expect(await everyRow(read)).toEqual([1, 2, 3]);
    expect(read.mock.calls.map(([q]) => q)).toEqual([{ cursor: undefined, limit: 100 }, { cursor: 'c2', limit: 100 }]);
    expect(await everyRow(async () => ({ items: [1], nextCursor: 'more' }), 3)).toEqual([1, 1, 1]);
  });

  it('a count at the cap reads "1,000+"; a search goes once it has three characters, two together', () => {
    expect([listCount(999), listCount(1000), countText(1250, true), countText(1250)]).toEqual(['999', '1,000+', '1,250+', '1,250']);
    expect(growingSearch(' INV 12 ')).toBe('INV 12');
    expect(growingSearch('a.b')).toBeUndefined();
    expect(searchTooShort('ab')).toBe(true);
    expect(searchTooShort('  ')).toBe(false);
  });
});
