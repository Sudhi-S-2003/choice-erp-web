// D: parking yards and where each vehicle is. Every journey records two yards chosen by the person
// doing it: "taken from" when it starts (the driver starting a trip, the godown person dispatching a
// transfer) and "parked at" when it ends (the driver closing the trip, the godown receiving the
// transfer). Parked at becomes the vehicle's current yard. A taken-from yard that differs from the one
// on record is accepted but flagged for management as a location mismatch. Only the supervisor manages
// the yard master and corrects a vehicle's yard by hand.
import type { Database, DeliveryTrip, StockTransfer, Vehicle, Yard } from '../types';
import { getDb, nowIso, transact, uid } from './db';
import { badRequest, conflict, notFound } from './errors';
import { audit } from './orders';
import { DEMO_ACCESS } from '../data/demoAccess';
import { requirePermission } from './roles';
import { parse, vehicleYardSchema, yardNameSchema } from './schemas';

const ACTIVE_TRIP: DeliveryTrip['status'][] = ['LOADING', 'LOAD_CHECKED', 'STAGED', 'OUT_FOR_DELIVERY'];

const requireSupervisor = (db: Database, actorId: string, message: string) => requirePermission(db, actorId, DEMO_ACCESS.yardManage, message);

export const yardName = (db: Pick<Database, 'yards'>, id: string | null | undefined) => (id ? db.yards.find((y) => y.id === id)?.name ?? 'Unknown yard' : 'No yard recorded');

/** An active yard, or 400. */
export function activeYard(db: Database, id: string | null | undefined, what: string): Yard {
  const yard = id ? db.yards.find((y) => y.id === id) : undefined;
  if (!id) throw badRequest('YARD_REQUIRED', `Choose the yard the vehicle is ${what}.`);
  if (!yard || !yard.active) throw notFound(`Yard ${id}`);
  return yard;
}

/**
 * Start of a journey: checks the yard the person says they took the vehicle from against the one on
 * record. A difference is accepted and written to the audit trail as a location mismatch. Returns the
 * recorded yard, which the journey keeps.
 */
export function takeVehicleFrom(db: Database, vehicle: Vehicle, takenFromYardId: string, actorId: string, journey: { label: string; refs: { tripId?: string; transferId?: string } }) {
  const taken = activeYard(db, takenFromYardId, 'taken from');
  const recorded = vehicle.currentYardId;
  if (recorded !== taken.id) {
    audit(
      db,
      actorId,
      null,
      'YARD_MISMATCH',
      `${vehicle.regNumber} recorded at ${yardName(db, recorded)}, taken from ${taken.name} (${journey.label})`,
      { ...journey.refs, vehicleId: vehicle.id, yardId: taken.id },
    );
  }
  return recorded;
}

/** End of a journey: the vehicle is now parked at this yard. */
export function parkVehicle(db: Database, vehicle: Vehicle, parkedAtYardId: string) {
  const yard = activeYard(db, parkedAtYardId, 'parked at');
  vehicle.currentYardId = yard.id;
  return yard;
}

export const isMismatch = (j: Pick<DeliveryTrip, 'takenFromYardId' | 'recordedYardId'>) => !!j.takenFromYardId && j.recordedYardId !== j.takenFromYardId;

// ---------------------------------------------------------------------------
// Yard master (supervisor)
// ---------------------------------------------------------------------------

function assertUniqueName(db: Database, name: string, exceptId?: string) {
  if (db.yards.some((y) => y.active && y.id !== exceptId && y.name.toLowerCase() === name.toLowerCase())) throw conflict('YARD_EXISTS', `There is already a yard called ${name}.`);
}

/** POST /api/yards */
export function createYard(input: unknown, actorId: string) {
  const { name } = parse(yardNameSchema, input);
  return transact((db) => {
    requireSupervisor(db, actorId, 'Only the supervisor can add a yard.');
    assertUniqueName(db, name);
    const yard: Yard = { id: uid('yard'), name, active: true, createdAt: nowIso() };
    db.yards.push(yard);
    audit(db, actorId, null, 'YARD_ADDED', `${name} added`, { yardId: yard.id });
    return yard;
  });
}

/** PATCH /api/yards/:id */
export function renameYard(id: string, input: unknown, actorId: string) {
  const { name } = parse(yardNameSchema, input);
  return transact((db) => {
    requireSupervisor(db, actorId, 'Only the supervisor can rename a yard.');
    const yard = activeYard(db, id, 'at');
    if (yard.name === name) return yard;
    assertUniqueName(db, name, id);
    const before = yard.name;
    yard.name = name;
    audit(db, actorId, null, 'YARD_RENAMED', `${before} renamed ${name}`, { yardId: yard.id });
    return yard;
  });
}

/** DELETE /api/yards/:id — only while no vehicle is recorded there. The yard is kept (inactive) for old journeys. */
export function removeYard(id: string, actorId: string) {
  return transact((db) => {
    requireSupervisor(db, actorId, 'Only the supervisor can remove a yard.');
    const yard = activeYard(db, id, 'at');
    const here = db.vehicles.filter((v) => v.currentYardId === yard.id);
    if (here.length) throw conflict('YARD_IN_USE', `${yard.name} still has ${here.map((v) => v.regNumber).join(', ')}; move ${here.length === 1 ? 'it' : 'them'} first.`);
    if (db.yards.filter((y) => y.active).length <= 1) throw conflict('LAST_YARD', 'Keep at least one yard.');
    yard.active = false;
    audit(db, actorId, null, 'YARD_REMOVED', `${yard.name} removed`, { yardId: yard.id });
    return yard;
  });
}

/** POST /api/vehicles/:id/yard — the supervisor corrects where a vehicle is, with a reason. */
export function setVehicleYard(vehicleId: string, input: unknown, actorId: string) {
  const { yardId, reason } = parse(vehicleYardSchema, input);
  return transact((db) => {
    requireSupervisor(db, actorId, "Only the supervisor can correct a vehicle's yard.");
    const vehicle = db.vehicles.find((v) => v.id === vehicleId);
    if (!vehicle) throw notFound('Vehicle');
    const yard = activeYard(db, yardId, 'at');
    if (vehicle.currentYardId === yard.id) throw conflict('SAME_YARD', `${vehicle.regNumber} is already recorded at ${yard.name}.`);
    const from = vehicle.currentYardId;
    vehicle.currentYardId = yard.id;
    db.yardCorrections.push({ id: uid('yc'), vehicleId: vehicle.id, fromYardId: from, toYardId: yard.id, reason, by: actorId, at: nowIso() });
    audit(db, actorId, null, 'VEHICLE_YARD_SET', `${vehicle.regNumber}: ${yardName(db, from)} → ${yard.name} (correction: ${reason})`, { vehicleId: vehicle.id, yardId: yard.id });
    return { vehicleId: vehicle.id, yardId: yard.id };
  });
}

// ---------------------------------------------------------------------------
// Read models: the fleet board and each vehicle's location history
// ---------------------------------------------------------------------------

export type VehicleState = 'FREE' | 'LOADING' | 'LOAD_CHECKED' | 'RELEASED' | 'ON_ROAD' | 'IN_TRANSIT';

export const VEHICLE_STATE_LABEL: Record<VehicleState, string> = {
  FREE: 'Free',
  LOADING: 'Loading',
  LOAD_CHECKED: 'Load checked',
  RELEASED: 'Released',
  ON_ROAD: 'On the road',
  IN_TRANSIT: 'Transfer in transit',
};

const TRIP_STATE: Record<string, VehicleState> = { LOADING: 'LOADING', LOAD_CHECKED: 'LOAD_CHECKED', STAGED: 'RELEASED', OUT_FOR_DELIVERY: 'ON_ROAD' };

const shortName = (db: Database, id: string | null) => (id ? db.users.find((u) => u.id === id)?.fullName.split(' (')[0] ?? id : '');

export function vehicleStatus(db: Database, v: Vehicle) {
  const trip = db.trips.find((t) => t.vehicleId === v.id && ACTIVE_TRIP.includes(t.status)) ?? null;
  const transfer = db.transfers.find((t) => t.vehicleId === v.id && t.status === 'IN_TRANSIT') ?? null;
  const state: VehicleState = transfer ? 'IN_TRANSIT' : trip ? TRIP_STATE[trip.status] : 'FREE';
  return {
    id: v.id,
    regNumber: v.regNumber,
    model: v.model,
    currentOdometer: v.currentOdometer,
    yardId: v.currentYardId,
    yard: yardName(db, v.currentYardId),
    state,
    stateLabel: VEHICLE_STATE_LABEL[state],
    trip: trip && { id: trip.id, tripNumber: trip.tripNumber, route: trip.routeName, driver: shortName(db, trip.driverId), takenFrom: trip.takenFromYardId ? yardName(db, trip.takenFromYardId) : null, mismatch: isMismatch(trip) },
    transfer: transfer && {
      id: transfer.id,
      challanNo: transfer.challanNo,
      route: `${db.godowns.find((g) => g.id === transfer.fromGodownId)?.name ?? ''} → ${db.godowns.find((g) => g.id === transfer.toGodownId)?.name ?? ''}`,
      by: shortName(db, transfer.createdBy),
      takenFrom: transfer.takenFromYardId ? yardName(db, transfer.takenFromYardId) : null,
      mismatch: isMismatch(transfer),
    },
  };
}
export type VehicleStatusView = ReturnType<typeof vehicleStatus>;

/** GET /api/fleet/board — each yard with the vehicles parked there, and what is on the road. */
export function fleetBoard() {
  const db = getDb() as Database;
  const vehicles = db.vehicles.map((v) => vehicleStatus(db, v));
  const away = (v: VehicleStatusView) => v.state === 'ON_ROAD' || v.state === 'IN_TRANSIT';
  const yards = db.yards
    .filter((y) => y.active)
    .map((y) => ({ ...y, vehicles: vehicles.filter((v) => v.yardId === y.id && !away(v)) }));
  const activeIds = new Set(yards.map((y) => y.id));
  return {
    yards,
    onRoad: vehicles.filter(away),
    /** Not on the road and not at an active yard (no yard recorded yet). */
    unplaced: vehicles.filter((v) => !away(v) && (!v.yardId || !activeIds.has(v.yardId))),
    vehicles,
    mismatches: [...db.trips, ...db.transfers].filter(isMismatch).length,
  };
}
export type FleetBoard = ReturnType<typeof fleetBoard>;

export interface LocationRow {
  id: string;
  /** When the journey started (or the correction was made). */
  at: string;
  endedAt: string | null;
  kind: 'TRIP' | 'TRANSFER' | 'CORRECTION';
  /** Trip or challan number; null for a correction. */
  journey: string | null;
  tripId: string | null;
  transferId: string | null;
  person: string;
  /** Who parked it, when different from `person` (a transfer's receiver). */
  parkedBy: string | null;
  takenFrom: string | null;
  parkedAt: string | null;
  /** The yard on record when it was taken, when that differs from `takenFrom`. */
  recordedAt: string | null;
  mismatch: boolean;
  note: string | null;
}

/** GET /api/vehicles/:id/locations — every journey and correction, newest first. */
export function vehicleHistory(vehicleId: string) {
  const db = getDb() as Database;
  const vehicle = db.vehicles.find((v) => v.id === vehicleId);
  if (!vehicle) throw notFound('Vehicle');
  const name = (id: string | null) => (id ? yardName(db, id) : null);
  const trips: LocationRow[] = db.trips
    .filter((t) => t.vehicleId === vehicleId && t.startedAt)
    .map((t) => ({
      id: t.id,
      at: t.startedAt!,
      endedAt: t.closedAt,
      kind: 'TRIP',
      journey: t.tripNumber,
      tripId: t.id,
      transferId: null,
      person: shortName(db, t.driverId),
      parkedBy: null,
      takenFrom: name(t.takenFromYardId),
      parkedAt: name(t.parkedAtYardId),
      recordedAt: isMismatch(t) ? yardName(db, t.recordedYardId) : null,
      mismatch: isMismatch(t),
      note: t.routeName,
    }));
  const transfers: LocationRow[] = db.transfers
    .filter((t) => t.vehicleId === vehicleId)
    .map((t: StockTransfer) => ({
      id: t.id,
      at: t.createdAt,
      endedAt: t.receivedAt,
      kind: 'TRANSFER',
      journey: t.challanNo,
      tripId: null,
      transferId: t.id,
      person: shortName(db, t.createdBy),
      parkedBy: t.receivedBy && t.receivedBy !== t.createdBy ? shortName(db, t.receivedBy) : null,
      takenFrom: name(t.takenFromYardId),
      parkedAt: name(t.parkedAtYardId),
      recordedAt: isMismatch(t) ? yardName(db, t.recordedYardId) : null,
      mismatch: isMismatch(t),
      note: `${db.godowns.find((g) => g.id === t.fromGodownId)?.name ?? ''} → ${db.godowns.find((g) => g.id === t.toGodownId)?.name ?? ''}`,
    }));
  const corrections: LocationRow[] = db.yardCorrections
    .filter((c) => c.vehicleId === vehicleId)
    .map((c) => ({
      id: c.id,
      at: c.at,
      endedAt: c.at,
      kind: 'CORRECTION',
      journey: null,
      tripId: null,
      transferId: null,
      person: shortName(db, c.by),
      parkedBy: null,
      takenFrom: name(c.fromYardId),
      parkedAt: name(c.toYardId),
      recordedAt: null,
      mismatch: false,
      note: c.reason,
    }));
  return {
    vehicle: vehicleStatus(db, vehicle),
    rows: [...trips, ...transfers, ...corrections].sort((a, b) => b.at.localeCompare(a.at)),
  };
}
export type VehicleHistory = ReturnType<typeof vehicleHistory>;

/** GET /api/yards — active yards, for pickers. */
export function listYards() {
  const db = getDb() as Database;
  return db.yards.filter((y) => y.active).map((y) => ({ ...y, vehicles: db.vehicles.filter((v) => v.currentYardId === y.id).length }));
}
