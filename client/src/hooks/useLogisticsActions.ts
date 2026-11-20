// Billing's trip writes and the supervisor's yard writes, on the live API (Stage 5). Each answers in the shape the
// screens read (LogisticsActions below). The gate's and the driver's changes are not here: they wait in the phone outbox
// (store/outbox.ts) and go live through api/inventoryLive.ts.
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { ApiRemoveStopResult, CreateTripBody } from '../api/logistics';
import type { GeneratedInvoice } from '../domain/dispatch';
import { LIVE } from './useApi';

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

function liveActions(refresh: () => void): LogisticsActions {
  const write = async <T>(run: (b: Live) => Promise<T>): Promise<T> => {
    const result = await run(await loadLive());
    refresh();
    return result;
  };
  return {
    assignTrip: (body: unknown, _actorId: string) =>
      write(async (b) => {
        const t = await b.createTrip(tripBody(body as CreateTripBody));
        return { tripId: t.tripId, tripNumber: t.tripNumber, vehicleReg: t.vehicleReg, stops: t.stops };
      }),
    releaseTrip: (id: string, _actorId: string) =>
      write(async (b) => {
        const r = await b.releaseTrip(id);
        const generatedInvoices: GeneratedInvoice[] = r.generatedInvoices.map((g) => ({ orderId: g.orderId, invoiceNo: g.invoiceNo, irn: g.irn ?? null, ewbNo: g.ewbNo ?? null, ...(g.reused ? { reused: true as const } : {}) }));
        return { tripId: r.tripId, tripNumber: r.tripNumber, vehicleReg: r.vehicleReg, generatedInvoices };
      }),
    revokeFromTrip: (orderId: string, reason: string, _actorId: string) => write(async (b) => b.revokeFromTrip(orderId, reason)),
    createYard: (name: string, _actorId: string) => write(async (b) => b.createYard(name)),
    renameYard: (id: string, name: string, _actorId: string) => write(async (b) => b.renameYard(id, name)),
    removeYard: (id: string, _actorId: string) => write(async (b) => b.removeYard(id)),
    setVehicleYard: (vehicleId: string, yardId: string, reason: string, _actorId: string) => write(async (b) => b.setVehicleYard(vehicleId, yardId, reason)),
    // The supervisor's overrides on a trip on the road (dispatch:trip_override), each with a reason
    addStop: (tripId: string, body: AddStopBody, _actorId: string) =>
      write(async (b) => {
        const r = await b.addStop(tripId, body);
        return { tripNumber: r.tripNumber, orderNo: r.orderNo, stop: r.stop, invoiceNo: r.invoiceNo ?? null, ewbNo: r.ewbNo ?? null, irn: r.irn ?? null, reused: r.reused };
      }),
    moveStop: (orderId: string, toTripId: string, reason: string, _actorId: string) => write(async (b) => b.moveStop(orderId, toTripId, reason)),
    removeStop: (orderId: string, reason: string, _actorId: string) => write(async (b) => b.removeStop(orderId, reason)),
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
  reused: boolean;
}

export interface LogisticsActions {
  assignTrip: (body: unknown, actorId: string) => Promise<{ tripId: string; tripNumber: string; vehicleReg: string; stops: { orderId: string }[] }>;
  releaseTrip: (id: string, actorId: string) => Promise<{ tripId: string; tripNumber: string; vehicleReg: string; generatedInvoices: GeneratedInvoice[] }>;
  revokeFromTrip: (orderId: string, reason: string, actorId: string) => Promise<unknown>;
  createYard: (name: string, actorId: string) => Promise<{ id: string; name: string }>;
  renameYard: (id: string, name: string, actorId: string) => Promise<{ id: string; name: string }>;
  removeYard: (id: string, actorId: string) => Promise<unknown>;
  setVehicleYard: (vehicleId: string, yardId: string, reason: string, actorId: string) => Promise<unknown>;
  addStop: (tripId: string, body: AddStopBody, actorId: string) => Promise<StopAdded>;
  moveStop: (orderId: string, toTripId: string, reason: string, actorId: string) => Promise<{ orderNo: string; fromTrip: string; toTrip: string; stop: number; status: string }>;
  removeStop: (orderId: string, reason: string, actorId: string) => Promise<ApiRemoveStopResult>;
}

/** Trip and yard writes for the desk on screen. */
export function useLogisticsActions(): LogisticsActions {
  const qc = useQueryClient();
  return useMemo(() => liveActions(() => void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === LIVE })), [qc]);
}
