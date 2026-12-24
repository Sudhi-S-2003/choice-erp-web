import { useEffect, useRef } from 'react';
import { useSession } from '../auth/session';
import { companyName } from '../real/companies';
import { isOnline } from '../store/network';
import { toast } from '../store/toast';
import type { TripView } from '../domain/views';
import { useDriverTrips } from './useApi';

type TripBook = Pick<TripView, 'id' | 'tripNumber' | 'companyId' | 'status'>;

/**
 * The driver's trip whose company should be open: the open trip always, the last closed one (its cash card) once, so a driver
 * may still look at the other company afterwards. Null when the right company is open already.
 */
export function tripToFollow(trips: readonly TripBook[], open: string | null, followed: string | null): TripBook | null {
  const active = trips.find((t) => t.status !== 'TRIP_CLOSED');
  const trip = active ?? trips[0];
  if (!trip || trip.companyId === open || (!active && trip.id === followed)) return null;
  return trip;
}

/**
 * The driver screens open the company of the driver's own trip. The run sheet lists the trips of every company the driver works
 * in, while the manifest, the hand-over and the cash are read in the open one: a CTL trip with FS open answered "does not exist"
 * (26 Dec 2026). The session refuses a company the person does not have, as the services do.
 */
export function useTripBook(): void {
  const driverId = useSession((s) => s.me?.id ?? '');
  const open = useSession((s) => s.activeCompany);
  const setCompany = useSession((s) => s.setCompany);
  const trips = useDriverTrips(driverId).data;
  const followed = useRef<string | null>(null);
  useEffect(() => {
    // Offline the other company's reads are not on the phone: the run sheet that is stays
    if (!trips?.length || !isOnline()) return;
    const trip = tripToFollow(trips, open, followed.current);
    followed.current = (trips.find((t) => t.status !== 'TRIP_CLOSED') ?? trips[0]).id;
    if (!trip) return;
    setCompany(trip.companyId);
    toast.info(`${companyName(trip.companyId)} is open now: ${trip.tripNumber} is its trip.`, { key: 'trip-book' });
  }, [trips, open, setCompany]);
}
