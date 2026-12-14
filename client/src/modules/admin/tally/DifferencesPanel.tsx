// Tally sync → Differences: what Tally and the app hold otherwise, both sides as lines (the rate in each line's words), the app's
// own change that waits, and the choices the service gives each one with what each does. A choice names the version it was shown
// with: changed again in Tally since, nothing is settled, and the new version shows to choose again (409 DIFFERENCE_CHANGED).
import { useState } from 'react';
import type { TallyDifferenceView } from '../../../api/tallyViews';
import { LoadFailed } from '../../../components/messages';
import { Badge, Button, Disclosure, ResultsRegion, SkeletonTable, cx } from '../../../components/ui';
import { FilteredEmpty } from '../../../components/FilteredEmpty';
import { SearchFilterBar } from '../../../components/SearchFilterBar';
import { useAction } from '../../../hooks/useApi';
import { oneOf, range, useListFilters } from '../../../hooks/useListFilters';
import { useKeysetPages } from '../../../hooks/useKeysetPages';
import { useTallyDifferences } from '../../../hooks/useTally';
import { useTallyActions } from '../../../hooks/useTallyActions';
import { formatINR } from '../../../lib/format';
import { businessToday, formatBusinessDate, formatInstant } from '../../../lib/time';
import { isRangeSet } from '../../../components/DateRangeField';
import { confirmFinal, type FinalRequest } from '../../../store/confirm';
import { askNote } from '../../../store/noteDialog';
import { toast } from '../../../store/toast';
import { CursorBar, FieldsTable, pageOf, Panel, Plain, SUMMARY, useCursorList } from './parts';

const SETTLED_LABEL: Record<string, string> = { RESENT: 'Re-sent', ACCEPTED: 'Accepted', BROUGHT_IN: 'Brought in', RESOLVED: 'Resolved' };
const FOUND_BY: Record<string, string> = { READ: 'reading Tally', NIGHTLY: 'the night check', READ_BACK: 'the read after sending', LOOKUP: 'looking it up before sending', RECHECK: 'the check after Tally stopped', RESTORE: 'the check after a restore' };
const CHOICE_LABEL: Record<string, string> = { resend: 'Re-send the app’s version', accept: 'Accept Tally’s, with a note', 'bring-in': 'Bring into the app', resolve: 'Resolve with a note', removed: 'It was removed in Tally' };

type Choice = { id: string; choice: string; note?: string };

export function DifferenceCard({ d, canRun }: { d: TallyDifferenceView; canRun: boolean }) {
  const tally = useTallyActions();
  // The version a refused choice was made on: while it shows, the newer one is what the person looks at
  const [refusedOn, setRefusedOn] = useState<string | null>(null);
  const settle = useAction(
    async ({ choice, note }: Choice): Promise<{ text: string; warn?: boolean }> => {
      const ref = d.docNo ?? d.number ?? 'The Tally entry';
      if (choice === 'resend') {
        await tally.resend(d.id, d.version);
        return { text: `${ref}: the app’s version is back in the queue for Tally.` };
      }
      if (choice === 'bring-in') {
        const r = await tally.bringIn(d.id, d.version);
        return r.brought ? { text: `${r.docNo ?? 'The entry'} is in the app, marked as already in Tally.` } : { text: r.reason ?? 'It could not be brought in.', warn: true };
      }
      if (choice === 'accept') {
        await tally.accept(d.id, note!, d.version);
        return { text: `${ref}: Tally’s version accepted and recorded against the document.` };
      }
      if (choice === 'removed') {
        await tally.removed(d.id, note!, d.version);
        return { text: `${ref} recorded as removed in Tally.` };
      }
      await tally.resolveDifference(d.id, note!, d.version);
      return { text: `${ref}: resolved with your note.` };
    },
    (e) => {
      if ((e as { code?: string }).code !== 'DIFFERENCE_CHANGED') return null;
      setRefusedOn(d.version ?? '');
      return 'This entry was changed again in Tally since it was shown. The newest version is shown now: look at it, then choose again.';
    },
  );
  const busyOn = settle.isPending ? settle.variables?.choice : undefined;
  // Deleted in Tally: what is shown is the voucher as it was, never as still there
  const gone = d.kind === 'DELETED';

  const choose = async (choice: string, does: string) => {
    const review = differenceReview(d, choice, does);
    if (choice === 'resend' || choice === 'bring-in')
      return void confirmFinal({ ...review, send: () => settle.mutateAsync({ id: d.id, choice }, { onSuccess: (r) => (r.warn ? toast.warning(r.text) : toast.success(r.text)) }) });
    const ask =
      choice === 'accept'
        ? { title: 'Accept Tally’s version?', label: 'Why is Tally’s version accepted?', confirmLabel: 'Accept' }
        : choice === 'removed'
          ? { title: 'Removed in Tally?', label: 'Who removed it, and why?', confirmLabel: 'Removed' }
          : { title: 'Resolve with a note?', label: 'What was decided?', confirmLabel: 'Resolve' };
    const note = await askNote({ ...ask, message: choice === 'removed' ? `${does} It is only recorded here: nothing is deleted in Tally from the app.` : does, review });
    if (note) settle.mutate({ id: d.id, choice, note }, { onSuccess: (r) => toast.success(r.text) });
  };

  return (
    <li className={cx('rounded-xl border p-3', d.statutory.length ? 'border-rose-300' : 'border-slate-200')}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={d.open ? 'amber' : 'slate'}>{d.kindLabel}</Badge>
        {d.statutory.length > 0 && <Badge tone="rose">IRN or e-way bill differs</Badge>}
        <span className="font-mono text-[13px] font-semibold">{d.docNo ?? d.number ?? 'No number in Tally'}</span>
        <span className="text-xs text-slate-600">{[d.voucherType, d.date && formatBusinessDate(d.date), d.party].filter(Boolean).join(' · ')}</span>
        {d.state === 'BRINGING_IN' && (
          <Badge tone="amber" className="ml-auto">
            Bringing in, part done
          </Badge>
        )}
        {!d.open && (
          <Badge tone="emerald" className="ml-auto">
            {SETTLED_LABEL[d.state] ?? 'Settled'}
          </Badge>
        )}
      </div>
      <p className="mt-1 text-xs text-slate-600">
        {d.foundAt && `Found ${formatInstant(d.foundAt)}${d.foundBy && FOUND_BY[d.foundBy] ? ` by ${FOUND_BY[d.foundBy]}` : ''}. `}
        {d.foreignReference && `Its reference in Tally: ${d.foreignReference}. `}
      </p>
      {refusedOn !== null && d.version !== refusedOn && d.open && (
        <p className="mt-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-900" role="status">
          Changed again in Tally since you chose: this is the newest version. Nothing was settled; choose again.
        </p>
      )}
      {d.bringIn && (d.bringIn.done.length > 0 || d.bringIn.failedStep || d.bringIn.undone.length > 0) && (
        <p className="mt-1 text-xs text-slate-600">
          {d.bringIn.done.length > 0 && `Done: ${d.bringIn.done.join(', ')}. `}
          {d.bringIn.failedStep && `Stopped at: ${d.bringIn.failedStep}. `}
          {d.bringIn.undone.length > 0 && `Taken back: ${d.bringIn.undone.join(', ')}.`}
        </p>
      )}
      {d.statutory.length > 0 && (
        <div className="mt-3">
          <FieldsTable rows={d.statutory} label="IRN and e-way bill in the app and in Tally" />
        </div>
      )}
      {/* 18 Dec 2026: the two totals sat in two small headings far apart; the gap is said once, above both versions */}
      {totalsGap(d) && <p className="mt-2 text-sm font-semibold text-amber-800">{totalsGap(d)}</p>}
      <div className={cx('mt-3 grid grid-cols-1 gap-4', d.appLines ? 'md:grid-cols-2' : '')}>
        {d.appLines && (
          <div className="min-w-0">
            <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
              App version{d.appTotal != null ? ` · ${formatINR(d.appTotal)}` : ''}
              {d.appAt && <span className="font-medium normal-case tracking-normal"> · {formatInstant(d.appAt)}</span>}
            </div>
            <Plain rows={d.appLines} />
          </div>
        )}
        <div className="min-w-0">
          <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
            {gone ? 'Last seen in Tally' : `Tally version${d.open ? '' : ' when found'}`}
            {d.tallyTotal != null && ` · ${formatINR(d.tallyTotal)}`}
            {d.tallyReadAt && !gone && <span className="font-medium normal-case tracking-normal"> · read {formatInstant(d.tallyReadAt)}</span>}
          </div>
          {d.tallyLines.length ? <Plain rows={d.tallyLines} /> : <p className="text-sm text-slate-500">Tally does not hold it.</p>}
        </div>
      </div>
      {d.waiting && (
        <div className="mt-3 rounded-lg bg-slate-50 p-2">
          <p className="text-sm font-semibold text-slate-700">
            The app’s {d.waiting.action === 'CANCEL' ? 'cancellation' : 'change'} waits until this is settled{d.waiting.total != null ? ` · ${formatINR(d.waiting.total)}` : ''}
          </p>
          {d.waiting.lines.length > 0 && <Plain rows={d.waiting.lines} />}
        </div>
      )}
      {d.agreedLines && (
        <Disclosure className="mt-2" summary="As both last agreed" summaryClassName={SUMMARY} panelClassName="pt-2">
          <Plain rows={d.agreedLines} />
        </Disclosure>
      )}
      {d.refusedReason && d.open && <p className="mt-2 rounded-lg bg-rose-50 p-2 text-sm text-rose-700">Not brought in: {d.refusedReason}</p>}
      {d.note && (
        <p className="mt-2 text-sm text-slate-600">
          Note: {d.note}
          {d.settledByName ? ` (${d.settledByName})` : ''}
        </p>
      )}
      {d.appEffect && <p className="mt-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-800">{d.appEffect}</p>}
      {d.open && canRun && d.choices.length > 0 && (
        <ul className="mt-3 space-y-2">
          {d.choices.map((c, i) => (
            <li key={c.choice} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <Button size="sm" variant={i === 0 ? 'primary' : 'secondary'} offline="pause" disabled={settle.isPending} busy={busyOn === c.choice} busyLabel="Working…" onClick={() => void choose(c.choice, c.does)}>
                {c.choice === 'bring-in' && d.state === 'BRINGING_IN' ? 'Finish bringing it in' : (CHOICE_LABEL[c.choice] ?? c.choice)}
              </Button>
              <span className="min-w-0 flex-1 basis-64 text-xs text-slate-600">{c.does}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

const OPEN = ['OPEN', 'BRINGING_IN'] as const;
const SETTLED = ['RESENT', 'ACCEPTED', 'BROUGHT_IN', 'RESOLVED'] as const;
const KINDS = [
  { value: '', label: 'Every kind' },
  { value: 'EDITED', label: 'Edited in Tally' },
  { value: 'DELETED', label: 'Missing from Tally' },
  { value: 'DIRECT', label: 'Entered only in Tally' },
  { value: 'SAME_REFERENCE', label: 'Second voucher with the same reference' },
  { value: 'IDENTITY_MISMATCH', label: 'Not recognisably the same voucher' },
  { value: 'STATUTORY', label: 'IRN or e-way bill differs' },
];
const KIND_VALUES: readonly string[] = KINDS.filter((k) => k.value).map((k) => k.value);

export function DifferencesPanel({ canRun }: { canRun: boolean }) {
  // Open or settled, the kind and the days found in the address and in one bar (27 Nov 2026: a row of their own, in memory)
  const f = useListFilters({ settled: oneOf(['settled'] as const, 'shown'), kind: oneOf(KIND_VALUES, 'kind'), found: range('foundFrom', 'foundTo') });
  const shown = f.values.settled || 'open';
  const kind = f.values.kind;
  const statutory = kind === 'STATUTORY';
  // When a difference was found, between two business days, asked of the server
  const found = f.values.found;
  const pages = useKeysetPages(`${shown}|${kind}|${found.from}~${found.to}`, 10);
  const list = useCursorList(pages, useTallyDifferences({ state: shown === 'open' ? OPEN : SETTLED, kind: kind && !statutory ? kind : undefined, statutory }, pageOf(pages), found));
  return (
    <Panel title="Differences with Tally" id="differences">
      <SearchFilterBar
        className="mb-3"
        filters={[{ id: 'kind', label: 'Kind', value: kind, onChange: (v) => f.set('kind', v as (typeof KIND_VALUES)[number] | ''), allLabel: 'Every kind', options: KINDS.filter((k) => k.value) }]}
        dates={[{ id: 'found', label: 'Found', placeholder: 'Found any day', value: found, onChange: (r) => f.set('found', r), max: businessToday() }]}
        chips={{ id: 'shown', label: 'Open or settled', value: f.values.settled, onChange: (v) => f.set('settled', v as 'settled' | ''), allLabel: 'Open', options: [{ value: 'settled', label: 'Settled' }] }}
        onClear={f.clear}
        keysName="Differences"
      />
      <ResultsRegion aria-busy={list.isFetching || undefined}>
        {list.error && !list.data ? (
          <LoadFailed error={list.error} onRetry={list.refetch} what="the differences" />
        ) : list.isLoading ? (
          <SkeletonTable columns={3} rows={4} tableOnly label="Loading the differences…" />
        ) : list.rows.length === 0 ? (
          // Open or settled is where the list starts, not a narrowing: the others say the filters and offer to clear them
          <FilteredEmpty
            compact
            filtered={!!kind || isRangeSet(found)}
            noun="differences"
            onClear={f.clear}
            empty={{ title: shown === 'open' ? 'No difference is open. The night check and each read of Tally look for more.' : 'None settled yet.' }}
          />
        ) : (
          <ul className="space-y-3">
            {list.rows.map((d) => (
              <DifferenceCard key={d.id} d={d} canRun={canRun} />
            ))}
          </ul>
        )}
        <CursorBar pages={list.pages} rows={list.rows.length} nextCursor={list.nextCursor} noun="differences" loading={list.isFetching} />
      </ResultsRegion>
    </Panel>
  );
}

/**
 * The review before a difference is settled (D2-50): the document, the party, both totals and what the choice does. Only a
 * re-send goes to Tally; the others change the app's record only (a bring-in marks the entry as already in Tally).
 */
/** The two versions' totals compared in words, when both are known and not equal: "The app ₹304.00, Tally ₹293.79: ₹10.21 apart." */
export function totalsGap(d: Pick<TallyDifferenceView, 'appTotal' | 'tallyTotal' | 'appLines' | 'kind'>): string | null {
  if (d.kind === 'DELETED' || !d.appLines || d.appTotal == null || d.tallyTotal == null) return null;
  const apart = Math.round(Math.abs(d.appTotal - d.tallyTotal) * 100) / 100;
  if (apart === 0) return null;
  return `The app ${formatINR(d.appTotal)}, Tally ${formatINR(d.tallyTotal)}: ${formatINR(apart)} apart.`;
}

export function differenceReview(d: Pick<TallyDifferenceView, 'kind' | 'docNo' | 'number' | 'voucherType' | 'party' | 'appTotal' | 'tallyTotal'>, choice: string, does: string): FinalRequest {
  return {
    title: `${CHOICE_LABEL[choice] ?? choice}?`,
    document: [d.voucherType, d.docNo ?? d.number ?? 'No number in Tally'].filter(Boolean).join(' '),
    party: d.party ?? undefined,
    figures: [
      ...(d.appTotal != null ? [{ label: 'In the app', value: formatINR(d.appTotal) }] : []),
      ...(d.tallyTotal != null ? [{ label: 'In Tally', value: d.kind === 'DELETED' ? 'No longer there' : formatINR(d.tallyTotal) }] : []),
      { label: 'Does', value: does },
    ],
    tally: choice === 'resend',
    confirmLabel: CHOICE_LABEL[choice] ?? choice,
  };
}
