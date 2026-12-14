// The workshop stay's correction checks match the service's (vehicles.service.ts correctMaintenance), and the history's states.
import { describe, expect, it } from 'vitest';
import { stayProblems, stayState } from './workshop';

describe('stayProblems', () => {
  const today = '2026-12-02';
  it('needs the work, and a return date of today or later', () => {
    expect(stayProblems({ reason: '  ', backOn: '' }, '', today)).toEqual({ reason: 'What the work is.' });
    expect(stayProblems({ reason: 'Brakes', backOn: '2026-12-01' }, '', today)).toEqual({ backOn: 'Today or later.' });
    expect(stayProblems({ reason: 'Brakes', backOn: today }, '', today)).toEqual({});
    // Cleared
    expect(stayProblems({ reason: 'Brakes', backOn: '' }, '2026-12-05', today)).toEqual({});
  });
  it('leaves a past return date that was already on the stay', () => {
    expect(stayProblems({ reason: 'Brakes and clutch', backOn: '2026-11-30' }, '2026-11-30', today)).toEqual({});
  });
});

describe('stayState', () => {
  it('reads still in, back, and cancelled', () => {
    expect(stayState({ endedAt: null })).toBe('in');
    expect(stayState({ endedAt: '2026-12-01T10:00:00Z' })).toBe('back');
    expect(stayState({ endedAt: '2026-12-01T10:00:00Z', cancelledAt: '2026-12-01T10:00:00Z' })).toBe('cancelled');
  });
});
