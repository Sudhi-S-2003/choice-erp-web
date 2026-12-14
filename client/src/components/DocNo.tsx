// A document's number wherever it shows (0.2.0 step 4-5): the number, or one amber chip, "Number pending from Tally", while Tally
// has not given it yet; and a "From Tally" badge beside a document typed in Tally and brought in (origin TALLY, D2-40). The words
// and the rules are lib/docNo.ts, for the places a chip cannot go (titles, toasts, confirmations).
import { Clock } from 'lucide-react';
import { FROM_TALLY, FROM_TALLY_HINT, hasNumber, isFromTally, NO_NUMBER_IN_TALLY, NO_NUMBER_IN_TALLY_HINT, NUMBER_PENDING, NUMBER_PENDING_HINT } from '../lib/docNo';
import { Badge, cx } from './ui';
import { Tooltip } from './Tooltip';

/** The amber chip: the number is Tally's to give and has not come yet. `short` says "Number pending" (for a narrow cell). */
export function NumberPendingChip({ className, short }: { className?: string; short?: boolean }) {
  return (
    <Tooltip content={NUMBER_PENDING_HINT}>
      <span className="inline-flex" data-number-pending="">
        <Badge tone="amber" className={className}>
          <Clock className="h-3 w-3 shrink-0" aria-hidden />
          {short ? 'Number pending' : NUMBER_PENDING}
          {short && <span className="sr-only"> from Tally</span>}
        </Badge>
      </span>
    </Tooltip>
  );
}

/** "From Tally": typed in Tally and brought in (origin TALLY). Nothing for a document made in the app. */
export function FromTallyBadge({ origin, className }: { origin: string | null | undefined; className?: string }) {
  if (!isFromTally(origin)) return null;
  return (
    <Tooltip content={FROM_TALLY_HINT}>
      <span className="inline-flex">
        <Badge tone="violet" className={className}>
          {FROM_TALLY}
        </Badge>
      </span>
    </Tooltip>
  );
}

/**
 * A document's number: the number (monospace unless `plain`), or the amber chip while it is pending from Tally; with `origin`,
 * the "From Tally" badge beside it for a document brought in from Tally.
 */
export function DocNo({ no, origin, className, plain, short }: { no: string | null | undefined; origin?: string | null; className?: string; plain?: boolean; short?: boolean }) {
  const number = hasNumber(no) ? (
    <span className={cx(!plain && 'font-mono', 'whitespace-nowrap', className)}>{no}</span>
  ) : isFromTally(origin) ? (
    // Brought in from a Tally voucher with no number there: it never gets one, so it is not "pending"
    <Tooltip content={NO_NUMBER_IN_TALLY_HINT}>
      <span className="inline-flex">
        <Badge tone="slate">{NO_NUMBER_IN_TALLY}</Badge>
      </span>
    </Tooltip>
  ) : (
    <NumberPendingChip short={short} />
  );
  if (!isFromTally(origin)) return number;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {number}
      <FromTallyBadge origin={origin} />
    </span>
  );
}
