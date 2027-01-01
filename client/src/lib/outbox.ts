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
  /** The godown it was made in: the replay names it, whichever is open by then (0.5.0). */
  godown?: string;
  mode?: string | null;
  /** Set on every item queued now; the replay skips an item without it (left in the browser by an older version). */
  live?: boolean;
  createdAt: string;
  status: OutboxStatus;
  /** The service's message when the replay failed. */
  error: string | null;
  attempts: number;
}

export type NewOutboxItem = Pick<OutboxItem, 'op' | 'args' | 'label' | 'refs' | 'role'> & { device?: string | null; user?: string | null; company?: string | null; godown?: string; mode?: string | null; live?: boolean };

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface ReplayResult {
  synced: number;
  failed: OutboxItem | null;
  remaining: number;
}

/**
 * Where a queued change's photos wait (0.2.0 F3): IndexedDB in the browser, so a few dozen POD and cheque photos as data URLs no
 * longer fill localStorage. The queue keeps a token in their place, and the replay puts each photo back.
 */
export interface OutboxMediaStore {
  put(key: string, value: string): Promise<void>;
  get(key: string): Promise<string | null>;
  remove(key: string): Promise<void>;
}

/** The change could not be saved on this device (its storage is full): it was NOT queued, and the form must stay as it is. */
export class OutboxStorageFull extends Error {
  constructor() {
    super("Not saved: this phone's storage is full. Keep this screen open and try again when you are back online, or free some space on the phone.");
    this.name = 'OutboxStorageFull';
  }
}

const MEDIA_TOKEN = 'obx-media:';
const isPhoto = (v: unknown): v is string => typeof v === 'string' && v.startsWith('data:') && v.length > 1024;
/** Every string of `value`, deep, changed by `fn` (arrays and plain objects only). */
async function mapStrings(value: unknown, fn: (s: string) => Promise<string>): Promise<unknown> {
  if (typeof value === 'string') return fn(value);
  if (Array.isArray(value)) return Promise.all(value.map((v) => mapStrings(v, fn)));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = await mapStrings(v, fn);
    return out;
  }
  return value;
}
const tokensIn = (value: unknown): string[] => JSON.stringify(value ?? null).match(new RegExp(`${MEDIA_TOKEN}[A-Za-z0-9-]+`, 'g'))?.map((t) => t.slice(MEDIA_TOKEN.length)) ?? [];

export interface OutboxOptions {
  storage: KeyValueStore | null;
  /** Photos of queued changes (0.2.0 F3); none: they stay inside the item, as before. */
  media?: OutboxMediaStore | null;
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
      // A removal or a retry that could not be saved: the item stays in storage, and a second replay of it is answered by its
      // request key, never made twice. A new change never comes here: enqueue saves it, or refuses it (OutboxStorageFull)
    }
    listeners.forEach((l) => l());
  }

  const media = opts.media ?? null;

  /**
   * Before enqueue (0.2.0 F3): the photos in `args` go to the media store, each replaced by a token. Answers the args to queue and
   * the keys stored, so the caller can release them if the change is then not queued. Refused (OutboxStorageFull) when the store
   * is full. Without a media store the args come back as they are.
   */
  async function stash(args: unknown[]): Promise<{ args: unknown[]; keys: string[] }> {
    if (!media) return { args, keys: [] };
    const keys: string[] = [];
    try {
      const out = (await mapStrings(args, async (s) => {
        if (!isPhoto(s)) return s;
        const k = `${newId()}-${keys.length}`;
        await media.put(k, s);
        keys.push(k);
        return `${MEDIA_TOKEN}${k}`;
      })) as unknown[];
      return { args: out, keys };
    } catch {
      await release(keys);
      throw new OutboxStorageFull();
    }
  }

  /** Drops stashed photos (a change not queued after all, or one replayed or discarded). */
  async function release(keys: string[]) {
    if (!media) return;
    await Promise.all(keys.map((k) => media.remove(k).catch(() => undefined)));
  }

  /** The item's args with its photos put back; a photo gone from this device fails the item with words a person can act on. */
  async function unstash(args: unknown[]): Promise<unknown[]> {
    if (!media) return args;
    return (await mapStrings(args, async (s) => {
      if (!s.startsWith(MEDIA_TOKEN)) return s;
      const photo = await media.get(s.slice(MEDIA_TOKEN.length));
      if (photo === null) throw new Error('A photo of this change is no longer on this phone: discard it and record the change again.');
      return photo;
    })) as unknown[];
  }

  /** Re-reads the saved outbox (another tab may have added to it or replayed from it). */
  function reload() {
    items = read();
    listeners.forEach((l) => l());
  }

  /**
   * Queues a change, saved on this device, or refuses it (0.2.0 F3): when the save fails (storage full or blocked) nothing is
   * queued and OutboxStorageFull is thrown, so the screen says "not saved" and keeps the form. Until 0.2.0 a failed save was
   * swallowed: the item lived only in this tab's memory, the next read lost it, and the phone had said "saved".
   */
  function enqueue(input: NewOutboxItem): OutboxItem {
    const before = read(); // keep another tab's items
    const item: OutboxItem = { ...input, device: input.device ?? null, id: newId(), createdAt: now().toISOString(), status: 'PENDING', error: null, attempts: 0 };
    try {
      storage?.setItem(key, JSON.stringify([...before, item]));
    } catch {
      items = before;
      throw new OutboxStorageFull();
    }
    items = [...before, item];
    listeners.forEach((l) => l());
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
        await run({ ...next, args: await unstash(next.args) });
      } catch (e) {
        items = read().map((i) => (i.id === next.id ? { ...i, status: 'FAILED' as const, error: e instanceof Error ? e.message : String(e), attempts: i.attempts + 1 } : i));
        write();
        break;
      }
      // Done: remove it before anything else can run, so it is never replayed twice; then its photos
      items = read().filter((i) => i.id !== next.id);
      write();
      await release(tokensIn(next.args));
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
    const dropped = read().find((i) => i.id === id);
    items = read().filter((i) => i.id !== id);
    write();
    if (dropped) void release(tokensIn(dropped.args));
    return replay();
  }

  return {
    items: () => items,
    enqueue,
    stash,
    release,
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
