import { describe, expect, it } from 'vitest';
import { fitTabs } from './fitTabs';

describe('fitTabs', () => {
  it('shows every tab when they all fit', () => {
    expect(fitTabs([100, 100, 100], 308, 80, 0, 4)).toEqual([0, 1, 2]);
  });

  it('fits tabs in order before the More button', () => {
    // room = 400 - 80 - 4 = 316: 100 + 4 + 100 + 4 + 100 = 308 fits, a fourth does not
    expect(fitTabs([100, 100, 100, 100, 100], 400, 80, 0, 4)).toEqual([0, 1, 2]);
  });

  it('keeps the open screen in view when it is past the edge', () => {
    // the open tab (4) takes its place; tabs before it give way
    expect(fitTabs([100, 100, 100, 100, 100], 400, 80, 4, 4)).toEqual([0, 1, 4]);
  });

  it('shows the open tab even when nothing else fits', () => {
    expect(fitTabs([150, 150, 150], 200, 80, 2, 4)).toEqual([2]);
  });

  it('keeps room for More when it is always there', () => {
    // The three fit in 308 on their own, not beside More; in 392 they fit with it
    expect(fitTabs([100, 100, 100], 308, 80, 0, 4, true)).toEqual([0, 1]);
    expect(fitTabs([100, 100, 100], 392, 80, 0, 4, true)).toEqual([0, 1, 2]);
  });

  it('works with no open tab', () => {
    expect(fitTabs([150, 150, 150], 300, 80, -1, 4)).toEqual([0]);
  });
});
