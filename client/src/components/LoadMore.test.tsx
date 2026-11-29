// The end of a list read part by part: its state, a failed part's Try again (no loop), the words said after Load more, and the
// infinite rows: appended in order, a repeat shown once.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { nextCursorOf, rowsOf, totalOfPages } from '../hooks/useInfiniteKeyset';
import { autoLoads, loadedWords, LoadMore, loadMoreState } from './LoadMore';

describe('loadMoreState', () => {
  it('loads by itself only with more to come and nothing failed', () => {
    expect(loadMoreState({ hasNextPage: true, isFetchingNextPage: false, isFetchNextPageError: false })).toBe('more');
    expect(loadMoreState({ hasNextPage: true, isFetchingNextPage: true, isFetchNextPageError: false })).toBe('loading');
    expect(loadMoreState({ hasNextPage: true, isFetchingNextPage: false, isFetchNextPageError: true })).toBe('failed');
    expect(loadMoreState({ hasNextPage: false, isFetchingNextPage: false, isFetchNextPageError: false })).toBe('end');
    expect(autoLoads('failed')).toBe(false);
  });

  it('offers Try again after a failed part, and says how many came', () => {
    const html = renderToStaticMarkup(<LoadMore hasNextPage isFetchingNextPage={false} isFetchNextPageError error={null} fetchNextPage={() => undefined} shown={40} noun={['guide', 'guides']} />);
    expect(html).toContain('Try again');
    expect(html).toContain('The next part did not load');
    expect(html).toContain('Showing 40 guides.');
    expect(loadedWords(20)).toBe('20 more loaded');
  });
});

describe('infinite rows', () => {
  it('appends each part in order and shows a repeated row once', () => {
    const data = { pages: [{ items: [{ id: 'a' }, { id: 'b' }], nextCursor: 'c1', pagination: { totalItems: 1000, totalCapped: true } }, { items: [{ id: 'b' }, { id: 'c' }], nextCursor: null }], pageParams: [undefined, 'c1'] };
    expect(rowsOf(data, (r) => r.id).map((r) => r.id)).toEqual(['a', 'b', 'c']);
    expect(nextCursorOf(data.pages[0])).toBe('c1');
    expect(nextCursorOf(data.pages[1])).toBeUndefined();
    expect(totalOfPages(data)).toEqual({ total: 1000, capped: true });
  });
});
