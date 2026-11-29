// Tally sync → Reading: where each read of Tally stands (GET /tally/pull) and the resume of one that stopped; the documents of the
// app that could not be read for Tally; the voucher types Tally holds.
import { RotateCcw } from 'lucide-react';
import { LoadFailed } from '../../../components/messages';
import { Badge, Button, ResultsRegion, SkeletonTable, Table, TableScroll, TBody, TD, TH, THead, TR } from '../../../components/ui';
import { useAction } from '../../../hooks/useApi';
import { useKeysetPages } from '../../../hooks/useKeysetPages';
import { useTallyFreshness, useTallyPull, useTallyVoucherTypes } from '../../../hooks/useTally';
import { useTallyActions } from '../../../hooks/useTallyActions';
import { countOf } from '../../../lib/format';
import { formatInstant } from '../../../lib/time';
import { toast } from '../../../store/toast';
import { CursorBar, pageOf, Panel, useCursorList } from './parts';

const STREAM: Record<string, string> = { CHANGES: 'Changes made in Tally', NIGHT_LIST: 'Night check', MASTERS: 'Names of ledgers and items', TYPES: 'Voucher types' };
const STATE: Record<string, string> = {
  IDLE: 'Nothing asked',
  WAITING: 'Asked, waiting for Tally',
  STAGED: 'Read, being compared',
  MISSING: 'Looking for what Tally no longer holds',
  TOTALS: 'Counting the days again',
  REPORT: 'Balances and quantities',
  CLEAN: 'Finishing',
};

export function ReadingPanel({ canRun }: { canRun: boolean }) {
  const tally = useTallyActions();
  const { data: fresh } = useTallyFreshness();
  const pages = useKeysetPages('pull');
  const list = useCursorList(pages, useTallyPull(pageOf(pages)));
  const typePages = useKeysetPages('types');
  const types = useCursorList(typePages, useTallyVoucherTypes(pageOf(typePages)));
  const resume = useAction((id: string) => tally.resumePull(id));
  return (
    <>
      <Panel title="Read from Tally">
        {!!fresh?.documentsNotRead?.length && (
          <div className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900" role="note">
            <p className="font-semibold">Documents of the app that could not be read, so are not queued for Tally:</p>
            <ul className="mt-1 list-disc pl-5">
              {fresh.documentsNotRead.map((d) => (
                <li key={d.what}>
                  {d.what}: since {formatInstant(d.since)}, {countOf(d.rounds, 'round')}
                  {d.documents ? `, ${countOf(d.documents, 'document')}` : ''}
                </li>
              ))}
            </ul>
          </div>
        )}
        <ResultsRegion aria-busy={list.isFetching || undefined}>
          {list.error && !list.data ? (
            <LoadFailed error={list.error} onRetry={list.refetch} what="the reads" />
          ) : list.isLoading ? (
            <SkeletonTable columns={5} rows={4} tableOnly label="Loading the reads…" />
          ) : list.rows.length === 0 ? (
            <p className="text-sm text-slate-500">Nothing has been read from Tally yet.</p>
          ) : (
            <TableScroll label="Reads of Tally">
              <Table className="min-w-[44rem]">
                <THead>
                  <TH>What</TH>
                  <TH>Where it stands</TH>
                  <TH numeric>Rows</TH>
                  <TH numeric>Not read</TH>
                  <TH>Last read</TH>
                  {canRun && <TH width="8rem" />}
                </THead>
                <TBody>
                  {list.rows.map((r) => (
                    <TR key={r.id} hover={false}>
                      <TD>
                        {STREAM[r.stream] ?? r.stream}
                        {r.tile && <span className="block text-xs text-slate-600">{r.tile}</span>}
                      </TD>
                      <TD>
                        {r.parkedAt ? (
                          <>
                            <Badge tone="rose">Stopped</Badge>
                            <span className="block text-xs text-slate-600">
                              {formatInstant(r.parkedAt)}, after {countOf(r.attempts, 'try', 'tries')}
                              {r.errorCode ? ` (${r.errorCode})` : ''}
                            </span>
                          </>
                        ) : (
                          <span>{STATE[r.state] ?? r.state}</span>
                        )}
                      </TD>
                      <TD numeric>{r.rows.toLocaleString('en-IN')}</TD>
                      <TD numeric>{r.unread.toLocaleString('en-IN')}</TD>
                      <TD nowrap>{r.lastAt ? formatInstant(r.lastAt) : '—'}</TD>
                      {canRun && (
                        <TD align="right">
                          {r.parkedAt && (
                            <Button
                              size="sm"
                              variant="secondary"
                              offline="pause"
                              busy={resume.isPending && resume.variables === r.id}
                              busyLabel="Resuming…"
                              onClick={() => resume.mutate(r.id, { onSuccess: () => toast.success(`${STREAM[r.stream] ?? 'The read'}: goes on from where it stood.`) })}
                            >
                              <RotateCcw className="h-3.5 w-3.5" /> Resume
                            </Button>
                          )}
                        </TD>
                      )}
                    </TR>
                  ))}
                </TBody>
              </Table>
            </TableScroll>
          )}
          <CursorBar pages={pages} rows={list.rows.length} nextCursor={list.nextCursor} noun="reads" loading={list.isFetching} />
        </ResultsRegion>
      </Panel>

      <Panel title="Voucher types in Tally">
        <p className="mb-2 text-xs text-slate-600">A type whose number series can renumber a voucher, or let a number be used twice, is marked. Accounts changes the series in Tally.</p>
        <ResultsRegion aria-busy={types.isFetching || undefined}>
          {types.error && !types.data ? (
            <LoadFailed error={types.error} onRetry={types.refetch} what="the voucher types" />
          ) : types.isLoading ? (
            <SkeletonTable columns={3} rows={4} tableOnly label="Loading the voucher types…" />
          ) : types.rows.length === 0 ? (
            <p className="text-sm text-slate-500">Tally has not listed its voucher types yet.</p>
          ) : (
            <TableScroll label="Voucher types in Tally">
              <Table density="compact" className="min-w-[36rem]">
                <THead>
                  <TH>Type</TH>
                  <TH>Under</TH>
                  <TH>Number series</TH>
                  <TH>Seen</TH>
                </THead>
                <TBody>
                  {types.rows.map((t) => (
                    <TR key={t.name} hover={false}>
                      <TD className="font-medium text-slate-800">{t.name}</TD>
                      <TD>{t.parent ?? '—'}</TD>
                      <TD>{t.unsafe ? <span className="text-amber-800">{t.unsafe}</span> : 'Safe'}</TD>
                      <TD nowrap>{t.seenAt ? formatInstant(t.seenAt) : '—'}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </TableScroll>
          )}
          <CursorBar pages={typePages} rows={types.rows.length} nextCursor={types.nextCursor} noun="voucher types" loading={types.isFetching} keyboard={false} />
        </ResultsRegion>
      </Panel>
    </>
  );
}
