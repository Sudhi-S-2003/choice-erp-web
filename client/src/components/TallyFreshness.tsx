// How fresh Tally's side is, in the service's own words (GET /tally/freshness, anyone signed in): one line beside figures that Tally
// also holds, or whole on the console with everything that stops or delays it. Nothing shows for a company not paired with Tally.
import type { ApiTallyFreshness } from '../api/tallyAdmin';
import { useTallyFreshness } from '../hooks/useTally';
import { formatInstant } from '../lib/time';
import { cx } from './ui';

/** Rose: nothing is sent, or Tally does not answer. Amber: something waits or was not checked. Green: in step. */
export function freshnessTone(f: ApiTallyFreshness): 'rose' | 'amber' | 'emerald' {
  if (!f.tallyAnswers || f.held || f.readingStopped) return 'rose';
  if (f.notSending || f.paused || f.restoreToCompare || f.notShown || f.notChecked || f.changesNotRead || f.openDifferences || f.waitingPushes || f.documentsNotRead?.length) return 'amber';
  return 'emerald';
}
const DOT = { rose: 'bg-rose-500', amber: 'bg-amber-500', emerald: 'bg-emerald-500' } as const;

const some = (n: number, atLeast: boolean | undefined) => `${n.toLocaleString('en-IN')}${atLeast && n >= 1_000 ? '+' : ''}`;

/** Every flag in words, the main line apart. */
export function freshnessNotes(f: ApiTallyFreshness): string[] {
  const notes: (string | false | null | undefined)[] = [
    f.notSending && f.notSending !== f.text && `${f.notSending}.`,
    !f.notSending && f.paused && 'Sending to Tally is paused.',
    f.restoreToCompare && 'After the restore, what was sent before it is not compared with whole lists of Tally yet.',
    f.notShown?.text,
    f.tallySays && `The connector says: ${f.tallySays}`,
    f.readingStopped && 'Reading from Tally stopped: someone must resume it.',
    !!f.notChecked && `${some(f.notChecked, f.atLeast)} confirmed before Tally stopped and not read again since.`,
    f.changesNotRead > 0 && `${some(f.changesNotRead, f.atLeast)} ${f.changesNotRead === 1 ? 'change' : 'changes'} in Tally not read yet.`,
    f.waitingPushes > 0 && `${some(f.waitingPushes, f.atLeast)} ${f.waitingPushes === 1 ? 'document' : 'documents'} not in Tally yet.`,
    f.openDifferences > 0 && `${some(f.openDifferences, f.atLeast)} ${f.openDifferences === 1 ? 'difference' : 'differences'} open.`,
    !!f.documentsNotRead?.length && `Documents of the app that could not be read: ${f.documentsNotRead.map((d) => `${d.what}${d.documents ? ` (${d.documents})` : ''} since ${formatInstant(d.since)}`).join(', ')}.`,
    f.deletions && `${f.deletions.text}.`,
  ];
  return notes.filter((x): x is string => !!x);
}

export function TallyFreshness({ whole = false, className }: { whole?: boolean; className?: string }) {
  const { data: f } = useTallyFreshness();
  if (!f || (!f.paired && !whole)) return null;
  const line = f.text ?? 'Not paired with Tally.';
  const dot = <span className={cx('mt-1.5 h-2 w-2 shrink-0 rounded-full', f.paired ? DOT[freshnessTone(f)] : 'bg-slate-400')} aria-hidden />;
  if (!whole)
    return (
      <p className={cx('flex items-start gap-2 text-xs text-slate-600', className)} title={freshnessNotes(f).join('\n') || undefined}>
        {dot}
        <span>
          Tally: {line}
          {f.simulated ? ' (simulated)' : ''}
        </span>
      </p>
    );
  return (
    <div className={className} role="status">
      <p className="flex items-start gap-2 text-sm font-semibold text-slate-800">
        {dot}
        <span>{line}</span>
      </p>
      {f.paired && (
        <ul className="mt-1 list-disc space-y-0.5 pl-9 text-sm text-slate-700">
          {freshnessNotes(f).map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      )}
      {f.countersAt && <p className="mt-1 pl-4 text-xs text-slate-500">Tally last counted at {formatInstant(f.countersAt)}</p>}
    </div>
  );
}
