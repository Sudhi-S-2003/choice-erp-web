import { describe, expect, it } from 'vitest';
import { tripToFollow } from './useTripBook';

const trip = (id: string, companyId: string, status: 'LOADING' | 'TRIP_CLOSED') => ({ id, tripNumber: id, companyId, status });

describe('the company the driver screens open', () => {
  it("is the open trip's, each time another one is chosen", () => {
    const trips = [trip('t2', 'CTL', 'LOADING'), trip('t1', 'FS', 'TRIP_CLOSED')];
    expect(tripToFollow(trips, 'FS', null)?.id).toBe('t2');
    expect(tripToFollow(trips, 'FS', 't2')?.id).toBe('t2');
    expect(tripToFollow(trips, 'CTL', null)).toBeNull();
  });

  it('is the last closed trip’s once, and stays as chosen after that or with no trip', () => {
    const trips = [trip('t1', 'CTL', 'TRIP_CLOSED')];
    expect(tripToFollow(trips, 'FS', null)?.id).toBe('t1');
    expect(tripToFollow(trips, 'FS', 't1')).toBeNull();
    expect(tripToFollow([], 'FS', null)).toBeNull();
  });
});
