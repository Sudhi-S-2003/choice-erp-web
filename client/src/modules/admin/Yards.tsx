// The yard master on the fleet board (release 0.1.0, M15; logistics:yard_manage): parking yards and staging bays, in use or
// removed, searched and paged on the server. A yard is added, changed (its name, its kind), removed with a reason once nothing
// stands there, and brought back with one; it is never deleted, as journeys keep its name.
import { MapPin, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { Badge, Button, Dialog, ErrorBox, Pagination, ResultsRegion, SectionTitle, Select, SkeletonTable, Table, TableScroll, TBody, TD, TH, THead, TR } from '../../components/ui';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { LoadFailed } from '../../components/messages';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { oneOf, text, useListFilters } from '../../hooks/useListFilters';
import { YARD_KIND_LABEL, YARD_KINDS, type YardKind, type YardMasterRow } from '../../domain/yards';
import { useAction } from '../../hooks/useApi';
import { useAppMutation } from '../../hooks/useAppMutation';
import { useSettled } from '../../hooks/usePagedLists';
import { usePageState } from '../../hooks/usePager';
import { useYardActions, useYardPage } from '../../hooks/useYards';
import { countOf } from '../../lib/format';
import { formatInstant } from '../../lib/time';
import { askNote } from '../../store/noteDialog';
import { toast } from '../../store/toast';

type Shown = 'true' | 'false' | 'all';
/** Beside the default "In use": the removed ones only, or every one. */
const SHOWN = ['false', 'all'] as const;
/** The service takes a reason of 3 to 200 characters. */
const reasonOf = async (title: string, message: string, confirmLabel: string, tone: 'danger' | 'primary') => {
  for (;;) {
    const why = await askNote({ title, message, label: 'Reason', confirmLabel, tone });
    if (why === null) return null;
    if (why.length >= 3 && why.length <= 200) return why;
    toast.warning('Give a reason of 3 to 200 letters.');
  }
};

export function YardMaster() {
  // In the address under keys of their own beside the fleet board's (27 Nov 2026: in memory before), in one bar
  const f = useListFilters({ q: text('yardQ'), kind: oneOf(YARD_KINDS, 'yardKind'), shown: oneOf(SHOWN, 'yards') });
  const { q: search, kind } = f.values;
  const shown: Shown = f.values.shown || 'true';
  const settled = useSettled(search.trim());
  const pages = usePageState(`${kind}|${shown}|${settled}`);
  const { data, isLoading, isFetching, error, refetch } = useYardPage({ kind: kind || undefined, active: shown, search: settled, page: pages.page, limit: pages.pageSize });
  const rows = data?.rows ?? [];
  const yards = useYardActions();
  const remove = useAction((v: { id: string; reason: string }) => yards.deactivate(v.id, v.reason));
  const bring = useAction((v: { id: string; reason: string }) => yards.reinstate(v.id, v.reason));
  // null: closed; 'new': a new one; a row: its change
  const [editing, setEditing] = useState<YardMasterRow | 'new' | null>(null);

  const onRemove = async (y: YardMasterRow) => {
    const reason = await reasonOf(`Remove ${y.name}?`, 'It leaves the pickers; journeys already recorded there keep its name. You can bring it back later.', 'Remove', 'danger');
    if (reason) remove.mutate({ id: y.id, reason }, { onSuccess: () => toast.info(`${y.name} removed.`) });
  };
  const onBring = async (y: YardMasterRow) => {
    const reason = await reasonOf(`Bring ${y.name} back?`, 'It shows in the pickers again.', 'Bring back', 'primary');
    if (reason) bring.mutate({ id: y.id, reason }, { onSuccess: () => toast.success(`${y.name} is back in use.`) });
  };

  return (
    <section className="card mt-6 p-5" aria-label="Yards and staging bays">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <SectionTitle>Yards and staging bays{data ? ` · ${countOf(data.total, 'place', 'places', data.capped)}` : ''}</SectionTitle>
        <Button size="sm" onClick={() => setEditing('new')}>
          <Plus className="h-4 w-4" /> Add a yard or bay
        </Button>
      </div>
      <SearchFilterBar
        className="mb-3"
        search={{ value: search, onChange: (v) => f.set('q', v), placeholder: 'Name', label: 'Search yards and bays' }}
        filters={[{ id: 'yardKind', label: 'Kind', value: kind, onChange: (v) => f.set('kind', v as YardKind | ''), allLabel: 'Both kinds', options: YARD_KINDS.map((k) => ({ value: k, label: YARD_KIND_LABEL[k] })) }]}
        chips={{
          id: 'yards',
          label: 'In use or removed',
          // "All" first; the list opens on "In use" (left out of the address), which is not a filter
          value: shown,
          allValue: 'all',
          defaultValue: 'true',
          onChange: (v) => f.set('shown', v === 'true' ? '' : (v as (typeof SHOWN)[number])),
          options: [
            { value: 'true', label: 'In use' },
            { value: 'false', label: 'Removed' },
          ],
        }}
        count={{ total: data?.total, capped: data?.capped, noun: ['place', 'places'], loading: isLoading }}
        onClear={f.clear}
        keysName="Yards"
      />
      <ResultsRegion aria-busy={isFetching || undefined}>
        {error && !data ? (
          <LoadFailed error={error} onRetry={refetch} what="the yards" />
        ) : isLoading ? (
          <SkeletonTable columns={4} rows={4} tableOnly label="Loading the yards…" />
        ) : rows.length === 0 ? (
          <FilteredEmpty compact filtered={!!settled || !!kind} noun="yards or bays" onClear={f.clear} empty={{ icon: MapPin, title: shown === 'false' ? 'Nothing was removed' : 'No yard or bay yet' }} />
        ) : (
          <div>
            <TableScroll label="Yards and staging bays">
              <Table className="min-w-[42rem]">
                <THead tint="trip">
                  <TH>Name</TH>
                  <TH width="9rem">Kind</TH>
                  <TH numeric width="8rem">
                    Vehicles there
                  </TH>
                  <TH width="13rem" />
                </THead>
                <TBody>
                  {rows.map((y) => (
                    <TR key={y.id} muted={!y.active}>
                      <TD className="min-w-[12rem]">
                        <span className="font-medium">{y.name}</span>
                        {!y.active && (
                          <span className="block text-xs text-slate-600">
                            Removed {y.deactivatedAt ? formatInstant(y.deactivatedAt) : ''}
                            {y.deactivateReason ? `: ${y.deactivateReason}` : ''}
                          </span>
                        )}
                      </TD>
                      <TD>
                        <Badge tone={y.kind === 'PARKING' ? 'teal' : 'blue'}>{YARD_KIND_LABEL[y.kind]}</Badge>
                      </TD>
                      <TD numeric>{y.vehiclesParked.toLocaleString('en-IN')}</TD>
                      <TD align="right">
                        {y.active ? (
                          <span className="inline-flex gap-1">
                            <Button size="sm" variant="ghost" offline="pause" onClick={() => setEditing(y)}>
                              <Pencil className="h-3.5 w-3.5" /> Change<span className="sr-only"> {y.name}</span>
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              offline="pause"
                              className="text-rose-700"
                              disabled={y.vehiclesParked > 0}
                              tooltip={y.vehiclesParked > 0 ? 'A yard with vehicles recorded there cannot be removed' : undefined}
                              busy={remove.isPending && remove.variables?.id === y.id}
                              busyLabel="Removing…"
                              onClick={() => void onRemove(y)}
                            >
                              <Trash2 className="h-3.5 w-3.5" /> Remove<span className="sr-only"> {y.name}</span>
                            </Button>
                          </span>
                        ) : (
                          <Button size="sm" variant="ghost" offline="pause" busy={bring.isPending && bring.variables?.id === y.id} busyLabel="Bringing back…" onClick={() => void onBring(y)}>
                            <RotateCcw className="h-3.5 w-3.5" /> Bring back<span className="sr-only"> {y.name}</span>
                          </Button>
                        )}
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </TableScroll>
            <Pagination page={pages.page} pageSize={pages.pageSize} total={data?.total ?? 0} more={data?.capped} onPageChange={pages.setPage} onPageSizeChange={pages.setPageSize} noun="places" loading={isFetching} keyboard={false} />
          </div>
        )}
      </ResultsRegion>
      {editing && <YardDialog yard={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </section>
  );
}

function YardDialog({ yard, onClose }: { yard: YardMasterRow | null; onClose: () => void }) {
  const [name, setName] = useState(yard?.name ?? '');
  const [kind, setKind] = useState<YardKind>(yard?.kind ?? 'PARKING');
  const kindId = useId();
  const yards = useYardActions();
  const save = useAppMutation(() => (yard ? yards.update(yard.id, { name: name.trim(), kind }) : yards.create({ name: name.trim(), kind })), { quietError: true });
  const dirty = name.trim() !== (yard?.name ?? '') || kind !== (yard?.kind ?? 'PARKING');
  const submit = () =>
    save.mutate(undefined, {
      onSuccess: (y) => {
        toast.success(yard ? `${y.name} saved.` : `${y.name} added.`);
        onClose();
      },
    });
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      dirty={dirty}
      dismissible={!save.isPending}
      title={yard ? `Change ${yard.name}` : 'Add a yard or bay'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="yard-form" disabled={!name.trim() || !dirty} busy={save.isPending} busyLabel="Saving…">
            {yard ? 'Save' : 'Add'}
          </Button>
        </>
      }
    >
      <form
        id="yard-form"
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim() && dirty) submit();
        }}
      >
        <label className="block">
          <span className="label">Name</span>
          <input className="input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Chackai back yard" />
        </label>
        <div>
          <label htmlFor={kindId} className="label">
            Kind
          </label>
          <Select id={kindId} value={kind} onChange={(v) => setKind(v as YardKind)} options={YARD_KINDS.map((k) => ({ value: k, label: YARD_KIND_LABEL[k] }))} />
          <p className="mt-1 text-xs text-slate-600">Vehicles are parked at a parking yard; a trip is loaded at a staging bay.</p>
        </div>
        <ErrorBox error={save.error} />
      </form>
    </Dialog>
  );
}
