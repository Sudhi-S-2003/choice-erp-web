// How much of the window the app's sticky top bars cover: the lowest bottom edge of a bar that is drawn. The desk top bar
// (48 px) and the desk menu strip under it below 1024 px (to 97 px); a strip hidden at this width does not count.
import { describe, expect, it } from 'vitest';
import { lowestBar, measureAppTop } from './appTop';

const bar = (bottom: number, drawn = true) => ({
  getClientRects: () => (drawn ? ([{}] as unknown as DOMRectList) : ([] as unknown as DOMRectList)),
  getBoundingClientRect: () => ({ bottom }) as DOMRect,
});

describe('app top inset', () => {
  it('is the lowest bottom edge of the drawn bars', () => {
    expect(measureAppTop([bar(48), bar(96.6)])).toBe(97);
    expect(measureAppTop([bar(56)])).toBe(56);
  });

  it('names the drawn bar the content starts under (the guide progress line is drawn inside it)', () => {
    const top = bar(48);
    const strip = bar(97);
    expect(lowestBar([top, strip])).toBe(strip);
    expect(lowestBar([top, bar(97, false)])).toBe(top);
    expect(lowestBar([])).toBeNull();
  });

  it('leaves out a bar that is not drawn (lg:hidden) and is 0 with no bars', () => {
    expect(measureAppTop([bar(48), bar(97, false)])).toBe(48);
    expect(measureAppTop([])).toBe(0);
  });
});
