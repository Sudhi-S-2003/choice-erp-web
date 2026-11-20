// A list made shorter by a search must not pull the page up: the screen's area keeps just enough height for the scroll
// position the person had, and gives it back as they scroll up. Measured case (20 Nov 2026, /billing/customers): typing
// "ab" took the page from 1,409 to 1,021 px with the window scrolled to 561, and the browser pulled it up to 253.
import { describe, expect, it } from 'vitest';
import { floorFor, relaxedFloor } from './scrollKeeper';

describe('scroll keeper', () => {
  it('holds the measured case: the page still reaches the bottom of the window at 561', () => {
    // An 800 px window at 561 needs the page to run to 1,361; it now ends at 1,021, so the area (now 900) needs 340 more
    const floor = floorFor({ scrollY: 561, viewport: 800, docHeight: 1021, areaHeight: 900 });
    expect(floor).toBe(1240);
    // With that floor the page is 1,361 long: 561 stays reachable, so nothing moves
    expect(1021 - 900 + floor).toBe(561 + 800);
  });

  it('holds nothing when the page is still long enough, or at the top of the page', () => {
    expect(floorFor({ scrollY: 200, viewport: 800, docHeight: 1409, areaHeight: 1200 })).toBe(0);
    expect(floorFor({ scrollY: 0, viewport: 800, docHeight: 300, areaHeight: 200 })).toBe(0);
  });

  it('gives the held room back as the person scrolls up, and lets it go when nothing needs holding', () => {
    // Held at 1,240 for 561; scrolled up to 400, the page has 161 px below the window that nothing needs
    expect(relaxedFloor({ floor: 1240, scrollY: 400, viewport: 800, docHeight: 1361 })).toBe(1079);
    // Still at the bottom: unchanged
    expect(relaxedFloor({ floor: 1240, scrollY: 561, viewport: 800, docHeight: 1361 })).toBe(1240);
    // The content grew back (the page is far longer than the floor needs): gone
    expect(relaxedFloor({ floor: 300, scrollY: 0, viewport: 800, docHeight: 2400 })).toBe(0);
  });
});
