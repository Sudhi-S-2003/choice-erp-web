// Godown-to-godown (G2G) stock transfers under a delivery challan. Business rule (14 Oct):
// challans are used only for these transfers; the move also gets an e-Way Bill like every
// vehicle movement. Dispatch takes stock out of the sending godown; the receiving godown
// confirms receipt to land it there as the same batch.
// The e-Way Bill is compliance's, from the portal (0.2.0 D2-52, D5): inventory mints no number of its own.
// 0.2.0 step 2a-2: on the road and received each page by cursor (useServerList; the road list with its own keys, ?road.cursor=).
import { ArrowRight, ArrowRightLeft, PackageCheck, Plus, Trash2, Truck } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { countOf, shortName } from '../../lib/format';
import { SyncChip } from '../../components/Offline';
import { SearchSelect, type SelectOption } from '../../components/SearchSelect';
import { Badge, Button, NumberInput, Select, cx } from '../../components/ui';
import { PageLoadingIndicator } from '../../components/LoadingStates';
import { Pagination } from '../../components/Pagination';
import { YardPicker } from '../../components/YardPicker';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { namedIdsOf, useGodowns, useLookupsFor, useTransferVehicles, useYards } from '../../hooks/useApi';
import { useItemBatchesAt, useTransfer } from '../../hooks/useGodownPages';
import { ItemSearchField } from '../../components/ItemSearchField';
import type { ItemBatch } from '../../types';
import { useTransferPage } from '../../hooks/usePagedLists';
import { useServerList } from '../../hooks/useServerList';
import { PhoneCardsSkeleton, PhoneReadProblem, readProblem } from './PhoneSkeletons';
import { round3 } from '../../lib/calc';
import { formatINR, formatQty, countText } from '../../lib/format';
import { businessToday, formatExpiry, formatInstant } from '../../lib/time';
import { DateRangeField, isRangeSet } from '../../components/DateRangeField';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { oneOf, range } from '../../hooks/useListFilters';
import { shortGodown } from '../../lib/godown';
import { MobileHeader, MobileSheet } from '../../layouts/Layouts';
import type { ApiTransfer } from '../../api/inventory';
import { toTransferView } from '../../api/inventoryViews';
import { transferEwayWords, type TransferView } from '../../domain/transfers';
import type { ItemView } from '../../domain/views';
import { confirmFinal } from '../../store/confirm';
import { transferDispatchReview, transferReceiveReview } from './finalReviewsStock';
import { queued, useOutbox, useQueuedAction } from '../../store/outbox';
import { toast } from '../../store/toast';
import { DocumentButton } from '../../components/DocumentButton';
import { challanChoices, ewayBillDoc } from '../../lib/documentRefs';
import { TallyChip } from '../../components/TallyChip';
import { ANY_IN_TALLY, TALLY_OPTIONS, TALLY_STANDINGS, type TallyStanding } from '../../components/tallyFilter';
import { ErrorRef } from '../../components/messages';
import { batchLabel } from '../../domain/inventory';

interface Line {
  batchId: string;
  qty: number;
}

/** What a line shows (its product and batch as they were when it was added); kept apart, as `lines` is what is sent. */
type LineInfo = Record<string, { item: ItemView; batch: ItemBatch }>;
const NO_BATCHES: ItemBatch[] = [];

export default function Transfers() {
  const actor = useActor();
  // Dispatching and receiving are inventory:transfer's: anyone else who opens the desk sees the transfers read-only
  const canMove = actor.can(DESK_ACCESS.transferWork);
  // A1: transfers stay within the open company: its active godowns only.
  const { data: allGodowns = [] } = useGodowns();
  const godowns = allGodowns.filter((g) => g.active !== false);
  // The godown's own vehicle list (inventory:transfer): the fleet lists are dispatch's
  const vehicleList = useTransferVehicles();
  const vehicles = vehicleList.data ?? [];
  // On the road, and received (the history): each a page at a time from the server by cursor, newest first (the route's one
  // sort); the road list keeps its own keys in the address (?road.cursor=, ?road.size=)
  const roadList = useServerList({ filters: {}, sorts: ['createdAt'] as const, sort: { by: 'createdAt', order: 'desc' }, prefix: 'road', defaultSize: 10 });
  const road = useTransferPage({ ...roadList.query, status: 'IN_TRANSIT' });
  const inTransit = road.data?.rows ?? [];
  // The history between two business days (the day the transfer was made), asked of the server
  // In the address (27 Nov 2026: lost on refresh and Back before), with its cursor and size
  const f = useServerList({ filters: { sent: range('sentFrom', 'sentTo'), tally: oneOf(TALLY_STANDINGS) }, sorts: ['createdAt'] as const, sort: { by: 'createdAt', order: 'desc' }, defaultSize: 10 });
  const sent = f.values.sent;
  const narrowed = isRangeSet(sent) || !!f.values.tally;
  const history = useTransferPage({ ...f.query, status: 'RECEIVED', tally: f.values.tally || undefined, from: sent.from, to: sent.to });
  const received = history.data?.rows ?? [];
  const receivedCount = f.count(history.data);
  const historyRefreshing = history.isFetching && !history.isLoading;
  // The first two active godowns until the person picks others (the godowns load from the API)
  const [pickedFrom, setFromId] = useState('');
  const [pickedTo, setToId] = useState('');
  const fromId = godowns.some((g) => g.id === pickedFrom) ? pickedFrom : (godowns[0]?.id ?? '');
  const toId = pickedTo !== fromId && godowns.some((g) => g.id === pickedTo) ? pickedTo : (godowns.find((g) => g.id !== fromId)?.id ?? '');
  // The product is searched on the server as you type, and only its batches in the sending godown are read (29 Nov 2026:
  // every item and every batch of the book were read before)
  const [item, setItem] = useState<ItemView | null>(null);
  const [batchId, setBatchId] = useState<string | null>(null);
  const [qty, setQty] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [lineInfo, setLineInfo] = useState<LineInfo>({});
  const [vehicleId, setVehicleId] = useState('');
  const [yardId, setYardId] = useState('');
  const { data: yards = [] } = useYards();
  const queuedTransfers = useOutbox((s) => s.items).filter((i) => i.op === 'createTransfer');
  // The road distance for the e-Way Bill: the person enters it for each transfer (no distance is assumed)
  const [distance, setDistance] = useState('');
  const [notes, setNotes] = useState('');
  // The transfer just dispatched, as the service answered it: lines, value and e-Way Bill (a list row carries none of them)
  const [latestRaw, setLatestRaw] = useState<ApiTransfer | null>(null);
  // The names the one just dispatched shows, read by id (0.2.0 B2: no item directory)
  const lookups = useLookupsFor(useMemo(() => (latestRaw ? namedIdsOf(latestRaw, toTransferView) : {}), [latestRaw]));

  // First expiry first: the server's own order
  const batchesQ = useItemBatchesAt(item?.id, fromId, canMove);
  const batches = batchesQ.data ?? NO_BATCHES;
  const free = (id: string) => {
    const b = batches.find((x) => x.id === id) ?? lineInfo[id]?.batch;
    if (!b) return 0;
    const added = lines.filter((l) => l.batchId === id).reduce((s, l) => s + l.qty, 0);
    return round3(b.qtyPhysical - b.qtyReservedInProgress - b.qtyQuarantinedDamaged - added);
  };
  // A product with nothing free in the sending godown is listed but cannot be chosen
  const nothingFree = useCallback((i: ItemView) => ((i.stock.find((s) => s.godownId === fromId)?.available ?? 0) > 0 ? null : 'Nothing free in this godown'), [fromId]);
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

  const switchFrom = (id: string) => {
    setFromId(id);
    if (toId === id) setToId(godowns.find((g) => g.id !== id)?.id ?? '');
    setLines([]);
    setLineInfo({});
    setItem(null);
    setBatchId(null);
  };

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
  // Dispatch takes the stock out of the sending godown and asks compliance for the e-Way Bill (0.2.0 D2-52, D5): checked, then the review (D2-50). An outbox
  // write: the screen's own button shows it sending
  const submit = async () => {
    if (!ready) return;
    const review = transferDispatchReview(
      { from: shortGodown(godownName(fromId)), to: shortGodown(godownName(toId)), vehicle: vehicle?.regNumber ?? '', distanceKm: Number(distance), value: lineValue },
      lines.map((l) => {
        const info = lineInfo[l.batchId];
        return { name: info?.item.name ?? '', precision: info?.item.uomPrecision ?? 0, uom: info?.item.primaryUom ?? '', batch: info ? batchLabel(info.batch) : '', qty: l.qty };
      }),
    );
    if (!(await confirmFinal(review))) return;
    dispatch.mutate(undefined, {
      onQueued: reset,
      onSuccess: (t) => {
        toast.success(`${t.challanNo} dispatched: ${transferEwayWords(toTransferView(t, lookups).ewayBill).text}. Print the challan from the card at the top.`);
        reset();
        setLatestRaw(t);
      },
    });
  };

  // An estimate from the item master's last purchase rate: only when every line's item came with its cost (the godown
  // has no cost view, so its items carry none); the challan itself is valued by the service at dispatch
  const rates = lines.map((l) => lineInfo[l.batchId]?.item.lastPurchaseRate ?? 0);
  const lineValue = rates.every((r) => r > 0) ? lines.reduce((s, l, i) => s + l.qty * rates[i], 0) : null;
  // The one just dispatched stays at the top until the list shows it received (it left the transfers on the road)
  const latest = latestRaw ? toTransferView(latestRaw, lookups) : null;
  // The whole road list on this one page (no page before it, none after) and the one just dispatched not in it
  const roadWhole = !roadList.cursor && !road.data?.nextCursor;
  const latestReceived = !!latest && !!road.data && !road.isFetching && roadWhole && !inTransit.some((t) => t.id === latest.id);
  const roadCount = roadList.count(road.data);
  const onRoadCount = roadCount.total ?? inTransit.length;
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
                {/* compliance's real e-Way Bill (0.2.0 D2-52, D5), or pending while the portal answers */}
                <EwayLine ewb={latest.ewayBill} />. Print the challan for the driver.
              </div>
              <div className="flex flex-wrap gap-2">
                <DocumentButton size="lg" label="Delivery challan" title={`Delivery challan ${latest.challanNo}`} doc={challanChoices(latest.id)} access={DESK_ACCESS.transferChallanPdf} />
                <EwayPdfButton ewb={latest.ewayBill} />
              </div>
            </section>
          )}

          {canMove && (
          <section className="card space-y-5 p-5">
            <p className="-mt-1 text-sm text-slate-600">Move stock between godowns on a delivery challan. Every transfer gets its e-Way Bill from the e-Way Bill portal (outward, for own use), the vehicle as Part B.</p>
            <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
              <GodownPick label="From" godowns={godowns} value={fromId} onChange={switchFrom} />
              <ArrowRight className="mb-3.5 h-5 w-5 text-slate-600" />
              <GodownPick label="To" godowns={godowns.filter((g) => g.id !== fromId)} value={toId} onChange={setToId} />
            </div>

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
                  godownId={fromId}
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
          )}

          <section>
            <h2 className="mb-2 flex items-center gap-2 px-1 text-sm font-semibold text-slate-900">
              <ArrowRightLeft className="h-4 w-4" /> In transit {!road.isLoading && <Badge tone={onRoadCount ? 'amber' : 'slate'}>{countText(onRoadCount, roadCount.capped)}</Badge>}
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
            ) : onRoadCount === 0 ? (
              <p className="card p-4 text-sm text-slate-600">
                Nothing on the road between godowns.{canMove && ' A transfer you dispatch above shows here until the other godown confirms it.'}
              </p>
            ) : (
              <div className="relative">
                <div className="space-y-3">
                  {inTransit.map((t) => (
                    <TransferCard key={t.id} t={t} actorId={actor.id} canMove={canMove} />
                  ))}
                </div>
                {/* The history bar below takes the [ ] keys only when this list fits on one page */}
                <Pagination {...roadList.bar(road.data, road.isFetching)} noun="transfers on the road" />
              </div>
            )}
          </section>

          {(history.isLoading || received.length > 0 || narrowed) && (
            <section>
              <h2 className="mb-2 flex items-center gap-2 px-1 text-sm font-semibold text-slate-900">
                Received {!!receivedCount.total && <Badge tone="emerald">{countText(receivedCount.total, receivedCount.capped)}</Badge>}
              </h2>
              <DateRangeField label="Sent" placeholder="Sent any day" value={sent} onChange={(r) => f.set('sent', r)} max={businessToday()} large className="mb-3" />
              <Select large ariaLabel="Tally status" value={f.values.tally} onChange={(t) => f.set('tally', t as TallyStanding | '')} options={[{ value: '', label: ANY_IN_TALLY }, ...TALLY_OPTIONS]} className="mb-3" />
              {narrowed && !history.isLoading && received.length === 0 && (
                <div className="card">
                  <FilteredEmpty compact filtered noun="received transfers" onClear={f.clear} empty={{ title: 'No transfer has been received.' }} />
                </div>
              )}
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
                  <Pagination {...f.bar(history.data, historyRefreshing)} noun="received transfers" keyboard={roadWhole} />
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
 * (GET /inventory/transfers/:id) for its line summary and value; its challan is inventory's PDF, opened by the transfer's id.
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
            Sent {formatInstant(t.createdAt)} by {t.createdByUser ? shortName(t.createdByUser.fullName) : '—'}
            {t.receivedAt && ` · received ${formatInstant(t.receivedAt)} by ${t.receivedByUser ? shortName(t.receivedByUser.fullName) : '—'}`}
            {' · '}
            <EwayLine ewb={t.ewayBill} />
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
        {/* The challan is inventory's one PDF (0.2.0 D2-48); the transfer's e-Way Bill is compliance's (0.2.0 D2-52, D5) */}
        <DocumentButton size="lg" label="Delivery challan" title={`Delivery challan ${row.challanNo}`} doc={challanChoices(row.id)} access={DESK_ACCESS.transferChallanPdf} />
        <EwayPdfButton ewb={t.ewayBill} />
        {receivable && (
          <Button
            variant="success"
            size="lg"
            disabled={!yardId}
            busy={receive.isPending}
            busyLabel="Confirming…"
            onClick={async () => {
              // D2-50: the yard first (the button is off without it), then the review
              if (!yardId) return;
              const review = transferReceiveReview(
                { challanNo: t.challanNo, from: shortGodown(t.from.name), to: shortGodown(t.to.name), yard: yards.find((y) => y.id === yardId)?.name ?? '' },
                t.lines.map((l) => ({ name: l.item.name, precision: l.item.uomPrecision, uom: l.item.primaryUom, batch: l.batch ? batchLabel(l.batch) : '', qty: l.qty })),
              );
              if (!(await confirmFinal(review))) return;
              receive.mutate(undefined, { onSuccess: (r) => toast.success(`${r.challanNo} received at ${t.to.name}; stock added. Vehicle parked at ${r.parkedAtYard}.`) });
            }}
          >
            <PackageCheck className="h-4 w-4" /> Confirm received at {shortGodown(t.to.name)}
          </Button>
        )}
      </div>
    </div>
  );
}

/** A transfer's e-Way Bill in words (0.2.0 D2-52, D5): compliance's real number and its state, or pending while it is asked. */
function EwayLine({ ewb }: { ewb: TransferView['ewayBill'] }) {
  const w = transferEwayWords(ewb);
  return <span className={cx(w.tone === 'emerald' && 'text-emerald-800', w.tone === 'amber' && 'text-amber-800', w.tone === 'rose' && 'text-rose-700')}>{w.text}</span>;
}

/** The transfer's e-Way Bill as compliance prints it (GET /compliance/eway-bills/:id/pdf), once the portal has given its number. */
function EwayPdfButton({ ewb }: { ewb: TransferView['ewayBill'] }) {
  if (!ewb?.ewayBillId || !transferEwayWords(ewb).ready) return null;
  return <DocumentButton size="lg" label="e-Way Bill" title={`e-Way Bill ${ewb.ewbNo ?? ''}`} doc={ewayBillDoc(ewb.ewayBillId)} access={DESK_ACCESS.ewayPdf} icon={<Truck className="h-4 w-4" aria-hidden />} />;
}
