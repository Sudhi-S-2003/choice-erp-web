// Screen B.3: Dispatch Assignment & Consolidated Manifest (prd-requirements.md §2, frontend-ui-spec.md §4.3)
// C1: assign → security load check (security app) → release. Documents are minted only at release.
import { useQueryClient } from '@tanstack/react-query';
import { CalendarClock, FileText, PackageCheck, QrCode, ShieldCheck, Truck, Undo2, Zap } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { freightWithGst } from '../../lib/calc';
import { andList, countOf, groupEwb, shortName } from '../../lib/format';
import { Badge, Button, EmptyState, Modal, NumberInput, PageHeader, PriorityBadge, SkeletonRows, StatusBadge, TripBadge, cx, Table, TableScroll, TBody, TD, TH, THead, TR } from '../../components/ui';
import { SkeletonTable } from '../../components/LoadingStates';
import { moreMatches, SearchSelect } from '../../components/SearchSelect';
import { Pagination } from '../../components/Pagination';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { LoadFailed, Notice } from '../../components/messages';
import { DocumentPdfView } from '../../components/DocumentPdfView';
import { AMONG_OTHERS } from '../../components/preview';
import { manifestDoc } from '../../lib/documentRefs';
import { useActor } from '../../hooks/useActor';
import { LIVE, useAction, useDispatchStaging, useFleet, useInvoicePerGodown, useTrip, useTripBoard } from '../../hooks/useApi';
import { usePager } from '../../hooks/usePager';
import { useLogisticsActions } from '../../hooks/useLogisticsActions';
import { formatINR, formatQty } from '../../lib/format';
import { businessToday, formatBusinessDate } from '../../lib/time';
import { unitsSummary } from '../../lib/units';
import { documentsToCome, namedInvoices, severalInvoices } from '../../domain/orderInvoices';
import type { OrderView, TripView } from '../../domain/views';
import { toast } from '../../store/toast';
import { TripDocuments } from '../documents/TripDocuments';
import { askNote } from '../../store/noteDialog';
import { confirm, confirmFinal } from '../../store/confirm';
import { tripReleaseReview } from './cashReviews';
import { expiredPapersQuestion, papersOut } from './dispatchQuestions';
import { PAPER_LABEL, type PaperKind } from '../../api/vehicles';
import { TripsOnRoad } from './TripOverrides';
import { StopOrderButton } from './StopOrder';
import { MAX_STOPS_PER_TRIP } from '../../api/logistics';
import { boardLoad, stopPapers, tripDocumentCounts, type TripBoardView } from '../../api/logisticsViews';
import { useStagingBays } from '../../hooks/useYards';
import { DocNo } from '../../components/DocNo';
import { HistoryPanel } from '../../components/HistoryPanel';
import { docNoText, isInvoiced } from '../../lib/docNo';
import { EwayBillDialog, useRouteCan } from '../documents/StatutoryDialogs';
import { expiredOnStops, extendWords, keptInvoices, keptInvoiceWords, releasedWords, releaseHeldWords, revokeRefusalWords, revokeWords, tripReleaseWords } from '../../domain/tripRelease';

/** "Pollution (PUC) and Insurance": the vehicle's papers that have run out, in words. */

const NO_TRIPS: TripBoardView[] = [];

interface Selection {
  priority: string;
  extraCharges: string;
}

export default function DispatchBoard() {
  const actor = useActor();
  const { data: staging = [], isLoading: stagingLoading, error: stagingError, refetch: refetchStaging } = useDispatchStaging();
  const { data: fleet } = useFleet();
  // One read for the whole board (0.2.0 A6): the open trips with their stops summarised and the last closed ones; a trip's lines
  // and documents are read when its manifest is opened (useTrip below)
  const { data: board, isLoading: tripsLoading, error: tripsError, refetch: refetchTrips } = useTripBoard();
  const trips = board?.trips ?? NO_TRIPS;
  // Each write shows to those its route lets through (POST /dispatch/trips)
  const canAssign = actor.can(DESK_ACCESS.tripAssign);
  // The loading bay: trips still loading or load-checked (billing reads them from the trips list, not the gate's queue)
  const loadingTrips = useMemo(() => trips.filter((t) => t.status === 'LOADING' || t.status === 'LOAD_CHECKED'), [trips]);
  const logistics = useLogisticsActions();
  // Both lists are bounded queues the board holds whole: the pages only split them. Ticks, the stop sequence, the cash to
  // collect and the counts read every staged order, so a tick on page 1 stays when page 2 is open.
  const stagingPager = usePager(staging);
  const tripPager = usePager(trips, '', 10);
  const [selected, setSelected] = useState<Record<string, Selection>>({});
  const [vehicleId, setVehicleId] = useState('');
  const [driverId, setDriverId] = useState('');
  const [collectorId, setCollectorId] = useState('');
  const [stagingBayId, setStagingBayId] = useState('');
  const [bayText, setBayText] = useState('');
  const bays = useStagingBays(bayText);
  const [routeName, setRouteName] = useState('');
  const [routeTouched, setRouteTouched] = useState(false);
  const [manifestTrip, setManifestTrip] = useState<string | null>(null);
  // The trip whose manifest is open, read whole (its lines, documents and e-Way Bill states): only that one
  const { data: manifest } = useTrip(manifestTrip ?? undefined);

  const chosen = staging.filter((o) => selected[o.id]).sort((a, b) => Number(selected[a.id].priority) - Number(selected[b.id].priority));

  // Suggest a route name from the selected stops' areas until the dispatcher types one.
  const areas = [...new Set(chosen.map((o) => o.customer.area))].join(' & ');
  useEffect(() => {
    if (!routeTouched) setRouteName(areas ? `Route: ${areas}` : '');
  }, [areas, routeTouched]);

  const perGodown = useInvoicePerGodown();
  const toggle = useCallback(
    (id: string) =>
      setSelected((s) => {
        const next = { ...s };
        if (next[id]) delete next[id];
        else next[id] = { priority: String(Object.keys(s).length + 1), extraCharges: '' };
        return next;
      }),
    [],
  );
  const change = useCallback((id: string, patch: Partial<Selection>) => setSelected((s) => ({ ...s, [id]: { ...s[id], ...patch } })), []);

  const priorities = chosen.map((o) => Number(selected[o.id].priority));
  const missing = andList([chosen.length === 0 && 'tick the orders', !vehicleId && 'choose a vehicle', !driverId && 'choose a driver', !routeName.trim() && 'enter the route']);
  const stopsError = chosen.length > MAX_STOPS_PER_TRIP ? `A trip takes at most ${MAX_STOPS_PER_TRIP} stops: untick ${chosen.length - MAX_STOPS_PER_TRIP} and send them on another trip.` : priorities.some((p) => !Number.isInteger(p) || p < 1) ? 'Priorities must be whole numbers from 1.' : new Set(priorities).size !== priorities.length ? 'Each stop needs a unique priority.' : null;
  const vehicle = fleet?.vehicles.find((v) => v.id === vehicleId);
  const collectable = chosen.reduce((s, o) => s + (o.paymentMode === 'CREDIT' ? 0 : o.status === 'RETURNED_TO_DEPOT' ? o.collectable : o.grandTotal + freightWithGst(Number(selected[o.id].extraCharges) || 0, o.isInterState)), 0);
  // D: orders returned to the depot are already invoiced; they keep their documents (only Part B changes).
  const fresh = chosen.filter((o) => o.status !== 'RETURNED_TO_DEPOT');
  const toCome = documentsToCome(fresh, perGodown);

  const create = useAction(() =>
    logistics.assignTrip(
      {
        vehicleId,
        driverId,
        collectorId: collectorId || null,
        stagingBayId: stagingBayId || undefined,
        routeName,
        stops: chosen.map((o) => ({ orderId: o.id, priority: Number(selected[o.id].priority), extraCharges: Number(selected[o.id].extraCharges) || 0 })),
      },
      actor.id,
    ),
  );

  const generate = async () => {
    // Papers that have run out do not stop the trip (the road is the driver's and the owner's call), but nobody assigns one unasked:
    // a danger question, Cancel focused (0.2.0 9d)
    if (vehicle && vehicle.expiredPapers.length > 0) {
      const ok = await confirm(expiredPapersQuestion(vehicle));
      if (!ok) return;
    }
    create.mutate(undefined, {
      onSuccess: (r) => {
        toast.success(`${r.tripNumber} is loading on ${r.vehicleReg} with ${countOf(r.stops.length, 'order')}. Security checks the load; then release it here to mint the documents.`);
        setSelected({});
        setVehicleId('');
        setDriverId('');
        setCollectorId('');
        setStagingBayId('');
        setRouteTouched(false);
      },
    });
  };

  return (
    <div>
      <PageHeader
        eyebrow="Billing"
        title="Dispatch assignment"
        subtitle="Assign verified orders to a vehicle and set the stop sequence. Security checks the load; releasing the trip then mints invoices, e-Invoices and e-Way Bills in one click."
      />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        {/* Left: staging */}
        <section className="card">
          <div className="flex items-center justify-between rounded-t-2xl border-b border-order-200 bg-order-50 px-5 py-3">
            <span className="text-sm font-semibold text-slate-900">Verified at the dispatch bay</span>
            <span className="text-xs text-slate-500">
              {stagingLoading ? 'Urgent first, then wanted-by' : `${countOf(staging.length, 'order')}${chosen.length ? ` · ${chosen.length} ticked` : ''} · urgent first, then wanted-by`}
            </span>
          </div>
          {stagingLoading ? (
            <div role="status" aria-busy="true">
              <span className="sr-only">Loading the orders staged for dispatch…</span>
              <SkeletonRows rows={6} columns={4} />
            </div>
          ) : stagingError && staging.length === 0 ? (
            <div className="p-4">
              <LoadFailed error={stagingError} onRetry={refetchStaging} what="the orders staged for dispatch" />
            </div>
          ) : staging.length === 0 ? (
            <div className="p-4">
              <EmptyState
                icon={PackageCheck}
                title="Nothing staged"
                description="Orders land here once the godown has picked and confirmed every line. Returned-to-depot orders come back here too, ready for another trip."
              />
            </div>
          ) : (
            <div className="relative">
            <ul className="divide-y divide-slate-100">
              {stagingPager.rows.map((o) => (
                <StagedOrder key={o.id} order={o} sel={selected[o.id]} onToggle={toggle} onChange={change} />
              ))}
            </ul>
            <Pagination {...stagingPager.bar} noun="orders" inCard />
            </div>
          )}
        </section>

        {/* Right: vehicle & manifest staging */}
        <section className="card h-fit space-y-4 p-5 lg:sticky lg:top-20">
          <div className="text-sm font-semibold text-slate-900">Vehicle & manifest</div>
          {/* Searchable (issue 11): the fleet grows with the business. A vehicle on a trip or transfer stays listed, not choosable */}
          <div>
            <label htmlFor="dispatch-vehicle" className="label">
              Vehicle
            </label>
            <SearchSelect
              id="dispatch-vehicle"
              value={vehicleId}
              onChange={setVehicleId}
              placeholder="Select vehicle…"
              options={(fleet?.vehicles ?? []).map((v) => ({
                value: v.id,
                label: `${v.regNumber} — ${v.model}`,
                hint: [
                  v.yardName ?? 'no yard recorded',
                  v.activeTrip ? `on ${v.activeTrip.tripNumber}` : v.activeTransfer ? `on transfer ${v.activeTransfer.challanNo}` : '',
                  v.expiredPapers.length > 0 ? `${papersOut(v.expiredPapers)} ran out` : '',
                ]
                  .filter(Boolean)
                  .join(' · '),
                disabled: !!v.activeTrip || !!v.activeTransfer,
              }))}
            />
          </div>
          {vehicle && vehicle.expiredPapers.length > 0 && (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-800 ring-1 ring-inset ring-rose-200" role="status">
              {`${vehicle.regNumber}: ${andList(vehicle.expiredPapers.map((p) => `${PAPER_LABEL[p.kind as PaperKind] ?? p.kind} ran out ${formatBusinessDate(p.validUntil)}`))}. The supervisor renews it on the Vehicles page; you are asked before the trip goes on this vehicle.`}
            </p>
          )}
          <div>
            <label htmlFor="dispatch-driver" className="label">
              Driver
            </label>
            <SearchSelect
              id="dispatch-driver"
              value={driverId}
              onChange={setDriverId}
              placeholder="Select driver…"
              options={(fleet?.drivers ?? []).map((d) => ({
                value: d.id,
                label: shortName(d.fullName),
                hint: [d.phone, d.activeTrip ? `on ${d.activeTrip.tripNumber}` : ''].filter(Boolean).join(' · '),
                disabled: !!d.activeTrip,
              }))}
            />
          </div>
          {/* A <div>, not a wrapping <label>: a click in the open list would reach the label and reopen it */}
          <div>
            <label htmlFor="dispatch-collector" className="label">
              Driver's cash goes to
            </label>
            <SearchSelect
              id="dispatch-collector"
              value={collectorId}
              onChange={setCollectorId}
              options={[
                { value: '', label: 'Billing counter (default)' },
                ...(fleet?.collectors ?? []).filter((u) => u.id !== driverId).map((u) => ({ value: u.id, label: `${shortName(u.fullName)} · collector, hands it to billing` })),
              ]}
            />
          </div>
          {/* Only where the business has staging bays: the trip's loading place, optional */}
          {((bays.data?.total ?? 0) > 0 || bayText !== '' || stagingBayId !== '') && (
            <div>
              <label htmlFor="dispatch-bay" className="label">
                Staging bay (optional)
              </label>
              <SearchSelect
                id="dispatch-bay"
                value={stagingBayId}
                onChange={setStagingBayId}
                onSearch={setBayText}
                loading={bays.isFetching}
                options={[{ value: '', label: 'No bay' }, ...(bays.data?.rows ?? []).map((b) => ({ value: b.id, label: b.name }))]}
                more={moreMatches(bays.data?.rows.length ?? 0, bays.data?.total, bays.data?.capped)}
              />
            </div>
          )}
          <label className="block">
            <span className="label">Route name</span>
            <input
              className="input"
              value={routeName}
              onChange={(e) => {
                setRouteTouched(true);
                setRouteName(e.target.value);
              }}
              placeholder="Route 1: Kazhakkoottam & Kovalam"
            />
          </label>

          {vehicle && (
            <div className="rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">
              Parked at <b>{vehicle.yardName ?? 'no yard recorded'}</b> · Payload capacity {formatQty(vehicle.payloadCapacity, 0)} Kg · Odometer {formatQty(vehicle.currentOdometer, 0)} km
            </div>
          )}

          <div>
            <span className="label">Stop sequence</span>
            {chosen.length === 0 ? (
              <p className="text-sm text-slate-400">Tick verified orders to build the run.</p>
            ) : (
              <ol className="space-y-1 text-sm">
                {chosen.map((o) => (
                  <li key={o.id} className="flex justify-between gap-2">
                    <span>
                      <b>Stop {selected[o.id].priority}:</b> {o.customer.name}
                    </span>
                    <span className="text-xs text-slate-500">{o.customer.area}</span>
                  </li>
                ))}
              </ol>
            )}
            {chosen.length > 0 && (
              <div className="mt-2 text-xs text-slate-500">
                {countOf(chosen.length, 'stop')} · {unitsSummary(chosen)} · Cash to collect {formatINR(collectable)}
              </div>
            )}
            {stopsError && chosen.length > 0 && <div className="mt-1 text-xs text-rose-600">{stopsError}</div>}
          </div>

          {chosen.length > 0 && (
            <div className="rounded-lg bg-violet-50 px-3 py-2 text-xs text-violet-900">
              <div className="mb-1 font-semibold">Generated with this trip — at release</div>
              <div className="mb-1 text-[11px] text-violet-700">Assigning creates no invoice. Security ticks the load, then <b>Release</b> below mints:</div>
              <ul className="space-y-0.5">
                <li className="flex items-center gap-1.5">
                  <FileText className="h-3.5 w-3.5" /> {countOf(toCome.invoices, 'tax invoice')}{toCome.invoices > fresh.length && ' (one for each godown an order leaves from)'}, numbered in stop order in the open book's series
                </li>
                <li className="flex items-center gap-1.5">
                  <QrCode className="h-3.5 w-3.5" /> {countOf(toCome.einvoices, 'e-Invoice')} with IRN &amp; QR (GST-registered buyers)
                </li>
                <li className="flex items-center gap-1.5">
                  <Truck className="h-3.5 w-3.5" /> An e-Way Bill for each invoice whose value needs one, Part B {vehicle ? <b className="font-mono">{vehicle.regNumber.replace(/[^A-Za-z0-9]/g, '')}</b> : 'from the vehicle above'}
                </li>
                {chosen.length > fresh.length && (
                  <li className="flex items-center gap-1.5">
                    <Undo2 className="h-3.5 w-3.5" /> {countOf(chosen.length - fresh.length, 'returned order')} keep their invoice; only their e-Way Bill Part B is updated
                  </li>
                )}
              </ul>
              <div className="mt-1 text-[11px] text-violet-700">See, print or download them from the manifest that opens on release.</div>
            </div>
          )}
          {/* Offline, the button pauses itself (a saving button) and says why */}
          {canAssign && (
          <Button
            variant="success"
            size="lg"
            className="w-full shadow-lg"
            onClick={() => void generate()}
            disabled={!!missing || !!stopsError}
            busy={create.isPending}
            busyLabel="Assigning…"
          >
            <Truck className="h-5 w-5" /> Assign to vehicle for loading
          </Button>
          )}
          {canAssign && missing && <p className="text-center text-xs text-slate-600">To assign: {missing}.</p>}
        </section>
      </div>

      <LoadingBay trips={loadingTrips} onReleased={setManifestTrip} />
      <TripsOnRoad trips={trips} onOpen={setManifestTrip} />

      {/* Recent trips */}
      <section className="mt-6">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">Trips</h2>
          {!tripsLoading && trips.length > 0 && <span className="text-xs text-slate-500">{countOf(trips.length, 'trip')}, open ones and the latest closed</span>}
        </div>
        {board?.truncated && (
          <p role="status" className="mb-3 rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-900 ring-1 ring-inset ring-amber-200">
            More trips are open than this board holds (the newest 200 show). Close or release the older ones to see the rest.
          </p>
        )}
        {tripsLoading ? (
          <SkeletonTable columns={7} rows={5} widths={[1.2, 1.8, 1.8, 1.2, 1, 0.9, 1.1]} label="Loading trips…" />
        ) : tripsError && trips.length === 0 ? (
          <LoadFailed error={tripsError} onRetry={refetchTrips} what="the trips" />
        ) : trips.length === 0 ? (
          <EmptyState
            icon={Truck}
            title="No trips yet"
            description="Tick the staged orders, pick a vehicle and a driver, and assign them. Each trip then shows here with its documents."
          />
        ) : (
          <div className="relative">
          <TripRows trips={tripPager.rows} onOpen={setManifestTrip} />
          {/* The staged orders' bar keeps the [ ] keys while that list runs to more than one page */}
          <Pagination {...tripPager.bar} noun="trips" keyboard={stagingPager.total <= stagingPager.pageSize} />
          </div>
        )}
      </section>

      <ManifestModal trip={manifest && manifest.id === manifestTrip ? manifest : null} onClose={() => setManifestTrip(null)} />
    </div>
  );
}

/** One staged order with its tick, stop number and freight: drawn again only when its own choice changes. */
const StagedOrder = memo(function StagedOrder({ order: o, sel, onToggle, onChange }: { order: OrderView; sel: Selection | undefined; onToggle: (id: string) => void; onChange: (id: string, patch: Partial<Selection>) => void }) {
  return (
    <li className={cx('flex flex-wrap items-center gap-3 px-5 py-3.5 transition-colors', sel && 'bg-brand-50/50')}>
      {/* A 44 px box around the tick, so a finger finds it */}
      <label className="-my-2 -ml-2 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center">
        <input type="checkbox" className="h-5 w-5 rounded border-slate-300 text-blue-600" checked={!!sel} onChange={() => onToggle(o.id)} aria-label={`Select ${o.orderNo}`} />
      </label>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-sm font-semibold">{o.orderNo}</span>
          <span className="font-semibold">{o.customer.name}</span>
          <PriorityBadge priority={o.priority} />
          {o.status === 'RETURNED_TO_DEPOT' && (
            <Badge tone="amber">
              Returned to depot · {severalInvoices(o).length > 0 ? namedInvoices(o) : docNoText(o.invoiceNo)}
            </Badge>
          )}
          <Badge tone={o.paymentMode === 'CREDIT' ? 'blue' : 'amber'}>{o.paymentMode === 'CREDIT' ? 'Credit' : `COD ${o.paymentMode}`}</Badge>
          {!!o.customer.gstin && <Badge tone="indigo">e-Invoice</Badge>}
        </div>
        <div className="text-xs text-slate-500">
          {/* A staged row carries its line count, not its lines */}
          {[o.customer.area, unitsSummary([o]) || (o.itemCount != null ? countOf(o.itemCount, 'line') : ''), formatINR(o.grandTotal)].filter(Boolean).join(' · ')}
          {o.wantedBy && <> · <WantedBy iso={o.wantedBy} /></>}
        </div>
      </div>
      {sel && (
        <div className="flex items-center gap-2">
          <label className="text-xs text-slate-500">
            Stop
            <NumberInput
              min={1}
              step={1}
              className="ml-1 inline-block w-16 text-center"
              value={sel.priority}
              onChange={(e) => onChange(o.id, { priority: e.target.value })}
            />
          </label>
          {o.status !== 'RETURNED_TO_DEPOT' && (
          <label className="text-xs text-slate-500">
            Freight ₹ (+18% GST)
            <NumberInput
              min={0}
              className="ml-1 inline-block w-20 text-right"
              placeholder="0"
              value={sel.extraCharges}
              onChange={(e) => onChange(o.id, { extraCharges: e.target.value })}
            />
          </label>
          )}
        </div>
      )}
    </li>
  );
});

/** The trips as cards on a phone, as a table from 768 px. */
const TripRows = memo(function TripRows({ trips, onOpen }: { trips: TripBoardView[]; onOpen: (tripId: string) => void }) {
  return (
    <>
      {/* Below 768 px: one card per trip, nothing to scroll sideways */}
      <ul className="space-y-2 md:hidden" aria-label="Trips">
        {trips.map((t) => (
          <li key={t.id} className="card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-sm font-semibold text-slate-900">{t.tripNumber}</span>
              <TripBadge status={t.status} />
            </div>
            <div className="mt-1 text-sm text-slate-700">
              {t.vehicle.regNumber} · {shortName(t.driver.fullName)}
            </div>
            <div className="break-words text-xs text-slate-500">{t.routeName}</div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-slate-600">
                {t.orders.filter((o) => o.status === 'DELIVERED').length}/{t.stopCount} delivered{t.totalDistance != null ? ` · ${t.totalDistance} km` : ''}
                <DocumentCounts trip={t} />
              </span>
              <Button size="lg" variant="secondary" offline="ok" aria-label={`Documents for ${t.tripNumber}`} onClick={() => onOpen(t.id)}>
                <FileText className="h-4 w-4" /> Documents
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <TableScroll label="Trips" className="card hidden md:block">
        <Table className="min-w-[680px]">
          <THead>
            <TH>Trip</TH>
            <TH>Vehicle / Driver</TH>
            <TH>Route</TH>
            <TH>Stops</TH>
            <TH>Status</TH>
            <TH>Distance</TH>
            <TH />
          </THead>
          <TBody>
            {trips.map((t) => (
              <TR key={t.id} hover={false}>
                <TD nowrap className="font-mono font-semibold">
                  {t.tripNumber}
                </TD>
                <TD className="min-w-[10rem] break-words">
                  {t.vehicle.regNumber} · {shortName(t.driver.fullName)}
                </TD>
                <TD className="min-w-[8rem] max-w-[28rem] break-words">{t.routeName}</TD>
                <TD>
                  <span className="whitespace-nowrap">
                    {t.orders.filter((o) => o.status === 'DELIVERED').length}/{t.stopCount} delivered
                  </span>
                  <DocumentCounts trip={t} />
                </TD>
                <TD nowrap>
                  <TripBadge status={t.status} />
                </TD>
                <TD nowrap>{t.totalDistance != null ? `${t.totalDistance} km` : '—'}</TD>
                <TD align="right">
                  <Button size="sm" variant="secondary" offline="ok" aria-label={`Documents for ${t.tripNumber}`} onClick={() => onOpen(t.id)}>
                    <FileText className="h-3.5 w-3.5" /> Documents
                  </Button>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </TableScroll>
    </>
  );
});

/** C1: trips assigned but not released — security's progress, revoke, and the one-click release. */
const LoadingBay = memo(function LoadingBay({ trips, onReleased }: { trips: TripBoardView[]; onReleased: (tripId: string) => void }) {
  const actor = useActor();
  const logistics = useLogisticsActions();
  const qc = useQueryClient();
  // The release waits for the trips list to read the trip back as released, so the manifest that opens next shows its
  // invoices and e-Way Bills rather than the loading list it had a moment ago (the button stays busy meanwhile)
  const reloadTrips = () => qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === LIVE && q.queryKey[2] === 'trips' }, { cancelRefetch: false });
  // A refused release (an expired e-Way Bill, 0.2.0 step 5-11b) reads in words, in one toast per trip (its key replaces a repeat),
  // and the board is read again so the stop shows why
  const release = useAction(
    async (tripId: string) => {
      try {
        const r = await logistics.releaseTrip(tripId, actor.id);
        await reloadTrips();
        return r;
      } catch (e) {
        void reloadTrips();
        throw e;
      }
    },
    tripReleaseWords,
    (tripId) => `release:${tripId}`,
  );
  const revoke = useAction((v: { orderId: string; reason: string }) => logistics.revokeFromTrip(v.orderId, v.reason, actor.id), revokeRefusalWords, (v) => `revoke:${v.orderId}`);
  // Extend on the stop opens the bill (StatutoryDialogs), where Extend asks the distance left and the reason; the board is read
  // again when it closes
  const can = useRouteCan();
  const canExtend = can('POST /compliance/eway-bills/:id/extend') && can('GET /compliance/eway-bills/:id');
  const [ewayOpen, setEwayOpen] = useState<string | null>(null);
  // The button of the trip or order on its way turns; the others wait
  const releasing = release.isPending ? release.variables : null;
  const revoking = revoke.isPending ? revoke.variables?.orderId : null;
  // Each write shows to those its route lets through: POST /orders/:id/revoke, POST /dispatch/trips/:id/release
  const canRevoke = actor.can(DESK_ACCESS.orderRevoke);
  const canRelease = actor.can(DESK_ACCESS.tripRelease);
  const perGodown = useInvoicePerGodown();
  if (trips.length === 0) return null;

  // An invoiced order (returned earlier, or invoiced by a release that did not finish) goes back to the depot with its invoice
  const onRevoke = async (o: OrderView) => {
    const words = revokeWords({ id: o.id, orderNo: o.orderNo, invoiceNo: o.invoiceNo, invoices: o.invoices, customerName: o.customer.name }, isInvoiced(o));
    const reason = await askNote({ title: `Revoke ${o.orderNo} from the truck?`, message: words.message, label: 'Reason', required: false, confirmLabel: 'Revoke', tone: 'warning' });
    if (reason === null) return;
    revoke.mutate({ orderId: o.id, reason }, { onSuccess: () => toast.info(words.done, { key: `revoke:${o.id}` }), onError: () => void reloadTrips() });
  };

  return (
    <section className="mt-6">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-slate-900">On the loading bay</h2>
        <span className="text-xs text-slate-500">Security ticks every line and signs off; then release mints the documents</span>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {trips.map((t) => {
          // The board counts each stop's lines (0.2.0 A6): those on the truck, and how many are ticked
          const { ticked, lines } = boardLoad(t);
          // 0.2.0 step 5-11b: a stop going out on an expired e-Way Bill holds the release, with the way out on the stop
          const expired = expiredOnStops(t.orders, t.stopDocuments);
          const held = releaseHeldWords(expired);
          const kept = keptInvoices(t.orders, t.stopDocuments, isInvoiced);
          const toInvoice = t.orders.filter((o) => !isInvoiced(o));
          const toCome = documentsToCome(toInvoice, perGodown);
          return (
            <div key={t.id} className={cx('card overflow-hidden border-trip-200', t.status === 'LOAD_CHECKED' && 'ring-1 ring-violet-200')}>
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-trip-200 bg-trip-50 px-4 py-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-semibold">{t.tripNumber}</span>
                    <TripBadge status={t.status} />
                  </div>
                  <div className="text-xs text-slate-500">
                    {t.vehicle.regNumber} · {shortName(t.driver.fullName)} · {t.routeName}
                  </div>
                </div>
                <div className="text-right text-xs text-slate-500">
                  {t.status === 'LOAD_CHECKED' ? (
                    <span className="inline-flex items-center gap-1 font-semibold text-violet-700">
                      <ShieldCheck className="h-3.5 w-3.5" /> Checked by {t.loadCheckedByUser ? shortName(t.loadCheckedByUser.fullName) : 'security'}
                    </span>
                  ) : (
                    <span>
                      Security: {ticked}/{countOf(lines, 'line')} ticked
                    </span>
                  )}
                  <div className="mt-1.5 empty:hidden">
                    <StopOrderButton trip={t} />
                  </div>
                </div>
              </div>
              <ul className="divide-y divide-slate-100">
                {t.orders.map((o) => (
                  <li key={o.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-sm">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-100 text-[11px] font-bold text-slate-600">{o.tripStopPriority}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-xs font-semibold">{o.orderNo}</span>
                        <span className="font-medium">{o.customer.name}</span>
                        <StatusBadge status={o.status} />
                        {expired.some((x) => x.orderId === o.id) && <Badge tone="rose">e-Way Bill expired</Badge>}
                      </div>
                      <div className="text-xs text-slate-500">
                        {countOf(o.itemCount ?? 0, 'line')} · {formatINR(o.grandTotal)}
                        {o.status === 'RECHECK' && o.recheckReason && <span className="text-rose-700"> · {o.recheckReason}</span>}
                      </div>
                      {expired
                        .filter((x) => x.orderId === o.id)
                        .map((x) => (
                          <div key={x.ewayBillId ?? x.orderId} className="text-xs font-medium text-rose-700">
                            {severalInvoices(o).length > 0 && x.ewbNo && `e-Way Bill ${groupEwb(x.ewbNo)}: `}
                            {extendWords(x)}
                          </div>
                        ))}
                    </div>
                    {expired
                      .filter((x) => x.orderId === o.id && x.canExtend && x.ewayBillId && canExtend)
                      .map((x) => (
                        <Button key={x.ewayBillId ?? x.orderId} size="sm" variant="secondary" offline="pause" className="[@media(pointer:coarse)]:min-h-[48px]" aria-label={severalInvoices(o).length > 0 && x.ewbNo ? `Extend e-Way Bill ${groupEwb(x.ewbNo)}` : undefined} onClick={() => setEwayOpen(x.ewayBillId)}>
                          <CalendarClock className="h-3.5 w-3.5" /> Extend
                        </Button>
                      ))}
                    {canRevoke && (
                    <Button
                      size="sm"
                      variant="ghost"
                      offline="pause"
                      className="text-rose-700 [@media(pointer:coarse)]:min-h-[48px]"
                      disabled={revoke.isPending && revoking !== o.id}
                      busy={revoking === o.id}
                      busyLabel="Revoking…"
                      onClick={() => onRevoke(o)}
                    >
                      <Undo2 className="h-3.5 w-3.5" /> Revoke
                    </Button>
                    )}
                  </li>
                ))}
              </ul>
              <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-3">
                <div className="mb-2 text-[11px] text-slate-500">
                  Release mints {countOf(toCome.invoices, 'tax invoice')}{toCome.invoices > toInvoice.length && ' (one for each godown an order leaves from)'} in stop order, {countOf(toCome.einvoices, 'e-Invoice')} and an e-Way Bill wherever the value needs one, with Part B{' '}
                  <b className="font-mono">{t.vehicle.regNumber.replace(/[^A-Za-z0-9]/g, '')}</b>; credit orders are charged to account. Where Tally numbers the series, each invoice&apos;s number comes from Tally and its e-Invoice and e-Way Bill follow once it has.
                  {keptInvoiceWords(kept) && ` ${keptInvoiceWords(kept)}`}
                </div>
                {held && (
                  <div role="status" className="mb-2 rounded border border-rose-200 bg-rose-50 px-2 py-1.5 text-xs text-rose-800">
                    {held}
                  </div>
                )}
                {canRelease && (
                <Button
                  variant="success"
                  size="lg"
                  className="w-full py-2 text-sm !whitespace-normal"
                  disabled={t.status !== 'LOAD_CHECKED' || !!held || (release.isPending && releasing !== t.id)}
                  busy={releasing === t.id}
                  busyLabel="Releasing: minting the documents…"
                  onClick={() => {
                    // One release at a time: a click while one is on its way, or with a bill expired, sends nothing (0.2.0 step 5-11b)
                    if (t.status !== 'LOAD_CHECKED' || held || release.isPending) return;
                    // D2-50: the release mints invoices, e-Invoices and e-Way Bills that go to Tally: reviewed first. The
                    // release route takes no request key; a repeat is refused by the trip's state
                    void confirmFinal({
                      ...tripReleaseReview(t, perGodown),
                      send: () =>
                        release.mutateAsync(t.id, {
                          onSuccess: (r) => {
                            toast.success(releasedWords(r), { key: `release:${t.id}` });
                            onReleased(r.tripId);
                          },
                        }),
                    });
                  }}
                >
                  <Zap className="h-4 w-4" /> {held ? 'Release held: an e-Way Bill expired' : t.status === 'LOAD_CHECKED' ? 'Release trip: invoices, e-Invoices & e-Way Bills' : 'Release after the security load check'}
                </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <EwayBillDialog
        id={ewayOpen}
        onClose={() => {
          setEwayOpen(null);
          void reloadTrips();
        }}
      />
    </section>
  );
});

export function ManifestModal({ trip, onClose }: { trip: TripView | null; onClose: () => void }) {
  const actor = useActor();
  // Opened by a release, its button has left the loading bay: focus goes back to the trip's Documents button (the one on
  // screen: the card below 768 px, the table row above)
  const tripButton = () =>
    trip ? [...document.querySelectorAll<HTMLElement>(`button[aria-label="Documents for ${trip.tripNumber}"]`)].find((b) => b.offsetParent !== null) : null;
  return (
    <Modal
      open={!!trip}
      onClose={onClose}
      returnFocus={tripButton}
      size="xl"
      title={
        <span className="flex items-center gap-2">
          <Truck className="h-5 w-5" /> Trip Manifest {trip?.tripNumber}
        </span>
      }
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      {trip && (
        <div className="space-y-4">
          {trip.status === 'LOADING' || trip.status === 'LOAD_CHECKED' || trip.status === 'CANCELLED' ? (
            <div className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-inset ring-amber-200">
              {trip.status === 'CANCELLED'
                ? 'This trip was cancelled before release; it has no documents.'
                : 'Loading list. Invoices, e-Invoices and e-Way Bills are created when billing releases the trip after the security load check.'}
            </div>
          ) : (
            <>
              <TripDocuments key={trip.id} trip={trip} />
              <StopDocumentStates trip={trip} />
            </>
          )}
          {/* The manifest (the loading list before release) is logistics' one PDF (0.2.0 D2-48), with Download and Print */}
          {trip.status !== 'CANCELLED' &&
            (actor.can(DESK_ACCESS.tripManifestPdf) ? (
              <DocumentPdfView doc={manifestDoc(trip.id)} title={`Manifest ${trip.tripNumber}`} height={AMONG_OTHERS} />
            ) : (
              <Notice tone="neutral">Opening the manifest needs the dispatch access.</Notice>
            ))}
          {/* 0.2.0 part 5-20b: the trip's trail (made, loaded, checked, released, moved, delivered), with the trip read permission */}
          <HistoryPanel of={{ kind: 'trip', id: trip.id }} className="rounded-xl p-3 ring-1 ring-inset ring-slate-200 no-print" />
        </div>
      )}
    </Modal>
  );
}

/**
 * B10: how many of a trip's stops hold an invoice, an e-Invoice and an e-Way Bill: only what the trip detail carries. An
 * e-Way Bill still needed is said only where the service says one is needed, never guessed.
 */
function DocumentCounts({ trip }: { trip: TripView }) {
  const c = tripDocumentCounts(trip);
  if (c.invoiced === 0) return null;
  return (
    <span className="block text-[11px] text-slate-600">
      {/* A count never breaks inside itself ("1 e-" / "Way Bill"); the line breaks between them */}
      <span className="whitespace-nowrap">{countOf(c.invoiced, 'invoice')} ·</span> <span className="whitespace-nowrap">{countOf(c.einvoices, 'e-Invoice')} ·</span>{' '}
      <span className="whitespace-nowrap">{countOf(c.ewayBills, 'e-Way Bill')}</span>
      {c.ewayMissing > 0 && <span className="whitespace-nowrap font-semibold text-amber-700"> · {countOf(c.ewayMissing, 'e-Way Bill')} still needed</span>}
    </span>
  );
}

/** B10: each stop's e-Invoice and e-Way Bill state on a released trip, from the trip detail; a line for each invoice of its order. */
function StopDocumentStates({ trip }: { trip: TripView }) {
  const stops = trip.orders.filter((o) => isInvoiced(o) || isInvoiced(trip.stopDocuments[o.id] ?? {}));
  if (stops.length === 0) return null;
  return (
    <div className="rounded-xl p-3 ring-1 ring-inset ring-slate-200 no-print">
      <div className="mb-2 text-xs font-semibold text-slate-700">e-Invoice and e-Way Bill by stop</div>
      <ul className="divide-y divide-slate-100 text-xs">
        {stops.flatMap((o) =>
          stopPapers(o, trip.stopDocuments[o.id]).map(({ docId, godown, invoiceNo, irn, ewbNo: ewb, ewayBillNeeded: needed }) => (
            <li key={docId} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-1.5">
              <span className="font-semibold text-slate-900"><DocNo no={invoiceNo} tally={{ kind: 'SALES', docId }} short /></span>
              <span className="min-w-0 flex-1 break-words text-slate-700">{o.customer.name}{godown && ` · ${godown}`}</span>
              <span className={irn ? 'text-emerald-700' : 'text-slate-500'}>{irn ? `e-Invoice IRN …${irn.slice(-6)}` : 'No e-Invoice'}</span>
              <span className={ewb ? 'text-emerald-700' : needed ? 'font-semibold text-amber-700' : 'text-slate-500'}>
                {ewb ? `e-Way Bill ${ewb}` : needed === true ? 'e-Way Bill needed, not generated' : needed === false ? 'No e-Way Bill needed' : 'No e-Way Bill'}
              </span>
            </li>
          )),
        )}
      </ul>
    </div>
  );
}

function WantedBy({ iso }: { iso: string }) {
  const today = businessToday();
  const label = iso < today ? 'late' : iso === today ? 'due today' : `wanted ${formatBusinessDate(iso)}`;
  return <span className={cx(iso <= today ? 'font-semibold text-rose-600' : 'text-slate-500')}>{label}</span>;
}
