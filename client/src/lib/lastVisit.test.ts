// "New since your last visit": which posts are new, the first visit, the tab keeping its marks, and blocked storage.
import { describe, expect, it } from 'vitest';
import { isNewSince, LAST_VISIT_KEY, previousVisit, recordVisit, TAB_PREVIOUS_KEY } from './lastVisit';

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
};
const broken = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };

describe('new since the last visit', () => {
  it('marks a post published after the previous visit, and nothing on a first visit', () => {
    expect(isNewSince('2026-11-27T10:00:00Z', '2026-11-26T18:00:00Z')).toBe(true);
    expect(isNewSince('2026-11-26T10:00:00Z', '2026-11-26T18:00:00Z')).toBe(false);
    expect(isNewSince('2026-11-27T10:00:00Z', null)).toBe(false);
    expect(isNewSince(null, '2026-11-26T18:00:00Z')).toBe(false);
    expect(isNewSince('not a date', '2026-11-26T18:00:00Z')).toBe(false);
  });

  it('reads the previous visit once per tab and keeps it while the tab records new visits', () => {
    const local = memory();
    const tab = memory();
    expect(previousVisit(local, tab)).toBeNull();
    expect(tab.m.get(TAB_PREVIOUS_KEY)).toBe('none');
    recordVisit('2026-11-27T09:00:00Z', local);
    // Same tab: still a first visit (no marks), though this visit is recorded for the next one
    expect(previousVisit(local, tab)).toBeNull();
    expect(local.m.get(LAST_VISIT_KEY)).toBe('2026-11-27T09:00:00Z');
    // A new tab reads the recorded visit
    expect(previousVisit(local, memory())).toBe('2026-11-27T09:00:00Z');
  });

  it('shows no badge when storage is blocked, and never throws', () => {
    expect(previousVisit(broken, broken)).toBeNull();
    expect(() => recordVisit('2026-11-27T09:00:00Z', broken)).not.toThrow();
  });
});
