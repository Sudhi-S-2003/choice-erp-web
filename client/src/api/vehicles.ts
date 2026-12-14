// The vehicle master (logistics-dispatch-service, fleet/vehicles.service.ts): add and edit vehicles, retire and reinstate
// them, their stays in the workshop and their papers. Writes need logistics:vehicle_manage; the reads follow the fleet's
// (dispatch:manifest_assign or logistics:fleet_manage). Registration numbers come back in one written form,
// "KL-01-AB-1234" or "22-BH-1234-AB": the service checks and writes them. Paths from ./endpoints.ts.
import { z } from 'zod';
import { request } from './client';
import { ENDPOINTS, pathOf } from './endpoints';
import { PageMetaSchema } from './paging';

const text = z.string().nullish();

export const VEHICLE_OWNERSHIP = ['OWN', 'HIRED'] as const;
export const FUEL_TYPES = ['DIESEL', 'PETROL', 'CNG', 'ELECTRIC'] as const;
export const PAPER_KINDS = ['RC', 'INSURANCE', 'FITNESS', 'PERMIT', 'PUC', 'ROAD_TAX'] as const;
export type VehicleOwnership = (typeof VEHICLE_OWNERSHIP)[number];
export type FuelType = (typeof FUEL_TYPES)[number];
export type PaperKind = (typeof PAPER_KINDS)[number];

export const PAPER_LABEL: Record<PaperKind, string> = {
  RC: 'Registration (RC)',
  INSURANCE: 'Insurance',
  FITNESS: 'Fitness certificate',
  PERMIT: 'Permit',
  PUC: 'Pollution (PUC)',
  ROAD_TAX: 'Road tax',
};
export const FUEL_LABEL: Record<FuelType, string> = { DIESEL: 'Diesel', PETROL: 'Petrol', CNG: 'CNG', ELECTRIC: 'Electric' };

const PaperInForceSchema = z.object({ id: z.string(), kind: z.enum(PAPER_KINDS), number: z.string(), validUntil: z.string(), expired: z.boolean() });
export type PaperInForce = z.infer<typeof PaperInForceSchema>;

const VehicleFields = {
  id: z.string(),
  regNumber: z.string(),
  model: z.string(),
  payloadCapacity: z.number(),
  currentOdometer: z.number(),
  status: z.enum(['AVAILABLE', 'ON_TRIP', 'MAINTENANCE']),
  currentYardId: text,
  active: z.boolean(),
  retiredAt: text,
  ownership: z.enum(VEHICLE_OWNERSHIP),
  ownerName: text,
  fuelType: z.enum(FUEL_TYPES).nullish(),
};

const VehicleRowSchema = z.object({ ...VehicleFields, yardName: text, nextPaperDue: PaperInForceSchema.nullish() });
export type VehicleRow = z.infer<typeof VehicleRowSchema>;
const VehiclePageSchema = z.object({ items: z.array(VehicleRowSchema), pagination: PageMetaSchema });

const VehicleDetailSchema = z.object({
  ...VehicleFields,
  retiredReason: text,
  yardName: text,
  journeys: z.number(),
  journeysCapped: z.boolean().optional(),
  maintenance: z
    .object({ id: z.string(), reason: z.string(), startedAt: z.string(), startedBy: z.string(), expectedBackOn: text, workshop: text })
    .nullable(),
  papers: z.array(PaperInForceSchema),
});
export type VehicleDetail = z.infer<typeof VehicleDetailSchema>;

const PaperSchema = z.object({
  id: z.string(),
  kind: z.enum(PAPER_KINDS),
  number: z.string(),
  validFrom: text,
  validUntil: z.string(),
  note: text,
  addedBy: z.string(),
  addedAt: z.string(),
  inForce: z.boolean(),
  expired: z.boolean(),
  dueSoon: z.boolean(),
});
export type VehiclePaper = z.infer<typeof PaperSchema>;
const PapersSchema = z.object({ items: z.array(PaperSchema) });

const MaintenanceSchema = z.object({
  id: z.string(),
  reason: z.string(),
  startedAt: z.string(),
  startedBy: z.string(),
  startOdometer: z.number(),
  expectedBackOn: text,
  endedAt: text,
  endedBy: text,
  endOdometer: z.number().nullish(),
  workshop: text,
  cost: z.number().nullish(),
  note: text,
  // A stay entered by mistake and cancelled while open (0.2.0 piece 9d): endedAt is when, no reading or cost
  cancelledAt: text,
  cancelReason: text,
});
export type MaintenanceStay = z.infer<typeof MaintenanceSchema>;
const MaintenancePageSchema = z.object({ items: z.array(MaintenanceSchema), pagination: PageMetaSchema });

const ExpiringSchema = z.object({ id: z.string(), vehicleId: z.string(), regNumber: z.string(), model: z.string(), kind: z.enum(PAPER_KINDS), number: z.string(), validUntil: z.string(), expired: z.boolean() });
export type ExpiringPaper = z.infer<typeof ExpiringSchema>;
const ExpiringPageSchema = z.object({ items: z.array(ExpiringSchema), pagination: PageMetaSchema });

export type VehicleActiveFilter = 'true' | 'false' | 'all';

/** GET /fleet/vehicles: one page, searched on registration and model, in service by default. */
export const listVehicles = (q: { page: number; limit: number; search?: string; active?: VehicleActiveFilter; status?: string }, signal?: AbortSignal) =>
  request(ENDPOINTS.fleet.vehicles, {
    // `active` is left out for the default (in service), which the service assumes: an older service refuses the field
    query: { page: q.page, limit: q.limit, search: q.search?.trim() || undefined, active: q.active && q.active !== 'true' ? q.active : undefined, status: q.status || undefined, sortBy: 'regNumber', sortOrder: 'asc' },
    signal,
    schema: VehiclePageSchema,
  });

export const getVehicle = (id: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.fleet.vehicle, { id }), { signal, schema: VehicleDetailSchema });

export interface VehicleBody {
  regNumber: string;
  model: string;
  payloadCapacity: number;
  ownership: VehicleOwnership;
  ownerName?: string;
  fuelType?: FuelType;
  currentOdometer: number;
}
export const createVehicle = (body: VehicleBody & { yardId: string }) => request(ENDPOINTS.fleet.vehicles, { body, schema: VehicleDetailSchema });
export const updateVehicle = (id: string, body: VehicleBody & { odometerReason?: string }) =>
  request(pathOf(ENDPOINTS.fleet.vehicle, { id }), { method: 'PUT', body, schema: VehicleDetailSchema });
export const retireVehicle = (id: string, reason: string) => request(pathOf(ENDPOINTS.fleet.vehicleRetire, { id }), { body: { reason: reason.trim() }, schema: VehicleDetailSchema });
export const reinstateVehicle = (id: string, reason: string) =>
  request(pathOf(ENDPOINTS.fleet.vehicleReinstate, { id }), { body: { reason: reason.trim() }, schema: VehicleDetailSchema });

export const startMaintenance = (id: string, body: { reason: string; expectedBackOn?: string; workshop?: string }) =>
  request(pathOf(ENDPOINTS.fleet.vehicleMaintenance, { id }), { body, schema: VehicleDetailSchema });
export const endMaintenance = (id: string, body: { odometer: number; cost?: number; workshop?: string; note?: string }) =>
  request(pathOf(ENDPOINTS.fleet.vehicleMaintenanceEnd, { id }), { body, schema: VehicleDetailSchema });
/** PUT .../maintenance/:stayId: the open stay's work, workshop and expected return; a field left out is cleared. */
export interface CorrectStayBody {
  reason: string;
  workshop?: string;
  expectedBackOn?: string;
}
export const correctMaintenance = (id: string, stayId: string, body: CorrectStayBody) =>
  request(pathOf(ENDPOINTS.fleet.vehicleMaintenanceStay, { id, stayId }), { method: 'PUT', body, schema: VehicleDetailSchema });
/** POST .../maintenance/:stayId/cancel: a stay entered by mistake; the vehicle is free again at the reading it went in with. */
export const cancelMaintenance = (id: string, stayId: string, reason: string) =>
  request(pathOf(ENDPOINTS.fleet.vehicleMaintenanceCancel, { id, stayId }), { body: { reason: reason.trim() }, schema: VehicleDetailSchema });
// `from`, `to`: business days the stay began (startedAt), both included
export const listMaintenance = (id: string, q: { page: number; limit: number; from?: string; to?: string }, signal?: AbortSignal) =>
  request(pathOf(ENDPOINTS.fleet.vehicleMaintenance, { id }), { query: { ...q, from: q.from || undefined, to: q.to || undefined }, signal, schema: MaintenancePageSchema });

export const listVehiclePapers = (id: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.fleet.vehicleDocuments, { id }), { signal, schema: PapersSchema });
export interface PaperBody {
  number: string;
  validFrom?: string;
  validUntil: string;
  note?: string;
}
export const addVehiclePaper = (id: string, body: PaperBody & { kind: PaperKind }) => request(pathOf(ENDPOINTS.fleet.vehicleDocuments, { id }), { body, schema: PapersSchema });
export const updateVehiclePaper = (id: string, documentId: string, body: PaperBody) =>
  request(pathOf(ENDPOINTS.fleet.vehicleDocument, { id, documentId }), { method: 'PUT', body, schema: PapersSchema });
export const removeVehiclePaper = (id: string, documentId: string, reason: string) =>
  request(pathOf(ENDPOINTS.fleet.vehicleDocumentRemove, { id, documentId }), { body: { reason: reason.trim() }, schema: PapersSchema });

/** GET /fleet/documents/expiring: papers in force of vehicles in service running out within `withinDays`, run out first. */
export const listExpiringPapers = (q: { page: number; limit: number; withinDays?: number }, signal?: AbortSignal) =>
  request(ENDPOINTS.fleet.expiringDocuments, { query: { page: q.page, limit: q.limit, withinDays: q.withinDays ?? 30 }, signal, schema: ExpiringPageSchema });

/**
 * "kl 01 ab 1234" to "KL-01-AB-1234": the one written form the service stores (normaliseRegNumber in
 * fleet/vehicles.service.ts, kept the same), so the form shows what will be saved. Null when it is not a registration.
 */
export function regNumberOf(input: string): string | null {
  const compact = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const bh = /^(\d{2})BH(\d{4})([A-Z]{1,2})$/.exec(compact);
  if (bh) return `${bh[1]}-BH-${bh[2]}-${bh[3]}`;
  const std = /^([A-Z]{2})(\d{1,2})([A-Z]{0,3})(\d{1,4})$/.exec(compact);
  if (!std) return null;
  const [, state, district, series, number] = std;
  return [state, district.padStart(2, '0'), series, number.padStart(4, '0')].filter(Boolean).join('-');
}

// ---------------------------------------------------------------- web 0.1.0: a vehicle's history
// GET /fleet/vehicles/:id/history (dispatch:manifest_assign or logistics:fleet_manage), fleet.service.ts history, read 26 Nov
// 2026: one stream of what happened to the vehicle, newest first: trips assigned, started and closed, a yard that did not
// match, moves between yards, transfers out and in, added, edited, retired and back, the workshop. Filters: `eventType` (a
// comma list), `from`/`to` (business dates on the event). Yards come as names, the person as an id.

export const VEHICLE_EVENTS = [
  'TRIP_ASSIGNED',
  'TRIP_STARTED',
  'TRIP_CLOSED',
  'YARD_MISMATCH',
  'RELOCATED',
  'TRANSFER_DISPATCHED',
  'TRANSFER_RECEIVED',
  'ADDED',
  'EDITED',
  'RETIRED',
  'REINSTATED',
  'MAINTENANCE_STARTED',
  'MAINTENANCE_ENDED',
  'MAINTENANCE_CANCELLED',
] as const;
export type VehicleEvent = (typeof VEHICLE_EVENTS)[number];
export const VEHICLE_EVENT_LABEL: Record<VehicleEvent, string> = {
  TRIP_ASSIGNED: 'Given a trip',
  TRIP_STARTED: 'Trip started',
  TRIP_CLOSED: 'Trip closed',
  YARD_MISMATCH: 'Taken from another yard',
  RELOCATED: 'Moved to another yard',
  TRANSFER_DISPATCHED: 'Left on a transfer',
  TRANSFER_RECEIVED: 'Arrived on a transfer',
  ADDED: 'Added',
  EDITED: 'Details changed',
  RETIRED: 'Retired',
  REINSTATED: 'Back in service',
  MAINTENANCE_STARTED: 'Into the workshop',
  MAINTENANCE_ENDED: 'Back from the workshop',
  MAINTENANCE_CANCELLED: 'Workshop stay cancelled',
};

const HistorySchema = z.object({
  id: z.string(),
  eventType: z.string(),
  tripId: text,
  tripNumber: text,
  fromYard: text,
  toYard: text,
  odometer: z.number().nullish(),
  reason: text,
  byUserId: text,
  at: z.string(),
});
export type VehicleHistoryEntry = z.infer<typeof HistorySchema>;
const HistoryPageSchema = z.object({ items: z.array(HistorySchema), pagination: PageMetaSchema });

export interface VehicleHistoryFilters {
  eventType?: VehicleEvent | '';
  from?: string;
  to?: string;
}

/** GET /fleet/vehicles/:id/history: one page, newest first. */
export const listVehicleHistory = (id: string, f: VehicleHistoryFilters, q: { page: number; limit: number }, signal?: AbortSignal) =>
  request(pathOf(ENDPOINTS.screens010.vehicleHistory, { id }), {
    query: { page: q.page, limit: Math.min(Math.max(1, q.limit), 100), eventType: f.eventType || undefined, from: f.from || undefined, to: f.to || undefined, sortOrder: 'desc' },
    signal,
    schema: HistoryPageSchema,
  });
