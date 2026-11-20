// D: yards, the fleet board and each vehicle's location history: where every vehicle is (parked at a yard, loading,
// on the road, on a transfer), the board grouped by yard, and every journey and correction.
import type { Yard } from '../types';

export type VehicleState = 'FREE' | 'LOADING' | 'LOAD_CHECKED' | 'RELEASED' | 'ON_ROAD' | 'IN_TRANSIT';

/** The trip a vehicle is on, as the fleet board shows it. */
export interface VehicleTrip {
  id: string;
  tripNumber: string;
  route: string;
  driver: string;
  takenFrom: string | null;
  mismatch: boolean;
}

/** The godown transfer a vehicle is on, as the fleet board shows it. */
export interface VehicleTransfer {
  id: string;
  challanNo: string;
  route: string;
  by: string;
  takenFrom: string | null;
  mismatch: boolean;
}

export interface VehicleStatusView {
  id: string;
  regNumber: string;
  model: string;
  currentOdometer: number;
  yardId: string | null;
  yard: string;
  state: VehicleState;
  stateLabel: string;
  trip: VehicleTrip | null;
  transfer: VehicleTransfer | null;
}

/** An active yard with the vehicles parked there. */
export interface YardWithVehicles extends Yard {
  vehicles: VehicleStatusView[];
}

/** GET /api/fleet/board — each yard with the vehicles parked there, and what is on the road. */
export interface FleetBoard {
  yards: YardWithVehicles[];
  onRoad: VehicleStatusView[];
  /** Not on the road and not at an active yard (no yard recorded yet). */
  unplaced: VehicleStatusView[];
  vehicles: VehicleStatusView[];
  mismatches: number;
}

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

/** GET /api/vehicles/:id/locations — the vehicle and every journey and correction, newest first. */
export interface VehicleHistory {
  vehicle: VehicleStatusView;
  rows: LocationRow[];
}

/** GET /fleet/yards — an active yard with how many vehicles it holds, for pickers (the list carries no creation time). */
export interface YardRow extends Omit<Yard, 'createdAt'> {
  vehicles: number;
}
