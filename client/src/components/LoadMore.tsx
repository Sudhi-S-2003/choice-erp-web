// The end of a list read part by part (hooks/useInfiniteKeyset.ts; support-service contract section 10): the next part loads
// by itself when the end comes within about a screen (IntersectionObserver on a marker), and a visible "Load more" button does
// the same with the keyboard, for screen readers, or when the observer cannot (a print, an old browser). A part that fails stops
// the loading by itself (no retry loop) and says so, with "Try again". The count of rows loaded is announced politely.
import { RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { isApiError } from '../api/errors';
import { countOf } from '../lib/format';
import { Button } from './ui';
import { ErrorRef } from './messages';

export type LoadMoreState = 'more' | 'loading' | 'failed' | 'end';

/** Where the end of the list stands: another part to load, one on its way, one that failed, or the end. */
export function loadMoreState(q: { hasNextPage: boolean; isFetchingNextPage: boolean; isFetchNextPageError: boolean }): LoadMoreState {
  if (q.isFetchingNextPage) return 'loading';
  if (q.isFetchNextPageError) return 'failed';
  return q.hasNextPage ? 'more' : 'end';
}

/** What screen readers hear after "Load more": "20 more loaded" (contract section 15). */
export const loadedWords = (n: number) => `${n.toLocaleString('en-IN')} more loaded`;

/** The first new row after a "Load more": the container's n-th row (spacers left out), or its first control. */
export function firstNewRow(container: HTMLElement | null | undefined, index: number): HTMLElement | null {
  if (!container) return null;
  const byIndex = container.querySelector<HTMLElement>(`[data-index="${index}"]`);
  const rows = Array.from(container.children).filter((c) => c.getAttribute('aria-hidden') !== 'true') as HTMLElement[];
  const row = byIndex ?? rows[index] ?? null;
  return row?.querySelector<HTMLElement>('a[href], button:not([disabled])') ?? row;
}

/** Load by itself only while there is more, nothing is on its way and the last try did not fail. */
export const autoLoads = (state: LoadMoreState) => state === 'more';

export interface LoadMoreProps {
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  isFetchNextPageError: boolean;
  error?: Error | null;
  fetchNextPage: () => unknown;
  /** Rows on screen now. */
  shown: number;
  /** What they are, singular and plural: ['guide', 'guides']. */
  noun: readonly [string, string];
  /** The list's total, when the service counts it. */
  total?: { total: number; capped: boolean } | null;
  /** The rows' container: after a press of "Load more", focus moves to the first new row in it. */
  listRef?: RefObject<HTMLElement | null>;
}

export function LoadMore({ hasNextPage, isFetchingNextPage, isFetchNextPageError, error, fetchNextPage, shown, noun, total, listRef }: LoadMoreProps) {
  // A press of the button (not the automatic loading): when its rows arrive, focus goes to the first new one and it is said
  const pressed = useRef<number | null>(null);
  const [said, setSaid] = useState('');
  useEffect(() => {
    const from = pressed.current;
    if (from === null || shown <= from) return;
    pressed.current = null;
    setSaid(loadedWords(shown - from));
    const frame = requestAnimationFrame(() => {
      const el = firstNewRow(listRef?.current, from);
      if (el) {
        if (!el.matches('a, button, input, [tabindex]')) el.tabIndex = -1;
        el.focus();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [shown, listRef]);
  const state = loadMoreState({ hasNextPage, isFetchingNextPage, isFetchNextPageError });
  const marker = useRef<HTMLDivElement>(null);
  // Read through a ref: the observer stays while the screen re-renders, and always calls the latest
  const load = useRef(fetchNextPage);
  load.current = fetchNextPage;
  const auto = autoLoads(state);
  useEffect(() => {
    const el = marker.current;
    if (!auto || !el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && void load.current(), { rootMargin: '0px 0px 600px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [auto, shown]);

  const counted = total ? ` of ${countOf(total.total, noun[0], noun[1], total.capped)}` : '';
  const count = total ? `${shown.toLocaleString('en-IN')}${counted}` : countOf(shown, noun[0], noun[1]);
  return (
    <div ref={marker} className="flex flex-col items-center gap-2 py-4 text-center text-sm text-slate-600">
      <p>{state === 'end' ? (shown > 0 ? `All ${count} shown.` : '') : `Showing ${count}.`}</p>
      <p className="sr-only" aria-live="polite">
        {said}
      </p>
      {state === 'failed' && (
        <p className="text-rose-700" role="alert">
          The next part did not load: {isApiError(error) ? error.message : 'the server could not be reached.'}
          <ErrorRef error={error} />
        </p>
      )}
      {state !== 'end' && (
        <Button variant="secondary" offline="ok" busy={state === 'loading'} busyLabel="Loading…" onClick={() => {
            pressed.current = shown;
            void fetchNextPage();
          }}
        >
          {state === 'failed' ? <RotateCcw className="h-4 w-4" aria-hidden="true" /> : null}
          {state === 'failed' ? 'Try again' : `Load more ${noun[1]}`}
        </Button>
      )}
    </div>
  );
}
