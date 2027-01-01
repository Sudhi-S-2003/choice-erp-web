// Screen I.2: Line-by-Line Pick Verification (prd-requirements.md §3, frontend-ui-spec.md §4.4)
import { AlertTriangle, Check, CheckCircle2, ChevronDown, MapPin, PackageCheck, RotateCcw, ScanLine, Send } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { BackLink } from '../../components/BackLink';
import { SyncChip } from '../../components/Offline';
import { Badge, HeroStat, Button, EmptyState, NumberInput, PriorityBadge, StatusBadge, TextArea, cx } from '../../components/ui';
import { ErrorRef } from '../../components/messages';
import { MobileHeader, MobileSheet } from '../../layouts/Layouts';
import { ClaimBar } from '../staff/Handover';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { usePickOrder } from '../../hooks/useApi';
import { countOf, formatQty } from '../../lib/format';
import { daysUntil, expiryText, formatBusinessDate, formatExpiry, hasExpiry } from '../../lib/time';
import { matchesScan, scannable } from '../../lib/scan';
import { shortGodown } from '../../lib/godown';
import { batchLabel, DISCREPANCY_LABELS } from '../../domain/inventory';
import type { OrderLineView } from '../../domain/views';
import { useLineBatches } from '../../hooks/useGodownPages';
import { queued, useOutboxFor, useQueuedAction } from '../../store/outbox';
import { toast } from '../../store/toast';
import type { DiscrepancyReason } from '../../types';
import { askNote } from '../../store/noteDialog';
import { PhoneReadProblem, PhoneSheetSkeleton, readProblem } from './PhoneSkeletons';
import { GodownShares, stillToCheck } from './GodownShares';
import { useOpenGodown } from '../../hooks/useOpenGodown';

/** A flagged line; `pickedBatchId` is the batch really picked, asked for WRONG_BATCH only (S3 A7). */
export type LineCheck = { mode: 'ok' } | { mode: 'flag'; qty: string; reason: DiscrepancyReason | null; notes: string; pickedBatchId?: string | null };

/**
 * The issue types, as inventory's verify takes them (VerificationResultDto.reason, DiscrepancyReason). S3 A7: WRONG_BRAND_BATCH
 * became WRONG_BRAND, and WRONG_BATCH needs the batch really picked (the line's item at its godown, any other lot of it).
 */
export const PICK_REASONS: { value: DiscrepancyReason; effect: string }[] = [
  { value: 'SHORTAGE', effect: 'Rack count is corrected down by the shortfall.' },
  { value: 'DAMAGED', effect: 'Shortfall is moved to quarantined damaged stock.' },
  { value: 'EXPIRED', effect: 'Shortfall is moved to quarantined damaged stock.' },
  { value: 'WRONG_BRAND', effect: 'Reservation is released; stock count is unchanged.' },
  { value: 'WRONG_BATCH', effect: 'Another batch of this item was picked: choose it below. The reservation is released and billing decides to use that batch or have the right one picked.' },
];

/** A flagged line is ready to send: a quantity within the pick, a reason, and for a wrong batch the batch really picked. */
export function flagReady(requestedQty: number, c: LineCheck): boolean {
  if (c.mode !== 'flag') return true;
  const q = Number(c.qty);
  if (c.qty === '' || !(q >= 0) || q > requestedQty || !c.reason) return false;
  return c.reason !== 'WRONG_BATCH' || !!c.pickedBatchId;
}

/** The verify result of one line as the outbox sends it (api/inventoryLive.ts verifyBody drops what the service refuses). */
export function lineResult(l: Pick<OrderLineView, 'id' | 'requestedQty'>, c: LineCheck | undefined, scannedBarcode?: string) {
  return c?.mode === 'flag'
    ? {
        orderItemId: l.id,
        verifiedQty: Number(c.qty),
        isDiscrepancy: true,
        reason: c.reason ?? undefined,
        ...(c.reason === 'WRONG_BATCH' && c.pickedBatchId ? { pickedBatchId: c.pickedBatchId } : {}),
        notes: c.notes,
      }
    : { orderItemId: l.id, verifiedQty: l.requestedQty, isDiscrepancy: false, ...(scannedBarcode ? { scannedBarcode } : {}) };
}

export function ExpiryBadge({ iso }: { iso: string }) {
  if (!hasExpiry(iso)) return <Badge tone="slate">{expiryText(iso)}</Badge>;
  const days = daysUntil(iso);
  // Expired from the expiry day itself (0 days left)
  if (days <= 0) return <Badge tone="rose">Expired {formatExpiry(iso)}</Badge>;
  if (days <= 30) return <Badge tone="amber">{expiryText(iso)} · {days}d left</Badge>;
  return <Badge tone="slate">{expiryText(iso)}</Badge>;
}

export default function PickVerify() {
  const { id } = useParams();
  // Live: the order's picking card, whose lines are the reserved batches to check
  const orderQ = usePickOrder(id);
  const { data: order } = orderQ;
  const problem = readProblem(orderQ);
  const actor = useActor();
  // Verifying is POST /inventory/orders/:id/verify's (inventory:pick_verify; the claim is checked by name on the server);
  // a recheck is POST /orders/:id/recheck's. Anyone else who opens the pick sees it read-only.
  const canVerify = actor.can(DESK_ACCESS.pickVerify);
  const canRecheckOrder = actor.can(DESK_ACCESS.orderRecheck);
  const canListBatches = actor.can(DESK_ACCESS.batchesView);
  const navigate = useNavigate();
  const { open: openGodown, choices } = useOpenGodown();
  const [checks, setChecks] = useState<Record<string, LineCheck>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [scan, setScan] = useState('');
  /** The code scanned for each line, sent with the pick so the service checks it against the item. */
  const [scanned, setScanned] = useState<Record<string, string>>({});

  // D (offline mode): the pick and a recheck wait in the outbox without a connection.
  const waiting = useOutboxFor(id ? `order:${id}` : null);
  const recheck = useQueuedAction((reason: string) => queued('requestRecheck', [id!, reason, actor.id], `Recheck ${order?.orderNo ?? ''}`, [`order:${id}`]));
  const verify = useQueuedAction(() =>
    queued(
      'verifyOrder',
      [
        id!,
        {
        // C1: only the lines still to pick; lines kept from an earlier pick keep their verification.
        verificationResults: order!.items.filter((l) => l.verifiedQty == null).map((l) => lineResult(l, checks[l.id], scanned[l.id])),
        },
        actor.id,
      ],
      `Pick ${order?.orderNo ?? ''} · ${order?.customer.name ?? ''}`,
      [`order:${id}`],
    ),
  );

  if (!order) {
    return (
      <>
        <MobileHeader
          subtitle={<BackLink to="/inventory/queue">Queue</BackLink>}
          title="Pick order"
        />
        <MobileSheet wide>
          {problem === 'loading' ? (
            <PhoneSheetSkeleton lines={4} label="Loading the order to pick…" />
          ) : problem === 'offline' || problem === 'failed' ? (
            <PhoneReadProblem problem={problem} query={orderQ} what="the order to pick" />
          ) : (
            <EmptyState
              icon={PackageCheck}
              title="Order not found"
              description={`It may have been picked on another phone or cancelled by billing${choices.length > 1 ? ', or it is picked in your other godown' : ''}. Go back to the queue to see what is still waiting.`}
              actionLabel="Back to queue"
              onAction={() => navigate('/inventory/queue')}
            />
          )}
        </MobileSheet>
      </>
    );
  }
  const claimedByOther = !!order.pickerId && order.pickerId !== actor.id;

  if (waiting) {
    return (
      <div className="mx-auto mt-10 max-w-md px-3">
        <div className="card space-y-2 p-6 text-center">
          <p className="font-semibold">{order.orderNo} · {order.customer.name}</p>
          <SyncChip refKey={`order:${order.id}`} />
          <p className="text-sm text-slate-600">Saved on this phone: “{waiting.label}”. It syncs when you're back online.</p>
          <Link to="/inventory/queue" className="inline-flex min-h-[48px] items-center font-semibold text-brand-700">
            Back to queue
          </Link>
        </div>
      </div>
    );
  }

  if (order.status !== 'PENDING_INVENTORY' && order.status !== 'RECHECK') {
    const canRecheck = canRecheckOrder && (order.status === 'VERIFIED' || order.status === 'LOADING' || order.status === 'LOAD_CHECKED');
    return (
      <div className="mx-auto mt-10 max-w-md px-3">
        <div className="card p-6 text-center">
          <p className="mb-2 font-semibold">{order.orderNo} is no longer in the picking queue.</p>
          <StatusBadge status={order.status} />
          {canRecheck && (
            <Button
              size="lg"
              variant="secondary"
              className="mt-4 w-full text-rose-700"
              busy={recheck.isPending}
              busyLabel="Sending…"
              onClick={async () => {
                const reason = await askNote({ title: `Recheck ${order.orderNo}?`, message: 'It goes back to the queue to pick again.', label: 'Why does it need a recheck?', confirmLabel: 'Request recheck', tone: 'warning' });
                if (reason) recheck.mutate(reason, { onSuccess: () => toast.warning(`${order.orderNo} is back in the queue for a recheck.`), onQueued: () => navigate('/inventory/queue') });
              }}
            >
              <RotateCcw className="h-5 w-5" /> Request recheck
            </Button>
          )}
          <div className="mt-4">
            <Link to="/inventory/queue" className="inline-flex min-h-[48px] items-center font-semibold text-brand-700">
              Back to queue
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const lines = order.items.filter((l) => l.verifiedQty == null).sort((a, b) => a.godownId.localeCompare(b.godownId));
  const shares = order.shares ?? [];
  const checkedHere = new Set(shares.filter((s) => s.done).map((s) => s.godownId));
  // Checked before, in a godown with lines to pick again: billing changed the order. A godown wholly checked shows as its share
  const kept = order.items.filter((l) => l.verifiedQty != null && !checkedHere.has(l.godownId));
  const severalPlaces = new Set(lines.map((l) => l.godownId)).size > 1;

  if (lines.length === 0)
    return (
      <>
        <MobileHeader subtitle={<BackLink to="/inventory/queue">Queue · {order.orderNo}</BackLink>} title={order.customer.name} />
        <MobileSheet>
          <div className="card p-5">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-600" aria-hidden />
              <div className="min-w-0">
                <h2 className="font-semibold text-slate-900">Your part is checked</h2>
                <p className="mt-0.5 text-sm text-slate-600">The order moves on when {stillToCheck(shares)} has checked its part.</p>
              </div>
            </div>
            <GodownShares className="mt-3 border-t border-slate-100" shares={shares} open={openGodown} />
            <Button size="xl" variant="secondary" className="mt-3 w-full" onClick={() => navigate('/inventory/queue')}>
              Back to queue
            </Button>
          </div>
        </MobileSheet>
      </>
    );
  const flagValid = (l: OrderLineView, c: LineCheck) => flagReady(l.requestedQty, c);
  // WRONG_BATCH names the batch really picked, from the item's batches at the godown (GET /inventory/batches)
  const reasons = canListBatches ? PICK_REASONS : PICK_REASONS.filter((r) => r.value !== 'WRONG_BATCH');
  const allDone = lines.every((l) => checks[l.id] && flagValid(l, checks[l.id]));
  const anyFlag = lines.some((l) => checks[l.id]?.mode === 'flag');
  const doneCount = lines.filter((l) => checks[l.id] && flagValid(l, checks[l.id])).length;

  const setCheck = (lineId: string, c: LineCheck) => setChecks((s) => ({ ...s, [lineId]: c }));

  // A scanner types the code and presses Enter. The first line still to check whose carton code or SKU matches is
  // checked as picked in full, and the code goes with it so the service checks it too.
  const onScan = () => {
    const code = scannable(scan);
    setScan('');
    if (!code) return;
    const hit = lines.find((l) => !checks[l.id] && matchesScan(l, code));
    if (!hit) {
      toast.error(lines.some((l) => matchesScan(l, code)) ? 'That item is already checked on this order.' : 'No line on this order matches that code.');
      return;
    }
    setCheck(hit.id, { mode: 'ok' });
    setScanned((s) => ({ ...s, [hit.id]: code }));
    toast.success(`${hit.item.name}: checked.`);
  };

  const submit = () =>
    verify.mutate(undefined, {
      onQueued: () => navigate('/inventory/queue'),
      onSuccess: (r) => {
        if (r.status === 'VERIFIED') toast.success(`${order.orderNo} picked and staged for dispatch.`);
        else if (r.waitingFor.length) toast.success(`${order.orderNo}: your part is checked. It waits for ${r.waitingFor.map(shortGodown).join(' and ')}.`);
        else toast.warning(`${order.orderNo}: ${r.notification}`);
        navigate('/inventory/queue');
      },
    });

  return (
    <div className="pb-28">
      <MobileHeader
        subtitle={<BackLink to="/inventory/queue">Queue · {order.orderNo}</BackLink>}
        title={order.customer.name}
        right={
          <HeroStat label="checked" value={<>{doneCount}/{lines.length}</>} />
        }
      />
      <MobileSheet wide>
      <div className="card mb-3 p-4">
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
          <PriorityBadge priority={order.priority} />
          <Badge tone={order.deliveryRequired ? 'blue' : 'rose'}>{order.deliveryRequired ? 'Route delivery' : 'Customer waiting'}</Badge>
          {!severalPlaces && <Badge tone="slate">{shortGodown(lines[0].godown.name)}</Badge>}
          <span>Wanted by {formatBusinessDate(order.wantedBy)}</span>
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
          <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${(doneCount / lines.length) * 100}%` }} />
        </div>
        <GodownShares className="mt-3 border-t border-slate-100" shares={shares} open={openGodown} />
        <ClaimBar className="mt-3" kind="PICK" id={order.id} doc={order.orderNo} holderId={order.pickerId} />
      </div>

      {order.status === 'RECHECK' && (
        <div className="mb-3 flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <RotateCcw className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="min-w-0">
            <b>Recheck every line</b>
            {order.recheckRequestedByUser && <span> · asked by {order.recheckRequestedByUser.fullName.split(' (')[0]}</span>}
            <div className="break-words">{order.recheckReason}</div>
            <div className="mt-1 text-xs text-amber-800">Confirm what is right, or flag a shortage: it goes to billing as a discrepancy.</div>
          </div>
        </div>
      )}
      {kept.length > 0 && (
        <div className="mb-3 rounded-2xl bg-white p-4 text-sm text-slate-600 shadow-card">
          <div className="font-semibold text-slate-800">Billing changed this order: pick {countOf(lines.length, 'line')}.</div>
          <ul className="mt-1 space-y-0.5 text-xs">
            {kept.map((l) => (
              <li key={l.id} className="flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5 text-emerald-600" /> {formatQty(l.requestedQty, l.item.uomPrecision)} {l.item.primaryUom} {l.item.name} — already verified, unchanged
              </li>
            ))}
          </ul>
        </div>
      )}

      {!canVerify && <p className="mb-3 rounded-2xl bg-white p-4 text-sm text-slate-600 shadow-card">View only: the godown checks each line and completes the pick.</p>}

      {lines.length > 0 && canVerify && (
        <form
          className="mb-3 flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            onScan();
          }}
        >
          <label htmlFor="pick-scan" className="sr-only">
            Scan an item barcode or type its SKU
          </label>
          <div className="relative min-w-0 flex-1">
            <ScanLine className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-600" aria-hidden />
            <input
              id="pick-scan"
              className="input min-h-[48px] w-full pl-10 text-base text-slate-900 placeholder:text-slate-500"
              placeholder="Scan barcode or type SKU"
              autoComplete="off"
              autoCapitalize="characters"
              enterKeyHint="done"
              value={scan}
              onChange={(e) => setScan(e.target.value)}
            />
          </div>
          <Button type="submit" size="xl" variant="secondary" disabled={!scan.trim()} offline="ok">
            Check
          </Button>
        </form>
      )}

      <ul className="space-y-3">
        {lines.map((l) => {
          const c = checks[l.id];
          const expanded = canVerify && (open === l.id || (c?.mode === 'flag' && !flagValid(l, c)) || !c);
          const precision = l.item.uomPrecision;
          return (
            <li
              key={l.id}
              className={cx(
                'overflow-hidden rounded-2xl border bg-white shadow-card transition-colors',
                c?.mode === 'ok' && 'border-emerald-300',
                c?.mode === 'flag' && 'border-rose-300',
                !c && 'border-slate-200',
              )}
            >
              <button type="button" aria-expanded={open === l.id} className="flex w-full items-start justify-between gap-3 p-4 text-left" onClick={() => setOpen(open === l.id ? null : l.id)}>
                <div className="min-w-0">
                  <h4 className="text-base font-bold text-slate-900">{l.item.name}</h4>
                  <div className="text-xs text-slate-600">
                    SKU {l.item.sku}
                    {severalPlaces && ` · ${shortGodown(l.godown.name)}`}
                  </div>
                  {l.batch && (
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                      {l.binCode && (
                        <Badge tone="indigo">
                          <MapPin className="h-3 w-3" /> {l.binCode}
                        </Badge>
                      )}
                      <Badge tone="slate">Batch {batchLabel(l.batch)}</Badge>
                      <ExpiryBadge iso={l.batch.expiryDate} />
                    </div>
                  )}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <span className="rounded-full bg-blue-100 px-2.5 py-1 text-xs font-bold text-blue-800">
                    Pick: {formatQty(l.requestedQty, precision)} {l.item.primaryUom}
                  </span>
                  {c?.mode === 'ok' && (
                    <Badge tone="emerald">
                      <Check className="h-3 w-3" /> Verified
                    </Badge>
                  )}
                  {c?.mode === 'flag' && (
                    <Badge tone="rose">
                      <AlertTriangle className="h-3 w-3" /> {c.qty || '?'} sound
                    </Badge>
                  )}
                  {c && <ChevronDown className={cx('h-4 w-4 text-slate-600 transition-transform', expanded && 'rotate-180')} />}
                </div>
              </button>

              {expanded && (
                <div className="border-t border-slate-100 px-4 pb-4 pt-3">
                  <div className="grid grid-cols-[1.4fr_1fr] gap-2">
                    <Button
                      size="lg"
                      variant={c?.mode === 'ok' ? 'success' : 'secondary'}
                      className={cx('whitespace-nowrap !px-2', c?.mode !== 'ok' && '!text-emerald-700 !ring-emerald-300')}
                      onClick={() => {
                        setCheck(l.id, { mode: 'ok' });
                        setOpen(null);
                      }}
                    >
                      <CheckCircle2 className="h-5 w-5" /> Confirm {formatQty(l.requestedQty, precision)}
                    </Button>
                    <Button
                      size="lg"
                      variant={c?.mode === 'flag' ? 'danger' : 'secondary'}
                      className={cx('whitespace-nowrap !px-2', c?.mode !== 'flag' && '!text-rose-700 !ring-rose-300')}
                      onClick={() => {
                        setCheck(l.id, c?.mode === 'flag' ? c : { mode: 'flag', qty: '', reason: null, notes: '' });
                        setOpen(l.id);
                      }}
                    >
                      <AlertTriangle className="h-5 w-5" /> Flag issue
                    </Button>
                  </div>

                  {c?.mode === 'flag' && (
                    <div className="mt-3 space-y-3 rounded-lg bg-rose-50 p-3">
                      <label className="block">
                        <span className="label text-rose-700">Quantity actually found in good condition</span>
                        <NumberInput
                          large
                          inputMode="decimal"
                          min={0}
                          max={l.requestedQty}
                          className="text-right text-lg font-bold"
                          value={c.qty}
                          onChange={(e) => setCheck(l.id, { ...c, qty: e.target.value })}
                          placeholder={`0 – ${l.requestedQty}`}
                        />
                        {Number(c.qty) > l.requestedQty && <span className="text-xs text-rose-700">Cannot exceed the {l.requestedQty} requested.</span>}
                      </label>
                      <fieldset>
                        <legend className="label text-rose-700">Issue type</legend>
                        <div className="grid gap-2">
                          {reasons.map((r) => (
                            <label
                              key={r.value}
                              className={cx(
                                'flex min-h-[48px] cursor-pointer items-start gap-3 rounded-lg border bg-white px-3 py-2.5',
                                c.reason === r.value ? 'border-rose-500 ring-1 ring-rose-500' : 'border-slate-200',
                              )}
                            >
                              <input
                                type="radio"
                                name={`reason-${l.id}`}
                                className="mt-1 h-4 w-4 text-rose-600"
                                checked={c.reason === r.value}
                                onChange={() => setCheck(l.id, { ...c, reason: r.value })}
                              />
                              <span>
                                <span className="block font-semibold text-slate-800">{DISCREPANCY_LABELS[r.value]}</span>
                                <span className="block text-xs text-slate-600">{r.effect}</span>
                              </span>
                            </label>
                          ))}
                        </div>
                      </fieldset>
                      {c.reason === 'WRONG_BATCH' && <WrongBatchChoice line={l} value={c.pickedBatchId ?? null} onChange={(pickedBatchId) => setCheck(l.id, { ...c, pickedBatchId })} />}
                      <label className="block">
                        <span className="label text-rose-700">Worker notes (optional)</span>
                        <TextArea
                          large
                          minRows={2}
                          value={c.notes}
                          onChange={(e) => setCheck(l.id, { ...c, notes: e.target.value })}
                          placeholder="3 packs packaging torn in freezer FZ-02"
                        />
                      </label>
                    </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      </MobileSheet>
      {canVerify && (
      <div data-action-bar className="fixed inset-x-0 bottom-[calc(60px+env(safe-area-inset-bottom,0px))] z-20 border-t border-slate-200/80 bg-white/90 p-3 backdrop-blur">
        <div className="mx-auto max-w-3xl">
          {anyFlag ? (
            <Button size="xl" variant="danger" className="w-full" disabled={!allDone || claimedByOther} busy={verify.isPending} busyLabel="Reporting…" onClick={submit}>
              <Send className="h-5 w-5" /> Report to billing
            </Button>
          ) : (
            <Button size="xl" variant="success" className="w-full" disabled={!allDone || claimedByOther} busy={verify.isPending} busyLabel="Completing the pick…" onClick={submit}>
              <PackageCheck className="h-5 w-5" /> {order.onLoadingTruck ? `Complete pick for ${order.trip?.tripNumber}` : shares.some((s) => !s.done && s.godownId !== openGodown) ? 'Complete your part' : 'Complete pick'}
            </Button>
          )}
          {!allDone && <p className="mt-1 text-center text-xs text-slate-600">Confirm or flag every line to continue.</p>}
          {claimedByOther && <p className="mt-1 text-center text-xs text-rose-600">{order.picker?.fullName.split(' (')[0]} has this pick; ask them to hand it over.</p>}
        </div>
      </div>
      )}
    </div>
  );
}


/**
 * WRONG_BATCH (S3 A7): the batch really picked, chosen from the item's batches at the line's godown (GET /inventory/batches),
 * the line's own batch left out. Expired and reserved batches are listed too: what was picked is always recorded. Each choice
 * is a 48 px radio row (arrow keys move between them; a tap chooses).
 */
function WrongBatchChoice({ line, value, onChange }: { line: OrderLineView; value: string | null; onChange: (batchId: string) => void }) {
  const q = useLineBatches(line.itemId, line.godownId);
  const others = (q.data ?? []).filter((b) => b.id !== line.batchId);
  const name = `picked-batch-${line.id}`;
  return (
    <fieldset>
      <legend className="label text-rose-700">Batch that was picked instead</legend>
      {q.isLoading ? (
        <p className="text-sm text-slate-600" role="status">
          Reading the batches of {line.item.name} in {shortGodown(line.godown.name)}…
        </p>
      ) : q.error ? (
        <p className="text-sm text-rose-700" role="alert">
          The batches could not be read, so a wrong batch cannot be named now. Check the connection, or choose another issue type.{' '}
          <button type="button" className="min-h-[48px] font-semibold underline" onClick={() => void q.refetch()}>
            Try again
          </button>
          <ErrorRef error={q.error} />
        </p>
      ) : others.length === 0 ? (
        <p className="text-sm text-slate-700">
          {line.item.name} has no other batch with stock in {shortGodown(line.godown.name)}. Choose another issue type, such as a shortage.
        </p>
      ) : (
        <div className="grid gap-2">
          {others.map((b) => (
            <label
              key={b.id}
              className={cx('flex min-h-[48px] cursor-pointer items-center gap-3 rounded-lg border bg-white px-3 py-2.5', value === b.id ? 'border-rose-500 ring-1 ring-rose-500' : 'border-slate-200')}
            >
              <input type="radio" name={name} className="h-4 w-4 text-rose-600" checked={value === b.id} onChange={() => onChange(b.id)} />
              <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                <span className="font-mono text-sm font-semibold text-slate-800">{batchLabel(b)}</span>
                <ExpiryBadge iso={b.expiryDate} />
                <span className="text-xs text-slate-600">
                  {formatQty(b.physical, line.item.uomPrecision)} {line.item.primaryUom} on the shelf
                </span>
              </span>
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}
