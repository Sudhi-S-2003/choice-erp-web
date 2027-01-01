// An order picked in several godowns (0.5.0): each godown checks its own share, and the order moves on after the last one.
// One line per godown, so a picker sees at once what is theirs, what is done and whom the order still waits for.
import { CheckCircle2, Circle } from 'lucide-react';
import type { GodownShare } from '../../domain/views';
import { countOf, shortName } from '../../lib/format';
import { formatInstant } from '../../lib/time';
import { cx } from '../../components/ui';

/** The godowns still to check their share, in words: "World Market", "Chackai and World Market". */
export const stillToCheck = (shares: readonly GodownShare[]) =>
  shares
    .filter((s) => !s.done)
    .map((s) => s.name)
    .join(' and ');

/** `open`: the godown the person works in now, shown stronger than the others. Nothing for an order of one godown. */
export function GodownShares({ shares, open, className }: { shares: readonly GodownShare[]; open: string | null; className?: string }) {
  if (shares.length < 2) return null;
  return (
    <ul aria-label="Each godown's part of this order" className={cx('divide-y divide-slate-100 text-sm', className)}>
      {shares.map((s) => (
        <li key={s.godownId} className="flex items-center gap-2 py-2">
          {s.done ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden /> : <Circle className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />}
          <span className={cx('min-w-0 flex-1 break-words', s.godownId === open ? 'font-semibold text-slate-900' : 'text-slate-700')}>{s.name}</span>
          <span className="shrink-0 text-right text-xs text-slate-600">
            {s.done ? `Checked${s.person ? ` by ${shortName(s.person)}` : ''}${s.checkedAt ? `, ${formatInstant(s.checkedAt)}` : ''}` : `${countOf(s.linesToPick, 'line')} to pick${s.person ? `, with ${shortName(s.person)}` : ''}`}
          </span>
        </li>
      ))}
    </ul>
  );
}
