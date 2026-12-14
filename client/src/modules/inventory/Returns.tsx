// A4: returned goods on the godown phone. A credit note with goods opens an inspection here: the godown records what actually came back
// per line. Good goes back to stock in the chosen batch, damaged to quarantine, not received is flagged to billing and the supervisor.
// Stock moves only at this sign-off (the customer's credit does not wait for it). It can wait offline like any godown work.
// 0.2.0 step 2a-2: the waiting returns and the signed-off history each page by cursor (useServerList; the waiting list's keys ?waiting.cursor=).
import { CheckCircle2, ChevronRight, PackageOpen, Undo2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { SyncChip } from '../../components/Offline';
import { DocNo } from '../../components/DocNo';
import { namedDoc, numberOr } from '../../lib/docNo';
import { Badge, HeroStat, Button, DateField, EmptyState, NumberInput, cx } from '../../components/ui';
import { PageLoadingIndicator } from '../../components/LoadingStates';
import { Pagination } from '../../components/Pagination';
import { DESK_BY_NAME } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useGodowns, useReturnInspection } from '../../hooks/useApi';
import { useReturnPage } from '../../hooks/usePagedLists';
import { useServerList } from '../../hooks/useServerList';
import { round3 } from '../../lib/calc';
import { countText, formatQty } from '../../lib/format';
import { businessToday, formatExpiry, formatInstant } from '../../lib/time';
import { DateRangeField, isRangeSet } from '../../components/DateRangeField';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { range } from '../../hooks/useListFilters';
import { MobileHeader, MobileSheet } from '../../layouts/Layouts';
import type { ReturnView } from '../../domain/creditNotes';
import { confirmFinal } from '../../store/confirm';
import { queued, useOutboxFor, useQueuedAction } from '../../store/outbox';
import { toast } from '../../store/toast';
import { returnSignOffReview } from './finalReviewsStock';
import { PhoneCardsSkeleton, PhoneReadProblem, PhoneSheetSkeleton, readProblem } from './PhoneSkeletons';
import { batchLabel } from '../../domain/inventory';

export default function Returns() {
  const navigate = useNavigate();
  // Waiting, and signed off (the history): each a page at a time from the server by cursor, newest first (the route takes the
  // order only); the waiting list keeps its own keys in the address (?waiting.cursor=, ?waiting.size=)
  const waitingList = useServerList({ filters: {}, sorts: ['createdAt'] as const, sort: { by: 'createdAt', order: 'desc' }, prefix: 'waiting', defaultSize: 10 });
  const queue = useReturnPage({ ...waitingList.query, status: 'AWAITING_INSPECTION' });
  const waiting = queue.data?.rows ?? [];
  const toCheckCount = waitingList.count(queue.data);
  const toCheck = toCheckCount.total ?? waiting.length;
  // The whole waiting list on this one page: the history's bar may take the [ ] keys
  const waitingWhole = !waitingList.cursor && !queue.data?.nextCursor;
  // The history between two business days (the day the credit note sent the goods back), asked of the server
  // In the address (27 Nov 2026: lost on refresh and Back before), with its cursor and size
  const f = useServerList({ filters: { credited: range('creditedFrom', 'creditedTo') }, sorts: ['createdAt'] as const, sort: { by: 'createdAt', order: 'desc' }, defaultSize: 10 });
  const credited = f.values.credited;
  const dated = isRangeSet(credited);
  const history = useReturnPage({ ...f.query, status: 'INSPECTED', from: credited.from, to: credited.to });
  const done = history.data?.rows ?? [];
  const doneCount = f.count(history.data);
  const historyRefreshing = history.isFetching && !history.isLoading;
  const queueProblem = readProblem(queue);
  const historyProblem = readProblem(history);
  return (
    <>
      <MobileHeader
        subtitle="Godown · returns"
        title="Returned goods"
        right={
          <HeroStat label="to check" value={queue.isLoading ? '–' : countText(toCheck, toCheckCount.capped)} />
        }
      />
      <MobileSheet wide>
        {queueProblem === 'loading' ? (
          <PhoneCardsSkeleton cards={3} label="Loading returns to check…" />
        ) : queueProblem === 'offline' || queueProblem === 'failed' ? (
          <PhoneReadProblem problem={queueProblem} query={queue} what="the returns to check" />
        ) : toCheck === 0 ? (
          <EmptyState
            icon={PackageOpen}
            title="Nothing to check"
            description="When billing issues a credit note with goods coming back, it appears here for you to count what actually arrived."
          />
        ) : (
          <div className="relative">
          <ul className="space-y-3">
            {waiting.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => navigate(`/inventory/returns/${r.id}`)} className="card tint-trip flex min-h-[96px] w-full items-center gap-3 p-4 text-left transition active:scale-[0.99]">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold"><DocNo no={r.cnNo} /></div>
                    <div className="mt-0.5 break-words font-semibold leading-snug text-slate-900">{r.customer.name}</div>
                    <div className="text-xs text-slate-600">
                      {r.invoiceNo ? `Invoice ${r.invoiceNo} · ` : ''}
                      {r.reasonLabel} · {formatInstant(r.createdAt)}
                    </div>
                    <div className="mt-1 text-xs text-slate-600">{r.lines.map((l) => `${formatQty(l.returnedQty, l.item.uomPrecision)} ${l.item.primaryUom} ${l.item.name}`).join(' · ')}</div>
                  </div>
                  <ChevronRight className="h-5 w-5 shrink-0 text-slate-600" />
                </button>
              </li>
            ))}
          </ul>
          {/* The signed-off bar below takes the [ ] keys only when this list fits on one page */}
          <Pagination {...waitingList.bar(queue.data, queue.isFetching)} noun="returns waiting" />
          </div>
        )}
        {history.isLoading ? (
          <section className="mt-5">
            <h2 className="mb-2 px-1 text-sm font-semibold text-slate-700">Signed off</h2>
            <PhoneCardsSkeleton cards={2} label="Loading signed-off returns…" />
          </section>
        ) : (done.length > 0 || dated) && (
          <section className="mt-5">
            <h2 className="mb-2 flex items-center gap-2 px-1 text-sm font-semibold text-slate-700">
              Signed off <Badge tone="emerald">{countText(doneCount.total ?? done.length, doneCount.capped)}</Badge>
            </h2>
            <DateRangeField label="Credited" placeholder="Credited any day" value={credited} onChange={(r) => f.set('credited', r)} max={businessToday()} large className="mb-3" />
            {dated && done.length === 0 && (
              <div className="card">
                <FilteredEmpty compact filtered noun="signed-off returns" onClear={f.clear} empty={{ title: 'No return was signed off.' }} />
              </div>
            )}
            <div className="relative">
            <PageLoadingIndicator active={historyRefreshing} />
            <ul className="space-y-2">
              {done.map((r) => (
                <li key={r.id} className="card px-4 py-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold"><DocNo no={r.cnNo} /></span>
                    {r.notReceivedQty > 0 ? <Badge tone="rose">{r.notReceivedQty} not received</Badge> : <Badge tone="emerald">All back</Badge>}
                  </div>
                  <div className="break-words text-slate-700">{r.customer.name}</div>
                  <div className="text-xs text-slate-600">
                    {r.inspectedByName} · {formatInstant(r.inspectedAt!)}
                  </div>
                </li>
              ))}
            </ul>
            <Pagination {...f.bar(history.data, historyRefreshing)} noun="inspected returns" keyboard={waitingWhole} />
            </div>
          </section>
        )}
        {(historyProblem === 'offline' || historyProblem === 'failed') && (
          <PhoneReadProblem className="mt-5" problem={historyProblem} query={history} what="the signed-off returns" />
        )}
      </MobileSheet>
    </>
  );
}

interface LineCheck {
  good: string;
  damaged: string;
  missing: string;
  godownId: string;
  batchId: string;
  newBatch: string;
  expiry: string;
  note: string;
}

const NEW_BATCH = 'NEW';

export function InspectReturn() {
  const { id } = useParams();
  const returnQ = useReturnInspection(id);
  const { data: r } = returnQ;
  const problem = readProblem(returnQ);
  const { data: godowns = [] } = useGodowns();
  const actor = useActor();
  // Signing off is the godown's own duty, checked by name (returns.service.ts:117-120): the supervisor's `*` and the MD
  // see the return read-only instead of a form the service would refuse
  const canInspect = actor.heldByName(DESK_BY_NAME.returnInspect);
  const navigate = useNavigate();
  const [checks, setChecks] = useState<Record<string, LineCheck>>({});
  useEffect(() => {
    if (r && r.status === 'AWAITING_INSPECTION')
      setChecks((cs) =>
        Object.keys(cs).length
          ? cs
          : Object.fromEntries(
              r.lines.map((l) => {
                const godownId = l.godownId ?? godowns[0]?.id ?? '';
                const batch = l.batchId ?? l.batches.find((b) => b.godownId === godownId)?.id ?? NEW_BATCH;
                return [l.id, { good: String(l.returnedQty), damaged: '0', missing: '0', godownId, batchId: batch, newBatch: '', expiry: '', note: '' }];
              }),
            ),
      );
  }, [r, godowns]);

  const waiting = useOutboxFor(id ? `return:${id}` : null, 'inspectReturn');
  const inspect = useQueuedAction(() =>
    queued(
      'inspectReturn',
      [
        id!,
        {
          lines: r!.lines.map((l) => {
            const c = checks[l.id];
            const isNew = c.batchId === NEW_BATCH;
            return { lineId: l.id, goodQty: Number(c.good) || 0, damagedQty: Number(c.damaged) || 0, notReceivedQty: Number(c.missing) || 0, godownId: c.godownId, batchId: isNew ? undefined : c.batchId, batchNumber: isNew ? c.newBatch : undefined, expiryDate: isNew && c.expiry ? c.expiry : undefined, note: c.note };
          }),
        },
        actor.id,
      ],
      `Sign off the return on ${namedDoc('credit note', r?.cnNo)}`,
      [`return:${id}`],
    ),
  );

  if (!r) {
    return (
      <>
        <MobileHeader subtitle="Godown · returned goods" title="Return" />
        <MobileSheet wide>
          {problem === 'loading' ? (
            <PhoneSheetSkeleton lines={2} label="Loading the return…" />
          ) : problem === 'offline' || problem === 'failed' ? (
            <PhoneReadProblem problem={problem} query={returnQ} what="this return" />
          ) : (
            <EmptyState
              icon={PackageOpen}
              title="Return not found"
              description="It may already be signed off on another phone. Go back to the returns list to see what is still waiting."
              actionLabel="Back to returns"
              onAction={() => navigate('/inventory/returns')}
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
          <p className="font-semibold"><DocNo no={r.cnNo} /></p>
          <SyncChip refKey={`return:${r.id}`} op="inspectReturn" />
          <p className="text-sm text-slate-600">Sign-off saved on this phone. Stock moves when it syncs.</p>
          <Link to="/inventory/returns" className="inline-flex min-h-[48px] items-center font-semibold text-brand-700">
            Back to returns
          </Link>
        </div>
      </div>
    );
  }

  const done = r.status === 'INSPECTED';
  const patch = (lineId: string, p: Partial<LineCheck>) => setChecks((cs) => ({ ...cs, [lineId]: { ...cs[lineId], ...p } }));
  const lineError = (l: ReturnView['lines'][number]) => {
    const c = checks[l.id];
    if (!c) return 'Loading';
    const [g, d, m] = [Number(c.good) || 0, Number(c.damaged) || 0, Number(c.missing) || 0];
    if (g < 0 || d < 0 || m < 0) return 'Quantities cannot be negative.';
    if (round3(g + d + m) !== l.returnedQty) return `Good + damaged + not received must add up to ${l.returnedQty}.`;
    if (g + d > 0 && !c.godownId) return 'Choose the godown.';
    if (g + d > 0 && c.batchId === NEW_BATCH && (!c.newBatch.trim() || !c.expiry)) return 'Enter the new batch number and expiry.';
    return null;
  };
  const ready = canInspect && !done && r.lines.every((l) => !lineError(l));
  const total = (key: 'good' | 'damaged' | 'missing') => round3(r.lines.reduce((s, l) => s + (Number(checks[l.id]?.[key]) || 0), 0));
  // D2-50: every line checked first, then the review (the credit note in Tally is altered with what came back). An outbox
  // write: the screen's own button shows it sending
  const signOff = async () => {
    if (!ready) return;
    const review = returnSignOffReview(
      { cnNo: r.cnNo, customer: r.customer.name },
      r.lines.map((l) => {
        const c = checks[l.id];
        return { name: l.item.name, precision: l.item.uomPrecision, uom: l.item.primaryUom, good: Number(c.good) || 0, damaged: Number(c.damaged) || 0, missing: Number(c.missing) || 0, godown: godowns.find((g) => g.id === c.godownId)?.name ?? '' };
      }),
    );
    if (!(await confirmFinal(review))) return;
    inspect.mutate(undefined, {
      // Kept on the phone: the outbox says it is saved and will sync; sent: the message below
      onQueued: () => navigate('/inventory/returns'),
      onSuccess: (done_) => {
        if (done_.notReceivedQty > 0) toast.warning(`${numberOr(done_.cnNo, 'The return')} signed off. ${done_.notReceivedQty} not received: flagged to billing and the supervisor.`);
        else toast.success(`${numberOr(done_.cnNo, 'The return')} signed off; stock updated.`);
        navigate('/inventory/returns');
      },
    });
  };

  return (
    <>
      <MobileHeader subtitle={`Godown · returned goods`} title={numberOr(r.cnNo, 'Return')} />
      <MobileSheet wide>
        <div className="space-y-4">
          <section className="card p-4 text-sm">
            <div className="font-semibold text-slate-900">{r.customer.name}</div>
            <div className="text-xs text-slate-600">
              {r.invoiceNo ? `Invoice ${r.invoiceNo} · ` : 'On account · '}
              {r.reasonLabel}
            </div>
            {r.noteText && <div className="mt-1 text-xs italic text-slate-600">“{r.noteText}”</div>}
          </section>

          {done ? (
            <section className="card p-4">
              <p className="flex items-center gap-2 font-semibold text-emerald-700">
                <CheckCircle2 className="h-5 w-5" /> Signed off by {r.inspectedByName}
              </p>
              <ul className="mt-2 space-y-1 text-sm text-slate-700">
                {r.lines.map((l) => (
                  <li key={l.id}>
                    {l.item.name}: {l.goodQty} good, {l.damagedQty} damaged, {l.notReceivedQty} not received{l.batchNumber ? ` · ${batchLabel({ batchNumber: l.batchNumber, lot: l.lot })}` : ''}
                  </li>
                ))}
              </ul>
            </section>
          ) : !canInspect ? (
            <section className="card p-4">
              <p className="text-sm font-semibold text-slate-900">Waiting for the godown to inspect</p>
              <ul className="mt-2 space-y-1 text-sm text-slate-700">
                {r.lines.map((l) => (
                  <li key={l.id}>
                    {formatQty(l.returnedQty, l.item.uomPrecision)} {l.item.primaryUom} {l.item.name}
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-slate-600">View only: the godown counts what came back and signs the return off.</p>
            </section>
          ) : (
            r.lines.map((l) => {
              const c = checks[l.id];
              if (!c) return null;
              const err = lineError(l);
              const wmOnly = l.item.wmLink === 'WM_ONLY';
              const usable = godowns.filter((g) => g.active !== false && (!wmOnly || g.tallyPosting === 'WM_ITEMS'));
              const batches = l.batches.filter((b) => b.godownId === c.godownId);
              const needsPlace = (Number(c.good) || 0) + (Number(c.damaged) || 0) > 0;
              return (
                <section key={l.id} className={cx('card space-y-3 p-4', err ? 'ring-1 ring-amber-300' : 'ring-1 ring-emerald-300')}>
                  <div>
                    <div className="font-semibold text-slate-900">{l.item.name}</div>
                    <div className="text-xs text-slate-600">
                      On the credit note: <b>{formatQty(l.returnedQty, l.item.uomPrecision)} {l.item.primaryUom}</b>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        ['good', 'Good', 'border-emerald-300'],
                        ['damaged', 'Damaged', 'border-rose-300'],
                        ['missing', 'Not received', 'border-amber-300'],
                      ] as const
                    ).map(([key, label, tone]) => (
                      <label key={key} className="block min-w-0">
                        <span className="label whitespace-normal leading-tight">{label}</span>
                        <NumberInput large inputMode="decimal" min={0} step={10 ** -l.item.uomPrecision} className={cx('text-right font-bold', tone)} value={c[key]} onChange={(e) => patch(l.id, { [key]: e.target.value })} />
                      </label>
                    ))}
                  </div>
                  {needsPlace && (
                    <>
                      {usable.length > 1 && (
                        <div>
                          <span className="label">Godown</span>
                          <div className="grid grid-cols-2 gap-2">
                            {usable.map((g) => (
                              <button
                                key={g.id}
                                type="button"
                                aria-pressed={c.godownId === g.id}
                                onClick={() => patch(l.id, { godownId: g.id, batchId: l.batches.find((b) => b.godownId === g.id)?.id ?? NEW_BATCH })}
                                className={cx('min-h-[48px] rounded-lg border text-sm font-semibold', c.godownId === g.id ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-slate-200 text-slate-600')}
                              >
                                {g.name}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      <div>
                        <span className="label">Batch it goes back to</span>
                        <div className="space-y-2">
                          {batches.map((b) => (
                            <label key={b.id} className={cx('flex min-h-[48px] cursor-pointer items-center gap-3 rounded-lg border px-3 py-2', c.batchId === b.id ? 'border-blue-500 bg-blue-50' : 'border-slate-200')}>
                              <input type="radio" className="h-4 w-4" name={`batch-${l.id}`} checked={c.batchId === b.id} onChange={() => patch(l.id, { batchId: b.id })} />
                              <span className="font-mono text-sm font-semibold">{batchLabel(b)}</span>
                              <span className="text-xs text-slate-600">Exp {formatExpiry(b.expiryDate)}</span>
                            </label>
                          ))}
                          <label className={cx('flex min-h-[48px] cursor-pointer items-center gap-3 rounded-lg border px-3 py-2', c.batchId === NEW_BATCH ? 'border-blue-500 bg-blue-50' : 'border-slate-200')}>
                            <input type="radio" className="h-4 w-4" name={`batch-${l.id}`} checked={c.batchId === NEW_BATCH} onChange={() => patch(l.id, { batchId: NEW_BATCH })} />
                            <span className="text-sm font-semibold">New batch</span>
                          </label>
                          {c.batchId === NEW_BATCH && (
                            <div className="grid grid-cols-2 gap-2">
                              <input className="input-lg" placeholder="Batch number" aria-label="New batch number" value={c.newBatch} maxLength={60} onChange={(e) => patch(l.id, { newBatch: e.target.value })} />
                              <DateField large ariaLabel="New batch expiry" value={c.expiry} onChange={(expiry) => patch(l.id, { expiry })} />
                            </div>
                          )}
                        </div>
                      </div>
                    </>
                  )}
                  <input className="input-lg" placeholder="Note (optional)" aria-label="Note" value={c.note} onChange={(e) => patch(l.id, { note: e.target.value })} />
                  {err && <p className="text-xs text-amber-700">{err}</p>}
                </section>
              );
            })
          )}

          {!done && canInspect && (
            <div data-action-bar className="sticky bottom-[calc(72px+env(safe-area-inset-bottom,0px))] space-y-2 rounded-2xl bg-white p-3 shadow-lift ring-1 ring-slate-200">
              <p className="text-center text-xs text-slate-600">
                Good {total('good')} to stock · Damaged {total('damaged')} to quarantine · Not received {total('missing')}
              </p>
              <Button
                size="xl"
                className="w-full"
                disabled={!ready}
                busy={inspect.isPending}
                busyLabel="Signing off…"
                onClick={() => void signOff()}
              >
                <Undo2 className="h-5 w-5" /> Sign off the return
              </Button>
            </div>
          )}
        </div>
      </MobileSheet>
    </>
  );
}
