// Supervisor > Jobs (release 0.1.0; choice-doc system-architecture/architecture/background-jobs.md sections 3 and 4). Each
// service's background jobs from its status route (inventory GET /inventory/jobs, analytics GET /analytics/jobs, notification
// GET /notifications/jobs, customer-receivables GET /customer-price-jobs since web 0.1.0; admin:settings:manage or :view): the latest runs with their rows (nothing where the
// job keeps no total), cursors, chunks and lag, and the work parked after five failures in a row, with its attempts, error
// code and time. Resume puts parked work back once the cause is fixed: a cursor or chunk with admin:settings:manage, a
// broadcast with notification:broadcast, a notice with email:notice_send (each park's own route). `?service=<service>`
// (the park alert's link) shows one service. A service that cannot be reached says so in its own card; the others show as
// usual. Each status is read again every 30 seconds while a run is moving.
// Keys: Tab through the service choice, the cards and their Resume buttons; Enter or Space presses one.
import { AlertTriangle, Cog, PlayCircle, RefreshCw, ServerCrash } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import type { JobRunView, JobsView, ParkedView } from '../../api/adminViews';
import { isApiError } from '../../api/errors';
import type { ResumeTarget } from '../../api/jobs';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { Badge, Button, PageHeader, SkeletonTable, Table, TableScroll, TBody, TD, TH, THead, TR, confirm, cx, type Tone } from '../../components/ui';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { ErrorRef } from '../../components/messages';
import { JOB_SERVICE_LABEL, JOB_SERVICES, jobLabel, jobServiceOf, jobStatusLabel, LAG_WARN_SECONDS, lagWords, type JobService } from '../../domain/jobs';
import { useActor } from '../../hooks/useActor';
import { useAction } from '../../hooks/useApi';
import { useJobActions } from '../../hooks/useAdminActions';
import { useServiceJobs } from '../../hooks/useSupervisorPages';
import { countOf } from '../../lib/format';
import { formatInstant } from '../../lib/time';
import { toast } from '../../store/toast';

/** The services as chips, in the page's order (a fixed list, made once). */
const SERVICE_CHIPS = JOB_SERVICES.map((s) => ({ value: s, label: JOB_SERVICE_LABEL[s] }));

const STATUS_TONE: Record<string, Tone> = { RUNNING: 'blue', DONE: 'emerald', PENDING: 'slate', FAILED: 'rose' };

/**
 * A resume's refusal in words, the same from every service: 409 NOT_PARKED (someone resumed it already), or a 404 (the run,
 * cursor, chunk, broadcast or notice is no longer there). Anything else keeps the service's own sentence.
 */
export function resumeRefusal(e: Error): string | null {
  if (!isApiError(e)) return null;
  if (e.status === 409 && e.code === 'NOT_PARKED') return 'It was no longer parked: someone has resumed it already. Read again to see where it stands.';
  if (e.status === 404) return 'That parked work is no longer there. Read again to see where the job stands.';
  return null;
}

/** Who may resume a park: the route that resumes it, checked against the person's permissions. */
export function resumeRule(t: ResumeTarget) {
  return t.kind === 'broadcast' ? DESK_ACCESS.broadcastResume : t.kind === 'notice' ? DESK_ACCESS.noticeResume : DESK_ACCESS.jobsResume;
}

export default function Jobs() {
  const [params, setParams] = useSearchParams();
  const chosen = jobServiceOf(params.get('service'));
  const shown = chosen ? [chosen] : JOB_SERVICES;
  const choose = (s: JobService | 'ALL') => setParams(s === 'ALL' ? {} : { service: s }, { replace: true });
  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Supervisor"
        title="Background jobs"
        subtitle="Work each service does on its own: reminders, figures, notifications. A piece of work that fails five times in a row is parked and waits; resume it once the cause is fixed, and it carries on from where it stopped."
      />
      {/* The service as the bar's chips (29 Nov 2026: a five-button switch that scrolled sideways on a phone); in the address
          (?service=, the park alert's link), "Every service" first */}
      <SearchFilterBar chips={{ id: 'service', label: 'Service', value: chosen ?? '', allLabel: 'Every service', onChange: (v) => choose(v ? (v as JobService) : 'ALL'), options: SERVICE_CHIPS }} onClear={() => choose('ALL')} keysName="Background jobs" />
      {shown.map((s) => (
        <ServiceJobs key={s} service={s} />
      ))}
    </div>
  );
}

/** One service's card: its jobs, or why they cannot be shown (the other cards are not affected). */
function ServiceJobs({ service }: { service: JobService }) {
  const { data, error, isLoading, isFetching, refetch } = useServiceJobs(service);
  const label = JOB_SERVICE_LABEL[service];
  return (
    <section className="card space-y-3 p-4" aria-labelledby={`jobs-${service}`} aria-busy={isFetching || undefined}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={`jobs-${service}`} className="flex items-center gap-2 text-base font-semibold text-slate-900">
          <Cog className="h-4 w-4 text-slate-500" aria-hidden /> {label}
        </h2>
        <div className="flex items-center gap-2">
          {data && data.parkedCount > 0 && <Badge tone="rose">{countOf(data.parkedCount, 'parked piece', 'parked pieces')}</Badge>}
          <Button size="sm" variant="ghost" busy={isFetching && !isLoading} busyLabel="Reading…" onClick={() => void refetch()}>
            <RefreshCw className="h-3.5 w-3.5" /> Read again<span className="sr-only"> {label}</span>
          </Button>
        </div>
      </div>
      {error && !data ? (
        <div role="alert" className="flex items-start gap-2 rounded-xl bg-amber-50 px-3.5 py-3 text-sm text-amber-900 ring-1 ring-inset ring-amber-200">
          <ServerCrash className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>
            {isApiError(error) && error.isUnreachable
              ? `${label} cannot be reached just now, so its jobs cannot be shown. The other services are not affected. Try again in a minute.`
              : `${label}'s jobs could not be read. ${error.message}`}
            <ErrorRef error={error} />
          </span>
        </div>
      ) : !data ? (
        <SkeletonTable columns={6} rows={3} tableOnly label={`Reading ${label.toLowerCase()}'s jobs…`} />
      ) : (
        <ServiceJobsBody view={data} />
      )}
    </section>
  );
}

/** The jobs of one service as read: each job's runs, then its parked work with Resume. */
export function ServiceJobsBody({ view }: { view: JobsView }) {
  if (view.jobs.length === 0) return <p className="text-sm text-slate-600">No job of this service has run yet.</p>;
  return (
    <div className="space-y-5">
      {view.jobs.map((j) => (
        <div key={j.job} className="space-y-2">
          <h3 className="text-sm font-semibold text-slate-800">
            {jobLabel(j.job)} <span className="font-mono text-xs font-normal text-slate-500">{j.job}</span>
          </h3>
          {j.runs.length === 0 ? <p className="text-sm text-slate-600">No run yet.</p> : <RunsTable runs={j.runs} />}
          {j.runs.some((r) => r.parked.length > 0) && <ParkedList service={view.service} runs={j.runs} />}
        </div>
      ))}
    </div>
  );
}

function RunsTable({ runs }: { runs: readonly JobRunView[] }) {
  return (
    <TableScroll label="Runs" className="rounded-xl ring-1 ring-inset ring-slate-200">
      <Table density="compact" className="min-w-[760px] tabular-nums">
        <THead>
          <TH width="9rem">Run</TH>
          <TH width="7rem">Status</TH>
          <TH>Started · finished</TH>
          <TH numeric width="7rem">
            Rows
          </TH>
          <TH width="8rem">Cursors</TH>
          <TH width="11rem">Chunks</TH>
          <TH width="7rem">Behind by</TH>
        </THead>
        <TBody>
          {runs.map((r) => (
            <TR key={r.id} hover={false}>
              <TD className="font-mono text-xs">{r.runKey}</TD>
              <TD>
                <Badge tone={STATUS_TONE[r.status] ?? 'slate'}>{jobStatusLabel(r.status)}</Badge>
              </TD>
              <TD className="text-xs text-slate-600">
                {r.startedAt ? formatInstant(r.startedAt) : 'Continuous'}
                {r.finishedAt && <span> · {formatInstant(r.finishedAt)}</span>}
              </TD>
              {/* Null where the job keeps no running total (the notifications' fan-out): nothing, never 0 */}
              <TD numeric>{r.rows == null ? '' : r.rows.toLocaleString('en-IN')}</TD>
              <TD className="text-xs text-slate-600">{r.cursors > 0 ? `${r.cursorsDone} of ${r.cursors} done` : ''}</TD>
              <TD className="text-xs text-slate-600">{r.chunks.length ? r.chunks.map((c) => `${jobStatusLabel(c.status)} ${c.count.toLocaleString('en-IN')}`).join(' · ') : ''}</TD>
              <TD className={cx('text-xs', r.lagSeconds != null && r.lagSeconds > LAG_WARN_SECONDS ? 'font-semibold text-amber-800' : 'text-slate-600')}>{r.lagSeconds == null ? '' : r.lagSeconds === 0 ? 'Up to date' : lagWords(r.lagSeconds)}</TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </TableScroll>
  );
}

/** "Cursor 0", "Chunk from 1240", "Broadcast ntf-1": what a park is. */
const parkWhat = (p: ParkedView) =>
  p.resume?.kind === 'broadcast' ? `Broadcast ${p.key}` : p.resume?.kind === 'notice' ? `Customer notice ${p.key}` : p.kind === 'chunk' ? `Chunk from ${p.key}` : `Cursor ${p.key}`;

function ParkedList({ service, runs }: { service: JobService; runs: readonly JobRunView[] }) {
  const actor = useActor();
  const jobs = useJobActions();
  const resume = useAction((t: ResumeTarget) => jobs.resume(t), resumeRefusal);
  const onResume = async (run: JobRunView, p: ParkedView) => {
    if (!p.resume) return;
    const ok = await confirm({
      title: `Resume ${parkWhat(p).toLowerCase()}?`,
      message: `It failed ${countOf(p.attempts, 'time')} in a row${p.errorCode ? ` (the last ${p.errorCode})` : ''}. Resume it only once the cause is fixed: it goes back to work from where it stopped, in run ${run.runKey}.`,
      confirmLabel: 'Resume',
    });
    if (!ok) return;
    resume.mutate(p.resume, { onSuccess: () => toast.success(`${parkWhat(p)} is back at work.`) });
  };
  return (
    <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-3">
      <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-rose-900">
        <AlertTriangle className="h-4 w-4" aria-hidden /> Parked: waiting for the cause to be fixed
      </div>
      <ul className="space-y-2">
        {runs.flatMap((r) =>
          r.parked.map((p) => {
            const may = !!p.resume && actor.can(resumeRule(p.resume));
            const busy = resume.isPending && resume.variables === p.resume;
            return (
              <li key={`${r.id}:${p.kind}:${p.key}`} className="flex flex-wrap items-start justify-between gap-3 rounded-lg bg-white p-3 ring-1 ring-inset ring-rose-100">
                <div className="min-w-0 text-sm">
                  <div className="font-semibold text-slate-900">
                    {parkWhat(p)} <span className="font-normal text-slate-600">· run {r.runKey}</span>
                    {p.companyId && <span className="font-normal text-slate-600"> · book {p.companyId}</span>}
                  </div>
                  <div className="text-xs text-slate-700">
                    {countOf(p.attempts, 'failure')} in a row{p.errorCode && <> · the last <span className="font-mono">{p.errorCode}</span></>}
                    {p.parkedAt && <> · parked {formatInstant(p.parkedAt)}</>}
                  </div>
                  <div className="text-xs text-slate-500">{p.alertedAt ? `Alert sent ${formatInstant(p.alertedAt)}` : 'Alert still being sent'}</div>
                </div>
                {may ? (
                  <Button size="sm" variant="secondary" offline="pause" busy={busy} busyLabel="Resuming…" onClick={() => void onResume(r, p)}>
                    <PlayCircle className="h-3.5 w-3.5" /> Resume<span className="sr-only"> {parkWhat(p)}</span>
                  </Button>
                ) : !p.resume ? (
                  <span className="text-xs text-slate-600">Cannot be resumed from here</span>
                ) : null}
              </li>
            );
          }),
        )}
      </ul>
      {runs.some((r) => r.parkedMore) && (
        <p className="mt-2 flex items-center gap-1.5 text-xs text-rose-900">
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden /> More are parked than listed here; resume these, then read again for the rest. ({JOB_SERVICE_LABEL[service]})
        </p>
      )}
    </div>
  );
}
