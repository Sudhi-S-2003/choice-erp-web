// D (offline mode): the phone apps' outbox — order, persistence, failed items kept with their error,
// Retry / Discard, and no item replayed twice.
import { beforeEach, describe, expect, it } from 'vitest';
import { createOutbox, OutboxStorageFull, type KeyValueStore, type NewOutboxItem, type OutboxItem } from './outbox';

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

// 0.2.0 F3: a change is saved for real or not at all, and its photos wait outside localStorage
describe('F3: a queued delivery never vanishes', () => {
  const photo = `data:image/jpeg;base64,${'A'.repeat(2048)}`;
  const memoryMedia = () => {
    const data = new Map<string, string>();
    return { data, put: async (k: string, v: string) => void data.set(k, v), get: async (k: string) => data.get(k) ?? null, remove: async (k: string) => void data.delete(k) };
  };

  it('refuses (OutboxStorageFull) when the phone cannot save it, and keeps what was already queued', () => {
    const data = new Map<string, string>();
    let full = false;
    const storage: KeyValueStore = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => { if (full) throw new Error('QuotaExceededError'); data.set(k, v); } };
    const box = createOutbox({ storage, key: 'obx', run: async () => undefined, canRun: () => false });
    box.enqueue(item('startTrip'));
    full = true;
    expect(() => box.enqueue(item('deliverOrder', 'A'))).toThrow(OutboxStorageFull);
    expect(box.items().map((i) => i.op)).toEqual(['startTrip']);
    expect(JSON.parse(data.get('obx')!).map((i: OutboxItem) => i.op)).toEqual(['startTrip']);
  });

  it('keeps photos in the media store, puts them back on replay, and drops them once synced', async () => {
    const media = memoryMedia();
    const storage = memoryStorage();
    const sent: unknown[][] = [];
    let online = false;
    const box = createOutbox({ storage, key: 'obx', media, run: async (i) => void sent.push(i.args), canRun: () => online });
    const stashed = await box.stash(['ord-1', { podPhotoUrl: photo, cheques: [{ photoUrl: photo }] }]);
    box.enqueue({ ...item('deliverOrder'), args: stashed.args });
    expect(storage.data.get('obx')!.includes('base64')).toBe(false);
    expect(media.data.size).toBe(2);
    online = true;
    expect(await box.replay()).toMatchObject({ synced: 1, remaining: 0 });
    expect(sent[0]).toEqual(['ord-1', { podPhotoUrl: photo, cheques: [{ photoUrl: photo }] }]);
    expect(media.data.size).toBe(0);
  });

  it('a photo gone from the phone fails the item with words to act on; discarding it drops its photos', async () => {
    const media = memoryMedia();
    const box = createOutbox({ storage: memoryStorage(), key: 'obx', media, run: async () => undefined, canRun: () => true });
    const first = await box.stash([{ podPhotoUrl: photo }]);
    const a = box.enqueue({ ...item('deliverOrder', 'A'), args: first.args });
    media.data.clear();
    const r = await box.replay();
    expect(r.failed?.error).toMatch(/no longer on this phone/);
    const second = await box.stash([{ podPhotoUrl: photo }]);
    box.enqueue({ ...item('deliverOrder', 'B'), args: second.args });
    // Discarding A drops its photo; the queue then carries on and B syncs, which drops B's
    await box.discard(a.id);
    await new Promise((r2) => setTimeout(r2, 0));
    expect(box.items()).toEqual([]);
    expect(media.data.size).toBe(0);
  });

  it('a media store that is full refuses the stash, and leaves nothing behind', async () => {
    const media = memoryMedia();
    let puts = 0;
    const tight = { ...media, put: async (k: string, v: string) => { if (++puts > 1) throw new Error('QuotaExceededError'); await media.put(k, v); } };
    const box = createOutbox({ storage: memoryStorage(), key: 'obx', media: tight, run: async () => undefined });
    await expect(box.stash([{ a: photo, b: photo }])).rejects.toBeInstanceOf(OutboxStorageFull);
    expect(media.data.size).toBe(0);
  });
});
