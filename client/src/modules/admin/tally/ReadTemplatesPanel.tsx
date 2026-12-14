// Tally sync → Reading → Kinds of read (0.2.0 step 5-4): every kind of read sent to Tally, with its cost class, its last and p95
// time, and whether it is suspect (GET /tally/read-templates, tally:view). A read that timed out or stopped Tally marks its kind
// suspect and none of it is sent again until the supervisor turns it back on here, with a reason kept in the audit
// (POST /tally/read-templates/:kind/release, tally:manage). One small list of a fixed set of kinds: no paging.
import { Power } from 'lucide-react';
import type { ApiReadTemplate } from '../../../api/tallyAdmin';
import { LoadFailed } from '../../../components/messages';
import { Badge, Button, ResultsRegion, SkeletonTable, Table, TableScroll, TBody, TD, TH, THead, TR, type Tone } from '../../../components/ui';
import { tallyRefusalText } from '../../../domain/tallyCodes';
import { useAction } from '../../../hooks/useApi';
import { useReadTemplates } from '../../../hooks/useTally';
import { useTallyActions } from '../../../hooks/useTallyActions';
import { countOf } from '../../../lib/format';
import { formatInstant } from '../../../lib/time';
import { askNote } from '../../../store/noteDialog';
import { toast } from '../../../store/toast';
import { Panel } from './parts';

const COST: Readonly<Record<string, { label: string; tone: Tone }>> = {
  LIGHT: { label: 'Light', tone: 'emerald' },
  MEDIUM: { label: 'Medium', tone: 'amber' },
  HEAVY: { label: 'Heavy', tone: 'rose' },
};

/** A cost class in words; an unknown one as itself, in grey. */
export const costOf = (costClass: string) => (Object.prototype.hasOwnProperty.call(COST, costClass) ? COST[costClass] : { label: costClass, tone: 'slate' as const });

/** A time Tally took, as people read it: 240 ms, 1.8 s, 153 s; a dash when there is none. */
export function durationText(ms: number | null | undefined): string {
  if (ms == null) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const s = ms / 1000;
  return `${s < 10 ? s.toFixed(1) : Math.round(s).toLocaleString('en-IN')} s`;
}

/** How the times were found: measured here, or still the figure from the T0 run on the client's data, or none at all. */
export function timingSource(t: Pick<ApiReadTemplate, 'measured' | 'runs' | 'p95Ms'>): string {
  if (t.measured) return countOf(t.runs, 'read');
  return t.p95Ms == null ? 'No time yet: waits for the evening' : 'From the trial run (T0)';
}

export function ReadTemplatesPanel({ canRun }: { canRun: boolean }) {
  const tally = useTallyActions();
  const list = useReadTemplates();
  const release = useAction(({ kind, note }: { kind: string; note: string }) => tally.releaseReadTemplate(kind, note), (e) => tallyRefusalText(e));
  const onRelease = async (t: ApiReadTemplate) => {
    const note = await askNote({
      title: `Turn "${t.label}" back on?`,
      message: 'Reads of this kind are sent to Tally again. Check first that Tally answers and shows no message box on its screen.',
      label: 'Why is it safe now?',
      placeholder: 'Tally answers again; the message box was closed',
      confirmLabel: 'Turn back on',
    });
    if (note) release.mutate({ kind: t.kind, note }, { onSuccess: () => toast.success(`${t.label}: sent to Tally again.`) });
  };
  const rows = list.data?.items ?? [];
  const suspect = rows.filter((t) => t.suspect).length;
  return (
    <Panel title="Kinds of read">
      <p className="mb-2 text-xs text-slate-600">
        Every kind of read sent to Tally, with what it costs Tally. Heavy reads wait for the evening or a gap in the work; a kind with no time yet waits for the evening.
        One that timed out or stopped Tally is not sent again until it is turned back on here.
      </p>
      {suspect > 0 && (
        <p className="mb-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-900" role="alert">
          {countOf(suspect, 'kind')} of read {suspect === 1 ? 'is' : 'are'} stopped. Look at Tally first: a message box on its screen can stop every request.
        </p>
      )}
      <ResultsRegion aria-busy={list.isFetching || undefined}>
        {list.error && !list.data ? (
          <LoadFailed error={list.error} onRetry={list.refetch} what="the kinds of read" />
        ) : list.isLoading ? (
          <SkeletonTable columns={5} rows={6} tableOnly label="Loading the kinds of read…" />
        ) : rows.length === 0 ? (
          <p className="text-sm text-slate-500">No kind of read is recorded yet.</p>
        ) : (
          <TableScroll label="Kinds of read">
            <Table className="min-w-[44rem]">
              <THead>
                {/* 18 Dec 2026: widths on every column but the first (with only the last one set, the table scrolled sideways
                    at 1280 px) */}
                <TH>Read</TH>
                <TH width="8.5rem">Cost</TH>
                <TH numeric width="6.5rem">Usual (p95)</TH>
                <TH numeric width="9.5rem">Last</TH>
                <TH width="9rem">State</TH>
                {canRun && <TH width="10rem" />}
              </THead>
              <TBody>
                {rows.map((t) => {
                  const cost = costOf(t.costClass);
                  return (
                    <TR key={t.kind} hover={false}>
                      <TD>
                        <span className="font-medium text-slate-800">{t.label}</span>
                        <span className="block text-xs text-slate-600">{timingSource(t)}</span>
                      </TD>
                      <TD>
                        <Badge tone={cost.tone}>{cost.label}</Badge>
                        {t.growsWithBooks && <span className="block text-xs text-slate-600">Grows with the books</span>}
                      </TD>
                      <TD numeric>{durationText(t.p95Ms)}</TD>
                      <TD numeric>
                        {durationText(t.lastMs)}
                        {t.lastAt && <span className="block text-xs text-slate-600">{formatInstant(t.lastAt)}</span>}
                      </TD>
                      <TD>
                        {t.suspect ? (
                          <>
                            <Badge tone="rose">Stopped</Badge>
                            <span className="block text-xs text-slate-600">
                              {t.suspectAt ? `${formatInstant(t.suspectAt)}: ` : ''}
                              {t.suspectReason ?? 'A read of it timed out.'}
                            </span>
                          </>
                        ) : (
                          <>
                            <span>On</span>
                            {t.releasedAt && <span className="block text-xs text-slate-600">Turned back on {formatInstant(t.releasedAt)}</span>}
                          </>
                        )}
                      </TD>
                      {canRun && (
                        <TD align="right">
                          {t.suspect && (
                            <Button
                              size="sm"
                              variant="secondary"
                              offline="pause"
                              busy={release.isPending && release.variables?.kind === t.kind}
                              busyLabel="Turning on…"
                              onClick={() => void onRelease(t)}
                            >
                              <Power className="h-3.5 w-3.5" /> Turn back on
                            </Button>
                          )}
                        </TD>
                      )}
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          </TableScroll>
        )}
      </ResultsRegion>
    </Panel>
  );
}
