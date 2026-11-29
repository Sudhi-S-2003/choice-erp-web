// The one way a long list is paged (release 0.1.0, the paging audit of 24 Nov 2026). Every GET the app sends with a `page`
// comes through here (client.ts), so no screen and no hook has to know how a service reads a deep page:
// - The services answer numbered pages for the first MAX_SKIP rows and give `nextCursor` with each; past them a numbered
//   page is 400 USE_CURSOR. A page past them is read here with the cursor the page before it gave, and one whose cursor is
//   not known (a page opened afresh) is reached by walking from the last page that has a number. USE_CURSOR is never shown.
// - Only page 1 counts, and at most 1,000 rows (`totalCapped`: "at least"). A later page says the rows seen so far, the exact
//   total when it shows the end, or nothing by cursor. Every page answers here as the numbered envelope with page 1's total
//   kept, the exact one once the end is seen; `totalCapped` says rows may lie past it, and the page bar then offers Previous
//   and Next (components/Pagination.tsx `more`).
// - What only page 1 carries (a list's summary, its counts, its totals) is null on the later ones: page 1's is kept.
// Cursors are positions, not secrets, and go when the session's cache goes (forgetPages, real/boot.tsx).
import { z } from 'zod';
import { ApiError, isApiError } from './errors';

/** A page that skips more rows than this is read by cursor (the services' MAX_SKIP). */
export const MAX_SKIP = 1_000;
/** A list of this many rows is too deep to jump into: its pages are turned one at a time. */
export const stepsOnly = (total: number) => total > MAX_SKIP;
const DEFAULT_LIMIT = 25;
/** The lists remembered at once (a filter each); the oldest goes first. */
const MAX_LISTS = 300;
/** The most pages walked to reach one whose cursor is not known. */
const MAX_WALK = 200;

/** The numbered envelope of every paged list, as `pagedGet` gives it. */
export const PageMetaSchema = z.object({
  totalItems: z.number(),
  totalPages: z.number(),
  currentPage: z.number(),
  limit: z.number(),
  hasNextPage: z.boolean(),
  hasPrevPage: z.boolean(),
  /** More rows may lie past `totalItems`: show "1,000+". */
  totalCapped: z.boolean().optional(),
});
export type PageMeta = z.infer<typeof PageMetaSchema>;

/** A list's total as the screens take it: `capped` when it stands for that many or more. */
export const totalOf = (p: { totalItems: number | null; totalCapped?: boolean }) => ({ total: p.totalItems ?? 0, capped: p.totalCapped === true });

type Query = Record<string, string | number | boolean | null | undefined>;
type Body = Record<string, unknown>;
interface Total {
  items: number;
  capped: boolean;
}

interface Known {
  /** Page 1's total, and whether it is "at least". */
  total?: Total;
  /** Page 1's own fields (a summary, counts), for the later pages that carry none. */
  extras?: Body;
  /** Per page size, the cursor each page opens at. */
  cursors: Record<number, Record<number, string>>;
}

const lists = new Map<string, Known>();

/** Forgets every list's cursors and totals (sign-out, another book or role). */
export const forgetPages = () => lists.clear();

function knownOf(key: string): Known {
  const known = lists.get(key) ?? { cursors: {} };
  lists.delete(key);
  lists.set(key, known);
  if (lists.size > MAX_LISTS) lists.delete(lists.keys().next().value as string);
  return known;
}

/** The list a request reads, whatever its page and size: the path with its filters and sort, in one book. */
export function listKey(company: string | null, path: string, query: Query): string {
  const filters = Object.entries(query)
    .filter(([k, v]) => k !== 'page' && k !== 'limit' && v !== undefined && v !== null && v !== '')
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${k}=${String(v)}`);
  return [company ?? '', path, ...filters].join('\n');
}

const asObject = (v: unknown): Body | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Body) : null);
const numberOf = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** The names a page's own list has in the answers. */
const ROWS = ['items', 'entries', 'rows', 'lines'] as const;
/** What belongs to the page itself, never kept for another. */
const PAGE_OWN: ReadonlySet<string> = new Set([...ROWS, 'pagination', 'nextCursor']);
const rowsOf = (body: Body): unknown[] => (ROWS.map((k) => body[k]).find(Array.isArray) as unknown[] | undefined) ?? [];

export interface SaidPage {
  totalItems: number | null;
  totalCapped: boolean;
  hasNextPage: boolean;
  /** Left out by a list that gives no cursor (a short master): it goes by its own hasNextPage. */
  nextCursor?: string | null;
}

/** One page's envelope from what the service said, what page 1 said, and how far the list has been seen. */
export function pageMeta(page: number, limit: number, rows: number, said: SaidPage, first: Total | undefined): PageMeta {
  const seen = (page - 1) * limit + rows;
  const more = !!said.nextCursor || said.hasNextPage;
  let total: number;
  let capped: boolean;
  if (said.totalItems !== null && !said.totalCapped) {
    total = said.totalItems;
    capped = false;
  } else if (page === 1) {
    total = said.totalItems ?? seen;
    capped = said.totalItems === null ? more : true;
  } else if (!more) {
    // The end: the rows seen are all there are (past it, they are at most what there is)
    total = rows === 0 && first && !first.capped ? first.items : seen;
    capped = false;
  } else {
    const atLeast = first && !first.capped ? seen + 1 : seen;
    total = Math.max(first?.items ?? 0, atLeast);
    capped = !first || first.capped || first.items < atLeast;
  }
  return { totalItems: total, totalPages: Math.max(1, Math.ceil(total / limit)), currentPage: page, limit, hasNextPage: more, hasPrevPage: page > 1, totalCapped: capped };
}

export interface PagedCall {
  company: string | null;
  path: string;
  query: Query;
  /** Sends the call with this query and answers the body unwrapped. */
  send: (query: Query) => Promise<unknown>;
}

/** One numbered page of a list, however deep: see the top of this file. An answer with no `pagination` comes as it is. */
export async function pagedGet({ company, path, query, send }: PagedCall): Promise<unknown> {
  const page = Math.max(1, Math.floor(Number(query.page)) || 1);
  const limit = Math.max(1, Math.floor(Number(query.limit ?? DEFAULT_LIMIT)) || DEFAULT_LIMIT);
  const known = knownOf(listKey(company, path, query));
  const cursors = (known.cursors[limit] ??= {});
  const byNumber = (n: number) => send({ ...query, page: n });
  const byCursor = (cursor: string) => send({ ...query, page: undefined, cursor });

  let body: unknown;
  if ((page - 1) * limit > MAX_SKIP && cursors[page]) {
    body = await byCursor(cursors[page]);
  } else {
    try {
      body = await byNumber(page);
    } catch (e) {
      if (!isApiError(e) || e.code !== 'USE_CURSOR') throw e;
      body = await walkTo(page, Math.floor(MAX_SKIP / limit) + 1, cursors, byNumber, byCursor);
    }
  }
  learn(cursors, page, body);
  return settle(body, page, limit, known);
}

function learn(cursors: Record<number, string>, page: number, body: unknown) {
  const next = asObject(body)?.nextCursor;
  if (typeof next === 'string' && next) cursors[page + 1] = next;
  else delete cursors[page + 1];
}

/** Reads on from the nearest page known (a cursor learnt, or the last page with a number) to page `to`; empty past the end. */
async function walkTo(
  to: number,
  lastNumbered: number,
  cursors: Record<number, string>,
  byNumber: (page: number) => Promise<unknown>,
  byCursor: (cursor: string) => Promise<unknown>,
): Promise<unknown> {
  const learnt = Object.keys(cursors).map(Number);
  let at = Math.max(lastNumbered, ...learnt.filter((p) => p <= to));
  if (to - at > MAX_WALK) {
    throw new ApiError({ status: 400, code: 'PAGE_TOO_FAR', message: 'That page is too far down the list to open on its own. Narrow the filters, or go there with Next.' });
  }
  let body = cursors[at] && at > lastNumbered ? await byCursor(cursors[at]) : await byNumber(at);
  learn(cursors, at, body);
  while (at < to) {
    const next = cursors[at + 1];
    if (!next) return { ...asObject(body), items: [], nextCursor: null };
    body = await byCursor(next);
    at += 1;
    learn(cursors, at, body);
  }
  return body;
}

function settle(raw: unknown, page: number, limit: number, known: Known): unknown {
  const body = asObject(raw);
  const said = asObject(body?.pagination);
  if (!body || !said) return raw;
  const { nextCursor } = body;
  const meta = pageMeta(
    page,
    numberOf(said.limit) ?? limit,
    rowsOf(body).length,
    {
      totalItems: numberOf(said.totalItems),
      totalCapped: said.totalCapped === true,
      hasNextPage: said.hasNextPage === true,
      ...(nextCursor !== undefined && { nextCursor: typeof nextCursor === 'string' && nextCursor ? nextCursor : null }),
    },
    known.total,
  );
  if (page === 1) {
    known.total = { items: meta.totalItems, capped: meta.totalCapped === true };
    known.extras = Object.fromEntries(Object.entries(body).filter(([k]) => !PAGE_OWN.has(k)));
  }
  const kept: Body = {};
  if (page > 1) for (const [k, v] of Object.entries(known.extras ?? {})) if (body[k] === null || body[k] === undefined) kept[k] = v;
  return { ...body, ...kept, pagination: { ...said, ...meta } };
}
