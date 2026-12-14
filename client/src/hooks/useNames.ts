// Names without directories (0.2.0 step 2a-2, plan plans/0.2.0/LISTS-AND-QUERIES.md section 2, B2). A page of rows names the
// customers, items and people it holds by id; this reads just those, by `ids=` (GET /customers, /inventory/items, /staff/users,
// at most 100 ids a read), instead of loading every customer, item and person of the book to label the rows (up to 5,000 each,
// cut silently past that). Each record is cached on its own, keyed [LIVE, book, '<kind>-name', id]:
//   - the ids asked by every screen in the same moment go out together (one read per 100 ids per kind),
//   - a record already read is never asked again while fresh (five minutes), so a second screen naming the same customer reads
//     nothing,
//   - a write that changes a master marks its records stale by target (hooks/liveCache.ts: the `customers`, `items` and `staff`
//     scopes name these keys); the ones on screen are read again, batched again.
// Only uuids are asked for (an actor 'system' or a stand-in would make the service refuse the whole list); a record the book
// does not have (deleted, another book) is remembered as null, so it is not asked for again and the row keeps the name it carries.
import { useQueries, type QueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { IDS_PER_READ, UUID } from '../api/masters';
import { allows } from '../auth/can';
import { ROUTES, type RouteKey } from '../auth/routes.generated';
import { useSession } from '../auth/session';
import type { CustomerView, ItemView } from '../domain/views';
import type { User, UserRole } from '../types';
import { retryRead } from './readPolicy';
import { LIVE } from './useApi';

export type NameKind = 'customers' | 'items' | 'users';
export interface Named {
  customers: CustomerView;
  items: ItemView;
  users: User;
}

/** The route each kind is read from (its permission decides whether it is asked at all). */
export const NAME_ROUTE: Record<NameKind, RouteKey> = { customers: 'GET /customers', items: 'GET /inventory/items', users: 'GET /staff/users' };
/** The third part of each record's key: liveCache's scopes name these. */
export const NAME_KEY: Record<NameKind, string> = { customers: 'customer-name', items: 'item-name', users: 'staff-name' };
/** How long a record read by id stays fresh (names change rarely; a write of the master marks it stale at once). */
export const NAME_STALE_MS = 5 * 60_000;

/** One kind's read of up to 100 ids, in the screens' shapes. */
async function readByIds<K extends NameKind>(kind: K, ids: readonly string[]): Promise<Named[K][]> {
  if (kind === 'customers') {
    const [{ customersByIds }, { toCustomerView }] = await Promise.all([import('../api/masters'), import('../api/masterViews')]);
    return (await customersByIds(ids)).map(toCustomerView) as unknown as Named[K][];
  }
  if (kind === 'items') {
    const [{ itemsByIds }, { toItemView }] = await Promise.all([import('../api/masters'), import('../api/masterViews')]);
    // The list carries no batches: a screen that needs an item's batches reads them per item (useItemBatchesEverywhere)
    return (await itemsByIds(ids)).map((i): ItemView => ({ ...toItemView(i), batches: [] })) as unknown as Named[K][];
  }
  const { staffByIds } = await import('../api/staff');
  return (await staffByIds(ids)).map((r) => ({ id: r.id, username: r.username, fullName: r.fullName, roles: r.roles as UserRole[], phone: r.phone ?? '' })) as unknown as Named[K][];
}

// ---------------------------------------------------------------- the batcher

interface Waiting {
  resolve: (v: unknown) => void;
  reject: (e: unknown) => void;
}
interface Batch {
  ids: Map<string, Waiting[]>;
  timer: ReturnType<typeof setTimeout>;
}
const batches = new Map<string, Batch>();

/** Sends one batch: its ids in reads of IDS_PER_READ, each id answered with its record or null. */
async function flush(kind: NameKind, batch: Batch) {
  const ids = [...batch.ids.keys()];
  for (let at = 0; at < ids.length; at += IDS_PER_READ) {
    const some = ids.slice(at, at + IDS_PER_READ);
    try {
      const rows = (await readByIds(kind, some)) as { id: string }[];
      const byId = new Map(rows.map((r) => [r.id, r] as const));
      for (const id of some) for (const w of batch.ids.get(id) ?? []) w.resolve(byId.get(id) ?? null);
    } catch (e) {
      for (const id of some) for (const w of batch.ids.get(id) ?? []) w.reject(e);
    }
  }
}

/**
 * One record by id, through the batch of its kind and book: every id asked within the same few milliseconds goes in one read.
 * `book` keeps two books' batches apart (a record belongs to the book it was read in).
 */
export function loadNamed<K extends NameKind>(kind: K, book: string, id: string): Promise<Named[K] | null> {
  const key = `${book}\n${kind}`;
  let batch = batches.get(key);
  if (!batch) {
    const fresh: Batch = {
      ids: new Map(),
      timer: setTimeout(() => {
        batches.delete(key);
        void flush(kind, fresh);
      }, 5),
    };
    batches.set(key, fresh);
    batch = fresh;
  }
  const b = batch;
  return new Promise<Named[K] | null>((resolve, reject) => {
    const list = b.ids.get(id) ?? [];
    list.push({ resolve: resolve as (v: unknown) => void, reject });
    b.ids.set(id, list);
  });
}

/** The query of one record (the hook and a write's answer use the same, so they share the cache). */
export const namedQuery = <K extends NameKind>(kind: K, book: string, id: string) => ({
  queryKey: [LIVE, book, NAME_KEY[kind], id] as const,
  queryFn: () => loadNamed(kind, book, id),
  staleTime: NAME_STALE_MS,
  retry: retryRead,
  networkMode: 'online' as const,
});

/** The ids worth asking for: uuids only, each once, in a steady order (the same set is the same queries). */
export const askable = (ids: Iterable<string | null | undefined>): string[] => [...new Set([...ids].filter((id): id is string => !!id && UUID.test(id)))].sort();

/** Reads records by id outside render (a write's answer): from the cache when fresh, else batched. A failed kind gives none. */
export async function namesFor<K extends NameKind>(qc: QueryClient, kind: K, book: string, ids: Iterable<string>, may: boolean): Promise<Map<string, Named[K]>> {
  const out = new Map<string, Named[K]>();
  if (!may) return out;
  const found = await Promise.all(askable(ids).map((id) => qc.ensureQueryData(namedQuery(kind, book, id)).catch(() => null)));
  for (const r of found) if (r) out.set((r as { id: string }).id, r as Named[K]);
  return out;
}

const EMPTY: ReadonlyMap<string, unknown> = new Map<string, unknown>();

/**
 * The records of `kind` for these ids, as a Map by id (the ones read so far; the rest arrive as their batch answers). Asked only
 * with a book and the kind's permission, and only when `enabled`.
 */
export function useNamesById<K extends NameKind>(kind: K, ids: readonly string[], enabled = true): ReadonlyMap<string, Named[K]> {
  const book = useSession((s) => s.activeCompany);
  const held = useSession((s) => s.permissions);
  const may = enabled && !!book && allows(held, ROUTES[NAME_ROUTE[kind]].anyOf);
  const joined = ids.join('\n');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const unique = useMemo(() => (may ? askable(ids) : []), [may, joined]);
  const results = useQueries({ queries: unique.map((id) => namedQuery(kind, book ?? '', id)) });
  const stamp = results.map((r) => r.dataUpdatedAt).join(',');
  return useMemo(() => {
    if (unique.length === 0) return EMPTY as ReadonlyMap<string, Named[K]>;
    const m = new Map<string, Named[K]>();
    for (const r of results) if (r.data) m.set((r.data as { id: string }).id, r.data as Named[K]);
    return m;
    // Rebuilt when an answer arrives, not on every render (useQueries gives a new array each time)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stamp, unique]);
}
