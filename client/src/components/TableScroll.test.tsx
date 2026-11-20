// When a long table's header floats under the app's top bar (components/TableScroll.tsx), read from where the header and
// the table are on screen. The office cash book on a 593 px screen (20 Nov 2026) kept its copy over the page after
// scrolling up: the decision now depends only on these places, never on how much of a sideways-clipped header shows.
import { describe, expect, it } from 'vitest';
import { headerFloats } from './TableScroll';

const TOP = 109; // the app's top bar on a tablet, tabs included
const HEAD = 48;

describe('headerFloats', () => {
  it('stays hidden while the real header is below the top bar', () => {
    expect(headerFloats({ top: 376, height: HEAD }, { bottom: 1500 }, TOP)).toBe(false);
    expect(headerFloats({ top: TOP, height: HEAD }, { bottom: 1500 }, TOP)).toBe(false);
  });

  it('shows as soon as the header starts to slide under the bar, and while it is above the window', () => {
    expect(headerFloats({ top: TOP - 4, height: HEAD }, { bottom: 1500 }, TOP)).toBe(true);
    expect(headerFloats({ top: -2000, height: HEAD }, { bottom: 900 }, TOP)).toBe(true);
  });

  it('goes once the last rows pass under the copy', () => {
    expect(headerFloats({ top: -800, height: HEAD }, { bottom: TOP + HEAD }, TOP)).toBe(false);
    expect(headerFloats({ top: -800, height: HEAD }, { bottom: TOP + HEAD + 1 }, TOP)).toBe(true);
  });

  it('never shows for a header that is not drawn (a hidden box)', () => {
    expect(headerFloats({ top: 0, height: 0 }, { bottom: 0 }, TOP)).toBe(false);
  });
});
