// A4: the godown raises stock adjustments, write-offs and releases from quarantine on its phone. Each is a numbered document with a reason
// and waits for the supervisor; nothing moves until it is approved. Picking shortages and approved counts make their own documents, listed
// below too. The godown never sees cost: the service leaves it off this list.
import { Eraser, PackageCheck, Scale, Send } from 'lucide-react';
import { useState } from 'react';
import { Combobox, tokenMatch } from '../../components/Combobox';
import { Badge, Button, EmptyState, NumberInput, Pagination, cx, type Tone } from '../../components/ui';
import { PageLoadingIndicator } from '../../components/LoadingStates';
import { DESK_BY_NAME } from '../../auth/deskAccess';
import { usePageState } from '../../hooks/usePager';
import { useActor } from '../../hooks/useActor';
import { useGodowns, useItems } from '../../hooks/useApi';
import { useGodownStockDocPage } from '../../hooks/useGodownPages';
import { round3 } from '../../lib/calc';
import { formatDateTime, formatExpiry, formatQty } from '../../lib/format';
import { shortGodown } from '../../lib/godown';
import { MobileHeader, MobileSheet } from '../../layouts/Layouts';
import { REASONS_FOR, STOCK_DOC_REASON_LABEL } from '../../domain/stockDocs';
import type { ItemView } from '../../domain/views';
import { queued, useOutbox, useQueuedAction } from '../../store/outbox';
import { toast } from '../../store/toast';
import type { StockDocKind, StockDocReason, StockDocStatus } from '../../types';
import { SyncChip } from '../../components/Offline';
import { TallyChip } from '../../components/TallyChip';
import { PhoneCardsSkeleton, PhoneReadProblem, readProblem } from './PhoneSkeletons';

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
  const { data: items = [] } = useItems('');
  // The documents, newest first, a page at a time from the server (10 a page), with the server's count of every one
  const docPage = usePageState('', 10);
  const docsQ = useGodownStockDocPage({ page: docPage.page, limit: docPage.pageSize, actorId: actor.id });
  const docs = docsQ.data?.rows ?? [];
  const docsProblem = readProblem(docsQ);
  const [kind, setKind] = useState<StockDocKind>('WRITE_OFF');
  const [itemId, setItemId] = useState<string | null>(null);
  const [batchId, setBatchId] = useState<string | null>(null);
  const [direction, setDirection] = useState<1 | -1>(-1);
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState<StockDocReason | null>(null);
  const [note, setNote] = useState('');

  const fromQuarantine = kind !== 'ADJUSTMENT';
  const quarantined = items.flatMap((i) => i.batches.filter((b) => b.qtyQuarantinedDamaged > 0).map((b) => ({ item: i, batch: b })));
  const item = items.find((i) => i.id === itemId) ?? null;
  const batches = item?.batches ?? [];
  const batch = batches.find((b) => b.id === batchId) ?? null;
  const q = Number(qty);
  const max = batch ? (fromQuarantine ? batch.qtyQuarantinedDamaged : direction < 0 ? round3(batch.qtyPhysical - batch.qtyReservedInProgress - batch.qtyQuarantinedDamaged) : Infinity) : 0;
  // Adding stock has no upper limit: only a quantity above zero is asked for
  const qtyError =
    qty !== '' && (q <= 0 || q > max) ? (max === Infinity ? 'Enter a quantity above zero' : `Enter more than zero and up to ${formatQty(max, item?.uomPrecision ?? 0)}`) : null;
  const queuedDocs = useOutbox((s) => s.items).filter((i) => i.op === 'raiseStockDoc');

  const reset = () => {
    setItemId(null);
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
      `${kind === 'ADJUSTMENT' ? 'Adjust' : kind === 'WRITE_OFF' ? 'Write off' : 'Release'} ${formatQty(q, item?.uomPrecision ?? 0)} ${item?.primaryUom ?? ''} ${item?.name ?? ''} (${batch?.batchNumber ?? ''})`,
      [`batch:${batchId}`],
    ),
  );
  const ready = !!batch && q > 0 && !qtyError && !!reason && (reason !== 'OTHER' || !!note.trim());

  return (
    <>
      <MobileHeader subtitle="Godown · stock documents" title="Adjust & write off" />
      <MobileSheet wide>
        <div className="space-y-5">
          {queuedDocs.map((i) => (
            <div key={i.id} className="card flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
              <span className="min-w-0">{i.label}</span>
              <SyncChip refKey={i.refs[0]} op="raiseStockDoc" />
            </div>
          ))}
          {canRaise && (
          <section className="card space-y-4 p-5">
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

            {fromQuarantine ? (
              <div>
                <span className="label">Quarantined stock</span>
                {quarantined.length === 0 ? (
                  <p className="text-sm text-slate-600">Nothing is in quarantine.</p>
                ) : (
                  <div className="space-y-2">
                    {quarantined.map(({ item: i, batch: b }) => (
                      <label key={b.id} className={cx('flex min-h-[56px] cursor-pointer items-center gap-3 rounded-lg border px-3 py-2', batchId === b.id ? 'border-blue-500 bg-blue-50' : 'border-slate-200')}>
                        <input
                          type="radio"
                          className="h-4 w-4"
                          name="quarantined"
                          checked={batchId === b.id}
                          onChange={() => {
                            setItemId(i.id);
                            setBatchId(b.id);
                          }}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block break-words text-sm font-semibold leading-snug">{i.name}</span>
                          <span className="block text-xs text-slate-600">
                            {b.batchNumber} · {shortGodown(godowns.find((g) => g.id === b.godownId)?.name ?? '')} · <b className="text-rose-700">{formatQty(b.qtyQuarantinedDamaged, i.uomPrecision)} {i.primaryUom} quarantined</b>
                          </span>
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <>
                <div>
                  <span className="label">Product</span>
                  <Combobox<ItemView>
                    options={items}
                    value={item}
                    getKey={(i) => i.id}
                    getLabel={(i) => `${i.sku} — ${i.name}`}
                    filter={(i, query) => tokenMatch(query, i.sku, i.name)}
                    onSelect={(i) => {
                      setItemId(i.id);
                      setBatchId([...i.batches].sort((a, b) => a.expiryDate.localeCompare(b.expiryDate))[0]?.id ?? null);
                    }}
                    placeholder="Search item name or SKU…"
                    inputClassName="min-h-[48px] text-base"
                    renderOption={(i) => (
                      <div className="flex justify-between gap-2">
                        <span className="font-medium">{i.name}</span>
                        <span className="font-mono text-xs text-slate-600">{i.sku}</span>
                      </div>
                    )}
                  />
                </div>
                {item && (
                  <div>
                    <span className="label">Batch</span>
                    <div className="space-y-2">
                      {batches.map((b) => (
                        <label key={b.id} className={cx('flex min-h-[56px] cursor-pointer items-center gap-3 rounded-lg border px-3 py-2', batchId === b.id ? 'border-blue-500 bg-blue-50' : 'border-slate-200')}>
                          <input type="radio" className="h-4 w-4" name="batch" checked={batchId === b.id} onChange={() => setBatchId(b.id)} />
                          <span className="min-w-0 flex-1 text-sm">
                            <span className="font-mono font-semibold">{b.batchNumber}</span>
                            <span className="ml-2 text-xs text-slate-600">
                              {shortGodown(godowns.find((g) => g.id === b.godownId)?.name ?? '')} · Exp {formatExpiry(b.expiryDate)}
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
                  <textarea className="input text-base" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
                </label>
                <Button
                  size="xl"
                  className="w-full"
                  disabled={!ready}
                  busy={raise.isPending}
                  busyLabel="Sending…"
                  onClick={() =>
                    raise.mutate(undefined, {
                      onQueued: reset,
                      onSuccess: (d) => {
                        toast.success(`${d.docNo} sent to the supervisor; stock moves once it is approved.`);
                        reset();
                      },
                    })
                  }
                >
                  <Send className="h-5 w-5" /> Send to the supervisor
                </Button>
              </>
            )}
          </section>
          )}

          <section>
            <h2 className="mb-2 px-1 text-sm font-semibold text-slate-900">
              Latest documents{docsQ.data && docsQ.data.total > 0 && <span className="font-normal text-slate-600"> · {docsQ.data.total.toLocaleString('en-IN')}</span>}
            </h2>
            {docsProblem === 'loading' ? (
              <PhoneCardsSkeleton cards={2} label="Loading stock documents…" />
            ) : docsProblem === 'offline' || docsProblem === 'failed' ? (
              <PhoneReadProblem problem={docsProblem} query={docsQ} what="the stock documents" />
            ) : docs.length === 0 ? (
              <EmptyState icon={Eraser} title="No stock documents yet" description="Adjustments, write-offs and releases raised here show in this list, with those that picking shortages and approved counts make." />
            ) : (
              <div className="relative">
              <PageLoadingIndicator active={docsQ.isFetching && !docsQ.isLoading} />
              <ul className="space-y-2">
                {docs.map((d) => (
                  <li key={d.id} className="card px-4 py-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-mono text-xs font-bold">
                        {d.kind === 'WRITE_OFF' ? <Eraser className="h-3.5 w-3.5" /> : d.kind === 'RELEASE' ? <PackageCheck className="h-3.5 w-3.5" /> : <Scale className="h-3.5 w-3.5" />} {d.docNo}
                        <TallyChip kind="STOCK_DOC" docId={d.id} />
                      </span>
                      <Badge tone={STATUS_TONE[d.status]}>{d.statusLabel}</Badge>
                    </div>
                    <div className="mt-0.5 text-slate-700">
                      {d.lines.map((l) => `${l.itemName} ${d.kind === 'ADJUSTMENT' && l.qty > 0 ? '+' : ''}${formatQty(l.qty, l.precision)} ${l.uom}`).join(' · ')}
                    </div>
                    <div className="text-xs text-slate-600">
                      {d.kindLabel} · {d.reasonLabel} · {d.sourceLabel} · {formatDateTime(d.createdAt)}
                    </div>
                    {d.decisionNote && <div className="text-xs italic text-slate-600">“{d.decisionNote}”</div>}
                  </li>
                ))}
              </ul>
              <Pagination
                page={docPage.page}
                pageSize={docPage.pageSize}
                total={docsQ.data?.total ?? 0}
                onPageChange={docPage.setPage}
                onPageSizeChange={docPage.setPageSize}
                loading={docsQ.isFetching && !docsQ.isLoading}
                noun="stock documents"
              />
              </div>
            )}
          </section>
        </div>
      </MobileSheet>
    </>
  );
}
