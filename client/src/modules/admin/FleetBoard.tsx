// D: the fleet board (supervisor and MD). Each yard with the vehicles parked there and their state,
// what is on the road (trips and G2G transfers), and per vehicle the location history: date, journey,
// person, taken from → parked at, with location mismatches highlighted. The supervisor also manages
// the yard master here (add, rename, remove an empty yard) and corrects a vehicle's yard with a reason.
import { AlertTriangle, ArrowRight, CarFront, History, MapPin, Pencil, Plus, Trash2, Truck, Wrench } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { SearchSelect, type SelectOption } from '../../components/SearchSelect';
import { LoadFailed } from '../../components/messages';
import { Badge, Button, EmptyState, Modal, PageHeader, ResultsRegion, SkeletonTable, Table, TableScroll, TBody, TD, TH, THead, Tooltip, TR, confirm, cx, type Tone } from '../../components/ui';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useFleetBoard, useVehicleHistory, useYards } from '../../hooks/useApi';
import { countOf, formatDateTime, formatKm } from '../../lib/format';
import type { BoardVehicleView } from '../../api/logisticsViews';
import { useLogisticsActions } from '../../hooks/useLogisticsActions';
import type { VehicleState, VehicleStatusView } from '../../domain/yards';
import { askNote } from '../../store/noteDialog';
import { toast } from '../../store/toast';

const STATE_TONE: Record<VehicleState, Tone> = {
  FREE: 'emerald',
  LOADING: 'amber',
  LOAD_CHECKED: 'violet',
  RELEASED: 'blue',
  ON_ROAD: 'teal',
  IN_TRANSIT: 'teal',
};

export default function FleetBoard() {
  const { can, id: actorId } = useActor();
  // Yards are the supervisor's to manage; the MD views the board.
  const supervisor = can(DESK_ACCESS.yardManage);
  const { data: board, error, refetch } = useFleetBoard();
  const [params, setParams] = useSearchParams();
  const selected = params.get('vehicle');
  const select = (id: string | null) => setParams(id ? { vehicle: id } : {}, { replace: true });
  const [correcting, setCorrecting] = useState<VehicleStatusView | null>(null);
  const [newYard, setNewYard] = useState('');

  const logistics = useLogisticsActions();
  const add = useAction(() => logistics.createYard(newYard, actorId));
  const rename = useAction((v: { id: string; name: string }) => logistics.renameYard(v.id, v.name, actorId));
  const remove = useAction((id: string) => logistics.removeYard(id, actorId));

  const header = (
    <PageHeader
      eyebrow={supervisor ? 'Supervisor' : 'Management'}
      title="Fleet board"
      subtitle="Where every vehicle is: each yard and what is parked there, what is on the road, and each vehicle's location history. Drivers and the godown record the yards on every journey."
      actions={
        board && board.mismatches > 0 ? (
          <Badge tone="rose" className="px-3 py-1 text-xs">
            <AlertTriangle className="h-3.5 w-3.5" /> {countOf(board.mismatches, 'location mismatch', 'location mismatches')}
          </Badge>
        ) : undefined
      }
    />
  );

  if (!board) {
    return (
      <div>
        {header}
        {error ? <LoadFailed error={error} onRetry={refetch} what="the fleet board" /> : <SkeletonTable columns={3} rows={6} label="Loading the fleet board…" />}
      </div>
    );
  }

  const onRename = async (id: string, current: string) => {
    const name = await askNote({ title: `Rename ${current}`, label: 'New name', initial: current, confirmLabel: 'Rename' });
    if (name && name.trim() !== current) rename.mutate({ id, name: name.trim() }, { onSuccess: (y) => toast.success(`${current} is now ${y.name}.`) });
  };
  const onRemove = async (id: string, name: string) => {
    const ok = await confirm({
      title: `Remove ${name}?`,
      message: 'It leaves the list of yards; journeys already recorded there keep its name. It cannot be brought back from here: add a new yard instead.',
      confirmLabel: 'Remove yard',
      tone: 'danger',
    });
    if (ok) remove.mutate(id, { onSuccess: () => toast.info(`${name} removed.`) });
  };

  const VehicleRow = ({ v }: { v: BoardVehicleView }) => (
    <li className={cx('flex flex-wrap items-center gap-2 px-3 py-2.5', selected === v.id && 'bg-trip-100')}>
      <Tooltip content="Show location history" className="min-w-0 flex-1">
        <button type="button" onClick={() => select(selected === v.id ? null : v.id)} className="min-w-0 flex-1 text-left">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-sm font-semibold text-slate-900">{v.regNumber}</span>
            <Badge tone={STATE_TONE[v.state]} dot>
              {v.stateLabel}
            </Badge>
            {(v.trip?.mismatch || v.transfer?.mismatch) && (
              <Badge tone="rose">
                <AlertTriangle className="h-3 w-3" /> Mismatch
              </Badge>
            )}
            {v.maintenance && <Badge tone="amber">Under maintenance</Badge>}
          </div>
          <div className="break-words text-xs text-slate-600">
            {[v.model, v.trip && `${v.trip.tripNumber} · ${v.trip.driver}`, v.transfer && `${v.transfer.challanNo} · ${v.transfer.route}`].filter(Boolean).join(' · ')}
          </div>
          {(v.trip?.takenFrom || v.transfer?.takenFrom) && (v.state === 'ON_ROAD' || v.state === 'IN_TRANSIT') && (
            <div className="text-xs text-slate-600">
              Taken from <b>{v.trip?.takenFrom ?? v.transfer?.takenFrom}</b> · last parked {v.yard}
            </div>
          )}
        </button>
      </Tooltip>
      {supervisor && (
        <Button size="sm" variant="ghost" offline="pause" onClick={() => setCorrecting(v)} tooltip="Correct this vehicle's yard">
          <Wrench className="h-3.5 w-3.5" /> Correct yard<span className="sr-only"> of {v.regNumber}</span>
        </Button>
      )}
    </li>
  );

  return (
    <div>
      {header}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {board.yards.map((y) => (
          <section key={y.id} className="card tint-trip overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-trip-200 px-4 py-3">
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                <MapPin className="h-4 w-4 shrink-0 text-teal-600" />
                <span className="min-w-0 break-words font-semibold text-slate-900">{y.name}</span>
                <span className="whitespace-nowrap text-xs text-slate-600">{countOf(y.vehicles.length, 'vehicle')}</span>
              </div>
              {supervisor && (
                <div className="flex shrink-0 gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    offline="pause"
                   
                    busy={rename.isPending && rename.variables?.id === y.id}
                    busyLabel={<span className="sr-only">Renaming…</span>}
                    onClick={() => onRename(y.id, y.name)}
                    aria-label={`Rename ${y.name}`}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    offline="pause"
                    className="text-rose-700"
                    disabled={y.vehicles.length > 0 || board.vehicles.some((v) => v.yardId === y.id)}
                    busy={remove.isPending && remove.variables === y.id}
                    busyLabel={<span className="sr-only">Removing…</span>}
                    tooltip={board.vehicles.some((v) => v.yardId === y.id) ? 'A yard with vehicles recorded there cannot be removed' : `Remove ${y.name}`}
                    onClick={() => void onRemove(y.id, y.name)}
                    aria-label={`Remove ${y.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              )}
            </div>
            {y.vehicles.length === 0 ? (
              <p className="px-4 py-5 text-center text-sm text-slate-400">No vehicle parked here.</p>
            ) : (
              <ul className="divide-y divide-trip-200">
                {y.vehicles.map((v) => (
                  <VehicleRow key={v.id} v={v} />
                ))}
              </ul>
            )}
          </section>
        ))}

        <section className="card overflow-hidden">
          <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-3">
            <Truck className="h-4 w-4 text-teal-600" />
            <span className="font-semibold text-slate-900">On the road</span>
            <span className="text-xs text-slate-600">trips and transfers in transit</span>
          </div>
          {board.onRoad.length === 0 ? (
            <p className="px-4 py-5 text-center text-sm text-slate-400">Every vehicle is in a yard.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {board.onRoad.map((v) => (
                <VehicleRow key={v.id} v={v} />
              ))}
            </ul>
          )}
        </section>

        {board.unplaced.length > 0 && (
          <section className="card tint-alert overflow-hidden">
            <div className="border-b border-alert-200 px-4 py-3 font-semibold text-slate-900">No yard recorded</div>
            <ul className="divide-y divide-alert-200">
              {board.unplaced.map((v) => (
                <VehicleRow key={v.id} v={v} />
              ))}
            </ul>
          </section>
        )}

        {supervisor && (
          <section className="card flex flex-col justify-center gap-2 p-4">
            <span className="label">Add a yard</span>
            <div className="flex gap-2">
              <input className="input" aria-label="New yard name" value={newYard} onChange={(e) => setNewYard(e.target.value)} placeholder="e.g. Chackai back yard" maxLength={40} />
              <Button
                disabled={!newYard.trim()}
                busy={add.isPending}
                busyLabel="Adding…"
                onClick={() =>
                  add.mutate(undefined, {
                    onSuccess: (y) => {
                      toast.success(`${y.name} added.`);
                      setNewYard('');
                    },
                  })
                }
              >
                <Plus className="h-4 w-4" /> Add
              </Button>
            </div>
            <p className="text-xs text-slate-600">Only the supervisor adds, renames and removes yards. A yard can be removed once no vehicle is recorded there.</p>
          </section>
        )}
      </div>

      <LocationHistory vehicleId={selected} vehicles={board.vehicles} onSelect={select} />
      <CorrectYardModal vehicle={correcting} onClose={() => setCorrecting(null)} />
    </div>
  );
}

function LocationHistory({ vehicleId, vehicles, onSelect }: { vehicleId: string | null; vehicles: VehicleStatusView[]; onSelect: (id: string | null) => void }) {
  const { data } = useVehicleHistory(vehicleId);
  return (
    <section id="history" className="mt-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <History className="h-4 w-4 text-slate-600" /> Location history
        </h2>
        <div className="flex flex-wrap gap-1">
          {vehicles.map((v) => (
            <button
              key={v.id}
              type="button"
              aria-pressed={v.id === vehicleId}
              onClick={() => onSelect(v.id)}
              className={cx('rounded-lg px-2.5 py-1 font-mono text-xs font-semibold ring-1 ring-inset', v.id === vehicleId ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50')}
            >
              {v.regNumber}
            </button>
          ))}
        </div>
      </div>
      {/* The vehicle chips pick whose journeys show: the rows keep their place and their columns as the choice changes */}
      <ResultsRegion>
        {!vehicleId || !data ? (
          <EmptyState icon={<CarFront className="h-7 w-7" />} title="Pick a vehicle" hint="Its journeys appear here: who took it from which yard, and where it was parked." />
        ) : data.rows.length === 0 ? (
          <EmptyState icon={<CarFront className="h-7 w-7" />} title={`${data.vehicle.regNumber} has no journeys yet`} />
        ) : (
          <TableScroll label="Fleet" className="card" floatingHeader>
            <Table className="min-w-[54rem]">
              <THead tint="trip">
                <TH width="8.5rem">Date</TH>
                <TH width="8rem">Journey</TH>
                <TH width="9rem">Person</TH>
                <TH>Taken from → parked at</TH>
                <TH width="14rem">Note</TH>
              </THead>
              <TBody>
                {data.rows.map((r) => (
                  <TR key={r.id} hover={false} className={cx(r.mismatch && 'bg-alert-50')}>
                    <TD nowrap className="text-slate-600">
                      {formatDateTime(r.at)}
                    </TD>
                    <TD>
                      {r.kind === 'CORRECTION' ? <Badge tone="violet">Correction</Badge> : <span className="font-mono text-xs font-semibold">{r.journey}</span>}
                      {r.kind === 'TRANSFER' && <div className="text-[11px] text-slate-600">G2G transfer</div>}
                    </TD>
                    <TD>
                      {r.person}
                      {r.parkedBy && <div className="text-[11px] text-slate-600">parked by {r.parkedBy}</div>}
                    </TD>
                    <TD>
                      <span className="inline-flex flex-wrap items-center gap-1">
                        <b>{r.takenFrom ?? '—'}</b> <ArrowRight className="h-3.5 w-3.5 text-slate-400" /> <b>{r.parkedAt ?? (r.endedAt ? '—' : 'on the road')}</b>
                      </span>
                      {r.mismatch && (
                        <div className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-rose-700">
                          <AlertTriangle className="h-3.5 w-3.5" /> Recorded at {r.recordedAt}, taken from {r.takenFrom}
                        </div>
                      )}
                    </TD>
                    <TD className="break-words text-xs text-slate-600">{r.note}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
            <div className="border-t border-slate-100 px-3 py-2 text-xs text-slate-600">
              {data.vehicle.model} · odometer {formatKm(data.vehicle.currentOdometer)} km · recorded at {data.vehicle.yard}
            </div>
          </TableScroll>
        )}
      </ResultsRegion>
    </section>
  );
}

function CorrectYardModal({ vehicle, onClose }: { vehicle: VehicleStatusView | null; onClose: () => void }) {
  const { id: actorId } = useActor();
  const { data: yards = [] } = useYards();
  const [yardId, setYardId] = useState('');
  const [reason, setReason] = useState('');
  const yardFieldId = useId();
  // Every yard but the one on record
  const yardOptions = useMemo<SelectOption[]>(() => yards.filter((y) => y.id !== vehicle?.yardId).map((y) => ({ value: y.id, label: y.name })), [yards, vehicle?.yardId]);
  const logistics = useLogisticsActions();
  const save = useAction(() => logistics.setVehicleYard(vehicle!.id, yardId, reason, actorId));
  const close = () => {
    setYardId('');
    setReason('');
    onClose();
  };
  return (
    <Modal
      open={!!vehicle}
      onClose={close}
      size="sm"
      title={`Correct the yard of ${vehicle?.regNumber ?? ''}`}
      subtitle={vehicle ? `Recorded at ${vehicle.yard}. Use this when the record is wrong; journeys set the yard on their own.` : undefined}
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button
            disabled={!yardId || !reason.trim()}
            busy={save.isPending}
            busyLabel="Saving…"
            onClick={() =>
              save.mutate(undefined, {
                onSuccess: () => {
                  toast.success(`${vehicle!.regNumber} is now recorded at ${yards.find((y) => y.id === yardId)?.name}.`);
                  close();
                },
              })
            }
          >
            Save correction
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {/* The label sits beside the field, not around it: a click in the open list must not reach the field again */}
        <div>
          <label htmlFor={yardFieldId} className="label">
            Yard
          </label>
          <SearchSelect id={yardFieldId} value={yardId} onChange={setYardId} options={yardOptions} placeholder="Choose a yard…" />
        </div>
        <label className="block">
          <span className="label">Reason (required)</span>
          <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Moved overnight by the watchman" />
        </label>
      </div>
    </Modal>
  );
}
