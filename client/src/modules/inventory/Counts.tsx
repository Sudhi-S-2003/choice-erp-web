// E (point 11): stock-take on the godown phone — counts due (badge on the bottom nav, like Alerts) and the
// BLIND count sheet: item, batch and expiry, never the system quantity. Variances go to the supervisor.
// The sheet has no limit: it is read a page at a time and saved in parts as it is counted (each part compared with the stock at
// that moment), then submitted without a body once every batch is counted.
import { CalendarCheck, ChevronRight, ClipboardCheck, Send } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { BackLink } from '../../components/BackLink';
import { SyncChip } from '../../components/Offline';
import { Badge, HeroStat, Button, EmptyState, NumberInput, Segmented, cx } from '../../components/ui';
import { Pagination } from '../../components/Pagination';
import { useActor } from '../../hooks/useActor';
import { useAction, useCountSheet, useMyCountsCount } from '../../hooks/useApi';
import { useCountsDuePage, useCountsOpenPage } from '../../hooks/useGodownPages';
import { useKeysetPages, useLearnNext } from '../../hooks/useKeysetPages';
import { useUnsavedGuard } from '../../hooks/useUnsavedGuard';
import { COUNT_PART_LINES, missingLinesOf, type ApiCountDue, type CountMissing, type CountPart } from '../../api/inventory';
import { newRequestId } from '../../api/receivables';
import { countOf } from '../../lib/format';
import { businessToday, daysBetween, expiryText, formatBusinessDate } from '../../lib/time';
import { MobileHeader, MobileSheet } from '../../layouts/Layouts';
import { useBillingActions } from '../../hooks/useBillingActions';
import { confirmFinal } from '../../store/confirm';
import { queued, useOutbox, useOutboxFor, useQueuedAction } from '../../store/outbox';
import { toast } from '../../store/toast';
import { countSubmitReview } from './finalReviewsStock';
import { CARDS, Facts, GodownPage, PageBar } from './GodownPage';
import { PhoneCardsSkeleton, PhoneReadProblem, PhoneSheetSkeleton, readProblem } from './PhoneSkeletons';
import { batchLabel } from '../../domain/inventory';
import type { CountSheet } from '../../domain/stocktake';

type CountSheetLine = CountSheet['lines'][number];

export default function Counts() {
  const open = useKeysetPages('open', 10);
  const due = useKeysetPages('due', 10);
  const openQ = useCountsOpenPage({ cursor: open.cursor, limit: open.pageSize });
  const dueQ = useCountsDuePage({ cursor: due.cursor, limit: due.pageSize });
  useLearnNext(open, openQ.data, !openQ.isPlaceholderData);
  useLearnNext(due, dueQ.data, !dueQ.isPlaceholderData);
  const forMe = useMyCountsCount().data;
  const problem = readProblem(dueQ) ?? readProblem(openQ);
  const counting = openQ.data?.rows ?? [];
  const waiting = dueQ.data?.rows ?? [];
  return (
    <GodownPage title="Counts due" stat={{ label: 'for you', value: forMe?.toLocaleString('en-IN') ?? '–' }}>
      {problem === 'loading' ? (
        <PhoneCardsSkeleton cards={3} label="Loading the counts due…" />
      ) : problem === 'offline' || problem === 'failed' ? (
        <PhoneReadProblem problem={problem} query={dueQ.data ? openQ : dueQ} what="the counts due" />
      ) : counting.length === 0 && waiting.length === 0 && open.page === 1 && due.page === 1 ? (
        <EmptyState icon={CalendarCheck} title="No count due" description="The supervisor schedules stock-takes. Each one shows here on the day it is due, with the person who counts it." />
      ) : (
        <>
          {(counting.length > 0 || open.page > 1) && (
            <section aria-label="Being counted" className="mb-5">
              <h2 className="mb-2 px-1 text-sm font-semibold text-slate-900">Being counted</h2>
              <ul className={CARDS}>
                {counting.map((c) => (
                  <li key={c.countId}>
                    <Link to={`/inventory/counts/${c.countId}`} className="card flex min-h-[88px] w-full items-center gap-3 p-4 text-left active:scale-[0.99]">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-sm font-bold">{c.countNo}</span>
                          <Badge tone="blue">Counting</Badge>
                        </div>
                        <div className="break-words font-semibold text-slate-900">{c.name}</div>
                        <div className="text-xs text-slate-600">
                          {c.counted.toLocaleString('en-IN')} of {countOf(c.lines, 'batch', 'batches')} counted
                        </div>
                      </div>
                      <ChevronRight className="h-5 w-5 shrink-0 text-slate-600" />
                    </Link>
                  </li>
                ))}
              </ul>
              <PageBar {...open.bar(openQ.data, openQ.isFetching && !openQ.isLoading)} noun="counts" keyboard={false} />
            </section>
          )}
          {(waiting.length > 0 || due.page > 1) && (
            <section aria-label="Due to start">
              <h2 className="mb-2 px-1 text-sm font-semibold text-slate-900">Due to start</h2>
              <ul className={CARDS}>
                {waiting.map((d) => (
                  <DueCard key={d.scheduleId} d={d} />
                ))}
              </ul>
              <PageBar {...due.bar(dueQ.data, dueQ.isFetching && !dueQ.isLoading)} noun="counts" />
            </section>
          )}
        </>
      )}
    </GodownPage>
  );
}

function DueCard({ d }: { d: ApiCountDue }) {
  const actor = useActor();
  const navigate = useNavigate();
  const desk = useBillingActions();
  const late = daysBetween(d.dueDate, businessToday());
  const start = useAction((scheduleId: string) => desk.startCount(scheduleId, actor.id));
  return (
    <li className={cx('card p-4', late > 0 && 'tint-alert')}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="break-words font-semibold text-slate-900">{d.name}</div>
          <Facts className="mt-0.5" of={[d.scope, countOf(d.batches, 'batch', 'batches', d.batchesCapped), late > 0 && `Was due ${formatBusinessDate(d.dueDate)}`]} />
        </div>
        <Badge tone={late > 0 ? 'rose' : 'amber'} className="shrink-0">{late > 0 ? `${countOf(late, 'day')} late` : 'Due today'}</Badge>
      </div>
      <Button
        size="lg"
        className="mt-3 w-full"
        // Each due count's button names its count, so a list of them is not "Start blind count" twice
        aria-label={`Start blind count: ${d.name}`}
        busy={start.isPending}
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
    </li>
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
  // Each choice of "All" or "Left" starts again at its first page
  const [round, setRound] = useState(0);
  const pages = useKeysetPages(`${show}|${round}`, 50);
  const only = show === 'LEFT' ? ('UNCOUNTED' as const) : undefined;
  const sheetQ = useCountSheet(id, { cursor: pages.cursor, limit: pages.pageSize, only });
  const { data: sheet, isPlaceholderData } = sheetQ;
  const problem = readProblem(sheetQ);
  const actor = useActor();
  const navigate = useNavigate();
  // Typed and not yet saved; saved from this screen (the sheet catches up on its next read)
  const [typed, setTyped] = useState<Typed>({});
  const [saved, setSaved] = useState<Typed>({});
  const [missing, setMissing] = useState<CountMissing | null>(null);
  const submitRef = useRef<HTMLButtonElement>(null);

  // "Left to count" keeps a page's batches on screen while they are counted (each one saved leaves the list on the server), and the
  // cursor that page was read with, so Next goes on from there
  const at = `${round}|${pages.cursor ?? ''}|${pages.pageSize}`;
  const [left, setLeft] = useState<{ at: string; lines: CountSheetLine[]; nextCursor: string | null } | null>(null);
  useEffect(() => {
    if (show === 'LEFT' && sheet && !isPlaceholderData && !sheetQ.isFetching && left?.at !== at) setLeft({ at, lines: sheet.lines, nextCursor: sheet.nextCursor });
  }, [show, at, sheet, isPlaceholderData, sheetQ.isFetching, left?.at]);
  const turning = show === 'LEFT' ? left?.at !== at : isPlaceholderData;
  const nextCursor = show === 'LEFT' ? (left?.nextCursor ?? null) : (sheet?.nextCursor ?? null);
  const lines = useMemo(() => (show === 'LEFT' ? (left?.lines ?? []) : (sheet?.lines ?? [])), [show, left, sheet]);
  const answer = useMemo(() => (sheet ? { rows: lines, nextCursor, total: show === 'ALL' ? sheet.total : null, capped: sheet.capped } : undefined), [sheet, lines, nextCursor, show]);
  useLearnNext(pages, answer, !turning);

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

  const submit = useQueuedAction((_: void) => queued('submitCount', [id!, actor.id], `Submit count ${sheet?.countNo ?? ''}`, [`count:${id}`]));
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
    else if (nextCursor && !turning) turnTo(pages.page + 1);
    else submitRef.current?.focus();
  };

  if (!sheet) {
    return (
      <>
        <MobileHeader
          subtitle={<BackLink to="/inventory/counts">Counts</BackLink>}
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
        subtitle={<BackLink to="/inventory/counts">Counts · {sheet.countNo}</BackLink>}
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
                        <Badge>{expiryText(l.expiryDate)}</Badge>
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
        {lines.length > 0 && <Pagination {...pages.bar(answer, sheetQ.isFetching)} onPageChange={turnTo} pageSizeOptions={SHEET_PAGE_SIZES} noun="batches" />}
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
