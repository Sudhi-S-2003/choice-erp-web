// Which element a long list follows: a register's box that has no height of its own (the page scrolls, one scrollbar)
// follows the window; a box with a bounded height that scrolls (a screen that still sets one) keeps its own scroll.
import { describe, expect, it } from 'vitest';
import { SCROLL_BOX, scrollsOnItsOwn } from './VirtualList';

const style = (overflowY: string, maxHeight = 'none', height = 'auto') => ({ overflowY, maxHeight, height });
const box = (scrollHeight: number, clientHeight: number) => ({ scrollHeight, clientHeight });

describe('VirtualList scroll element', () => {
  it('follows the window for a table box that only scrolls sideways', () => {
    // overflow-x: auto makes the computed overflow-y auto as well, but nothing bounds the box's height
    expect(scrollsOnItsOwn(style('auto'), box(4000, 4000))).toBe(false);
    expect(scrollsOnItsOwn(style('visible'), box(4000, 4000))).toBe(false);
  });

  it('keeps the box for one with a bounded height that scrolls', () => {
    expect(scrollsOnItsOwn(style('auto', '560px'), box(4000, 560))).toBe(true);
    expect(scrollsOnItsOwn(style('scroll', 'none', '400px'), box(4000, 400))).toBe(true);
  });

  it('no longer gives the registers a box of their own', () => {
    expect(SCROLL_BOX).toBe('');
  });
});
