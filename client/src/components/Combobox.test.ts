// What a type-ahead's empty list says, and the day a kept draft order is wanted by (both 16 Dec 2026, from staging).
import { describe, expect, it } from 'vitest';
import { wantedByOf } from '../store/draftOrder';
import { emptyListText } from './Combobox';

describe('emptyListText', () => {
  it('says "No matches" only when the list was read', () => {
    expect(emptyListText()).toBe('No matches');
    expect(emptyListText({ isLoading: false, isError: false })).toBe('No matches');
    expect(emptyListText({ isLoading: true, isError: false })).toBe('Loading…');
    expect(emptyListText({ isLoading: false, isError: true })).toContain('Could not load');
  });
});

describe('wantedByOf', () => {
  it("keeps the draft's day until it has passed, then takes the usual one", () => {
    expect(wantedByOf('2026-12-20', '2026-12-16', '2026-12-17')).toBe('2026-12-20');
    expect(wantedByOf('2026-12-16', '2026-12-16', '2026-12-17')).toBe('2026-12-16');
    expect(wantedByOf('2026-12-15', '2026-12-16', '2026-12-17')).toBe('2026-12-17');
    expect(wantedByOf('', '2026-12-16', '2026-12-16')).toBe('2026-12-16');
  });
});
