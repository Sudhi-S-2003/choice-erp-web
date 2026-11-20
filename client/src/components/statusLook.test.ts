// A status the screen does not know yet (the server added one first) must show as words, never break the screen. The
// credit notes screen once crashed on REVERSED, which the server sends and the screen's map did not have.
import { describe, expect, it } from 'vitest';
import { humanCode, lookOf, type StatusLook } from './ui';

const MAP: Record<'ISSUED' | 'REJECTED', StatusLook> = {
  ISSUED: { label: 'Issued', tone: 'emerald' },
  REJECTED: { label: 'Rejected', tone: 'rose' },
};

describe('status look', () => {
  it('uses the map for a known status', () => {
    expect(lookOf(MAP, 'ISSUED')).toEqual({ label: 'Issued', tone: 'emerald' });
  });

  it('shows an unknown status as its own words, in grey', () => {
    expect(lookOf(MAP, 'REVERSED')).toEqual({ label: 'Reversed', tone: 'slate' });
    expect(lookOf(MAP, 'AWAITING_APPROVAL')).toEqual({ label: 'Awaiting approval', tone: 'slate' });
  });

  it('copes with no status at all', () => {
    expect(lookOf(MAP, null)).toEqual({ label: 'Unknown', tone: 'slate' });
    expect(lookOf(MAP, undefined)).toEqual({ label: 'Unknown', tone: 'slate' });
    expect(lookOf(MAP, '')).toEqual({ label: 'Unknown', tone: 'slate' });
  });

  it('turns a code into words', () => {
    expect(humanCode('DEAD_LETTER')).toBe('Dead letter');
    expect(humanCode('_')).toBe('_');
  });

  it('does not take a status from the object prototype', () => {
    expect(lookOf(MAP, 'toString').tone).toBe('slate');
  });
});
