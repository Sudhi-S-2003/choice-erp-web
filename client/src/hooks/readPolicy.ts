// When the app reads again by itself: one policy for every screen (15 Dec 2026; choice-doc web-client/ARCHITECTURE.md "Reading
// again"). Two rules, so many people at work never flood the services:
//   - A poll lasts only while work is moving on the server, and slows down when that work does not finish (pollWhile). React Query
//     stops every poll while the tab is hidden.
//   - A failed read is tried twice more, never at the same moment as everyone else's (retryRead, retryReadDelay).
// By hand, a person reads any screen again with the top bar's Refresh (hooks/useScreenRefresh.ts).
import { isApiError } from '../api/errors';

/**
 * The work other people send a person (orders to pick, returns, transfers, deliveries, counts, handovers, drivers' cash), by the name in its reads' keys:
 * the tabs' counts and the list on screen. Read again together, each minute and when the window is looked at again
 * (useBadgeCounts.ts), so a count and its list never disagree for long and new work shows without a reload.
 */
export const WAITING_WORK: ReadonlySet<string> = new Set(['picking-queue', 'returns-page', 'transfers-page', 'inspection-queue', 'godown-counts', 'my-handovers', 'my-cash']);

/** A poll: again every `ms` while the last answer says work is still moving (mail queued, a scan being read, Tally's queue). */
export interface Poll<R> {
  ms: number;
  while: (answer: R) => boolean;
}

/** However long the work takes, a poll is never slower than this (unless its own `ms` is). */
export const POLL_SLOWEST_MS = 30_000;

/** The parts of a React Query query a poll reads. */
interface PolledQuery {
  state: { data: unknown; dataUpdatedAt: number; status: string };
}

/** When each query's present wait began: the first answer that said work is moving. Gone with the query. */
const waitingSince = new WeakMap<object, number>();

/**
 * A `refetchInterval` for work that usually ends in seconds but may wait for hours (a Tally PC switched off). It asks every `ms` at
 * first, then each gap grows to a tenth of the wait so far, up to POLL_SLOWEST_MS after five minutes. An answer that says nothing
 * is moving ends the poll, and the next wait starts quick again. After a failed read it asks at the slowest pace.
 * The gap changes only when an answer comes, never with the clock: a screen drawn again must not restart the query's timer.
 */
export function pollWhile<R>(poll: Poll<R>) {
  const slowest = Math.max(poll.ms, POLL_SLOWEST_MS);
  return (query: PolledQuery): number | false => {
    const { data, dataUpdatedAt, status } = query.state;
    if (data === undefined || !poll.while(data as R)) {
      waitingSince.delete(query);
      return false;
    }
    const since = waitingSince.get(query) ?? dataUpdatedAt;
    waitingSince.set(query, since);
    if (status === 'error') return slowest;
    return Math.min(slowest, Math.max(poll.ms, Math.round((dataUpdatedAt - since) / 10)));
  };
}

/** The gateway's limit on one office's calls frees within seconds; a longer wait is a service's own limit, which is an answer. */
const SHORT_WAIT_SECONDS = 5;

/** Try a read again (twice at most) only when the server could not be reached, or asked for a wait of seconds. Any other refusal is an answer. */
export function retryRead(failures: number, error: Error): boolean {
  if (failures >= 2 || !isApiError(error)) return false;
  return error.isUnreachable || (error.status === 429 && error.retryAfterSeconds !== null && error.retryAfterSeconds <= SHORT_WAIT_SECONDS);
}

/** 1 s, then 2 s, or what the server asked for if longer; up to half as long again at random, so screens that failed together do not all come back together. */
export function retryReadDelay(failures: number, error: Error): number {
  const asked = isApiError(error) ? (error.retryAfterSeconds ?? 0) * 1000 : 0;
  return Math.round(Math.max(1000 * 2 ** failures, asked) * (1 + Math.random() / 2));
}
