import { describe, expect, it } from 'vitest';
import { toastBottom } from './toastLift';

// A 700 px tall screen with the 61 px tab bar (60 px tabs and a 1 px border) at the bottom: its top is at 639
const VIEW = 700;
const NAV_TOP = 639;

describe('toastBottom', () => {
  it('clears the tab bar alone when no action bar is on screen', () => {
    expect(toastBottom(VIEW, NAV_TOP, [])).toBe(61 + 8);
  });

  it('clears a fixed action bar docked on the tab bar', () => {
    // Submit count: 12 px padding, the 56 px button, 12 px padding, a 1 px border
    expect(toastBottom(VIEW, NAV_TOP, [{ top: 559, bottom: 640 }])).toBe(141 + 8);
  });

  it('follows the bar when it grows a line of help text', () => {
    expect(toastBottom(VIEW, NAV_TOP, [{ top: 539, bottom: 640 }])).toBe(161 + 8);
  });

  it('clears a sticky bar while it is docked a little above the tab bar', () => {
    // The returns sign-off sits 72 px up when stuck, 11 px above the tab bar
    expect(toastBottom(VIEW, NAV_TOP, [{ top: 520, bottom: 628 }])).toBe(180 + 8);
  });

  it('ignores a sticky bar scrolled back to its place higher up the page', () => {
    expect(toastBottom(VIEW, NAV_TOP, [{ top: 200, bottom: 308 }])).toBe(61 + 8);
  });

  it('ignores a bar that is not drawn or sits below the tab bar', () => {
    expect(toastBottom(VIEW, NAV_TOP, [{ top: 0, bottom: 0 }])).toBe(69);
    expect(toastBottom(VIEW, NAV_TOP, [{ top: 650, bottom: 760 }])).toBe(69);
  });

  it('takes the highest of several bars on screen', () => {
    expect(
      toastBottom(VIEW, NAV_TOP, [
        { top: 559, bottom: 640 },
        { top: 540, bottom: 640 },
      ]),
    ).toBe(160 + 8);
  });

  it('includes the home-bar inset, which is inside the tab bar', () => {
    // A 34 px inset makes the tab bar 95 px tall
    expect(toastBottom(VIEW, VIEW - 95, [])).toBe(103);
  });
});
