// One vehicle (GET /fleet/vehicles/:id): its details, its papers and its stays in the workshop, and the supervisor's
// actions on it: edit, send it to the workshop and bring it back, add or correct a paper, retire it and bring it back
// into service. Each action names the vehicle and what follows; the server refuses what the vehicle's state does not
// allow (a vehicle on a trip cannot be retired) and the buttons say so first. Writes need logistics:vehicle_manage.
import { ArrowLeft, FileText, MoreHorizontal, Plus, Wrench } from 'lucide-react';
import { useId, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { FUEL_LABEL, PAPER_KINDS, PAPER_LABEL, type MaintenanceStay, type PaperKind, type VehicleDetail, type VehiclePaper } from '../../api/vehicles';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { KeyTable, type Column } from '../../components/KeyTable';
import { Menu, type MenuItem } from '../../components/Menu';
import { Pagination } from '../../components/Pagination';
import { Badge, Button, DateField, Dialog, EmptyState, ErrorBox, NumberInput, PageHeader, Select, SkeletonRows } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useAction } from '../../hooks/useApi';
import { usePageState } from '../../hooks/usePager';
import { useVehicle, useVehicleActions, useVehicleMaintenance, useVehiclePapers } from '../../hooks/useVehicles';
import { keyHint } from '../../keyboard/keys';
import { useKeys } from '../../keyboard/useKeys';
import { formatDate, formatDateTime, formatINR, formatKm } from '../../lib/format';
import { askNote } from '../../store/noteDialog';
import { toast } from '../../store/toast';
import { Field, PaperDue, VehicleForm, VehicleStateBadge, todayIso } from './Vehicles';

type Open = null | 'edit' | 'workshop-in' | 'workshop-out' | { paper: VehiclePaper | 'new' };
const PAPER_OPTIONS = PAPER_KINDS.map((k) => ({ value: k, label: PAPER_LABEL[k] }));

export default function VehiclePage() {
  const { id = '' } = useParams();
  const canManage = useActor().can(DESK_ACCESS.vehicleManage);
  const vehicle = useVehicle(id);
  const actions = useVehicleActions();
  const [open, setOpen] = useState<Open>(null);
  const retire = useAction((reason: string) => actions.retire(id, reason));
  const reinstate = useAction((reason: string) => actions.reinstate(id, reason));
  const v = vehicle.data;
  useKeys('Vehicle', canManage && v?.active ? [{ id: 'create', run: () => setOpen({ paper: 'new' }) }] : []);

  if (vehicle.isLoading)
    return (
      <div className="card">
        <SkeletonRows rows={6} columns={2} />
      </div>
    );
  if (vehicle.error || !v)
    return (
      <>
        <BackLink />
        <ErrorBox error={vehicle.error ?? null}>{!vehicle.error && 'This vehicle was not found.'}</ErrorBox>
      </>
    );

  const busy = retire.isPending || reinstate.isPending;
  const inWorkshop = v.status === 'MAINTENANCE';
  const onTrip = v.status === 'ON_TRIP';

  const askRetire = async () => {
    const reason = await askNote({
      title: `Retire ${v.regNumber}?`,
      message: 'It leaves the fleet: dispatch and transfers no longer offer it. Its trips and papers stay on record, and it can be brought back.',
      label: 'Reason, for the record',
      placeholder: 'Sold, written off, hire ended',
      confirmLabel: 'Retire vehicle',
      tone: 'danger',
    });
    if (reason) retire.mutate(reason.slice(0, 200), { onSuccess: (r) => toast.success(`${r.regNumber} is retired.`) });
  };
  const askReinstate = async () => {
    const reason = await askNote({
      title: `Bring ${v.regNumber} back into service?`,
      message: 'It is offered for trips and transfers again, from the yard it was last at.',
      label: 'Reason, for the record',
      confirmLabel: 'Bring back',
    });
    if (reason) reinstate.mutate(reason.slice(0, 200), { onSuccess: (r) => toast.success(`${r.regNumber} is back in service.`) });
  };

  const notWhile = onTrip ? 'It is on a trip now' : inWorkshop ? 'It is in the workshop: bring it back first' : undefined;
  const menu: MenuItem[] = canManage
    ? v.active
      ? [{ key: 'retire', label: 'Retire vehicle', text: 'Retire vehicle', tone: 'danger', disabled: !!notWhile, reason: notWhile, onSelect: () => void askRetire() }]
      : [{ key: 'reinstate', label: 'Bring back into service', text: 'Bring back into service', onSelect: () => void askReinstate() }]
    : [];

  return (
    <div className="space-y-5">
      <BackLink />
      <PageHeader
        eyebrow="Vehicle"
        title={v.regNumber}
        subtitle={
          <span className="inline-flex flex-wrap items-center gap-2">
            <span>{v.model}</span>
            <VehicleStateBadge v={v} />
            {v.active && <PaperDue paper={v.papers[0]} />}
          </span>
        }
        actions={
          canManage && (
            <>
              {v.active && (
                <Button variant="secondary" onClick={() => setOpen('edit')} disabled={busy} offline="ok">
                  Edit
                </Button>
              )}
              {v.active &&
                (inWorkshop ? (
                  <Button onClick={() => setOpen('workshop-out')} disabled={busy} offline="ok">
                    <Wrench className="h-4 w-4" /> Back from the workshop
                  </Button>
                ) : (
                  <Button variant="secondary" onClick={() => setOpen('workshop-in')} disabled={busy || onTrip} tooltip={onTrip ? 'It is on a trip now' : undefined} offline="ok">
                    <Wrench className="h-4 w-4" /> Send to the workshop
                  </Button>
                ))}
              {menu.length > 0 && (
                <Menu
                  label={
                    <span className="inline-flex items-center gap-1.5">
                      <MoreHorizontal className="h-4 w-4" /> More
                    </span>
                  }
                  ariaLabel={`More actions for ${v.regNumber}`}
                  buttonClassName="inline-flex h-9 items-center rounded-xl bg-white px-3.5 text-sm font-semibold text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 [@media(pointer:coarse)]:h-12"
                  items={menu}
                />
              )}
            </>
          )
        }
      />

      <section className="card divide-y divide-slate-100" aria-label="Details">
        <Row label="Model">
          {v.model}
          {v.fuelType && <span className="text-slate-500"> · {FUEL_LABEL[v.fuelType]}</span>}
        </Row>
        <Row label="Payload">{`${formatKm(v.payloadCapacity)} kg`}</Row>
        <Row label="Odometer">{`${formatKm(v.currentOdometer)} km`}</Row>
        <Row label="Ownership">{v.ownership === 'HIRED' ? `Hired${v.ownerName ? ` from ${v.ownerName}` : ''}` : 'Own'}</Row>
        <Row label="Parks at">{v.yardName ?? '—'}</Row>
        <Row label="Trips and transfers">{v.journeys === 0 ? 'None yet' : v.journeys.toLocaleString('en-IN')}</Row>
        {v.maintenance && (
          <Row label="In the workshop">
            {`Since ${formatDateTime(v.maintenance.startedAt)}, sent by ${v.maintenance.startedBy}`}
            <span className="block text-slate-600">{v.maintenance.reason}</span>
            {(v.maintenance.workshop || v.maintenance.expectedBackOn) && (
              <span className="block text-slate-500">
                {[v.maintenance.workshop, v.maintenance.expectedBackOn && `expected back ${formatDate(v.maintenance.expectedBackOn)}`].filter(Boolean).join(', ')}
              </span>
            )}
          </Row>
        )}
        {!v.active && (
          <Row label="Retired">
            {formatDateTime(v.retiredAt)}
            {v.retiredReason && <span className="block text-slate-600">&ldquo;{v.retiredReason}&rdquo;</span>}
          </Row>
        )}
      </section>

      <Papers vehicle={v} canManage={canManage && v.active} onOpen={(paper) => setOpen({ paper })} />
      <WorkshopHistory id={v.id} />

      {open === 'edit' && <VehicleForm vehicle={v} onClose={() => setOpen(null)} />}
      {open === 'workshop-in' && <WorkshopIn vehicle={v} onClose={() => setOpen(null)} />}
      {open === 'workshop-out' && <WorkshopOut vehicle={v} onClose={() => setOpen(null)} />}
      {open && typeof open === 'object' && <PaperForm vehicle={v} paper={open.paper === 'new' ? undefined : open.paper} onClose={() => setOpen(null)} />}
    </div>
  );
}

function BackLink() {
  return (
    <Link to="/admin/vehicles" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800 [@media(pointer:coarse)]:min-h-[48px]">
      <ArrowLeft className="h-4 w-4" /> Vehicles
    </Link>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 px-5 py-3 sm:grid-cols-[180px_1fr] sm:gap-4">
      <div className="text-label-sm font-semibold uppercase tracking-wider text-slate-500">{label}</div>
      <div className="break-words text-sm text-slate-900">{children}</div>
    </div>
  );
}

// ---------------------------------------------------------------- papers

function paperState(p: VehiclePaper) {
  if (!p.inForce) return <Badge tone="slate">Replaced</Badge>;
  if (p.expired) return <Badge tone="rose">Ran out</Badge>;
  if (p.dueSoon) return <Badge tone="amber">Due soon</Badge>;
  return <Badge tone="emerald">In force</Badge>;
}

const paperKey = (p: VehiclePaper) => p.id;

function Papers({ vehicle, canManage, onOpen }: { vehicle: VehicleDetail; canManage: boolean; onOpen: (p: VehiclePaper | 'new') => void }) {
  const papers = useVehiclePapers(vehicle.id);
  const columns = useMemo<Column<VehiclePaper>[]>(
    () => [
      { key: 'kind', header: 'Paper', mobile: 'title', cell: (p) => <span className="font-medium text-slate-900">{PAPER_LABEL[p.kind]}</span> },
      { key: 'number', header: 'Number', cell: (p) => <span className="font-mono text-xs [overflow-wrap:anywhere]">{p.number}</span> },
      { key: 'from', header: 'Valid from', className: 'whitespace-nowrap', cell: (p) => formatDate(p.validFrom) },
      { key: 'until', header: 'Valid until', className: 'whitespace-nowrap', cell: (p) => formatDate(p.validUntil) },
      { key: 'state', header: 'State', className: 'whitespace-nowrap', cell: paperState },
      {
        key: 'added',
        header: 'Added',
        cell: (p) => (
          <span className="block break-words text-xs text-slate-600 md:min-w-[9rem]">
            {`${formatDate(p.addedAt)} by ${p.addedBy}`}
            {p.note && <span className="block text-slate-500">{p.note}</span>}
          </span>
        ),
      },
    ],
    [],
  );
  const missing = PAPER_KINDS.filter((k) => k !== 'ROAD_TAX' && !vehicle.papers.some((p) => p.kind === k));
  return (
    <section className="space-y-3" aria-labelledby="papers-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="papers-heading" className="text-base font-semibold text-slate-900">
          Papers
        </h2>
        {canManage && (
          <Button variant="secondary" onClick={() => onOpen('new')} offline="ok">
            <Plus className="h-4 w-4" /> Add a paper <kbd className="kbd ml-1">{keyHint('create')}</kbd>
          </Button>
        )}
      </div>
      {vehicle.active && missing.length > 0 && <p className="text-sm text-amber-700">{`No ${missing.map((k) => PAPER_LABEL[k]).join(', ')} on record.`}</p>}
      <KeyTable
        label={`Papers of ${vehicle.regNumber}`}
        rows={papers.data}
        columns={columns}
        rowKey={paperKey}
        onOpen={canManage ? onOpen : undefined}
        loading={papers.isFetching}
        muted={(p) => !p.inForce}
        empty={!papers.isLoading && !papers.error && <EmptyState icon={FileText} compact title="No papers on record." description={canManage ? 'Add the RC, insurance, fitness, permit and pollution papers.' : undefined} />}
      />
      {canManage && (papers.data?.length ?? 0) > 0 && <p className="text-xs text-slate-500">Open a paper to correct it or remove it. A renewed paper is added as a new one: the old one stays as replaced.</p>}
      {papers.error && <ErrorBox error={papers.error} />}
    </section>
  );
}

/** Add a paper, or correct or remove one. A renewal is a new paper; correcting is for a mistyped number or date. */
function PaperForm({ vehicle, paper, onClose }: { vehicle: VehicleDetail; paper?: VehiclePaper; onClose: () => void }) {
  const actions = useVehicleActions();
  const [kind, setKind] = useState<PaperKind | ''>(paper?.kind ?? '');
  const [number, setNumber] = useState(paper?.number ?? '');
  const [validFrom, setValidFrom] = useState(paper?.validFrom?.slice(0, 10) ?? '');
  const [validUntil, setValidUntil] = useState(paper?.validUntil.slice(0, 10) ?? '');
  const [note, setNote] = useState(paper?.note ?? '');
  const [tried, setTried] = useState(false);
  const fieldId = useId();

  const problems: Record<string, string> = {};
  if (!kind) problems.kind = 'Which paper it is.';
  if (!number.trim()) problems.number = 'The number on the paper.';
  if (!validUntil) problems.validUntil = 'The last day it is valid.';
  else if (validFrom && validFrom > validUntil) problems.validUntil = 'It cannot end before it starts.';
  const show = (k: string) => (tried ? problems[k] : undefined);

  const save = useAction(() => {
    const body = { number: number.trim(), validUntil, ...(validFrom ? { validFrom } : {}), ...(note.trim() ? { note: note.trim() } : {}) };
    return paper ? actions.updatePaper(vehicle.id, paper.id, body) : actions.addPaper(vehicle.id, { ...body, kind: kind as PaperKind });
  });
  const remove = useAction((reason: string) => actions.removePaper(vehicle.id, paper!.id, reason));
  const busy = save.isPending || remove.isPending;

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    setTried(true);
    if (Object.keys(problems).length || busy) return;
    save.mutate(undefined, {
      onSuccess: () => {
        toast.success(paper ? `${PAPER_LABEL[paper.kind]} of ${vehicle.regNumber} corrected.` : `${PAPER_LABEL[kind as PaperKind]} added to ${vehicle.regNumber}.`);
        onClose();
      },
    });
  };
  useKeys('Paper form', [{ id: 'save', run: () => submit() }]);

  const askRemove = async () => {
    if (!paper) return;
    const reason = await askNote({
      title: `Remove the ${PAPER_LABEL[paper.kind].toLowerCase()} ${paper.number}?`,
      message: 'It is taken off the vehicle. The record keeps who removed it and why.',
      label: 'Reason, for the record',
      placeholder: 'Added to the wrong vehicle',
      confirmLabel: 'Remove paper',
      tone: 'danger',
    });
    if (reason)
      remove.mutate(reason.slice(0, 200), {
        onSuccess: () => {
          toast.success(`${PAPER_LABEL[paper.kind]} ${paper.number} removed.`);
          onClose();
        },
      });
  };

  const dirty = paper ? number !== paper.number || validUntil !== paper.validUntil.slice(0, 10) || validFrom !== (paper.validFrom?.slice(0, 10) ?? '') || note !== (paper.note ?? '') : !!(kind || number || validFrom || validUntil || note);
  return (
    <Dialog
      open
      size="md"
      title={paper ? `${PAPER_LABEL[paper.kind]} of ${vehicle.regNumber}` : `Add a paper to ${vehicle.regNumber}`}
      subtitle={paper ? 'Correct a mistyped number or date. A renewal is added as a new paper.' : 'The newest paper of each kind is the one in force.'}
      dirty={dirty}
      dismissible={!busy}
      onClose={onClose}
      footer={
        <>
          {paper && (
            <Button variant="danger" onClick={() => void askRemove()} busy={remove.isPending} busyLabel="Removing…" disabled={save.isPending} className="sm:mr-auto">
              Remove
            </Button>
          )}
          <Button variant="secondary" onClick={onClose} disabled={busy} offline="ok">
            Cancel
          </Button>
          <Button type="submit" form="paper-form" busy={save.isPending} busyLabel="Saving…" disabled={remove.isPending} data-primary>
            {paper ? 'Save' : 'Add paper'} <kbd className="kbd ml-1 bg-white/15 text-white ring-white/30">{keyHint('save')}</kbd>
          </Button>
        </>
      }
    >
      <form id="paper-form" noValidate onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        {!paper && (
          <Field label="Paper" problem={show('kind')} wide htmlFor={`${fieldId}-kind`}>
            <Select id={`${fieldId}-kind`} value={kind} onChange={(v) => setKind(v as PaperKind | '')} options={PAPER_OPTIONS} placeholder="Choose…" autoFocus />
          </Field>
        )}
        <Field label="Number" problem={show('number')} wide>
          <input className="input font-mono" value={number} maxLength={40} onChange={(e) => setNumber(e.target.value)} autoComplete="off" spellCheck={false} {...(paper ? { 'data-autofocus': true } : {})} />
        </Field>
        <Field label="Valid from" hint="If the paper shows it." htmlFor={`${fieldId}-from`}>
          <DateField id={`${fieldId}-from`} value={validFrom} onChange={setValidFrom} />
        </Field>
        <Field label="Valid until" problem={show('validUntil')} htmlFor={`${fieldId}-until`}>
          <DateField id={`${fieldId}-until`} value={validUntil} min={validFrom || undefined} onChange={setValidUntil} />
        </Field>
        <Field label="Note" wide>
          <input className="input" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="Insurer, issuing office" />
        </Field>
      </form>
    </Dialog>
  );
}

// ---------------------------------------------------------------- the workshop

function WorkshopIn({ vehicle, onClose }: { vehicle: VehicleDetail; onClose: () => void }) {
  const actions = useVehicleActions();
  const [reason, setReason] = useState('');
  const [workshop, setWorkshop] = useState('');
  const [backOn, setBackOn] = useState('');
  const [tried, setTried] = useState(false);
  const fieldId = useId();
  const today = todayIso();
  const problems: Record<string, string> = {};
  if (!reason.trim()) problems.reason = 'What the work is.';
  if (backOn && backOn < today) problems.backOn = 'Today or later.';
  const show = (k: string) => (tried ? problems[k] : undefined);
  const save = useAction(() => actions.startMaintenance(vehicle.id, { reason: reason.trim(), ...(workshop.trim() ? { workshop: workshop.trim() } : {}), ...(backOn ? { expectedBackOn: backOn } : {}) }));
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    setTried(true);
    if (Object.keys(problems).length || save.isPending) return;
    save.mutate(undefined, {
      onSuccess: (v) => {
        toast.success(`${v.regNumber} is in the workshop: dispatch no longer offers it.`);
        onClose();
      },
    });
  };
  useKeys('Workshop', [{ id: 'save', run: () => submit() }]);
  return (
    <Dialog
      open
      size="md"
      title={`Send ${vehicle.regNumber} to the workshop`}
      subtitle="Dispatch and transfers stop offering it until it is back."
      dirty={!!(reason || workshop || backOn)}
      dismissible={!save.isPending}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending} offline="ok">
            Cancel
          </Button>
          <Button type="submit" form="workshop-in-form" busy={save.isPending} busyLabel="Saving…" data-primary>
            Send to the workshop <kbd className="kbd ml-1 bg-white/15 text-white ring-white/30">{keyHint('save')}</kbd>
          </Button>
        </>
      }
    >
      <form id="workshop-in-form" noValidate onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Work to be done" problem={show('reason')} wide>
          <input className="input" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="Clutch plate and brake pads" data-autofocus />
        </Field>
        <Field label="Workshop">
          <input className="input" value={workshop} maxLength={80} onChange={(e) => setWorkshop(e.target.value)} />
        </Field>
        <Field label="Expected back on" problem={show('backOn')} htmlFor={`${fieldId}-back`}>
          <DateField id={`${fieldId}-back`} value={backOn} min={today} onChange={setBackOn} />
        </Field>
      </form>
    </Dialog>
  );
}

function WorkshopOut({ vehicle, onClose }: { vehicle: VehicleDetail; onClose: () => void }) {
  const actions = useVehicleActions();
  const [odometer, setOdometer] = useState(String(vehicle.currentOdometer));
  const [cost, setCost] = useState('');
  const [workshop, setWorkshop] = useState(vehicle.maintenance?.workshop ?? '');
  const [note, setNote] = useState('');
  const [tried, setTried] = useState(false);
  const problems: Record<string, string> = {};
  if (odometer === '' || !(Number(odometer) >= vehicle.currentOdometer)) problems.odometer = `At least ${formatKm(vehicle.currentOdometer)} km, the reading when it went in.`;
  if (cost !== '' && !(Number(cost) >= 0)) problems.cost = 'An amount in rupees, or leave it empty.';
  const show = (k: string) => (tried ? problems[k] : undefined);
  const save = useAction(() =>
    actions.endMaintenance(vehicle.id, {
      odometer: Number(odometer),
      ...(cost !== '' ? { cost: Number(cost) } : {}),
      ...(workshop.trim() ? { workshop: workshop.trim() } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
    }),
  );
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    setTried(true);
    if (Object.keys(problems).length || save.isPending) return;
    save.mutate(undefined, {
      onSuccess: (v) => {
        toast.success(`${v.regNumber} is back from the workshop and available.`);
        onClose();
      },
    });
  };
  useKeys('Workshop', [{ id: 'save', run: () => submit() }]);
  return (
    <Dialog
      open
      size="md"
      title={`${vehicle.regNumber} back from the workshop`}
      subtitle={vehicle.maintenance ? `In since ${formatDateTime(vehicle.maintenance.startedAt)}: ${vehicle.maintenance.reason}` : undefined}
      dirty={odometer !== String(vehicle.currentOdometer) || !!(cost || note)}
      dismissible={!save.isPending}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending} offline="ok">
            Cancel
          </Button>
          <Button type="submit" form="workshop-out-form" busy={save.isPending} busyLabel="Saving…" data-primary>
            Back in service <kbd className="kbd ml-1 bg-white/15 text-white ring-white/30">{keyHint('save')}</kbd>
          </Button>
        </>
      }
    >
      <form id="workshop-out-form" noValidate onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Odometer now (km)" problem={show('odometer')}>
          <NumberInput className="text-right" inputMode="decimal" min={vehicle.currentOdometer} value={odometer} onChange={(e) => setOdometer(e.target.value)} data-autofocus />
        </Field>
        <Field label="Cost (₹)" problem={show('cost')} hint="The workshop's bill, if you have it.">
          <NumberInput className="text-right" inputMode="decimal" min={0} value={cost} onChange={(e) => setCost(e.target.value)} />
        </Field>
        <Field label="Workshop">
          <input className="input" value={workshop} maxLength={80} onChange={(e) => setWorkshop(e.target.value)} />
        </Field>
        <Field label="Note">
          <input className="input" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="What was done" />
        </Field>
      </form>
    </Dialog>
  );
}

const stayKey = (s: MaintenanceStay) => s.id;

function WorkshopHistory({ id }: { id: string }) {
  const pages = usePageState(id, 10);
  const history = useVehicleMaintenance(id, pages.page, pages.pageSize);
  const columns = useMemo<Column<MaintenanceStay>[]>(
    () => [
      { key: 'in', header: 'In', mobile: 'title', className: 'whitespace-nowrap', cell: (s) => formatDateTime(s.startedAt) },
      {
        key: 'work',
        header: 'Work',
        cell: (s) => (
          <span className="block break-words md:min-w-[12rem]">
            {s.reason}
            {s.note && <span className="block text-xs text-slate-500">{s.note}</span>}
          </span>
        ),
      },
      { key: 'workshop', header: 'Workshop', cell: (s) => s.workshop ?? '—' },
      { key: 'out', header: 'Back', className: 'whitespace-nowrap', cell: (s) => (s.endedAt ? formatDateTime(s.endedAt) : <Badge tone="amber">Still in</Badge>) },
      { key: 'km', header: 'Km in the workshop', numeric: true, className: 'whitespace-nowrap', cell: (s) => (s.endOdometer != null ? formatKm(Math.max(0, s.endOdometer - s.startOdometer)) : '—') },
      { key: 'cost', header: 'Cost', numeric: true, className: 'whitespace-nowrap', cell: (s) => (s.cost != null ? formatINR(s.cost) : '—') },
      { key: 'by', header: 'By', cell: (s) => <span className="block break-words text-xs text-slate-600">{[s.startedBy, s.endedBy && s.endedBy !== s.startedBy ? s.endedBy : null].filter(Boolean).join(', then ')}</span> },
    ],
    [],
  );
  const total = history.data?.total ?? 0;
  return (
    <section className="space-y-3" aria-labelledby="workshop-heading">
      <h2 id="workshop-heading" className="text-base font-semibold text-slate-900">
        Workshop history
      </h2>
      <KeyTable
        label="Workshop history"
        rows={history.data?.rows}
        columns={columns}
        rowKey={stayKey}
        loading={history.isFetching}
        empty={!history.isLoading && !history.error && <EmptyState icon={Wrench} compact title="It has not been to the workshop." />}
      />
      {total > pages.pageSize && <Pagination page={pages.page} pageSize={pages.pageSize} total={total} onPageChange={pages.setPage} onPageSizeChange={pages.setPageSize} noun="stays" loading={history.isFetching} keyboard={false} />}
      {history.error && <ErrorBox error={history.error} />}
    </section>
  );
}
