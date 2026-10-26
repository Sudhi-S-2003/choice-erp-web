// D (offline mode): the phone apps' outbox — order, persistence, failed items kept with their error,
// Retry / Discard, and no item replayed twice. The last test replays real service calls.
import { beforeEach, describe, expect, it } from 'vitest';
import { buildSeed } from '../data/seed';
import { getDb, isOffline, resetDb, setOffline, transact } from '../services/db';
import * as dispatch from '../services/dispatch';
import * as inventory from '../services/inventory';
import * as orders from '../services/orders';
import * as overrides from '../services/overrides';
import { loadAndRelease } from '../services/testkit';
import type { Database } from '../types';
import { createOutbox, type KeyValueStore, type NewOutboxItem, type OutboxItem } from './outbox';

function memoryStorage(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}

const item = (op: string, ...args: unknown[]): NewOutboxItem => ({ op, args, label: `${op} ${args.join(' ')}`, refs: [], role: 'DRIVER' });

describe('D: the outbox', () => {
  let storage: ReturnType<typeof memoryStorage>;
  let ran: string[];
  let online: boolean;
  let failOn: Set<string>;
  const run = async (i: OutboxItem) => {
    if (failOn.has(i.op)) throw new Error(`${i.op} refused: the data changed`);
    ran.push(i.op);
  };
  const make = () => createOutbox({ storage, key: 'obx', run, canRun: () => online });

  beforeEach(() => {
    storage = memoryStorage();
    ran = [];
    online = false;
    failOn = new Set();
  });

  it('keeps writes made offline, in order, and replays them in that order once online', async () => {
    const box = make();
    box.enqueue(item('startTrip'));
    box.enqueue(item('deliverOrder', 'A'));
    box.enqueue(item('completeTrip'));
    expect(box.items().map((i) => [i.op, i.status])).toEqual([
      ['startTrip', 'PENDING'],
      ['deliverOrder', 'PENDING'],
      ['completeTrip', 'PENDING'],
    ]);
    expect(await box.replay()).toMatchObject({ synced: 0, remaining: 3 }); // still offline: nothing runs
    expect(ran).toEqual([]);
    online = true;
    expect(await box.replay()).toEqual({ synced: 3, failed: null, remaining: 0 });
    expect(ran).toEqual(['startTrip', 'deliverOrder', 'completeTrip']);
  });

  it('persists across a reload of the app', async () => {
    make().enqueue(item('deliverOrder', 'A'));
    make().enqueue(item('completeTrip'));
    const after = make(); // a fresh page reading the same storage
    expect(after.items().map((i) => i.op)).toEqual(['deliverOrder', 'completeTrip']);
    online = true;
    await after.replay();
    expect(ran).toEqual(['deliverOrder', 'completeTrip']);
    expect(JSON.parse(storage.data.get('obx')!)).toEqual([]);
  });

  it('keeps a failed item with its error, stops there, and Retry / Discard carry on', async () => {
    const box = make();
    box.enqueue(item('startTrip'));
    box.enqueue(item('deliverOrder', 'A'));
    box.enqueue(item('completeTrip'));
    failOn.add('deliverOrder');
    online = true;
    const r = await box.replay();
    expect(r.synced).toBe(1);
    expect(r.failed).toMatchObject({ op: 'deliverOrder', status: 'FAILED', error: 'deliverOrder refused: the data changed', attempts: 1 });
    // Nothing behind the failure ran out of order, and nothing was dropped.
    expect(ran).toEqual(['startTrip']);
    expect(box.items().map((i) => [i.op, i.status])).toEqual([
      ['deliverOrder', 'FAILED'],
      ['completeTrip', 'PENDING'],
    ]);
    expect(make().items()[0]).toMatchObject({ status: 'FAILED', error: 'deliverOrder refused: the data changed' }); // persisted too
    // Replaying again does not skip past it.
    expect(await box.replay()).toMatchObject({ synced: 0, remaining: 2 });
    // Retry while it still fails: kept, with the attempt counted.
    expect((await box.retry(box.items()[0].id)).failed).toMatchObject({ op: 'deliverOrder', attempts: 2 });
    // Discard it: the rest goes through.
    expect(await box.discard(box.items()[0].id)).toEqual({ synced: 1, failed: null, remaining: 0 });
    expect(ran).toEqual(['startTrip', 'completeTrip']);
  });

  it('a retry that now succeeds syncs the rest', async () => {
    const box = make();
    box.enqueue(item('deliverOrder', 'A'));
    box.enqueue(item('completeTrip'));
    failOn.add('deliverOrder');
    online = true;
    await box.replay();
    failOn.clear();
    expect(await box.retry(box.items()[0].id)).toEqual({ synced: 2, failed: null, remaining: 0 });
    expect(ran).toEqual(['deliverOrder', 'completeTrip']);
  });

  it('never replays an item twice, even when replays overlap', async () => {
    const box = make();
    box.enqueue(item('startTrip'));
    box.enqueue(item('deliverOrder', 'A'));
    online = true;
    const [a, b] = await Promise.all([box.replay(), box.replay(), box.replay()]);
    expect(a).toBe(b); // one shared run
    expect(ran).toEqual(['startTrip', 'deliverOrder']);
    await box.replay();
    expect(ran).toEqual(['startTrip', 'deliverOrder']);
  });

  it('replays only its own device’s items, and takes over those of a device that has gone', async () => {
    let phoneGone = false;
    const desk = createOutbox({ storage, key: 'obx', run, canRun: () => true, owns: (i) => i.device === 'desk' || (i.device === 'phone' && phoneGone) });
    const phone = createOutbox({ storage, key: 'obx', run, canRun: () => online, owns: (i) => i.device === 'phone' });
    phone.enqueue({ ...item('deliverOrder', 'A'), device: 'phone' });
    desk.enqueue({ ...item('signOffLoad'), device: 'desk' });
    expect(await desk.replay()).toMatchObject({ synced: 1, remaining: 0 }); // the phone's delivery is not the desk's to send
    expect(ran).toEqual(['signOffLoad']);
    expect(phone.items().map((i) => i.op)).toEqual(['deliverOrder']);
    phoneGone = true; // the phone tab was closed for good
    expect(await desk.replay()).toMatchObject({ synced: 1, remaining: 0 });
    expect(ran).toEqual(['signOffLoad', 'deliverOrder']);
  });

  it('skips an item another tab already replayed', async () => {
    const box = make();
    box.enqueue(item('startTrip'));
    // Another tab replays it and clears the shared storage before this tab gets to it.
    storage.data.set('obx', '[]');
    online = true;
    expect(await box.replay()).toMatchObject({ synced: 0, remaining: 0 });
    expect(ran).toEqual([]);
  });
});

describe('D: offline writes and a replay against the services', () => {
  const POD = 'data:image/jpeg;base64,AAAA';
  const db = () => getDb() as Database;
  beforeEach(() => {
    setOffline(false);
    resetDb(buildSeed());
  });

  it('refuses writes while offline (nothing half-saved), then replays in order; a stop changed meanwhile fails visibly', async () => {
    const o = (customerId: string) => {
      const x = orders.createOrder({ customerId, priceLevel: 'Cash & Carry', deliveryRequired: true, paymentMode: 'CASH', submitToInventory: true, items: [{ itemId: 'item-fort-sun', godownId: 'gdn-chk', quantity: 1, unitPrice: 180 }] }, 'usr-anjali');
      inventory.verifyOrder(x.id, { verificationResults: orders.getOrder(x.id).items.map((l) => ({ orderItemId: l.id, verifiedQty: l.requestedQty, isDiscrepancy: false })) }, 'usr-manoj');
      return x.id;
    };
    const a = o('cust-003');
    const b = o('cust-005');
    const t = loadAndRelease({ vehicleId: 'veh-bolero', driverId: 'usr-suresh', routeName: 'R', stops: [{ orderId: a, priority: 1 }, { orderId: b, priority: 2 }] }, 'usr-anjali');
    const ops: Record<string, (...args: never[]) => unknown> = { startTrip: dispatch.startTrip, deliverOrder: dispatch.deliverOrder, completeTrip: dispatch.completeTrip };
    const storage = memoryStorage();
    const box = createOutbox({
      storage,
      key: 'obx',
      canRun: () => !isOffline(),
      run: async (i) => {
        (ops[i.op] as (...args: unknown[]) => unknown)(...i.args);
        // Meanwhile, on the supervisor's desk: stop 2 is taken back to the depot once the trip is on the road.
        if (i.op === 'startTrip') overrides.removeStop(b, { reason: 'Customer cancelled the delivery' }, 'usr-arun');
      },
    });

    setOffline(true);
    const before = JSON.stringify(db());
    expect(() => transact((d) => void (d.settings.changeFloat = 1))).toThrow(/offline/);
    expect(() => dispatch.startTrip(t.tripId, { startOdometer: 31410, takenFromYardId: 'yard-1' }, 'usr-suresh')).toThrow(/offline/);
    expect(JSON.stringify(db())).toBe(before);
    // The driver works on: start, deliver both stops, close — all queued.
    box.enqueue({ op: 'startTrip', args: [t.tripId, { startOdometer: 31410, takenFromYardId: 'yard-1' }, 'usr-suresh'], label: 'Start', refs: [], role: 'DRIVER' });
    for (const id of [a, b]) {
      const due = orders.getOrder(id).grandTotal;
      box.enqueue({ op: 'deliverOrder', args: [id, { podPhotoUrl: POD, receiverName: 'Owner', collection: [{ mode: 'CASH', amount: due }] }, 'usr-suresh'], label: `Deliver ${id}`, refs: [`order:${id}`], role: 'DRIVER' });
    }
    box.enqueue({ op: 'completeTrip', args: [t.tripId, { endOdometer: 31440, parkedAtYardId: 'yard-2' }, 'usr-suresh'], label: 'Close', refs: [], role: 'DRIVER' });
    expect(await box.replay()).toMatchObject({ synced: 0, remaining: 4 });

    // Back online: the start and stop 1 sync; stop 2 changed meanwhile, so its delivery fails visibly.
    setOffline(false);
    const r = await box.replay();
    expect(r.synced).toBe(2);
    expect(r.failed).toMatchObject({ label: `Deliver ${b}`, error: expect.stringMatching(/no longer on your trip: the supervisor returned it to the depot/) });
    expect(orders.getOrder(a).status).toBe('DELIVERED');
    expect(orders.getOrder(b).status).toBe('RETURNED_TO_DEPOT');
    expect(box.items().map((i) => i.op)).toEqual(['deliverOrder', 'completeTrip']); // the close waits behind it
    // Discard the failed delivery: the close goes through; the vehicle is parked at Yard 2.
    expect(await box.discard(box.items()[0].id)).toEqual({ synced: 1, failed: null, remaining: 0 });
    expect(dispatch.getTrip(t.tripId).status).toBe('TRIP_CLOSED');
    expect(db().vehicles.find((v) => v.id === 'veh-bolero')!.currentYardId).toBe('yard-2');
    expect(db().receipts.filter((x) => x.orderId === a)).toHaveLength(1); // delivered once
  });
});
