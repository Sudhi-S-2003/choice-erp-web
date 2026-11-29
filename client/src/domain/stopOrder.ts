// Web 0.1.0 (26 Nov 2026): putting a trip's stops in another order (PUT /dispatch/trips/:id/sequence). Pure: no data access.

/** The list with the entry at `from` moved to `to` (both clamped to the list); the same list when nothing moves. */
export function moveEntry<T>(list: readonly T[], from: number, to: number): readonly T[] {
  const end = list.length - 1;
  const a = Math.max(0, Math.min(from, end));
  const b = Math.max(0, Math.min(to, end));
  if (a === b || list.length < 2) return list;
  const next = list.slice();
  const [moved] = next.splice(a, 1);
  next.splice(b, 0, moved);
  return next;
}

/** The body's stops: every order in the new order, numbered from 1 (unique places, as the service asks). */
export const sequenceStops = (orderIds: readonly string[]) => orderIds.map((orderId, i) => ({ orderId, priority: i + 1 }));

/** Whether the order differs from the one the trip had. */
export const orderChanged = (before: readonly string[], after: readonly string[]) => before.length !== after.length || before.some((id, i) => after[i] !== id);

/** The stops by their place on the trip (a stop with no place goes last, in the order given). */
export function byStopOrder<T extends { id: string; tripStopPriority: number | null }>(orders: readonly T[]): string[] {
  return orders
    .map((o, i) => ({ id: o.id, p: o.tripStopPriority ?? Number.MAX_SAFE_INTEGER, i }))
    .sort((x, y) => x.p - y.p || x.i - y.i)
    .map((x) => x.id);
}
