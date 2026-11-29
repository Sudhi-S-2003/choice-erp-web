// Where each history entry was scrolled to (lib/scrollMemory.ts): kept per entry, newest last, never more than 80.
import { describe, expect, it } from 'vitest';
import { rememberScroll } from './scrollMemory';

describe('rememberScroll', () => {
  it('keeps the newest position of an entry', () => {
    const store = new Map<string, number>();
    rememberScroll('a', 120, store);
    rememberScroll('a', 900, store);
    expect(store.get('a')).toBe(900);
    expect(store.size).toBe(1);
  });
  it('drops the oldest entries past 80', () => {
    const store = new Map<string, number>();
    for (let i = 0; i < 85; i++) rememberScroll(`k${i}`, i, store);
    expect(store.size).toBe(80);
    expect(store.has('k0')).toBe(false);
    expect(store.get('k84')).toBe(84);
  });
});
