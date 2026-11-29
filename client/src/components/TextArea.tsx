// The app's one multi-line text box (27 Nov 2026, owner's review: fixed-height boxes that scrolled inside themselves looked
// cramped, and every screen sized its own). It grows with what is typed, from `minRows` up to `maxRows`, so a note or a
// guide paragraph is read whole and the page keeps the one scrollbar (index.css); only past `maxRows` does the box scroll.
// Browsers that know CSS `field-sizing: content` size it themselves; the others are measured after each change and on
// resize. With `maxLength` it shows "n of max" under the box, said to screen readers only near the end.
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, type TextareaHTMLAttributes } from 'react';
import { cx } from './ui';

export interface TextAreaProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'rows'> {
  /** Rows shown when empty (default 3). */
  minRows?: number;
  /** Rows it grows to before it scrolls (default 16). */
  maxRows?: number;
  /** Monospaced (code, lists of names). */
  mono?: boolean;
  /** Larger text and touch height (godown, security and driver desks). */
  large?: boolean;
  /** Show "n of max" under the box when `maxLength` is set (default true). */
  counter?: boolean;
}

const LINE = 24; // leading-6
const PAD = 16; // py-2, top and bottom

/** The height for this content between the row limits, from the box's own scroll height (border included). */
export function grownHeight(scrollHeight: number, border: number, minRows: number, maxRows: number): number {
  const min = minRows * LINE + PAD + border;
  const max = maxRows * LINE + PAD + border;
  return Math.min(max, Math.max(min, scrollHeight + border));
}

/** "120 of 500", or null without a limit. */
export const countText = (length: number, max: number | undefined) => (max ? `${length.toLocaleString('en-IN')} of ${max.toLocaleString('en-IN')}` : null);

const supportsFieldSizing = () => typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('field-sizing', 'content');

export const TextArea = forwardRef<HTMLTextAreaElement, TextAreaProps>(function TextArea(
  { minRows = 3, maxRows = 16, mono, large, counter = true, className, style, maxLength, value, defaultValue, onChange, id, ...rest },
  ref,
) {
  const box = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref, () => box.current as HTMLTextAreaElement, []);
  const native = useRef<boolean | null>(null);

  const fit = useCallback(() => {
    const el = box.current;
    if (!el) return;
    if (native.current === null) native.current = supportsFieldSizing();
    if (native.current) return;
    const cs = getComputedStyle(el);
    const border = parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth);
    el.style.height = 'auto';
    el.style.height = `${grownHeight(el.scrollHeight, border, minRows, maxRows)}px`;
  }, [minRows, maxRows]);

  // After every change of the text (typed, or set by the screen), before it is painted
  useLayoutEffect(fit, [fit, value]);
  useEffect(() => {
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [fit]);

  const length = typeof value === 'string' ? value.length : typeof defaultValue === 'string' ? defaultValue.length : 0;
  const count = counter ? countText(length, maxLength) : null;
  const near = !!maxLength && length >= maxLength * 0.9;

  return (
    <>
      <textarea
        ref={box}
        id={id}
        rows={minRows}
        maxLength={maxLength}
        value={value}
        defaultValue={defaultValue}
        onChange={(e) => {
          onChange?.(e);
          if (value === undefined) fit();
        }}
        className={cx('input resize-none overflow-y-auto py-2 leading-6 [field-sizing:content]', mono && 'font-mono text-[13px]', large && 'text-base', className)}
        style={{ minHeight: `${minRows * LINE + PAD + 2}px`, maxHeight: `${maxRows * LINE + PAD + 2}px`, ...style }}
        {...rest}
      />
      {count && (
        // A span, not a p: some screens put the box inside its <label>, where a p is not allowed
        <span className={cx('mt-1 block text-right text-xs tabular-nums', near ? 'text-amber-700' : 'text-slate-400')} aria-live={near ? 'polite' : 'off'}>
          {count}
        </span>
      )}
    </>
  );
});
