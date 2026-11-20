// A free-text box with suggestions, in place of <input list> + <datalist>, whose list looks and works differently in each
// browser (and not at all in some). Any text is allowed; the list only offers what has been used before.
//
//   <label htmlFor="item-group" className="label">Group</label>
//   <SuggestInput id="item-group" value={f.group} onChange={(group) => setF({ ...f, group })} suggestions={groups} />
//
// - Typing opens the list, filtered as you type: every word typed must appear in the suggestion, in any order (as in
//   SearchSelect), those that start with the text first. A click on the box, or Down, shows the list too.
// - Up and Down move through it (wrapping), Enter takes the one marked, Esc closes the list (a second Esc is the dialog's
//   or the screen's), Tab moves on and leaves the text as typed. Enter with nothing marked keeps the text and goes on as
//   Enter always does (next field, or submit).
// - The list sits in the browser's top layer (Popover API), so a dialog, a card or a scroll box never clips it; rows are
//   48 px on touch screens.
// Name it with <label htmlFor={id}> or `ariaLabel`. Other input props (name, maxLength, required, autoFocus …) pass
// through, and the ref reaches the <input>.
import { forwardRef, useCallback, useId, useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type InputHTMLAttributes, type KeyboardEvent } from 'react';
import { tokenMatch } from './Combobox';
import { placePopover, supportsPopover } from './popoverPlace';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/** React 18's types do not know the `popover` attribute yet. Manual: a click back into the box must not close the list. */
const POPOVER_MANUAL = { popover: 'manual' } as Record<string, string>;

/** At most this many suggestions show at once; typing narrows the rest. */
export const SUGGEST_LIMIT = 50;

export interface SuggestInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'list' | 'role'> {
  value: string;
  onChange: (value: string) => void;
  /** What to offer: used values, in the order to show them. Repeats and blanks are dropped. */
  suggestions: readonly string[];
  /** The box's name for screen readers when no <label> names it. */
  ariaLabel?: string;
  /** The phone desks' 48 px box (`.input-lg`). */
  large?: boolean;
}

/**
 * The suggestions for the text: every word typed must appear (in any order and case), those that start with the text
 * first, each once, never the text itself (nothing to suggest), at most `limit`. Empty text offers them all.
 */
export function filterSuggestions(suggestions: readonly string[], text: string, limit = SUGGEST_LIMIT): string[] {
  const q = text.trim().toLowerCase();
  const seen = new Set<string>();
  const first: string[] = [];
  const rest: string[] = [];
  for (const s of suggestions) {
    const key = s.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    if (key === q) continue;
    if (q && !tokenMatch(q, s)) continue;
    (q && key.startsWith(q) ? first : rest).push(s);
  }
  return first.concat(rest).slice(0, limit);
}

/** What a key does with the list: mark another suggestion (opening the list), take the marked one, close, or nothing. */
export type SuggestStep = { move: number } | { pick: number } | { close: true } | null;

export function suggestKey(key: string, open: boolean, active: number, count: number): SuggestStep {
  if (key === 'ArrowDown') {
    if (!count) return null;
    return { move: !open || active < 0 ? 0 : (active + 1) % count };
  }
  if (key === 'ArrowUp') {
    if (!count) return null;
    return { move: !open || active <= 0 ? count - 1 : active - 1 };
  }
  if (key === 'Enter') return open && active >= 0 && active < count ? { pick: active } : null;
  if (key === 'Escape') return open ? { close: true } : null;
  return null;
}

export const SuggestInput = forwardRef<HTMLInputElement, SuggestInputProps>(function SuggestInput(
  { value, onChange, suggestions, id, ariaLabel, placeholder, className, disabled, large = false, onKeyDown, onBlur, onClick, ...props },
  ref,
) {
  const ownId = useId();
  const listId = `${ownId}-list`;
  const input = useRef<HTMLInputElement | null>(null);
  const panel = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const popover = supportsPopover();
  const results = useMemo(() => filterSuggestions(suggestions, value), [suggestions, value]);
  const shown = open && !disabled && results.length > 0;

  const setRefs = useCallback(
    (el: HTMLInputElement | null) => {
      input.current = el;
      if (typeof ref === 'function') ref(el);
      else if (ref) ref.current = el;
    },
    [ref],
  );

  const close = () => {
    setOpen(false);
    setActive(-1);
  };
  const pick = (i: number) => {
    const s = results[i];
    if (s === undefined) return;
    if (s !== value) onChange(s);
    close();
  };

  const place = useCallback(() => {
    if (panel.current && input.current) placePopover(panel.current, input.current, { matchWidth: true, cap: 288 });
  }, []);

  // Show, hide and place the list; again when its length changes, and while the page scrolls or the screen turns
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el) return;
    if (!shown) {
      if (popover && el.matches(':popover-open')) el.hidePopover();
      return;
    }
    if (popover && !el.matches(':popover-open')) el.showPopover();
    place();
    const vv = window.visualViewport;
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
  }, [shown, results.length, place, popover]);

  // Keep the marked suggestion in view
  useLayoutEffect(() => {
    if (shown && active >= 0) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [shown, active, listId]);

  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    onKeyDown?.(e);
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.nativeEvent.isComposing) return;
    const step = suggestKey(e.key, shown, active, results.length);
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    if ('move' in step) {
      setOpen(true);
      setActive(step.move);
    } else if ('pick' in step) pick(step.pick);
    else close();
  };

  const blur = (e: FocusEvent<HTMLInputElement>) => {
    close();
    onBlur?.(e);
  };

  return (
    <>
      <input
        ref={setRefs}
        id={id}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={shown}
        aria-controls={listId}
        aria-activedescendant={shown && active >= 0 ? `${listId}-${active}` : undefined}
        aria-label={ariaLabel}
        autoComplete="off"
        placeholder={placeholder}
        disabled={disabled}
        {...props}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onKeyDown={keys}
        onBlur={blur}
        onClick={(e) => {
          onClick?.(e);
          setOpen(true);
        }}
        className={cx(large ? 'input-lg' : 'input', className)}
      />
      <ul
        ref={panel}
        id={listId}
        role="listbox"
        aria-label={ariaLabel ? `${ariaLabel}: suggestions` : 'Suggestions'}
        {...(popover ? POPOVER_MANUAL : {})}
        className={cx(
          'popover-motion scroll-thin fixed m-0 list-none overflow-y-auto overscroll-contain rounded-xl border-0 bg-white p-1 text-sm text-slate-800 shadow-lift ring-1 ring-slate-900/10',
          // No display class while shown: it would beat the browser's own rule that hides a closed popover
          !shown && 'hidden',
          !popover && 'z-[60]',
        )}
      >
        {shown &&
          results.map((s, i) => (
            <li
              key={s}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              // The box keeps focus (and the list stays) while a suggestion is pressed
              onMouseDown={(e) => e.preventDefault()}
              onMouseMove={() => active !== i && setActive(i)}
              onClick={() => pick(i)}
              className={cx('cursor-pointer select-none break-words rounded-lg px-2.5 py-2 [@media(pointer:coarse)]:flex [@media(pointer:coarse)]:min-h-[48px] [@media(pointer:coarse)]:items-center', i === active && 'bg-slate-100')}
            >
              {s}
            </li>
          ))}
      </ul>
    </>
  );
});
