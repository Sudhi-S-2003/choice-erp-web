// Billing's trip writes and the supervisor's yard writes, on the live API (Stage 5). Each answers in the shape the
// screens read (LogisticsActions below). The gate's and the driver's changes are not here: they wait in the phone outbox
// (store/outbox.ts) and go live through api/inventoryLive.ts.
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { toOrderInvoices } from '../api/invoiceParts';
import type { ApiRemoveStopResult, CreateTripBody } from '../api/logistics';
import type { GeneratedInvoice } from '../domain/dispatch';
import { severalInvoices, type OrderInvoice } from '../domain/orderInvoices';
import { liveRefresh, type LiveRefresh, type LiveScope } from './liveCache';

const loadLive = () => import('../api/billingLive');
type Live = Awaited<ReturnType<typeof loadLive>>;

/** The trip form as the dispatch board builds it: only the fields the service takes. A charge of 0 is left out. */
export const tripBody = (b: CreateTripBody): CreateTripBody => ({
  vehicleId: b.vehicleId,
  driverId: b.driverId,
  routeName: b.routeName.trim(),
  ...(b.collectorId ? { collectorId: b.collectorId } : {}),
  ...(b.stagingBayId ? { stagingBayId: b.stagingBayId } : {}),
  stops: b.stops.map((s) => ({ orderId: s.orderId, priority: s.priority, ...(s.extraCharges ? { extraCharges: s.extraCharges } : {}) })),
});

// What each trip write changes (liveCache.ts, 0.2.0 step 5-20a C3): the trips and the orders on them; a release, a stop added on
// the road or a revoke also the invoices and the stock; a vehicle moved, the fleet. Never every live query, never a directory
const TRIP: readonly LiveScope[] = ['trips'];
const TRIP_PAPERS: readonly LiveScope[] = ['trips', 'invoices'];
const TRIP_INVOICED: readonly LiveScope[] = ['trips', 'invoices', 'stock'];
const VEHICLE_YARD: readonly LiveScope[] = ['vehicles'];

function liveActions(refresh: LiveRefresh): LogisticsActions {
  const write = async <T>(scopes: readonly LiveScope[], run: (b: Live) => Promise<T>): Promise<T> => {
    const result = await run(await loadLive());
    refresh(scopes);
    return result;
  };
  return {
    assignTrip: (body: unknown, _actorId: string) =>
      write(TRIP, async (b) => {
        const t = await b.createTrip(tripBody(body as CreateTripBody));
        return { tripId: t.tripId, tripNumber: t.tripNumber, vehicleReg: t.vehicleReg, stops: t.stops };
      }),
    releaseTrip: (id: string, _actorId: string) =>
      write(TRIP_INVOICED, async (b) => {
        const r = await b.releaseTrip(id);
        const generatedInvoices: GeneratedInvoice[] = r.generatedInvoices.flatMap((g) => {
          const several = severalInvoices(toOrderInvoices(g.invoices));
          return (several.length > 0 ? several : [g]).map((i) => ({
            orderId: g.orderId,
            invoiceNo: i.invoiceNo ?? null,
            irn: i.irn ?? null,
            ewbNo: i.ewbNo ?? null,
            ...(g.reused ? { reused: true as const } : {}),
            ...(g.earlierAttempt ? { earlierAttempt: true as const } : {}),
          }));
        });
        return { tripId: r.tripId, tripNumber: r.tripNumber, vehicleReg: r.vehicleReg, generatedInvoices };
      }),
    revokeFromTrip: (orderId: string, reason: string, _actorId: string) => write(TRIP_INVOICED, async (b) => b.revokeFromTrip(orderId, reason)),
    setVehicleYard: (vehicleId: string, yardId: string, reason: string, _actorId: string) => write(VEHICLE_YARD, async (b) => b.setVehicleYard(vehicleId, yardId, reason)),
    // The supervisor's overrides on a trip on the road (dispatch:trip_override), each with a reason
    addStop: (tripId: string, body: AddStopBody, _actorId: string) =>
      write(TRIP_INVOICED, async (b) => {
        const r = await b.addStop(tripId, body);
        return { tripNumber: r.tripNumber, orderNo: r.orderNo, stop: r.stop, invoiceNo: r.invoiceNo ?? null, ewbNo: r.ewbNo ?? null, irn: r.irn ?? null, ...toOrderInvoices(r.invoices), reused: r.reused, ewayBillTallyAlter: r.ewayBillTallyAlter ?? null };
      }),
    moveStop: (orderId: string, toTripId: string, reason: string, _actorId: string) => write(TRIP_PAPERS, async (b) => b.moveStop(orderId, toTripId, reason)),
    removeStop: (orderId: string, reason: string, _actorId: string) => write(TRIP_PAPERS, async (b) => b.removeStop(orderId, reason)),
  };
}

/** A stop added on the road: the order at the bay, the supervisor's reason, and any freight. */
export interface AddStopBody {
  orderId: string;
  reason: string;
  extraCharges?: number;
}

/** What an added stop answers: its place on the trip and the documents it went out with. */
export interface StopAdded {
  tripNumber: string;
  orderNo: string;
  stop: number;
  invoiceNo: string | null;
  ewbNo: string | null;
  irn: string | null;
  /** Every invoice, when the order has one per godown. */
  invoices?: OrderInvoice[];
  reused: boolean;
  /** 0.2.0 piece 13a: REQUESTED when the e-Way Bill's change waits for Tally (the sale's voucher altered next). */
  ewayBillTallyAlter?: string | null;
}

export interface LogisticsActions {
  assignTrip: (body: unknown, actorId: string) => Promise<{ tripId: string; tripNumber: string; vehicleReg: string; stops: { orderId: string }[] }>;
  releaseTrip: (id: string, actorId: string) => Promise<{ tripId: string; tripNumber: string; vehicleReg: string; generatedInvoices: GeneratedInvoice[] }>;
  revokeFromTrip: (orderId: string, reason: string, actorId: string) => Promise<unknown>;
  setVehicleYard: (vehicleId: string, yardId: string, reason: string, actorId: string) => Promise<unknown>;
  addStop: (tripId: string, body: AddStopBody, actorId: string) => Promise<StopAdded>;
  moveStop: (orderId: string, toTripId: string, reason: string, actorId: string) => Promise<{ orderNo: string; fromTrip: string; toTrip: string; stop: number; status: string; ewayBillTallyAlter?: string | null }>;
  removeStop: (orderId: string, reason: string, actorId: string) => Promise<ApiRemoveStopResult>;
}

/** Trip and yard writes for the desk on screen. */
export function useLogisticsActions(): LogisticsActions {
  const qc = useQueryClient();
  return useMemo(() => liveActions(liveRefresh(qc)), [qc]);
}
