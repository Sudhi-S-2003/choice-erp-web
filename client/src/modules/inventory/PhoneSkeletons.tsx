// What the phone desks (godown, gate, driver) show while their data is on the way (Stage 8). These screens are card lists
// at every width inside MobileSheet, so their skeleton is cards too, never the table SkeletonTable draws from 768 px.
// - PhoneCardsSkeleton: a queue of tappable cards (the picking queue, trucks loading, returns to check).
// - PhoneSheetSkeleton: one document worked line by line (a truck's checklist, a count sheet, a return, a pick): its
//   summary card, then line cards with the 48 px tick box on the left.
// And what they show when nothing came (review 19 Nov 2026, P10): readProblem() (./readProblem.ts) tells a read that is
// loading, waiting for the connection, failed or missing (a real 404) apart, so a failed or offline read never looks like
// an empty list.
import { WifiOff } from 'lucide-react';
import { LoadFailed } from '../../components/messages';
import type { ReadState } from './readProblem';

export { readProblem, type ReadProblem, type ReadState } from './readProblem';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/** Offline with nothing on the phone yet: the read starts by itself when the connection is back. */
export function WaitingForConnection({ what, className }: { what: string; className?: string }) {
  return (
    <div role="status" className={cx('card flex items-start gap-3 p-4 text-sm text-slate-700', className)}>
      <WifiOff className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" aria-hidden />
      <span>Waiting for the connection: {what} will show here once the phone is back online.</span>
    </div>
  );
}

/** A read that is offline or failed, in place of what it would show: never an empty list or "not found". */
export function PhoneReadProblem({ problem, query, what, className }: { problem: 'offline' | 'failed'; query: ReadState; what: string; className?: string }) {
  if (problem === 'offline') return <WaitingForConnection what={what} className={className} />;
  return (
    <div className={className}>
      <LoadFailed error={query.error} onRetry={query.refetch} what={what} />
    </div>
  );
}

function Bar({ className, width }: { className?: string; width?: string }) {
  return <span className={cx('block animate-pulse rounded bg-slate-200/80 motion-reduce:animate-none', className)} style={width ? { width } : undefined} />;
}

/** A steady, uneven length per row, so the cards look like text rather than a grid of bars. */
const spread = (i: number, base: number, range: number) => `${base + ((i * 37) % range)}%`;

export function PhoneCardsSkeleton({ cards = 4, label = 'Loading…', className }: { cards?: number; label?: string; className?: string }) {
  return (
    <div role="status" aria-busy="true" className={cx('space-y-3', className)}>
      <span className="sr-only">{label}</span>
      {Array.from({ length: cards }, (_, i) => (
        <div key={i} aria-hidden className="card flex min-h-[96px] items-center gap-3 p-4">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex items-center gap-2">
              <Bar className="h-3.5 w-24" />
              <Bar className="h-5 w-16 rounded-full" />
            </div>
            <Bar className="h-4" width={spread(i, 50, 35)} />
            <Bar className="h-3" width={spread(i + 2, 40, 40)} />
          </div>
          <Bar className="h-6 w-6 shrink-0 rounded-lg" />
        </div>
      ))}
    </div>
  );
}

export function PhoneSheetSkeleton({ lines = 3, label = 'Loading…', className }: { lines?: number; label?: string; className?: string }) {
  return (
    <div role="status" aria-busy="true" className={cx('space-y-3', className)}>
      <span className="sr-only">{label}</span>
      <div aria-hidden className="card space-y-2.5 p-4">
        <div className="flex items-center justify-between gap-3">
          <Bar className="h-4" width="45%" />
          <Bar className="h-5 w-20 rounded-full" />
        </div>
        <Bar className="h-3" width="65%" />
        <Bar className="mt-1 h-2 rounded-full" />
      </div>
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} aria-hidden className="card flex items-start gap-3 p-4">
          <Bar className="h-12 w-12 shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1 space-y-2 pt-1">
            <Bar className="h-4" width={spread(i, 30, 25)} />
            <Bar className="h-3.5" width={spread(i + 1, 55, 35)} />
            <div className="flex gap-1.5">
              <Bar className="h-5 w-20 rounded-full" />
              <Bar className="h-5 w-16 rounded-full" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
