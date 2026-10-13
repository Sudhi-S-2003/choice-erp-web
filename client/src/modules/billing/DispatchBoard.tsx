// Screen B.3: Dispatch Assignment & Consolidated Manifest (prd-requirements.md §2, frontend-ui-spec.md §4.3)
import { FileText, PackageCheck, Phone, Printer, Truck, Zap } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { shortName } from '../../components/RoleSwitcherBar';
import { Badge, Button, EmptyState, Modal, PageHeader, PriorityBadge, TripBadge, cx } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useAction, useDispatchStaging, useFleet, useTrips } from '../../hooks/useApi';
import { formatDate, formatDateTime, formatINR, formatQty } from '../../lib/format';
import { unitsSummary } from '../../lib/units';
import { api } from '../../services/api';
import type { OrderView, TripView } from '../../services/views';
import { toast } from '../../store/toast';

interface Selection {
  priority: string;
  extraCharges: string;
}

export default function DispatchBoard() {
  const actor = useActor();
  const { data: staging = [] } = useDispatchStaging();
  const { data: fleet } = useFleet();
  const { data: trips = [] } = useTrips();
  const [showAllTrips, setShowAllTrips] = useState(false);
  const [selected, setSelected] = useState<Record<string, Selection>>({});
  const [vehicleId, setVehicleId] = useState('');
  const [driverId, setDriverId] = useState('');
  const [routeName, setRouteName] = useState('');
  const [routeTouched, setRouteTouched] = useState(false);
  const [manifestTrip, setManifestTrip] = useState<string | null>(null);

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
  const collectable = chosen.reduce((s, o) => s + (o.paymentMode === 'CREDIT' ? 0 : o.grandTotal + (Number(selected[o.id].extraCharges) || 0)), 0);

  const create = useAction(() =>
    api.createManifest(
      {
        vehicleId,
        driverId,
        routeName,
        stops: chosen.map((o) => ({ orderId: o.id, priority: Number(selected[o.id].priority), extraCharges: Number(selected[o.id].extraCharges) || 0 })),
      },
      actor.id,
    ),
  );

  const generate = () =>
    create.mutate(undefined, {
      onSuccess: (r) => {
        toast.success(`${r.tripNumber} staged on ${r.vehicleReg}. Invoices ${r.generatedInvoices.map((g) => g.invoiceNo).join(', ')}`);
        setSelected({});
        setVehicleId('');
        setDriverId('');
        setRouteTouched(false);
        setManifestTrip(r.tripId);
      },
    });

  return (
    <div>
      <PageHeader eyebrow="Billing · B.3" title="Dispatch assignment" subtitle="Load verified orders onto a vehicle, set the stop sequence, and mint invoices in one click." />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        {/* Left: staging */}
        <section className="card">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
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
                        <Badge tone={o.paymentMode === 'CREDIT' ? 'blue' : 'amber'}>{o.paymentMode === 'CREDIT' ? 'Credit' : `COD ${o.paymentMode}`}</Badge>
                        {o.ewayBillRequired && <Badge tone="violet">e-Way Bill</Badge>}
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
                <option key={v.id} value={v.id} disabled={!!v.activeTrip}>
                  {v.regNumber} — {v.model}
                  {v.activeTrip ? ` (on ${v.activeTrip.tripNumber})` : ''}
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
              Payload capacity {formatQty(vehicle.payloadCapacity, 0)} Kg · Odometer {formatQty(vehicle.currentOdometer, 0)} km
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

          {chosen.some((o) => o.ewayBillRequired) && (
            <p className="rounded-lg bg-violet-50 px-3 py-2 text-xs text-violet-800">
              Invoices above the e-Way Bill threshold are flagged on the manifest; e-Way Bill generation itself is a Phase 2 integration.
            </p>
          )}
          <button
            type="button"
            onClick={generate}
            disabled={!vehicleId || !driverId || !routeName.trim() || chosen.length === 0 || !!priorityError || create.isPending}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3.5 font-semibold text-white shadow-lg shadow-emerald-600/20 transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-emerald-300 disabled:shadow-none"
          >
            <Zap className="h-5 w-5" /> 1-Click Generate Trip Manifest & Invoices
          </button>
        </section>
      </div>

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
              <thead className="table-head">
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
                        <FileText className="h-3.5 w-3.5" /> Manifest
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

function ManifestModal({ trip, onClose }: { trip: TripView | null; onClose: () => void }) {
  const collectable = useMemo(() => trip?.orders.reduce((s, o) => s + o.collectable, 0) ?? 0, [trip]);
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
          <Button onClick={() => window.print()}>
            <Printer className="h-4 w-4" /> Print manifest
          </Button>
        </>
      }
    >
      {trip && (
        <div className="print-area text-sm">
          <div className="mb-3 flex flex-wrap justify-between gap-2 border-b border-slate-300 pb-2">
            <div>
              <div className="text-lg font-black">TRIP MANIFEST · {trip.tripNumber}</div>
              <div className="text-xs text-slate-500">{trip.routeName}</div>
            </div>
            <div className="text-right text-xs">
              <div>
                <b>{trip.vehicle.regNumber}</b> · {trip.vehicle.model}
              </div>
              <div>
                Driver: {shortName(trip.driver.fullName)} · {trip.driver.phone}
              </div>
              <div>Created {formatDateTime(trip.createdAt)}</div>
            </div>
          </div>
          <div className="mb-3 grid grid-cols-3 gap-2 text-center text-xs">
            <div className="rounded bg-slate-50 p-2">
              <div className="text-lg font-bold">{trip.orders.length}</div>Stops
            </div>
            <div className="rounded bg-slate-50 p-2">
              <div className="text-sm font-bold">{unitsSummary(trip.orders)}</div>Load
            </div>
            <div className="rounded bg-slate-50 p-2">
              <div className="text-lg font-bold">{formatINR(collectable)}</div>To collect
            </div>
          </div>
          <table className="w-full text-xs">
            <thead className="text-left text-slate-500">
              <tr className="border-b border-slate-300">
                <th className="py-1">Stop</th>
                <th>Invoice</th>
                <th>Customer / Contact</th>
                <th>Items</th>
                <th className="text-right">Invoice value</th>
                <th className="text-right">Collect</th>
                <th>Sign</th>
              </tr>
            </thead>
            <tbody>
              {trip.orders.map((o) => (
                <tr key={o.id} className="border-b border-slate-100 align-top">
                  <td className="py-1.5 font-bold">{o.tripStopPriority}</td>
                  <td className="font-mono">
                    {o.invoiceNo}
                    {o.ewayBillRequired && <div className="font-sans text-[10px] font-semibold text-violet-700">e-Way Bill req.</div>}
                  </td>
                  <td>
                    <div className="font-semibold">{o.customer.name}</div>
                    <div className="text-slate-500">{o.customer.address}</div>
                    <div className="flex items-center gap-1 text-slate-500">
                      <Phone className="h-3 w-3" /> {o.customer.phone}
                    </div>
                  </td>
                  <td>
                    {o.items.map((l) => (
                      <div key={l.id}>
                        {formatQty(l.requestedQty, l.item.uomPrecision)} {l.item.primaryUom} {l.item.name}
                      </div>
                    ))}
                  </td>
                  <td className="text-right tabular-nums">{formatINR(o.grandTotal)}</td>
                  <td className="text-right font-semibold tabular-nums">{o.collectable > 0 ? formatINR(o.collectable) : 'Credit'}</td>
                  <td className="w-24 border-b border-dotted border-slate-400" />
                </tr>
              ))}
            </tbody>
          </table>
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
