// Why a phone desk's read has nothing to show (review 19 Nov 2026, P10): loading, waiting for the connection, failed, or
// missing (a real 404). The phone screens branch on this so a failed or offline read never looks like an empty list or
// "not found" (PhoneSkeletons.tsx PhoneReadProblem shows the offline and failed cases).
import { isApiError } from '../../api/errors';

/** The parts of a query (TanStack's result) a phone screen reads to say why it has nothing to show. */
export interface ReadState {
  data?: unknown;
  error: Error | null;
  isLoading: boolean;
  fetchStatus: 'fetching' | 'paused' | 'idle';
  refetch: () => unknown;
}

export type ReadProblem = 'loading' | 'offline' | 'failed' | 'missing';

/**
 * Why a read has nothing to show, or null when its data is here: `loading`; `offline` (no connection and nothing kept:
 * the query waits, paused, with isLoading false, so it is not empty); `failed` (show Try again); `missing` (a real 404, or
 * a read that was not asked, such as one the person may not make).
 */
export function readProblem(q: Pick<ReadState, 'data' | 'error' | 'isLoading' | 'fetchStatus'>): ReadProblem | null {
  if (q.data !== undefined) return null;
  if (q.isLoading) return 'loading';
  if (q.fetchStatus === 'paused') return 'offline';
  if (q.error) return isApiError(q.error) && q.error.status === 404 ? 'missing' : 'failed';
  return 'missing';
}
