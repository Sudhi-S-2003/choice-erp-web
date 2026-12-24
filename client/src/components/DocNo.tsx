// A document's number wherever it shows (0.2.0 step 4-5): the number, or one amber chip, "Number pending from Tally", while Tally
// has not given it yet; and a "From Tally" badge beside a document typed in Tally and brought in (origin TALLY, D2-40). The words
// and the rules are lib/docNo.ts, for the places a chip cannot go (titles, toasts, confirmations).
import { Clock } from 'lucide-react';
import { useTallyChip } from '../hooks/useApi';
import { FROM_TALLY, FROM_TALLY_HINT, hasNumber, isFromTally, NO_NUMBER_IN_TALLY, NO_NUMBER_IN_TALLY_HINT, NO_NUMBER_NOT_SENT, NO_NUMBER_NOT_SENT_HINT, NUMBER_PENDING, NUMBER_PENDING_HINT } from '../lib/docNo';
import type { TallyJobKind } from '../types';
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

/** The document in Tally's queue whose number is awaited: its chip says whether one can come at all. */
export interface TallyDoc {
  kind: TallyJobKind;
  docId: string | null | undefined;
}

/**
 * In place of a number not there (0.3.0): "Number pending" while Tally still has it to give, "No number" for a document that is not
 * sent to Tally (made before the sync start), with why.
 */
export function NoNumberYet({ tally, className, short }: { tally: TallyDoc; className?: string; short?: boolean }) {
  const { data: chip } = useTallyChip(tally.kind, tally.docId);
  if (!chip?.notSent) return <NumberPendingChip className={className} short={short} />;
  return (
    <Tooltip content={`${chip.label}. ${NO_NUMBER_NOT_SENT_HINT}`}>
      <span className="inline-flex">
        <Badge tone="slate" className={className}>
          {NO_NUMBER_NOT_SENT}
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
 * the "From Tally" badge beside it for a document brought in from Tally; with `tally`, a document that never goes there says so.
 */
export function DocNo({ no, origin, className, plain, short, tally }: { no: string | null | undefined; origin?: string | null; className?: string; plain?: boolean; short?: boolean; tally?: TallyDoc }) {
  const number = hasNumber(no) ? (
    <span className={cx(!plain && 'font-mono', 'whitespace-nowrap', className)}>{no}</span>
  ) : isFromTally(origin) ? (
    // Brought in from a Tally voucher with no number there: it never gets one, so it is not "pending"
    <Tooltip content={NO_NUMBER_IN_TALLY_HINT}>
      <span className="inline-flex">
        <Badge tone="slate">{NO_NUMBER_IN_TALLY}</Badge>
      </span>
    </Tooltip>
  ) : tally ? (
    <NoNumberYet tally={tally} short={short} />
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
