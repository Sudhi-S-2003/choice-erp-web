// The godown a person works in (0.5.0), beside the book: which ones they hold in the open book, which is open now, and which calls
// name it. A godown person works in a godown everywhere; anyone else (the supervisor, the MD) only on the Godown desk, so their
// office screens keep showing the whole company.
import { hashKey, type QueryKey } from '@tanstack/react-query';
import { ROUTES, type RouteRule } from './routes.generated';

/** Every godown of a book, held by the person: also those added later. */
export const ALL_GODOWNS = 'ALL';
/** One book's godowns, as GET /auth/me gives them: every one (also those added later), or a list. */
export type HeldGodowns = typeof ALL_GODOWNS | readonly string[];

/** May the person work in this one? */
export const mayOpenGodown = (held: HeldGodowns, id: string) => held === ALL_GODOWNS || held.includes(id);

/** The godown open in a book: the one last used if it is still theirs, or their only one. Else null: they hold none, or choose. */
export function chooseGodown(held: HeldGodowns | undefined, remembered: string | null): string | null {
  if (!held?.length) return null;
  if (held !== ALL_GODOWNS && held.length === 1) return held[0];
  return remembered && mayOpenGodown(held, remembered) ? remembered : null;
}

/** Held by name, this makes a godown person: their duty is in a godown, so they work in one everywhere. */
export const PICKS = 'inventory:pick_verify';

/** Whether the open godown counts on this page: always for the godown's own people, only on the Godown desk for the rest. */
export const inGodown = (held: ReadonlySet<string>, path: string) => held.has(PICKS) || /^\/inventory(\/|$)/.test(path);

const RULES: Record<string, RouteRule> = ROUTES;
const GODOWN_ROUTES = Object.keys(RULES)
  .filter((key) => RULES[key].godown && key.includes(':'))
  .map((key) => new RegExp(`^${key.replace(/:[^/]+/g, '[^/]+')}$`));

/**
 * Whether an API works in a godown, as its service says (routes.generated.ts). Only these are told which one is open: every other API
 * (orders, billing, customers, prices, dispatch, reports) belongs to the whole company and refuses X-Godown-Id.
 */
export function worksInGodown(method: string, path: string): boolean {
  const key = `${method} ${path}`;
  return key in RULES ? !!RULES[key].godown : GODOWN_ROUTES.some((route) => route.test(key));
}

/**
 * The cache's name for a read. What one godown answers is kept apart from what the whole company answers, so a desk never shows
 * the other's figures; the key itself stays as it is, for the writes that refresh it.
 */
export const hashFor = (godown: () => string | null) => (key: QueryKey) => {
  const id = godown();
  return hashKey(id ? [...key, { godown: id }] : key);
};
