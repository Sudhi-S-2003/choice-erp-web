// A4: the godown raises stock adjustments, write-offs and releases from quarantine on its phone. Each is a numbered document with a reason
// and waits for the supervisor; nothing moves until it is approved. Picking shortages and approved counts make their own documents, listed
// below too. The godown never sees cost: the service leaves it off this list.
import { Eraser, PackageCheck, Scale, Send } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Badge, Button, NumberInput, TextArea, cx, type Tone } from '../../components/ui';
import { PageLoadingIndicator } from '../../components/LoadingStates';
import { DESK_BY_NAME } from '../../auth/deskAccess';
import { useServerList } from '../../hooks/useServerList';
import { useActor } from '../../hooks/useActor';
import { useGodowns } from '../../hooks/useApi';
import { useGodownStockDocPage, useItemBatchesEverywhere } from '../../hooks/useGodownPages';
import { ItemSearchField } from '../../components/ItemSearchField';
import { round3 } from '../../lib/calc';
import { formatQty, countText } from '../../lib/format';
import { businessToday, expiryText, formatInstant } from '../../lib/time';
import { DateRangeField } from '../../components/DateRangeField';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { oneOf, range } from '../../hooks/useListFilters';
import { shortGodown } from '../../lib/godown';
import { REASONS_FOR, STOCK_DOC_REASON_LABEL } from '../../domain/stockDocs';
import type { ItemView } from '../../domain/views';
import { confirmFinal } from '../../store/confirm';
import { queued, useOutbox, useQueuedAction } from '../../store/outbox';
import { stockDocReview } from './finalReviewsStock';
import { toast } from '../../store/toast';
import type { ItemBatch, StockDocKind, StockDocReason, StockDocStatus } from '../../types';
import { SyncChip } from '../../components/Offline';
import { Select } from '../../components/Select';
import { TallyChip } from '../../components/TallyChip';
import { ANY_IN_TALLY, TALLY_OPTIONS, TALLY_STANDINGS, type TallyStanding } from '../../components/tallyFilter';
import { Facts, GodownPage, PageBar, WorkPane } from './GodownPage';
import { PhoneCardsSkeleton, PhoneReadProblem, readProblem } from './PhoneSkeletons';
import { batchLabel } from '../../domain/inventory';
import { DocNo } from '../../components/DocNo';
import { numberOr } from '../../lib/docNo';

const NO_BATCHES: ItemBatch[] = [];
const STATUS_TONE: Record<StockDocStatus, Tone> = { AWAITING_APPROVAL: 'amber', POSTED: 'emerald', REJECTED: 'rose' };
const HELP: Record<StockDocKind, string> = {
  ADJUSTMENT: 'The rack and the books differ. The supervisor approves it before physical stock changes.',
  WRITE_OFF: 'Clear quarantined stock that will never be sold. Physical and quarantined both fall once the supervisor approves.',
  RELEASE: 'Stock quarantined by mistake goes back on sale once the supervisor approves.',
};

export default function StockDocs() {
  const actor = useActor();
  // Raising is the godown's own act, held by name (stock-docs.service.ts raise): the supervisor's `*` and the MD see the list only
  const canRaise = actor.heldByName(DESK_BY_NAME.stockDocRaise);
  const { data: godowns = [] } = useGodowns();
  // The documents, newest first, a page at a time from the server (10 a page), with the server's count of every one
  // Made between two business days, asked of the server
  // In the address (27 Nov 2026: lost on refresh and Back before)
  // 0.2.0 step 2a-2: by cursor (useServerList), the cursor and size in the address with the days
  const f = useServerList({ filters: { made: range('madeFrom', 'madeTo'), tally: oneOf(TALLY_STANDINGS) }, sorts: ['createdAt'] as const, sort: { by: 'createdAt', order: 'desc' }, defaultSize: 10 });
  const made = f.values.made;
  const docsQ = useGodownStockDocPage({ ...f.query, actorId: actor.id, tally: f.values.tally, from: made.from, to: made.to });
  const docsCount = f.count(docsQ.data);
  const docs = docsQ.data?.rows ?? [];
  const docsProblem = readProblem(docsQ);
  const [kind, setKind] = useState<StockDocKind>('WRITE_OFF');
  // The product is searched on the server as you type, and only its batches are read, in every godown (29 Nov 2026: every
  // item and every batch of the book were read before)
  const [item, setItem] = useState<ItemView | null>(null);
  const [batchId, setBatchId] = useState<string | null>(null);
  const [direction, setDirection] = useState<1 | -1>(-1);
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState<StockDocReason | null>(null);
  const [note, setNote] = useState('');

  const fromQuarantine = kind !== 'ADJUSTMENT';
  const batchesQ = useItemBatchesEverywhere(item?.id, canRaise);
  const batches = batchesQ.data ?? NO_BATCHES;
  // The service has no "quarantined only" filter on batches: the chosen product's own (at most 100) are narrowed here
  const quarantined = useMemo(() => batches.filter((b) => b.qtyQuarantinedDamaged > 0), [batches]);
  const batch = (fromQuarantine ? quarantined : batches).find((b) => b.id === batchId) ?? null;
  // An adjustment starts on the product's first batch to expire (the server's order), as the form always did
  useEffect(() => {
    if (!fromQuarantine && item && batchId === null && batches.length > 0) setBatchId(batches[0].id);
  }, [fromQuarantine, item, batchId, batches]);
  const q = Number(qty);
  const max = batch ? (fromQuarantine ? batch.qtyQuarantinedDamaged : direction < 0 ? round3(batch.qtyPhysical - batch.qtyReservedInProgress - batch.qtyQuarantinedDamaged) : Infinity) : 0;
  // Adding stock has no upper limit: only a quantity above zero is asked for
  const qtyError =
    qty !== '' && (q <= 0 || q > max) ? (max === Infinity ? 'Enter a quantity above zero' : `Enter more than zero and up to ${formatQty(max, item?.uomPrecision ?? 0)}`) : null;
  const queuedDocs = useOutbox((s) => s.items).filter((i) => i.op === 'raiseStockDoc');

  const reset = () => {
    setItem(null);
    setBatchId(null);
    setQty('');
    setReason(null);
    setNote('');
  };
  const change = (k: StockDocKind) => {
    setKind(k);
    reset();
  };

  const raise = useQueuedAction(() =>
    queued(
      'raiseStockDoc',
      [{ kind, reason, note, lines: [{ batchId, qty: kind === 'ADJUSTMENT' ? direction * q : q }] }, actor.id],
      `${kind === 'ADJUSTMENT' ? 'Adjust' : kind === 'WRITE_OFF' ? 'Write off' : 'Release'} ${formatQty(q, item?.uomPrecision ?? 0)} ${item?.primaryUom ?? ''} ${item?.name ?? ''} (${batch ? batchLabel(batch) : ''})`,
      [`batch:${batchId}`],
    ),
  );
  const ready = !!batch && q > 0 && !qtyError && !!reason && (reason !== 'OTHER' || !!note.trim());
  // D2-50: checked first, then the review; it waits for the supervisor, so nothing goes to Tally yet. An outbox write: the
  // screen's own button shows it sending
  const send = async () => {
    if (!ready || !batch || !item || !reason) return;
    const review = stockDocReview({
      kind,
      godown: godowns.find((g) => g.id === batch.godownId)?.name ?? '',
      item: item.name,
      batch: batchLabel(batch),
      qty: `${kind === 'ADJUSTMENT' ? (direction > 0 ? '+' : '-') : ''}${formatQty(q, item.uomPrecision)} ${item.primaryUom}`,
      reason: STOCK_DOC_REASON_LABEL[reason],
    });
    if (!(await confirmFinal(review))) return;
    raise.mutate(undefined, {
      onQueued: reset,
      onSuccess: (d) => {
        toast.success(`${numberOr(d.docNo, d.kindLabel ?? 'The stock document')} sent to the supervisor; stock moves once it is approved.`);
        reset();
      },
    });
  };

  return (
    <GodownPage title="Adjust & write off">
      <WorkPane
        form={canRaise ? (
          <section className="card space-y-4 p-4 sm:p-5">
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ['WRITE_OFF', 'Write off'],
                  ['RELEASE', 'Release'],
                  ['ADJUSTMENT', 'Adjust'],
                ] as const
              ).map(([value, label]) => (
                <button key={value} type="button" aria-pressed={kind === value} onClick={() => change(value)} className={cx('min-h-[48px] rounded-lg border text-sm font-semibold', kind === value ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-slate-200 text-slate-600')}>
                  {label}
                </button>
              ))}
            </div>
            <p className="text-sm text-slate-600">{HELP[kind]}</p>

            <div>
              {/* A <label> beside the field, not round it: a click in the open list must not reach the field again */}
              <label htmlFor="stock-doc-product" className="label">
                Product
              </label>
              <ItemSearchField
                id="stock-doc-product"
                large
                value={item?.id ?? null}
                selectedName={item?.name}
                onChange={(i) => {
                  setItem(i);
                  setBatchId(null);
                }}
              />
              {item && batchesQ.isLoading && <p className="mt-2 text-sm text-slate-600">Loading its batches…</p>}
              {item && batchesQ.isError && <PhoneReadProblem className="mt-2" problem={readProblem(batchesQ) === 'offline' ? 'offline' : 'failed'} query={batchesQ} what="the batches" />}
            </div>

            {fromQuarantine ? (
              item &&
              batchesQ.isSuccess && (
                <div>
                  <span className="label">Quarantined stock</span>
                  {quarantined.length === 0 ? (
                    <p className="text-sm text-slate-600">None of this product is in quarantine.</p>
                  ) : (
                    <div className="space-y-2">
                      {quarantined.map((b) => (
                        <label key={b.id} className={cx('flex min-h-[56px] cursor-pointer items-center gap-3 rounded-lg border px-3 py-2', batchId === b.id ? 'border-blue-500 bg-blue-50' : 'border-slate-200')}>
                          <input type="radio" className="h-4 w-4" name="quarantined" checked={batchId === b.id} onChange={() => setBatchId(b.id)} />
                          <span className="min-w-0 flex-1">
                            <span className="block break-words text-sm font-semibold leading-snug">{item.name}</span>
                            <span className="block text-xs text-slate-600">
                              {batchLabel(b)} · {shortGodown(godowns.find((g) => g.id === b.godownId)?.name ?? '')} · <b className="text-rose-700">{formatQty(b.qtyQuarantinedDamaged, item.uomPrecision)} {item.primaryUom} quarantined</b>
                            </span>
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              )
            ) : (
              <>
                {item && batchesQ.isSuccess && (
                  <div>
                    <span className="label">Batch</span>
                    {batches.length === 0 && <p className="text-sm text-slate-600">None of this product is on the shelf.</p>}
                    <div className="space-y-2">
                      {batches.map((b) => (
                        <label key={b.id} className={cx('flex min-h-[56px] cursor-pointer items-center gap-3 rounded-lg border px-3 py-2', batchId === b.id ? 'border-blue-500 bg-blue-50' : 'border-slate-200')}>
                          <input type="radio" className="h-4 w-4" name="batch" checked={batchId === b.id} onChange={() => setBatchId(b.id)} />
                          <span className="min-w-0 flex-1 text-sm">
                            <span className="font-mono font-semibold">{batchLabel(b)}</span>
                            <span className="ml-2 text-xs text-slate-600">
                              {shortGodown(godowns.find((g) => g.id === b.godownId)?.name ?? '')} · {expiryText(b.expiryDate)}
                            </span>
                            <span className="block text-xs tabular-nums text-slate-600">
                              Physical {formatQty(b.qtyPhysical, item.uomPrecision)} · Reserved {formatQty(b.qtyReservedInProgress, item.uomPrecision)} · Quarantined {formatQty(b.qtyQuarantinedDamaged, item.uomPrecision)}
                            </span>
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2">
                  {([[-1, 'Take off'], [1, 'Add']] as const).map(([d, label]) => (
                    <button key={d} type="button" aria-pressed={direction === d} onClick={() => setDirection(d)} className={cx('min-h-[48px] rounded-lg border text-sm font-semibold', direction === d ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-slate-200 text-slate-600')}>
                      {label}
                    </button>
                  ))}
                </div>
              </>
            )}

            {batch && (
              <>
                <label className="block">
                  <span className="label">Quantity ({item?.primaryUom})</span>
                  <NumberInput large inputMode="decimal" min={0} step={10 ** -(item?.uomPrecision ?? 0)} className={cx('text-right text-lg font-bold', qtyError && 'border-rose-400')} value={qty} onChange={(e) => setQty(e.target.value)} />
                  {qtyError && <span className="text-xs text-rose-600">{qtyError}</span>}
                </label>
                <div>
                  <span className="label">Reason</span>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {REASONS_FOR[kind].map((r) => (
                      <button key={r} type="button" aria-pressed={reason === r} onClick={() => setReason(r)} className={cx('min-h-[48px] rounded-lg border px-3 text-left text-sm font-semibold', reason === r ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-slate-200 text-slate-600')}>
                        {STOCK_DOC_REASON_LABEL[r]}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="block">
                  <span className="label">Note {reason === 'OTHER' && <span className="text-rose-600">* required</span>}</span>
                  <TextArea large minRows={2} value={note} onChange={(e) => setNote(e.target.value)} />
                </label>
                <Button
                  size="xl"
                  className="w-full"
                  disabled={!ready}
                  busy={raise.isPending}
                  busyLabel="Sending…"
                  onClick={() => void send()}
                >
                  <Send className="h-5 w-5" /> Send to the supervisor
                </Button>
              </>
            )}
          </section>
        ) : null}
        list={
          <section>
          {queuedDocs.map((i) => (
            <div key={i.id} className="card mb-3 flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
              <span className="min-w-0">{i.label}</span>
              <SyncChip refKey={i.refs[0]} op="raiseStockDoc" />
            </div>
          ))}

            <div className="card mb-3 space-y-2 p-4">
            <h2 className="text-sm font-semibold text-slate-900">
              Latest documents{!!docsCount.total && <span className="font-normal text-slate-600"> · {countText(docsCount.total, docsCount.capped)}</span>}
            </h2>
            <div className="grid gap-2 sm:grid-cols-2">
            <DateRangeField label="Made" placeholder="Made any day" value={made} onChange={(r) => f.set('made', r)} max={businessToday()} large />
            <Select large ariaLabel="Tally status" value={f.values.tally} onChange={(t) => f.set('tally', t as TallyStanding | '')} options={[{ value: '', label: ANY_IN_TALLY }, ...TALLY_OPTIONS]} />
            </div>
            </div>
            {docsProblem === 'loading' ? (
              <PhoneCardsSkeleton cards={2} label="Loading stock documents…" />
            ) : docsProblem === 'offline' || docsProblem === 'failed' ? (
              <PhoneReadProblem problem={docsProblem} query={docsQ} what="the stock documents" />
            ) : docs.length === 0 ? (
              <FilteredEmpty
                filtered={f.active > 0}
                noun="stock documents"
                onClear={f.clear}
                empty={{ icon: Eraser, title: 'No stock documents yet', description: 'Adjustments, write-offs and releases raised here show in this list, with those that picking shortages and approved counts make.' }}
              />
            ) : (
              <div className="relative">
              <PageLoadingIndicator active={docsQ.isFetching && !docsQ.isLoading} />
              <ul className="space-y-3">
                {docs.map((d) => (
                  <li key={d.id} className="card p-4 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-mono text-xs font-bold">
                        {d.kind === 'WRITE_OFF' ? <Eraser className="h-3.5 w-3.5" /> : d.kind === 'RELEASE' ? <PackageCheck className="h-3.5 w-3.5" /> : <Scale className="h-3.5 w-3.5" />} <DocNo no={d.docNo} origin={d.origin} tally={{ kind: 'STOCK_DOC', docId: d.id }} short />
                        <TallyChip kind="STOCK_DOC" docId={d.id} />
                      </span>
                      <Badge tone={STATUS_TONE[d.status]}>{d.statusLabel}</Badge>
                    </div>
                    <ul className="mt-1.5 space-y-0.5">
                      {d.lines.map((l, n) => (
                        <li key={n} className="flex justify-between gap-3">
                          <span className="min-w-0 break-words font-semibold text-slate-900">{l.itemName}</span>
                          <span className="shrink-0 font-bold tabular-nums">
                            {d.kind === 'ADJUSTMENT' && l.qty > 0 ? '+' : ''}
                            {formatQty(l.qty, l.precision)} {l.uom}
                          </span>
                        </li>
                      ))}
                    </ul>
                    <Facts className="mt-1" of={[d.kindLabel, d.reasonLabel, d.sourceLabel !== d.kindLabel && d.sourceLabel, formatInstant(d.createdAt)]} />
                    {d.decisionNote && <div className="text-xs italic text-slate-600">“{d.decisionNote}”</div>}
                  </li>
                ))}
              </ul>
              <PageBar {...f.bar(docsQ.data, docsQ.isFetching && !docsQ.isLoading)} noun="stock documents" />
              </div>
            )}
          </section>
        }
      />
    </GodownPage>
  );
}
