// E: step 2 of receiving on the godown phone (375 px, 48 px touch targets, like PickVerify). The assigned
// person checks every line: quantity received, batch and expiry from the label, condition, and how much
// is accepted. Only the accepted quantity enters stock; excess over the PO is flagged and never accepted;
// any other quantity not accepted needs a reason (damaged, wrong item / brand, short expiry).
import { AlertTriangle, ArrowLeft, CheckCircle2, PackageCheck } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { SyncChip } from '../../components/Offline';
import { Badge, HeroStat, Button, DateField, EmptyState, NumberInput, cx } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useCompanyRules, useReceivingNote } from '../../hooks/useApi';
import { round3 } from '../../lib/calc';
import { countOf, formatQty } from '../../lib/format';
import { daysUntil, formatExpiry, isExpired } from '../../lib/time';
import { MobileHeader, MobileSheet } from '../../layouts/Layouts';
import { REJECT_REASON_LABEL, type GrnView } from '../../domain/purchase';
import { confirmFinal } from '../../store/confirm';
import { queued, useOutboxFor, useQueuedAction } from '../../store/outbox';
import { toast } from '../../store/toast';
import type { GoodsCondition, RejectReason } from '../../types';
import { grnInspectionReview } from './finalReviewsStock';
import { PhoneReadProblem, PhoneSheetSkeleton, readProblem } from './PhoneSkeletons';

type Reason = Exclude<RejectReason, 'EXCESS'>;
interface Check {
  received: string;
  batch: string;
  expiry: string;
  condition: GoodsCondition;
  accepted: string;
  reason: Reason | null;
  note: string;
}

const CONDITIONS: { value: GoodsCondition; label: string }[] = [
  { value: 'GOOD', label: 'Good' },
  { value: 'PACKAGING_DAMAGED', label: 'Packaging damaged' },
  { value: 'DAMAGED', label: 'Damaged' },
];
const REASONS: Reason[] = ['DAMAGED', 'WRONG_ITEM', 'SHORT_EXPIRY'];

type Line = GrnView['lines'][number];

/** The same rules the service applies, for live feedback on each line. */
function evaluate(l: Line, c: Check) {
  const received = round3(Number(c.received) || 0);
  const accepted = round3(Number(c.accepted) || 0);
  const open = l.open ?? 0;
  const excess = round3(Math.max(0, received - open));
  const other = round3(received - accepted - excess);
  const errors: string[] = [];
  if (c.received === '' || received < 0) errors.push('Enter the quantity received');
  if (received > 0 && (!c.batch.trim() || !c.expiry)) errors.push('Batch and expiry from the label');
  if (accepted > received) errors.push('Accepted is more than received');
  if (accepted > open) errors.push(`Only ${formatQty(open, l.item.uomPrecision)} is open on the PO`);
  // Expired from the expiry date itself, by today's date in India (as the service refuses it)
  if (accepted > 0 && c.expiry && isExpired(c.expiry)) errors.push('Goods expiring today or earlier cannot be accepted');
  if (other > 0 && !c.reason) errors.push('Say why the rest is not accepted');
  return { received, accepted, open, excess, other: Math.max(0, other), errors, ok: errors.length === 0 };
}

export default function InspectGrn() {
  const { id } = useParams();
  const grnQ = useReceivingNote(id);
  const { data: grn } = grnQ;
  const problem = readProblem(grnQ);
  const { data: rules } = useCompanyRules();
  const actor = useActor();
  const fieldId = useId();
  const navigate = useNavigate();
  const [checks, setChecks] = useState<Record<string, Check>>({});
  useEffect(() => {
    if (grn && grn.status === 'AWAITING_INSPECTION')
      setChecks((cs) =>
        Object.keys(cs).length
          ? cs
          : Object.fromEntries(
              grn.lines.map((l) => [l.id, { received: String(l.deliveredQty), batch: '', expiry: '', condition: 'GOOD', accepted: String(Math.min(l.deliveredQty, l.open ?? 0)), reason: null, note: '' } as Check]),
            ),
      );
  }, [grn]);
  // D (offline mode): the inspection waits in the outbox without a connection.
  const waiting = useOutboxFor(id ? `grn:${id}` : null, 'inspectGrn');
  const inspect = useQueuedAction(() =>
    queued(
      'inspectGrn',
      [
        id!,
        {
          lines: grn!.lines.map((l) => {
            const c = checks[l.id];
            return { grnLineId: l.id, receivedQty: Number(c.received) || 0, batchNumber: c.batch, expiryDate: c.expiry, condition: c.condition, acceptedQty: Number(c.accepted) || 0, reason: c.reason ?? undefined, note: c.note };
          }),
        },
        actor.id,
      ],
      `Inspect ${grn?.grnNo ?? ''}`,
      [`grn:${id}`],
    ),
  );

  if (!grn) {
    return (
      <>
        <MobileHeader
          subtitle={
            <Link to="/inventory/receiving" className="inline-flex items-center gap-1 normal-case tracking-normal text-white/80 hover:text-white">
              <ArrowLeft className="h-3.5 w-3.5" /> Receiving
            </Link>
          }
          title="Inspect delivery"
        />
        <MobileSheet wide>
          {problem === 'loading' ? (
            <PhoneSheetSkeleton lines={3} label="Loading the receiving note…" />
          ) : problem === 'offline' || problem === 'failed' ? (
            <PhoneReadProblem problem={problem} query={grnQ} what="the receiving note" />
          ) : (
            <EmptyState
              icon={PackageCheck}
              title="Receiving note not found"
              description="It may already be inspected on another phone. Go back to the receiving queue to see what is still waiting."
              actionLabel="Back to receiving"
              onAction={() => navigate('/inventory/receiving')}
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
          <p className="font-semibold">{grn.grnNo}</p>
          <SyncChip refKey={`grn:${grn.id}`} op="inspectGrn" />
          <p className="text-sm text-slate-600">Inspection saved on this phone. Stock is added when it syncs.</p>
          <Link to="/inventory/receiving" className="inline-flex min-h-[48px] items-center font-semibold text-brand-700">
            Back to receiving
          </Link>
        </div>
      </div>
    );
  }
  if (grn.status !== 'AWAITING_INSPECTION') {
    return (
      <div className="mx-auto mt-10 max-w-md px-3">
        <div className="card p-6 text-center">
          <p className="mb-2 font-semibold">{grn.grnNo} is already inspected.</p>
          <Link to="/inventory/receiving" className="inline-flex min-h-[48px] items-center font-semibold text-brand-700">
            Back to receiving
          </Link>
        </div>
      </div>
    );
  }
  const mine = grn.assignedTo === actor.id;
  const evals = grn.lines.map((l) => (checks[l.id] ? evaluate(l, checks[l.id]) : null));
  const allOk = evals.every((e) => e?.ok);
  const done = evals.filter((e) => e?.ok).length;
  const acceptedTotal = grn.lines.filter((_, i) => (evals[i]?.accepted ?? 0) > 0).length;
  const set = (lineId: string, patch: Partial<Check>) => setChecks((s) => ({ ...s, [lineId]: { ...s[lineId], ...patch } }));
  const near = rules?.nearExpiryDays ?? 30;
  // D2-50: checked first (the button stays off until every line is), then the review. An outbox write: the screen's own
  // button shows it sending, and a phone without a connection keeps it to sync
  const complete = async () => {
    if (!allOk || !mine) return;
    const review = grnInspectionReview(
      { grnNo: grn.grnNo, supplier: grn.supplier.name, godown: grn.godown.name },
      grn.lines.map((l, i) => ({ name: l.item.name, precision: l.item.uomPrecision, uom: l.item.primaryUom, accepted: evals[i]?.accepted ?? 0, notAccepted: round3((evals[i]?.received ?? 0) - (evals[i]?.accepted ?? 0)) })),
    );
    if (!(await confirmFinal(review))) return;
    inspect.mutate(undefined, {
      // Kept on the phone: the outbox says it is saved and will sync; sent: the message below
      onQueued: () => navigate('/inventory/receiving'),
      onSuccess: () => {
        toast.success(`${grn.grnNo} inspected: ${countOf(acceptedTotal, 'line')} into stock.`);
        navigate('/inventory/receiving');
      },
    });
  };

  return (
    <div className="pb-28">
      <MobileHeader
        subtitle={
          <Link to="/inventory/receiving" className="inline-flex items-center gap-1 normal-case tracking-normal text-white/80 hover:text-white">
            <ArrowLeft className="h-3.5 w-3.5" /> Receiving · {grn.grnNo}
          </Link>
        }
        title={grn.supplier.name}
        right={
          <HeroStat label="checked" value={<>{done}/{grn.lines.length}</>} />
        }
      />
      <MobileSheet wide>
        <div className="card mb-3 p-4 text-sm">
          <div className="text-slate-600">
            {grn.supplierDocNo} · {grn.po.poNo} · into <b>{grn.godown.name}</b>
          </div>
          {!mine && <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">Assigned to {grn.assignee?.fullName.split(' (')[0]}. Ask purchase to reassign it to you.</p>}
          <p className="mt-2 text-xs text-slate-600">Count what actually arrived, read the batch and expiry off the label, and accept only sound goods. Nothing enters stock until you complete the inspection.</p>
        </div>
        <ul className="space-y-3">
          {grn.lines.map((l, i) => {
            const c = checks[l.id];
            const e = evals[i];
            if (!c || !e) return null;
            const p = l.item.uomPrecision;
            const expDays = c.expiry ? daysUntil(c.expiry) : null;
            return (
              <li key={l.id} className={cx('overflow-hidden rounded-2xl border bg-white shadow-card', e.ok ? 'border-emerald-300' : 'border-slate-200')}>
                <div className="flex items-start justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <h4 className="text-base font-bold text-slate-900">{l.item.name}</h4>
                    <div className="text-xs text-slate-600">
                      SKU {l.item.sku} · ordered {formatQty(l.ordered, p)} · open {formatQty(e.open, p)} {l.item.primaryUom}
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full bg-blue-100 px-2.5 py-1 text-xs font-bold text-blue-800">
                    Note: {formatQty(l.deliveredQty, p)} {l.item.primaryUom}
                  </span>
                </div>
                <div className="space-y-3 border-t border-slate-100 px-4 pb-4 pt-3">
                  <div className="grid grid-cols-2 gap-2">
                    <label>
                      <span className="label">Received</span>
                      <NumberInput
                        large
                        inputMode="decimal"
                        min={0}
                        className="text-right text-lg font-bold"
                        value={c.received}
                        onChange={(x) => {
                          const r = Number(x.target.value) || 0;
                          set(l.id, { received: x.target.value, accepted: String(Math.min(r, e.open)) });
                        }}
                        aria-label={`${l.item.name} received`}
                      />
                    </label>
                    <label>
                      <span className="label">Accepted into stock</span>
                      <NumberInput large inputMode="decimal" min={0} className="text-right text-lg font-bold text-emerald-700" value={c.accepted} onChange={(x) => set(l.id, { accepted: x.target.value })} aria-label={`${l.item.name} accepted`} />
                    </label>
                  </div>
                  {e.received !== l.deliveredQty && <p className="text-xs text-amber-700">{formatQty(Math.abs(round3(l.deliveredQty - e.received)), p)} {e.received < l.deliveredQty ? 'short of' : 'more than'} the supplier's note.</p>}
                  <div className="grid grid-cols-1 gap-2 min-[380px]:grid-cols-2">
                    <label>
                      <span className="label">Batch no.</span>
                      <input className="input-lg font-mono uppercase" value={c.batch} maxLength={60} onChange={(x) => set(l.id, { batch: x.target.value })} placeholder="From the label" aria-label={`${l.item.name} batch`} />
                    </label>
                    <div>
                      <label htmlFor={`${fieldId}-${l.id}-expiry`} className="label">
                        Expiry
                      </label>
                      <DateField id={`${fieldId}-${l.id}-expiry`} large value={c.expiry} onChange={(expiry) => set(l.id, { expiry })} ariaLabel={`${l.item.name} expiry`} />
                    </div>
                  </div>
                  {l.existingBatches.length > 0 && (
                    <div role="group" aria-label={`${l.item.name}: same batch as on the shelf`} className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="text-slate-600">Same batch as on the shelf?</span>
                      {l.existingBatches.map((b) => {
                        // Chosen once the batch box holds it (typed or picked here), so the button says so
                        const chosen = c.batch.trim().toUpperCase() === b.batchNumber.toUpperCase();
                        return (
                          <button
                            key={b.batchNumber}
                            type="button"
                            aria-pressed={chosen}
                            className={cx('min-h-[48px] rounded-lg px-2.5 font-mono font-semibold ring-1', chosen ? 'bg-brand-600 text-white ring-brand-600' : 'bg-slate-100 text-slate-700 ring-slate-200')}
                            onClick={() => set(l.id, { batch: b.batchNumber, expiry: b.expiryDate })}
                          >
                            {b.batchNumber} · {formatExpiry(b.expiryDate)}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {expDays != null && expDays <= near && (
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-700">
                      <AlertTriangle className="h-3.5 w-3.5" /> {expDays <= 0 ? 'Expired' : `Expires in ${countOf(expDays, 'day')}`} — consider not accepting it (short expiry).
                    </p>
                  )}
                  <fieldset>
                    <legend className="label">Condition</legend>
                    <div className="grid grid-cols-3 gap-2">
                      {CONDITIONS.map((o) => (
                        <button
                          key={o.value}
                          type="button"
                          className={cx('min-h-[48px] rounded-xl border px-2 text-sm font-semibold', c.condition === o.value ? (o.value === 'GOOD' ? 'border-emerald-500 bg-emerald-50 text-emerald-800' : 'border-rose-500 bg-rose-50 text-rose-800') : 'border-slate-200 text-slate-600')}
                          aria-pressed={c.condition === o.value}
                          onClick={() => set(l.id, { condition: o.value, reason: o.value === 'DAMAGED' && !c.reason ? 'DAMAGED' : c.reason })}
                        >
                          {o.label}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                  {(e.excess > 0 || e.other > 0) && (
                    <div className="space-y-2 rounded-xl bg-rose-50 p-3 text-sm">
                      {e.excess > 0 && (
                        <p className="flex items-center gap-1.5 font-semibold text-rose-800">
                          <AlertTriangle className="h-4 w-4" /> Excess {formatQty(e.excess, p)} {l.item.primaryUom} over the PO — not accepted (flagged)
                        </p>
                      )}
                      {e.other > 0 && (
                        <>
                          <p className="font-semibold text-rose-800">
                            Not accepted: {formatQty(e.other, p)} {l.item.primaryUom} — why?
                          </p>
                          <div className="grid gap-2">
                            {REASONS.map((r) => (
                              <button
                                key={r}
                                type="button"
                                className={cx('min-h-[48px] rounded-xl border bg-white px-3 text-left font-semibold', c.reason === r ? 'border-rose-500 ring-1 ring-rose-500' : 'border-slate-200 text-slate-700')}
                                aria-pressed={c.reason === r}
                                onClick={() => set(l.id, { reason: r })}
                              >
                                {REJECT_REASON_LABEL[r]}
                              </button>
                            ))}
                          </div>
                          <input className="input-lg" value={c.note} onChange={(x) => set(l.id, { note: x.target.value })} placeholder="Note for the supplier (optional)" aria-label={`${l.item.name} note`} />
                        </>
                      )}
                    </div>
                  )}
                  {e.ok ? (
                    <Badge tone="emerald">
                      <CheckCircle2 className="h-3 w-3" /> {formatQty(e.accepted, p)} {l.item.primaryUom} into stock
                    </Badge>
                  ) : (
                    <p className="text-xs text-rose-700">{e.errors.join(' · ')}</p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </MobileSheet>
      <div data-action-bar className="fixed inset-x-0 bottom-[calc(60px+env(safe-area-inset-bottom,0px))] z-20 border-t border-slate-200/80 bg-white/90 p-3 backdrop-blur">
        <div className="mx-auto max-w-3xl">
          <Button
            size="xl"
            variant="success"
            className="w-full"
            disabled={!allOk || !mine}
            busy={inspect.isPending}
            busyLabel="Completing…"
            onClick={() => void complete()}
          >
            <PackageCheck className="h-5 w-5" /> Complete inspection
          </Button>
          {!allOk && <p className="mt-1 text-center text-xs text-slate-600">Check every line to continue.</p>}
        </div>
      </div>
    </div>
  );
}
