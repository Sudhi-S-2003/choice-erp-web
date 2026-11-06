// D (offline mode): the phone apps' outbox, wired to the API. Each queued item names one of the calls
// below with its arguments; the replay sends them in order with the role the person acted as. Only
// these calls can wait offline (driver, godown and security work); everything else needs a connection.
import { useMutation } from '@tanstack/react-query';
import { create } from 'zustand';
import { createOutbox, type OutboxItem, type ReplayResult } from '../lib/outbox';
import { api } from '../services/api';
import { activeBook, bookReady, subscribe } from '../services/db';
import { setActingRole } from '../services/roles';
import type { UserRole } from '../types';
import { isOnline, onReconnect, useNetwork } from './network';
import { useSession } from './session';
import { toast } from './toast';

export const OUTBOX_OPS = {
  // driver
  startTrip: api.startTrip,
  deliverOrder: api.deliverOrder,
  completeTrip: api.completeTrip,
  // godown
  verifyOrder: api.verifyOrder,
  requestRecheck: api.requestRecheck,
  inspectGrn: api.inspectGrn,
  inspectReturn: api.inspectReturn,
  raiseStockDoc: api.raiseStockDoc,
  submitCount: api.submitCount,
  logDamage: api.logDamage,
  createTransfer: api.createTransfer,
  receiveTransfer: api.receiveTransfer,
  // security
  markLoaded: api.markLoaded,
  flagLoadLine: api.flagLoadLine,
  signOffLoad: api.signOffLoad,
};
type Ops = typeof OUTBOX_OPS;
export type OutboxOp = keyof Ops;

/** One API call described as data, so it can wait in the outbox. `R` is what the call returns. */
export interface QueuedCall<R> {
  op: OutboxOp;
  args: unknown[];
  label: string;
  refs: string[];
  /** Type only. */
  readonly _result?: R;
}

export function queued<K extends OutboxOp>(op: K, args: Parameters<Ops[K]>, label: string, refs: string[] = []): QueuedCall<Awaited<ReturnType<Ops[K]>>> {
  return { op, args, label, refs };
}

const invoke = (op: OutboxOp, args: unknown[]) => (OUTBOX_OPS[op] as (...a: unknown[]) => Promise<unknown>)(...args);

const hasWindow = typeof window !== 'undefined';
const KEY = 'choice-erp-outbox-v1';
const locks = hasWindow ? (navigator as Navigator & { locks?: { request: <T>(name: string, fn: () => Promise<T>) => Promise<T> } }).locks : undefined;

// Each browser tab is one device in the demo (a phone tab beside a desktop tab), so an item is replayed
// by the tab that queued it: a desktop tab that is online must not sync a phone tab that is "offline".
// The id survives a reload (sessionStorage). Every tab notes it is alive; when a tab has been gone for
// a while (closed), any online tab takes over its items, so nothing waits forever.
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

/** A1: an item belongs to the book it was made in (items from before A1 are CTL demo). */
export const inOpenBook = (item: OutboxItem) => {
  const b = activeBook();
  return (item.company ?? 'CTL') === b.company && (item.mode ?? 'demo') === b.mode;
};

/** This tab's items, and those of a tab that has gone away — in the open company's book. */
export const ownsItem = (item: OutboxItem) =>
  inOpenBook(item) && (!item.device || item.device === DEVICE || Date.now() - (seen()[item.device] ?? 0) > GONE_AFTER_MS);

export const outbox = createOutbox({
  storage: hasWindow ? window.localStorage : null,
  key: KEY,
  // A1: never before a company's book is open, and only into the book each item belongs to (ownsItem).
  canRun: () => isOnline() && bookReady(),
  owns: ownsItem,
  lock: locks ? (fn) => locks.request('choice-erp-outbox', fn) : undefined,
  run: async (item) => {
    // Replayed with the role the person acted as when they made the change, like the original request.
    setActingRole((item.role as UserRole | null) ?? null);
    try {
      await invoke(item.op as OutboxOp, item.args);
    } finally {
      setActingRole(useSession.getState().role);
    }
  },
});

/** The items this tab shows and replays; A1: `elsewhere` = items waiting for the other company's book. */
const outboxState = () => ({ items: outbox.items().filter(ownsItem), elsewhere: outbox.items().filter((i) => !inOpenBook(i)).length });
export const useOutbox = create<{ items: OutboxItem[]; elsewhere: number }>(outboxState);
outbox.subscribe(() => useOutbox.setState(outboxState()));
// Another book opened: its own items show (and replay).
subscribe(() => {
  const next = outboxState();
  const cur = useOutbox.getState();
  if (next.items.length !== cur.items.length || next.elsewhere !== cur.elsewhere || next.items.some((i, k) => i !== cur.items[k])) useOutbox.setState(next);
});

function report(r: ReplayResult) {
  if (r.synced) toast.success(`${r.synced} change(s) from this phone synced.`);
  if (r.failed) toast.error(`Couldn't sync “${r.failed.label}”: ${r.failed.error}\nOpen the outbox to retry or discard it.`);
}

/** Replays and reports what happened. */
export async function syncOutbox() {
  // A replay already running reports its own result (once).
  if (!isOnline() || outbox.isReplaying() || !outbox.items().some(ownsItem)) return;
  report(await outbox.replay());
}

export const retryOutbox = async (id: string) => report(await outbox.retry(id));
export const discardOutbox = async (id: string) => report(await outbox.discard(id));

if (hasWindow) {
  heartbeat();
  // Alive every 15 s; an online tab also picks up the items of a tab that has gone away.
  setInterval(() => {
    heartbeat();
    void syncOutbox();
  }, 15_000);
  onReconnect(() => void syncOutbox());
  // Another tab added or replayed items.
  window.addEventListener('storage', (e) => e.key === KEY && outbox.reload());
  // Anything left from an earlier visit goes as soon as the app is up and online.
  setTimeout(() => void syncOutbox(), 0);
}

/** The newest outbox item about `ref` ("order:<id>", "trip:<id>", …), if any. */
export function useOutboxFor(ref: string | null | undefined, op?: OutboxOp) {
  return useOutbox((s) => (ref ? [...s.items].reverse().find((i) => i.refs.includes(ref) && (!op || i.op === op)) ?? null : null));
}

/**
 * Like `useAction`, for the phone apps: online the call runs straight away; offline (or while older
 * changes are still waiting, so nothing jumps the queue) it goes into the outbox as "Will sync" and
 * `onQueued` runs instead of `onSuccess`.
 */
export function useQueuedAction<TArgs, R>(build: (args: TArgs) => QueuedCall<R>) {
  const m = useMutation({
    mutationFn: (args: TArgs) => {
      const call = build(args);
      return invoke(call.op, call.args) as Promise<R>;
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return {
    isPending: m.isPending,
    mutate(args: TArgs, opts?: { onSuccess?: (r: R) => void; onQueued?: () => void }) {
      const online = useNetwork.getState().online;
      if (online && !outbox.items().some(ownsItem)) {
        m.mutate(args, { onSuccess: opts?.onSuccess });
        return;
      }
      const call = build(args);
      const b = activeBook();
      outbox.enqueue({ op: call.op, args: call.args, label: call.label, refs: call.refs, role: useSession.getState().role, device: DEVICE, company: b.company, mode: b.mode });
      toast.info(online ? `Saved: “${call.label}” syncs after the changes waiting before it.` : `Offline: “${call.label}” is saved on this phone and will sync when you're back online.`);
      opts?.onQueued?.();
      if (online) void syncOutbox();
    },
  };
}
