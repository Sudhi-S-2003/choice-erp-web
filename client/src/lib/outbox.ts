// D (offline mode): the phone apps' outbox. A write made without a connection is kept here, in order,
// and persisted (localStorage), then replayed one at a time once the connection is back. An item is
// removed the moment its replay succeeds, so it never runs twice. When a replay fails (the data changed
// meanwhile and the service refused it) the item stays with its error as "Couldn't sync" and the replay
// stops there, so nothing behind it runs out of order; Retry runs it again, Discard drops it and the
// queue carries on. Nothing is dropped silently. Pure: the app wires it to the API (store/outbox.ts).
import { now as clockNow } from './time';

export type OutboxStatus = 'PENDING' | 'FAILED';

export interface OutboxItem {
  id: string;
  /** The API call to replay (a key of the app's outbox operations) and its arguments, JSON-safe. */
  op: string;
  args: unknown[];
  /** What the person did, for the outbox list ("Deliver ORD-2026-0001 · The Jade Wok"). */
  label: string;
  /** Records the item is about ("order:<id>", "trip:<id>", "line:<id>"), so screens can show "Will sync". */
  refs: string[];
  /** The role the person acted as when they made the change; the replay sends it again. */
  role: string | null;
  /** The device (here: browser tab) that queued it; only that device replays it while it is around. */
  device: string | null;
  /** The person who made it (their user id): it replays only while they are signed in, never under someone else on a shared
   *  phone. Items stored before 19 Nov 2026 have none. */
  user?: string | null;
  /** A1: the company whose book the change belongs to; it replays only into that book. `mode` is 'live' on every item
   *  queued now (kept: items already stored carry it). */
  company?: string | null;
  mode?: string | null;
  /** Set on every item queued now; the replay skips an item without it (left in the browser by an older version). */
  live?: boolean;
  createdAt: string;
  status: OutboxStatus;
  /** The service's message when the replay failed. */
  error: string | null;
  attempts: number;
}

export type NewOutboxItem = Pick<OutboxItem, 'op' | 'args' | 'label' | 'refs' | 'role'> & { device?: string | null; user?: string | null; company?: string | null; mode?: string | null; live?: boolean };

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface ReplayResult {
  synced: number;
  failed: OutboxItem | null;
  remaining: number;
}

export interface OutboxOptions {
  storage: KeyValueStore | null;
  key: string;
  /** Performs one item's call; throws when the service refuses it. */
  run: (item: OutboxItem) => Promise<unknown>;
  /** Replays only while this holds (the connection is up). */
  canRun?: () => boolean;
  /** Serialises replays across tabs (navigator.locks in the browser). */
  lock?: <T>(fn: () => Promise<T>) => Promise<T>;
  /** Items this device replays (its own, and those of a device that has gone away). Default: all. */
  owns?: (item: OutboxItem) => boolean;
  now?: () => Date;
}

let seq = 0;
const newId = () => `obx-${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function createOutbox(opts: OutboxOptions) {
  const { storage, key, run } = opts;
  const canRun = opts.canRun ?? (() => true);
  const lock = opts.lock ?? (<T>(fn: () => Promise<T>) => fn());
  const now = opts.now ?? clockNow;
  const owns = opts.owns ?? (() => true);
  const listeners = new Set<() => void>();
  let items: OutboxItem[] = read();
  let replaying: Promise<ReplayResult> | null = null;

  function read(): OutboxItem[] {
    try {
      const raw = storage?.getItem(key);
      const parsed = raw ? (JSON.parse(raw) as OutboxItem[]) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function write() {
    try {
      storage?.setItem(key, JSON.stringify(items));
    } catch {
      // Storage full or blocked: the items stay in memory for this tab and are still replayed.
    }
    listeners.forEach((l) => l());
  }

  /** Re-reads the saved outbox (another tab may have added to it or replayed from it). */
  function reload() {
    items = read();
    listeners.forEach((l) => l());
  }

  function enqueue(input: NewOutboxItem): OutboxItem {
    items = read(); // keep another tab's items
    const item: OutboxItem = { ...input, device: input.device ?? null, id: newId(), createdAt: now().toISOString(), status: 'PENDING', error: null, attempts: 0 };
    items = [...items, item];
    write();
    return item;
  }

  const result = (synced: number): ReplayResult => ({ synced, failed: items.find((i) => owns(i) && i.status === 'FAILED') ?? null, remaining: items.filter(owns).length });

  async function loop(): Promise<ReplayResult> {
    let synced = 0;
    while (canRun()) {
      items = read();
      // In order, among this device's items (another device's queue is its own business).
      const next = items.find(owns);
      if (!next || next.status === 'FAILED') break; // empty, or blocked until the person retries or discards
      try {
        await run(next);
      } catch (e) {
        items = read().map((i) => (i.id === next.id ? { ...i, status: 'FAILED' as const, error: e instanceof Error ? e.message : String(e), attempts: i.attempts + 1 } : i));
        write();
        break;
      }
      // Done: remove it before anything else can run, so it is never replayed twice.
      items = read().filter((i) => i.id !== next.id);
      write();
      synced++;
    }
    return result(synced);
  }

  /** Replays the queue in order. Concurrent calls share one run. */
  function replay(): Promise<ReplayResult> {
    if (replaying) return replaying;
    replaying = lock(loop).finally(() => {
      replaying = null;
    });
    return replaying;
  }

  /** A failed item goes back to "Will sync" and the queue replays from it. */
  function retry(id: string) {
    items = read().map((i) => (i.id === id ? { ...i, status: 'PENDING' as const, error: null } : i));
    write();
    return replay();
  }

  /** Drops an item (the person decided not to sync it); the queue then carries on. */
  function discard(id: string) {
    items = read().filter((i) => i.id !== id);
    write();
    return replay();
  }

  return {
    items: () => items,
    enqueue,
    replay,
    retry,
    discard,
    reload,
    isReplaying: () => !!replaying,
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
}

export type Outbox = ReturnType<typeof createOutbox>;
