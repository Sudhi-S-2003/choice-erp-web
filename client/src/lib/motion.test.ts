// The screen's fade when the route changes: opacity only (a transform would become the frame of a phone desk's fixed
// action bar), the base duration and the entering easing, restarted cleanly, and never under reduced motion.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fadeIn, MOTION } from './motion';
import { REDUCED_MOTION_QUERY } from './scroll';

const withMotion = (reduce: boolean) => vi.stubGlobal('window', { matchMedia: (q: string) => ({ matches: reduce && q === REDUCED_MOTION_QUERY }) });
const element = () => {
  const animation = { cancel: vi.fn() };
  return { el: { animate: vi.fn(() => animation) }, animation };
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('fadeIn', () => {
  it('fades opacity alone, over the base duration with the entering easing', () => {
    withMotion(false);
    const { el, animation } = element();
    expect(fadeIn(el as unknown as Element)).toBe(animation);
    expect(el.animate).toHaveBeenCalledWith([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: MOTION.emphasized });
  });

  it('cancels the fade still running before it starts again', () => {
    withMotion(false);
    const { el, animation } = element();
    const previous = { cancel: vi.fn() };
    expect(fadeIn(el as unknown as Element, previous as unknown as Animation)).toBe(animation);
    expect(previous.cancel).toHaveBeenCalled();
  });

  it('does nothing under reduced motion, for a missing element, or without Web Animations', () => {
    withMotion(true);
    const { el } = element();
    expect(fadeIn(el as unknown as Element)).toBeNull();
    expect(el.animate).not.toHaveBeenCalled();
    withMotion(false);
    expect(fadeIn(null)).toBeNull();
    expect(fadeIn({} as Element)).toBeNull();
  });

  it('keeps the tokens of tailwind.config.js', () => {
    expect([MOTION.fast, MOTION.base, MOTION.slow]).toEqual([120, 180, 240]);
    expect(MOTION.standard).toBe('cubic-bezier(0.2, 0, 0, 1)');
    expect(MOTION.emphasized).toBe('cubic-bezier(0.05, 0.7, 0.1, 1)');
  });
});
