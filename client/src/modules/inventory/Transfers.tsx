// Godown-to-godown (G2G) stock transfers under a delivery challan. Business rule (14 Oct):
// challans are used only for these transfers; the move also gets an e-Way Bill like every
// vehicle movement. Dispatch takes stock out of the sending godown; the receiving godown
// confirms receipt to land it there as the same batch.
import { activeGodowns } from '../../services/lookups';
import { ArrowRight, ArrowRightLeft, PackageCheck, Plus, Trash2, Truck } from 'lucide-react';
import { useState } from 'react';
import { Combobox, tokenMatch } from '../../components/Combobox';
import { shortName } from '../../components/RoleSwitcherBar';
import { SyncChip } from '../../components/Offline';
import { Badge, Button, cx } from '../../components/ui';
import { YardPicker } from '../../components/YardPicker';
import { useActor } from '../../hooks/useActor';
import { useFleet, useGodowns, useItems, useTransfers, useYards } from '../../hooks/useApi';
import { round3 } from '../../lib/calc';
import { formatDateTime, formatExpiry, formatINR, formatQty } from '../../lib/format';
import { shortGodown } from '../../lib/godown';
import { MobileHeader, MobileSheet } from '../../layouts/Layouts';
import type { TransferView } from '../../services/transfers';
import type { ItemView } from '../../services/views';
import { queued, useOutbox, useQueuedAction } from '../../store/outbox';
import { toast } from '../../store/toast';
import { TransferDocuments } from '../documents/Downloads';
import { groupEwb } from '../documents/Sheets';
import { TallyChip } from '../../components/TallyChip';

interface Line {
  batchId: string;
  qty: number;
}

/** Road distance between a company's Trivandrum godowns (CTL: Chackai ↔ World Market), editable per transfer. */
const DEFAULT_DISTANCE_KM = '4';

export default function Transfers() {
  const actor = useActor();
  // A1: transfers stay within the open company: its active godowns only.
  const { data: allGodowns = [] } = useGodowns();
  const godowns = allGodowns.filter((g) => g.active !== false);
  const { data: items = [] } = useItems('');
  const { data: fleet } = useFleet();
  const { data: transfers = [] } = useTransfers();
  const [fromId, setFromId] = useState(() => activeGodowns()[0]?.id ?? '');
  const [toId, setToId] = useState(() => activeGodowns()[1]?.id ?? '');
  const [itemId, setItemId] = useState<string | null>(null);
  const [batchId, setBatchId] = useState<string | null>(null);
  const [qty, setQty] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [vehicleId, setVehicleId] = useState('');
  const [yardId, setYardId] = useState('');
  const { data: yards = [] } = useYards();
  const queuedTransfers = useOutbox((s) => s.items).filter((i) => i.op === 'createTransfer');
  const [distance, setDistance] = useState(DEFAULT_DISTANCE_KM);
  const [notes, setNotes] = useState('');
  const [latestId, setLatestId] = useState<string | null>(null);

  const batchInfo = (id: string) => {
    for (const i of items) {
      const b = i.batches.find((x) => x.id === id);
      if (b) return { item: i, batch: b };
    }
    return null;
  };
  const free = (id: string) => {
    const info = batchInfo(id);
    if (!info) return 0;
    const b = info.batch;
    const added = lines.filter((l) => l.batchId === id).reduce((s, l) => s + l.qty, 0);
    return round3(b.qtyPhysical - b.qtyReservedInProgress - b.qtyQuarantinedDamaged - added);
  };

  const item = items.find((i) => i.id === itemId) ?? null;
  const batches = (item?.batches.filter((b) => b.godownId === fromId) ?? []).sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
  const q = Number(qty);
  const qtyError =
    batchId && qty !== ''
      ? q <= 0 || q > free(batchId)
        ? `Enter up to ${formatQty(free(batchId), item?.uomPrecision ?? 0)}`
        : item?.uomPrecision === 0 && !Number.isInteger(q)
          ? 'Whole units only'
          : null
      : null;

  const switchFrom = (id: string) => {
    setFromId(id);
    if (toId === id) setToId(godowns.find((g) => g.id !== id)?.id ?? '');
    setLines([]);
    setItemId(null);
    setBatchId(null);
  };

  const addLine = () => {
    if (!batchId || qtyError || !q) return;
    setLines((ls) => (ls.some((l) => l.batchId === batchId) ? ls.map((l) => (l.batchId === batchId ? { ...l, qty: round3(l.qty + q) } : l)) : [...ls, { batchId, qty: q }]));
    setQty('');
    setItemId(null);
    setBatchId(null);
  };

  const reset = () => {
    setLines([]);
    setNotes('');
    setVehicleId('');
    setYardId('');
  };
  // D: the dispatcher says which yard the vehicle was taken from; offline, the dispatch waits in the outbox.
  const dispatch = useQueuedAction(() =>
    queued(
      'createTransfer',
      [{ fromGodownId: fromId, toGodownId: toId, vehicleId, takenFromYardId: yardId, distanceKm: Number(distance), notes, lines }, actor.id],
      `Dispatch ${lines.length} batch(es) ${shortGodown(godowns.find((g) => g.id === fromId)?.name ?? '')} → ${shortGodown(godowns.find((g) => g.id === toId)?.name ?? '')} on ${fleet?.vehicles.find((v) => v.id === vehicleId)?.regNumber ?? ''}`,
      ['transfer:new'],
    ),
  );
  const submit = () =>
    dispatch.mutate(undefined, {
      onQueued: reset,
      onSuccess: (t) => {
        toast.success(`${t.challanNo} dispatched with e-Way Bill ${groupEwb(t.ewayBill!.ewbNo)}. Download the challan below.`);
        reset();
        setLatestId(t.id);
      },
    });

  const lineValue = lines.reduce((s, l) => s + l.qty * (batchInfo(l.batchId)?.item.lastPurchaseRate ?? 0), 0);
  const inTransit = transfers.filter((t) => t.status === 'IN_TRANSIT');
  const received = transfers.filter((t) => t.status === 'RECEIVED').slice(0, 8);
  const latest = transfers.find((t) => t.id === latestId) ?? null;
  const ready = lines.length > 0 && !!vehicleId && !!yardId && Number(distance) > 0 && fromId !== toId;
  const vehicle = fleet?.vehicles.find((v) => v.id === vehicleId);

  return (
    <>
      <MobileHeader subtitle="Godown · G2G transfer" title="Godown transfers" />
      <MobileSheet wide>
        <div className="space-y-5">
          {latest && (
            <section className="card space-y-3 border-l-4 border-emerald-500 p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-emerald-800">
                <PackageCheck className="h-5 w-5" /> {latest.challanNo} is on the road
              </div>
              <div className="text-xs text-slate-500">
                e-Way Bill <span className="font-mono">{latest.ewayBill && groupEwb(latest.ewayBill.ewbNo)}</span> · Part B {latest.ewayBill?.vehicleNo}. Print the challan for the driver.
              </div>
              <TransferDocuments transfer={latest} size="lg" />
            </section>
          )}

          <section className="card space-y-5 p-5">
            <p className="-mt-1 text-sm text-slate-500">Move stock between godowns on a delivery challan. An e-Way Bill is generated with the vehicle as Part B.</p>
            <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
              <GodownPick label="From" godowns={godowns} value={fromId} onChange={switchFrom} />
              <ArrowRight className="mb-3.5 h-5 w-5 text-slate-400" />
              <GodownPick label="To" godowns={godowns.filter((g) => g.id !== fromId)} value={toId} onChange={setToId} />
            </div>

            <div className="space-y-3 rounded-xl bg-slate-50 p-3 ring-1 ring-inset ring-slate-200">
              <div>
                <span className="label">Product</span>
                <Combobox<ItemView>
                  options={items.filter((i) => i.batches.some((b) => b.godownId === fromId && free(b.id) > 0))}
                  value={item}
                  getKey={(i) => i.id}
                  getLabel={(i) => `${i.sku} — ${i.name}`}
                  filter={(i, query) => tokenMatch(query, i.sku, i.name)}
                  onSelect={(i) => {
                    setItemId(i.id);
                    const first = i.batches.filter((b) => b.godownId === fromId && free(b.id) > 0).sort((a, b) => a.expiryDate.localeCompare(b.expiryDate))[0];
                    setBatchId(first?.id ?? null);
                  }}
                  placeholder="Search item name or SKU…"
                  inputClassName="min-h-[48px] text-base"
                  renderOption={(i) => (
                    <div className="flex justify-between gap-2">
                      <span className="font-medium">{i.name}</span>
                      <span className="font-mono text-xs text-slate-400">{i.sku}</span>
                    </div>
                  )}
                />
              </div>
              {item && (
                <div className="space-y-2">
                  <span className="label">Batch (first expiry first)</span>
                  {batches.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      disabled={free(b.id) <= 0}
                      onClick={() => setBatchId(b.id)}
                      className={cx(
                        'flex min-h-[48px] w-full items-center justify-between rounded-lg border px-3 text-left text-sm disabled:opacity-40',
                        batchId === b.id ? 'border-blue-500 bg-blue-50' : 'border-slate-200 bg-white',
                      )}
                    >
                      <span>
                        <span className="font-mono font-semibold">{b.batchNumber}</span>
                        <span className="ml-2 text-xs text-slate-500">Exp {formatExpiry(b.expiryDate)}</span>
                      </span>
                      <span className="text-xs text-slate-600">
                        {formatQty(free(b.id), item.uomPrecision)} {item.primaryUom} free
                      </span>
                    </button>
                  ))}
                  <div className="flex gap-2">
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      className="input min-h-[48px] flex-1 text-base"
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
                  const info = batchInfo(l.batchId)!;
                  return (
                    <li key={l.batchId} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                      <div className="min-w-0">
                        <div className="truncate font-medium">{info.item.name}</div>
                        <div className="text-xs text-slate-500">
                          Batch {info.batch.batchNumber} · {formatQty(l.qty, info.item.uomPrecision)} {info.item.primaryUom}
                        </div>
                      </div>
                      <button type="button" className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600" aria-label="Remove line" onClick={() => setLines((ls) => ls.filter((x) => x.batchId !== l.batchId))}>
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </li>
                  );
                })}
                <li className="flex justify-between px-3 py-2 text-xs text-slate-500">
                  <span>{lines.length} batch(es) · challan value at cost</span>
                  <span className="font-semibold text-slate-800">{formatINR(lineValue)}</span>
                </li>
              </ul>
            )}

            <div className="grid grid-cols-[2fr_1fr] gap-2">
              <label className="block">
                <span className="label">Vehicle (e-Way Bill Part B)</span>
                <select className="input min-h-[48px]" value={vehicleId} onChange={(e) => setVehicleId(e.target.value)}>
                  <option value="">Select vehicle…</option>
                  {fleet?.vehicles.map((v) => (
                    <option key={v.id} value={v.id} disabled={!!v.activeTrip || !!v.activeTransfer}>
                      {v.regNumber} · {v.yardName ?? 'no yard'}
                      {v.activeTrip ? ` (on ${v.activeTrip.tripNumber})` : v.activeTransfer ? ` (on ${v.activeTransfer.challanNo})` : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="label">Distance km</span>
                <input type="number" min={1} className="input min-h-[48px]" value={distance} onChange={(e) => setDistance(e.target.value)} />
              </label>
            </div>
            {vehicle && (
              <div>
                <span className="label">Vehicle taken from (yard)</span>
                <YardPicker value={yardId} onChange={setYardId} recordedId={vehicle.currentYardId} />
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
            <Button size="xl" variant="success" className="w-full" onClick={submit} disabled={!ready || dispatch.isPending}>
              <Truck className="h-5 w-5" /> Dispatch · challan + e-Way Bill
            </Button>
          </section>

          <section>
            <h2 className="mb-2 flex items-center gap-2 px-1 text-sm font-semibold text-slate-900">
              <ArrowRightLeft className="h-4 w-4" /> In transit <Badge tone={inTransit.length ? 'amber' : 'slate'}>{inTransit.length}</Badge>
            </h2>
            {queuedTransfers.map((i) => (
              <div key={i.id} className="card mb-3 flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
                <span className="min-w-0">{i.label}</span>
                <SyncChip refKey="transfer:new" />
              </div>
            ))}
            {inTransit.length === 0 ? (
              <p className="card p-4 text-sm text-slate-400">Nothing on the road between godowns.</p>
            ) : (
              <div className="space-y-3">
                {inTransit.map((t) => (
                  <TransferCard key={t.id} t={t} actorId={actor.id} />
                ))}
              </div>
            )}
          </section>

          {received.length > 0 && (
            <section>
              <h2 className="mb-2 px-1 text-sm font-semibold text-slate-900">Recently received</h2>
              <div className="space-y-3">
                {received.map((t) => (
                  <TransferCard key={t.id} t={t} actorId={actor.id} />
                ))}
              </div>
            </section>
          )}
        </div>
      </MobileSheet>
    </>
  );
}

function GodownPick({ label, godowns, value, onChange }: { label: string; godowns: { id: string; name: string }[]; value: string; onChange: (id: string) => void }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      <select className="input min-h-[48px] font-semibold" value={value} onChange={(e) => onChange(e.target.value)}>
        {godowns.map((g) => (
          <option key={g.id} value={g.id}>
            {g.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function TransferCard({ t, actorId }: { t: TransferView; actorId: string }) {
  const [yardId, setYardId] = useState('');
  const { data: yards = [] } = useYards();
  // D: the receiving godown says where the vehicle is parked; offline, the receipt waits in the outbox.
  const receive = useQueuedAction(() =>
    queued('receiveTransfer', [t.id, yardId, actorId], `Receive ${t.challanNo} at ${shortGodown(t.to.name)}, vehicle parked at ${yards.find((y) => y.id === yardId)?.name ?? ''}`, [`transfer:${t.id}`]),
  );
  const pending = useOutbox((s) => s.items.some((i) => i.op === 'receiveTransfer' && i.refs.includes(`transfer:${t.id}`)));
  return (
    <div className="card space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-sm font-semibold">{t.challanNo}</span>
            <TallyChip kind="STOCK_TRANSFER" docId={t.id} />
            <Badge tone={t.status === 'IN_TRANSIT' ? 'amber' : 'emerald'}>{t.status === 'IN_TRANSIT' ? 'In transit' : 'Received'}</Badge>
            <SyncChip refKey={`transfer:${t.id}`} />
          </div>
          <div className="mt-0.5 text-sm">
            {shortGodown(t.from.name)} → {shortGodown(t.to.name)} · {t.vehicle.regNumber}
          </div>
          <div className="text-xs text-slate-500">
            {t.lines.map((l) => `${formatQty(l.qty, l.item.uomPrecision)} ${l.item.primaryUom} ${l.item.name}`).join(' · ')}
          </div>
          <div className="text-xs text-slate-400">
            Sent {formatDateTime(t.createdAt)} by {t.createdByUser ? shortName(t.createdByUser.fullName) : '—'}
            {t.receivedAt && ` · received ${formatDateTime(t.receivedAt)} by ${t.receivedByUser ? shortName(t.receivedByUser.fullName) : '—'}`}
            {t.ewayBill && ` · EWB ${groupEwb(t.ewayBill.ewbNo)}`}
          </div>
          {t.takenFromYard && (
            <div className="text-xs text-slate-400">
              Vehicle taken from {t.takenFromYard}
              {t.parkedAtYard && ` · parked at ${t.parkedAtYard}`}
            </div>
          )}
        </div>
        <div className="text-right text-sm font-semibold tabular-nums">{formatINR(t.totalValue)}</div>
      </div>
      {t.status === 'IN_TRANSIT' && !pending && (
        <div>
          <span className="label">Vehicle parked at (yard)</span>
          <YardPicker value={yardId} onChange={setYardId} />
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <TransferDocuments transfer={t} />
        {t.status === 'IN_TRANSIT' && !pending && (
          <Button
            variant="success"
            size="lg"
            disabled={!yardId || receive.isPending}
            onClick={() => receive.mutate(undefined, { onSuccess: (r) => toast.success(`${r.challanNo} received at ${r.to.name}; stock added. Vehicle parked at ${r.parkedAtYard}.`) })}
          >
            <PackageCheck className="h-4 w-4" /> Confirm received at {shortGodown(t.to.name)}
          </Button>
        )}
      </div>
    </div>
  );
}
