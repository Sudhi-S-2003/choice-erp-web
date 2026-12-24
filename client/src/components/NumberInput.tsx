// The one number box, for quantities, rates and amounts: <input type="number"> with the things every screen wanted.
//
//   <NumberInput value={qty} onChange={(e) => setQty(e.target.value)} min={0} step="0.001" className="text-right" />
//   <NumberInput large value={odometer} onChange={…} step={1} selectOnFocus aria-label="Odometer" />
//
// - The mouse wheel never changes the number: turning it over a box that has focus takes the focus away, so the page
//   scrolls as the person meant and a quantity is never changed by a stray turn.
// - The phone's keypad fits the number: `decimal` (with a point), or `numeric` (digits only) when `step` is a whole
//   number. An `inputMode` passed in wins.
// - No spinner arrows (the keyboard's Up and Down still step the number, as in any number box).
// - `selectOnFocus` selects the number when the box takes focus, so typing replaces it.
// - It keeps the field's look: `.input` (or `.input-lg` with `large`, the phone desks' 48 px box) plus `className`.
// Every other prop goes to the <input>, and the ref reaches it.
import { forwardRef, useRef, type FocusEvent, type InputHTMLAttributes, type MouseEvent, type WheelEvent } from 'react';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export interface NumberInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  /** The phone desks' 48 px box (`.input-lg`). */
  large?: boolean;
  /** Select the number when the box takes focus, so typing replaces it. */
  selectOnFocus?: boolean;
}

/** The keypad for a step: digits only when the step is a whole number (1, "5"), a decimal point otherwise (and for none). */
export function inputModeFor(step: InputHTMLAttributes<HTMLInputElement>['step']): 'decimal' | 'numeric' {
  if (step === undefined || step === null || step === '' || step === 'any') return 'decimal';
  const n = Number(step);
  return Number.isInteger(n) && n > 0 ? 'numeric' : 'decimal';
}

export const NumberInput = forwardRef<HTMLInputElement, NumberInputProps>(function NumberInput({ large = false, selectOnFocus = false, className, inputMode, step, onWheel, onFocus, onMouseUp, ...props }, ref) {
  // A click that gave the box focus: its mouse-up must not undo the selection (Safari does)
  const justFocused = useRef(false);

  const focus = (e: FocusEvent<HTMLInputElement>) => {
    onFocus?.(e);
    if (!selectOnFocus) return;
    const el = e.currentTarget;
    el.select();
    justFocused.current = true;
    const was = el.value;
    // Again after a click has placed the caret; not once something is typed, or the next digit would replace it
    requestAnimationFrame(() => {
      if (document.activeElement === el && el.value === was) el.select();
    });
  };

  const mouseUp = (e: MouseEvent<HTMLInputElement>) => {
    onMouseUp?.(e);
    if (justFocused.current) {
      justFocused.current = false;
      e.preventDefault();
    }
  };

  const wheel = (e: WheelEvent<HTMLInputElement>) => {
    onWheel?.(e);
    // Before the browser acts on the wheel: without focus it does not change the number, and the page scrolls instead
    if (document.activeElement === e.currentTarget) e.currentTarget.blur();
  };

  return (
    <input
      ref={ref}
      type="number"
      step={step}
      inputMode={inputMode ?? inputModeFor(step)}
      onWheel={wheel}
      onFocus={focus}
      onMouseUp={mouseUp}
      {...props}
      className={cx(
        large ? 'input-lg' : 'input',
        // No spinner arrows in any browser (index.css hides WebKit's; Firefox needs the textfield look)
        '[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none',
        className,
      )}
    />
  );
});
