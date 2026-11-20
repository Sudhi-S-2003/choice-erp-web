// The place a list's results take, under its search and filters. Everything the list can show goes inside it: the
// skeleton while it loads, the "nothing matches" message, a failed read, the rows (TableScroll or KeyTable) and the page
// bar. It is never shorter than the window below the app's top bar (index.css `.results-region`), so a shorter result
// cannot pull the page up and move the filter bar while someone types in it: the filter bar stays exactly where it was,
// and the rows below simply change.
//
//   <SearchFilterBar … />
//   <ResultsRegion aria-busy={page.isFetching}>
//     {page.isLoading ? <SkeletonTable columns={6} /> : rows.length === 0 ? <EmptyState … /> : <KeyTable … />}
//     <Pagination … />
//   </ResultsRegion>
//
// Use it for a list that filters or searches. A short fixed list (a document's lines, a summary card) does not need it.
// Screens not yet wrapped are still kept steady by ScreenBoundary (lib/scrollKeeper.ts), which holds the scroll position
// when content shrinks; the region makes it steady from the first keystroke and keeps the layout the same either way.
//
// Ctrl+F (Filter, keyboard/keys.ts) goes to the list's search box: the last `input[type="search"]` before the region on
// the screen (20 Nov 2026: the key worked only on lists with a SearchFilterBar or a KeyTable, and elsewhere opened the
// browser's own find). A list without a search box leaves Ctrl+F to the browser, and F1 does not list it there.
import { useEffect, useRef, useState, type HTMLAttributes } from 'react';
import { useKeys } from '../keyboard/useKeys';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export type ResultsRegionProps = HTMLAttributes<HTMLDivElement>;

/** The search box that filters this region's list: the last one on screen before it (in its <main>, or the page). */
export function searchBoxBefore(region: Element | null): HTMLInputElement | null {
  if (!region) return null;
  const scope = region.closest('main') ?? region.ownerDocument;
  const boxes = Array.from(scope.querySelectorAll<HTMLInputElement>('input[type="search"]')).filter(
    (box) => !box.disabled && box.getClientRects().length > 0 && !!(box.compareDocumentPosition(region) & Node.DOCUMENT_POSITION_FOLLOWING),
  );
  return boxes[boxes.length - 1] ?? null;
}

export function ResultsRegion({ className, ...rest }: ResultsRegionProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [searchable, setSearchable] = useState(false);
  // After the screen has drawn: whether a search box sits above this list
  useEffect(() => setSearchable(!!searchBoxBefore(ref.current)), []);
  useKeys(
    'Results',
    [
      {
        id: 'filter',
        run: () => {
          const box = searchBoxBefore(ref.current);
          if (!box) return false;
          box.focus();
          box.select();
        },
      },
    ],
    searchable,
  );
  return <div ref={ref} className={cx('results-region min-w-0', className)} {...rest} />;
}
