// How the app reads a list (owner, 1 Jan 2027): every list goes by cursor, Previous and Next, and no call sends a page number.
// - A page is asked with the `nextCursor` of the page before it (none on page 1) and at most 100 rows, so a page costs the same
//   however deep it lies. The screens keep the cursors: useServerList in the address, useKeysetPages in a panel or a dialog.
// - Only page 1 counts, and at most 1,000 rows (`totalCapped`: "1,000+"); a later page's `totalItems` is null.
// - A badge or a chip asks for one row (`limit: 1`) and reads that count; a picker takes page 1 of what was typed.
import { z } from 'zod';

/** What a list says of itself: page 1 its count, a later page none. */
export const CursorMetaSchema = z.object({ totalItems: z.number().nullable(), totalCapped: z.boolean().optional(), limit: z.number() });

/** One page of a list. */
export const cursorList = <T extends z.ZodTypeAny>(item: T) => z.object({ items: z.array(item), pagination: CursorMetaSchema, nextCursor: z.string().nullable() });

/** What a page is asked with: the page before's `nextCursor` (none on page 1) and the rows, at most 100. */
export interface CursorQuery {
  cursor?: string;
  limit: number;
}
export const cursorQuery = (q: CursorQuery) => ({ cursor: q.cursor || undefined, limit: Math.min(Math.max(1, q.limit), 100) });

/** One page as the screens hold it: its rows, page 1's count (null on a later page) and the next page's cursor. */
export interface CursorPageOf<T> {
  rows: T[];
  total: number | null;
  /** The total stands for that many or more: "1,000+". */
  capped: boolean;
  /** The cursor of the page after this one; null at the end. */
  nextCursor: string | null;
}

/** A service's list answer as such a page. */
export function cursorPageOf<R, T>(
  r: { items: R[]; pagination?: { totalItems?: number | null; totalCapped?: boolean | null } | null; nextCursor?: string | null },
  map: (row: R) => T,
): CursorPageOf<T> {
  return { rows: r.items.map(map), total: r.pagination?.totalItems ?? null, capped: r.pagination?.totalCapped === true, nextCursor: r.nextCursor || null };
}

/** A list's total as the screens take it: `capped` when it stands for that many or more. */
export const totalOf = (p: { totalItems: number | null; totalCapped?: boolean }) => ({ total: p.totalItems ?? 0, capped: p.totalCapped === true });

/** Every row of a list a screen needs whole (the godowns, the yards, the orders at the bay), a hundred at a time, `pages` at most. */
export async function everyRow<T>(read: (q: CursorQuery) => Promise<{ items: T[]; nextCursor: string | null }>, pages = 10): Promise<T[]> {
  const rows: T[] = [];
  let cursor: string | undefined;
  for (let n = 0; n < pages; n++) {
    const page = await read({ cursor, limit: 100 });
    rows.push(...page.items);
    if (!page.nextCursor) break;
    cursor = page.nextCursor;
  }
  return rows;
}
