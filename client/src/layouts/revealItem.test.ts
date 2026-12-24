import { describe, expect, it } from 'vitest';
import { revealItem } from './revealItem';

const item = (top: number) => ({ top, height: 36 });

describe('revealItem', () => {
  it('leaves the menu where it is when the item is in view, so a clicked item stays under the pointer', () => {
    expect(revealItem(item(600), 400, { scrollTop: 568, height: 700 })).toBe(568);
    // Touching either edge still counts as in view
    expect(revealItem(item(568), 400, { scrollTop: 568, height: 700 })).toBe(568);
    expect(revealItem(item(1232), 400, { scrollTop: 568, height: 700 })).toBe(568);
  });

  it("brings an item out of view with its group's heading at the top", () => {
    expect(revealItem(item(1500), 1460, { scrollTop: 0, height: 700 })).toBe(1460);
    expect(revealItem(item(60), 20, { scrollTop: 900, height: 700 })).toBe(20);
  });

  it('puts the item in the middle when its group is too long to show both', () => {
    expect(revealItem(item(900), 20, { scrollTop: 0, height: 700 })).toBe(568);
  });
});
