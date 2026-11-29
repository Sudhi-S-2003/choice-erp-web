// Back to a list puts the scroll back; a long guide remembers its section and offset for the tab (and a browser that refuses
// storage just forgets); a data-saving connection loads nothing in the background.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isDataSaving, readGuidePosition, rememberScroll, restoreTarget, saveGuidePosition, savedScroll } from './scrollRestore';
import { createSettle } from './settle';

afterEach(() => vi.unstubAllGlobals());

describe('scroll restore', () => {
  it('restores only on Back or Forward, cut to what the page can scroll', () => {
    rememberScroll('k1', 1200);
    expect(savedScroll('k1')).toBe(1200);
    expect(restoreTarget('POP', 1200, 3000, 800)).toBe(1200);
    expect(restoreTarget('POP', 5000, 3000, 800)).toBe(2200);
    expect(restoreTarget('PUSH', 1200, 3000, 800)).toBeNull();
    expect(restoreTarget('POP', undefined, 3000, 800)).toBeNull();
  });
});

describe('a guide place', () => {
  it('keeps the section and offset in this tab, and forgets quietly when storage is refused', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('sessionStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
    saveGuidePosition('g', { sectionId: 's3', offset: 120.6 });
    expect(readGuidePosition('g')).toEqual({ sectionId: 's3', offset: 121 });
    store.set('guide-place:bad', '{not json');
    expect(readGuidePosition('bad')).toBeNull();
    vi.stubGlobal('sessionStorage', { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } });
    expect(() => saveGuidePosition('g', { sectionId: 's', offset: 1 })).not.toThrow();
    expect(readGuidePosition('g')).toBeNull();
  });

  it('turns background loading off on Save-Data or 2G/3G', () => {
    expect(isDataSaving({ connection: { saveData: true } })).toBe(true);
    expect(isDataSaving({ connection: { effectiveType: '3g' } })).toBe(true);
    expect(isDataSaving({ connection: { effectiveType: '4g' } })).toBe(false);
    expect(isDataSaving({})).toBe(false);
  });
});

describe('search settling', () => {
  it('sends one request for a burst of keys', () => {
    vi.useFakeTimers();
    const send = vi.fn();
    const settle = createSettle<string>(300, send);
    for (const t of ['p', 'pr', 'pri', 'priv', 'private']) {
      settle.push(t);
      vi.advanceTimersByTime(100);
    }
    expect(send).not.toHaveBeenCalled();
    vi.advanceTimersByTime(300);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith('private');
    vi.useRealTimers();
  });
});
