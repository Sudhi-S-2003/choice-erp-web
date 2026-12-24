// A1: Rules & settings → Godowns. The open company's godowns (CTL: Main + World Market; FS: Main): the supervisor
// adds, edits and deactivates them and decides which company each belongs to (an empty godown moves to the
// sister company's book). The MD may view. Transfers between godowns stay within one company. Each godown has its
// temperature zones and its bins (0.1.0, M2; GodownBins.tsx).
import { ArrowRightLeft, Boxes, Eye, Pencil, Plus, Power, Warehouse } from 'lucide-react';
import { useId, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { LoadFailed } from '../../components/messages';
import { Badge, Button, Modal, Select, SkeletonTable } from '../../components/ui';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useManageGodowns } from '../../hooks/useApi';
import { useAdminActions } from '../../hooks/useAdminActions';
import { ZONES, ZONE_LABEL, type Zone } from '../../domain/bins';
import { TALLY_POSTING_LABEL, godownSchema } from '../../domain/godowns';
import { idParam, withParam } from '../../domain/listParams';
import { countOf } from '../../lib/format';
import { confirmDelete, type DeleteRequest } from '../../store/confirm';
import { askNote } from '../../store/noteDialog';
import { toast } from '../../store/toast';
import type { CompanyCode, Godown } from '../../types';
import { BIN_FILTER_KEYS, GodownBins } from './GodownBins';
import { SettingsShell } from './SettingsPage';

type Form = { name: string; code: string; address: string; pincode: string; city: string; tallyPosting: NonNullable<Godown['tallyPosting']>; zones: Zone[] };
const BLANK: Form = { name: '', code: '', address: '', pincode: '', city: '', tallyPosting: 'MAIN_LOCATION', zones: ['DRY'] };
const SISTER: Record<CompanyCode, CompanyCode> = { CTL: 'FS', FS: 'CTL' };
const POSTING_OPTIONS = Object.entries(TALLY_POSTING_LABEL).map(([value, label]) => ({ value, label }));

export default function Godowns() {
  const admin = useAdminActions();
  const { data, error, isLoading, refetch } = useManageGodowns();
  const actor = useActor();
  const canEdit = actor.can(DESK_ACCESS.godownsEdit);
  const [editing, setEditing] = useState<{ id: string | null; form: Form } | null>(null);
  const canSeeBins = actor.can(DESK_ACCESS.binsView);
  const canEditBins = actor.can(DESK_ACCESS.binsEdit);
  // The open bins dialog in the address with its filters (27 Nov 2026), so a refresh keeps the same view; closing removes them all
  const [params, setParams] = useSearchParams();
  const binsOf = canSeeBins ? idParam(params, 'bins') : '';
  const setBinsOf = (id: string | null) =>
    setParams(
      (p) => {
        const q = withParam(p, 'bins', id);
        if (!id) for (const k of BIN_FILTER_KEYS) q.delete(k);
        return q;
      },
      { replace: true },
    );
  const [errors, setErrors] = useState<Partial<Record<keyof Form, string>>>({});
  const fieldId = useId();

  const godowns = data?.godowns ?? [];
  const save = useAction(({ id, form }: { id: string | null; form: Form }) => (id ? admin.updateGodown(id, form, actor.id) : admin.createGodown(form, actor.id)));
  const toggle = useAction(({ id, active }: { id: string; active: boolean }) => admin.setGodownActive(id, active, actor.id));
  const move = useAction(({ id, to }: { id: string; to: CompanyCode }) => admin.moveGodown(id, to, actor.id));

  const submit = () => {
    if (!editing) return;
    const r = godownSchema.safeParse(editing.form);
    if (!r.success) {
      setErrors(Object.fromEntries(r.error.issues.map((i) => [i.path[0], i.message])));
      return;
    }
    setErrors({});
    save.mutate(editing, { onSuccess: (g) => (setEditing(null), toast.success(`${g.name} saved.`)) });
  };

  const moveTo = async (g: (typeof godowns)[number]) => {
    const to = SISTER[data!.company.code];
    const note = await askNote({
      title: `Move ${g.name} to ${to}?`,
      message: `It becomes inactive here (its history stays in this book) and is added to ${to}'s godowns when that book next opens. Only an empty godown can move.`,
      label: 'Type MOVE to confirm',
      confirmLabel: 'Move godown',
      tone: 'warning',
    });
    if (note?.trim().toUpperCase() !== 'MOVE') return note !== null && toast.error('Not moved: type MOVE to confirm.');
    move.mutate({ id: g.id, to }, { onSuccess: () => toast.success(`${g.name} moved to ${to}.`) });
  };

  const binsGodown = godowns.find((g) => g.id === binsOf);
  const field = (key: Exclude<keyof Form, 'zones'>, label: string, props: { mono?: boolean; hint?: string; wide?: boolean } = {}) => {
    if (!editing) return null;
    const note = errors[key] ? <span className="mt-1 block text-xs text-rose-600">{errors[key]}</span> : props.hint && <span className="mt-1 block text-xs text-slate-500">{props.hint}</span>;
    // The list is named by a label beside it, not round it: a click in the open list must not reach the field again
    if (key === 'tallyPosting')
      return (
        <div className={props.wide ? 'sm:col-span-2' : ''}>
          <label htmlFor={`${fieldId}-posting`} className="label">
            {label}
          </label>
          <Select
            id={`${fieldId}-posting`}
            className="min-h-[40px]"
            value={editing.form.tallyPosting}
            onChange={(v) => setEditing({ ...editing, form: { ...editing.form, tallyPosting: v as Form['tallyPosting'] } })}
            options={POSTING_OPTIONS}
          />
          {note}
        </div>
      );
    return (
      <label className={props.wide ? 'sm:col-span-2' : ''}>
        <span className="label">{label}</span>
        <input className={`input min-h-[40px] ${props.mono ? 'font-mono' : ''}`} value={editing.form[key]} onChange={(e) => setEditing({ ...editing, form: { ...editing.form, [key]: e.target.value } })} />
        {note}
      </label>
    );
  };

  return (
    <SettingsShell subtitle={`Godowns of ${data?.company.name ?? 'this company'}: where its stock sits and its e-Way Bills and challans dispatch from.`}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">
          Each godown belongs to one company. Transfers (G2G challans) run between godowns of the same company
          {godowns.filter((g) => g.active).length < 2 ? ': with one godown, this company has no transfers.' : '.'}
        </p>
        {canEdit ? (
          <Button onClick={() => (setErrors({}), setEditing({ id: null, form: BLANK }))}>
            <Plus className="h-4 w-4" /> Add godown
          </Button>
        ) : (
          <Badge tone="slate">
            <Eye className="h-3.5 w-3.5" /> View only — the supervisor edits
          </Badge>
        )}
      </div>
      {error && !data && <LoadFailed error={error} onRetry={refetch} what="the godowns" />}
      {isLoading && <SkeletonTable columns={3} rows={3} widths={[2.4, 1, 1]} tableOnly label="Loading the godowns…" />}
      <ul className="space-y-3">
        {godowns.map((g) => (
          <li key={g.id} className={`card p-4 ${g.active ? 'tint-trip' : 'opacity-70'}`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-3">
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-slate-600 ring-1 ring-inset ring-slate-200">
                  <Warehouse className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <b className="text-slate-900">{g.name}</b>
                    <span className="font-mono text-xs text-slate-500">{g.code}</span>
                    {g.active ? <Badge tone="emerald">Active</Badge> : <Badge tone="slate">{g.movedTo ? `Moved to ${g.movedTo}` : 'Inactive'}</Badge>}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-600">
                    {g.address} · {g.city && `${g.city} `}
                    {g.pincode}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500">
                    Company: <b className="text-slate-700">{data?.company.code}</b> · Tally: {TALLY_POSTING_LABEL[g.tallyPosting]}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500">
                    Zones: {g.zones.map((z) => ZONE_LABEL[z]).join(', ') || 'none'} · {countOf(g.binCount, 'bin')}
                  </div>
                  {g.active && g.blockers.length > 0 && <div className="mt-1 text-[11px] text-slate-500">In use: {g.blockers.join('; ')}.</div>}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
              {canSeeBins && (
                <Button size="sm" variant="secondary" offline="ok" onClick={() => setBinsOf(g.id)}>
                  <Boxes className="h-3.5 w-3.5" /> Bins<span className="sr-only"> of {g.name}</span>
                </Button>
              )}
              {canEdit && !g.movedTo && (
                <>
                  <Button
                    size="sm"
                    variant="secondary"
                    offline="pause"
                    onClick={() => (setErrors({}), setEditing({ id: g.id, form: { name: g.name, code: g.code, address: g.address, pincode: g.pincode, city: g.city, tallyPosting: g.tallyPosting, zones: g.zones } }))}
                  >
                    <Pencil className="h-3.5 w-3.5" /> Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    offline="pause"
                    disabled={(g.active && g.blockers.length > 0)}
                    busy={toggle.isPending && toggle.variables?.id === g.id}
                    busyLabel={g.active ? 'Deactivating…' : 'Reactivating…'}
                    tooltip={g.blockers.join('; ') || undefined}
                    onClick={async () => {
                      // Deactivating asks first (D2-50); a godown is never deleted, its documents keep it. Reactivating does not ask
                      if (g.active && !(await confirmDelete(godownDeleteWords(g.name)))) return;
                      toggle.mutate(
                        { id: g.id, active: !g.active },
                        { onSuccess: () => toast.success(g.active ? `${g.name} deactivated; its history stays in this book.` : `${g.name} is active again.`) },
                      );
                    }}
                  >
                    <Power className="h-3.5 w-3.5" /> {g.active ? 'Deactivate' : 'Reactivate'}
                  </Button>
                  {g.active && (
                    <Button
                      size="sm"
                      variant="secondary"
                      offline="pause"
                      disabled={g.blockers.length > 0}
                      busy={move.isPending && move.variables?.id === g.id}
                      busyLabel="Moving…"
                      tooltip={g.blockers.join('; ') || undefined}
                      onClick={() => void moveTo(g)}
                    >
                      <ArrowRightLeft className="h-3.5 w-3.5" /> Move to {data && SISTER[data.company.code]}
                    </Button>
                  )}
                </>
              )}
              </div>
            </div>
          </li>
        ))}
      </ul>
      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing?.id ? 'Edit godown' : 'Add godown'}
        subtitle={`Belongs to ${data?.company.name ?? ''}`}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" offline="ok" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button busy={save.isPending} busyLabel="Saving…" onClick={submit}>
              Save godown
            </Button>
          </div>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {field('name', 'Name', { wide: true })}
          {field('code', 'Code', { mono: true, hint: '2–8 letters or digits, with GDN- before them or not' })}
          {field('pincode', 'Pincode', { mono: true })}
          {field('address', 'Address (printed on e-Way Bills and challans)', { wide: true })}
          {field('city', 'City or town', { wide: true, hint: 'Printed as the place on e-Way Bills. Empty: the company’s city.' })}
          {field('tallyPosting', 'Posts to Tally as', { wide: true, hint: 'World Market stock lives in WM- items in CTL’s Tally (tally-mapping.md §6).' })}
          {editing && (
            <fieldset className="sm:col-span-2">
              <legend className="label">Zones its bins may take</legend>
              <div className="flex flex-wrap gap-4">
                {ZONES.map((z) => (
                  <label key={z} className="flex items-center gap-2 text-sm [@media(pointer:coarse)]:min-h-[44px]">
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-slate-300 text-brand-600"
                      checked={editing.form.zones.includes(z)}
                      onChange={(e) => setEditing({ ...editing, form: { ...editing.form, zones: ZONES.filter((x) => (x === z ? e.target.checked : editing.form.zones.includes(x))) } })}
                    />
                    {ZONE_LABEL[z]}
                  </label>
                ))}
              </div>
              {errors.zones && <span className="mt-1 block text-xs text-rose-600">{errors.zones}</span>}
            </fieldset>
          )}
        </div>
      </Modal>
      {binsGodown && <GodownBins godown={binsGodown} canEdit={canEditBins} onClose={() => setBinsOf(null)} />}
    </SettingsShell>
  );
}

/** The deactivate question for a godown (D2-50): referenced, so Deactivate, never Delete. */
export const godownDeleteWords = (name: string): DeleteRequest => ({
  what: 'godown',
  name,
  referenced: true,
  effect: 'It leaves the pickers and no stock can move into it. Its history stays in this book, and it can be reactivated.',
});
