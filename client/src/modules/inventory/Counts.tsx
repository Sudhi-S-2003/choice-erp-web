// E (point 11): stock-take on the godown phone — counts due (badge on the bottom nav, like Alerts) and the
// BLIND count sheet: item, batch and expiry, never the system quantity. Variances go to the supervisor.
// The sheet has no limit: it is read a page at a time and saved in parts as it is counted (each part compared with the stock at
// that moment), then submitted without a body once every batch is counted.
import { ArrowLeft, CalendarCheck, ChevronRight, ClipboardCheck, Send } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { SyncChip } from '../../components/Offline';
import { Badge, HeroStat, Button, EmptyState, NumberInput, Segmented, cx } from '../../components/ui';
import { Pagination } from '../../components/Pagination';
import { useActor } from '../../hooks/useActor';
import { useAction, useCountSheet, useGodownCounts } from '../../hooks/useApi';
import { usePager, usePageState } from '../../hooks/usePager';
import { useUnsavedGuard } from '../../hooks/useUnsavedGuard';
import { COUNT_PART_LINES, missingLinesOf, type CountMissing, type CountPart } from '../../api/inventory';
import { newRequestId } from '../../api/receivables';
import { countOf } from '../../lib/format';
import { formatBusinessDate, formatExpiry } from '../../lib/time';
import { MobileHeader, MobileSheet } from '../../layouts/Layouts';
import { useBillingActions } from '../../hooks/useBillingActions';
import { confirmFinal } from '../../store/confirm';
import { queued, useOutbox, useOutboxFor, useQueuedAction } from '../../store/outbox';
import { toast } from '../../store/toast';
import { countSubmitReview } from './finalReviewsStock';
import { PhoneCardsSkeleton, PhoneReadProblem, PhoneSheetSkeleton, WaitingForConnection, readProblem } from './PhoneSkeletons';
import { batchLabel } from '../../domain/inventory';
import type { CountSheet } from '../../domain/stocktake';

type CountSheetLine = CountSheet['lines'][number];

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
          <HeroStat label="for you" value={data ? forMe : '–'} />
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
                          {c.counted.toLocaleString('en-IN')} of {countOf(c.lines, 'batch', 'batches')} counted · {c.assignedTo === actor.id ? 'yours' : `counted by ${c.assigneeName}`}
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
                        Due {formatBusinessDate(d.dueDate)} · {countOf(d.batches, 'batch', 'batches', d.batchesCapped)} · {mine ? 'yours' : `for ${d.assigneeName}`}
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

/** The lines of one save: typed numbers the unit allows, by batch. */
type Typed = Record<string, string>;

/** A typed quantity as the service takes it; null when it is blank, and why not when it is not a quantity of that unit. */
export function countedOf(text: string | undefined, precision: number): { qty: number | null; problem: string | null } {
  const t = text?.trim() ?? '';
  if (t === '') return { qty: null, problem: null };
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0) return { qty: null, problem: 'Type 0 or more' };
  if (Math.abs(n * 10 ** precision - Math.round(n * 10 ** precision)) > 1e-6) return { qty: null, problem: precision === 0 ? 'Whole numbers only' : `At most ${precision} decimals` };
  return { qty: n, problem: null };
}

/** What is typed goes to the server once typing pauses this long. */
const SAVE_AFTER_MS = 1500;
const SHEET_PAGE_SIZES = [25, 50, 100] as const;

export function CountSheetPage() {
  const { id } = useParams();
  const [show, setShow] = useState<'ALL' | 'LEFT'>('ALL');
  const [round, setRound] = useState(0);
  const pages = usePageState(show, 50);
  const only = show === 'LEFT' ? ('UNCOUNTED' as const) : undefined;
  const sheetQ = useCountSheet(id, { page: only ? 1 : pages.page, limit: pages.pageSize, only });
  const { data: sheet, isPlaceholderData } = sheetQ;
  const problem = readProblem(sheetQ);
  const actor = useActor();
  const navigate = useNavigate();
  // Typed and not yet saved; saved from this screen (the sheet catches up on its next read)
  const [typed, setTyped] = useState<Typed>({});
  const [saved, setSaved] = useState<Typed>({});
  const [missing, setMissing] = useState<CountMissing | null>(null);
  const submitRef = useRef<HTMLButtonElement>(null);

  // "Left to count" keeps its batches on screen while they are counted; the next ones come when asked for
  const [left, setLeft] = useState<{ round: number; lines: CountSheetLine[] } | null>(null);
  useEffect(() => {
    if (show !== 'LEFT') setLeft(null);
    else if (sheet && !isPlaceholderData && left?.round !== round && !sheetQ.isFetching) setLeft({ round, lines: sheet.lines });
  }, [show, round, sheet, isPlaceholderData, sheetQ.isFetching, left?.round]);
  const lines = useMemo(() => (show === 'LEFT' ? (left?.lines ?? []) : (sheet?.lines ?? [])), [show, left, sheet]);

  // D (offline mode): each part waits in the outbox without a connection (starting a count needs one)
  const queuedParts = useOutbox((s) => s.items).filter((i) => i.op === 'saveCountLines' && i.refs.includes(`count:${id}`));
  const onPhone = useMemo(() => {
    const m: Typed = {};
    for (const i of queuedParts) for (const l of (i.args[1] as CountPart).countedLines) m[l.batchId] = String(l.countedQty);
    return m;
    // The parts are compared by their ids: the filtered array is new on each render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queuedParts.map((i) => i.id).join(',')]);
  const waiting = useOutboxFor(id ? `count:${id}` : null, 'submitCount');
  const shown = (l: CountSheetLine) => typed[l.id] ?? onPhone[l.id] ?? saved[l.id] ?? (l.countedQty == null ? '' : String(l.countedQty));

  const precision = useMemo(() => new Map(lines.map((l) => [l.id, l.precision])), [lines]);
  const good = Object.entries(typed).flatMap(([batchId, text]) => {
    const { qty } = countedOf(text, precision.get(batchId) ?? 3);
    return qty === null ? [] : [{ batchId, countedQty: qty }];
  });
  // The same lines sent again keep their key: a part whose answer was lost is not saved twice
  const lastPart = useRef<CountPart | null>(null);
  const save = useQueuedAction((part: CountPart) => queued('saveCountLines', [id!, part, actor.id], `Count ${sheet?.countNo ?? ''}: ${countOf(part.countedLines.length, 'batch', 'batches')}`, [`count:${id}`]));
  const flush = useCallback(() => {
    if (!good.length || save.isPending) return;
    const countedLines = good.slice(0, COUNT_PART_LINES);
    const last = lastPart.current;
    const part: CountPart = last && JSON.stringify(last.countedLines) === JSON.stringify(countedLines) ? last : { sourceRequestId: newRequestId('cl'), countedLines };
    lastPart.current = part;
    const done = () => {
      lastPart.current = null;
      setSaved((s) => ({ ...s, ...Object.fromEntries(countedLines.map((l) => [l.batchId, String(l.countedQty)])) }));
      // A number changed again meanwhile stays typed, for the next part
      setTyped((t) => Object.fromEntries(Object.entries(t).filter(([b, text]) => !countedLines.some((l) => l.batchId === b && l.countedQty === Number(text)))));
      setMissing(null);
    };
    save.mutate(part, { onSuccess: done, onQueued: done });
  }, [good, save]);
  const flushRef = useRef(flush);
  flushRef.current = flush;
  const typedStamp = JSON.stringify(typed);
  useEffect(() => {
    if (typedStamp === '{}') return;
    const t = setTimeout(() => flushRef.current(), SAVE_AFTER_MS);
    return () => clearTimeout(t);
  }, [typedStamp, save.isPending]);
  const unsaved = Object.values(typed).some((t) => t.trim() !== '');
  useUnsavedGuard(unsaved, 'the last numbers you typed');

  const submit = useQueuedAction((_: void) => queued('submitCount', [id!, null, actor.id], `Submit count ${sheet?.countNo ?? ''}`, [`count:${id}`]));
  const turnTo = (p: number) => {
    flush();
    pages.setPage(p);
  };
  // Enter goes to the next batch, after the last one to the next page, and on the last page to Submit
  const nextField = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const fields = [...document.querySelectorAll<HTMLInputElement>('[data-count-field]')];
    const next = fields[fields.indexOf(e.currentTarget) + 1];
    if (next) next.focus();
    else if (show === 'ALL' && sheet && pages.page * pages.pageSize < sheet.total) turnTo(pages.page + 1);
    else submitRef.current?.focus();
  };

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
  const leftToCount = Math.max(0, sheet.lineCount - sheet.countedLines);
  const canSubmit = mine && !unsaved && !save.isPending && !(queuedParts.length === 0 && leftToCount > 0);
  // D2-50: the same checks as the button, then the review (a blind count: no system quantity in it). An outbox write: the
  // screen's own button shows it sending
  const submitCount = async () => {
    if (!canSubmit) return;
    if (!(await confirmFinal(countSubmitReview({ countNo: sheet.countNo, godown: sheet.godown, lineCount: sheet.lineCount })))) return;
    submit.mutate(undefined, {
      // Kept on the phone: the outbox says it is saved and will sync; sent: the thank-you below
      onQueued: () => navigate('/inventory/counts'),
      onSuccess: (c) => {
        // Neutral on purpose: the counter learns nothing about the system quantity.
        toast.success(`${c.countNo} submitted. Thank you.`);
        navigate('/inventory/counts');
      },
      onError: (e) => setMissing(missingLinesOf(e)),
    });
  };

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
          <HeroStat label="counted" value={<>{sheet.countedLines.toLocaleString('en-IN')}/{sheet.lineCount.toLocaleString('en-IN')}</>} tabular />
        }
      />
      <MobileSheet wide>
        <div className="card mb-3 p-4 text-sm text-slate-600">
          <b>Blind count</b> · {sheet.scope}. Count what is physically on the rack for each batch — reserved and damaged stock still on the shelf included. The system quantity is not shown. Each number is saved as you type.
          {!mine && <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">This count is {sheet.assigneeName}'s.</p>}
        </div>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <Segmented<'ALL' | 'LEFT'>
            ariaLabel="Which batches"
            value={show}
            onChange={(v) => {
              flush();
              setShow(v);
              setRound((n) => n + 1);
            }}
            options={[
              { value: 'ALL', label: 'All batches' },
              { value: 'LEFT', label: `Left to count${leftToCount ? ` · ${leftToCount.toLocaleString('en-IN')}` : ''}` },
            ]}
          />
          <p role="status" className="text-xs text-slate-600">
            {save.isPending ? 'Saving…' : unsaved ? 'Not saved yet' : queuedParts.length ? '' : 'Everything typed is saved'}
          </p>
        </div>
        {queuedParts.length > 0 && (
          <div className="card mb-3 space-y-1 p-4 text-sm text-slate-700">
            <SyncChip refKey={`count:${sheet.id}`} op="saveCountLines" />
            <p>{countOf(queuedParts.length, 'part')} of this count saved on this phone. Each is compared with the stock at the moment it syncs, so sync before these batches are sold or moved.</p>
          </div>
        )}
        {missing && (
          <div role="alert" className="mb-3 rounded-2xl bg-rose-50 p-4 text-sm text-rose-800 ring-1 ring-inset ring-rose-200">
            <p className="font-semibold">{countOf(missing.missing, 'batch', 'batches')} not counted yet.</p>
            <ul className="mt-1 list-disc pl-5">
              {missing.missingLines.slice(0, 10).map((l) => (
                <li key={l.batchId}>
                  {l.itemName} · {batchLabel(l)}
                </li>
              ))}
            </ul>
            {missing.missing > Math.min(10, missing.missingLines.length) && <p className="mt-1">and {(missing.missing - Math.min(10, missing.missingLines.length)).toLocaleString('en-IN')} more.</p>}
            <Button
              className="mt-2"
              variant="secondary"
              onClick={() => {
                setShow('LEFT');
                setRound((n) => n + 1);
              }}
            >
              Show what is left
            </Button>
          </div>
        )}
        {lines.length === 0 ? (
          show === 'LEFT' && !sheetQ.isFetching ? (
            <EmptyState icon={ClipboardCheck} title="Every batch is counted" description="Submit the count below." />
          ) : (
            <PhoneSheetSkeleton lines={4} label="Loading the batches…" />
          )
        ) : (
          <ul className="space-y-3" aria-busy={sheetQ.isFetching || undefined}>
            {lines.map((l) => {
              const value = shown(l);
              const wrong = countedOf(typed[l.id], l.precision).problem;
              return (
                <li key={l.id} className={cx('rounded-2xl border bg-white p-4 shadow-card', wrong ? 'border-rose-300' : value !== '' ? 'border-emerald-300' : 'border-slate-200')}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h4 className="text-base font-bold text-slate-900">{l.itemName}</h4>
                      <div className="text-xs text-slate-600">
                        {l.lineNo.toLocaleString('en-IN')} · SKU {l.sku}
                        {l.binCode ? ` · bin ${l.binCode}` : ''}
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1.5 text-xs">
                        <Badge>Batch {batchLabel(l)}</Badge>
                        <Badge>Exp {formatExpiry(l.expiryDate)}</Badge>
                      </div>
                    </div>
                    <label className="w-32 shrink-0">
                      <span className="label">Counted ({l.uom})</span>
                      <NumberInput
                        large
                        data-count-field
                        inputMode="decimal"
                        enterKeyHint="next"
                        min={0}
                        step={l.precision === 0 ? 1 : 1 / 10 ** l.precision}
                        disabled={!mine}
                        className="text-right text-lg font-bold"
                        value={value}
                        onChange={(e) => setTyped((c) => ({ ...c, [l.id]: e.target.value }))}
                        onKeyDown={nextField}
                        aria-label={`${l.itemName} ${batchLabel(l)} counted`}
                        aria-invalid={wrong ? true : undefined}
                      />
                      {wrong && <span className="mt-1 block text-xs text-rose-700">{wrong}</span>}
                    </label>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {show === 'LEFT' ? (
          left && lines.length > 0 && leftToCount > 0 && (
            <Button
              variant="secondary"
              size="lg"
              className="mt-3 w-full"
              busy={sheetQ.isFetching}
              busyLabel="Looking…"
              onClick={() => {
                flush();
                void sheetQ.refetch().then(() => setRound((n) => n + 1));
              }}
            >
              Show the next batches
            </Button>
          )
        ) : (
          <Pagination page={pages.page} pageSize={pages.pageSize} total={sheet.total} more={sheet.capped} onPageChange={turnTo} onPageSizeChange={pages.setPageSize} pageSizeOptions={SHEET_PAGE_SIZES} noun="batches" loading={sheetQ.isFetching} />
        )}
      </MobileSheet>
      <div data-action-bar className="fixed inset-x-0 bottom-[calc(60px+env(safe-area-inset-bottom,0px))] z-20 border-t border-slate-200/80 bg-white/90 p-3 backdrop-blur">
        <div className="mx-auto max-w-3xl">
          <Button
            ref={submitRef}
            size="xl"
            className="w-full"
            // Parts still on the phone go first: whether the sheet is whole is the service's to say then
            disabled={!canSubmit}
            busy={submit.isPending}
            busyLabel="Submitting…"
            onClick={() => void submitCount()}
          >
            <Send className="h-5 w-5" /> Submit count
          </Button>
          {leftToCount > 0 && <p className="mt-1 text-center text-xs text-slate-600">{`${countOf(leftToCount, 'batch', 'batches')} left to count.`}</p>}
        </div>
      </div>
    </div>
  );
}
