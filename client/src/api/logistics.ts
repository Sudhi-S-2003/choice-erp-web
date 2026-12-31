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
import { request, type Query } from './client';
import { ApiError } from './errors';
import { ENDPOINTS, pathOf } from './endpoints';
import { InvoicePartsSchema, toOrderInvoices } from './invoiceParts';
import { PageMetaSchema, pagedGet } from './paging';
import { invoiceNos, namedInvoices } from '../domain/orderInvoices';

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
  /** A returned order's invoices, when it has one per godown. */
  invoices: InvoicePartsSchema,
  customerId: z.string(),
  customerName: z.string(),
  status: z.string(),
  priority: z.string(),
  paymentMode: text,
  grandTotal: z.number(),
  collectable: z.number(),
  wantedBy: text,
  lineCount: z.number(),
  /** The godowns its lines leave from; null when not known, absent from an older service. */
  godownCount: z.number().nullish(),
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
  /** The godown it was picked in, until the trip is released. */
  godownId: text,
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
  /** The first invoice's number, IRN and e-Way Bill when the order has several (`invoices`). */
  invoiceNo: text,
  /** The stop's invoiced moment (0.2.0 piece 13): invoiced is this, never the number, which may still be pending from Tally. */
  invoicedAt: text,
  irn: text,
  ewbNo: text,
  /**
   * The 19 Nov 2026 update (when the service reads compliance): whether the stop's invoice needs an e-Way Bill by compliance's rule,
   * and the bill's status. Null or absent when the service cannot say: then the screen counts only what is present.
   */
  ewayBillNeeded: z.boolean().nullish(),
  ewayStatus: text,
  /**
   * 0.2.0 step 5-11b: an issued bill's id (for Extend), its validity, the end of its extend window, and whether it has expired
   * (EXPIRED, or ACTIVE past its validity); and whether a release of this trip that did not finish invoiced the stop. Absent from
   * an older service: then nothing is said.
   */
  ewayBillId: text,
  ewayValidUpto: text,
  ewayExtendableUntil: text,
  ewayExpired: z.boolean().nullish(),
  invoicedByEarlierAttempt: z.boolean().optional(),
  /** Every invoice of the stop's order, one per godown; null or absent for an order with one. */
  invoices: InvoicePartsSchema,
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
  removedStops: z.array(z.object({ orderId: z.string(), orderNo: z.string(), invoiceNo: text, invoices: InvoicePartsSchema, customer: z.string(), movedTo: text, detail: z.string(), at: z.string() })),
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

/**
 * A stop as a board gives it (0.2.0 A6, logistics trip-board.ts): the order, its money and papers, and its lines counted, never the
 * lines themselves (those are on GET /dispatch/trips/:id, read when one trip is opened).
 */
const BoardStopSchema = z.object({
  stopId: z.string(),
  orderId: z.string(),
  orderNo: z.string(),
  priority: z.number(),
  /** Live stops only: PENDING, RECHECK or DELIVERED. */
  status: z.enum(STOP_STATUSES),
  customer: z.object({ id: z.string(), name: z.string() }),
  paymentMode: z.enum(['CASH', 'UPI', 'CREDIT']),
  grandTotal: z.number(),
  extraCharges: z.number(),
  collectable: z.number(),
  invoiceNo: text,
  invoicedAt: text,
  irn: text,
  ewbNo: text,
  /** The dispatch board only, on a stop its trip's release will invoice: the godowns its lines leave from; null when not known. */
  godownCount: z.number().nullish(),
  /** The dispatch board only (the gate's board leaves them out). */
  ewayBillNeeded: z.boolean().nullish(),
  ewayStatus: text,
  /**
   * 0.2.0 step 5-11b: an issued bill's id (for Extend), its validity, the end of its extend window, and whether it has expired
   * (EXPIRED, or ACTIVE past its validity); and whether a release of this trip that did not finish invoiced the stop. Absent from
   * an older service: then nothing is said.
   */
  ewayBillId: text,
  ewayValidUpto: text,
  ewayExtendableUntil: text,
  ewayExpired: z.boolean().nullish(),
  invoicedByEarlierAttempt: z.boolean().optional(),
  /** As on the stop itself. */
  invoices: InvoicePartsSchema,
  /** The stop's lines and how many are ticked as loaded. */
  loadProgress: z.object({ loaded: z.number(), total: z.number() }),
  flaggedLines: z.number(),
});
export type ApiBoardStop = z.infer<typeof BoardStopSchema>;

/** A trip on a board: the trip, its first 40 live stops (`stopsTruncated` past them, `stopCount` all of them) and the people's names. */
const DispatchBoardTripSchema = TripDetailSchema.pick({
  tripId: true,
  tripNumber: true,
  companyId: true,
  status: true,
  vehicle: true,
  driverId: true,
  routeName: true,
  collectorId: true,
  loadCheckedBy: true,
  securityId: true,
  loadCheckedAt: true,
  releasedBy: true,
  releasedAt: true,
  startOdometer: true,
  endOdometer: true,
  totalDistance: true,
  takenFromYard: true,
  recordedYard: true,
  parkedAtYard: true,
  yardMismatch: true,
  startedAt: true,
  closedAt: true,
  createdAt: true,
  driverName: true,
  collectorName: true,
  securityName: true,
  loadCheckedByName: true,
  releasedByName: true,
}).extend({
  stopCount: z.number(),
  stopsTruncated: z.boolean(),
  stops: z.array(BoardStopSchema),
});
export type ApiBoardTrip = z.infer<typeof DispatchBoardTripSchema>;
/** A board: at most 200 trips (`truncated` past them). */
const TripBoardSchema = z.object({ items: z.array(DispatchBoardTripSchema), truncated: z.boolean() });
export type ApiTripBoard = z.infer<typeof TripBoardSchema>;

/** How many of the last closed trips the dispatch board shows beside the open ones (the service takes 0 to 20). */
export const BOARD_CLOSED = 20;

/**
 * GET /dispatch/board (dispatch:manifest_assign or trip:read): every open trip with its stops summarised, and the last closed ones,
 * in one answer (0.2.0 A6). It replaced reading every trip whole, one request a trip.
 */
export const getTripBoard = (signal?: AbortSignal) => request(ENDPOINTS.dispatch.board, { query: { closed: BOARD_CLOSED }, signal, schema: TripBoardSchema });

/** GET /security/loading-board (dispatch:gate_check): the trips on the bay, loading first, each with its stops and their load counts. */
export const getLoadingBoard = (signal?: AbortSignal) => request(ENDPOINTS.security.loadingBoard, { signal, schema: TripBoardSchema });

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
  // reused: a returned order kept its invoice; earlierAttempt: a release of this trip that did not finish invoiced it (0.2.0 step 5-11b)
  // One entry per order; an order invoiced godown by godown has each of its `invoices` in it
  generatedInvoices: z.array(z.object({ orderId: z.string(), invoiceNo: text, irn: text, ewbNo: text, reused: z.boolean().optional(), earlierAttempt: z.boolean().optional(), invoices: InvoicePartsSchema })),
});

/** GET /dispatch/staging (dispatch:manifest_assign): urgent first, then the soonest wanted-by. */
export const getDispatchStaging = (signal?: AbortSignal) =>
  everyPage((page) => request(ENDPOINTS.dispatch.staging, { query: { page, limit: 100 }, signal, schema: StagingPageSchema }), 5);
export const getCounterPickups = (signal?: AbortSignal) =>
  everyPage((page) => request(ENDPOINTS.dispatch.counterPickups, { query: { page, limit: 100 }, signal, schema: StagingPageSchema }), 5);
/** GET /dispatch/fleet: vehicles, drivers and collectors of both books (no query keys accepted). */
export const getDispatchFleet = (signal?: AbortSignal) => request(ENDPOINTS.fleet.dispatchFleet, { signal, schema: DispatchFleetSchema });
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

// 0.2.0 piece 13a: ewayBillTallyAlter is REQUESTED when the e-Way Bill's Part B moved and the sale in Tally waits for its change
const StopAddedSchema = z.object({ tripNumber: z.string(), orderNo: z.string(), stop: z.number(), invoiceNo: text, ewbNo: text, irn: text, invoices: InvoicePartsSchema, reused: z.boolean(), ewayBillTallyAlter: text });
const StopMovedSchema = z.object({ orderNo: z.string(), fromTrip: z.string(), toTrip: z.string(), stop: z.number(), status: z.string(), ewayBillTallyAlter: text });

/**
 * POST /dispatch/trips/:id/add-stop: a verified order (or one returned to the depot) onto a trip on the road, released on
 * that vehicle. A reason is required (422 OVERRIDE_REASON_REQUIRED); a freight charge of 0 is left out.
 */
export const addStop = (tripId: string, body: { orderId: string; reason: string; extraCharges?: number }) =>
  request(pathOf(ENDPOINTS.dispatch.addStop, byId(tripId)), {
    body: { orderId: body.orderId, reason: body.reason.trim(), ...(body.extraCharges ? { extraCharges: body.extraCharges } : {}) },
    schema: StopAddedSchema,
  });

/** The most stops one trip takes (logistics MAX_STOPS_PER_TRIP): an add or a move past it is refused with 409 TRIP_FULL. */
export const MAX_STOPS_PER_TRIP = 40;

/** An add-stop's or move-stop's refusal in plain words when the trip already holds its most stops (else null: the service's own). */
export const tripFullWords = (e: Error): string | null =>
  e instanceof ApiError && e.code === 'TRIP_FULL' ? `That trip already has ${MAX_STOPS_PER_TRIP} stops, the most one trip takes. Put this order on another trip.` : null;

/** POST /dispatch/orders/:id/move-stop: an undelivered stop to another open trip, with a reason. */
export const moveStop = (orderId: string, toTripId: string, reason: string) =>
  request(pathOf(ENDPOINTS.dispatch.moveStop, byId(orderId)), { body: { toTripId, reason: reason.trim() }, schema: StopMovedSchema });

/**
 * POST /dispatch/orders/:id/remove-stop: an undelivered stop back to the depot, keeping its invoice. The 19 Nov 2026 update answers
 * the order and invoice numbers too (optional: an older service gives only the status).
 */
export const RemoveStopResultSchema = z.object({ orderId: z.string(), status: z.string(), orderNo: z.string().optional(), invoiceNo: text, invoices: InvoicePartsSchema, message: z.string().optional() });
export type ApiRemoveStopResult = z.infer<typeof RemoveStopResultSchema>;
export const removeStop = (orderId: string, reason: string) =>
  request(pathOf(ENDPOINTS.dispatch.removeStop, byId(orderId)), { body: { reason: reason.trim() }, schema: RemoveStopResultSchema });

/** The remove-stop success message: the order and its invoice (or each of its invoices) by number when known, else `fallback`'s. */
export function stopRemovedMessage(r: Pick<ApiRemoveStopResult, 'orderNo' | 'invoiceNo' | 'invoices'>, fallback: { orderNo: string; tripNumber: string }): string {
  const orderNo = r.orderNo || fallback.orderNo;
  const kept = { invoiceNo: r.invoiceNo, ...toOrderInvoices(r.invoices) };
  const invoice = invoiceNos(kept) ? ` with ${namedInvoices(kept)}` : '';
  return `${orderNo} taken off ${fallback.tripNumber}: it returns to the depot${invoice}.`;
}

// ---------------------------------------------------------------- the security gate

export interface FlagBody {
  lineId: string;
  issue: 'SHORT' | 'MISSING' | 'DAMAGED';
  /** SHORT only: what was found, less than the line's quantity. */
  foundQty?: number;
  reason: string;
}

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
// Only the rows are read: one newest trip of a status (getDriverTrips)
const DriverTripPageSchema = z.object({ items: z.array(DriverTripRowSchema) });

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

/** The trip statuses of a driver's open trip (a driver on one cannot be given another). */
export const DRIVER_OPEN_STATUSES: readonly ApiTripStatus[] = ['LOADING', 'LOAD_CHECKED', 'STAGED', 'OUT_FOR_DELIVERY'];

/**
 * GET /driver/trips: the driver's newest open trip and newest closed one, each asked of the service by its status (one row each),
 * then the run sheet of each found: at most four requests whatever the driver's history (0.2.0 A6; it read a run sheet for every open
 * trip on two pages of rows). The open one first.
 */
export async function getDriverTrips(signal?: AbortSignal): Promise<ApiTripDetail[]> {
  const newest = (status: readonly ApiTripStatus[]) =>
    request(ENDPOINTS.driver.trips, { query: { status: status.join(','), limit: 1 }, signal, schema: DriverTripPageSchema }).then((r) => r.items[0]);
  const found = await Promise.all([newest(DRIVER_OPEN_STATUSES), newest(['TRIP_CLOSED'])]);
  return Promise.all(found.flatMap((r) => (r ? [getRunSheet(r.tripId, signal)] : [])));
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

