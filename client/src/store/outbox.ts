// D (offline mode): the phone desks' outbox, wired to the live API. Each queued item names one of the calls in
// api/inventoryLive.ts (`liveOutboxOps`) with its arguments; the replay sends them in order. Only these calls can wait
// offline (driver, godown and security work); everything else needs a connection.
//
// - An item belongs to the book (company) it was made in and replays only while that book is open.
// - A godown's work is sent to the godown it was made in, whichever is open by then.
// - A replay resends the item's id as the request key, so a change whose reply was lost is not made twice.
// - The server acts as the role the person acts as when the replay runs (the session's acting role).
// - Items without `live: true` (left in this browser by an older version of the app) are never replayed.
import { confirm } from './confirm';
import { useMutation } from '@tanstack/react-query';
import { create } from 'zustand';
import type { LiveCallContext, liveOutboxOps } from '../api/inventoryLive';
import type { LiveScope } from '../hooks/liveCache';
import { currentGodown, useSession } from '../auth/session';
import { createOutbox, OutboxStorageFull, type OutboxItem, type ReplayResult } from '../lib/outbox';
import { indexedDbMedia } from '../lib/idbMedia';
import { isOnline, onReconnect, useNetwork } from './network';
import { toast } from './toast';
import { countOf } from '../lib/format';
import { useRequestKey, type RequestKeyKeeper } from '../hooks/useRequestKey';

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

/**
 * What each outbox call changes (hooks/liveCache.ts scopes, 0.2.0 step 5-20a C3): the desks' listener refreshes these after the
 * call lands, never every live query. A new call must name its scopes here (the Record's type holds it).
 */
export const OUTBOX_WRITE_SCOPES: Record<OutboxOp, readonly LiveScope[]> = {
  // The gate: the load check moves the trip and its orders
  markLoaded: ['trips'],
  flagLoadLine: ['trips'],
  signOffLoad: ['trips'],
  // The driver: a delivery may take cash (a receipt, the driver's cash); closing the trip leaves the cash to hand over
  startTrip: ['trips'],
  deliverOrder: ['trips', 'invoices', 'receipts', 'counter'],
  completeTrip: ['trips', 'counter'],
  // The godown
  inspectGrn: ['purchases', 'stock'],
  verifyOrder: ['orders', 'stock'],
  requestRecheck: ['orders'],
  inspectReturn: ['returns', 'stock'],
  raiseStockDoc: ['stockDocs'],
  saveCountLines: ['counts'],
  submitCount: ['counts'],
  logDamage: ['damage', 'stock'],
  createTransfer: ['transfers', 'stock'],
  receiveTransfer: ['transfers', 'stock'],
};

let onLiveWrite: (op: OutboxOp) => void = () => undefined;
/** Set by the desks: refreshes the live answers a change touched after it lands (now or on a later replay). */
export function setLiveWriteListener(fn: (op: OutboxOp) => void) {
  onLiveWrite = fn;
}

/** A call sent at once: its key's prefix (never `obx-`, which marks a replay of a queued item; api/inventoryLive.ts isReplay). */
const NOW_KEY = 'now';

/** `requestKey`: the outbox item's id for a change that waited (a replay resends the same key), else the form's key (sendNow). */
async function invokeLive(op: OutboxOp, args: unknown[], requestKey: string, godown?: string) {
  // The API client loads the first time a phone desk sends something
  const { liveOutboxOps: ops } = await import('../api/inventoryLive');
  const call = ops[op] as ((ctx: LiveCallContext, ...a: unknown[]) => Promise<unknown>) | undefined;
  if (!call) throw new Error(`No live version of ${op}`);
  const result = await call({ requestKey, godown }, ...args);
  onLiveWrite(op);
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
  // Queued photos wait in IndexedDB, not in localStorage (0.2.0 F3)
  media: hasWindow ? indexedDbMedia() : null,
  key: KEY,
  // Never before a book is open, and only into the book each item belongs to (ownsItem)
  canRun: () => isOnline() && !!openCompany(),
  owns: ownsItem,
  lock: locks ? (fn) => locks.request('choice-erp-outbox', fn) : undefined,
  run: async (item) => {
    await invokeLive(item.op as OutboxOp, item.args, item.id, item.godown);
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
 * The request key of a call sent at once (0.2.0 9d, data integrity): one per open form, from its key keeper
 * (hooks/useRequestKey.ts). A retry of the same unchanged form sends the same key, as a queued change resends its item id, so a
 * write whose reply was lost is answered by the server, not made twice; a changed form gets a new key; a success clears it. The
 * key reaches the server as `sourceRequestId` only where the route takes one (api/inventoryLive.ts: a delivery, a return
 * inspection, a stock document, a damage log, a transfer, a count's parts); the other calls ignore it.
 */
export function sendNow<R>(keeper: RequestKeyKeeper, call: QueuedCall<R>): Promise<R> {
  return keeper.run({ op: call.op, args: call.args }, (key) => invokeLive(call.op, call.args, key) as Promise<R>);
}

/**
 * Like `useAction`, for the phone desks: online the call runs straight away; offline (or while older changes are still
 * waiting, so nothing jumps the queue) it goes into the outbox as "Will sync" and `onQueued` runs instead of `onSuccess`.
 * A call sent at once carries the form's own request key (sendNow); `requestKey` shares one keeper between actions of a form.
 */
export function useQueuedAction<TArgs, R>(build: (args: TArgs) => QueuedCall<R>, options: { requestKey?: RequestKeyKeeper } = {}) {
  const own = useRequestKey(NOW_KEY);
  const keeper = options.requestKey ?? own;
  const m = useMutation({
    mutationFn: (args: TArgs) => sendNow(keeper, build(args)),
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
      // Saved for real, or not at all (0.2.0 F3): photos to IndexedDB first, then the item; a full phone says so and the form
      // stays as it is (onQueued, which clears it, never runs), so the driver can try again instead of losing the delivery
      void (async () => {
        let stashed: { args: unknown[]; keys: string[] } | null = null;
        try {
          stashed = await outbox.stash(call.args);
          outbox.enqueue({ op: call.op, args: stashed.args, label: call.label, refs: call.refs, role: s.me?.actingRole ?? null, user: s.me?.id ?? null, device: DEVICE, company, godown: currentGodown() ?? undefined, mode: 'live', live: true });
        } catch (e) {
          if (stashed) await outbox.release(stashed.keys);
          const err = e instanceof OutboxStorageFull ? e : new OutboxStorageFull();
          toast.error(err.message);
          opts?.onError?.(err);
          return;
        }
        toast.info(online ? `Saved: “${call.label}” syncs after the changes waiting before it.` : `Offline: “${call.label}” is saved on this phone and will sync when you're back online.`);
        // The queued change has its own key (its item id); the form's next send starts afresh
        keeper.done();
        opts?.onQueued?.();
        if (online) void syncOutbox();
      })();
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
