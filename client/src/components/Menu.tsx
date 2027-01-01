// A button and its list: the profile menu, row actions, the role switch. The list uses the browser's popover (top layer;
// a click outside or Esc closes it). Keys: Enter, Space or Down open on the first item, Up on the last; Up, Down, Home, End
// move; a letter jumps to the next item starting with it; Enter chooses; Esc closes and returns focus to the button.
// The list fades in a few pixels from its button (index.css `.popover-motion`) and closes at once; it contains its own
// scroll (overscroll-contain). A disabled item says why in its second line, on screen (no native title tooltip).
import { useCallback, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { placePopover } from './popoverPlace';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export interface MenuItem {
  key: string;
  label: ReactNode;
  /** For the letter jump and screen readers, when the label is not plain text. */
  text?: string;
  hint?: ReactNode;
  icon?: ReactNode;
  onSelect?: () => void;
  /** Shown, not chosen, with the reason in words ("You don't have access"). */
  disabled?: boolean;
  reason?: string;
  tone?: 'danger';
  /** A heading or a line between groups: not chosen. */
  kind?: 'heading' | 'separator';
}

interface MenuProps {
  /** The button's content. */
  label: ReactNode;
  /** The button's name for screen readers, when its content is not words. */
  ariaLabel?: string;
  items: MenuItem[];
  align?: 'start' | 'end';
  buttonClassName?: string;
  width?: string;
}

const choosable = (i: MenuItem) => !i.kind && !i.disabled;

/** React 18's types do not know the `popover` attribute yet; React passes it to the element as it is. */
const POPOVER_AUTO = { popover: 'auto' } as Record<string, string>;

/**
 * The look of a menu button that sits beside the page's other buttons ("Actions"): a secondary button, 48 px under a finger. One
 * style (29 Nov 2026: four screens each carried their own copy, two of them 36 px on a touch screen).
 */
export const MENU_BUTTON =
  'inline-flex h-9 items-center rounded-xl bg-white px-3.5 text-sm font-semibold text-slate-700 shadow-sm ring-1 ring-inset ring-slate-300 hover:bg-slate-50 [@media(pointer:coarse)]:h-12';

export function Menu({ label, ariaLabel, items, align = 'end', buttonClassName, width = 'w-72' }: MenuProps) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const supportsPopover = typeof HTMLElement !== 'undefined' && 'popover' in HTMLElement.prototype;

  const indexes = items.map((item, i) => (choosable(item) ? i : -1)).filter((i) => i >= 0);

  const show = (at: 'first' | 'last') => {
    setActive(at === 'first' ? (indexes[0] ?? -1) : (indexes[indexes.length - 1] ?? -1));
    setOpen(true);
  };
  const hide = (returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) button.current?.focus();
  };

  // Place the list under its button, kept inside the screen (components/popoverPlace.ts)
  const place = useCallback(() => {
    if (list.current && button.current) placePopover(list.current, button.current, { align });
  }, [align]);

  // Keep the popover in step with `open`, and in place while the page scrolls or the screen turns or resizes
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    if (!open) {
      if (supportsPopover && el.matches(':popover-open')) el.hidePopover();
      return;
    }
    if (supportsPopover && !el.matches(':popover-open')) el.showPopover();
    place();
    el.focus();
    const vv = window.visualViewport;
    // A scroll inside the list itself must not re-place it: placing clears its height to measure, which resets its scroll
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
  }, [open, place, supportsPopover]);

  // The browser closed it (a click outside, Esc): follow
  useLayoutEffect(() => {
    const el = list.current;
    if (!el || !supportsPopover) return;
    const onToggle = (e: Event) => {
      if ((e as Event & { newState?: string }).newState === 'closed') setOpen(false);
    };
    el.addEventListener('toggle', onToggle);
    return () => el.removeEventListener('toggle', onToggle);
  }, [supportsPopover]);

  const choose = (i: number) => {
    const item = items[i];
    if (!item || !choosable(item)) return;
    hide(true);
    item.onSelect?.();
  };

  const move = (from: number, step: 1 | -1) => {
    if (!indexes.length) return;
    const at = indexes.indexOf(from);
    const nextAt = at < 0 ? (step > 0 ? 0 : indexes.length - 1) : (at + step + indexes.length) % indexes.length;
    setActive(indexes[nextAt]);
  };

  const onListKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const key = e.key;
    if (key === 'ArrowDown') move(active, 1);
    else if (key === 'ArrowUp') move(active, -1);
    else if (key === 'Home') setActive(indexes[0] ?? -1);
    else if (key === 'End') setActive(indexes[indexes.length - 1] ?? -1);
    else if (key === 'Enter' || key === ' ') choose(active);
    else if (key === 'Escape') hide(true);
    else if (key === 'Tab') {
      hide(false);
      return; // Tab moves on as usual
    } else if (key.length === 1 && /\S/.test(key) && !e.ctrlKey && !e.altKey && !e.metaKey) {
      const letter = key.toLowerCase();
      const start = indexes.indexOf(active);
      const order = [...indexes.slice(start + 1), ...indexes.slice(0, start + 1)];
      const hit = order.find((i) => (items[i].text ?? (typeof items[i].label === 'string' ? (items[i].label as string) : '')).toLowerCase().startsWith(letter));
      if (hit !== undefined) setActive(hit);
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={id}
        aria-label={ariaLabel}
        onClick={() => (open ? hide(false) : show('first'))}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            show('first');
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            show('last');
          }
        }}
        className={cx('focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500', buttonClassName)}
      >
        {label}
      </button>
      <div
        ref={list}
        id={id}
        role="menu"
        tabIndex={-1}
        {...(supportsPopover ? POPOVER_AUTO : {})}
        aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined}
        onKeyDown={onListKey}
        className={cx(
          // Height and edges are set when it opens (place); overscroll-contain keeps a long list from scrolling the page
          'popover-motion fixed m-0 overflow-y-auto overscroll-contain rounded-xl border-0 bg-white p-1 text-sm normal-case tracking-normal text-slate-700 shadow-lift ring-1 ring-slate-900/10 focus:outline-none',
          !supportsPopover && !open && 'hidden',
          !supportsPopover && 'z-[60]',
          width,
        )}
      >
        {items.map((item, i) => {
          if (item.kind === 'separator') return <div key={item.key} role="separator" className="my-1 h-px bg-slate-100" />;
          if (item.kind === 'heading')
            return (
              <div key={item.key} role="presentation" className="px-3 pb-1 pt-2 text-label-sm font-semibold uppercase tracking-wider text-slate-500">
                {item.label}
              </div>
            );
          return (
            <div
              key={item.key}
              id={`${id}-${i}`}
              role="menuitem"
              aria-disabled={item.disabled || undefined}
              onMouseEnter={() => choosable(item) && setActive(i)}
              onClick={() => choose(i)}
              className={cx(
                'flex select-none items-start gap-2.5 rounded-lg px-3 py-2 [@media(pointer:coarse)]:min-h-[48px] [@media(pointer:coarse)]:items-center',
                item.disabled ? 'cursor-not-allowed' : 'cursor-pointer',
                i === active && 'bg-slate-100',
                item.disabled ? 'text-slate-400' : item.tone === 'danger' ? 'text-rose-700' : 'text-slate-700',
              )}
            >
              {item.icon && <span className="mt-0.5 shrink-0 text-slate-400">{item.icon}</span>}
              <span className="min-w-0 flex-1">
                <span className="block truncate">{item.label}</span>
                {(item.hint || (item.disabled && item.reason)) && <span className="block text-xs text-slate-500">{item.disabled ? item.reason : item.hint}</span>}
              </span>
            </div>
          );
        })}
      </div>
    </>
  );
}
