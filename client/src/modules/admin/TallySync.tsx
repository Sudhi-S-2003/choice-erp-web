// A5: Rules & settings → Tally sync. The supervisor runs it, the MD views it read-only; everyone else sees only the chip.
// tally-sync-service keeps the queue and the agent on the Tally PC sends it; paired in SIMULATED mode nothing reaches
// a real Tally (the banner says so). The screen follows sync design §11: health, queue, needs a person, differences, the
// nightly check, search, and each job as plain debit and credit lines plus the exact XML.
import { AlertTriangle, CheckCircle2, ChevronDown, Download, FlaskConical, Loader2, Pause, Play, SkipForward } from 'lucide-react';
import { useId, useMemo, useState, type ReactNode } from 'react';
import type { NightlyRunView, TallyDifferenceView, TallyJobRowView } from '../../api/tallyViews';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { SearchSelect, type SelectOption } from '../../components/SearchSelect';
import { LoadFailed } from '../../components/messages';
import {
  Badge,
  Button,
  DateField,
  Disclosure,
  EmptyState,
  Modal,
  SectionTitle,
  SkeletonForm,
  SkeletonMetricGrid,
  SkeletonTable,
  Stat,
  Table,
  TableScroll,
  TBody,
  TD,
  TH,
  THead,
  TR,
  confirm,
  cx,
  type Tone,
} from '../../components/ui';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useTallyConsole, useTallyJob, useTallySearch, useTallySister } from '../../hooks/useApi';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { useTallyActions } from '../../hooks/useTallyActions';
import { formatDate, formatDateTime, formatINR } from '../../lib/format';
import { scrollIntoViewSmart } from '../../lib/scroll';
import { askNote } from '../../store/noteDialog';
import { toast } from '../../store/toast';
import type { TallyJobState } from '../../types';
import { SettingsShell } from './SettingsPage';

const STATE_TONE: Record<TallyJobState, Tone> = { QUEUED: 'blue', HELD: 'slate', SENDING: 'indigo', SYNCED: 'emerald', VERIFIED: 'teal', FAILED: 'rose', DLQ: 'rose', DRIFT: 'amber', SUPERSEDED: 'slate', RESOLVED: 'slate' };
const STATE_ORDER: { key: TallyJobState; label: string }[] = [
  { key: 'QUEUED', label: 'Queued' }, { key: 'HELD', label: 'Held' }, { key: 'SENDING', label: 'Sending' }, { key: 'SYNCED', label: 'In Tally' }, { key: 'VERIFIED', label: 'Verified' }, { key: 'FAILED', label: 'Failed' }, { key: 'DLQ', label: 'Needs a person' }, { key: 'DRIFT', label: 'Differs' }, { key: 'SUPERSEDED', label: 'Replaced' }, { key: 'RESOLVED', label: 'Resolved' },
];

/** The words of a section that opens and closes (settled differences, earlier runs, the latest in Tally). */
const SUMMARY = 'text-sm font-semibold text-slate-600';
/** A date field's label above it. */
const DATE_LABEL = 'block text-xs font-semibold text-slate-500';

/** The sync start as the business day it falls on in India (YYYY-MM-DD), for the date field; '' when not set. */
const startDay = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) : '');

const age = (ms: number | null) => {
  if (ms == null) return '—';
  const s = Math.round(ms / 1000);
  if (s < 90) return `${s} s`;
  const m = Math.round(s / 60);
  return m < 90 ? `${m} min` : `${Math.round(m / 60)} h`;
};

const Dot = ({ ok, label, warn }: { ok: boolean; label: string; warn?: boolean }) => (
  <span className="flex items-center gap-1.5 text-sm">
    <span className={cx('h-2.5 w-2.5 rounded-full', ok ? 'bg-emerald-500' : warn ? 'bg-amber-500' : 'bg-rose-500')} aria-hidden />
    <span className="text-slate-700">{label}</span>
  </span>
);

const Plain = ({ rows }: { rows: { label: string; detail: string | null; debit: number | null; credit: number | null }[] }) => (
  <TableScroll label="Tally entries">
    <Table density="compact">
      <THead>
        <TH>Line</TH>
        <TH numeric>Debit</TH>
        <TH numeric>Credit</TH>
      </THead>
      <TBody>
        {rows.map((r, i) => (
          <TR key={i} hover={false}>
            <TD>
              <div className="break-words font-medium text-slate-800">{r.label}</div>
              {r.detail && <div className="break-words text-xs text-slate-500">{r.detail}</div>}
            </TD>
            <TD numeric className="font-mono text-[13px]">
              {r.debit != null ? formatINR(r.debit) : ''}
            </TD>
            <TD numeric className="font-mono text-[13px]">
              {r.credit != null ? formatINR(r.credit) : ''}
            </TD>
          </TR>
        ))}
      </TBody>
    </Table>
  </TableScroll>
);

function JobDrawer({ id, actorId, onClose }: { id: string; actorId: string; onClose: () => void }) {
  const { data: job, error, refetch } = useTallyJob(id, actorId);
  const tally = useTallyActions();
  const [showXml, setShowXml] = useState(false);
  return (
    <Modal open title={job ? `${job.docNo} · ${job.kindLabel}` : 'Tally job'} onClose={onClose} size="lg">
      {!job && (error ? <LoadFailed error={error} onRetry={refetch} what="this Tally job" /> : <SkeletonForm fields={4} />)}
      {job && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge tone={STATE_TONE[job.state]}>{job.stateLabel}</Badge>
            <Badge>{job.action === 'CREATE' ? 'Create' : job.action === 'ALTER' ? 'Alteration' : 'Cancel'}</Badge>
            {job.voucherType && <span className="text-slate-600">{job.voucherType}</span>}
            {job.docDate && <span className="text-slate-600">{formatDate(job.docDate)}</span>}
            {job.tallyId != null && <span className="font-mono text-xs text-slate-600">Tally id {job.tallyId}</span>}
          </div>
          {job.heldReason && <p className="rounded-lg bg-slate-50 p-2 text-sm text-slate-600">{job.heldReason}</p>}
          {job.errorText && <p className="rounded-lg bg-rose-50 p-2 text-sm text-rose-700">{job.errorText}</p>}
          {job.plain.length > 0 && (
            <div>
              <SectionTitle>As debit and credit lines</SectionTitle>
              <Plain rows={job.plain} />
            </div>
          )}
          {job.dependsOn.length > 0 && (
            <div className="text-sm text-slate-600">
              Waits for: {job.dependsOn.map((d) => `${d.docNo} (${d.stateLabel})`).join(', ')}
            </div>
          )}
          <div>
            <SectionTitle>History of this document</SectionTitle>
            {job.history.length === 0 ? (
              <p className="text-sm text-slate-500">Nothing has been tried yet.</p>
            ) : (
              <ol className="space-y-1.5 text-sm">
                {job.history.map((h, i) => (
                  <li key={i} className="flex flex-wrap gap-x-2">
                    <span className="font-mono text-xs text-slate-400">{formatDateTime(h.at)}</span>
                    <span className="text-slate-700">{h.text}</span>
                    {h.byName && <span className="text-xs text-slate-400">({h.byName})</span>}
                  </li>
                ))}
              </ol>
            )}
          </div>
          {job.xml && (
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="secondary" onClick={() => setShowXml((v) => !v)}>
                  <ChevronDown className={cx('h-4 w-4 transition-transform', showXml && 'rotate-180')} /> {showXml ? 'Hide' : 'Show'} the exact XML
                </Button>
                <Button size="sm" variant="secondary" offline="pause" onClick={() => void tally.saveJobXml(job.id, actorId).catch((e: Error) => toast.error(e.message))}>
                  <Download className="h-4 w-4" /> Download XML
                </Button>
              </div>
              <p className="mt-2 text-xs text-slate-500">{job.honesty}</p>
              {showXml && <pre className="mt-2 max-h-72 overflow-auto rounded-lg bg-slate-50 p-3 text-[11px] leading-snug text-slate-700 ring-1 ring-inset ring-slate-200">{job.xml}</pre>}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

function JobTable({ rows, onOpen, empty }: { rows: TallyJobRowView[]; onOpen: (id: string) => void; empty: string }) {
  if (!rows.length) return <p className="text-sm text-slate-500">{empty}</p>;
  return (
    <ul className="divide-y divide-slate-100">
      {rows.map((j) => (
        <li key={j.id}>
          <button type="button" className="flex w-full flex-wrap items-center gap-2 py-2 text-left hover:bg-slate-50" onClick={() => onOpen(j.id)}>
            <span className="min-w-[8.5rem] whitespace-nowrap font-mono text-[13px] font-semibold text-slate-900">{j.docNo}</span>
            <span className="text-xs text-slate-500">{j.kindLabel}{j.action !== 'CREATE' ? ` · ${j.action === 'ALTER' ? 'alteration' : 'cancel'}` : ''}</span>
            {/* The whole party name at every width: it wraps onto its own line when the row is narrow */}
            {j.party && <span className="min-w-0 flex-1 basis-40 break-words text-xs text-slate-500">{j.party}</span>}
            <Badge tone={STATE_TONE[j.state]} className="ml-auto">{j.stateLabel}</Badge>
            {j.heldReason && <span className="w-full text-xs text-slate-500">{j.heldReason}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

function DifferenceCard({ d, canRun, actorId }: { d: TallyDifferenceView; canRun: boolean; actorId: string }) {
  const tally = useTallyActions();
  const resend = useAction(() => tally.resend(d.id, actorId));
  const accept = useAction((note: string) => tally.accept(d.id, note, actorId));
  const bring = useAction(() => tally.bringIn(d.id, actorId));
  const resolve = useAction((note: string) => tally.resolveDifference(d.id, note, actorId));
  const remove = useAction((note: string) => tally.removed(d.id, note, actorId));
  const open = d.open;
  // One decision at a time on a difference; the one on its way spins
  const deciding = resend.isPending || accept.isPending || bring.isPending || resolve.isPending || remove.isPending;
  const ref = d.docNo ?? d.number ?? 'The Tally entry';
  return (
    <li className="rounded-xl border border-slate-200 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={open ? 'amber' : 'slate'}>{d.kindLabel}</Badge>
        <span className="font-mono text-[13px] font-semibold">{d.docNo ?? d.number ?? 'No number in Tally'}</span>
        <span className="text-xs text-slate-600">
          {[d.voucherType, d.date && formatDate(d.date), d.party].filter(Boolean).join(' · ')}
        </span>
        {d.state === 'BRINGING_IN' && <Badge tone="amber" className="ml-auto">Bringing in, part done</Badge>}
        {!open && <Badge tone="emerald" className="ml-auto">{d.state === 'RESENT' ? 'Re-sent' : d.state === 'ACCEPTED' ? 'Accepted' : d.state === 'BROUGHT_IN' ? 'Brought in' : 'Resolved'}</Badge>}
      </div>
      {d.editNote && <p className="mt-1 text-sm text-slate-600">{d.editNote}</p>}
      {d.bringIn && (d.bringIn.done.length > 0 || d.bringIn.failedStep) && (
        <p className="mt-1 text-xs text-slate-600">
          {d.bringIn.done.length > 0 && `Done: ${d.bringIn.done.join(', ')}. `}
          {d.bringIn.failedStep && `Stopped at: ${d.bringIn.failedStep}.`}
        </p>
      )}
      <div className={cx('mt-3 grid grid-cols-1 gap-4', d.appLines ? 'md:grid-cols-2' : '')}>
        {d.appLines && (
          <div className="min-w-0">
            <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">App version{d.appTotal != null ? ` · ${formatINR(d.appTotal)}` : ''}</div>
            <Plain rows={d.appLines} />
          </div>
        )}
        <div className="min-w-0">
          <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Tally version{open ? '' : ' when found'}
            {d.tallyTotal != null && ` · ${formatINR(d.tallyTotal)}`}
          </div>
          <Plain rows={d.tallyLines} />
        </div>
      </div>
      {d.refusedReason && open && <p className="mt-2 rounded-lg bg-rose-50 p-2 text-sm text-rose-700">Not brought in: {d.refusedReason}</p>}
      {d.note && <p className="mt-2 text-sm text-slate-600">Note: {d.note}{d.settledByName ? ` (${d.settledByName})` : ''}</p>}
      {d.appEffect && <p className="mt-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-800">{d.appEffect}</p>}
      {open && canRun && (
        <div className="mt-3 flex flex-wrap gap-2">
          {d.kind !== 'DIRECT' && (
            <Button size="sm" disabled={deciding} busy={resend.isPending} busyLabel="Re-sending…" onClick={() => resend.mutate(undefined, { onSuccess: () => toast.success(`${ref}: the app’s version is back in the queue for Tally.`) })}>
              Re-send the app’s version
            </Button>
          )}
          {d.kind !== 'DIRECT' && (
            <Button
              size="sm"
              variant="secondary"
              disabled={deciding}
              busy={accept.isPending}
              busyLabel="Accepting…"
              onClick={async () => {
                const note = await askNote({ title: 'Accept Tally’s version?', message: 'The difference and your note are recorded against the document. The document itself does not change.', label: 'Why is Tally’s version accepted?', confirmLabel: 'Accept' });
                if (note) accept.mutate(note, { onSuccess: () => toast.success(`${ref}: Tally’s version accepted and recorded against the document.`) });
              }}
            >
              Accept Tally’s, with a note
            </Button>
          )}
          {d.kind === 'DIRECT' && (
            <Button
              size="sm"
              disabled={deciding}
              busy={bring.isPending}
              busyLabel="Bringing in…"
              onClick={() =>
                bring.mutate(undefined, {
                  onSuccess: (r) => (r.brought ? toast.success(`${r.docNo ?? 'The entry'} is in the app, marked as already in Tally.`) : toast.warning(r.reason ?? 'It could not be brought in.')),
                })
              }
            >
              {d.state === 'BRINGING_IN' ? 'Finish bringing it in' : 'Bring into the app'}
            </Button>
          )}
          <Button
            size="sm"
            variant="secondary"
            disabled={deciding}
            busy={resolve.isPending}
            busyLabel="Resolving…"
            onClick={async () => {
              const note = await askNote({ title: 'Resolve with a note?', message: d.kind === 'DIRECT' ? 'The entry stays in Tally and out of the app.' : 'Nothing changes on either side; the note is kept.', label: 'What was decided?', confirmLabel: 'Resolve' });
              if (note) resolve.mutate(note, { onSuccess: () => toast.success(`${ref}: resolved with your note.`) });
            }}
          >
            Resolve with a note
          </Button>
          {d.kind === 'DIRECT' && (
            <Button
              size="sm"
              variant="secondary"
              disabled={deciding}
              busy={remove.isPending}
              busyLabel="Saving…"
              onClick={async () => {
                const note = await askNote({
                  title: 'Removed in Tally?',
                  message: 'Use this once accounts has deleted the entry in Tally. It is only recorded here: nothing is deleted in Tally from the app.',
                  label: 'Who removed it, and why?',
                  confirmLabel: 'Removed',
                });
                if (note) remove.mutate(note, { onSuccess: () => toast.success(`${ref} recorded as removed in Tally.`) });
              }}
            >
              It was removed in Tally
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

function NightlyResult({ run }: { run: NightlyRunView }) {
  if (run.state === 'WAITING_FOR_TALLY')
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 p-3 text-sm text-slate-700" role="status">
        <Loader2 className="h-4 w-4 animate-spin" /> Started {formatDateTime(run.at)}: waiting for Tally’s export from the agent. The result shows here when it arrives.
      </div>
    );
  if (run.state === 'FAILED')
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-3 text-sm">
        <Badge tone="rose">Did not run</Badge> <span className="text-slate-600">{formatDateTime(run.at)}</span>
        <p className="mt-1 text-rose-800">{run.failedReason ?? 'The nightly check could not finish.'}</p>
      </div>
    );
  const c = run.compared;
  return (
    <div className="rounded-xl border border-slate-200 p-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge tone={run.clean ? 'emerald' : 'amber'}>{run.clean ? 'Clean' : 'Differences found'}</Badge>
        <span className="text-slate-600">{formatDateTime(run.at)}</span>
        <span className="text-xs text-slate-600">
          Compared {c.voucherBuckets ?? 0} type-and-date totals, {c.customers ?? 0} customers, {c.suppliers ?? 0} suppliers, {c.items ?? 0} stock items. {run.verified} verified.
        </span>
      </div>
      {run.vouchers.length > 0 && (
        <div className="mt-3">
          <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Vouchers per type and date</div>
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
                      {formatDate(r.date)}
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
          <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Customer and supplier balances</div>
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
          <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Item quantities (World Market as WM- items)</div>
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
      {!!run.unsent?.length && (
        <div className="mt-3 text-sm text-slate-600">
          <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">In the app, never sent to Tally (closed with a note)</div>
          <ul className="space-y-0.5">
            {run.unsent.map((u) => (
              <li key={u.docNo}><span className="font-mono text-xs font-semibold">{u.docNo}</span>{u.note ? `: ${u.note}` : ''}</li>
            ))}
          </ul>
        </div>
      )}
      {!run.clean && (run.vouchers.length > 0 || run.parties.length > 0 || run.items.length > 0) && (
        <button type="button" className="mt-2 min-h-[32px] text-sm font-semibold text-brand-700 hover:underline" onClick={() => scrollIntoViewSmart(document.getElementById('differences'))}>
          Go to Differences with Tally to settle them
        </button>
      )}
    </div>
  );
}

const Panel = ({ title, action, children, id }: { title: ReactNode; action?: ReactNode; children: ReactNode; id?: string }) => (
  <section id={id} className="card p-4 sm:p-5">
    <SectionTitle action={action}>{title}</SectionTitle>
    {children}
  </section>
);

export default function TallySync() {
  const actor = useActor();
  const canRun = actor.can(DESK_ACCESS.tallyRun);
  const { data, error } = useTallyConsole(actor.id);
  const { data: sister } = useTallySister(actor.id);
  const [openJob, setOpenJob] = useState<string | null>(null);
  const [q, setQ] = useState('');
  // The queue is searched once typing pauses, not on every key
  const term = useDebouncedValue(q.trim());
  const { data: found, isFetching: searching } = useTallySearch(term, actor.id);
  const [range, setRange] = useState({ from: '', to: '' });
  const [start, setStart] = useState('');
  const fieldId = useId();

  const tally = useTallyActions();
  const pause = useAction((paused: boolean) => tally.pause(paused, actor.id));
  const next = useAction(() => tally.sendNext(actor.id));
  const retry = useAction((id: string) => tally.retry(id, actor.id));
  const fix = useAction(({ id, name }: { id: string; name: string }) => tally.fix(id, name, actor.id));
  const resolveJob = useAction(({ id, note }: { id: string; note: string }) => tally.resolveJob(id, note, actor.id));
  const nightly = useAction(() => tally.nightly(actor.id));
  const syncStart = useAction((date: string) => tally.setSyncStart(date, actor.id));
  // Moving the start earlier queues every document since the new date for Tally: said and confirmed first
  const saveStart = async (current: string) => {
    if (!start) return;
    if (current && start < current) {
      const ok = await confirm({
        title: `Move the sync start back to ${formatDate(start)}?`,
        message: `Every document created from ${formatDate(start)} up to ${formatDate(current)} that is not in Tally yet is queued and sent to Tally. Moving the date forward again later does not take back what was sent.`,
        confirmLabel: 'Move the start back',
        tone: 'warning',
      });
      if (!ok) return;
    }
    syncStart.mutate(start, { onSuccess: () => toast.success('Sync start date saved: documents from that day on are queued for Tally.') });
  };
  const tender = useAction(({ mode, bankId }: { mode: 'UPI' | 'BANK' | 'CARD' | 'CHEQUE'; bankId: string | null }) => tally.setTenderBank(mode, bankId, actor.id));
  const xmlRange = useAction(() => tally.saveRangeXml(range.from, range.to, actor.id));

  const openDiffs = useMemo(() => data?.differences.filter((d) => d.open) ?? [], [data]);
  const settledDiffs = useMemo(() => data?.differences.filter((d) => !d.open) ?? [], [data]);
  // The bank picker's list, shared by every way of being paid: "Not set" first, then the active banks
  const bankOptions = useMemo<SelectOption[]>(
    () => [{ value: '', label: 'Not set (waits for a person)' }, ...(data?.banks ?? []).filter((b) => b.active).map((b) => ({ value: b.id, label: b.name }))],
    [data],
  );

  if (error && !data)
    return (
      <SettingsShell wide subtitle="The Tally queue.">
        <EmptyState icon={<AlertTriangle className="h-5 w-5" />} title={actor.can(DESK_ACCESS.tallyView) ? 'The Tally sync could not be read' : 'Only the supervisor and the MD see the Tally sync.'} hint={error.message} />
      </SettingsShell>
    );
  if (!data)
    return (
      <SettingsShell wide subtitle="The Tally queue.">
        <div className="space-y-5">
          <SkeletonMetricGrid />
          <SkeletonTable columns={6} rows={8} widths={[1.4, 2, 1.2, 1, 1, 1.2]} tableOnly label="Opening the Tally sync…" />
        </div>
      </SettingsShell>
    );

  const h = data.health;

  return (
    <SettingsShell wide subtitle={`The queue from this company's documents to its Tally (${data.tallyCompany}).`}>
      <div className="space-y-5">
        {data.banner && (
          <div className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900 ring-1 ring-inset ring-amber-200" role="note">
            <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" /> {data.banner}
          </div>
        )}
        {!canRun && <p className="text-sm text-slate-600">You are viewing this read-only. The supervisor runs the sync.</p>}

        <Panel title="Health">
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            <Badge tone="violet">{data.company}</Badge>
            <Dot ok={h.agent} label={h.agentLabel} />
            <Dot ok={h.reachable} label="Tally reachable" />
            <Dot ok={h.companyOpen} label="Company open" />
            <Dot ok={!h.paused && !h.backup} warn label={h.backup ? 'Backup window' : h.paused ? 'Paused' : 'Running'} />
          </div>
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600">
            {h.lastHelloAt && <span>Agent last seen: {formatDateTime(h.lastHelloAt)}</span>}
            <span>Last send: {h.lastSendAt ? formatDateTime(h.lastSendAt) : 'none yet'}</span>
            <span>Last read: {h.lastReadAt ? formatDateTime(h.lastReadAt) : 'none yet'}</span>
            {h.locked && <span className="text-amber-700">Tally’s books are locked up to {h.locked}</span>}
          </div>
          {h.text && <p className="mt-2 text-sm text-rose-700">{h.text}</p>}
          {sister && (
            <p className="mt-3 border-t border-slate-100 pt-2 text-sm text-slate-600">
              <Badge tone="violet">{sister.company}</Badge> {sister.reachable && sister.companyOpen ? 'Tally reachable' : 'Tally not reachable'}, {sister.pending} not yet in Tally, {sister.needsPerson} need a person. It moves only while that company is open here.
            </p>
          )}
        </Panel>

        <Panel
          title="Queue"
          action={
            canRun && (
              <span className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  busy={pause.isPending}
                  busyLabel={h.paused ? 'Resuming…' : 'Pausing…'}
                  onClick={() => pause.mutate(!h.paused, { onSuccess: () => toast.success(h.paused ? 'Tally sync resumed.' : 'Tally sync paused: nothing goes to Tally until you resume it.') })}
                >
                  {h.paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />} {h.paused ? 'Resume' : 'Pause'}
                </Button>
                <Button size="sm" busy={next.isPending} busyLabel="Sending…" onClick={() => next.mutate(undefined, { onSuccess: (r) => toast.info(r.text) })}>
                  <SkipForward className="h-4 w-4" /> Send next
                </Button>
              </span>
            )
          }
        >
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Not yet in Tally" value={data.lanes.MASTER + data.lanes.VOUCHER} sub={`${data.lanes.MASTER} masters, ${data.lanes.VOUCHER} vouchers`} />
            <Stat label="Oldest waiting" value={age(data.oldestAgeMs)} />
            <Stat label="Average delay" value={age(data.averageDelayMs)} sub="save to In Tally" />
            <Stat label="In Tally" value={`${data.inTally.sent} sent`} sub={data.inTally.direct != null ? `${data.inTally.direct} entered there` : 'synced and verified'} />
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {STATE_ORDER.map((s) => (
              <Badge key={s.key} tone={data.counts[s.key] ? STATE_TONE[s.key] : 'slate'}>
                {s.label} {data.counts[s.key]}
              </Badge>
            ))}
          </div>
          {/* No box of its own: the page is the one scroller */}
          <div className="mt-3">
            <JobTable rows={data.queue} onOpen={setOpenJob} empty="The queue is empty: every document that should be in Tally has been sent." />
          </div>
        </Panel>

        <Panel title={`Needs a person · ${data.needsPerson.length}`} id="needs-a-person">
          {data.needsPerson.length === 0 ? (
            <p className="text-sm text-slate-500">Nothing needs a person.</p>
          ) : (
            <ul className="space-y-3">
              {data.needsPerson.map((j) => (
                <li key={j.id} className="rounded-xl border border-rose-200 bg-rose-50/40 p-3">
                  <button type="button" className="flex w-full flex-wrap items-center gap-2 text-left" onClick={() => setOpenJob(j.id)}>
                    <span className="font-mono text-[13px] font-semibold">{j.docNo}</span>
                    <span className="text-xs text-slate-500">{j.kindLabel}{j.party ? ` · ${j.party}` : ''}</span>
                    <Badge tone="rose" className="ml-auto">{j.stateLabel}</Badge>
                  </button>
                  <p className="mt-1 text-sm text-slate-800">{j.errorText}</p>
                  {j.howToFix && <p className="text-sm text-slate-600">{j.howToFix}</p>}
                  {canRun && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Button
                        size="sm"
                       
                        busy={retry.isPending && retry.variables === j.id}
                        busyLabel="Retrying…"
                        onClick={() => retry.mutate(j.id, { onSuccess: () => toast.success(`${j.docNo} is back in the queue.`) })}
                      >
                        Retry
                      </Button>
                      {j.problem && (
                        <Button
                          size="sm"
                          variant="secondary"
                         
                          busy={fix.isPending && fix.variables?.id === j.id}
                          busyLabel="Fixing…"
                          onClick={async () => {
                            const name = await askNote({ title: 'Fix mapping and retry', message: j.problem!.kind === 'TENDER' ? `Which bank do ${j.problem!.name} payments go to? Banks: ${data.banks.map((b) => b.name).join(', ')}.` : `What does Tally call "${j.problem!.name}"?`, label: j.problem!.kind === 'TENDER' ? 'Bank' : 'Name in Tally', initial: j.problem!.kind === 'RENAMED' ? `${j.problem!.name} (RENAMED)` : '', confirmLabel: 'Fix and retry' });
                            if (name) fix.mutate({ id: j.id, name }, { onSuccess: (r) => toast.success(`Fixed: ${r.freed.join(', ')} back in the queue.`) });
                          }}
                        >
                          Fix mapping and retry
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="secondary"
                       
                        busy={resolveJob.isPending && resolveJob.variables?.id === j.id}
                        busyLabel="Resolving…"
                        onClick={async () => {
                          const note = await askNote({ title: `Resolve ${j.docNo} with a note?`, message: 'This job will not go to Tally. A later document in its series can then go.', label: 'What was decided?', confirmLabel: 'Resolve' });
                          if (note) resolveJob.mutate({ id: j.id, note }, { onSuccess: () => toast.success(`${j.docNo} resolved with your note; it will not go to Tally.`) });
                        }}
                      >
                        Resolve with a note
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title={`Differences with Tally · ${openDiffs.length}`} id="differences">
          {openDiffs.length === 0 && settledDiffs.length === 0 && <p className="text-sm text-slate-500">No differences found. Run the nightly check, or wait for the next read.</p>}
          <ul className="space-y-3">
            {openDiffs.map((d) => <DifferenceCard key={d.id} d={d} canRun={canRun} actorId={actor.id} />)}
          </ul>
          {settledDiffs.length > 0 && (
            <Disclosure className="mt-3" summary={`Settled · ${settledDiffs.length}`} summaryClassName={SUMMARY} panelClassName="pt-2">
              <ul className="space-y-3">
                {settledDiffs.map((d) => <DifferenceCard key={d.id} d={d} canRun={canRun} actorId={actor.id} />)}
              </ul>
            </Disclosure>
          )}
        </Panel>

        <Panel
          title="Nightly check"
          action={canRun && (
            <Button
              size="sm"
              offline="pause"
              disabled={data.nightly[0]?.state === 'WAITING_FOR_TALLY'}
              busy={nightly.isPending}
              busyLabel="Starting…"
              onClick={() =>
                nightly.mutate(undefined, {
                  onSuccess: (r) =>
                    r.state === 'WAITING_FOR_TALLY'
                      ? toast.info('Nightly check started: waiting for Tally’s export from the agent.')
                      : r.state === 'FAILED'
                        ? toast.warning('The nightly check could not start: no agent is connected.')
                        : r.clean
                          ? toast.success(`Nightly check clean: ${r.verified ?? 0} verified.`)
                          : toast.warning('Nightly check found differences: see below.'),
                })
              }
            >
              <CheckCircle2 className="h-4 w-4" /> Run nightly check
            </Button>
          )}
        >
          {data.nightly.length === 0 ? (
            <p className="text-sm text-slate-500">Not run yet.</p>
          ) : (
            <>
              <NightlyResult run={data.nightly[0]} />
              {data.nightly.length > 1 && (
                <Disclosure className="mt-3" summary={`Earlier runs · ${data.nightly.length - 1}`} summaryClassName={SUMMARY} panelClassName="pt-2">
                  <div className="space-y-3">{data.nightly.slice(1).map((r) => <NightlyResult key={r.id} run={r} />)}</div>
                </Disclosure>
              )}
            </>
          )}
        </Panel>

        <Panel title="Search">
          <SearchFilterBar search={{ value: q, onChange: setQ, placeholder: 'Document number, party or ERP reference', label: 'Search the Tally queue' }} keysName="Tally sync" />
          {term && <div className="mt-2" aria-busy={searching || undefined}><JobTable rows={found ?? []} onOpen={setOpenJob} empty={found ? 'Nothing matches.' : 'Searching…'} /></div>}
          {!q.trim() && data.recent.length > 0 && (
            <Disclosure className="mt-3" summary={`Latest in Tally · ${data.recent.length}`} summaryClassName={SUMMARY} panelClassName="pt-2">
              <JobTable rows={data.recent} onOpen={setOpenJob} empty="" />
            </Disclosure>
          )}
          <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3">
            {/* Each date is named by a label beside it, not round it: a click in its calendar must not reach the field again */}
            <div>
              <label htmlFor={`${fieldId}-from`} className={DATE_LABEL}>
                From
              </label>
              <DateField id={`${fieldId}-from`} className="mt-1" value={range.from} onChange={(from) => setRange({ ...range, from })} />
            </div>
            <div>
              <label htmlFor={`${fieldId}-to`} className={DATE_LABEL}>
                To
              </label>
              <DateField id={`${fieldId}-to`} className="mt-1" value={range.to} onChange={(to) => setRange({ ...range, to })} />
            </div>
            <Button size="sm" variant="secondary" offline="pause" disabled={!range.from || !range.to} busy={xmlRange.isPending} busyLabel="Preparing the XML…" onClick={() => xmlRange.mutate(undefined, { onSuccess: (r) => toast.success(r.count != null ? `${r.count} vouchers downloaded.` : `${r.fileName} downloaded.`) })}>
              <Download className="h-4 w-4" /> Download XML for these dates
            </Button>
          </div>
          <p className="mt-2 text-xs text-slate-500">{data.xmlHonesty}</p>
        </Panel>

        <Panel title="Names in Tally">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Voucher types</div>
              <dl className="space-y-1 text-sm">
                {Object.entries({ 'Institutional invoice': data.mapping.voucherTypes.salesInstitutional, 'Retail invoice': data.mapping.voucherTypes.salesRetail, 'Lulu invoice': data.mapping.voucherTypes.salesLulu, 'Credit note': data.mapping.voucherTypes.creditNote, 'Supplier bill': data.mapping.voucherTypes.purchase, Receipt: data.mapping.voucherTypes.receipt, Payment: data.mapping.voucherTypes.payment, Contra: data.mapping.voucherTypes.contra, 'Stock journal': data.mapping.voucherTypes.stockJournal }).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-3"><dt className="text-slate-500">{k}</dt><dd className="break-all text-right font-mono text-xs text-slate-800">{v ?? "—"}</dd></div>
                ))}
              </dl>
            </div>
            <div>
              <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">System ledgers</div>
              <dl className="space-y-1 text-sm">
                {Object.entries({ Sales: data.mapping.ledgers.sales, 'Local purchase': data.mapping.ledgers.purchaseLocal, 'Interstate purchase': data.mapping.ledgers.purchaseInterstate, CGST: data.mapping.ledgers.cgst, SGST: data.mapping.ledgers.sgst, IGST: data.mapping.ledgers.igst, 'Round-off': data.mapping.ledgers.roundOff, Discount: data.systemLedgers?.discount, Freight: data.systemLedgers?.freight, 'Office cash': data.systemLedgers?.officeCash, 'Cash to MD': data.systemLedgers?.mdCash }).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-3"><dt className="text-slate-500">{k}</dt><dd className="break-all text-right font-mono text-xs text-slate-800">{v ?? "—"}</dd></div>
                ))}
              </dl>
            </div>
          </div>
          <div className="mt-4 border-t border-slate-100 pt-3">
            <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Which bank each way of being paid goes to</div>
            <div className="grid gap-2 sm:grid-cols-2">
              {(['UPI', 'BANK', 'CARD', 'CHEQUE'] as const).map((mode) => (
                // A <div>, not a <label>, round the searchable field: a click in its open list must not reach the field again
                <div key={mode} className="flex items-center justify-between gap-2 text-sm" aria-busy={(tender.isPending && tender.variables?.mode === mode) || undefined}>
                  <span className="text-slate-600">{mode === 'BANK' ? 'Bank transfer' : mode === 'CARD' ? 'Card' : mode === 'CHEQUE' ? 'Cheque' : 'UPI'}</span>
                  <SearchSelect
                    className="w-52 max-w-full"
                    ariaLabel={`Bank for ${mode}`}
                    disabled={!canRun}
                    busy={tender.isPending}
                    value={data.mapping.tenderBanks[mode] ?? ''}
                    options={bankOptions}
                    onChange={(v) => {
                      const bankId = v || null;
                      const way = mode === 'BANK' ? 'Bank transfers' : mode === 'CARD' ? 'Card payments' : mode === 'CHEQUE' ? 'Cheques' : 'UPI payments';
                      tender.mutate(
                        { mode, bankId },
                        { onSuccess: () => toast.success(bankId ? `${way} now go to ${data.banks.find((b) => b.id === bankId)?.name ?? 'that bank'} in Tally.` : `${way} have no bank now; they wait for a person.`) },
                      );
                    }}
                  />
                </div>
              ))}
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3">
            {canRun ? (
              <>
                <div>
                  <label htmlFor={`${fieldId}-start`} className={DATE_LABEL}>
                    Sync start date
                  </label>
                  <DateField id={`${fieldId}-start`} className="mt-1" value={start || startDay(data.syncStart)} onChange={setStart} />
                </div>
                <Button size="sm" variant="secondary" disabled={!start || start === startDay(data.syncStart)} busy={syncStart.isPending} busyLabel="Saving…" onClick={() => void saveStart(startDay(data.syncStart))}>
                  Save
                </Button>
              </>
            ) : (
              <div className="text-xs font-semibold text-slate-500">
                Sync start date
                <div className="mt-1 text-sm font-medium text-slate-800">{data.syncStart ? formatDate(startDay(data.syncStart)) : 'Not set'}</div>
              </div>
            )}
            <p className="w-full text-xs text-slate-500">Only documents created on or after this date are queued, so older history and imported opening balances are not. Moving it earlier queues the documents since then.</p>
          </div>
        </Panel>
      </div>
      {openJob && <JobDrawer id={openJob} actorId={actor.id} onClose={() => setOpenJob(null)} />}
    </SettingsShell>
  );
}
