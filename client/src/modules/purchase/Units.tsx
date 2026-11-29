// The units (release 0.1.0, M7; product:master_manage): by code, searched and paged on the server, the inactive ones when asked
// for. A unit's code never changes; its name, GST unit (UQC) and decimals do. Deactivated with a reason once no active item uses
// it, brought back with one; never deleted.
import { Pencil, Plus, Power, RotateCcw, Scale } from 'lucide-react';
import { useId, useState } from 'react';
import { UNIT_CODE, UNIT_LIMITS, type ApiUnit } from '../../api/units';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { LoadFailed } from '../../components/messages';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { flag, text, useListFilters } from '../../hooks/useListFilters';
import { SearchSelect } from '../../components/SearchSelect';
import { Badge, Button, ButtonKey, Dialog, ErrorBox, Pagination, ResultsRegion, Select, SkeletonTable, Table, TableScroll, TBody, TD, TH, THead, TR, cx } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useAction } from '../../hooks/useApi';
import { useAppMutation } from '../../hooks/useAppMutation';
import { useSettled } from '../../hooks/usePagedLists';
import { usePageState } from '../../hooks/usePager';
import { decimalsWords, useUnitActions, useUnitPage, useUqcList } from '../../hooks/useUnits';
import { keyHint } from '../../keyboard/keys';
import { useKeys } from '../../keyboard/useKeys';
import { countOf } from '../../lib/format';
import { formatInstant } from '../../lib/time';
import { askReason } from '../../store/noteDialog';
import { toast } from '../../store/toast';

/** The service takes a reason of 3 to 500 characters. */
const REASON_MAX = 500;
const DECIMALS = [0, 1, 2, 3].map((d) => ({ value: String(d), label: d === 0 ? '0 (whole numbers)' : String(d) }));

export function Units() {
  const canManage = useActor().can(DESK_ACCESS.itemListsManage);
  // The search and the switch live in the address (?q=, ?inactive=1; 27 Nov 2026): a refresh or Back keeps them
  const f = useListFilters({ q: text(), includeInactive: flag('inactive') });
  const { q: search, includeInactive } = f.values;
  const settled = useSettled(search.trim());
  const pages = usePageState(`${settled}|${includeInactive}`);
  const { data, isLoading, isFetching, error, refetch } = useUnitPage({ search: settled, includeInactive, page: pages.page, limit: pages.pageSize });
  const rows = data?.rows ?? [];
  const units = useUnitActions();
  const off = useAction((v: { id: string; reason: string }) => units.deactivate(v.id, v.reason));
  const on = useAction((v: { id: string; reason: string }) => units.reactivate(v.id, v.reason));
  const [editing, setEditing] = useState<ApiUnit | 'new' | null>(null);
  useKeys('Add unit', canManage ? [{ id: 'create', run: () => setEditing('new') }] : []);

  const onDeactivate = async (u: ApiUnit) => {
    const reason = await askReason({ title: `Deactivate ${u.code}?`, message: 'It leaves the pickers, and no item takes it from now on. You can bring it back later.', confirmLabel: 'Deactivate', tone: 'danger' }, REASON_MAX);
    if (reason) off.mutate({ id: u.id, reason }, { onSuccess: () => toast.info(`${u.code} deactivated.`) });
  };
  const onReactivate = async (u: ApiUnit) => {
    const reason = await askReason({ title: `Bring ${u.code} back?`, message: 'It shows in the pickers again.', confirmLabel: 'Bring back', tone: 'primary' }, REASON_MAX);
    if (reason) on.mutate({ id: u.id, reason }, { onSuccess: () => toast.success(`${u.code} is back in use.`) });
  };

  return (
    <section className="space-y-3" aria-label="Units">
      <SearchFilterBar
        onClear={f.clear}
        search={{ value: search, onChange: (v) => f.set('q', v), placeholder: 'Code or name', label: 'Search units' }}
        toggles={[{ id: 'inactive', label: 'Show inactive ones', value: includeInactive, onChange: (v) => f.set('includeInactive', v) }]}
        count={{ total: isLoading ? null : data?.total, capped: data?.capped, noun: ['unit', 'units'] }}
        keysName="Units"
        actions={
          canManage && (
            <Button onClick={() => setEditing('new')}>
              <Plus className="h-4 w-4" /> Add a unit <ButtonKey>{keyHint('create')}</ButtonKey>
            </Button>
          )
        }
      />
      <ResultsRegion aria-busy={isFetching || undefined}>
        {error && !data ? (
          <LoadFailed error={error} onRetry={refetch} what="the units" />
        ) : isLoading ? (
          <SkeletonTable columns={6} rows={5} tableOnly label="Loading the units…" />
        ) : rows.length === 0 ? (
          <FilteredEmpty compact filtered={!!settled} noun="units" onClear={f.clear} empty={{ icon: Scale, title: 'No units yet' }} />
        ) : (
          <div>
            <TableScroll label="Units" className="card">
              <Table className="min-w-[52rem]">
                <THead>
                  <TH width="7rem">Code</TH>
                  <TH>Name</TH>
                  <TH width="12rem">GST unit (UQC)</TH>
                  <TH width="9rem">Quantities</TH>
                  <TH numeric width="6rem">
                    Items
                  </TH>
                  <TH width="14rem" />
                </THead>
                <TBody>
                  {rows.map((u) => (
                    <TR key={u.id} muted={!u.active}>
                      <TD className="break-words font-medium">{u.code}</TD>
                      <TD className="min-w-[10rem] break-words">
                        {u.name}
                        {!u.active && (
                          <>
                            <Badge tone="slate" className="ml-2">
                              Inactive
                            </Badge>
                            <span className="block text-xs text-slate-600">
                              Deactivated {u.deactivatedAt ? formatInstant(u.deactivatedAt) : ''}
                              {u.deactivatedByName ? ` by ${u.deactivatedByName}` : ''}
                              {u.deactivateReason ? `: ${u.deactivateReason}` : ''}
                            </span>
                          </>
                        )}
                      </TD>
                      <TD className="break-words">
                        {u.uqc}
                        {u.uqcName && <span className="text-slate-600"> · {u.uqcName}</span>}
                      </TD>
                      <TD>{decimalsWords(u.decimals)}</TD>
                      <TD numeric>{(u.items ?? 0).toLocaleString('en-IN')}</TD>
                      <TD align="right">
                        {canManage && (
                          <span className="inline-flex flex-wrap justify-end gap-1">
                            <Button size="sm" variant="ghost" onClick={() => setEditing(u)}>
                              <Pencil className="h-3.5 w-3.5" /> Change<span className="sr-only"> {u.code}</span>
                            </Button>
                            {u.active ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                offline="pause"
                                className="text-rose-700"
                                disabled={(u.activeItems ?? 0) > 0}
                                tooltip={(u.activeItems ?? 0) > 0 ? `${countOf(u.activeItems ?? 0, 'active item')} measured in it` : undefined}
                                busy={off.isPending && off.variables?.id === u.id}
                                busyLabel="Deactivating…"
                                onClick={() => void onDeactivate(u)}
                              >
                                <Power className="h-3.5 w-3.5" /> Deactivate<span className="sr-only"> {u.code}</span>
                              </Button>
                            ) : (
                              <Button size="sm" variant="ghost" offline="pause" busy={on.isPending && on.variables?.id === u.id} busyLabel="Bringing back…" onClick={() => void onReactivate(u)}>
                                <RotateCcw className="h-3.5 w-3.5" /> Bring back<span className="sr-only"> {u.code}</span>
                              </Button>
                            )}
                          </span>
                        )}
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </TableScroll>
            <Pagination page={pages.page} pageSize={pages.pageSize} total={data?.total ?? 0} more={data?.capped} onPageChange={pages.setPage} onPageSizeChange={pages.setPageSize} noun="units" loading={isFetching} />
          </div>
        )}
      </ResultsRegion>
      {editing && <UnitDialog unit={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </section>
  );
}

function UnitDialog({ unit, onClose }: { unit: ApiUnit | null; onClose: () => void }) {
  const [code, setCode] = useState(unit?.code ?? '');
  const [name, setName] = useState(unit?.name ?? '');
  const [uqc, setUqc] = useState(unit?.uqc ?? '');
  const [decimals, setDecimals] = useState(String(unit?.decimals ?? 0));
  const ids = useId();
  const units = useUnitActions();
  const uqcList = useUqcList();
  const body = { name, uqc, decimals: Number(decimals) };
  const save = useAppMutation(() => (unit ? units.update(unit.id, body) : units.create(code, body)), {
    quietError: true,
    success: (u) => (unit ? `${u.code} saved.` : `${u.code} added.`),
    onSuccess: onClose,
  });
  const dirty = code !== (unit?.code ?? '') || name.trim() !== (unit?.name ?? '') || uqc !== (unit?.uqc ?? '') || decimals !== String(unit?.decimals ?? 0);
  const badCode = !unit && code.trim() !== '' && !UNIT_CODE.test(code.trim());
  const ready = !!code.trim() && !badCode && !!name.trim() && !!uqc && dirty;
  const submit = () => {
    if (ready && !save.isPending) save.mutate();
  };
  useKeys('Unit form', [{ id: 'save', run: submit }]);
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      dirty={dirty}
      dismissible={!save.isPending}
      title={unit ? `Change ${unit.code}` : 'Add a unit'}
      subtitle={unit ? 'The code never changes: documents and Tally know the unit by it.' : undefined}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="unit-form" disabled={!ready} busy={save.isPending} busyLabel="Saving…" data-primary>
            {unit ? 'Save' : 'Add'} <ButtonKey>{keyHint('save')}</ButtonKey>
          </Button>
        </>
      }
    >
      <form
        id="unit-form"
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {!unit && (
          <label className="block">
            <span className="label">Code</span>
            <input className="input" value={code} maxLength={UNIT_LIMITS.code} onChange={(e) => setCode(e.target.value)} placeholder="Box" aria-invalid={badCode || undefined} data-autofocus />
            <span className={cx('mt-1 block text-xs', badCode ? 'text-rose-700' : 'text-slate-500')}>
              {badCode ? 'Letters, digits, spaces, dots, dashes or slashes, starting with a letter.' : 'What quantities are written with. It cannot be changed later.'}
            </span>
          </label>
        )}
        <label className="block">
          <span className="label">Name</span>
          <input className="input" value={name} maxLength={UNIT_LIMITS.name} onChange={(e) => setName(e.target.value)} placeholder="Boxes" data-autofocus={unit ? true : undefined} />
        </label>
        <div>
          <label htmlFor={`${ids}-uqc`} className="label">
            GST unit (UQC)
          </label>
          <SearchSelect id={`${ids}-uqc`} value={uqc} onChange={setUqc} options={uqcList.data ?? []} loading={uqcList.isFetching} selectedLabel={unit ? [unit.uqc, unit.uqcName].filter(Boolean).join(' · ') : undefined} />
          <span className="mt-1 block text-xs text-slate-500">What e-invoices and GST returns report it as.</span>
        </div>
        <div>
          <label htmlFor={`${ids}-decimals`} className="label">
            Decimals
          </label>
          <Select id={`${ids}-decimals`} value={decimals} onChange={setDecimals} options={DECIMALS} />
          <span className="mt-1 block text-xs text-slate-500">0 for whole packs, 3 for weighed goods. Once stock is kept in it, decimals can only go up.</span>
        </div>
        <ErrorBox error={save.error} />
      </form>
    </Dialog>
  );
}
