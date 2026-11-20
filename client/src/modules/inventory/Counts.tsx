// E (point 11): stock-take on the godown phone — counts due (badge on the bottom nav, like Alerts) and the
// BLIND count sheet: item, batch and expiry, never the system quantity. Variances go to the supervisor.
import { ArrowLeft, CalendarCheck, ChevronRight, ClipboardCheck, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { SyncChip } from '../../components/Offline';
import { Badge, Button, EmptyState, NumberInput, cx } from '../../components/ui';
import { Pagination } from '../../components/Pagination';
import { useActor } from '../../hooks/useActor';
import { useAction, useCountSheet, useGodownCounts } from '../../hooks/useApi';
import { usePager } from '../../hooks/usePager';
import { countOf, formatDate, formatExpiry } from '../../lib/format';
import { MobileHeader, MobileSheet } from '../../layouts/Layouts';
import { useBillingActions } from '../../hooks/useBillingActions';
import { queued, useOutboxFor, useQueuedAction } from '../../store/outbox';
import { toast } from '../../store/toast';
import { PhoneCardsSkeleton, PhoneReadProblem, PhoneSheetSkeleton, WaitingForConnection, readProblem } from './PhoneSkeletons';

type CountsDue = NonNullable<ReturnType<typeof useGodownCounts>['data']>;
/** One card on the list: a count already being counted, or a schedule due to start. */
type CountRow = { kind: 'open'; c: CountsDue['open'][number] } | { kind: 'due'; d: CountsDue['due'][number] };

export default function Counts() {
  const countsQ = useGodownCounts();
  const { data, isLoading, refetch, isFetching } = countsQ;
  const actor = useActor();
  const navigate = useNavigate();
  const desk = useBillingActions();
  const start = useAction((scheduleId: string) => desk.startCount(scheduleId, actor.id));
  // Counts in progress first, then the ones due; "for you" counts every row, the page only splits the long list
  const rows: CountRow[] = data ? [...data.open.map((c) => ({ kind: 'open' as const, c })), ...data.due.map((d) => ({ kind: 'due' as const, d }))] : [];
  const pager = usePager(rows, '', 10);
  const forMe = data ? [...data.due, ...data.open].filter((c) => c.assignedTo === actor.id).length : 0;
  return (
    <>
      <MobileHeader
        subtitle="Godown · stock-take"
        title="Counts due"
        right={
          <div className="rounded-2xl bg-white/15 px-3 py-2 text-right backdrop-blur">
            <div className="font-display text-2xl font-semibold leading-none">{data ? forMe : '–'}</div>
            <div className="text-[11px] uppercase tracking-wider text-white/70">for you</div>
          </div>
        }
      />
      <MobileSheet wide>
        {isLoading ? (
          <PhoneCardsSkeleton cards={3} label="Loading the counts due…" />
        ) : readProblem(countsQ) === 'offline' ? (
          <WaitingForConnection what="the counts due" />
        ) : !data ? (
          <EmptyState
            icon={CalendarCheck}
            title="Counts could not be loaded"
            description="The list of counts did not arrive. Check the connection, then try again."
            action={
              <Button size="lg" variant="secondary" busy={isFetching} busyLabel="Trying again…" onClick={() => void refetch()}>
                Try again
              </Button>
            }
          />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={CalendarCheck}
            title="No count due"
            description="The supervisor schedules stock-takes. Each one shows here on the day it is due, with the person who counts it."
          />
        ) : (
          <div className="relative">
          <ul className="space-y-3">
            {pager.rows.map((row) => {
              if (row.kind === 'open') {
                const c = row.c;
                return (
                  <li key={c.countId}>
                    <button type="button" onClick={() => navigate(`/inventory/counts/${c.countId}`)} className="card flex min-h-[88px] w-full items-center gap-3 p-4 text-left active:scale-[0.99]">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-sm font-bold">{c.countNo}</span>
                          <Badge tone="blue">Counting</Badge>
                        </div>
                        <div className="font-semibold text-slate-900">{c.name}</div>
                        <div className="text-xs text-slate-600">
                          {c.counted}/{countOf(c.lines, 'batch', 'batches')} · {c.assignedTo === actor.id ? 'yours' : `counted by ${c.assigneeName}`}
                        </div>
                      </div>
                      <ChevronRight className="h-5 w-5 text-slate-600" />
                    </button>
                  </li>
                );
              }
              const d = row.d;
              const mine = d.assignedTo === actor.id;
              return (
                <li key={d.scheduleId} className={cx('card tint-alert p-4', !mine && '[&>*]:opacity-70')}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900">{d.name}</div>
                      <div className="text-xs text-slate-600">{d.scope}</div>
                      <div className="mt-0.5 text-xs text-slate-600">
                        Due {formatDate(d.dueDate)} · {countOf(d.batches, 'batch', 'batches')} · {mine ? 'yours' : `for ${d.assigneeName}`}
                      </div>
                    </div>
                    <Badge tone="amber">Due</Badge>
                  </div>
                  {mine && (
                    <Button
                      size="lg"
                      className="mt-3 w-full"
                      // Each due count's button names its count, so a list of them is not "Start blind count" twice
                      aria-label={`Start blind count: ${d.name}`}
                      busy={start.isPending && start.variables === d.scheduleId}
                      busyLabel="Starting…"
                      onClick={() =>
                        start.mutate(d.scheduleId, {
                          onSuccess: (c) => {
                            toast.success(`${c.countNo} started. Count what is on the rack for each batch.`);
                            navigate(`/inventory/counts/${c.id}`);
                          },
                        })
                      }
                    >
                      <ClipboardCheck className="h-5 w-5" /> Start blind count
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
          <Pagination {...pager.bar} noun="counts" />
          </div>
        )}
      </MobileSheet>
    </>
  );
}

export function CountSheetPage() {
  const { id } = useParams();
  const sheetQ = useCountSheet(id);
  const { data: sheet } = sheetQ;
  const problem = readProblem(sheetQ);
  const actor = useActor();
  const navigate = useNavigate();
  const [counts, setCounts] = useState<Record<string, string>>({});
  useEffect(() => {
    if (sheet) setCounts((c) => (Object.keys(c).length ? c : Object.fromEntries(sheet.lines.map((l) => [l.id, l.countedQty == null ? '' : String(l.countedQty)]))));
  }, [sheet]);
  // D (offline mode): the count waits in the outbox without a connection (starting a count needs one).
  const waiting = useOutboxFor(id ? `count:${id}` : null, 'submitCount');
  const submit = useQueuedAction(() =>
    queued('submitCount', [id!, { lines: sheet!.lines.map((l) => ({ lineId: l.id, countedQty: Number(counts[l.id]) })) }, actor.id], `Submit count ${sheet?.countNo ?? ''}`, [`count:${id}`]),
  );
  if (!sheet) {
    return (
      <>
        <MobileHeader
          subtitle={
            <Link to="/inventory/counts" className="inline-flex items-center gap-1 normal-case tracking-normal text-white/80 hover:text-white">
              <ArrowLeft className="h-3.5 w-3.5" /> Counts
            </Link>
          }
          title="Count sheet"
        />
        <MobileSheet wide>
          {problem === 'loading' ? (
            <PhoneSheetSkeleton lines={4} label="Loading the count sheet…" />
          ) : problem === 'offline' || problem === 'failed' ? (
            <PhoneReadProblem problem={problem} query={sheetQ} what="the count sheet" />
          ) : (
            <EmptyState
              icon={CalendarCheck}
              title="Count not found"
              description="This count may have been cancelled or finished by the supervisor. Go back to the counts due to see what is open."
              actionLabel="Back to counts"
              onAction={() => navigate('/inventory/counts')}
            />
          )}
        </MobileSheet>
      </>
    );
  }
  if (waiting) {
    return (
      <div className="mx-auto mt-10 max-w-md px-3">
        <div className="card space-y-2 p-6 text-center">
          <p className="font-semibold">{sheet.countNo}</p>
          <SyncChip refKey={`count:${sheet.id}`} op="submitCount" />
          <p className="text-sm text-slate-600">Count saved on this phone. It is submitted when it syncs.</p>
          <Link to="/inventory/counts" className="inline-flex min-h-[48px] items-center font-semibold text-brand-700">
            Back to counts
          </Link>
        </div>
      </div>
    );
  }
  const mine = sheet.assignedTo === actor.id;
  const filled = sheet.lines.filter((l) => counts[l.id] !== '' && counts[l.id] != null && Number(counts[l.id]) >= 0).length;

  if (sheet.status !== 'OPEN') {
    return (
      <div className="mx-auto mt-10 max-w-md px-3">
        <div className="card p-6 text-center">
          <p className="mb-2 font-semibold">{sheet.countNo} is submitted.</p>
          <p className="text-sm text-slate-600">Any variance is with the supervisor for approval.</p>
          <Link to="/inventory/counts" className="mt-4 inline-flex min-h-[48px] items-center font-semibold text-brand-700">
            Back to counts
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="pb-28">
      <MobileHeader
        subtitle={
          <Link to="/inventory/counts" className="inline-flex items-center gap-1 normal-case tracking-normal text-white/80 hover:text-white">
            <ArrowLeft className="h-3.5 w-3.5" /> Counts · {sheet.countNo}
          </Link>
        }
        title={sheet.name}
        right={
          <div className="rounded-2xl bg-white/15 px-3 py-2 text-right backdrop-blur">
            <div className="font-display text-2xl font-semibold leading-none">
              {filled}/{sheet.lines.length}
            </div>
            <div className="text-[11px] uppercase tracking-wider text-white/70">counted</div>
          </div>
        }
      />
      <MobileSheet wide>
        <div className="card mb-3 p-4 text-sm text-slate-600">
          <b>Blind count</b> · {sheet.scope}. Count what is physically on the rack for each batch — reserved and damaged stock still on the shelf included. The system quantity is not shown.
          {!mine && <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">This count is {sheet.assigneeName}'s.</p>}
        </div>
        <ul className="space-y-3">
          {sheet.lines.map((l) => (
            <li key={l.id} className={cx('rounded-2xl border bg-white p-4 shadow-card', counts[l.id] !== '' && counts[l.id] != null ? 'border-emerald-300' : 'border-slate-200')}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h4 className="text-base font-bold text-slate-900">{l.itemName}</h4>
                  <div className="text-xs text-slate-600">SKU {l.sku}</div>
                  <div className="mt-1 flex flex-wrap gap-1.5 text-xs">
                    <Badge>Batch {l.batchNumber}</Badge>
                    <Badge>Exp {formatExpiry(l.expiryDate)}</Badge>
                  </div>
                </div>
                <label className="w-32 shrink-0">
                  <span className="label">Counted ({l.uom})</span>
                  <NumberInput
                    large
                    inputMode="decimal"
                    min={0}
                    className="text-right text-lg font-bold"
                    value={counts[l.id] ?? ''}
                    onChange={(e) => setCounts((c) => ({ ...c, [l.id]: e.target.value }))}
                    aria-label={`${l.itemName} ${l.batchNumber} counted`}
                  />
                </label>
              </div>
            </li>
          ))}
        </ul>
      </MobileSheet>
      <div data-action-bar className="fixed inset-x-0 bottom-[calc(60px+env(safe-area-inset-bottom,0px))] z-20 border-t border-slate-200/80 bg-white/90 p-3 backdrop-blur">
        <div className="mx-auto max-w-3xl">
          <Button
            size="xl"
            className="w-full"
            disabled={!mine || filled < sheet.lines.length}
            busy={submit.isPending}
            busyLabel="Submitting…"
            onClick={() =>
              submit.mutate(undefined, {
                // Kept on the phone: the outbox says it is saved and will sync; sent: the thank-you below
                onQueued: () => navigate('/inventory/counts'),
                onSuccess: (c) => {
                  // Neutral on purpose: the counter learns nothing about the system quantity.
                  toast.success(`${c.countNo} submitted. Thank you.`);
                  navigate('/inventory/counts');
                },
              })
            }
          >
            <Send className="h-5 w-5" /> Submit count
          </Button>
          {filled < sheet.lines.length && <p className="mt-1 text-center text-xs text-slate-600">Count every batch to submit.</p>}
        </div>
      </div>
    </div>
  );
}
