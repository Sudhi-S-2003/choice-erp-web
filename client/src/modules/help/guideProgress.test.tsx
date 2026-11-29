// The guide's reading progress line (owner's review, 27 Nov 2026): it sits ON the page's top bar, drawn inside it
// (lib/appTop.ts appBarElement and the bar test there), so it has the bar's width and lower edge at every screen size; and
// how far it fills follows the reading line just under that bar, not a fixed 80 px.
import { describe, expect, it } from 'vitest';
import { progressLineClass, READ_LINE, readingProgress } from './guideOutline';

describe('the guide reading progress line', () => {
  it('sits along the lower edge of the bar it is drawn in, never fixed across the window', () => {
    const inBar = progressLineClass(true);
    expect(inBar).toContain('absolute');
    expect(inBar).toContain('bottom-0');
    expect(inBar).toContain('inset-x-0');
    expect(inBar).not.toContain('fixed');
    expect(inBar).toContain('no-print');
  });

  it('falls back to the top of the window when no bar is drawn', () => {
    const alone = progressLineClass(false);
    expect(alone).toContain('fixed');
    expect(alone).toContain('top-0');
  });

  it('fills by the outline lengths where the reading line crosses the sections', () => {
    const lengths = [100, 300];
    const bar = 57; // the app bar's height
    const line = bar + READ_LINE;
    // At the start: the first section begins at the line
    expect(readingProgress(lengths, [{ top: line, bottom: line + 200 }, { top: line + 200, bottom: line + 800 }], line)).toBe(0);
    // Half through the first section (100 of 400 characters): one eighth
    expect(readingProgress(lengths, [{ top: line - 100, bottom: line + 100 }, { top: line + 100, bottom: line + 700 }], line)).toBeCloseTo(0.125);
    // Into the second section by half: 100 + 150 of 400
    expect(readingProgress(lengths, [{ top: line - 900, bottom: line - 300 }, { top: line - 300, bottom: line + 300 }], line)).toBeCloseTo(0.625);
    // Past the end of everything loaded and nothing left: full
    expect(readingProgress(lengths, [{ top: -900, bottom: -500 }, { top: -500, bottom: -100 }], line)).toBe(1);
  });

  it('is full at the end of the page even when the last lines never reach the reading line (owner, 27 Nov 2026)', () => {
    const lengths = [100, 300];
    const line = 57 + READ_LINE;
    // The page is at its end (nothing left to scroll); the last section ends at 700 px in a 900 px window, below the line
    const atEnd = [{ top: -500, bottom: 100 }, { top: 100, bottom: 700 }];
    expect(readingProgress(lengths, atEnd, line)).toBeLessThan(1); // the old way: stuck short of full
    expect(readingProgress(lengths, atEnd, line, { viewBottom: 900, remaining: 0 })).toBe(1);
    // Half way through the last stretch of scrolling, it is between, and grows as the page scrolls on
    const near = readingProgress(lengths, atEnd, line, { viewBottom: 900, remaining: 400 });
    const nearer = readingProgress(lengths, atEnd, line, { viewBottom: 900, remaining: 100 });
    expect(near).toBeGreaterThan(readingProgress(lengths, atEnd, line));
    expect(nearer).toBeGreaterThan(near);
    expect(nearer).toBeLessThanOrEqual(1);
    // Far from the end, nothing changes
    expect(readingProgress(lengths, atEnd, line, { viewBottom: 900, remaining: 5000 })).toBe(readingProgress(lengths, atEnd, line));
  });

  it('is not full at the page end while parts of the post are still loading', () => {
    expect(readingProgress([100, 300, 600], [{ top: -500, bottom: 100 }, { top: 100, bottom: 700 }], 81, { viewBottom: 900, remaining: 0 })).toBeLessThan(1);
  });

  it('never goes past full or below empty', () => {
    expect(readingProgress([10], [{ top: 0, bottom: 0 }], 500)).toBeLessThanOrEqual(1);
    expect(readingProgress([10], [{ top: 900, bottom: 1000 }], 0)).toBeGreaterThanOrEqual(0);
  });
});
