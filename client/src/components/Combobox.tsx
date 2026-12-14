// Keyboard-first type-ahead: ArrowUp/ArrowDown to move, Enter to pick, Escape to close.
// The list renders in a portal with fixed positioning so scrolling tables, overflow-hidden
// cards and modals cannot clip it. It fades in a few pixels from the box (`animate-pop-in`, away from the box whether it
// opens below or above), keeps its scroll to itself (overscroll-contain), and the box turns off the browser's own
// suggestions, correction and capitals, so no browser list covers this one.
import { forwardRef, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cx } from './ui';

interface ComboboxProps<T> {
  options: T[];
  value: T | null;
  getKey: (o: T) => string;
  getLabel: (o: T) => string;
  renderOption: (o: T, active: boolean) => ReactNode;
  filter: (o: T, query: string) => boolean;
  /** Filters and orders the options in one go (e.g. an exact product code first); overrides `filter`. */
  search?: (options: T[], query: string) => T[];
  onSelect: (o: T) => void;
  placeholder?: string;
  /** The field's name for screen readers; without one, the placeholder names it (a field must never go unnamed). */
  ariaLabel?: string;
  className?: string;
  inputClassName?: string;
  /** Called when Enter is pressed while the list is closed (e.g. advance to the next field). */
  onEnterClosed?: () => void;
  autoFocus?: boolean;
  /** Server search: called with the typed text whenever it changes ('' once a choice is made or the list closes). */
  onQueryChange?: (query: string) => void;
  /** Server search: the read behind the options, so an empty list says it is still loading, or could not load, and not "No matches". */
  source?: { isLoading: boolean; isError: boolean };
}

/** What an empty list says. */
export const emptyListText = (source?: ComboboxProps<unknown>['source']) =>
  source?.isError ? 'Could not load the list. Type again to retry; if it keeps happening, tell support.' : source?.isLoading ? 'Loading…' : 'No matches';

function ComboboxInner<T>(
  { options, value, getKey, getLabel, renderOption, filter, search, onSelect, placeholder, ariaLabel, className, inputClassName, onEnterClosed, autoFocus, onQueryChange, source }: ComboboxProps<T>,
  ref: React.ForwardedRef<HTMLInputElement>,
) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  // The list's id, so a screen reader knows which list the box controls and which option is active
  const listId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [pos, setPos] = useState<CSSProperties | null>(null);
  const results = open ? (search ? search(options, query) : options.filter((o) => filter(o, query))).slice(0, 12) : [];

  const setRefs = useCallback(
    (el: HTMLInputElement | null) => {
      inputRef.current = el;
      if (typeof ref === 'function') ref(el);
      else if (ref) ref.current = el;
    },
    [ref],
  );

  // Anchor the list to the input; flip above it when there is no room below. The list is at least 280 px wide where the
  // screen allows (product names stay readable) and never wider than the screen less an 8 px margin each side, so it can
  // never cause sideways scrolling, from a 320 px phone up. Heights use the visual viewport, which shrinks when a phone's
  // keyboard opens (the layout viewport does not).
  const place = useCallback(() => {
    const r = inputRef.current?.getBoundingClientRect();
    if (!r) return;
    const viewWidth = document.documentElement.clientWidth || window.innerWidth;
    const viewHeight = window.visualViewport?.height ?? window.innerHeight;
    const width = Math.min(viewWidth - 16, Math.max(r.width, 280));
    const left = Math.max(8, Math.min(r.left, viewWidth - width - 8));
    const below = viewHeight - r.bottom;
    const above = r.top;
    if (below < 240 && above > below) {
      setPos({ left, width, bottom: window.innerHeight - r.top + 4, maxHeight: Math.max(120, Math.min(288, above - 12)) });
    } else {
      setPos({ left, width, top: r.bottom + 4, maxHeight: Math.max(120, Math.min(288, below - 12)) });
    }
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    place();
    const vv = window.visualViewport;
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    vv?.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
      vv?.removeEventListener('resize', place);
    };
  }, [open, place]);

  useEffect(() => setActive(0), [query, open]);
  useEffect(() => {
    listRef.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  // Server search: the typed text goes out on each change (the screen debounces it); read through a ref, so an inline
  // callback does not fire it again on every render
  const queryChange = useRef(onQueryChange);
  queryChange.current = onQueryChange;
  useEffect(() => {
    queryChange.current?.(query);
  }, [query]);

  const pick = (o: T) => {
    onSelect(o);
    setOpen(false);
    setQuery('');
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) setOpen(true);
      else setActive((a) => Math.min(a + 1, results.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter') {
      if (open && results[active]) {
        e.preventDefault();
        pick(results[active]);
      } else if (!open && onEnterClosed) {
        e.preventDefault();
        onEnterClosed();
      }
    } else if (e.key === 'Escape') {
      // With the list open, Esc closes the list only: not the dialog the picker sits in, nor the screen (Back)
      if (open) {
        e.preventDefault();
        e.stopPropagation();
      }
      setOpen(false);
      setQuery('');
    }
  };

  return (
    <div className={cx('relative', className)}>
      <input
        ref={setRefs}
        autoFocus={autoFocus}
        className={cx('input', inputClassName)}
        placeholder={placeholder}
        aria-label={ariaLabel ?? placeholder}
        value={open ? query : value ? getLabel(value) : ''}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={(e) => e.target.select()}
        onClick={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={onKeyDown}
        role="combobox"
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && results[active] ? `${listId}-${active}` : undefined}
        aria-expanded={open}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
      />
      {open &&
        pos &&
        createPortal(
          <ul
            ref={listRef}
            // Opened above the box (pos.bottom set) it rises into place; below, it drops a few pixels into place
            style={{ position: 'fixed', ...pos, '--pop-from': pos.bottom !== undefined ? '4px' : '-4px' } as CSSProperties}
            className="z-[70] animate-pop-in overflow-y-auto overscroll-contain break-words rounded-lg border border-slate-200 bg-white py-1 shadow-lg"
            role="listbox"
            id={listId}
          >
            {results.length === 0 && <li className="px-3 py-2 text-sm text-slate-500">{emptyListText(source)}</li>}
            {results.map((o, i) => (
              <li
                key={getKey(o)}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(o);
                }}
                onMouseEnter={() => setActive(i)}
                // A finger-sized row on touch screens, the dense row with a mouse
                className={cx('cursor-pointer px-3 py-1.5 text-sm [@media(pointer:coarse)]:py-3', i === active ? 'bg-brand-50' : '')}
              >
                {renderOption(o, i === active)}
              </li>
            ))}
          </ul>,
          // Inside a modal the list belongs to the dialog: one drawn on the page body sits under the dialog's top layer
          inputRef.current?.closest('dialog') ?? document.body,
        )}
    </div>
  );
}

export const Combobox = forwardRef(ComboboxInner) as <T>(
  props: ComboboxProps<T> & { ref?: React.ForwardedRef<HTMLInputElement> },
) => ReturnType<typeof ComboboxInner>;

/** Every whitespace-separated token must appear somewhere in the haystack. */
export const tokenMatch = (query: string, ...fields: (string | null | undefined)[]) => {
  const hay = fields.join(' ').toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((t) => hay.includes(t));
};
