// The Tally console's reads past the console itself (release 0.1.0, P6b): freshness, the lists that page by cursor, the paired
// connection, what is read from Tally, the number series, the voucher types and the names in Tally. The calls of api/tallyAdmin.ts
// load the first time a Tally screen needs one. Keys are named in hooks/liveCache.ts, scope `tally`.
import type { ApiTallyDifferencePage, ApiTallyJobPage, ApiNightlyPage, DifferenceFilters, TallyDates, TallyJobList, TallyPage } from '../api/tally';
import type { ApiNameFix, ApiTallyConnection, ApiTallyFreshness, ApiTallyMapping, ApiTallyPull, ApiTallySeries, ApiTallyVoucherType, NameFixKind } from '../api/tallyAdmin';
import { toDifference, toJobRow, toNightly, type NightlyRunView, type TallyDifferenceView, type TallyJobRowView, type TallyRows } from '../api/tallyViews';
import { useSourced } from './useApi';

const load = () => import('../api/tallyAdmin');
const rowsOf = <T>(p: { items: T[]; nextCursor: string | null }): TallyRows<T> => ({ rows: p.items, nextCursor: p.nextCursor });

/** GET /tally/freshness (anyone signed in), asked again each minute: how fresh Tally's side is. One cheap read. */
export const useTallyFreshness = (enabled = true) =>
  useSourced<ApiTallyFreshness, ApiTallyFreshness>({
    route: 'GET /tally/freshness',
    key: ['tally-freshness'],
    live: async (_b, signal) => (await load()).getTallyFreshness(signal),
    adapt: (f) => f,
    enabled,
    poll: { ms: 60_000, while: (f) => f.paired },
  });

/** GET /tally/jobs, one page of one of the console's lists; GET /tally/search with words. */
export const useTallyJobs = (view: TallyJobList, words: string, p: TallyPage, enabled = true, d: TallyDates = {}) =>
  useSourced<TallyRows<TallyJobRowView>, ApiTallyJobPage>({
    route: words ? 'GET /tally/search' : 'GET /tally/jobs',
    key: ['tally-jobs', words ? 'search' : view, words, d.from ?? '', d.to ?? '', p.cursor ?? '', p.limit],
    live: (b, signal) => (words ? b.searchTally(words, p, signal, d) : b.listTallyJobs(view, p, signal, d)),
    adapt: (r) => ({ rows: r.items.map(toJobRow), nextCursor: r.nextCursor }),
    enabled,
    keepPrevious: true,
  });

/** GET /tally/differences, one page, newest first. */
export const useTallyDifferences = (f: DifferenceFilters, p: TallyPage, d: TallyDates = {}) =>
  useSourced<TallyRows<TallyDifferenceView>, ApiTallyDifferencePage>({
    route: 'GET /tally/differences',
    key: ['tally-differences', f, d.from ?? '', d.to ?? '', p.cursor ?? '', p.limit],
    live: (b, signal) => b.listTallyDifferences(f, p, signal, d),
    adapt: (r) => ({ rows: r.items.map(toDifference), nextCursor: r.nextCursor }),
    keepPrevious: true,
  });

/** GET /tally/nightly, one page, newest first; asked again while a run waits for Tally. */
export const useNightlyRuns = (p: TallyPage, d: TallyDates = {}) =>
  useSourced<TallyRows<NightlyRunView>, ApiNightlyPage>({
    route: 'GET /tally/nightly',
    key: ['tally-nightly', d.from ?? '', d.to ?? '', p.cursor ?? '', p.limit],
    live: (b, signal) => b.listNightly(p, signal, d),
    adapt: (r) => ({ rows: r.items.map(toNightly), nextCursor: r.nextCursor }),
    keepPrevious: true,
    poll: { ms: 10_000, while: (r) => r.items[0]?.state === 'WAITING_FOR_TALLY' },
  });

/** GET /tally/connections (tally:manage): this book's connections, the active one first. */
export const useTallyConnections = (p: TallyPage, enabled = true) =>
  useSourced<TallyRows<ApiTallyConnection>, { items: ApiTallyConnection[]; nextCursor: string | null }>({
    route: 'GET /tally/connections',
    key: ['tally-connections', p.cursor ?? '', p.limit],
    live: async (_b, signal) => (await load()).listTallyConnections(p, signal),
    adapt: rowsOf,
    enabled,
    keepPrevious: true,
  });

/** GET /tally/pull (tally:view): where each read of Tally stands. */
export const useTallyPull = (p: TallyPage) =>
  useSourced<TallyRows<ApiTallyPull>, { items: ApiTallyPull[]; nextCursor: string | null }>({
    route: 'GET /tally/pull',
    key: ['tally-pull', p.cursor ?? '', p.limit],
    live: async (_b, signal) => (await load()).listTallyPull(p, signal),
    adapt: rowsOf,
    keepPrevious: true,
  });

/** GET /tally/series (tally:view): the next number expected of each series, and how many wait for an earlier one. */
export const useTallySeries = (p: TallyPage) =>
  useSourced<TallyRows<ApiTallySeries>, { items: ApiTallySeries[]; nextCursor: string | null }>({
    route: 'GET /tally/series',
    key: ['tally-series', p.cursor ?? '', p.limit],
    live: async (_b, signal) => (await load()).listTallySeries(p, signal),
    adapt: rowsOf,
    keepPrevious: true,
  });

/** GET /tally/voucher-types (tally:view): the voucher types Tally holds. */
export const useTallyVoucherTypes = (p: TallyPage) =>
  useSourced<TallyRows<ApiTallyVoucherType>, { items: ApiTallyVoucherType[]; nextCursor: string | null }>({
    route: 'GET /tally/voucher-types',
    key: ['tally-types', p.cursor ?? '', p.limit],
    live: async (_b, signal) => (await load()).listTallyVoucherTypes(p, signal),
    adapt: rowsOf,
    keepPrevious: true,
  });

/** GET /tally/mapping (tally:view): this book's names in Tally, whole. */
export const useTallyMapping = () =>
  useSourced<ApiTallyMapping, ApiTallyMapping>({
    route: 'GET /tally/mapping',
    key: ['tally-mapping'],
    live: async (_b, signal) => (await load()).getTallyMapping(signal),
    adapt: (m) => m,
  });

/** GET /tally/name-fixes (tally:manage): the names a person or the app gave for Tally. */
export const useNameFixes = (f: { kind?: NameFixKind; automatic?: boolean; search: string }, p: TallyPage, enabled = true) =>
  useSourced<TallyRows<ApiNameFix>, { items: ApiNameFix[]; nextCursor: string | null }>({
    route: 'GET /tally/name-fixes',
    key: ['tally-name-fixes', f, p.cursor ?? '', p.limit],
    live: async (_b, signal) => (await load()).listNameFixes({ ...f, ...p }, signal),
    adapt: rowsOf,
    enabled,
    keepPrevious: true,
  });
