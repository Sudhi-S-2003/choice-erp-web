// A wheel over a focused number field scrolls the page instead of changing the figure: the field is blurred first. Any
// other field, or a number field without focus, is left alone.
import { describe, expect, it, vi } from 'vitest';
import { installNumberWheelGuard, numberWheelGuard } from './numberWheel';

/** A stand-in for an element: `matches` answers for the selectors this element would match. */
function field(type: string, focused: boolean) {
  const doc = { activeElement: null as unknown };
  const el = {
    matches: (selector: string) => selector === `input[type="${type}"]`,
    blur: vi.fn(() => {
      doc.activeElement = null;
    }),
    ownerDocument: doc,
  };
  if (focused) doc.activeElement = el;
  return el;
}

describe('number wheel guard', () => {
  it('blurs a focused number field, so the wheel scrolls the page', () => {
    const el = field('number', true);
    expect(numberWheelGuard({ target: el as unknown as EventTarget })).toBe(true);
    expect(el.blur).toHaveBeenCalledOnce();
  });

  it('leaves a number field without focus alone (the wheel already scrolls past it)', () => {
    const el = field('number', false);
    expect(numberWheelGuard({ target: el as unknown as EventTarget })).toBe(false);
    expect(el.blur).not.toHaveBeenCalled();
  });

  it('leaves every other field and target alone', () => {
    const text = field('text', true);
    expect(numberWheelGuard({ target: text as unknown as EventTarget })).toBe(false);
    expect(text.blur).not.toHaveBeenCalled();
    expect(numberWheelGuard({ target: null })).toBe(false);
    expect(numberWheelGuard({ target: {} as EventTarget })).toBe(false);
  });

  it('listens to wheels on the document, in the capture phase and passively, and can be removed', () => {
    const target = { addEventListener: vi.fn(), removeEventListener: vi.fn() };
    const remove = installNumberWheelGuard(target);
    expect(target.addEventListener).toHaveBeenCalledWith('wheel', expect.any(Function), { capture: true, passive: true });
    const handler = target.addEventListener.mock.calls[0][1] as (e: Event) => void;
    const el = field('number', true);
    handler({ target: el } as unknown as Event);
    expect(el.blur).toHaveBeenCalledOnce();
    remove();
    expect(target.removeEventListener).toHaveBeenCalledWith('wheel', handler, { capture: true });
  });

  it('installs nothing where there is no document', () => {
    expect(installNumberWheelGuard(undefined)()).toBeUndefined();
  });
});
