// Keyboard-first type-ahead: ArrowUp/ArrowDown to move, Enter to pick, Escape to close.
// The list renders in a portal with fixed positioning so scrolling tables, overflow-hidden
// cards and modals cannot clip it.
import { forwardRef, useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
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
  className?: string;
  inputClassName?: string;
  /** Called when Enter is pressed while the list is closed (e.g. advance to the next field). */
  onEnterClosed?: () => void;
  autoFocus?: boolean;
}

function ComboboxInner<T>(
  { options, value, getKey, getLabel, renderOption, filter, search, onSelect, placeholder, className, inputClassName, onEnterClosed, autoFocus }: ComboboxProps<T>,
  ref: React.ForwardedRef<HTMLInputElement>,
) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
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

  // Anchor the list to the input; flip above it when there is no room below.
  const place = useCallback(() => {
    const r = inputRef.current?.getBoundingClientRect();
    if (!r) return;
    const width = Math.max(r.width, 352);
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
    const below = window.innerHeight - r.bottom;
    const above = r.top;
    if (below < 240 && above > below) {
      setPos({ left, width, bottom: window.innerHeight - r.top + 4, maxHeight: Math.min(288, above - 12) });
    } else {
      setPos({ left, width, top: r.bottom + 4, maxHeight: Math.min(288, below - 12) });
    }
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open, place]);

  useEffect(() => setActive(0), [query, open]);
  useEffect(() => {
    listRef.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [active]);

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
        aria-expanded={open}
        autoComplete="off"
      />
      {open &&
        pos &&
        createPortal(
          <ul
            ref={listRef}
            style={{ position: 'fixed', ...pos }}
            className="z-[70] overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg"
            role="listbox"
          >
            {results.length === 0 && <li className="px-3 py-2 text-sm text-slate-500">No matches</li>}
            {results.map((o, i) => (
              <li
                key={getKey(o)}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(o);
                }}
                onMouseEnter={() => setActive(i)}
                className={cx('cursor-pointer px-3 py-1.5 text-sm', i === active ? 'bg-blue-50' : '')}
              >
                {renderOption(o, i === active)}
              </li>
            ))}
          </ul>,
          document.body,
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
