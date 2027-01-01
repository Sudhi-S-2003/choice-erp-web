// A dropdown field with a search box, for lists that can be long or grow with the data (roles, staff, customers,
// suppliers, items, godowns, vehicles): the native <select> cannot be searched. It looks like the other fields (the `.input`
// box with a chevron) and works like a select:
// - Click, Enter, Space or Down opens it; typing on the closed field opens it with that letter already searched.
// - A search box shows when there are more than SEARCH_FROM options (`search` forces it on or off). Every word typed must
//   appear in the option's label or hint, in any order. Filtering is in memory and instant; useDeferredValue keeps typing
//   smooth while a long list redraws. When the options come from the server instead (`onSearch`), the typed text is
//   passed on 250 ms after the last key, so the server is asked once per pause, not once per key.
// - Up and Down move (wrapping), Home and End jump, Enter chooses, Esc closes and returns to the field, Tab moves on.
// - More than VIRTUAL_FROM matches render only the rows in view (TanStack Virtual).
// - The list sits in the browser's top layer (Popover API), so a dialog, a card or a scroll box never clips it; a click
//   outside closes it. Rows are 48 px tall on touch screens.
// - The list fades in a few pixels from the field (index.css `.popover-motion`) and closes at once; its scroll stays inside
//   it (overscroll-contain). The search box turns off the browser's own suggestions, correction and capitals, so no
//   browser list covers this one.
// Short fixed lists (a status, Yes/No) stay native <select>s: on a phone the system picker is the better control there.
// Name it with <label htmlFor={id}> beside it (or ariaLabel), not a <label> wrapped round it.
import { useVirtualizer } from '@tanstack/react-virtual';
import { Check, ChevronDown, Loader2, Search } from 'lucide-react';
import { Fragment, useCallback, useDeferredValue, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { useDebouncedValue } from '../hooks/useDebounce';
import { tokenMatch } from './Combobox';
import { placePopover, supportsPopover } from './popoverPlace';
import { VIRTUAL_FROM } from './VirtualList';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/** Lists longer than this get a search box (in `search="auto"`). */
export const SEARCH_FROM = 8;

export interface SelectOption {
  value: string;
  label: string;
  /** A second line (a code, a role, a count). Searched too. */
  hint?: string;
  disabled?: boolean;
  /** A heading the option sits under (27 Nov 2026: the report picker groups its reports). Options of one group come together;
   *  a heading is drawn before the first option of each group (not in a long, virtualised list). */
  group?: string;
}

export interface SearchSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: readonly SelectOption[];
  /** For a <label htmlFor>: the field's id. */
  id?: string;
  /** The field's name for screen readers when no <label> names it. */
  ariaLabel?: string;
  /** Shown when the value matches no option. */
  placeholder?: string;
  /** `auto`: a search box once there are more than SEARCH_FROM options. */
  search?: 'auto' | boolean;
  searchPlaceholder?: string;
  /** The options come from the server by the typed text: called 250 ms after the last key (and with '' on open). */
  onSearch?: (text: string) => void;
  /** The server's answer for the text is on its way. */
  loading?: boolean;
  /** Server search: a line under the list when the server holds more matches than shown ("Showing 50 of 1,240: type to narrow"). */
  more?: string;
  /** The chosen option's label when the options may not hold it (server search: the current answer is for other text). */
  selectedLabel?: string;
  disabled?: boolean;
  /** The phone desks' 48 px field (`.input-lg`). */
  large?: boolean;
  className?: string;
  /** Take the first focus in a dialog (Dialog.tsx looks for data-autofocus). */
  autoFocus?: boolean;
  /** The value is being saved or read: announced to screen readers (aria-busy). */
  busy?: boolean;
  /** The field holds a refused value (aria-invalid), and the id of the message that says why (aria-describedby). */
  invalid?: boolean;
  describedBy?: string;
}

/** The options whose label or hint holds every word typed, in any order and case; all of them for empty text. */
export const filterOptions = <T extends SelectOption>(options: readonly T[], text: string): readonly T[] => (text.trim() ? options.filter((o) => tokenMatch(text, o.label, o.hint)) : options);

/** Server search's footer: "Showing 50 of 1,240: type to narrow" when the server holds more matches than it sent. */
export const moreMatches = (shown: number, total: number | null | undefined, capped = false) =>
  typeof total === 'number' && (total > shown || capped) ? `Showing ${shown.toLocaleString('en-IN')} of ${total.toLocaleString('en-IN')}${capped ? '+' : ''}: type to narrow` : undefined;

const POPOVER_AUTO = { popover: 'auto' } as Record<string, string>;
const coarse = () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;

export function SearchSelect({
  value,
  onChange,
  options,
  id,
  ariaLabel,
  placeholder = 'Choose…',
  search = 'auto',
  searchPlaceholder = 'Type to search',
  onSearch,
  loading = false,
  more,
  selectedLabel,
  disabled = false,
  large = false,
  className,
  autoFocus = false,
  busy = false,
  invalid = false,
  describedBy,
}: SearchSelectProps) {
  const ownId = useId();
  const fieldId = id ?? `${ownId}-field`;
  const listId = `${ownId}-list`;
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(-1);
  const popover = supportsPopover();
  const searchable = search === true || (search === 'auto' && (options.length > SEARCH_FROM || !!onSearch));
  // The chosen option's label survives the options changing under it (a server search answers for other text)
  const seen = useRef(new Map<string, SelectOption>());
  for (const o of options) seen.current.set(o.value, o);
  const selected = options.find((o) => o.value === value) ?? seen.current.get(value) ?? (selectedLabel ? { value, label: selectedLabel } : undefined);

  // In memory: filter the deferred text (typing never waits for a redraw). From the server: the options are the answer.
  const deferred = useDeferredValue(query);
  const results = useMemo(() => (onSearch ? options : filterOptions(options, deferred)), [options, deferred, onSearch]);
  const choosable = useCallback((i: number) => !!results[i] && !results[i].disabled, [results]);

  // Server search: once per pause in typing
  const settled = useDebouncedValue(query);
  const onSearchRef = useRef(onSearch);
  onSearchRef.current = onSearch;
  useEffect(() => {
    if (open) onSearchRef.current?.(settled.trim());
  }, [settled, open]);

  const virtual = results.length >= VIRTUAL_FROM;
  const rowHeight = coarse() ? 48 : 36;
  const virtualizer = useVirtualizer({ count: virtual ? results.length : 0, getScrollElement: () => scroller.current, estimateSize: () => rowHeight, overscan: 8 });

  const show = (initial = '') => {
    if (disabled) return;
    setQuery(initial);
    const at = options.findIndex((o) => o.value === value);
    setActive(initial ? 0 : at >= 0 ? at : 0);
    setOpen(true);
  };
  const hide = (returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) button.current?.focus();
  };
  const choose = (i: number) => {
    if (!choosable(i)) return;
    // As a native select: choosing the option already chosen changes nothing
    if (results[i].value !== value) onChange(results[i].value);
    hide(true);
  };

  // The first match is the one Enter takes while typing
  useEffect(() => {
    if (open && deferred) setActive(results.findIndex((o) => !o.disabled));
  }, [deferred, results, open]);

  const place = useCallback(() => {
    if (panel.current && button.current) placePopover(panel.current, button.current, { matchWidth: true, cap: 384 });
  }, []);

  // Show and place the list; keep it in place while the page scrolls or the screen turns
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el) return;
    if (!open) {
      if (popover && el.matches(':popover-open')) el.hidePopover();
      return;
    }
    if (popover && !el.matches(':popover-open')) el.showPopover();
    place();
    (searchable ? input.current : scroller.current)?.focus({ preventScroll: true });
    const vv = window.visualViewport;
    // Placing clears the list's height to measure it, which resets the list's own scroll: a scroll inside the list is
    // not a reason to move it (it made the list jump back to the top on every turn of the wheel)
    const onScroll = (e: Event) => {
      if (!(e.target instanceof Node && el.contains(e.target))) place();
    };
    window.addEventListener('resize', place);
    window.addEventListener('scroll', onScroll, true);
    vv?.addEventListener('resize', place);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', onScroll, true);
      vv?.removeEventListener('resize', place);
    };
  }, [open, place, popover, searchable]);

  // The browser closed it (a click outside, Esc): follow. Without the Popover API, a press outside closes it.
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el) return;
    if (popover) {
      const onToggle = (e: Event) => {
        if ((e as Event & { newState?: string }).newState === 'closed') setOpen(false);
      };
      el.addEventListener('toggle', onToggle);
      return () => el.removeEventListener('toggle', onToggle);
    }
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!el.contains(t) && !button.current?.contains(t)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [popover, open]);

  // Keep the active row in view
  useEffect(() => {
    if (!open || active < 0) return;
    if (virtual) virtualizer.scrollToIndex(active, { align: 'auto' });
    else document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open, virtual, virtualizer, listId]);

  const move = (step: 1 | -1) => {
    if (!results.length) return;
    for (let n = 1; n <= results.length; n++) {
      const i = (((active < 0 ? (step > 0 ? -1 : 0) : active) + step * n) % results.length + results.length) % results.length;
      if (choosable(i)) {
        setActive(i);
        return;
      }
    }
  };
  const edge = (last: boolean) => {
    const order = results.map((_, i) => i);
    const hit = (last ? order.reverse() : order).find(choosable);
    if (hit !== undefined) setActive(hit);
  };

  const onListKeys = (e: KeyboardEvent<HTMLElement>) => {
    const k = e.key;
    if (k === 'ArrowDown') move(1);
    else if (k === 'ArrowUp') move(-1);
    else if ((k === 'Home' || k === 'End') && (!searchable || e.ctrlKey)) edge(k === 'End');
    else if (k === 'PageDown' || k === 'PageUp') {
      const step = k === 'PageDown' ? 8 : -8;
      setActive((a) => Math.max(0, Math.min(results.length - 1, (a < 0 ? 0 : a) + step)));
    } else if (k === 'Enter') choose(active);
    else if (k === 'Escape') hide(true);
    else if (k === 'Tab') {
      hide(false);
      return; // Tab moves on as usual
    } else if (!searchable && k.length === 1 && /\S/.test(k) && !e.ctrlKey && !e.altKey && !e.metaKey) {
      // No search box: a letter jumps to the next option starting with it
      const letter = k.toLowerCase();
      const order = [...results.keys()].slice(active + 1).concat([...results.keys()].slice(0, active + 1));
      const hit = order.find((i) => choosable(i) && results[i].label.toLowerCase().startsWith(letter));
      if (hit !== undefined) setActive(hit);
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const option = (o: SelectOption, i: number, style?: CSSProperties, measure?: (el: Element | null) => void) => (
    <div
      key={o.value}
      id={`${listId}-${i}`}
      ref={measure}
      data-index={i}
      style={style}
      role="option"
      aria-selected={o.value === value}
      aria-disabled={o.disabled || undefined}
      onMouseMove={() => choosable(i) && active !== i && setActive(i)}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => choose(i)}
      className={cx(
        'flex select-none items-center gap-2 rounded-lg px-2.5 py-2 [@media(pointer:coarse)]:min-h-[48px]',
        o.disabled ? 'cursor-not-allowed text-slate-400' : 'cursor-pointer text-slate-800',
        i === active && 'bg-slate-100',
      )}
    >
      <span className="min-w-0 flex-1">
        <span className={cx('block break-words', o.value === value && 'font-semibold text-slate-900')}>{o.label}</span>
        {o.hint && <span className="block text-xs text-slate-500 [overflow-wrap:anywhere]">{o.hint}</span>}
      </span>
      {o.value === value && <Check className="h-4 w-4 shrink-0 text-brand-600" aria-hidden />}
    </div>
  );

  return (
    <>
      <button
        ref={button}
        id={fieldId}
        type="button"
        disabled={disabled}
        // A select-only combobox (the ARIA pattern): its name comes from the <label htmlFor> or ariaLabel, and its text is
        // the chosen value, so a screen reader says both ("Role, combobox, Billing Counter Operator")
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onClick={() => (open ? hide(false) : show())}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            show();
          } else if (searchable && e.key.length === 1 && /\S/.test(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey) {
            // Typing on the closed field starts the search with that letter
            e.preventDefault();
            show(e.key);
          }
        }}
        data-autofocus={autoFocus || undefined}
        aria-busy={busy || undefined}
        // `border`: the forms plugin gives a border width to real inputs only, and this is a button
        className={cx(large ? 'input-lg' : 'input', 'flex items-center gap-2 border text-left disabled:cursor-not-allowed', className)}
      >
        {/* One line, as a native select: a long choice ends in "…" inside the field's fixed height (it wrapped over the label
            above before, 26 Nov 2026), and the whole text is in the tooltip and in the open list, which wraps */}
        <span className={cx('min-w-0 flex-1 truncate', !selected && 'text-slate-500')} title={selected?.label ?? undefined}>
          {selected?.label ?? placeholder}
        </span>
        <ChevronDown className={cx('h-4 w-4 shrink-0 text-slate-500 transition-transform', open && 'rotate-180')} aria-hidden />
      </button>
      <div
        ref={panel}
        // Inside a <label>, a click in the list must not reach the label (it would press the field again and reopen it)
        onClick={(e) => e.stopPropagation()}
        {...(popover ? POPOVER_AUTO : {})}
        className={cx(
          // `flex` only while open: a display class would beat the browser's own rule that hides a closed popover
          'popover-motion fixed m-0 flex-col overflow-hidden rounded-xl border-0 bg-white p-0 text-sm shadow-lift ring-1 ring-slate-900/10',
          open ? 'flex' : 'hidden',
          !popover && 'z-[60]',
        )}
      >
        {searchable && (
          <div className="flex shrink-0 items-center gap-2 border-b border-slate-100 px-2.5">
            <Search className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
            <input
              ref={input}
              type="search"
              role="combobox"
              aria-expanded={open}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
              aria-label={`Search ${ariaLabel ?? 'the options'}`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onListKeys}
              placeholder={searchPlaceholder}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              // 16 px on phones, so the page does not zoom in when the box takes focus
              className="h-10 min-w-0 flex-1 border-0 bg-transparent px-0 text-base text-slate-900 placeholder:text-slate-500 focus:ring-0 sm:text-sm [@media(pointer:coarse)]:h-12"
            />
            {loading && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-slate-400" aria-label="Searching" />}
          </div>
        )}
        <div
          ref={scroller}
          id={listId}
          role="listbox"
          tabIndex={searchable ? -1 : 0}
          aria-label={ariaLabel}
          aria-activedescendant={!searchable && active >= 0 ? `${listId}-${active}` : undefined}
          onKeyDown={searchable ? undefined : onListKeys}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1 focus:outline-none"
        >
          {results.length === 0 ? (
            <p className="px-2.5 py-3 text-slate-500" role="status">
              {loading ? 'Searching…' : query.trim() ? `Nothing matches “${query.trim()}”.` : 'Nothing to choose.'}
            </p>
          ) : virtual ? (
            <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
              {virtualizer.getVirtualItems().map((row) =>
                option(results[row.index], row.index, { position: 'absolute', top: 0, left: 0, width: '100%', transform: `translateY(${row.start}px)` }, virtualizer.measureElement),
              )}
            </div>
          ) : (
            results.map((o, i) =>
              o.group && o.group !== results[i - 1]?.group ? (
                <Fragment key={`${o.group}:${o.value}`}>
                  {/* A heading, not an option: arrow keys skip it, and each option still says its own name */}
                  <div aria-hidden="true" className={cx('select-none px-2.5 pb-1 text-label-sm font-semibold uppercase tracking-wider text-slate-500', i === 0 ? 'pt-1.5' : 'pt-3')}>
                    {o.group}
                  </div>
                  {option(o, i)}
                </Fragment>
              ) : (
                option(o, i)
              ),
            )
          )}
        </div>
        {searchable && results.length > 0 && query.trim() && !onSearch && (
          <p className="shrink-0 border-t border-slate-100 px-3 py-1.5 text-[11px] text-slate-500" aria-live="polite">
            {results.length.toLocaleString('en-IN')} of {options.length.toLocaleString('en-IN')}
          </p>
        )}
        {onSearch && more && (
          <p className="shrink-0 border-t border-slate-100 px-3 py-1.5 text-[11px] text-slate-500" aria-live="polite">
            {more}
          </p>
        )}
      </div>
    </>
  );
}
