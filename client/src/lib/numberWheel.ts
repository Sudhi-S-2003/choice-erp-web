// A mouse wheel turned over a focused number field must scroll the page, never change the figure: Chrome and Edge step a
// focused <input type="number"> up or down with the wheel, so a quantity or an amount could change while someone only meant
// to scroll the form. Installed once for the whole app (main.tsx): on a wheel over the focused number field, the field is
// blurred first, so the browser scrolls the page instead. Typing, the arrow keys and touch are untouched. (Firefox's own
// spinners are hidden in index.css; Chrome's were already.)

type WheelTarget = EventTarget & {
  matches?: (selector: string) => boolean;
  blur?: () => void;
  ownerDocument?: { activeElement: unknown } | null;
};

/** For one wheel event: blurs the target when it is the focused number field. True when it did. */
export function numberWheelGuard(event: Pick<Event, 'target'>): boolean {
  const target = event.target as WheelTarget | null;
  if (!target || typeof target.matches !== 'function' || !target.matches('input[type="number"]')) return false;
  if (target.ownerDocument?.activeElement !== target) return false;
  target.blur?.();
  return true;
}

/** Adds the guard to the document (once, from main.tsx). Returns the function that removes it. */
export function installNumberWheelGuard(target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'> | undefined = typeof document === 'undefined' ? undefined : document): () => void {
  if (!target) return () => undefined;
  // Capture, so it runs before the field's own default action; passive, so the scroll itself is never held up
  const onWheel = (e: Event) => {
    numberWheelGuard(e);
  };
  target.addEventListener('wheel', onWheel, { capture: true, passive: true });
  return () => target.removeEventListener('wheel', onWheel, { capture: true });
}
