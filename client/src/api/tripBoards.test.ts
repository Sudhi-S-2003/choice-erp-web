// 0.2.0 step 2a-2, A6: the dispatch board, the gate's trucks and the driver's run sheet without one request per trip. The boards
// are one read each (GET /dispatch/board, GET /security/loading-board) whatever the number of trips; the driver's open and last
// closed trips are asked of the service by status, then only their run sheets are read. A board trip becomes the screens' TripView
// with no lines (their count and load progress instead), and an add or move refused for a full trip reads in plain words.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { configureClient } from './client';
import { ApiError } from './errors';
import { BOARD_CLOSED, getDriverTrips, getLoadingBoard, getTripBoard, tripFullWords, type ApiBoardTrip, type ApiTripDetail } from './logistics';
import { boardLoad, toBoardTripView, toTripBoard } from './logisticsViews';

let fetchMock: ReturnType<typeof vi.fn>;
const JSON_TYPE = { 'Content-Type': 'application/json' };
const urlOf = (call = 0) => new URL(fetchMock.mock.calls[call][0] as string, 'http://localhost');
const answer = (data: unknown) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data, timestamp: '' }), { status: 200, headers: JSON_TYPE }));

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'CTL' });
});
afterEach(() => vi.unstubAllGlobals());

const stop = (orderId: string, priority: number, status: 'PENDING' | 'RECHECK' | 'DELIVERED', loaded: number, total: number) => ({
  stopId: `s-${orderId}`,
  orderId,
  orderNo: `ORD-${orderId}`,
  priority,
  status,
  customer: { id: `c-${orderId}`, name: `Customer ${orderId}` },
  paymentMode: 'CASH' as const,
  grandTotal: 100,
  extraCharges: 10,
  collectable: 110,
  invoiceNo: null,
  irn: null,
  ewbNo: null,
  ewayBillNeeded: null,
  ewayStatus: null,
  loadProgress: { loaded, total },
  flaggedLines: 0,
});

const boardTrip = (id: string, status: ApiBoardTrip['status'], stops: ApiBoardTrip['stops']): ApiBoardTrip => ({
  tripId: id,
  tripNumber: `TRIP-${id}`,
  companyId: 'CTL',
  status,
  vehicle: { id: 'veh-1', regNumber: 'KL-01-AA-0001', model: 'Small truck', payloadCapacity: 750, currentOdometer: 1000, currentYardId: null },
  driverId: 'usr-driver',
  routeName: 'Route A',
  collectorId: null,
  loadCheckedBy: null,
  securityId: null,
  loadCheckedAt: null,
  releasedBy: null,
  releasedAt: null,
  startOdometer: null,
  endOdometer: null,
  totalDistance: null,
  takenFromYard: null,
  recordedYard: null,
  parkedAtYard: null,
  yardMismatch: false,
  startedAt: null,
  closedAt: null,
  createdAt: '2026-12-05T04:00:00.000Z',
  driverName: 'Driver One',
  collectorName: null,
  securityName: null,
  loadCheckedByName: null,
  releasedByName: null,
  stopCount: stops.length,
  stopsTruncated: false,
  stops,
});

const THREE = [
  boardTrip('t1', 'LOADING', [stop('o1', 1, 'PENDING', 1, 3), stop('o2', 2, 'RECHECK', 0, 2)]),
  boardTrip('t2', 'LOAD_CHECKED', [stop('o3', 1, 'PENDING', 2, 2)]),
  boardTrip('t3', 'OUT_FOR_DELIVERY', [stop('o4', 1, 'DELIVERED', 1, 1), stop('o5', 2, 'PENDING', 1, 1)]),
];

describe('the boards: one read whatever the number of trips', () => {
  it('the dispatch board is one GET /dispatch/board with the last closed trips asked for, never a trip by id', async () => {
    answer({ items: THREE, truncated: false });
    const board = await getTripBoard();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(urlOf().pathname).toBe('/api/dispatch/board');
    expect(urlOf().searchParams.get('closed')).toBe(String(BOARD_CLOSED));
    expect(board.items.map((t) => t.tripId)).toEqual(['t1', 't2', 't3']);
  });

  it('the gate is one GET /security/loading-board, and its truncated flag comes through', async () => {
    answer({ items: THREE.slice(0, 2), truncated: true });
    const board = await getLoadingBoard();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(urlOf().pathname).toBe('/api/security/loading-board');
    expect(toTripBoard(board).truncated).toBe(true);
  });
});

describe('a board trip as the screens read it', () => {
  it('its stops are orders with no lines: their count, the load ticked, the money with the freight', () => {
    const t = toBoardTripView(THREE[0]);
    expect(t.stopCount).toBe(2);
    expect(t.orders.map((o) => [o.id, o.status, o.items.length, o.itemCount])).toEqual([
      ['o1', 'LOADING', 0, 3],
      ['o2', 'RECHECK', 0, 2],
    ]);
    expect(t.orders[0].grandTotal).toBe(110);
    expect(t.driver.fullName).toBe('Driver One');
    expect(t.stopLoads.o1).toEqual({ loaded: 1, total: 3, flagged: 0 });
  });

  it("a stop still to be invoiced says how many godowns its lines leave from; an older service's does not", async () => {
    const [t] = [boardTrip('t1', 'LOADING', [{ ...stop('o1', 1, 'PENDING', 1, 3), godownCount: 2 }, stop('o2', 2, 'PENDING', 0, 2)])];
    answer({ items: [t], truncated: false });
    const board = await getTripBoard();
    expect(toTripBoard(board).trips[0].orders.map((o) => o.godownCount)).toEqual([2, undefined]);
  });

  it('the load check counts the lines of the stops on the truck, and the stops away with the godown', () => {
    expect(boardLoad(toBoardTripView(THREE[0]))).toEqual({ ticked: 1, lines: 3, away: 1 });
    expect(boardLoad(toBoardTripView(THREE[1]))).toEqual({ ticked: 2, lines: 2, away: 0 });
  });
});

describe("the driver's run sheet: the open and the last closed trip only", () => {
  const row = (tripId: string, status: string) => ({ tripId, tripNumber: `TRIP-${tripId}`, status, createdAt: '2026-12-05T04:00:00.000Z' });
  const meta = { currentPage: 1, limit: 1, totalItems: 1, totalPages: 1, hasNextPage: false, hasPrevPage: false };
  const sheet = (id: string, status: ApiTripDetail['status']) => ({
    ...boardTrip(id, status, []),
    collectorId: null,
    cashCollected: 0,
    chequeTotal: 0,
    cheques: [],
    removedStops: [],
    stops: [],
  });

  it('asks for each by status (one row each), then reads only those two run sheets', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      const u = new URL(url, 'http://localhost');
      const data =
        u.pathname === '/api/driver/trips'
          ? { items: [u.searchParams.get('status') === 'TRIP_CLOSED' ? row('done', 'TRIP_CLOSED') : row('open', 'STAGED')], pagination: meta }
          : sheet(u.pathname.endsWith('/done') ? 'done' : 'open', u.pathname.endsWith('/done') ? 'TRIP_CLOSED' : 'STAGED');
      return new Response(JSON.stringify({ success: true, data, timestamp: '' }), { status: 200, headers: JSON_TYPE });
    });
    const trips = await getDriverTrips();
    expect(fetchMock).toHaveBeenCalledTimes(4);
    const lists = fetchMock.mock.calls.map((_, i) => urlOf(i)).filter((u) => u.pathname === '/api/driver/trips');
    expect(lists.map((u) => [u.searchParams.get('status'), u.searchParams.get('limit'), u.searchParams.get('page')])).toEqual([
      ['LOADING,LOAD_CHECKED,STAGED,OUT_FOR_DELIVERY', '1', null],
      ['TRIP_CLOSED', '1', null],
    ]);
    expect(trips.map((t) => [t.tripId, t.status])).toEqual([
      ['open', 'STAGED'],
      ['done', 'TRIP_CLOSED'],
    ]);
  });

  it('no trip at all: the two rows only, no run sheet', async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ success: true, data: { items: [], pagination: { ...meta, totalItems: 0 } }, timestamp: '' }), { status: 200, headers: JSON_TYPE }));
    expect(await getDriverTrips()).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('a full trip (409 TRIP_FULL)', () => {
  it('reads in plain words; any other refusal keeps the service sentence', () => {
    expect(tripFullWords(new ApiError({ status: 409, code: 'TRIP_FULL', message: 'TRIP-1 already has 40 stops' }))).toMatch(/already has 40 stops, the most one trip takes/);
    expect(tripFullWords(new ApiError({ status: 409, code: 'ORDER_ALREADY_ON_TRIP', message: 'x' }))).toBeNull();
  });
});
