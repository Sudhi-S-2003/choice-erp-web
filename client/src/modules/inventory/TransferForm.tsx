// Sending stock to another godown of the company on a delivery challan. Dispatch takes it out of the open godown; the e-Way Bill is
// compliance's, from the portal (0.2.0 D2-52, D5): inventory mints no number of its own.
import { ArrowRight, Plus, Trash2, Truck } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { ApiTransfer } from '../../api/inventory';
import { toTransferView } from '../../api/inventoryViews';
import { ItemSearchField } from '../../components/ItemSearchField';
import { ErrorRef } from '../../components/messages';
import { SearchSelect, type SelectOption } from '../../components/SearchSelect';
import { Button, NumberInput, Select, cx } from '../../components/ui';
import { YardPicker } from '../../components/YardPicker';
import { batchLabel } from '../../domain/inventory';
import { transferEwayWords } from '../../domain/transfers';
import type { ItemView } from '../../domain/views';
import { useActor } from '../../hooks/useActor';
import { useTransferVehicles, useYards } from '../../hooks/useApi';
import { useItemBatchesAt } from '../../hooks/useGodownPages';
import { round3 } from '../../lib/calc';
import { countOf, formatINR, formatQty } from '../../lib/format';
import { shortGodown } from '../../lib/godown';
import { expiryText } from '../../lib/time';
import { confirmFinal } from '../../store/confirm';
import { queued, useQueuedAction } from '../../store/outbox';
import { toast } from '../../store/toast';
import type { Godown, ItemBatch } from '../../types';
import { transferDispatchReview } from './finalReviewsStock';
import { PhoneReadProblem, readProblem } from './PhoneSkeletons';

interface Line {
  batchId: string;
  qty: number;
}

/** What a line shows (its product and batch as they were when it was added); kept apart, as `lines` is what is sent. */
type LineInfo = Record<string, { item: ItemView; batch: ItemBatch }>;
const NO_BATCHES: ItemBatch[] = [];

/** `others`: the company's other godowns in use, at least one. `onSent`: dispatched (the transfer), or kept in the outbox (null). */
export function TransferForm({ from, others, onSent }: { from: Godown; others: Godown[]; onSent: (t: ApiTransfer | null) => void }) {
  const actor = useActor();
  // The godown's own vehicle list (inventory:transfer): the fleet lists are dispatch's
  const vehicleList = useTransferVehicles();
  const vehicles = vehicleList.data ?? [];
  const [pickedTo, setToId] = useState('');
  const to = others.find((g) => g.id === pickedTo) ?? others[0];
  // The product is searched on the server as you type, and only its batches in the sending godown are read
  const [item, setItem] = useState<ItemView | null>(null);
  const [batchId, setBatchId] = useState<string | null>(null);
  const [qty, setQty] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [lineInfo, setLineInfo] = useState<LineInfo>({});
  const [vehicleId, setVehicleId] = useState('');
  const [yardId, setYardId] = useState('');
  const { data: yards = [] } = useYards();
  // The road distance for the e-Way Bill: the person enters it for each transfer (no distance is assumed)
  const [distance, setDistance] = useState('');
  const [notes, setNotes] = useState('');

  // First expiry first: the server's own order
  const batchesQ = useItemBatchesAt(item?.id, from.id);
  const batches = batchesQ.data ?? NO_BATCHES;
  const free = (id: string) => {
    const b = batches.find((x) => x.id === id) ?? lineInfo[id]?.batch;
    if (!b) return 0;
    const added = lines.filter((l) => l.batchId === id).reduce((s, l) => s + l.qty, 0);
    return round3(b.qtyPhysical - b.qtyReservedInProgress - b.qtyQuarantinedDamaged - added);
  };
  // A product with nothing free in the sending godown is listed but cannot be chosen
  const nothingFree = useCallback((i: ItemView) => ((i.stock.find((s) => s.godownId === from.id)?.available ?? 0) > 0 ? null : 'Nothing free in this godown'), [from.id]);
  // A product just chosen: its first batch to expire with stock still free
  const firstFree = item && batchId === null ? batches.find((b) => free(b.id) > 0)?.id : undefined;
  useEffect(() => {
    if (firstFree) setBatchId(firstFree);
  }, [firstFree]);
  const q = Number(qty);
  const qtyError =
    batchId && qty !== ''
      ? q <= 0 || q > free(batchId)
        ? `Enter up to ${formatQty(free(batchId), item?.uomPrecision ?? 0)}`
        : item?.uomPrecision === 0 && !Number.isInteger(q)
          ? 'Whole units only'
          : null
      : null;

  const addLine = () => {
    const batch = batches.find((b) => b.id === batchId);
    if (!batchId || !batch || !item || qtyError || !q) return;
    setLineInfo((m) => ({ ...m, [batchId]: { item, batch } }));
    setLines((ls) => (ls.some((l) => l.batchId === batchId) ? ls.map((l) => (l.batchId === batchId ? { ...l, qty: round3(l.qty + q) } : l)) : [...ls, { batchId, qty: q }]));
    setQty('');
    setItem(null);
    setBatchId(null);
  };

  const reset = () => {
    setLines([]);
    setNotes('');
    setVehicleId('');
    setYardId('');
  };
  const vehicle = vehicles.find((v) => v.id === vehicleId);
  // D: the dispatcher says which yard the vehicle was taken from; offline, the dispatch waits in the outbox.
  const dispatch = useQueuedAction(() =>
    queued(
      'createTransfer',
      [{ fromGodownId: from.id, toGodownId: to.id, vehicleId, takenFromYardId: yardId, distanceKm: Number(distance), notes, lines }, actor.id],
      `Dispatch ${countOf(lines.length, 'batch', 'batches')} ${shortGodown(from.name)} → ${shortGodown(to.name)} on ${vehicle?.regNumber ?? ''}`,
      ['transfer:new'],
    ),
  );
  // Dispatch takes the stock out of the sending godown and asks compliance for the e-Way Bill (0.2.0 D2-52, D5): checked, then the review (D2-50). An outbox
  // write: the screen's own button shows it sending
  const submit = async () => {
    if (!ready) return;
    const review = transferDispatchReview(
      { from: shortGodown(from.name), to: shortGodown(to.name), vehicle: vehicle?.regNumber ?? '', distanceKm: Number(distance), value: lineValue },
      lines.map((l) => {
        const info = lineInfo[l.batchId];
        return { name: info?.item.name ?? '', precision: info?.item.uomPrecision ?? 0, uom: info?.item.primaryUom ?? '', batch: info ? batchLabel(info.batch) : '', qty: l.qty };
      }),
    );
    if (!(await confirmFinal(review))) return;
    dispatch.mutate(undefined, {
      onQueued: () => {
        reset();
        onSent(null);
      },
      onSuccess: (t) => {
        toast.success(`${t.challanNo} dispatched: ${transferEwayWords(toTransferView(t).ewayBill).text}. Print the challan from its card.`);
        reset();
        onSent(t);
      },
    });
  };

  // An estimate from the item master's last purchase rate: only when every line's item came with its cost (the godown
  // has no cost view, so its items carry none); the challan itself is valued by the service at dispatch
  const rates = lines.map((l) => lineInfo[l.batchId]?.item.lastPurchaseRate ?? 0);
  const lineValue = rates.every((r) => r > 0) ? lines.reduce((s, l, i) => s + l.qty * rates[i], 0) : null;
  const ready = lines.length > 0 && !!vehicleId && !!yardId && Number(distance) > 0;
  // A vehicle on a trip, another transfer or under maintenance stays on the list, greyed, with what it is on
  const vehicleOptions: SelectOption[] = vehicles.map((v) => ({
    value: v.id,
    label: `${v.regNumber} · ${v.yardName ?? 'no yard'}`,
    hint: [v.model, v.busy].filter(Boolean).join(' · '),
    disabled: !!v.busy,
  }));

  return (
    <section aria-label="New transfer" className="card space-y-5 p-4 sm:p-5">
      <div>
        <h2 className="text-base font-semibold text-slate-900">New transfer</h2>
        <p className="mt-0.5 text-sm text-slate-600">Goes on a delivery challan with its own e-Way Bill.</p>
      </div>
      {others.length === 1 ? (
        <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">
          {shortGodown(from.name)} <ArrowRight className="h-4 w-4 text-slate-500" aria-label="to" /> {shortGodown(to.name)}
        </p>
      ) : (
        // A <div> with label-for, not a wrapping <label>: a click in the open list would reach the label and reopen it
        <div>
          <label htmlFor="transfer-to" className="label">
            Send to
          </label>
          <Select id="transfer-to" large className="font-semibold" value={to.id} onChange={setToId} options={others.map((g) => ({ value: g.id, label: shortGodown(g.name) }))} />
        </div>
      )}

      <div className="space-y-3 rounded-xl bg-slate-50 p-3 ring-1 ring-inset ring-slate-200">
        <div>
          {/* A <label> beside the field, not round it: a click in the open list must not reach the field again */}
          <label htmlFor="transfer-product" className="label">
            Product
          </label>
          <ItemSearchField
            id="transfer-product"
            large
            value={item?.id ?? null}
            selectedName={item?.name}
            godownId={from.id}
            unavailable={nothingFree}
            onChange={(i) => {
              setItem(i);
              setBatchId(null);
            }}
          />
        </div>
        {item && batchesQ.isLoading && <p className="text-sm text-slate-600">Loading its batches…</p>}
        {item && batchesQ.isError && <PhoneReadProblem problem={readProblem(batchesQ) === 'offline' ? 'offline' : 'failed'} query={batchesQ} what="the batches" />}
        {item && batchesQ.isSuccess && (
          <div className="space-y-2">
            <span className="label">Batch (first expiry first)</span>
            {batches.length === 0 && <p className="text-sm text-slate-600">None of this product is on the shelf in this godown.</p>}
            {batches.map((b) => (
              <button
                key={b.id}
                type="button"
                disabled={free(b.id) <= 0}
                aria-pressed={batchId === b.id}
                onClick={() => setBatchId(b.id)}
                className={cx(
                  'flex min-h-[48px] w-full items-center justify-between rounded-lg border px-3 text-left text-sm disabled:opacity-40',
                  batchId === b.id ? 'border-blue-500 bg-blue-50' : 'border-slate-200 bg-white',
                )}
              >
                <span>
                  <span className="font-mono font-semibold">{batchLabel(b)}</span>
                  <span className="ml-2 text-xs text-slate-600">{expiryText(b.expiryDate)}</span>
                </span>
                <span className="text-xs text-slate-600">
                  {formatQty(free(b.id), item.uomPrecision)} {item.primaryUom} free
                </span>
              </button>
            ))}
            <div className="flex gap-2">
              <NumberInput
                large
                inputMode="decimal"
                min={0}
                className="flex-1"
                placeholder={`Qty (${item.primaryUom})`}
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addLine()}
              />
              <Button size="lg" variant="secondary" onClick={addLine} disabled={!batchId || !q || !!qtyError}>
                <Plus className="h-4 w-4" /> Add
              </Button>
            </div>
            {qtyError && <div className="text-xs text-rose-600">{qtyError}</div>}
          </div>
        )}
      </div>

      {lines.length > 0 && (
        <ul className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200">
          {lines.map((l) => {
            const info = lineInfo[l.batchId];
            if (!info) return null;
            return (
              <li key={l.batchId} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                <div className="min-w-0">
                  <div className="break-words font-medium">{info.item.name}</div>
                  <div className="break-words text-xs text-slate-600">
                    Batch {batchLabel(info.batch)} · {formatQty(l.qty, info.item.uomPrecision)} {info.item.primaryUom}
                  </div>
                </div>
                <button type="button" className="inline-flex h-12 w-12 items-center justify-center rounded-lg text-slate-600 hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500" aria-label="Remove line" onClick={() => setLines((ls) => ls.filter((x) => x.batchId !== l.batchId))}>
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            );
          })}
          <li className="flex justify-between px-3 py-2 text-xs text-slate-600">
            <span>
              {countOf(lines.length, 'batch', 'batches')}
              {lineValue !== null && ' · challan value at cost'}
            </span>
            {lineValue !== null && <span className="font-semibold text-slate-800">{formatINR(lineValue)}</span>}
          </li>
        </ul>
      )}

      <div className="grid grid-cols-[2fr_1fr] gap-2">
        {/* A <div> with label-for, not a wrapping <label>: a click in the open list would reach the label and reopen it */}
        <div className="min-w-0">
          <label htmlFor="transfer-vehicle" className="label">
            Vehicle (e-Way Bill Part B)
          </label>
          <SearchSelect id="transfer-vehicle" large placeholder="Select vehicle…" value={vehicleId} onChange={setVehicleId} options={vehicleOptions} />
          {vehicleList.isError ? (
            <span className="mt-1 block text-xs text-red-700" role="alert">
              The vehicle list did not load. Check the connection and try again.
              <ErrorRef error={vehicleList.error} />
            </span>
          ) : (
            vehicleList.isSuccess &&
            !vehicles.length && (
              <span className="mt-1 block text-xs text-slate-700" role="note">
                No vehicles on record yet. Ask the supervisor.
              </span>
            )
          )}
        </div>
        <label className="block">
          <span className="label">Distance km</span>
          <NumberInput large inputMode="numeric" min={1} value={distance} onChange={(e) => setDistance(e.target.value)} placeholder="Road km" />
        </label>
      </div>
      {vehicle && (
        <div>
          <span className="label">Vehicle taken from (yard)</span>
          <YardPicker label="Vehicle taken from (yard)" value={yardId} onChange={setYardId} recordedId={vehicle.currentYardId} />
          {yardId && vehicle.currentYardId && yardId !== vehicle.currentYardId && (
            <p className="mt-1.5 text-xs text-amber-700">
              {vehicle.regNumber} is recorded at {yards.find((y) => y.id === vehicle.currentYardId)?.name}. Fine if it was moved: the office sees a location mismatch.
            </p>
          )}
        </div>
      )}
      <label className="block">
        <span className="label">Notes (optional)</span>
        <input className="input min-h-[48px]" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Top-up World Market for the Lulu order" />
      </label>
      <Button size="xl" variant="success" className="w-full" onClick={() => void submit()} disabled={!ready} busy={dispatch.isPending} busyLabel="Dispatching…">
        <Truck className="h-5 w-5" /> Dispatch · challan + e-Way Bill
      </Button>
      {lines.length > 0 && !(Number(distance) > 0) && <p className="-mt-3 text-center text-xs text-slate-600">Enter the road distance in km for the e-Way Bill.</p>}
    </section>
  );
}
