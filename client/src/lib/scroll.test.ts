// Smooth scrolling from code honours the system's reduced-motion setting: a smooth scroll becomes an instant one.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { prefersReducedMotion, REDUCED_MOTION_QUERY, scrollBehavior, scrollBySmart, scrollIntoViewSmart } from './scroll';

/** A window whose reduced-motion query answers `reduce`. */
const withMotion = (reduce: boolean) => {
  const matchMedia = vi.fn((query: string) => ({ matches: reduce && query === REDUCED_MOTION_QUERY }));
  vi.stubGlobal('window', { matchMedia });
  return matchMedia;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('reduced motion', () => {
  it('reads the system setting through the media query', () => {
    const matchMedia = withMotion(true);
    expect(prefersReducedMotion()).toBe(true);
    expect(matchMedia).toHaveBeenCalledWith('(prefers-reduced-motion: reduce)');
    withMotion(false);
    expect(prefersReducedMotion()).toBe(false);
  });

  it('is off where there is no window or no matchMedia (tests, a server render)', () => {
    expect(prefersReducedMotion()).toBe(false);
    vi.stubGlobal('window', {});
    expect(prefersReducedMotion()).toBe(false);
  });

  it('turns a smooth scroll into an instant one, and leaves other behaviours alone', () => {
    withMotion(true);
    expect(scrollBehavior()).toBe('auto');
    expect(scrollBehavior('smooth')).toBe('auto');
    expect(scrollBehavior('instant')).toBe('instant');
    withMotion(false);
    expect(scrollBehavior()).toBe('smooth');
  });
});

describe('scrollIntoViewSmart', () => {
  it('scrolls smoothly by default, keeping the options given', () => {
    withMotion(false);
    const el = { scrollIntoView: vi.fn() };
    scrollIntoViewSmart(el as unknown as Element, { block: 'start' });
    expect(el.scrollIntoView).toHaveBeenCalledWith({ block: 'start', behavior: 'smooth' });
  });

  it('jumps instead under reduced motion', () => {
    withMotion(true);
    const el = { scrollIntoView: vi.fn() };
    scrollIntoViewSmart(el as unknown as Element);
    expect(el.scrollIntoView).toHaveBeenCalledWith({ behavior: 'auto' });
  });

  it('does nothing for an element that is not there', () => {
    expect(() => scrollIntoViewSmart(null)).not.toThrow();
    expect(() => scrollIntoViewSmart(undefined)).not.toThrow();
  });
});

describe('scrollBySmart', () => {
  it('scrolls a box by an offset, smoothly or at once under reduced motion', () => {
    const box = { scrollBy: vi.fn() };
    withMotion(false);
    scrollBySmart(box, { left: 240 });
    expect(box.scrollBy).toHaveBeenLastCalledWith({ left: 240, behavior: 'smooth' });
    withMotion(true);
    scrollBySmart(box, { left: -240 });
    expect(box.scrollBy).toHaveBeenLastCalledWith({ left: -240, behavior: 'auto' });
    expect(() => scrollBySmart(null, { left: 1 })).not.toThrow();
  });
});
