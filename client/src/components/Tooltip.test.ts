// Where the shared tooltip goes: above its anchor when there is room, below when there is not, and always 8 px inside the
// screen, so it never runs off a 320 px phone or under a scroll box's edge.
import { describe, expect, it } from 'vitest';
import { placeTooltip } from './Tooltip';

const anchor = (left: number, top: number, width = 40, height = 20) => ({ left, top, width, height, bottom: top + height });

describe('tooltip placement', () => {
  it('sits centred above the anchor when there is room', () => {
    expect(placeTooltip(anchor(500, 300), { width: 100, height: 30 }, 'top', 1280, 800)).toEqual({ side: 'top', top: 262, left: 470 });
  });

  it('flips below when the top of the screen has no room, and back above near the bottom', () => {
    expect(placeTooltip(anchor(500, 10), { width: 100, height: 30 }, 'top', 1280, 800)).toMatchObject({ side: 'bottom', top: 38 });
    expect(placeTooltip(anchor(500, 770), { width: 100, height: 30 }, 'bottom', 1280, 800)).toMatchObject({ side: 'top', top: 732 });
  });

  it('stays 8 px inside both edges of a phone', () => {
    expect(placeTooltip(anchor(2, 300, 20), { width: 200, height: 30 }, 'top', 320, 640).left).toBe(8);
    expect(placeTooltip(anchor(300, 300, 20), { width: 200, height: 30 }, 'top', 320, 640).left).toBe(112);
  });

  it('keeps a tooltip wider than the screen at the left edge', () => {
    expect(placeTooltip(anchor(100, 300), { width: 400, height: 30 }, 'top', 320, 640).left).toBe(8);
  });
});
