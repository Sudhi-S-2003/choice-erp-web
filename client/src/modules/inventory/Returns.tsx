// A4: returned goods on the godown phone. A credit note with goods opens an inspection here: the godown records what actually came back
// per line. Good goes back to stock in the chosen batch, damaged to quarantine, not received is flagged to billing and the supervisor.
// Stock moves only at this sign-off (the customer's credit does not wait for it). It can wait offline like any godown work.
// Two lists, one at a time, each a page by cursor: what is to check, and what is signed off (`?show=done`).
import { CheckCircle2, ChevronRight, PackageOpen, Undo2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { BackLink } from '../../components/BackLink';
import { SyncChip } from '../../components/Offline';
import { DocNo } from '../../components/DocNo';
import { namedDoc, numberOr } from '../../lib/docNo';
import { Badge, Button, DateField, EmptyState, NumberInput, cx } from '../../components/ui';
import { PageLoadingIndicator } from '../../components/LoadingStates';
import { DESK_BY_NAME } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useGodowns, useReturnInspection } from '../../hooks/useApi';
import { useOpenGodown } from '../../hooks/useOpenGodown';
import { useReturnCount, useReturnPage } from '../../hooks/usePagedLists';
import { useLeaveEmptyPage, useServerList } from '../../hooks/useServerList';
import { round3 } from '../../lib/calc';
import { formatQty } from '../../lib/format';
import { businessToday, expiryText, formatInstant } from '../../lib/time';
import { DateRangeField, isRangeSet } from '../../components/DateRangeField';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { oneOf, range } from '../../hooks/useListFilters';
import { shortGodown } from '../../lib/godown';
import { ToggleChip } from '../../components/ToggleChip';
import { MobileHeader, MobileSheet } from '../../layouts/Layouts';
import type { ReturnView } from '../../domain/creditNotes';
import { confirmFinal } from '../../store/confirm';
import { queued, useOutboxFor, useQueuedAction } from '../../store/outbox';
import { toast } from '../../store/toast';
import { returnSignOffReview } from './finalReviewsStock';
import { CARDS, Facts, GodownPage, ListTabs, PageBar } from './GodownPage';
import { PhoneCardsSkeleton, PhoneReadProblem, PhoneSheetSkeleton, readProblem } from './PhoneSkeletons';
import { batchLabel } from '../../domain/inventory';
import { goesBackTo, takesBack } from '../../domain/worldMarket';

export default function Returns() {
  // Waiting, and signed off: one list at a time, a page by cursor, newest first (the route takes the order only). The day a credit note
  // sent the goods back narrows the signed-off ones
  const f = useServerList({ filters: { show: oneOf(['done'] as const), credited: range('creditedFrom', 'creditedTo') }, sorts: ['createdAt'] as const, sort: { by: 'createdAt', order: 'desc' }, defaultSize: 10 });
  const signedOff = f.values.show === 'done';
  const credited = f.values.credited;
  const dated = signedOff && isRangeSet(credited);
  const toCheck = useReturnCount('AWAITING_INSPECTION').data;
  const listQ = useReturnPage(signedOff ? { ...f.query, status: 'INSPECTED', from: credited.from, to: credited.to } : { ...f.query, status: 'AWAITING_INSPECTION' });
  const rows = listQ.data?.rows ?? [];
  useLeaveEmptyPage(!!listQ.data && !listQ.isPlaceholderData && rows.length === 0, f.page, f.back);
  const refreshing = listQ.isFetching && !listQ.isLoading;
  const problem = readProblem(listQ);
  return (
    <GodownPage title="Returned goods">
      <ListTabs<'' | 'done'>
        label="Returns shown"
        value={f.values.show}
        onChange={(v) => f.set('show', v)}
        tabs={[
          { value: '', label: 'To check', count: toCheck ? toCheck.toLocaleString('en-IN') : null },
          { value: 'done', label: 'Signed off' },
        ]}
        help={signedOff ? 'Returns already counted and signed off, newest first.' : 'Count what came back, then sign off. Only then does stock change.'}
      />
      {signedOff && <DateRangeField label="Credited" placeholder="Credited any day" value={credited} onChange={(r) => f.set('credited', r)} max={businessToday()} large className="mb-3" />}
      {problem === 'loading' ? (
        <PhoneCardsSkeleton cards={3} label="Loading returns…" />
      ) : problem === 'offline' || problem === 'failed' ? (
        <PhoneReadProblem problem={problem} query={listQ} what="the returns" />
      ) : rows.length === 0 ? (
        <div className="card">
          <FilteredEmpty
            compact
            filtered={dated}
            noun="signed-off returns"
            onClear={() => f.set('credited', { from: '', to: '' })}
            empty={
              signedOff
                ? { icon: PackageOpen, title: 'No return is signed off yet' }
                : { icon: PackageOpen, title: 'Nothing to check', description: 'When billing credits goods coming back, they show here for you to count.' }
            }
          />
        </div>
      ) : (
        <div className="relative">
          <PageLoadingIndicator active={refreshing} />
          <ul className={CARDS}>{rows.map((r) => (signedOff ? <SignedOffCard key={r.id} r={r} /> : <ToCheckCard key={r.id} r={r} />))}</ul>
          <PageBar {...f.bar(listQ.data, refreshing)} noun="returns" />
        </div>
      )}
    </GodownPage>
  );
}

function ToCheckCard({ r }: { r: ReturnView }) {
  return (
    <li>
      <Link to={`/inventory/returns/${r.id}`} className="card tint-trip flex min-h-[96px] w-full items-center gap-3 p-4 text-left transition active:scale-[0.99]">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-bold">
            <DocNo no={r.cnNo} />
          </div>
          <div className="mt-0.5 break-words font-semibold leading-snug text-slate-900">{r.customer.name}</div>
          <Facts className="mt-0.5" of={[r.invoiceNo && `Invoice ${r.invoiceNo}`, r.reasonLabel, formatInstant(r.createdAt)]} />
          <ul className="mt-2 space-y-0.5 text-sm text-slate-700">
            {r.lines.map((l) => (
              <li key={l.id} className="flex justify-between gap-3">
                <span className="min-w-0 break-words">{l.item.name}</span>
                <span className="shrink-0 font-semibold tabular-nums">
                  {formatQty(l.returnedQty, l.item.uomPrecision)} {l.item.primaryUom}
                </span>
              </li>
            ))}
          </ul>
        </div>
        <ChevronRight className="h-5 w-5 shrink-0 text-slate-600" aria-hidden />
      </Link>
    </li>
  );
}

function SignedOffCard({ r }: { r: ReturnView }) {
  return (
    <li className="card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-bold">
          <DocNo no={r.cnNo} />
        </span>
        {r.notReceivedQty > 0 ? <Badge tone="rose">{r.notReceivedQty} not received</Badge> : <Badge tone="emerald">All back</Badge>}
      </div>
      <div className="mt-0.5 break-words font-semibold leading-snug text-slate-900">{r.customer.name}</div>
      <Facts className="mt-0.5" of={[r.inspectedByName && `Checked by ${r.inspectedByName}`, r.inspectedAt && formatInstant(r.inspectedAt)]} />
    </li>
  );
}

interface LineCheck {
  good: string;
  damaged: string;
  missing: string;
  /** The godown it goes back into; null when none this person works in keeps the item. */
  godownId: string | null;
  batchId: string;
  newBatch: string;
  expiry: string;
  note: string;
}

const NEW_BATCH = 'NEW';

/** The batch chosen first at a godown: the one the goods were sold from, else its first, else a new one. */
const firstBatch = (l: ReturnView['lines'][number], godownId: string | null) => {
  const there = l.batches.filter((b) => b.godownId === godownId);
  return (there.find((b) => b.id === l.batchId) ?? there[0])?.id ?? NEW_BATCH;
};

export function InspectReturn() {
  const { id } = useParams();
  const returnQ = useReturnInspection(id);
  const { data: r } = returnQ;
  const problem = readProblem(returnQ);
  // Goods go into the godown open now. A line that belongs elsewhere may go into another one this person works in: the whole
  // return is signed off at once, and an item World Market alone keeps can only go there
  const { godown, choices } = useOpenGodown();
  const { data: allGodowns } = useGodowns();
  const theirs = useMemo(() => (allGodowns ?? []).filter((g) => choices.some((c) => c.id === g.id)), [allGodowns, choices]);
  const actor = useActor();
  // Signing off is the godown's own duty, checked by name (returns.service.ts:117-120): the supervisor's `*` and the MD
  // see the return read-only instead of a form the service would refuse
  const canInspect = actor.heldByName(DESK_BY_NAME.returnInspect);
  const navigate = useNavigate();
  const [checks, setChecks] = useState<Record<string, LineCheck>>({});
  // Filled in once for this return in this godown: a fresh read keeps what is typed, another godown starts again
  const filledFor = useRef('');
  useEffect(() => {
    if (!r || r.status !== 'AWAITING_INSPECTION' || !godown || theirs.length === 0 || filledFor.current === `${r.id}:${godown.id}`) return;
    filledFor.current = `${r.id}:${godown.id}`;
    setChecks(
      Object.fromEntries(
        r.lines.map((l) => {
          const godownId = goesBackTo(l.item, godown, theirs)?.id ?? null;
          return [l.id, { good: String(l.returnedQty), damaged: '0', missing: '0', godownId, batchId: firstBatch(l, godownId), newBatch: '', expiry: '', note: '' }];
        }),
      ),
    );
  }, [r, godown, theirs]);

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
            return { lineId: l.id, goodQty: Number(c.good) || 0, damagedQty: Number(c.damaged) || 0, notReceivedQty: Number(c.missing) || 0, godownId: c.godownId ?? undefined, batchId: isNew ? undefined : c.batchId, batchNumber: isNew ? c.newBatch : undefined, expiryDate: isNew && c.expiry ? c.expiry : undefined, note: c.note };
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
        <MobileHeader subtitle={<BackLink to="/inventory/returns">Returned goods</BackLink>} title="Return" />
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
    if (g + d > 0 && !c.godownId) return 'Only World Market keeps this item. Someone who works there has to take it back.';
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
        return { name: l.item.name, precision: l.item.uomPrecision, uom: l.item.primaryUom, good: Number(c.good) || 0, damaged: Number(c.damaged) || 0, missing: Number(c.missing) || 0, godown: theirs.find((g) => g.id === c.godownId)?.name ?? '' };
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
      <MobileHeader subtitle={<BackLink to="/inventory/returns">Returned goods</BackLink>} title={numberOr(r.cnNo, 'Return')} />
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
              const batches = l.batches.filter((b) => b.godownId === c.godownId);
              const leftFrom = l.godownId && l.godownId !== godown?.id ? allGodowns?.find((g) => g.id === l.godownId) : undefined;
              const places = theirs.filter((g) => takesBack(l.item, g));
              const goesTo = theirs.find((g) => g.id === c.godownId);
              const needsPlace = (Number(c.good) || 0) + (Number(c.damaged) || 0) > 0;
              return (
                <section key={l.id} className={cx('card space-y-3 p-4', err ? 'ring-1 ring-amber-300' : 'ring-1 ring-emerald-300')}>
                  <div>
                    <div className="font-semibold text-slate-900">{l.item.name}</div>
                    <div className="text-xs text-slate-600">
                      On the credit note: <b>{formatQty(l.returnedQty, l.item.uomPrecision)} {l.item.primaryUom}</b>
                    </div>
                    {(leftFrom || goesTo?.id !== godown?.id) && goesTo && (
                      <div className="text-xs text-amber-800">
                        {leftFrom?.id === goesTo.id
                          ? `It was sold from ${shortGodown(goesTo.name)} and goes back there.`
                          : `${leftFrom ? `It was sold from ${shortGodown(leftFrom.name)}. ` : ''}What you count goes into ${shortGodown(goesTo.name)}.`}
                      </div>
                    )}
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
                  {needsPlace && c.godownId && (
                    <>
                      {leftFrom && places.length > 1 && (
                        <div role="group" aria-label={`Godown for ${l.item.name}`}>
                          <span className="label">Goes into</span>
                          <div className="flex flex-wrap gap-2">
                            {places.map((g) => (
                              <ToggleChip key={g.id} on={g.id === c.godownId} onClick={() => patch(l.id, { godownId: g.id, batchId: firstBatch(l, g.id) })}>
                                {shortGodown(g.name)}
                              </ToggleChip>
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
                              <span className="text-xs text-slate-600">{expiryText(b.expiryDate)}</span>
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
