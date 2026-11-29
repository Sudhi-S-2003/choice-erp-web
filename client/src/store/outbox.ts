// D (offline mode): the phone desks' outbox, wired to the live API. Each queued item names one of the calls in
// api/inventoryLive.ts (`liveOutboxOps`) with its arguments; the replay sends them in order. Only these calls can wait
// offline (driver, godown and security work); everything else needs a connection.
//
// - An item belongs to the book (company) it was made in and replays only while that book is open.
// - A replay resends the item's id as the request key, so a change whose reply was lost is not made twice.
// - The server acts as the role the person acts as when the replay runs (the session's acting role).
// - Items without `live: true` (left in this browser by an older version of the app) are never replayed.
import { confirm } from './confirm';
import { useMutation } from '@tanstack/react-query';
import { create } from 'zustand';
import type { LiveCallContext, liveOutboxOps } from '../api/inventoryLive';
import { useSession } from '../auth/session';
import { createOutbox, type OutboxItem, type ReplayResult } from '../lib/outbox';
import { isOnline, onReconnect, useNetwork } from './network';
import { toast } from './toast';
import { countOf } from '../lib/format';

type Ops = typeof liveOutboxOps;
export type OutboxOp = keyof Ops;
/** A call's own arguments: everything after the request context. */
type ArgsOf<K extends OutboxOp> = Ops[K] extends (ctx: LiveCallContext, ...args: infer A) => unknown ? A : never;

/** One API call described as data, so it can wait in the outbox. `R` is what the call returns. */
export interface QueuedCall<R> {
  op: OutboxOp;
  args: unknown[];
  label: string;
  refs: string[];
  /** Type only. */
  readonly _result?: R;
}

export function queued<K extends OutboxOp>(op: K, args: ArgsOf<K>, label: string, refs: string[] = []): QueuedCall<Awaited<ReturnType<Ops[K]>>> {
  return { op, args, label, refs };
}

let onLiveWrite: () => void = () => undefined;
/** Set by the desks: refreshes the live answers after a change lands (now or on a later replay). */
export function setLiveWriteListener(fn: () => void) {
  onLiveWrite = fn;
}

/** `requestKey`: the outbox item's id for a change that waited (a replay resends the same key), else a fresh one. */
async function invokeLive(op: OutboxOp, args: unknown[], requestKey = `now-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`) {
  // The API client loads the first time a phone desk sends something
  const { liveOutboxOps: ops } = await import('../api/inventoryLive');
  const call = ops[op] as ((ctx: LiveCallContext, ...a: unknown[]) => Promise<unknown>) | undefined;
  if (!call) throw new Error(`No live version of ${op}`);
  const result = await call({ requestKey }, ...args);
  onLiveWrite();
  return result;
}

const hasWindow = typeof window !== 'undefined';
const KEY = 'choice-erp-outbox-v1';
const locks = hasWindow ? (navigator as Navigator & { locks?: { request: <T>(name: string, fn: () => Promise<T>) => Promise<T> } }).locks : undefined;

// Each browser tab is one device, so an item is replayed by the tab that queued it: a desktop tab that is online must
// not sync a phone tab that is offline. The id survives a reload (sessionStorage). Every tab notes it is alive; when a
// tab has been gone for a while (closed), any online tab takes over its items, so nothing waits forever.
const DEVICE_KEY = 'choice-erp-device-id';
const SEEN_KEY = 'choice-erp-devices-seen';
const GONE_AFTER_MS = 45_000;

function deviceId() {
  try {
    const existing = window.sessionStorage.getItem(DEVICE_KEY);
    if (existing) return existing;
    const id = `dev-${Math.random().toString(36).slice(2, 10)}`;
    window.sessionStorage.setItem(DEVICE_KEY, id);
    return id;
  } catch {
    return 'dev-this-tab';
  }
}
const DEVICE = hasWindow ? deviceId() : 'dev-node';

function seen(): Record<string, number> {
  try {
    return JSON.parse(window.localStorage.getItem(SEEN_KEY) ?? '{}') as Record<string, number>;
  } catch {
    return {};
  }
}
function heartbeat() {
  try {
    const now = Date.now();
    const alive = Object.fromEntries(Object.entries(seen()).filter(([, at]) => now - at < 24 * 60 * 60 * 1000));
    window.localStorage.setItem(SEEN_KEY, JSON.stringify({ ...alive, [DEVICE]: now }));
  } catch {
    // storage blocked: this tab still replays its own items
  }
}

const openCompany = () => useSession.getState().activeCompany;
const signedInUser = () => useSession.getState().me?.id ?? null;

/** Made by the person signed in now (an item from before user ids were stored has none, and stays theirs to replay). */
const madeByMe = (item: OutboxItem) => !item.user || item.user === signedInUser();

/** An item of the open book, made on the live API by the person signed in. */
export const inOpenBook = (item: OutboxItem) => item.live === true && !!item.company && item.company === openCompany() && madeByMe(item);

/** This tab's items, and those of a tab that has gone away, in the open book. */
export const ownsItem = (item: OutboxItem) =>
  inOpenBook(item) && (!item.device || item.device === DEVICE || Date.now() - (seen()[item.device] ?? 0) > GONE_AFTER_MS);

export const outbox = createOutbox({
  storage: hasWindow ? window.localStorage : null,
  key: KEY,
  // Never before a book is open, and only into the book each item belongs to (ownsItem)
  canRun: () => isOnline() && !!openCompany(),
  owns: ownsItem,
  lock: locks ? (fn) => locks.request('choice-erp-outbox', fn) : undefined,
  run: async (item) => {
    await invokeLive(item.op as OutboxOp, item.args, item.id);
  },
});

/** The items this tab shows and replays; `elsewhere` = live items waiting for the other company's book. */
const outboxState = () => ({
  items: outbox.items().filter(ownsItem),
  elsewhere: outbox.items().filter((i) => i.live === true && !!i.company && i.company !== openCompany() && madeByMe(i)).length,
});
export const useOutbox = create<{ items: OutboxItem[]; elsewhere: number }>(outboxState);
outbox.subscribe(() => useOutbox.setState(outboxState()));
// Another book opened, or another person signed in (or out): that book's and that person's own items show, and replay
useSession.subscribe((s, prev) => {
  if (s.activeCompany === prev.activeCompany && s.me?.id === prev.me?.id) return;
  useOutbox.setState(outboxState());
  void syncOutbox();
});

function report(r: ReplayResult) {
  if (r.synced) toast.success(`${countOf(r.synced, 'change')} from this phone synced.`);
  if (r.failed) toast.error(`Couldn't sync “${r.failed.label}”: ${r.failed.error}\nOpen the outbox to retry or discard it.`);
}

/** Replays and reports what happened. */
export async function syncOutbox() {
  // A replay already running reports its own result (once)
  if (!isOnline() || outbox.isReplaying() || !outbox.items().some(ownsItem)) return;
  report(await outbox.replay());
}

export const retryOutbox = async (id: string) => report(await outbox.retry(id));
export const discardOutbox = async (id: string) => report(await outbox.discard(id));

if (hasWindow) {
  heartbeat();
  // Alive every 15 s; an online tab also picks up the items of a tab that has gone away
  setInterval(() => {
    heartbeat();
    void syncOutbox();
  }, 15_000);
  onReconnect(() => void syncOutbox());
  // Another tab added or replayed items
  window.addEventListener('storage', (e) => e.key === KEY && outbox.reload());
  // Anything left from an earlier visit goes as soon as the app is up and online
  setTimeout(() => void syncOutbox(), 0);
}

/** The newest outbox item about `ref` ("order:<id>", "trip:<id>", ...), if any. */
export function useOutboxFor(ref: string | null | undefined, op?: OutboxOp) {
  return useOutbox((s) => (ref ? [...s.items].reverse().find((i) => i.refs.includes(ref) && (!op || i.op === op)) ?? null : null));
}

/**
 * Like `useAction`, for the phone desks: online the call runs straight away; offline (or while older changes are still
 * waiting, so nothing jumps the queue) it goes into the outbox as "Will sync" and `onQueued` runs instead of `onSuccess`.
 */
export function useQueuedAction<TArgs, R>(build: (args: TArgs) => QueuedCall<R>) {
  const m = useMutation({
    mutationFn: (args: TArgs) => {
      const call = build(args);
      return invokeLive(call.op, call.args) as Promise<R>;
    },
    // A refusal: the server's sentence with its Ref (store/toast.ts)
    onError: (e: Error) => toast.error(e),
  });
  return {
    isPending: m.isPending,
    mutate(args: TArgs, opts?: { onSuccess?: (r: R) => void; onQueued?: () => void; onError?: (e: Error) => void }) {
      const online = useNetwork.getState().online;
      if (online && !outbox.items().some(ownsItem)) {
        m.mutate(args, { onSuccess: opts?.onSuccess, onError: opts?.onError });
        return;
      }
      const call = build(args);
      const company = openCompany();
      if (!company) {
        toast.error('Choose a book before saving changes on this phone.');
        return;
      }
      const s = useSession.getState();
      outbox.enqueue({ op: call.op, args: call.args, label: call.label, refs: call.refs, role: s.me?.actingRole ?? null, user: s.me?.id ?? null, device: DEVICE, company, mode: 'live', live: true });
      toast.info(online ? `Saved: “${call.label}” syncs after the changes waiting before it.` : `Offline: “${call.label}” is saved on this phone and will sync when you're back online.`);
      opts?.onQueued?.();
      if (online) void syncOutbox();
    },
  };
}

/** The signed-in person's changes on this phone that have not synced yet, in any book (sign-out warns about them). */
export const myUnsyncedCount = () => outbox.items().filter((i) => i.live === true && madeByMe(i)).length;

/**
 * Before signing out: the person's unsynced changes stay on this phone, waiting for them (never sent under someone else's
 * sign-in), so say so and let them choose to stay and sync first.
 */
export async function okToSignOutWithUnsynced(): Promise<boolean> {
  const waiting = myUnsyncedCount();
  if (!waiting) return true;
  return confirm({
    title: `Sign out with ${countOf(waiting, 'change')} not synced?`,
    message: 'They stay on this phone and sync the next time you sign in here. They are never sent under anyone else’s sign-in. Stay signed in and go online to sync them now.',
    confirmLabel: 'Sign out',
    cancelLabel: 'Stay signed in',
    tone: 'warning',
  });
}
