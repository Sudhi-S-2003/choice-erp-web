// Tally sync → Night check: what Tally and the app hold compared whole, night by night. How far what was deleted in Tally is known,
// and the lists the present check still waits for, come from the freshness read. A check that waits for the end of the office hours
// can be let run now.
import { CheckCircle2, Loader2, Play } from 'lucide-react';
import { nightlyWhen, type NightlyRunView } from '../../../api/tallyViews';
import { LoadFailed } from '../../../components/messages';
import { Badge, Button, Disclosure, ResultsRegion, SkeletonTable, Table, TableScroll, TBody, TD, TH, THead, TR } from '../../../components/ui';
import { useAction } from '../../../hooks/useApi';
import { useKeysetPages } from '../../../hooks/useKeysetPages';
import { useNightlyRuns, useTallyFreshness } from '../../../hooks/useTally';
import { useTallyActions } from '../../../hooks/useTallyActions';
import { formatINR, countOf } from '../../../lib/format';
import { businessToday, formatBusinessDate, formatInstant } from '../../../lib/time';
import { isRangeSet } from '../../../components/DateRangeField';
import { FilteredEmpty } from '../../../components/FilteredEmpty';
import { SearchFilterBar } from '../../../components/SearchFilterBar';
import { range, useListFilters } from '../../../hooks/useListFilters';
import { confirm } from '../../../store/confirm';
import { toast } from '../../../store/toast';
import { CursorBar, pageOf, Panel, SUMMARY, useCursorList } from './parts';

const HEAD = 'mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500';

/** A finished or failed run's time: when it finished, and when it started if that was earlier (it waited for Tally). */
function RunWhen({ run, done }: { run: NightlyRunView; done: string }) {
  const when = nightlyWhen(run);
  return (
    <span className="text-slate-600">
      {done} {formatInstant(when.at)}
      {when.startedAt && <span className="text-xs"> · started {formatInstant(when.startedAt)}, waited for Tally</span>}
    </span>
  );
}

function NightlyResult({ run, onDifferences }: { run: NightlyRunView; onDifferences: () => void }) {
  if (run.state === 'WAITING_FOR_TALLY')
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 p-3 text-sm text-slate-700" role="status">
        <Loader2 className="h-4 w-4 animate-spin" /> Started {formatInstant(run.at)}: waiting for Tally’s lists from the connector. The result shows here when they have arrived.
      </div>
    );
  if (run.state === 'FAILED')
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-3 text-sm">
        <Badge tone="rose">Did not run</Badge> <RunWhen run={run} done="Stopped" />
        <p className="mt-1 text-rose-800">{run.failedReason ?? 'The night check could not finish.'}</p>
      </div>
    );
  const c = run.compared;
  return (
    <div className="rounded-xl border border-slate-200 p-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge tone={run.clean ? 'emerald' : 'amber'}>{run.clean ? 'Clean' : 'Differences found'}</Badge>
        <RunWhen run={run} done="Finished" />
        <span className="text-xs text-slate-600">
          Compared {c.voucherBuckets ?? 0} type-and-date totals, {c.customers ?? 0} customers, {c.suppliers ?? 0} suppliers, {c.items ?? 0} stock items
          {c.tallyVouchers != null ? `; Tally listed ${countOf(c.tallyVouchers, 'voucher')}` : ''}. {run.verified} verified.
        </span>
      </div>
      {run.leftOut && <p className="mt-1 text-sm text-amber-800">Left out of the comparison: {run.leftOut}. Nothing left out is called missing.</p>}
      {run.vouchers.length > 0 && (
        <div className="mt-3">
          <div className={HEAD}>Vouchers per type and date</div>
          <TableScroll label="Vouchers per type and date">
            <Table density="compact" className="min-w-[640px]">
              <THead>
                <TH>Type</TH>
                <TH>Date</TH>
                <TH numeric>App</TH>
                <TH numeric>Tally</TH>
                <TH>Likely cause</TH>
              </THead>
              <TBody>
                {run.vouchers.map((r, i) => (
                  <TR key={i} hover={false}>
                    <TD className="break-words">{r.voucherType}</TD>
                    <TD nowrap className="text-xs">
                      {formatBusinessDate(r.date)}
                    </TD>
                    <TD numeric className="font-mono text-xs">
                      {r.appCount} · {formatINR(r.appTotal)}
                    </TD>
                    <TD numeric className="font-mono text-xs">
                      {r.tallyCount} · {formatINR(r.tallyTotal)}
                    </TD>
                    <TD className="min-w-[14rem] break-words text-xs text-slate-600">{r.cause}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </TableScroll>
        </div>
      )}
      {run.parties.length > 0 && (
        <div className="mt-3">
          <div className={HEAD}>Customer and supplier balances</div>
          <TableScroll label="Customer and supplier balances">
            <Table density="compact" className="min-w-[640px]">
              <THead>
                <TH>Party</TH>
                <TH numeric>App</TH>
                <TH numeric>Tally</TH>
                <TH>Likely cause</TH>
              </THead>
              <TBody>
                {run.parties.map((r, i) => (
                  <TR key={i} hover={false}>
                    <TD className="min-w-[12rem] break-words">{r.name}</TD>
                    <TD numeric className="font-mono text-xs">
                      {formatINR(r.app)}
                    </TD>
                    <TD numeric className="font-mono text-xs">
                      {formatINR(r.tally)}
                    </TD>
                    <TD className="min-w-[14rem] break-words text-xs text-slate-600">{r.cause}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </TableScroll>
        </div>
      )}
      {run.items.length > 0 && (
        <div className="mt-3">
          <div className={HEAD}>Item quantities (World Market as WM- items)</div>
          <TableScroll label="Item quantities">
            <Table density="compact" className="min-w-[640px]">
              <THead>
                <TH>Stock item</TH>
                <TH numeric>App</TH>
                <TH numeric>Tally</TH>
                <TH>Likely cause</TH>
              </THead>
              <TBody>
                {run.items.map((r, i) => (
                  <TR key={i} hover={false}>
                    <TD className="min-w-[12rem] break-words">{r.stockItem}</TD>
                    <TD numeric className="font-mono text-xs">
                      {r.app} {r.unit}
                    </TD>
                    <TD numeric className="font-mono text-xs">
                      {r.tally} {r.unit}
                    </TD>
                    <TD className="min-w-[14rem] break-words text-xs text-slate-600">{r.cause}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </TableScroll>
        </div>
      )}
      {!run.vouchers.length && !run.parties.length && !run.items.length && <p className="mt-2 text-sm text-slate-600">No differences in counts, totals, balances or quantities.</p>}
      {!!run.unsent.length && (
        <div className="mt-3 text-sm text-slate-600">
          <div className={HEAD}>In the app, never sent to Tally (closed with a note)</div>
          <ul className="space-y-0.5">
            {run.unsent.map((u) => (
              <li key={u.docNo}>
                <span className="font-mono text-xs font-semibold">{u.docNo}</span>
                {u.note ? `: ${u.note}` : ''}
              </li>
            ))}
          </ul>
        </div>
      )}
      {!run.clean && (run.vouchers.length > 0 || run.parties.length > 0 || run.items.length > 0) && (
        <button type="button" className="mt-2 min-h-[32px] text-sm font-semibold text-brand-700 hover:underline" onClick={onDifferences}>
          Go to Differences to settle them
        </button>
      )}
    </div>
  );
}

export function NightPanel({ canRun, onDifferences }: { canRun: boolean; onDifferences: () => void }) {
  const tally = useTallyActions();
  const { data: fresh } = useTallyFreshness();
  // The runs of a range of days, asked of the server; then every run listed alike (the newest is not the latest)
  // In the address (27 Nov 2026), in the shared bar
  const f = useListFilters({ ran: range('ranFrom', 'ranTo') });
  const ran = f.values.ran;
  const dated = isRangeSet(ran);
  const pages = useKeysetPages(`nightly|${ran.from}~${ran.to}`, 10);
  const list = useCursorList(pages, useNightlyRuns(pageOf(pages), ran));
  const nightly = useAction(() => tally.nightly());
  const first = pages.page === 1 && !dated ? list.rows[0] : undefined;
  const waiting = first?.state === 'WAITING_FOR_TALLY' || !!fresh?.deletions?.waitingSince;
  const rest = first ? list.rows.slice(1) : list.rows;
  return (
    <Panel
      title="Night check"
      action={
        canRun && (
          <Button
            size="sm"
            offline="pause"
            busy={nightly.isPending}
            busyLabel={waiting ? 'Asking…' : 'Starting…'}
            tooltip={waiting ? 'The lists still missing are asked of Tally now, in office hours too' : undefined}
            onClick={async () => {
              // A read of Tally's lists, nothing written to Tally: a plain question (D2-50), since it loads Tally in office hours
              const ok = await confirm({
                title: waiting ? 'Ask Tally for the missing lists now?' : 'Run the night check now?',
                message: 'The connector reads Tally’s lists and compares them with the app. Nothing is written to Tally; Tally may be slower while it reads.',
                confirmLabel: waiting ? 'Let it run now' : 'Run the night check',
              });
              if (!ok) return;
              nightly.mutate(undefined, {
                onSuccess: (r) =>
                  r.state === 'FAILED'
                    ? toast.warning('The night check could not start: the connector is not connected.')
                    : waiting
                      ? toast.info('The lists still missing are asked of Tally now.')
                      : toast.info('Night check started: waiting for Tally’s lists from the connector.'),
              });
            }}
          >
            {waiting ? <Play className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />} {waiting ? 'Let it run now' : 'Run the night check'}
          </Button>
        )
      }
    >
      {fresh?.deletions && (
        <p className="mb-3 text-sm text-slate-700">
          {fresh.deletions.text}
          {fresh.deletions.waitingSince ? ` (waiting since ${formatInstant(fresh.deletions.waitingSince)})` : ''}.
        </p>
      )}
      <SearchFilterBar className="mb-3" dates={[{ id: 'ran', label: 'Run on', placeholder: 'Run any night', value: ran, onChange: (r) => f.set('ran', r), max: businessToday() }]} onClear={f.clear} keysName="Night check" />
      <ResultsRegion aria-busy={list.isFetching || undefined}>
        {list.error && !list.data ? (
          <LoadFailed error={list.error} onRetry={list.refetch} what="the night checks" />
        ) : list.isLoading ? (
          <SkeletonTable columns={4} rows={3} tableOnly label="Loading the night checks…" />
        ) : list.rows.length === 0 ? (
          <FilteredEmpty compact filtered={dated} noun="night checks" onClear={f.clear} empty={{ title: 'Not run yet.' }} />
        ) : (
          <>
            {first && <NightlyResult run={first} onDifferences={onDifferences} />}
            {rest.length > 0 && (
              <Disclosure className={first ? 'mt-3' : undefined} defaultOpen={!first} summary={`${first ? 'Earlier runs' : 'Runs'} · ${rest.length}`} summaryClassName={SUMMARY} panelClassName="pt-2">
                <div className="space-y-3">
                  {rest.map((r) => (
                    <NightlyResult key={r.id} run={r} onDifferences={onDifferences} />
                  ))}
                </div>
              </Disclosure>
            )}
          </>
        )}
        <CursorBar pages={pages} rows={list.rows.length} nextCursor={list.nextCursor} noun="night checks" loading={list.isFetching} />
      </ResultsRegion>
    </Panel>
  );
}
