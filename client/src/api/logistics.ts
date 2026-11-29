// The dispatch, security gate, driver and fleet routes (logistics-dispatch-service). Shapes are the real answers, read from
// the staging traces (choice-doc/api-integration/services/logistics-dispatch-service) and the service's DTOs. The
// schemas name only what the app reads. Paths come from ./endpoints.ts.
//
// Where the API differs from 04-LOGISTICS-AND-DRIVER-DESK.md (the service is the truth):
// - A trip is created with `{ vehicleId, driverId, routeName, collectorId?, stagingBayId?, stops: [{ orderId, priority,
//   extraCharges? }] }` (priority = drop sequence). It is LOADING; no invoice yet.
// - The gate has no load-check or release route: a guard claims the trip, ticks each order's lines (`{ lineIds, loaded }`,
//   no counts), flags a line (SHORT needs the quantity found; the whole order goes back to the godown) and signs off
//   (LOAD_CHECKED). Claim, tick, flag and sign-off need dispatch:gate_check BY NAME: the supervisor's `*` gets 403
//   GATE_ROLE_REQUIRED. The gate queue has counts only; the checklist is the trip itself (GET /dispatch/trips/:id).
// - Billing releases the trip (POST /dispatch/trips/:id/release, dispatch:trip_release): it mints each stop's invoice, IRN
//   and e-Way Bill and the trip is STAGED. There is no gate or exit pass. The trip leaves when the driver starts it.
// - The driver starts (`{ startOdometer, takenFromYardId }`), delivers each order (POST /driver/orders/:id/deliver:
//   receiver, a mandatory POD photo, optional "lat,lng", and the money collected, which must equal what is due) and
//   completes (`{ endOdometer, parkedAtYardId }`); the service adds up the cash. Only delivery takes an idempotency key
//   (`sourceRequestId`: a replay returns the first result). Start and complete answer a replay with 409 TRIP_INVALID_STATE.
//   No time from the phone is accepted: a delivery made offline is stamped when it syncs.
import { z } from 'zod';
import { download, request, type Query } from './client';
import { ENDPOINTS, pathOf } from './endpoints';
import { PageMetaSchema, pagedGet } from './paging';

const text = z.string().nullish();
const byId = (id: string) => ({ id });

async function everyPage<T>(fetchPage: (page: number) => Promise<{ items: T[]; pagination: { hasNextPage: boolean } }>, max = 10): Promise<T[]> {
  const out: T[] = [];
  for (let page = 1; page <= max; page++) {
    const res = await fetchPage(page);
    out.push(...res.items);
    if (!res.pagination.hasNextPage) break;
  }
  return out;
}

export const TRIP_STATUSES = ['LOADING', 'LOAD_CHECKED', 'STAGED', 'OUT_FOR_DELIVERY', 'TRIP_CLOSED', 'CANCELLED'] as const;
export type ApiTripStatus = (typeof TRIP_STATUSES)[number];
const STOP_STATUSES = ['PENDING', 'RECHECK', 'DELIVERED', 'RETURNED_TO_DEPOT', 'REMOVED', 'MOVED'] as const;

// ---------------------------------------------------------------- dispatch

/** An order ready for a truck (VERIFIED, or invoiced and brought back to the depot). */
const StagingRowSchema = z.object({
  orderId: z.string(),
  orderNo: z.string(),
  invoiceNo: text,
  customerId: z.string(),
  customerName: z.string(),
  status: z.string(),
  priority: z.string(),
  paymentMode: text,
  grandTotal: z.number(),
  collectable: z.number(),
  wantedBy: text,
  lineCount: z.number(),
  /** Already put on a loading truck here, before the order service caught up: not to be offered again. */
  assignedTrip: z.object({ id: z.string(), tripNumber: z.string() }).nullish(),
  createdAt: z.string(),
});
export type ApiStagingRow = z.infer<typeof StagingRowSchema>;
const StagingPageSchema = z.object({ items: z.array(StagingRowSchema), pagination: PageMetaSchema });

const ActiveRefSchema = z.object({ tripId: z.string(), tripNumber: z.string(), status: z.string() });
const DispatchFleetSchema = z.object({
  vehicles: z.array(
    z.object({
      id: z.string(),
      regNumber: z.string(),
      model: z.string(),
      payloadCapacity: z.number(),
      currentOdometer: z.number(),
      status: z.enum(['AVAILABLE', 'ON_TRIP', 'MAINTENANCE']),
      currentYardId: text,
      yardName: text,
      activeTrip: ActiveRefSchema.nullish(),
      activeTransfer: z.object({ transferId: z.string(), challanNo: z.string() }).nullish(),
      /** Papers in force that have run out (fleet/vehicle-papers.ts): dispatch warns before assigning the vehicle. */
      expiredPapers: z.array(z.object({ kind: z.string(), validUntil: z.string() })).nullish(),
    }),
  ),
  /** Active staff holding trip:driver_run_view by name. */
  drivers: z.array(z.object({ id: z.string(), name: z.string(), activeTrip: ActiveRefSchema.nullish() })),
  /** Who may collect a trip's cash besides the counter; both books: filter by `companies`. */
  collectors: z.array(z.object({ id: z.string(), name: z.string(), companies: z.array(z.string()) })),
});
export type ApiDispatchFleet = z.infer<typeof DispatchFleetSchema>;

const LineSchema = z.object({
  lineId: z.string(),
  sku: z.string(),
  itemName: z.string(),
  uom: z.string(),
  qty: z.number(),
  loaded: z.boolean(),
  loadedBy: text,
  flagged: z.boolean(),
  flagIssue: z.enum(['SHORT', 'MISSING', 'DAMAGED']).nullish(),
  flagReason: text,
});

const CollectionSchema = z.object({
  mode: z.enum(['CASH', 'UPI', 'CHEQUE']),
  amount: z.number(),
  reference: text,
  bankName: text,
  chequeDate: text,
  photoUrl: text,
});

const StopSchema = z.object({
  stopId: z.string(),
  orderId: z.string(),
  orderNo: z.string(),
  priority: z.number(),
  status: z.enum(STOP_STATUSES),
  statusNote: text,
  customer: z.object({ id: z.string(), name: z.string(), phone: text, address: text, gstin: text }),
  paymentMode: z.enum(['CASH', 'UPI', 'CREDIT']),
  grandTotal: z.number(),
  extraCharges: z.number(),
  /** What the driver collects (0 on credit). */
  collectable: z.number(),
  invoiceNo: text,
  irn: text,
  ewbNo: text,
  /**
   * The 19 Nov 2026 update (when the service reads compliance): whether the stop's invoice needs an e-Way Bill by compliance's rule,
   * and the bill's status. Null or absent when the service cannot say: then the screen counts only what is present.
   */
  ewayBillNeeded: z.boolean().nullish(),
  ewayStatus: text,
  lines: z.array(LineSchema),
  pod: z
    .object({
      receiverName: z.string(),
      podPhotoUrl: text,
      geo: text,
      notes: text,
      deliveredAt: z.string(),
      collections: z.array(CollectionSchema),
    })
    .nullish(),
});
export type ApiStop = z.infer<typeof StopSchema>;

const YardRefSchema = z.object({ id: z.string(), name: z.string() }).nullish();

/** One trip with its stops and lines: GET /dispatch/trips/:id, and the driver's run sheet (a few fields more). */
export const TripDetailSchema = z.object({
  tripId: z.string(),
  tripNumber: z.string(),
  companyId: z.string(),
  status: z.enum(TRIP_STATUSES),
  vehicle: z.object({ id: z.string(), regNumber: z.string(), model: z.string(), payloadCapacity: z.number(), currentOdometer: z.number(), currentYardId: text }),
  driverId: z.string(),
  routeName: z.string(),
  collectorId: text,
  loadCheckedBy: text,
  securityId: text,
  loadCheckedAt: text,
  releasedBy: text,
  releasedAt: text,
  startOdometer: z.number().nullable(),
  endOdometer: z.number().nullable(),
  totalDistance: z.number().nullable(),
  takenFromYard: YardRefSchema,
  recordedYard: YardRefSchema,
  parkedAtYard: YardRefSchema,
  yardMismatch: z.boolean(),
  cashCollected: z.number(),
  chequeTotal: z.number(),
  cheques: z.array(z.object({ orderId: z.string(), invoiceNo: text, customer: z.string(), number: z.string(), bankName: z.string(), chequeDate: z.string(), amount: z.number(), photoUrl: text })),
  removedStops: z.array(z.object({ orderId: z.string(), orderNo: z.string(), invoiceNo: text, customer: z.string(), movedTo: text, detail: z.string(), at: z.string() })),
  stops: z.array(StopSchema),
  startedAt: text,
  closedAt: text,
  createdAt: z.string(),
  driverName: text,
  collectorName: text,
  securityName: text,
  loadCheckedByName: text,
  releasedByName: text,
  /** The run sheet only: the lowest start reading the service takes, and the yard on record. */
  minStartOdometer: z.number().optional(),
  recordedYardId: text,
});
export type ApiTripDetail = z.infer<typeof TripDetailSchema>;

const TripListItemSchema = z.object({ tripId: z.string(), tripNumber: z.string(), status: z.enum(TRIP_STATUSES), createdAt: z.string() });
const TripListPageSchema = z.object({ items: z.array(TripListItemSchema), pagination: PageMetaSchema });

/** POST /dispatch/trips: the stops are orders with their drop sequence (1 = first) and any delivery charge. */
export interface CreateTripBody {
  vehicleId: string;
  driverId: string;
  routeName: string;
  collectorId?: string | null;
  stagingBayId?: string;
  stops: { orderId: string; priority: number; extraCharges?: number }[];
}
const CreatedTripSchema = z.object({ tripId: z.string(), tripNumber: z.string(), vehicleReg: z.string(), status: z.string(), stops: z.array(z.object({ orderId: z.string(), orderNo: z.string(), priority: z.number() })) });
const ReleasedSchema = z.object({
  tripId: z.string(),
  tripNumber: z.string(),
  vehicleReg: z.string(),
  status: z.string(),
  generatedInvoices: z.array(z.object({ orderId: z.string(), invoiceNo: z.string(), irn: text, ewbNo: text, reused: z.boolean().optional() })),
});

/** GET /dispatch/staging (dispatch:manifest_assign): urgent first, then the soonest wanted-by. */
export const getDispatchStaging = (signal?: AbortSignal) =>
  everyPage((page) => request(ENDPOINTS.dispatch.staging, { query: { page, limit: 100 }, signal, schema: StagingPageSchema }), 5);
export const getCounterPickups = (signal?: AbortSignal) =>
  everyPage((page) => request(ENDPOINTS.dispatch.counterPickups, { query: { page, limit: 100 }, signal, schema: StagingPageSchema }), 5);
/** GET /dispatch/fleet: vehicles, drivers and collectors of both books (no query keys accepted). */
export const getDispatchFleet = (signal?: AbortSignal) => request(ENDPOINTS.fleet.dispatchFleet, { signal, schema: DispatchFleetSchema });
export const listTripIds = (params: Query = {}, signal?: AbortSignal) =>
  everyPage((page) => request(ENDPOINTS.dispatch.trips, { query: { page, limit: 100, ...params }, signal, schema: TripListPageSchema }), 3);
export const getTrip = (id: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.dispatch.trip, byId(id)), { signal, schema: TripDetailSchema });
export const createTrip = (body: CreateTripBody) => request(ENDPOINTS.dispatch.trips, { body, schema: CreatedTripSchema });
/** LOAD_CHECKED → STAGED, minting each stop's invoice, IRN and e-Way Bill (no body). */
export const releaseTrip = (id: string) => request(pathOf(ENDPOINTS.dispatch.release, byId(id)), { method: 'POST', schema: ReleasedSchema });
/** Billing takes an order off a truck before release: back to staging (POST /orders/:id/revoke, order:update). */
export const revokeFromTrip = (orderId: string, reason?: string) =>
  request(pathOf(ENDPOINTS.orders.revoke, byId(orderId)), { body: reason?.trim() ? { reason: reason.trim() } : {}, schema: z.object({ status: z.string() }) });

// ---------------------------------------------------------------- the supervisor's overrides on a trip on the road

/**
 * An open trip a stop can move to (loading, load-checked, released or on the road). No stops: their count (since release
 * the 19 Nov 2026 update the live stops only), and (19 Nov 2026 update) the driver's and collector's names.
 */
const OverrideTripSchema = z.object({
  tripId: z.string(),
  tripNumber: z.string(),
  status: z.enum(TRIP_STATUSES),
  vehicleReg: z.string(),
  driverId: z.string(),
  routeName: z.string(),
  stopCount: z.number(),
  /** Still at the bay: a stop moved there is checked with its load. */
  goesThroughGate: z.boolean(),
  driverName: text,
  collectorName: text,
});
/**
 * The trips are paged by `page` / `limit` (`pagination`), the orders that can be added by `addablePage` / `addableLimit`
 * (`addablePagination`, the 19 Nov 2026 update). An older service gives no addable paging: then the one list it gives is all there is.
 */
const OverrideOptionsSchema = z.object({
  items: z.array(OverrideTripSchema),
  pagination: PageMetaSchema.optional(),
  addable: z.array(StagingRowSchema),
  addableTotal: z.number().nullish(),
  // By cursor it says no total and no page; getOverrideOptions gives the numbered envelope again
  addablePagination: z.union([PageMetaSchema, z.object({ limit: z.number(), totalItems: z.null() })]).optional(),
  addableNextCursor: z.string().nullish(),
});
const AddablePageSchema = z.object({ items: z.array(StagingRowSchema), pagination: PageMetaSchema });
export type ApiOverrideOptions = z.infer<typeof OverrideOptionsSchema>;

/** Which page of each override list to read. */
export interface OverrideOptionsQuery {
  page: number;
  limit: number;
  addablePage: number;
  addableLimit: number;
}

/** The query one override-options read sends: both lists paged, at most 100 a page. */
export const overrideOptionsQuery = (q: OverrideOptionsQuery): Query => ({
  page: q.page,
  limit: Math.min(Math.max(1, q.limit), 100),
  addablePage: q.addablePage,
  addableLimit: Math.min(Math.max(1, q.addableLimit), 100),
});

/**
 * GET /dispatch/override-options (dispatch:trip_override): one page of the open trips and one page of the orders a stop can be
 * added from. The trips go on past the numbered pages as every list does (paging.ts); the orders have a page and a cursor of
 * their own (addablePage, addableCursor), so a read for them alone (one trip asked for) is paged here the same way.
 */
export async function getOverrideOptions(q: OverrideOptionsQuery, signal?: AbortSignal): Promise<ApiOverrideOptions> {
  const path = ENDPOINTS.dispatch.overrideOptions;
  const query = overrideOptionsQuery(q);
  if (q.limit > 1 || q.page > 1) return request(path, { query, signal, schema: OverrideOptionsSchema });
  let trips: Pick<ApiOverrideOptions, 'items' | 'pagination'> = { items: [] };
  const page = await pagedGet({
    company: null,
    path: `${path} addable`,
    query: { page: q.addablePage, limit: query.addableLimit },
    send: async ({ page: addablePage, limit: addableLimit, cursor }) => {
      const o = await request(path, { query: { limit: 1, addableLimit, ...(cursor ? { addableCursor: cursor } : { addablePage }) }, signal, schema: OverrideOptionsSchema });
      trips = { items: o.items, pagination: o.pagination };
      return { items: o.addable, pagination: o.addablePagination ?? { totalItems: o.addableTotal ?? o.addable.length }, nextCursor: o.addableNextCursor ?? null };
    },
  });
  const addable = AddablePageSchema.parse(page);
  return { ...trips, addable: addable.items, addablePagination: addable.pagination };
}

const StopAddedSchema = z.object({ tripNumber: z.string(), orderNo: z.string(), stop: z.number(), invoiceNo: text, ewbNo: text, irn: text, reused: z.boolean() });
const StopMovedSchema = z.object({ orderNo: z.string(), fromTrip: z.string(), toTrip: z.string(), stop: z.number(), status: z.string() });

/**
 * POST /dispatch/trips/:id/add-stop: a verified order (or one returned to the depot) onto a trip on the road, released on
 * that vehicle. A reason is required (422 OVERRIDE_REASON_REQUIRED); a freight charge of 0 is left out.
 */
export const addStop = (tripId: string, body: { orderId: string; reason: string; extraCharges?: number }) =>
  request(pathOf(ENDPOINTS.dispatch.addStop, byId(tripId)), {
    body: { orderId: body.orderId, reason: body.reason.trim(), ...(body.extraCharges ? { extraCharges: body.extraCharges } : {}) },
    schema: StopAddedSchema,
  });

/** POST /dispatch/orders/:id/move-stop: an undelivered stop to another open trip, with a reason. */
export const moveStop = (orderId: string, toTripId: string, reason: string) =>
  request(pathOf(ENDPOINTS.dispatch.moveStop, byId(orderId)), { body: { toTripId, reason: reason.trim() }, schema: StopMovedSchema });

/**
 * POST /dispatch/orders/:id/remove-stop: an undelivered stop back to the depot, keeping its invoice. The 19 Nov 2026 update answers
 * the order and invoice numbers too (optional: an older service gives only the status).
 */
export const RemoveStopResultSchema = z.object({ orderId: z.string(), status: z.string(), orderNo: z.string().optional(), invoiceNo: text, message: z.string().optional() });
export type ApiRemoveStopResult = z.infer<typeof RemoveStopResultSchema>;
export const removeStop = (orderId: string, reason: string) =>
  request(pathOf(ENDPOINTS.dispatch.removeStop, byId(orderId)), { body: { reason: reason.trim() }, schema: RemoveStopResultSchema });

/** The remove-stop success message: the order and its invoice by number when the answer names them, else `fallback`'s. */
export function stopRemovedMessage(r: Pick<ApiRemoveStopResult, 'orderNo' | 'invoiceNo'>, fallback: { orderNo: string; tripNumber: string }): string {
  const orderNo = r.orderNo || fallback.orderNo;
  const invoice = r.invoiceNo ? ` with invoice ${r.invoiceNo}` : '';
  return `${orderNo} taken off ${fallback.tripNumber}: it returns to the depot${invoice}.`;
}

/** The trips the dispatch board shows, each read whole (the list holds counts only): every open trip and the last 20 closed. */
export async function getTrips(signal?: AbortSignal): Promise<ApiTripDetail[]> {
  const open: ApiTripStatus[] = ['LOADING', 'LOAD_CHECKED', 'STAGED', 'OUT_FOR_DELIVERY'];
  const [active, closed] = await Promise.all([
    listTripIds({ status: open.join(',') }, signal),
    request(ENDPOINTS.dispatch.trips, { query: { status: 'TRIP_CLOSED', page: 1, limit: 20 }, signal, schema: TripListPageSchema }),
  ]);
  return Promise.all([...active, ...closed.items].map((t) => getTrip(t.tripId, signal)));
}

// ---------------------------------------------------------------- the security gate

const LoadingRowSchema = z.object({ tripId: z.string(), tripNumber: z.string(), status: z.enum(TRIP_STATUSES) });
const LoadingPageSchema = z.object({ items: z.array(LoadingRowSchema), pagination: PageMetaSchema });

/** GET /security/loading-trips (dispatch:gate_check): LOADING first, then LOAD_CHECKED; each read whole for its checklist. */
export async function getLoadingTrips(signal?: AbortSignal): Promise<ApiTripDetail[]> {
  const rows = await everyPage((page) => request(ENDPOINTS.security.loadingTrips, { query: { page, limit: 100 }, signal, schema: LoadingPageSchema }), 3);
  return Promise.all(rows.map((r) => getTrip(r.tripId, signal)));
}

export interface FlagBody {
  lineId: string;
  issue: 'SHORT' | 'MISSING' | 'DAMAGED';
  /** SHORT only: what was found, less than the line's quantity. */
  foundQty?: number;
  reason: string;
}

export const claimLoadCheck = (tripId: string) => request(pathOf(ENDPOINTS.security.claim, byId(tripId)), { method: 'POST', schema: z.object({ tripId: z.string(), securityId: z.string() }) });
/** Tick (or untick) lines as on the truck. The first tick claims a free check. */
export const markLoaded = (orderId: string, lineIds: string[], loaded: boolean) =>
  request(pathOf(ENDPOINTS.security.load, byId(orderId)), { body: { lineIds, loaded }, schema: z.object({ orderId: z.string(), linesLoaded: z.number(), linesTotal: z.number() }) });
/** The whole order goes back to the godown (RECHECK); a signed-off trip reopens. */
export const flagLoadLine = (orderId: string, body: FlagBody) =>
  request(pathOf(ENDPOINTS.security.flag, byId(orderId)), { body, schema: z.object({ orderId: z.string(), status: z.string(), tripStatus: z.string(), message: z.string() }) });
/** Every line ticked and nothing with the godown: LOAD_CHECKED (no body). */
export const signOffLoad = (tripId: string) =>
  request(pathOf(ENDPOINTS.security.signoff, byId(tripId)), { method: 'POST', schema: z.object({ tripId: z.string(), status: z.string(), message: z.string() }) });

// ---------------------------------------------------------------- the driver

const DriverTripRowSchema = z.object({ tripId: z.string(), tripNumber: z.string(), status: z.enum(TRIP_STATUSES), createdAt: z.string().optional() });
const DriverTripPageSchema = z.object({ items: z.array(DriverTripRowSchema), pagination: PageMetaSchema });

export interface DeliverBody {
  /** A data URL (JPEG, PNG or WebP) or an image URL: mandatory. */
  podPhotoUrl: string;
  receiverName: string;
  notes?: string;
  /** "lat,lng" when the phone has it. */
  geo?: string;
  collection: { mode: 'CASH' | 'UPI' | 'CHEQUE'; amount: number; reference?: string; bankName?: string; chequeDate?: string; photoUrl?: string }[];
  /** The idempotency key: a replay with it returns the first delivery. */
  sourceRequestId: string;
}

/** GET /driver/trips: my trips, newest first (all but cancelled). The run sheets are read for the open ones and the last closed one. */
export async function getDriverTrips(signal?: AbortSignal): Promise<ApiTripDetail[]> {
  const rows = await everyPage((page) => request(ENDPOINTS.driver.trips, { query: { page, limit: 50 }, signal, schema: DriverTripPageSchema }), 2);
  const open = rows.filter((r) => r.status !== 'TRIP_CLOSED');
  const lastClosed = rows.find((r) => r.status === 'TRIP_CLOSED');
  return Promise.all([...open, ...(lastClosed ? [lastClosed] : [])].map((r) => getRunSheet(r.tripId, signal)));
}

export const getRunSheet = (id: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.driver.trip, byId(id)), { signal, schema: TripDetailSchema });
/** STAGED → OUT_FOR_DELIVERY: the truck leaves. The reading must be at least the vehicle's recorded odometer. */
export const startTrip = (id: string, startOdometer: number, takenFromYardId: string) =>
  request(pathOf(ENDPOINTS.driver.start, byId(id)), { body: { startOdometer, takenFromYardId }, schema: z.object({ tripId: z.string(), status: z.string(), yardMismatch: z.boolean() }) });
export const deliverOrder = (orderId: string, body: DeliverBody) =>
  request(pathOf(ENDPOINTS.driver.deliver, byId(orderId)), { body, schema: z.object({ orderId: z.string(), status: z.string(), deliveredAt: z.string(), collected: z.number() }) });
/** Every stop delivered (or taken off by the supervisor): TRIP_CLOSED; the cash goes to the collector or the counter. */
export const completeTrip = (id: string, endOdometer: number, parkedAtYardId: string) =>
  request(pathOf(ENDPOINTS.driver.complete, byId(id)), {
    body: { endOdometer, parkedAtYardId },
    schema: z.object({ tripId: z.string(), status: z.string(), totalDistance: z.number(), cashCollected: z.number(), upiCollected: z.number(), chequeCollected: z.number(), handoverTo: z.string() }),
  });

// ---------------------------------------------------------------- the fleet board

const BoardTripSchema = z.object({ tripId: z.string(), tripNumber: z.string(), status: z.string(), driverId: z.string(), driver: z.string(), routeName: z.string(), stopCount: z.number(), takenFrom: text, mismatch: z.boolean() });
const BoardTransferSchema = z.object({ transferId: z.string(), challanNo: z.string(), route: text, by: z.string(), takenFrom: text, mismatch: z.boolean() });
export const BoardVehicleSchema = z.object({
  id: z.string(),
  regNumber: z.string(),
  model: z.string(),
  status: z.enum(['AVAILABLE', 'ON_TRIP', 'MAINTENANCE']),
  currentOdometer: z.number(),
  yardId: text,
  yardName: z.string(),
  state: z.enum(['FREE', 'LOADING', 'LOAD_CHECKED', 'RELEASED', 'ON_ROAD', 'IN_TRANSIT']),
  stateLabel: z.string(),
  activeTrip: BoardTripSchema.nullish(),
  activeTransfer: BoardTransferSchema.nullish(),
});
export type ApiBoardVehicle = z.infer<typeof BoardVehicleSchema>;
const FleetBoardSchema = z.object({
  items: z.array(BoardVehicleSchema),
  pagination: PageMetaSchema,
  yards: z.array(z.object({ id: z.string(), name: z.string(), vehicles: z.array(BoardVehicleSchema) })),
  onRoad: z.array(BoardVehicleSchema),
  unplaced: z.array(BoardVehicleSchema),
  mismatches: z.number(),
  mismatchesCapped: z.boolean().optional(),
});
export type ApiFleetBoard = z.infer<typeof FleetBoardSchema>;

const LocationRowSchema = z.object({
  id: z.string(),
  at: z.string(),
  endedAt: text,
  kind: z.enum(['TRIP', 'TRANSFER', 'CORRECTION']),
  journey: text,
  tripId: text,
  transferId: text,
  person: z.string(),
  parkedBy: text,
  takenFrom: text,
  parkedAt: text,
  recordedAt: text,
  mismatch: z.boolean(),
  note: text,
});
export type ApiLocationRow = z.infer<typeof LocationRowSchema>;
const LocationsPageSchema = z.object({ vehicle: BoardVehicleSchema, items: z.array(LocationRowSchema), pagination: PageMetaSchema });

/** GET /fleet/board: every vehicle (the yards, the road and the unplaced always cover the whole fleet). */
export const getFleetBoard = (signal?: AbortSignal) => request(ENDPOINTS.fleet.board, { query: { limit: 100 }, signal, schema: FleetBoardSchema });
/** GET /fleet/vehicles/:id/locations: journeys and corrections, newest first. */
// `range`: business days the journey began (`at`), both included
export async function getVehicleLocations(vehicleId: string, signal?: AbortSignal, range: { from?: string; to?: string } = {}): Promise<{ vehicle: ApiBoardVehicle; rows: ApiLocationRow[] }> {
  const path = pathOf(ENDPOINTS.fleet.vehicleLocations, byId(vehicleId));
  const dates = { from: range.from || undefined, to: range.to || undefined };
  const first = await request(path, { query: { page: 1, limit: 100, ...dates }, signal, schema: LocationsPageSchema });
  const rows = [...first.items];
  let more = first.pagination.hasNextPage;
  for (let page = 2; more && page <= 5; page++) {
    const res = await request(path, { query: { page, limit: 100, ...dates }, signal, schema: LocationsPageSchema });
    rows.push(...res.items);
    more = res.pagination.hasNextPage;
  }
  return { vehicle: first.vehicle, rows };
}
/** logistics:yard_manage: corrects the yard on record (an active parking yard). */
export const setVehicleYard = (vehicleId: string, yardId: string, reason: string) =>
  request(pathOf(ENDPOINTS.fleet.vehicleLocation, byId(vehicleId)), { body: { yardId, reason: reason.trim() }, schema: z.object({ vehicleId: z.string(), yardId: z.string(), yardName: z.string() }) });

// ---------------------------------------------------------------- web 0.1.0: the stop order and the server's manifest
// dispatch.controller.ts resequence and documents.controller.ts manifest, read 26 Nov 2026.

/**
 * PUT /dispatch/trips/:id/sequence (dispatch:manifest_assign or dispatch:trip_override): the stops in a new order, each with
 * its place (1 to 1000, no two alike), at most 40. A trip loading, load-checked or staged; one out for delivery only with
 * dispatch:trip_override (403 SUPERVISOR_ONLY). Refusals: 404 STOP_NOT_FOUND, 422 DUPLICATE_PRIORITY. Answers the trip.
 */
export const resequenceTrip = (tripId: string, stops: readonly { orderId: string; priority: number }[], reason?: string) =>
  request(pathOf(ENDPOINTS.screens010.tripSequence, byId(tripId)), {
    method: 'PUT',
    body: { stops, ...(reason?.trim() ? { reason: reason.trim() } : {}) },
    schema: z.object({ tripId: z.string() }).passthrough(),
  });

/**
 * GET /logistics/trips/:id/manifest/pdf (dispatch:manifest_assign or trip:driver_run_view): the trip's delivery manifest as
 * a PDF file (stops in order, cash to collect, the driver's and gatekeeper's signature lines), to send or keep.
 */
export const downloadTripManifestPdf = (tripId: string) => download(pathOf(ENDPOINTS.screens010.tripManifestPdf, byId(tripId)));
