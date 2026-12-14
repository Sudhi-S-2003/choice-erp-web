// Tally sync → Numbers (0.2.0 step 4-5, the web of step 4-4): the number gaps the nightly check found in Tally's series, each with
// "Look again" (POST /tally/number-gaps/:id/look-again, tally:manage, audited), and the opening-bills read at cut-over (GET and
// POST /tally/opening-bills/read). Neither writes to Tally: a look again waits for the next change read from Tally, and the
// opening-bills read is made once office hours end. Reading needs tally:view; asking needs tally:manage (the supervisor).
import { RefreshCw, Search } from 'lucide-react';
import type { ApiNumberGap, ApiOpeningBills } from '../../../api/tallyAdmin';
import { LoadFailed } from '../../../components/messages';
import { Badge, Button, ResultsRegion, SkeletonForm, SkeletonTable } from '../../../components/ui';
import { gapStateOf, lookAgainResultText, openingRunStateOf, tallyRefusalText } from '../../../domain/tallyCodes';
import { useAction } from '../../../hooks/useApi';
import { useKeysetPages } from '../../../hooks/useKeysetPages';
import { useNumberGaps, useOpeningBills } from '../../../hooks/useTally';
import { useTallyActions } from '../../../hooks/useTallyActions';
import { countOf } from '../../../lib/format';
import { formatInstant } from '../../../lib/time';
import { confirmFinal, type FinalRequest } from '../../../store/confirm';
import { toast } from '../../../store/toast';
import { CursorBar, pageOf, Panel, useCursorList } from './parts';

/** The financial year a gap's series runs in: 2026 is "2026-27". */
export const fyText = (fy: number) => `${fy}-${String((fy + 1) % 100).padStart(2, '0')}`;

/** Whether "Look again" is offered on a gap: not filled, no look already waiting (asking again then changes nothing). */
export const mayLookAgain = (g: Pick<ApiNumberGap, 'state' | 'lookAgain'>) => g.state !== 'FILLED' && !g.lookAgain?.waiting;

/** What a gap's "Look again" stands at, in words; null when none was asked. */
export function lookAgainText(g: Pick<ApiNumberGap, 'lookAgain'>): string | null {
  const l = g.lookAgain;
  if (!l) return null;
  if (l.waiting) return `Look again asked${l.askedAt ? ` ${formatInstant(l.askedAt)}` : ''}: it is looked at once the next change read from Tally covers it.`;
  const result = lookAgainResultText(l.result);
  const found = l.found != null && l.found > 0 ? ` ${countOf(l.found, 'number')} found.` : '';
  return `Looked at again${l.lookedAt ? ` ${formatInstant(l.lookedAt)}` : ''}.${result ? ` ${result}` : ''}${found}`;
}

/** Whether the opening-bills read may be asked now: never asked, or the last one failed (one read per Tally history). */
export const mayAskOpeningBills = (o: Pick<ApiOpeningBills, 'run' | 'connectorHasIt'>) => o.connectorHasIt && (!o.run || o.run.state === 'FAILED');

/** The review before the opening-bills read is asked: it reads Tally, writes nothing, and waits for the end of office hours. */
export function openingBillsReview(o: Pick<ApiOpeningBills, 'run' | 'inOfficeHours'>): FinalRequest {
  return {
    title: o.run ? "Read Tally's open bills again?" : "Read Tally's open bills?",
    document: 'The opening-bills read at cut-over',
    figures: [
      { label: 'Does', value: 'Reads the bills Tally holds open; writes nothing to Tally' },
      { label: 'When', value: o.inOfficeHours ? 'When office hours end (it is heavy, never while people work in Tally)' : 'At the next turn of the connector' },
      { label: 'Then', value: 'Receipts and payments held because their bill was not in Tally go on by themselves' },
    ],
    tally: false,
    confirmLabel: 'Ask for the read',
  };
}

export function NumbersPanel({ canRun }: { canRun: boolean }) {
  return (
    <>
      <NumberGaps canRun={canRun} />
      <OpeningBills canRun={canRun} />
    </>
  );
}

function NumberGaps({ canRun }: { canRun: boolean }) {
  const tally = useTallyActions();
  const pages = useKeysetPages('number-gaps');
  const list = useCursorList(pages, useNumberGaps(pageOf(pages)));
  const look = useAction((id: string) => tally.lookAgainAtGap(id), (e) => tallyRefusalText(e));
  return (
    <Panel title="Number gaps in Tally">
      <p className="mb-3 text-sm text-slate-600">
        Numbers missing from a series in Tally, found by the night check. Look again once the missing vouchers are in Tally: the gap is looked at when the next change read from Tally covers it, with no read of its own.
      </p>
      <ResultsRegion aria-busy={list.isFetching || undefined}>
        {list.error && !list.data ? (
          <LoadFailed error={list.error} onRetry={list.refetch} what="the number gaps" />
        ) : list.isLoading ? (
          <SkeletonTable columns={4} rows={4} tableOnly label="Loading the number gaps…" />
        ) : list.rows.length === 0 ? (
          <p className="text-sm text-slate-500">No number gaps: every series read from Tally runs without a hole.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {list.rows.map((g) => {
              const state = gapStateOf(g.state);
              const words = lookAgainText(g);
              return (
                <li key={g.id} className="flex flex-wrap items-start gap-x-3 gap-y-1.5 py-3">
                  <div className="min-w-0 flex-1 basis-64">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900">{g.voucherType}</span>
                      <span className="text-xs text-slate-500">{fyText(g.fy)}</span>
                      <Badge tone={state.tone}>{state.label}</Badge>
                    </div>
                    <p className="mt-0.5 break-words text-sm text-slate-800">{g.text}</p>
                    <p className="text-xs text-slate-500">
                      Found {g.foundAt ? formatInstant(g.foundAt) : '—'}
                      {g.filledAt ? ` · filled ${formatInstant(g.filledAt)}` : ''}
                    </p>
                    {words && <p className="mt-0.5 text-xs text-slate-600">{words}</p>}
                  </div>
                  {canRun && mayLookAgain(g) && (
                    <Button
                      size="sm"
                      variant="secondary"
                      offline="pause"
                      className="min-h-[44px] sm:min-h-0"
                      disabled={look.isPending && look.variables !== g.id}
                      busy={look.isPending && look.variables === g.id}
                      busyLabel="Asking…"
                      onClick={() =>
                        look.mutate(g.id, {
                          onSuccess: (r) => toast.success(r.asked ? `${g.voucherType}: looked at again once the next change read from Tally covers it.` : `${g.voucherType}: nothing to ask, a look already waits or the gap is filled.`),
                        })
                      }
                    >
                      <Search className="h-4 w-4" aria-hidden /> Look again<span className="sr-only"> at {g.text}</span>
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <CursorBar pages={list.pages} rows={list.rows.length} nextCursor={list.nextCursor} noun="gaps" loading={list.isFetching} />
      </ResultsRegion>
    </Panel>
  );
}

function OpeningBills({ canRun }: { canRun: boolean }) {
  const tally = useTallyActions();
  const { data, error, refetch, isLoading } = useOpeningBills();
  const ask = useAction(() => tally.askOpeningBills(), (e) => tallyRefusalText(e));
  const run = data?.run ?? null;
  const state = run ? openingRunStateOf(run.state) : null;
  return (
    <Panel title="Opening bills from Tally">
      <p className="mb-3 text-sm text-slate-600">
        Read once at cut-over: the bills Tally holds open (opening bills, and invoices from before the sync start), so receipts and payments set against them can go to Tally. Those held as &ldquo;Bill not in Tally&rdquo; go on by themselves once the read finds their bill.
      </p>
      {error && !data ? (
        <LoadFailed error={error} onRetry={refetch} what="the opening-bills read" />
      ) : isLoading || !data ? (
        <SkeletonForm fields={3} />
      ) : (
        <div className="space-y-3 text-sm">
          {!data.connectorHasIt && (
            <p className="rounded-lg bg-amber-50 p-3 text-amber-900" role="note">
              The Tally connector on the Tally PC does not have this read yet. Update it to the version this release needs, then ask.
            </p>
          )}
          {!run ? (
            <p className="text-slate-700">Not asked yet.</p>
          ) : (
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={state!.tone}>{state!.label}</Badge>
                {run.askedAt && <span className="text-xs text-slate-600">Asked {formatInstant(run.askedAt)}{run.asks > 1 ? `, ${countOf(run.asks, 'time')}` : ''}</span>}
                {run.doneAt && <span className="text-xs text-slate-600">· done {formatInstant(run.doneAt)}</span>}
              </div>
              {run.state === 'WAITING' && <p className="text-slate-600">{data.inOfficeHours ? 'It is made when office hours end, never while people work in Tally.' : 'It is made at the next turn of the connector.'}</p>}
              {run.state === 'DONE' && (
                <p className="text-slate-700">
                  {countOf(run.rows, 'open bill')} read{run.skipped ? `, ${countOf(run.skipped, 'row')} left out` : ''}; {countOf(run.released, 'held document')} went on to Tally.
                </p>
              )}
              {(run.error || run.read?.error) && <p className="text-rose-700">{run.error ?? run.read?.error}</p>}
            </div>
          )}
          {canRun && (!run || run.state === 'FAILED') && (
            <Button
              size="sm"
              variant="secondary"
              offline="pause"
              disabled={!mayAskOpeningBills(data)}
              tooltip={data.connectorHasIt ? undefined : 'The connector on the Tally PC needs updating first.'}
              busy={ask.isPending}
              busyLabel="Asking…"
              onClick={() =>
                void confirmFinal({
                  ...openingBillsReview(data),
                  send: () => ask.mutateAsync(undefined, { onSuccess: (r) => toast.success(r.asked ? "Tally's open bills are asked for: read once office hours end." : 'The read was asked already; nothing changed.') }),
                })
              }
            >
              <RefreshCw className="h-4 w-4" aria-hidden /> {run ? 'Read again' : "Read Tally's open bills"}
            </Button>
          )}
        </div>
      )}
    </Panel>
  );
}
