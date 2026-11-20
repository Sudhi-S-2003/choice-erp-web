// Godown-to-godown (G2G) stock transfers under a delivery challan. Business rule (14 Oct):
// challans are used only for these transfers; the move also gets an e-Way Bill like every
// vehicle movement. Dispatch takes stock out of the sending godown; the receiving godown
// confirms receipt to land it there as the same batch.
import { ArrowRight, ArrowRightLeft, PackageCheck, Plus, Trash2, Truck } from 'lucide-react';
import { useId, useState } from 'react';
import { Combobox, tokenMatch } from '../../components/Combobox';
import { countOf, shortName } from '../../lib/format';
import { SyncChip } from '../../components/Offline';
import { SearchSelect, type SelectOption } from '../../components/SearchSelect';
import { Badge, Button, NumberInput, Select, cx } from '../../components/ui';
import { PageLoadingIndicator } from '../../components/LoadingStates';
import { Pagination } from '../../components/Pagination';
import { YardPicker } from '../../components/YardPicker';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useBillingLookups, useGodowns, useItems, useTransferVehicles, useYards } from '../../hooks/useApi';
import { useTransfer } from '../../hooks/useGodownPages';
import { useTransferPage } from '../../hooks/usePagedLists';
import { usePageState, usePager } from '../../hooks/usePager';
import { PhoneCardsSkeleton, PhoneReadProblem, readProblem } from './PhoneSkeletons';
import { round3 } from '../../lib/calc';
import { formatDateTime, formatExpiry, formatINR, formatQty } from '../../lib/format';
import { shortGodown } from '../../lib/godown';
import { MobileHeader, MobileSheet } from '../../layouts/Layouts';
import type { ApiTransfer } from '../../api/inventory';
import { toTransferView } from '../../api/inventoryViews';
import type { TransferView } from '../../domain/transfers';
import type { ItemView } from '../../domain/views';
import { confirm } from '../../store/confirm';
import { queued, useOutbox, useQueuedAction } from '../../store/outbox';
import { toast } from '../../store/toast';
import { TransferDocuments } from '../documents/Downloads';
import { groupEwb } from '../documents/Sheets';
import { TallyChip } from '../../components/TallyChip';

interface Line {
  batchId: string;
  qty: number;
}

export default function Transfers() {
  const actor = useActor();
  // Dispatching and receiving are inventory:transfer's: anyone else who opens the desk sees the transfers read-only
  const canMove = actor.can(DESK_ACCESS.transferWork);
  const lookups = useBillingLookups();
  // A1: transfers stay within the open company: its active godowns only.
  const { data: allGodowns = [] } = useGodowns();
  const godowns = allGodowns.filter((g) => g.active !== false);
  const { data: items = [] } = useItems('');
  // The godown's own vehicle list (inventory:transfer): the fleet lists are dispatch's
  const vehicleList = useTransferVehicles();
  const vehicles = vehicleList.data ?? [];
  // On the road: a short working list read whole (every one in transit, up to the service's 100 a page) and paged here.
  // Received: the history, read a page at a time from the server.
  const road = useTransferPage({ page: 1, limit: 100, status: 'IN_TRANSIT' });
  const inTransit = road.data?.rows ?? [];
  const roadPager = usePager(inTransit, '', 10);
  const hist = usePageState('', 10);
  const history = useTransferPage({ page: hist.page, limit: hist.pageSize, status: 'RECEIVED' });
  const received = history.data?.rows ?? [];
  const historyRefreshing = history.isFetching && !history.isLoading;
  // The first two active godowns until the person picks others (the godowns load from the API)
  const [pickedFrom, setFromId] = useState('');
  const [pickedTo, setToId] = useState('');
  const fromId = godowns.some((g) => g.id === pickedFrom) ? pickedFrom : (godowns[0]?.id ?? '');
  const toId = pickedTo !== fromId && godowns.some((g) => g.id === pickedTo) ? pickedTo : (godowns.find((g) => g.id !== fromId)?.id ?? '');
  const [itemId, setItemId] = useState<string | null>(null);
  const [batchId, setBatchId] = useState<string | null>(null);
  const [qty, setQty] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [vehicleId, setVehicleId] = useState('');
  const [yardId, setYardId] = useState('');
  const { data: yards = [] } = useYards();
  const queuedTransfers = useOutbox((s) => s.items).filter((i) => i.op === 'createTransfer');
  // The road distance for the e-Way Bill: the person enters it for each transfer (no distance is assumed)
  const [distance, setDistance] = useState('');
  const [notes, setNotes] = useState('');
  // The transfer just dispatched, as the service answered it: lines, value and e-Way Bill (a list row carries none of them)
  const [latestRaw, setLatestRaw] = useState<ApiTransfer | null>(null);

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
      `Dispatch ${countOf(lines.length, 'batch', 'batches')} ${shortGodown(godowns.find((g) => g.id === fromId)?.name ?? '')} → ${shortGodown(godowns.find((g) => g.id === toId)?.name ?? '')} on ${vehicles.find((v) => v.id === vehicleId)?.regNumber ?? ''}`,
      ['transfer:new'],
    ),
  );
  const vehicle = vehicles.find((v) => v.id === vehicleId);
  const godownName = (id: string) => godowns.find((g) => g.id === id)?.name ?? '';
  // Dispatch mints the e-Way Bill and takes the stock out of the sending godown: asked first
  const submit = async () => {
    const ok = await confirm({
      title: `Dispatch ${countOf(lines.length, 'batch', 'batches')} to ${shortGodown(godownName(toId))}?`,
      message: `A delivery challan and an e-Way Bill are made for ${vehicle?.regNumber ?? 'the vehicle'} over ${distance} km, and the stock leaves ${shortGodown(godownName(fromId))} now. The e-Way Bill cannot be taken back from here.`,
      confirmLabel: 'Dispatch with e-Way Bill',
      tone: 'warning',
    });
    if (!ok) return;
    dispatch.mutate(undefined, {
      onQueued: reset,
      onSuccess: (t) => {
        toast.success(`${t.challanNo} dispatched${t.ewayBill ? ` with e-Way Bill ${groupEwb(t.ewayBill.ewbNo)}` : ''}. Download the challan from the card at the top.`);
        reset();
        setLatestRaw(t);
      },
    });
  };

  // An estimate from the item master's last purchase rate: only when every line's item came with its cost (the godown
  // has no cost view, so its items carry none); the challan itself is valued by the service at dispatch
  const rates = lines.map((l) => batchInfo(l.batchId)?.item.lastPurchaseRate ?? 0);
  const lineValue = rates.every((r) => r > 0) ? lines.reduce((s, l, i) => s + l.qty * rates[i], 0) : null;
  // The one just dispatched stays at the top until the list shows it received (it left the transfers on the road)
  const latest = latestRaw ? toTransferView(latestRaw, lookups) : null;
  const latestReceived = !!latest && !!road.data && !road.isFetching && road.data.total <= inTransit.length && !inTransit.some((t) => t.id === latest.id);
  const onRoadCount = road.data?.total ?? inTransit.length;
  const ready = lines.length > 0 && !!vehicleId && !!yardId && Number(distance) > 0 && fromId !== toId;
  const roadProblem = readProblem(road);
  const historyProblem = readProblem(history);
  // A vehicle on a trip, another transfer or under maintenance stays on the list, greyed, with what it is on
  const vehicleOptions: SelectOption[] = vehicles.map((v) => ({
    value: v.id,
    label: `${v.regNumber} · ${v.yardName ?? 'no yard'}`,
    hint: [v.model, v.busy].filter(Boolean).join(' · '),
    disabled: !!v.busy,
  }));

  return (
    <>
      <MobileHeader subtitle="Godown · G2G transfer" title="Godown transfers" />
      <MobileSheet wide>
        <div className="space-y-5">
          {latest && !latestReceived && (
            <section className="card space-y-3 border-l-4 border-emerald-500 p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-emerald-800">
                <PackageCheck className="h-5 w-5" /> {latest.challanNo} is on the road
              </div>
              <div className="text-xs text-slate-600">
                {latest.ewayBill ? (
                  <>
                    e-Way Bill <span className="font-mono">{groupEwb(latest.ewayBill.ewbNo)}</span> · Part B {latest.ewayBill.vehicleNo}.{' '}
                  </>
                ) : null}
                Print the challan for the driver.
              </div>
              <TransferDocuments transfer={latest} size="lg" />
            </section>
          )}

          {canMove && (
          <section className="card space-y-5 p-5">
            <p className="-mt-1 text-sm text-slate-600">Move stock between godowns on a delivery challan. An e-Way Bill is generated with the vehicle as Part B.</p>
            <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
              <GodownPick label="From" godowns={godowns} value={fromId} onChange={switchFrom} />
              <ArrowRight className="mb-3.5 h-5 w-5 text-slate-600" />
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
                      <span className="font-mono text-xs text-slate-600">{i.sku}</span>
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
                      aria-pressed={batchId === b.id}
                      onClick={() => setBatchId(b.id)}
                      className={cx(
                        'flex min-h-[48px] w-full items-center justify-between rounded-lg border px-3 text-left text-sm disabled:opacity-40',
                        batchId === b.id ? 'border-blue-500 bg-blue-50' : 'border-slate-200 bg-white',
                      )}
                    >
                      <span>
                        <span className="font-mono font-semibold">{b.batchNumber}</span>
                        <span className="ml-2 text-xs text-slate-600">Exp {formatExpiry(b.expiryDate)}</span>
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
                  const info = batchInfo(l.batchId)!;
                  return (
                    <li key={l.batchId} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                      <div className="min-w-0">
                        <div className="break-words font-medium">{info.item.name}</div>
                        <div className="break-words text-xs text-slate-600">
                          Batch {info.batch.batchNumber} · {formatQty(l.qty, info.item.uomPrecision)} {info.item.primaryUom}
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
          )}

          <section>
            <h2 className="mb-2 flex items-center gap-2 px-1 text-sm font-semibold text-slate-900">
              <ArrowRightLeft className="h-4 w-4" /> In transit {!road.isLoading && <Badge tone={onRoadCount ? 'amber' : 'slate'}>{onRoadCount}</Badge>}
            </h2>
            {queuedTransfers.map((i) => (
              <div key={i.id} className="card mb-3 flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
                <span className="min-w-0">{i.label}</span>
                <SyncChip refKey="transfer:new" />
              </div>
            ))}
            {roadProblem === 'loading' ? (
              <PhoneCardsSkeleton cards={2} label="Loading transfers on the road…" />
            ) : roadProblem === 'offline' || roadProblem === 'failed' ? (
              <PhoneReadProblem problem={roadProblem} query={road} what="the transfers on the road" />
            ) : inTransit.length === 0 ? (
              <p className="card p-4 text-sm text-slate-600">
                Nothing on the road between godowns.{canMove && ' A transfer you dispatch above shows here until the other godown confirms it.'}
              </p>
            ) : (
              <div className="relative">
                <div className="space-y-3">
                  {roadPager.rows.map((t) => (
                    <TransferCard key={t.id} t={t} actorId={actor.id} canMove={canMove} />
                  ))}
                </div>
                {/* The history bar below takes the [ ] keys only when this list fits on one page */}
                <Pagination {...roadPager.bar} noun="transfers on the road" />
              </div>
            )}
          </section>

          {(history.isLoading || received.length > 0) && (
            <section>
              <h2 className="mb-2 flex items-center gap-2 px-1 text-sm font-semibold text-slate-900">
                Received {history.data && history.data.total > 0 && <Badge tone="emerald">{history.data.total.toLocaleString('en-IN')}</Badge>}
              </h2>
              {history.isLoading ? (
                <PhoneCardsSkeleton cards={2} label="Loading received transfers…" />
              ) : (
                <div className="relative">
                  <PageLoadingIndicator active={historyRefreshing} />
                  <div className="space-y-3">
                    {received.map((t) => (
                      <TransferCard key={t.id} t={t} actorId={actor.id} canMove={canMove} />
                    ))}
                  </div>
                  <Pagination
                    page={hist.page}
                    pageSize={hist.pageSize}
                    total={history.data?.total ?? 0}
                    onPageChange={hist.setPage}
                    onPageSizeChange={hist.setPageSize}
                    noun="received transfers"
                    loading={historyRefreshing}
                    keyboard={roadPager.total <= roadPager.pageSize}
                  />
                </div>
              )}
            </section>
          )}
          {(historyProblem === 'offline' || historyProblem === 'failed') && <PhoneReadProblem problem={historyProblem} query={history} what="the received transfers" />}
        </div>
      </MobileSheet>
    </>
  );
}

function GodownPick({ label, godowns, value, onChange }: { label: string; godowns: { id: string; name: string }[]; value: string; onChange: (id: string) => void }) {
  const id = useId();
  // A <div> with label-for, not a wrapping <label>: a click in the open list would reach the label and reopen it
  return (
    <div className="block">
      <label htmlFor={id} className="label">
        {label}
      </label>
      <Select id={id} large className="font-semibold" value={value} onChange={onChange} options={godowns.map((g) => ({ value: g.id, label: g.name }))} />
    </div>
  );
}

/**
 * One transfer on the road or received. A list row has no lines and no e-Way Bill, so the card reads the transfer whole
 * (GET /inventory/transfers/:id) for its line summary, its value and its documents: the challan is never built from a row.
 */
function TransferCard({ t: row, actorId, canMove }: { t: TransferView; actorId: string; canMove: boolean }) {
  const [yardId, setYardId] = useState('');
  const { data: yards = [] } = useYards();
  const detail = useTransfer(row.id);
  const t = detail.data?.transfer ?? row;
  const linesProblem = readProblem(detail);
  // D: the receiving godown says where the vehicle is parked; offline, the receipt waits in the outbox.
  const receive = useQueuedAction(() =>
    queued('receiveTransfer', [t.id, yardId, actorId], `Receive ${t.challanNo} at ${shortGodown(t.to.name)}, vehicle parked at ${yards.find((y) => y.id === yardId)?.name ?? ''}`, [`transfer:${t.id}`]),
  );
  const pending = useOutbox((s) => s.items.some((i) => i.op === 'receiveTransfer' && i.refs.includes(`transfer:${t.id}`)));
  const receivable = canMove && t.status === 'IN_TRANSIT' && !pending;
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
          {detail.data ? (
            <div className="text-xs text-slate-600">{t.lines.map((l) => `${formatQty(l.qty, l.item.uomPrecision)} ${l.item.primaryUom} ${l.item.name}`).join(' · ')}</div>
          ) : linesProblem === 'loading' ? (
            <span role="status" className="mt-1 block h-3 w-40 animate-pulse rounded bg-slate-200/80 motion-reduce:animate-none">
              <span className="sr-only">Loading the challan's lines…</span>
            </span>
          ) : null}
          <div className="text-xs text-slate-600">
            Sent {formatDateTime(t.createdAt)} by {t.createdByUser ? shortName(t.createdByUser.fullName) : '—'}
            {t.receivedAt && ` · received ${formatDateTime(t.receivedAt)} by ${t.receivedByUser ? shortName(t.receivedByUser.fullName) : '—'}`}
            {t.ewayBill && ` · EWB ${groupEwb(t.ewayBill.ewbNo)}`}
          </div>
          {t.takenFromYard && (
            <div className="text-xs text-slate-600">
              Vehicle taken from {t.takenFromYard}
              {t.parkedAtYard && ` · parked at ${t.parkedAtYard}`}
            </div>
          )}
        </div>
        {/* The challan's value only when the answer carried it (inventory:transfer or the cost view): never a ₹0.00 */}
        {detail.data?.valued && <div className="text-right text-sm font-semibold tabular-nums">{formatINR(t.totalValue)}</div>}
      </div>
      {(linesProblem === 'offline' || linesProblem === 'failed') && <PhoneReadProblem problem={linesProblem} query={detail} what={`the lines and documents of ${row.challanNo}`} />}
      {receivable && (
        <div>
          <span className="label">Vehicle parked at (yard)</span>
          <YardPicker label="Vehicle parked at (yard)" value={yardId} onChange={setYardId} />
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Built from the transfer read whole: its lines on the challan, and the e-Way Bill when it has one */}
        {detail.data && <TransferDocuments transfer={detail.data.transfer} size="lg" />}
        {receivable && (
          <Button
            variant="success"
            size="lg"
            disabled={!yardId}
            busy={receive.isPending}
            busyLabel="Confirming…"
            onClick={() => receive.mutate(undefined, { onSuccess: (r) => toast.success(`${r.challanNo} received at ${t.to.name}; stock added. Vehicle parked at ${r.parkedAtYard}.`) })}
          >
            <PackageCheck className="h-4 w-4" /> Confirm received at {shortGodown(t.to.name)}
          </Button>
        )}
      </div>
    </div>
  );
}
