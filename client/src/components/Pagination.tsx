// The page bar under every list (Stage 8). The register screens page on the server (`page`/`limit`, limit at most 100,
// the answer's `pagination.totalItems` is `total`); a bounded queue pages what it already holds (hooks/usePager.ts).
// - Layout follows the room the bar has (a container query on .pager, index.css), not the screen: a list in a narrow side
//   card gets the compact bar even on a wide screen.
// - Room for it (480 px and up): "Showing 26–50 of 1,240 orders", rows per page, Prev, page numbers, Next; the words Prev
//   and Next from 704 px. The row wraps rather than squeezing the count.
// - Less room: one row, [Prev] Page 2 of 50 [Next], 48 px targets on touch screens, nothing to scroll sideways.
// - Keys: [ and ] or PageUp and PageDown turn the page, unless typing in a field (or on a dropdown, open or closed, the
//   rows-per-page one included) or a dialog is open. With two bars on one screen the one mounted last answers the keys;
//   `keyboard={false}` leaves them to the other.
// - Rows per page is the shared Select (the app's own list with a mouse, the phone's picker under a finger), named by the
//   "Rows" label beside it.
// - A list read by cursor (office cash, a customer's statement) has no total: `more` says rows exist past the ones counted,
//   so the bar reads "of 200+" and Next stays on.
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useId, useMemo, useRef } from 'react';
import { useKeys } from '../keyboard/useKeys';
import { appTop } from '../lib/appTop';
import { scrollIntoViewSmart } from '../lib/scroll';
import { Select } from './Select';
import { Tooltip } from './Tooltip';

export const PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const;
export const DEFAULT_PAGE_SIZE = 25;

export interface PaginationProps {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
  pageSizeOptions?: readonly number[];
  /** More rows exist past `total` (a cursor list not read to the end): "of 200+", and Next stays on. */
  more?: boolean;
  /** Pages are turned one at a time, the total being known (a list too deep to jump into: a report of thousands of rows). */
  stepOnly?: boolean;
  /** The next page is on its way: the buttons wait. */
  loading?: boolean;
  /** What the rows are, plural: "orders". */
  noun?: string;
  /** Answer [ ] PageUp PageDown (default on). */
  keyboard?: boolean;
  className?: string;
}

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
const num = (n: number) => n.toLocaleString('en-IN');

/** 1 … 4 5 6 … 20: the first, the last, and the pages either side of this one. */
export function pageList(page: number, pages: number): (number | 'gap')[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const keep = new Set([1, pages, page - 1, page, page + 1]);
  if (page <= 3) [2, 3, 4].forEach((p) => keep.add(p));
  if (page >= pages - 2) [pages - 3, pages - 2, pages - 1].forEach((p) => keep.add(p));
  const sorted = [...keep].filter((p) => p >= 1 && p <= pages).sort((a, b) => a - b);
  const out: (number | 'gap')[] = [];
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] > 1) out.push('gap');
    out.push(p);
  });
  return out;
}

// The bars on screen, newest last: only the newest answers the keys.
const keyOwners: symbol[] = [];

/**
 * Where the page keys are the field's own: a text field, a native select, and the app's dropdowns (Select and SearchSelect
 * are a button with role combobox, their open list a listbox), so PageUp on the closed rows-per-page field never turns the
 * page, as it never did on the native select it replaced.
 */
export const FIELD_KEYS = 'input, textarea, select, [contenteditable="true"], [role="combobox"], [role="listbox"]';

/** True when a key pressed on `target` belongs to the field it was pressed in. */
export function typingIn(target: EventTarget | null): boolean {
  const el = target as (Element & { isContentEditable?: boolean }) | null;
  if (!el || typeof el.closest !== 'function') return false;
  if (el.isContentEditable) return true;
  return el.closest(FIELD_KEYS) !== null;
}

const navButton =
  'inline-flex min-w-9 items-center justify-center gap-1 rounded-xl px-2.5 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-40';

export function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = PAGE_SIZE_OPTIONS,
  more = false,
  stepOnly = false,
  loading = false,
  noun = 'items',
  keyboard = true,
  className,
}: PaginationProps) {
  const sizeId = useId();
  const navRef = useRef<HTMLElement>(null);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.min(Math.max(1, page), more ? Math.max(page, 1) : pages);
  const canPrev = current > 1 && !loading;
  const canNext = (current < pages || more) && !loading;
  const first = total === 0 ? 0 : (current - 1) * pageSize + 1;
  const last = Math.min(current * pageSize, total);
  const sizeChoices = useMemo(() => pageSizeOptions.map((n) => ({ value: String(n), label: String(n) })), [pageSizeOptions]);

  // A page past the end (rows went away, a smaller filter): step back to the last page there is
  useEffect(() => {
    if (!more && total > 0 && page > pages) onPageChange(pages);
  }, [more, total, page, pages, onPageChange]);

  // Turning the page from the bar under a long list: bring the list's top back into view
  const go = (p: number) => {
    onPageChange(p);
    const list = navRef.current?.parentElement;
    // Out of view: above the window, or under the app's sticky top bar (the scroll stops just below the bar)
    if (list && list.getBoundingClientRect().top < appTop()) {
      scrollIntoViewSmart(list, { block: 'start' }); // instant under reduced motion
    }
  };
  const goRef = useRef(go);
  goRef.current = go;
  const state = useRef({ current, canPrev, canNext });
  state.current = { current, canPrev, canNext };

  // Listed for F1 only (the keys are answered by the listener below, which gives way to a dialog and to the last bar):
  // without it, F1 never showed the page keys where a page bar is
  useKeys('Pages', [{ id: 'pageMove', run: () => false }], keyboard);

  useEffect(() => {
    if (!keyboard) return;
    const me = Symbol('pagination');
    keyOwners.push(me);
    const onKey = (e: KeyboardEvent) => {
      if (keyOwners[keyOwners.length - 1] !== me) return;
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || typingIn(e.target)) return;
      if (document.querySelector('dialog[open]')) return;
      const back = e.key === '[' || e.key === 'PageUp';
      const forward = e.key === ']' || e.key === 'PageDown';
      const s = state.current;
      if (back && s.canPrev) {
        e.preventDefault();
        goRef.current(s.current - 1);
      } else if (forward && s.canNext) {
        e.preventDefault();
        goRef.current(s.current + 1);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      const at = keyOwners.indexOf(me);
      if (at >= 0) keyOwners.splice(at, 1);
    };
  }, [keyboard]);

  if (total === 0 && !more) return null;
  const totalText = `${num(total)}${more ? '+' : ''}`;
  const pagesText = more ? `${num(pages)}+` : num(pages);

  return (
    <nav
      ref={navRef}
      aria-label={`Pages of ${noun}`}
      aria-keyshortcuts={keyboard ? '[ ] PageUp PageDown' : undefined}
      aria-busy={loading || undefined}
      className={cx('pager no-print px-1 py-3 text-sm text-slate-600', className)}
    >
      {/* Little room: [Prev] Page 2 of 50 [Next] */}
      <div className="pager-compact w-full items-center justify-between gap-2">
        <button type="button" onClick={() => go(current - 1)} disabled={!canPrev} className={cx(navButton, 'h-10 bg-white ring-1 ring-slate-200 [@media(pointer:coarse)]:min-h-[48px] [@media(pointer:coarse)]:min-w-[48px]')} aria-label="Previous page">
          <ChevronLeft className="h-4 w-4" aria-hidden /> Prev
        </button>
        <span className="text-center tabular-nums" aria-live="polite">
          Page <b className="text-slate-900">{num(current)}</b> of {pagesText}
        </span>
        <button type="button" onClick={() => go(current + 1)} disabled={!canNext} className={cx(navButton, 'h-10 bg-white ring-1 ring-slate-200 [@media(pointer:coarse)]:min-h-[48px] [@media(pointer:coarse)]:min-w-[48px]')} aria-label="Next page">
          Next <ChevronRight className="h-4 w-4" aria-hidden />
        </button>
      </div>

      {/* Room for it: the count, rows per page, and every page within reach */}
      <div className="pager-full w-full flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p className="min-w-0 whitespace-nowrap tabular-nums" aria-live="polite">
          Showing{' '}
          <b className="text-slate-900">
            {num(first)}–{num(last)}
          </b>{' '}
          of <b className="text-slate-900">{totalText}</b> {noun}
        </p>
        <div className="flex shrink-0 items-center gap-3">
          {onPageSizeChange && (
            // The label beside the field, not round it: a click in the open list must not reach the field again
            <div className="flex items-center gap-1.5 text-xs text-slate-500">
              <label htmlFor={sizeId}>Rows</label>
              <Select
                id={sizeId}
                className="h-8 w-auto min-w-[4.25rem] py-0 pl-2 text-xs"
                value={String(pageSize)}
                placeholder={String(pageSize)}
                onChange={(v) => onPageSizeChange(Number(v))}
                options={sizeChoices}
              />
            </div>
          )}
          <div className="flex items-center gap-1">
            <Tooltip content="Previous page ( [ or PageUp )">
              <button type="button" onClick={() => go(current - 1)} disabled={!canPrev} className={cx(navButton, 'h-8 hover:bg-slate-100')} aria-label="Previous page">
                <ChevronLeft className="h-4 w-4" aria-hidden />
                <span className="pager-label">Prev</span>
              </button>
            </Tooltip>
            {more || stepOnly ? (
              <span className="px-2 tabular-nums">
                Page <b className="text-slate-900">{num(current)}</b>
                {!more && ` of ${pagesText}`}
              </span>
            ) : (
              pageList(current, pages).map((p, i) =>
                p === 'gap' ? (
                  <span key={`gap-${i}`} className="px-1 text-slate-400" aria-hidden>
                    …
                  </span>
                ) : (
                  <button
                    key={p}
                    type="button"
                    onClick={() => go(p)}
                    disabled={loading && p !== current}
                    aria-current={p === current ? 'page' : undefined}
                    aria-label={`Page ${p}`}
                    className={cx(navButton, 'h-8 tabular-nums', p === current ? 'bg-slate-900 text-white shadow' : 'hover:bg-slate-100')}
                  >
                    {num(p)}
                  </button>
                ),
              )
            )}
            <Tooltip content="Next page ( ] or PageDown )">
              <button type="button" onClick={() => go(current + 1)} disabled={!canNext} className={cx(navButton, 'h-8 hover:bg-slate-100')} aria-label="Next page">
                <span className="pager-label">Next</span>
                <ChevronRight className="h-4 w-4" aria-hidden />
              </button>
            </Tooltip>
          </div>
        </div>
      </div>
    </nav>
  );
}
