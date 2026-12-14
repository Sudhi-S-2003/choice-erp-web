// A finished night check shows when it finished, not when it started (19 Dec 2026: started 18 Dec 11:54 am, it waited for
// Tally and finished 19 Dec 7:11 am, and the screen said 18 Dec).
import { describe, expect, it } from 'vitest';
import { nightlyWhen } from './tallyViews';

describe('the night check time', () => {
  it('is the finish time, with the start time when it started earlier and waited for Tally', () => {
    expect(nightlyWhen({ at: '2026-12-18T06:24:10.000Z', finishedAt: '2026-12-19T01:41:30.000Z' })).toEqual({ at: '2026-12-19T01:41:30.000Z', startedAt: '2026-12-18T06:24:10.000Z' });
  });

  it('is one time for a run that finished in the minute it started', () => {
    expect(nightlyWhen({ at: '2026-12-19T01:41:05.000Z', finishedAt: '2026-12-19T01:41:50.000Z' })).toEqual({ at: '2026-12-19T01:41:50.000Z', startedAt: null });
  });

  it('is the start time while it waits (no finish yet)', () => {
    expect(nightlyWhen({ at: '2026-12-19T01:41:05.000Z', finishedAt: null })).toEqual({ at: '2026-12-19T01:41:05.000Z', startedAt: null });
  });
});
