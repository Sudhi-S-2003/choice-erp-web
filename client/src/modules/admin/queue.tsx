// The supervisor's queues paged on the server: one page and page size per queue, and what a queue shows before its first
// answer (its shape while it loads, the failure with Try again), never a false "nothing waiting".
import { useState, type ReactNode } from 'react';
import { LoadFailed } from '../../components/messages';
import { SkeletonTable } from '../../components/ui';

/** Cards a page: each card holds its lines, so fewer than a register's rows. */
export const QUEUE_PAGE_SIZES = [10, 25, 50] as const;

/** One queue's page and page size; another page size starts again from the first page. */
export function useQueuePage(first: number = QUEUE_PAGE_SIZES[0]) {
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(first);
  return { page, size, setPage, setSize: (s: number) => (setSize(s), setPage(1)) };
}

/** The read of a queue in place of its rows until it has an answer; null once it has one. */
export function queueRead(query: { isLoading: boolean; error: Error | null; data?: unknown; refetch: () => unknown }, what: string): ReactNode {
  if (query.error && query.data === undefined) return <LoadFailed error={query.error} onRetry={query.refetch} what={what} />;
  if (query.isLoading) return <SkeletonTable columns={3} rows={3} widths={[2.4, 1, 1]} tableOnly label={`Loading ${what}…`} />;
  return null;
}
