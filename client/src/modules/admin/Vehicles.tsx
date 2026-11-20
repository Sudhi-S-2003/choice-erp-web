// The supervisor's Vehicles page: every vehicle of the fleet, searched and paged on the server, with the papers that run
// out soon, and adding a vehicle. A vehicle opens its own page (VehiclePage.tsx) for editing, retiring, the workshop and
// its papers. Writes need logistics:vehicle_manage (the supervisor's); the MD and dispatch read it.
import { AlertTriangle, CarFront, Plus } from 'lucide-react';
import { useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Badge, Button, Dialog, EmptyState, ErrorBox, NumberInput, PageHeader, ResultsRegion, Segmented, Select, cx } from '../../components/ui';
import { KeyTable, type Column } from '../../components/KeyTable';
import { SearchSelect, type SelectOption } from '../../components/SearchSelect';
import { Pagination } from '../../components/Pagination';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useYards } from '../../hooks/useApi';
import { SEARCH_DEBOUNCE_MS, useDebouncedValue } from '../../hooks/useDebounce';
import { usePageState } from '../../hooks/usePager';
import { useExpiringPapers, useVehicleActions, useVehiclePage } from '../../hooks/useVehicles';
import { keyHint } from '../../keyboard/keys';
import { useKeys } from '../../keyboard/useKeys';
import { countOf, formatDate, formatKm } from '../../lib/format';
import { toast } from '../../store/toast';
import { FUEL_LABEL, FUEL_TYPES, PAPER_LABEL, regNumberOf, type FuelType, type PaperInForce, type VehicleActiveFilter, type VehicleDetail, type VehicleOwnership, type VehicleRow } from '../../api/vehicles';

type Show = 'IN_SERVICE' | 'WORKSHOP' | 'RETIRED' | 'ALL';
const SHOW: Record<Show, { active: VehicleActiveFilter; status?: string; label: string }> = {
  IN_SERVICE: { active: 'true', label: 'In service' },
  WORKSHOP: { active: 'true', status: 'MAINTENANCE', label: 'In the workshop' },
  RETIRED: { active: 'false', label: 'Retired' },
  ALL: { active: 'all', label: 'All' },
};

/** Days before a paper runs out that it counts as due. */
export const DUE_DAYS = 30;
/** Today in India as YYYY-MM-DD: the papers' dates are calendar days there. */
export const todayIso = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const daysTo = (iso: string) => Math.round((Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) - Date.parse(`${todayIso()}T00:00:00Z`)) / 86_400_000);

/** The vehicle's state in words, from its status and whether it is in service. */
export function VehicleStateBadge({ v }: { v: Pick<VehicleRow, 'active' | 'status'> }) {
  if (!v.active) return <Badge tone="slate">Retired</Badge>;
  if (v.status === 'MAINTENANCE') return <Badge tone="amber">In the workshop</Badge>;
  if (v.status === 'ON_TRIP') return <Badge tone="blue">On a trip</Badge>;
  return <Badge tone="emerald">Available</Badge>;
}

/** A paper's validity in words: run out, due within the month, or in force. */
export function PaperDue({ paper, empty = 'No papers on record' }: { paper: PaperInForce | null | undefined; empty?: string }) {
  if (!paper) return <span className="text-xs text-amber-700">{empty}</span>;
  const label = PAPER_LABEL[paper.kind];
  if (paper.expired) return <Badge tone="rose">{`${label} ran out ${formatDate(paper.validUntil)}`}</Badge>;
  if (daysTo(paper.validUntil) <= DUE_DAYS) return <Badge tone="amber">{`${label} due ${formatDate(paper.validUntil)}`}</Badge>;
  return <span className="text-xs text-slate-600">{`Next: ${label}, ${formatDate(paper.validUntil)}`}</span>;
}

const rowKey = (v: VehicleRow) => v.id;
/** The table's least width (KeyTable takes no class for its table): the fixed columns plus room for the papers. */
const VEHICLES_TABLE_MIN = '[&_table]:min-w-[69rem]';
const FUEL_OPTIONS = [{ value: '', label: 'Not recorded' }, ...FUEL_TYPES.map((f) => ({ value: f, label: FUEL_LABEL[f] }))];

export default function Vehicles() {
  const navigate = useNavigate();
  const canManage = useActor().can(DESK_ACCESS.vehicleManage);
  const [show, setShow] = useState<Show>('IN_SERVICE');
  const [q, setQ] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const tableWrap = useRef<HTMLDivElement>(null);
  const search = useDebouncedValue(q.trim(), SEARCH_DEBOUNCE_MS);
  const pages = usePageState(`${show}|${search}`);
  const paged = useVehiclePage({ page: pages.page, limit: pages.pageSize, search, ...SHOW[show] });
  const [adding, setAdding] = useState(false);
  useKeys('Vehicles', [
    { id: 'filter', run: () => searchRef.current?.focus() },
    ...(canManage ? [{ id: 'create' as const, run: () => setAdding(true) }] : []),
  ]);

  // Every column but the papers keeps a fixed width, so a search or the filter never moves the columns; the papers take
  // what is left (the table is never narrower than VEHICLES_TABLE_MIN, and scrolls sideways below that)
  const columns = useMemo<Column<VehicleRow>[]>(
    () => [
      { key: 'reg', header: 'Registration', mobile: 'title', width: '9rem', className: 'whitespace-nowrap', cell: (v) => <span className="font-mono font-semibold text-slate-900">{v.regNumber}</span> },
      {
        key: 'model',
        header: 'Model',
        width: '12.5rem',
        cell: (v) => (
          <span className="block break-words md:min-w-[11rem]">
            {v.model}
            {v.fuelType && <span className="text-xs text-slate-500"> · {FUEL_LABEL[v.fuelType]}</span>}
          </span>
        ),
      },
      { key: 'own', header: 'Ownership', width: '9rem', cell: (v) => <span className="block break-words md:min-w-[7rem]">{v.ownership === 'HIRED' ? `Hired${v.ownerName ? ` from ${v.ownerName}` : ''}` : 'Own'}</span> },
      { key: 'state', header: 'State', width: '9rem', className: 'whitespace-nowrap', cell: (v) => <VehicleStateBadge v={v} /> },
      { key: 'yard', header: 'Yard', width: '8rem', cell: (v) => v.yardName ?? '—' },
      { key: 'odo', header: 'Odometer', numeric: true, width: '7.5rem', className: 'whitespace-nowrap', cell: (v) => `${formatKm(v.currentOdometer)} km` },
      { key: 'papers', header: 'Papers', cell: (v) => <PaperDue paper={v.nextPaperDue} /> },
    ],
    [],
  );

  const total = paged.data?.total ?? 0;
  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Supervisor"
        title="Vehicles"
        subtitle={paged.data ? `${countOf(total, 'vehicle')}, ${SHOW[show].label.toLowerCase()}${search ? ', matching the search' : ''}` : 'Every vehicle of the fleet, the workshop and their papers.'}
        actions={
          canManage && (
            <Button onClick={() => setAdding(true)} offline="ok">
              <Plus className="h-4 w-4" /> Add vehicle <kbd className="kbd ml-1 bg-white/15 text-white ring-white/30">{keyHint('create')}</kbd>
            </Button>
          )
        }
      />
      <ExpiringPapers />
      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-[14rem] max-w-md flex-1">
          <span className="label">
            Search <kbd className="kbd ml-1">{keyHint('filter')}</kbd>
          </span>
          <input
            ref={searchRef}
            className="input"
            type="search"
            placeholder="Registration or model"
            value={q}
            maxLength={60}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                tableWrap.current?.querySelector<HTMLElement>('table, [data-row]')?.focus();
              }
            }}
          />
        </label>
        <Segmented<Show> ariaLabel="Which vehicles" value={show} onChange={setShow} options={(Object.keys(SHOW) as Show[]).map((k) => ({ value: k, label: SHOW[k].label }))} />
      </div>
      {/* Everything the list shows takes this place, so a shorter answer never pulls the search up while someone types */}
      <ResultsRegion className="space-y-5" aria-busy={paged.isFetching || undefined}>
        {paged.error && <ErrorBox error={paged.error} />}
        <div ref={tableWrap} className={VEHICLES_TABLE_MIN}>
          <KeyTable
            label="Vehicles"
            rows={paged.data?.rows}
            columns={columns}
            rowKey={rowKey}
            onOpen={(v) => navigate(`/admin/vehicles/${v.id}`)}
            loading={paged.isFetching}
            muted={(v) => !v.active}
            empty={
              !paged.isLoading &&
              !paged.error && (
                <EmptyState
                  icon={CarFront}
                  title={search ? 'No vehicle matches the search.' : show === 'RETIRED' ? 'No retired vehicles.' : show === 'WORKSHOP' ? 'No vehicle is in the workshop.' : 'No vehicles yet.'}
                  description={search ? 'Search looks at the registration and the model.' : undefined}
                  action={
                    canManage && !search && show === 'IN_SERVICE' ? (
                      <Button onClick={() => setAdding(true)} offline="ok">
                        Add vehicle
                      </Button>
                    ) : undefined
                  }
                />
              )
            }
          />
        </div>
        <Pagination page={pages.page} pageSize={pages.pageSize} total={total} onPageChange={pages.setPage} onPageSizeChange={pages.setPageSize} noun="vehicles" loading={paged.isFetching} />
      </ResultsRegion>
      {adding && <VehicleForm onClose={() => setAdding(false)} onSaved={(v) => navigate(`/admin/vehicles/${v.id}`)} />}
    </div>
  );
}

/** The papers of vehicles in service that run out within the month, or already have. */
function ExpiringPapers() {
  const { data } = useExpiringPapers(1, 5, DUE_DAYS);
  if (!data || data.total === 0) return null;
  return (
    <section className="card tint-alert p-4" aria-label="Papers running out">
      <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-900">
        <AlertTriangle className="h-4 w-4 text-rose-600" aria-hidden /> {countOf(data.total, 'paper')} run out within {DUE_DAYS} days or already have
      </h2>
      <ul className="space-y-1 text-sm">
        {data.rows.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-2">
            <Link to={`/admin/vehicles/${p.vehicleId}`} className="inline-flex items-center font-mono font-semibold text-brand-700 hover:underline [@media(pointer:coarse)]:min-h-[48px]">
              {p.regNumber}
            </Link>
            <span className="text-slate-700">{PAPER_LABEL[p.kind]}</span>
            <span className="text-slate-500">{p.number}</span>
            <Badge tone={p.expired ? 'rose' : 'amber'}>{p.expired ? `ran out ${formatDate(p.validUntil)}` : `due ${formatDate(p.validUntil)}`}</Badge>
          </li>
        ))}
      </ul>
      {data.total > data.rows.length && <p className="mt-2 text-xs text-slate-600">{`${countOf(data.total - data.rows.length, 'more')} show on each vehicle's row below.`}</p>}
    </section>
  );
}

// ---------------------------------------------------------------- add and edit

/**
 * A field with its label and its message. `htmlFor` (the field's id): the label sits beside the field instead of round it,
 * for a list (Select, SearchSelect) or a date (DateField), so a click in the open list or the calendar never reaches the
 * field again.
 */
export function Field({ label, hint, problem, children, wide, htmlFor }: { label: string; hint?: string; problem?: string; children: ReactNode; wide?: boolean; htmlFor?: string }) {
  const note = problem ? <span className="mt-1 block text-xs text-rose-700">{problem}</span> : hint ? <span className="mt-1 block text-xs text-slate-500">{hint}</span> : null;
  if (htmlFor)
    return (
      <div className={cx('block', wide && 'sm:col-span-2')}>
        <label htmlFor={htmlFor} className="label">
          {label}
        </label>
        {children}
        {note}
      </div>
    );
  return (
    <label className={cx('block', wide && 'sm:col-span-2')}>
      <span className="label">{label}</span>
      {children}
      {note}
    </label>
  );
}

/** Add a vehicle (no `vehicle`), or edit one. */
export function VehicleForm({ vehicle, onClose, onSaved }: { vehicle?: VehicleDetail; onClose: () => void; onSaved?: (v: VehicleDetail) => void }) {
  const actions = useVehicleActions();
  const { data: yards = [] } = useYards();
  const [reg, setReg] = useState(vehicle?.regNumber ?? '');
  const [model, setModel] = useState(vehicle?.model ?? '');
  const [payload, setPayload] = useState(vehicle ? String(vehicle.payloadCapacity) : '');
  const [odometer, setOdometer] = useState(vehicle ? String(vehicle.currentOdometer) : '');
  const [odometerReason, setOdometerReason] = useState('');
  const [ownership, setOwnership] = useState<VehicleOwnership>(vehicle?.ownership ?? 'OWN');
  const [ownerName, setOwnerName] = useState(vehicle?.ownerName ?? '');
  const [fuel, setFuel] = useState<FuelType | ''>(vehicle?.fuelType ?? '');
  const [yardId, setYardId] = useState('');
  const [tried, setTried] = useState(false);
  const fieldId = useId();
  const yardOptions = useMemo<SelectOption[]>(() => yards.map((y) => ({ value: y.id, label: y.name })), [yards]);
  const regLocked = !!vehicle && vehicle.journeys > 0;

  const regNumber = regNumberOf(reg);
  const odometerDown = !!vehicle && odometer !== '' && Number(odometer) < vehicle.currentOdometer;
  const problems: Record<string, string> = {};
  if (!regNumber) problems.reg = 'A registration such as KL-01-AB-1234 or 22-BH-1234-AB.';
  if (!model.trim()) problems.model = 'Enter the model.';
  if (!(Number(payload) >= 1 && Number(payload) <= 60000)) problems.payload = '1 to 60,000 kg.';
  if (odometer === '' || !(Number(odometer) >= 0 && Number(odometer) <= 9_999_999)) problems.odometer = 'The reading in km.';
  if (odometerDown && !odometerReason.trim()) problems.odometerReason = `It reads ${formatKm(vehicle!.currentOdometer)} km now: say why it goes down.`;
  if (ownership === 'HIRED' && !ownerName.trim()) problems.ownerName = 'Whose vehicle it is.';
  if (!vehicle && !yardId) problems.yard = 'Where it parks.';
  const show = (k: string) => (tried ? problems[k] : undefined);

  const save = useAction(() => {
    const body = {
      regNumber: regNumber!,
      model: model.trim(),
      payloadCapacity: Number(payload),
      currentOdometer: Number(odometer),
      ownership,
      ...(ownership === 'HIRED' ? { ownerName: ownerName.trim() } : {}),
      ...(fuel ? { fuelType: fuel } : {}),
    };
    return vehicle ? actions.update(vehicle.id, { ...body, ...(odometerDown ? { odometerReason: odometerReason.trim() } : {}) }) : actions.create({ ...body, yardId });
  });

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    setTried(true);
    if (Object.keys(problems).length || save.isPending) return;
    save.mutate(undefined, {
      onSuccess: (v) => {
        toast.success(vehicle ? `${v.regNumber} saved.` : `${v.regNumber} added to the fleet.`);
        onClose();
        onSaved?.(v);
      },
    });
  };
  useKeys('Vehicle form', [{ id: 'save', run: () => submit() }]);

  const dirty = vehicle
    ? reg !== vehicle.regNumber ||
      model !== vehicle.model ||
      payload !== String(vehicle.payloadCapacity) ||
      odometer !== String(vehicle.currentOdometer) ||
      ownership !== vehicle.ownership ||
      ownerName !== (vehicle.ownerName ?? '') ||
      fuel !== (vehicle.fuelType ?? '')
    : !!(reg || model || payload || odometer || ownerName || fuel || yardId);
  return (
    <Dialog
      open
      size="lg"
      title={vehicle ? `Edit ${vehicle.regNumber}` : 'Add a vehicle'}
      subtitle={vehicle ? (regLocked ? 'The registration cannot change: this vehicle has trips or transfers on record.' : undefined) : 'It starts available, at the yard you choose.'}
      dirty={dirty}
      dismissible={!save.isPending}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending} offline="ok">
            Cancel
          </Button>
          <Button type="submit" form="vehicle-form" busy={save.isPending} busyLabel="Saving…" data-primary>
            {vehicle ? 'Save' : 'Add vehicle'} <kbd className="kbd ml-1 bg-white/15 text-white ring-white/30">{keyHint('save')}</kbd>
          </Button>
        </>
      }
    >
      <form id="vehicle-form" noValidate onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Registration" problem={show('reg')} hint={regNumber && regNumber !== reg ? `Saved as ${regNumber}` : undefined}>
          <input className="input font-mono uppercase" value={reg} maxLength={16} onChange={(e) => setReg(e.target.value)} disabled={regLocked} autoComplete="off" spellCheck={false} {...(regLocked ? {} : { 'data-autofocus': true })} />
        </Field>
        <Field label="Model" problem={show('model')}>
          <input className="input" value={model} maxLength={60} onChange={(e) => setModel(e.target.value)} placeholder="Tata Ace Gold" {...(regLocked ? { 'data-autofocus': true } : {})} />
        </Field>
        <Field label="Payload (kg)" problem={show('payload')}>
          <NumberInput className="text-right" inputMode="numeric" min={1} max={60000} value={payload} onChange={(e) => setPayload(e.target.value)} />
        </Field>
        <Field label="Odometer (km)" problem={show('odometer')} hint={vehicle ? 'Trips move it; change it here only when the reading is wrong.' : undefined}>
          <NumberInput className="text-right" inputMode="decimal" min={0} value={odometer} onChange={(e) => setOdometer(e.target.value)} />
        </Field>
        {odometerDown && (
          <Field label="Why the reading goes down" problem={show('odometerReason')} wide>
            <input className="input" value={odometerReason} maxLength={200} onChange={(e) => setOdometerReason(e.target.value)} placeholder="Meter replaced at the workshop" />
          </Field>
        )}
        <fieldset className="sm:col-span-2">
          <legend className="label">Ownership</legend>
          <Segmented<VehicleOwnership>
            ariaLabel="Ownership"
            value={ownership}
            onChange={setOwnership}
            options={[
              { value: 'OWN', label: 'Own' },
              { value: 'HIRED', label: 'Hired' },
            ]}
          />
        </fieldset>
        {ownership === 'HIRED' && (
          <Field label="Owner" problem={show('ownerName')}>
            <input className="input" value={ownerName} maxLength={80} onChange={(e) => setOwnerName(e.target.value)} />
          </Field>
        )}
        <Field label="Fuel" htmlFor={`${fieldId}-fuel`}>
          <Select id={`${fieldId}-fuel`} value={fuel} onChange={(v) => setFuel(v as FuelType | '')} options={FUEL_OPTIONS} />
        </Field>
        {!vehicle && (
          // The yards are data that grows: the searchable list, as the fleet board's yard correction uses
          <Field label="Parks at" problem={show('yard')} htmlFor={`${fieldId}-yard`}>
            <SearchSelect id={`${fieldId}-yard`} value={yardId} onChange={setYardId} options={yardOptions} placeholder="Choose a yard…" />
          </Field>
        )}
      </form>
    </Dialog>
  );
}
