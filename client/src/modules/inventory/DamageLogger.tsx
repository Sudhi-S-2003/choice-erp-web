// Screen I.3: Standalone Ad-Hoc Damaged & Expiry Logger (prd-requirements.md §3, frontend-ui-spec.md §4.5)
// Godown alerts open it pre-filled: ?batch=<id>&item=<id>&godown=<id>&category=EXPIRED[&qty=<available>].
// 0.2.0 step 2a-2: the recent log pages by cursor (useServerList: the logged days, cursor and size in the address).
import { BellRing, Bug, Clock, Droplets, PackageX, ShieldOff, Box } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { shortName } from '../../lib/format';
import { SyncChip } from '../../components/Offline';
import { Button, NumberInput, Pagination, TextArea, cx } from '../../components/ui';
import { PageLoadingIndicator } from '../../components/LoadingStates';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useServerList } from '../../hooks/useServerList';
import { MobileHeader, MobileSheet } from '../../layouts/Layouts';
import { useActor } from '../../hooks/useActor';
import { useGodowns, useItemViews } from '../../hooks/useApi';
import { useDamagePage, useItemBatchesAt } from '../../hooks/useGodownPages';
import { ItemSearchField, physicalAt } from '../../components/ItemSearchField';
import { round3 } from '../../lib/calc';
import { formatQty, countText } from '../../lib/format';
import { businessToday, formatBusinessDate, formatInstant } from '../../lib/time';
import { DateRangeField, isRangeSet } from '../../components/DateRangeField';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { range } from '../../hooks/useListFilters';
import { mainGodownOf, shortGodown, usableGodowns } from '../../lib/godown';
import type { ItemView } from '../../domain/views';
import { confirmFinal } from '../../store/confirm';
import { queued, useOutbox, useQueuedAction } from '../../store/outbox';
import { damageReview } from './finalReviewsStock';
import { toast } from '../../store/toast';
import type { DamageCategory, ItemBatch } from '../../types';
import { ExpiryBadge } from './PickVerify';
import { PhoneCardsSkeleton, PhoneReadProblem, readProblem } from './PhoneSkeletons';
import { batchLabel } from '../../domain/inventory';

export const DAMAGE_CATEGORIES: { value: DamageCategory; label: string; icon: ReactNode }[] = [
  { value: 'PEST_DAMAGE', label: 'Pest Damage', icon: <Bug className="h-5 w-5" /> },
  { value: 'CARTON_CRUSHED', label: 'Carton Crushed', icon: <Box className="h-5 w-5" /> },
  { value: 'LEAKING', label: 'Liquid Leaking', icon: <Droplets className="h-5 w-5" /> },
  { value: 'SEAL_BROKEN', label: 'Seal Tampered', icon: <ShieldOff className="h-5 w-5" /> },
  { value: 'EXPIRED', label: 'Expired', icon: <Clock className="h-5 w-5" /> },
];

const NO_BATCHES: ItemBatch[] = [];
const categoryLabel = (c: DamageCategory) => DAMAGE_CATEGORIES.find((x) => x.value === c)?.label ?? c;

export default function DamageLogger() {
  const actor = useActor();
  // Quarantining is inventory:damage_log's (POST /inventory/damage-log): anyone else who opens the desk sees the log only
  const canLog = actor.can(DESK_ACCESS.damageLog);
  const { data: godowns = [] } = useGodowns();
  // The log, newest first, a page at a time from the server (10 a page), with the server's count of every entry
  // Logged between two business days, asked of the server; in the address (27 Nov 2026: lost on refresh and Back before)
  // The log a page at a time by cursor, newest first (the route's one sort); the days, cursor and size live in the address
  const f = useServerList({ filters: { logged: range('loggedFrom', 'loggedTo') }, sorts: ['loggedAt'] as const, sort: { by: 'loggedAt', order: 'desc' }, defaultSize: 10 });
  const logged = f.values.logged;
  const logQ = useDamagePage({ ...f.query, from: logged.from, to: logged.to });
  const logCount = f.count(logQ.data);
  const logs = logQ.data?.rows ?? [];
  const logProblem = readProblem(logQ);
  // The book's main godown until the person picks another (the godowns load from the API)
  const [pickedGodown, setGodownId] = useState<string | null>(null);
  const godownId = pickedGodown ?? mainGodownOf(godowns);
  // The product is searched on the server as you type and its batches read for the chosen godown only (29 Nov 2026: every item
  // and every batch of the book were read before). The product chosen from the list is kept as found; one opened from an alert
  // is read by id.
  const [itemId, setItemId] = useState<string | null>(null);
  const [picked, setPicked] = useState<ItemView | null>(null);
  const [batchId, setBatchId] = useState<string | null>(null);
  const [qty, setQty] = useState('');
  const [category, setCategory] = useState<DamageCategory | null>(null);
  const [remarks, setRemarks] = useState('');
  const [params, setParams] = useSearchParams();
  // The alert this form was opened from: its batch, and whether its remark is still to be written once the batch has loaded
  const [prefill, setPrefill] = useState<{ batchId: string; expired: boolean } | null>(null);

  // Pre-fill from a godown alert (?batch=&item=&godown=&category=&qty=), then drop the query so a refresh starts clean
  useEffect(() => {
    const batchParam = params.get('batch');
    if (!batchParam) return;
    const itemParam = params.get('item');
    const godownParam = params.get('godown');
    if (itemParam && godownParam) {
      setGodownId(godownParam);
      setItemId(itemParam);
      setPicked(null);
      setBatchId(batchParam);
      const cat = params.get('category') as DamageCategory | null;
      if (cat && DAMAGE_CATEGORIES.some((c) => c.value === cat)) setCategory(cat);
      setQty(params.get('qty') ?? '');
      setRemarks('');
      setPrefill({ batchId: batchParam, expired: cat === 'EXPIRED' });
    }
    // Only the alert's own keys go: the log's days stay
    setParams(
      (p) => {
        const q = new URLSearchParams(p);
        for (const k of ['batch', 'item', 'godown', 'category', 'qty']) q.delete(k);
        return q;
      },
      { replace: true },
    );
  }, [params, setParams]);

  const viewIds = useMemo(() => (itemId && picked?.id !== itemId ? [itemId] : []), [itemId, picked]);
  const views = useItemViews(viewIds);
  const item = (picked?.id === itemId ? picked : itemId ? views.items.get(itemId) : null) ?? null;
  const batchesQ = useItemBatchesAt(itemId, godownId, canLog);
  const batches = batchesQ.data ?? NO_BATCHES;
  const batch = batches.find((b) => b.id === batchId) ?? null;
  // A product with nothing on the shelf of this godown is listed but cannot be chosen
  const noStockHere = useCallback((i: ItemView) => (physicalAt(i, godownId) > 0 ? null : 'No stock in this godown'), [godownId]);

  // A product or godown just chosen: its first batch to expire (the server's order), as the form always took
  useEffect(() => {
    if (itemId && batchId === null && batches.length > 0) setBatchId(batches[0].id);
  }, [itemId, batchId, batches]);
  // The alert's remark, once its batch has loaded (its number and expiry are the batch's)
  useEffect(() => {
    if (!prefill?.expired || !batch || batch.id !== prefill.batchId) return;
    setRemarks((r) => r || `Batch ${batchLabel(batch)} past or near expiry (${formatBusinessDate(batch.expiryDate)}); pulled from the rack.`);
    setPrefill({ batchId: prefill.batchId, expired: false });
  }, [prefill, batch]);
  const prefilled = prefill && item && batch && batch.id === prefill.batchId ? `${item.name} · ${batchLabel(batch)}` : null;
  const available = batch ? round3(batch.qtyPhysical - batch.qtyReservedInProgress - batch.qtyQuarantinedDamaged) : 0;
  const q = Number(qty);
  const qtyError = qty !== '' && (q <= 0 || q > available) ? `Enter between 0 and ${formatQty(available, item?.uomPrecision ?? 0)}` : null;

  // D (offline mode): a damage entry waits in the outbox without a connection.
  const queuedLogs = useOutbox((s) => s.items).filter((i) => i.op === 'logDamage');
  const log = useQueuedAction(() =>
    queued('logDamage', [{ godownId, batchId, quantity: q, category, remarks }, actor.id], `Quarantine ${formatQty(q, item?.uomPrecision ?? 0)} ${item?.primaryUom ?? ''} ${item?.name ?? ''} (${batch ? batchLabel(batch) : ''})`, [`batch:${batchId}`]),
  );
  const clear = () => {
    setQty('');
    setCategory(null);
    setRemarks('');
    setPrefill(null);
  };

  // D2-50: the same checks as the button, then the review (no voucher: Tally has no quarantine). An outbox write: the
  // screen's own button shows it sending
  const submit = async () => {
    if (!q || qtyError || !category || !item || !batch) return;
    const unit = (n: number) => `${formatQty(n, item.uomPrecision)} ${item.primaryUom}`;
    const review = damageReview({ godown: godowns.find((g) => g.id === godownId)?.name ?? '', item: item.name, batch: batchLabel(batch), qty: unit(q), category: categoryLabel(category), availableAfter: unit(round3(available - q)) });
    if (!(await confirmFinal(review))) return;
    log.mutate(undefined, {
      onQueued: clear,
      onSuccess: () => {
        toast.success(
          `${formatQty(q, item!.uomPrecision)} ${item!.primaryUom} quarantined from ${batchLabel(batch!)}. Available: ${formatQty(available, item!.uomPrecision)} → ${formatQty(round3(available - q), item!.uomPrecision)} ${item!.primaryUom}`,
        );
        clear();
      },
    });
  };

  return (
    <>
    <MobileHeader subtitle="Godown · damage" title="Damage & expiry log" />
    <MobileSheet wide>
    <div className="space-y-5">
      {queuedLogs.map((i) => (
        <div key={i.id} className="card flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
          <span className="min-w-0">{i.label}</span>
          <SyncChip refKey={i.refs[0]} op="logDamage" />
        </div>
      ))}
      {canLog && (
      <section className="card space-y-5 p-5">
        <p className="-mt-1 text-sm text-slate-600">Quarantine damaged or expired goods found on the shelf so billing can never sell them.</p>
        {prefilled && (
          <div className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-900 ring-1 ring-inset ring-amber-200">
            <BellRing className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              From stock alerts: <b>{prefilled}</b>. Check the quantity on the rack, then log it.
            </span>
          </div>
        )}
        <div>
          <span className="label">Godown</span>
          <div className="grid grid-cols-2 gap-2">
            {usableGodowns(godowns, [godownId]).map((g) => (
              <button
                key={g.id}
                type="button"
                aria-pressed={godownId === g.id}
                onClick={() => {
                  setGodownId(g.id);
                  setBatchId(null);
                }}
                className={cx(
                  'min-h-[48px] rounded-lg border text-sm font-semibold',
                  godownId === g.id ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-slate-200 text-slate-600',
                )}
              >
                {g.name}
              </button>
            ))}
          </div>
        </div>

        <div>
          {/* A <label> beside the field, not round it: a click in the open list must not reach the field again */}
          <label htmlFor="damage-product" className="label">
            Product
          </label>
          <ItemSearchField
            id="damage-product"
            large
            value={itemId}
            selectedName={item?.name}
            godownId={godownId}
            unavailable={noStockHere}
            onChange={(i) => {
              setPicked(i);
              setItemId(i.id);
              setBatchId(null);
            }}
          />
        </div>

        {item && (
          <div>
            <span className="label">Batch</span>
            {batchesQ.isLoading && <p className="text-sm text-slate-600">Loading its batches…</p>}
            {batchesQ.isError && <PhoneReadProblem problem={readProblem(batchesQ) === 'offline' ? 'offline' : 'failed'} query={batchesQ} what="the batches" />}
            {batchesQ.isSuccess && batches.length === 0 && <p className="text-sm text-slate-600">None of this product is on the shelf in this godown.</p>}
            <div className="space-y-2">
              {batches.map((b) => {
                const avail = round3(b.qtyPhysical - b.qtyReservedInProgress - b.qtyQuarantinedDamaged);
                return (
                  <label
                    key={b.id}
                    className={cx('flex min-h-[56px] cursor-pointer items-center gap-3 rounded-lg border px-3 py-2', batchId === b.id ? 'border-blue-500 bg-blue-50' : 'border-slate-200')}
                  >
                    <input type="radio" name="batch" className="h-4 w-4" checked={batchId === b.id} onChange={() => setBatchId(b.id)} />
                    <div className="flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold">{batchLabel(b)}</span>
                        <ExpiryBadge iso={b.expiryDate} />
                      </div>
                      <div className="text-xs text-slate-600 tabular-nums">
                        Physical {formatQty(b.qtyPhysical, item.uomPrecision)} · Reserved {formatQty(b.qtyReservedInProgress, item.uomPrecision)} · Quarantined{' '}
                        {formatQty(b.qtyQuarantinedDamaged, item.uomPrecision)} · <b className="text-slate-800">Available {formatQty(avail, item.uomPrecision)} {item.primaryUom}</b>
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {batch && (
          <>
            <label className="block">
              <span className="label">Damaged quantity ({item!.primaryUom})</span>
              <NumberInput
                large
                inputMode="decimal"
                min={0}
                step={10 ** -(item!.uomPrecision)}
                className={cx('text-right text-lg font-bold', qtyError && 'border-rose-400')}
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                placeholder={formatQty(0, item!.uomPrecision)}
              />
              {qtyError && <span className="text-xs text-rose-600">{qtyError}</span>}
            </label>
            <div>
              <span className="label">Defect classification</span>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {DAMAGE_CATEGORIES.map((c) => (
                  <button
                    key={c.value}
                    type="button"
                    aria-pressed={category === c.value}
                    onClick={() => setCategory(c.value)}
                    className={cx(
                      'flex min-h-[56px] items-center gap-2 rounded-lg border px-3 text-left text-sm font-semibold',
                      category === c.value ? 'border-rose-500 bg-rose-50 text-rose-700' : 'border-slate-200 text-slate-600',
                    )}
                  >
                    {c.icon}
                    {c.label}
                  </button>
                ))}
              </div>
            </div>
            <label className="block">
              <span className="label">Remarks</span>
              <TextArea large minRows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Carton crushed during pallet restack. 2 packets ruptured." />
            </label>
            <Button size="xl" variant="danger" className="w-full" disabled={!q || !!qtyError || !category} busy={log.isPending} busyLabel="Quarantining…" onClick={() => void submit()}>
              <PackageX className="h-5 w-5" /> Log Damaged Stock & Quarantine
            </Button>
          </>
        )}
      </section>
      )}

      <section>
        <h2 className="mb-2 px-1 text-sm font-semibold text-slate-900">
          Recent damage log{!!logCount.total && <span className="font-normal text-slate-600"> · {countText(logCount.total, logCount.capped)}</span>}
        </h2>
        <DateRangeField label="Logged" placeholder="Logged any day" value={logged} onChange={(r) => f.set('logged', r)} max={businessToday()} large className="mb-3" />
        {logProblem === 'loading' ? (
          <PhoneCardsSkeleton cards={2} label="Loading the damage log…" />
        ) : logProblem === 'offline' || logProblem === 'failed' ? (
          <PhoneReadProblem problem={logProblem} query={logQ} what="the damage log" />
        ) : logs.length === 0 ? (
          isRangeSet(logged) ? (
            <div className="card">
              <FilteredEmpty compact filtered noun="damage entries" onClear={f.clear} empty={{ title: 'Nothing quarantined yet.' }} />
            </div>
          ) : (
            <p className="text-sm text-slate-600">Nothing quarantined yet.</p>
          )
        ) : (
          <div className="relative">
          <PageLoadingIndicator active={logQ.isFetching && !logQ.isLoading} />
          <ul className="space-y-2">
            {logs.map((l) => (
              <li key={l.id} className="card tint-alert px-4 py-3 text-sm">
                <div className="flex justify-between gap-2">
                  <span className="font-semibold">{l.item.name}</span>
                  <span className="font-bold tabular-nums text-rose-700">
                    −{formatQty(l.quantity, l.item.uomPrecision)} {l.item.primaryUom}
                  </span>
                </div>
                <div className="text-xs text-slate-600">
                  {categoryLabel(l.category)} · {shortGodown(l.godown.name)} · {batchLabel(l.batch)} · {l.user ? shortName(l.user.fullName) : ''} · {formatInstant(l.loggedAt)}
                </div>
                {l.remarks && <div className="text-xs italic text-slate-600">“{l.remarks}”</div>}
              </li>
            ))}
          </ul>
          <Pagination {...f.bar(logQ.data, logQ.isFetching && !logQ.isLoading)} noun="damage entries" />
          </div>
        )}
      </section>
    </div>
    </MobileSheet>
    </>
  );
}
