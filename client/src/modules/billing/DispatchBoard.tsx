// Screen B.3: Dispatch Assignment & Consolidated Manifest (prd-requirements.md §2, frontend-ui-spec.md §4.3)
// C1: assign → security load check (security app) → release. Documents are minted only at release.
import { FileText, PackageCheck, Printer, QrCode, ShieldCheck, Truck, Undo2, Zap } from 'lucide-react';
import { useEffect, useState } from 'react';
import { shortName } from '../../components/RoleSwitcherBar';
import { Badge, Button, EmptyState, Modal, OFFLINE_PAUSED_TITLE, PageHeader, PriorityBadge, StatusBadge, TripBadge, cx } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useAction, useDispatchStaging, useFleet, useLoadingTrips, useTrips } from '../../hooks/useApi';
import { formatDate, formatINR, formatQty } from '../../lib/format';
import { unitsSummary } from '../../lib/units';
import { api } from '../../services/api';
import type { OrderView, TripView } from '../../services/views';
import { toast } from '../../store/toast';
import { TripDocuments } from '../documents/Downloads';
import { ManifestSheet } from '../documents/Sheets';
import { askNote } from '../../store/noteDialog';
import { useWritesPaused } from '../../store/network';
import { TripsOnRoad } from './TripOverrides';

interface Selection {
  priority: string;
  extraCharges: string;
}

export default function DispatchBoard() {
  const actor = useActor();
  const { data: staging = [] } = useDispatchStaging();
  const { data: fleet } = useFleet();
  const { data: trips = [] } = useTrips();
  const { data: loadingTrips = [] } = useLoadingTrips();
  const [showAllTrips, setShowAllTrips] = useState(false);
  const [selected, setSelected] = useState<Record<string, Selection>>({});
  const [vehicleId, setVehicleId] = useState('');
  const [driverId, setDriverId] = useState('');
  const [collectorId, setCollectorId] = useState('');
  const [routeName, setRouteName] = useState('');
  const [routeTouched, setRouteTouched] = useState(false);
  const [manifestTrip, setManifestTrip] = useState<string | null>(null);
  const paused = useWritesPaused();

  const chosen = staging.filter((o) => selected[o.id]).sort((a, b) => Number(selected[a.id].priority) - Number(selected[b.id].priority));

  // Suggest a route name from the selected stops' areas until the dispatcher types one.
  const areas = [...new Set(chosen.map((o) => o.customer.area))].join(' & ');
  useEffect(() => {
    if (!routeTouched) setRouteName(areas ? `Route: ${areas}` : '');
  }, [areas, routeTouched]);

  const toggle = (o: OrderView) =>
    setSelected((s) => {
      const next = { ...s };
      if (next[o.id]) delete next[o.id];
      else next[o.id] = { priority: String(Object.keys(s).length + 1), extraCharges: '' };
      return next;
    });

  const priorities = chosen.map((o) => Number(selected[o.id].priority));
  const priorityError = priorities.some((p) => !Number.isInteger(p) || p < 1) ? 'Priorities must be whole numbers from 1.' : new Set(priorities).size !== priorities.length ? 'Each stop needs a unique priority.' : null;
  const vehicle = fleet?.vehicles.find((v) => v.id === vehicleId);
  const collectable = chosen.reduce((s, o) => s + (o.paymentMode === 'CREDIT' ? 0 : o.status === 'RETURNED_TO_DEPOT' ? o.collectable : o.grandTotal + (Number(selected[o.id].extraCharges) || 0)), 0);
  // D: orders returned to the depot are already invoiced; they keep their documents (only Part B changes).
  const fresh = chosen.filter((o) => o.status !== 'RETURNED_TO_DEPOT');

  const create = useAction(() =>
    api.assignTrip(
      {
        vehicleId,
        driverId,
        collectorId: collectorId || null,
        routeName,
        stops: chosen.map((o) => ({ orderId: o.id, priority: Number(selected[o.id].priority), extraCharges: Number(selected[o.id].extraCharges) || 0 })),
      },
      actor.id,
    ),
  );

  const generate = () =>
    create.mutate(undefined, {
      onSuccess: (r) => {
        toast.success(`${r.tripNumber} is loading on ${r.vehicleReg} with ${r.stops.length} order(s). Security checks the load; then release it here to mint the documents.`);
        setSelected({});
        setVehicleId('');
        setDriverId('');
        setCollectorId('');
        setRouteTouched(false);
      },
    });

  return (
    <div>
      <PageHeader
        eyebrow="Billing · B.3"
        title="Dispatch assignment"
        subtitle="Assign verified orders to a vehicle and set the stop sequence. Security checks the load; releasing the trip then mints invoices, e-Invoices and e-Way Bills in one click."
      />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        {/* Left: staging */}
        <section className="card">
          <div className="flex items-center justify-between rounded-t-2xl border-b border-order-200 bg-order-50 px-5 py-3">
            <span className="text-sm font-semibold text-slate-900">Verified at the dispatch bay</span>
            <span className="text-xs text-slate-500">{staging.length} order(s) · urgent first, then wanted-by</span>
          </div>
          {staging.length === 0 ? (
            <div className="p-4">
              <EmptyState icon={<PackageCheck className="h-7 w-7" />} title="Nothing staged" hint="Orders appear here once the godown confirms every line." />
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {staging.map((o) => {
                const sel = selected[o.id];
                return (
                  <li key={o.id} className={cx('flex flex-wrap items-center gap-3 px-5 py-3.5 transition-colors', sel && 'bg-brand-50/50')}>
                    <input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-blue-600" checked={!!sel} onChange={() => toggle(o)} aria-label={`Select ${o.orderNo}`} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-semibold">{o.orderNo}</span>
                        <span className="font-semibold">{o.customer.name}</span>
                        <PriorityBadge priority={o.priority} />
                        {o.status === 'RETURNED_TO_DEPOT' && (
                          <Badge tone="amber">
                            Returned to depot · {o.invoiceNo}
                          </Badge>
                        )}
                        <Badge tone={o.paymentMode === 'CREDIT' ? 'blue' : 'amber'}>{o.paymentMode === 'CREDIT' ? 'Credit' : `COD ${o.paymentMode}`}</Badge>
                        {!!o.customer.gstin && <Badge tone="indigo">e-Invoice</Badge>}
                      </div>
                      <div className="text-xs text-slate-500">
                        {o.customer.area} · {unitsSummary([o])} · {formatINR(o.grandTotal)} · <WantedBy iso={o.wantedBy} />
                      </div>
                    </div>
                    {sel && (
                      <div className="flex items-center gap-2">
                        <label className="text-xs text-slate-500">
                          Stop
                          <input
                            type="number"
                            min={1}
                            className="input ml-1 inline-block w-16 text-center"
                            value={sel.priority}
                            onChange={(e) => setSelected((s) => ({ ...s, [o.id]: { ...s[o.id], priority: e.target.value } }))}
                          />
                        </label>
                        {o.status !== 'RETURNED_TO_DEPOT' && (
                        <label className="text-xs text-slate-500">
                          Freight ₹
                          <input
                            type="number"
                            min={0}
                            className="input ml-1 inline-block w-20 text-right"
                            placeholder="0"
                            value={sel.extraCharges}
                            onChange={(e) => setSelected((s) => ({ ...s, [o.id]: { ...s[o.id], extraCharges: e.target.value } }))}
                          />
                        </label>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Right: vehicle & manifest staging */}
        <section className="card h-fit space-y-4 p-5 lg:sticky lg:top-20">
          <div className="text-sm font-semibold text-slate-900">Vehicle & manifest</div>
          <label className="block">
            <span className="label">Vehicle</span>
            <select className="input" value={vehicleId} onChange={(e) => setVehicleId(e.target.value)}>
              <option value="">Select vehicle…</option>
              {fleet?.vehicles.map((v) => (
                <option key={v.id} value={v.id} disabled={!!v.activeTrip || !!v.activeTransfer}>
                  {v.regNumber} — {v.model} · {v.yardName ?? 'no yard recorded'}
                  {v.activeTrip ? ` (on ${v.activeTrip.tripNumber})` : v.activeTransfer ? ` (on transfer ${v.activeTransfer.challanNo})` : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="label">Driver</span>
            <select className="input" value={driverId} onChange={(e) => setDriverId(e.target.value)}>
              <option value="">Select driver…</option>
              {fleet?.drivers.map((d) => (
                <option key={d.id} value={d.id} disabled={!!d.activeTrip}>
                  {shortName(d.fullName)} · {d.phone}
                  {d.activeTrip ? ` (on ${d.activeTrip.tripNumber})` : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="label">Driver's cash goes to</span>
            <select className="input" value={collectorId} onChange={(e) => setCollectorId(e.target.value)}>
              <option value="">Billing counter (default)</option>
              {fleet?.collectors
                .filter((u) => u.id !== driverId)
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {shortName(u.fullName)} · collector, hands it to billing
                  </option>
                ))}
            </select>
          </label>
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
              <div className="text-slate-400">Load weight needs item weights, which the seed does not carry yet.</div>
            </div>
          )}

          <div>
            <span className="label">Stop sequence</span>
            {chosen.length === 0 ? (
              <p className="text-sm text-slate-400">Tick orders on the left to build the run.</p>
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
                {chosen.length} stop(s) · {unitsSummary(chosen)} · Cash to collect {formatINR(collectable)}
              </div>
            )}
            {priorityError && chosen.length > 0 && <div className="mt-1 text-xs text-rose-600">{priorityError}</div>}
          </div>

          {chosen.length > 0 && (
            <div className="rounded-lg bg-violet-50 px-3 py-2 text-xs text-violet-900">
              <div className="mb-1 font-semibold">Generated with this trip — at release</div>
              <div className="mb-1 text-[11px] text-violet-700">Assigning creates no invoice. Security ticks the load, then <b>Release</b> below mints:</div>
              <ul className="space-y-0.5">
                <li className="flex items-center gap-1.5">
                  <FileText className="h-3.5 w-3.5" /> {fresh.length} tax invoice(s), FW/FR numbered in stop order
                </li>
                <li className="flex items-center gap-1.5">
                  <QrCode className="h-3.5 w-3.5" /> {fresh.filter((o) => o.customer.gstin).length} e-Invoice(s) with IRN &amp; QR (GST-registered buyers)
                </li>
                <li className="flex items-center gap-1.5">
                  <Truck className="h-3.5 w-3.5" /> {fresh.filter((o) => o.ewayBillRequired).length} e-Way Bill(s), Part B {vehicle ? <b className="font-mono">{vehicle.regNumber.replace(/[^A-Za-z0-9]/g, '')}</b> : 'from the vehicle above'}
                </li>
                {chosen.length > fresh.length && (
                  <li className="flex items-center gap-1.5">
                    <Undo2 className="h-3.5 w-3.5" /> {chosen.length - fresh.length} returned order(s) keep their invoice; only their e-Way Bill Part B is updated
                  </li>
                )}
              </ul>
              <div className="mt-1 text-[11px] text-violet-700">Download them as merged PDFs from the manifest that opens on release. IRN / e-Way Bill numbers are DEMO until the GSP API is connected.</div>
            </div>
          )}
          <button
            type="button"
            onClick={generate}
            title={paused ? OFFLINE_PAUSED_TITLE : undefined}
            disabled={paused || !vehicleId || !driverId || !routeName.trim() || chosen.length === 0 || !!priorityError || create.isPending}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3.5 font-semibold text-white shadow-lg shadow-emerald-600/20 transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-emerald-300 disabled:shadow-none"
          >
            <Truck className="h-5 w-5" /> Assign to vehicle for loading
          </button>
        </section>
      </div>

      <LoadingBay trips={loadingTrips} onReleased={setManifestTrip} />
      <TripsOnRoad trips={trips} onOpen={setManifestTrip} />

      {/* Recent trips */}
      <section className="mt-6">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">Trips</h2>
          {trips.length > 10 && (
            <button type="button" className="text-xs font-semibold text-brand-700" onClick={() => setShowAllTrips(!showAllTrips)}>
              {showAllTrips ? 'Show latest 10' : `Show all ${trips.length}`}
            </button>
          )}
        </div>
        {trips.length === 0 ? (
          <p className="text-sm text-slate-400">No trips dispatched yet.</p>
        ) : (
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="table-head tint-trip">
                <tr>
                  <th className="px-3 py-2">Trip</th>
                  <th className="px-3 py-2">Vehicle / Driver</th>
                  <th className="px-3 py-2">Route</th>
                  <th className="px-3 py-2">Stops</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Distance</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {(showAllTrips ? trips : trips.slice(0, 10)).map((t) => (
                  <tr key={t.id} className="border-t border-slate-100">
                    <td className="px-3 py-2 font-mono font-semibold">{t.tripNumber}</td>
                    <td className="px-3 py-2">
                      {t.vehicle.regNumber} · {shortName(t.driver.fullName)}
                    </td>
                    <td className="px-3 py-2">{t.routeName}</td>
                    <td className="px-3 py-2">
                      {t.orders.filter((o) => o.status === 'DELIVERED').length}/{t.orders.length} delivered
                    </td>
                    <td className="px-3 py-2">
                      <TripBadge status={t.status} />
                    </td>
                    <td className="px-3 py-2">{t.totalDistance != null ? `${t.totalDistance} km` : '—'}</td>
                    <td className="px-3 py-2 text-right">
                      <Button size="sm" variant="secondary" onClick={() => setManifestTrip(t.id)}>
                        <FileText className="h-3.5 w-3.5" /> Documents
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ManifestModal trip={trips.find((t) => t.id === manifestTrip) ?? null} onClose={() => setManifestTrip(null)} />
    </div>
  );
}

/** C1: trips assigned but not released — security's progress, revoke, and the one-click release. */
function LoadingBay({ trips, onReleased }: { trips: TripView[]; onReleased: (tripId: string) => void }) {
  const actor = useActor();
  const release = useAction((tripId: string) => api.releaseTrip(tripId, actor.id));
  const revoke = useAction((v: { orderId: string; reason: string }) => api.revokeFromTrip(v.orderId, v.reason, actor.id));
  if (trips.length === 0) return null;

  const onRevoke = async (o: OrderView) => {
    const reason = await askNote({ title: `Revoke ${o.orderNo} from the truck?`, message: `${o.customer.name}. It goes back to dispatch staging.`, label: 'Reason', required: false, confirmLabel: 'Revoke', tone: 'warning' });
    if (reason === null) return;
    revoke.mutate({ orderId: o.id, reason }, { onSuccess: () => toast.info(`${o.orderNo} revoked from the truck; back in dispatch staging.`) });
  };

  return (
    <section className="mt-6">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-slate-900">On the loading bay</h2>
        <span className="text-xs text-slate-500">Security ticks every line and signs off; then release mints the documents</span>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {trips.map((t) => {
          const lines = t.orders.flatMap((o) => o.items);
          const ticked = lines.filter((l) => l.loaded).length;
          const ewbs = t.orders.filter((o) => o.ewayBillRequired && !o.invoiceNo).length;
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
                      Security: {ticked}/{lines.length} line(s) ticked
                    </span>
                  )}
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
                      </div>
                      <div className="text-xs text-slate-500">
                        {unitsSummary([o])} · {formatINR(o.grandTotal)}
                        {o.status === 'RECHECK' && o.recheckReason && <span className="text-rose-700"> · {o.recheckReason}</span>}
                      </div>
                    </div>
                    <Button size="sm" variant="ghost" offline="pause" className="text-rose-700" disabled={revoke.isPending} onClick={() => onRevoke(o)}>
                      <Undo2 className="h-3.5 w-3.5" /> Revoke
                    </Button>
                  </li>
                ))}
              </ul>
              <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-3">
                <div className="mb-2 text-[11px] text-slate-500">
                  Release mints {t.orders.filter((o) => !o.invoiceNo).length} tax invoice(s) in stop order, {t.orders.filter((o) => !o.invoiceNo && o.customer.gstin).length} e-Invoice(s) and {ewbs} e-Way Bill(s) with Part B{' '}
                  <b className="font-mono">{t.vehicle.regNumber.replace(/[^A-Za-z0-9]/g, '')}</b>; credit orders are charged to account.
                  {t.orders.some((o) => o.invoiceNo) && ` ${t.orders.filter((o) => o.invoiceNo).length} returned order(s) keep their invoice; their e-Way Bill Part B moves to this vehicle.`}
                </div>
                <Button
                  variant="success"
                  className="w-full"
                  disabled={t.status !== 'LOAD_CHECKED' || release.isPending}
                  onClick={() =>
                    release.mutate(t.id, {
                      onSuccess: (r) => {
                        const minted = r.generatedInvoices.filter((g) => !g.reused);
                        const reused = r.generatedInvoices.length - minted.length;
                        const irns = minted.filter((g) => g.irn).length;
                        const ewb = minted.filter((g) => g.ewbNo).length;
                        toast.success(
                          `${r.tripNumber} released on ${r.vehicleReg}: ${minted.length} invoice(s), ${irns} e-Invoice(s), ${ewb} e-Way Bill(s)${reused ? `; ${reused} returned order(s) keep their invoice, e-Way Bill Part B updated` : ''}. The driver can start.`,
                        );
                        onReleased(r.tripId);
                      },
                    })
                  }
                >
                  <Zap className="h-4 w-4" /> {t.status === 'LOAD_CHECKED' ? 'Release trip: invoices, e-Invoices & e-Way Bills' : 'Release after the security load check'}
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function ManifestModal({ trip, onClose }: { trip: TripView | null; onClose: () => void }) {
  return (
    <Modal
      open={!!trip}
      onClose={onClose}
      size="xl"
      title={
        <span className="flex items-center gap-2">
          <Truck className="h-5 w-5" /> Trip Manifest {trip?.tripNumber}
        </span>
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button offline="ok" onClick={() => window.print()}>
            <Printer className="h-4 w-4" /> Print manifest
          </Button>
        </>
      }
    >
      {trip && (
        <div className="space-y-4">
          {trip.status === 'LOADING' || trip.status === 'LOAD_CHECKED' || trip.status === 'CANCELLED' ? (
            <div className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-inset ring-amber-200 no-print">
              {trip.status === 'CANCELLED'
                ? 'This trip was cancelled before release; it has no documents.'
                : 'Loading list. Invoices, e-Invoices and e-Way Bills are created when billing releases the trip after the security load check.'}
            </div>
          ) : (
            <TripDocuments trip={trip} />
          )}
          <div className="print-area">
            <ManifestSheet trip={trip} />
          </div>
        </div>
      )}
    </Modal>
  );
}

function WantedBy({ iso }: { iso: string }) {
  const today = new Date().toLocaleDateString('en-CA');
  const label = iso < today ? 'late' : iso === today ? 'due today' : `wanted ${formatDate(iso)}`;
  return <span className={cx(iso <= today ? 'font-semibold text-rose-600' : 'text-slate-500')}>{label}</span>;
}
