// Brands, categories or product groups (release 0.1.0, M6; product:master_manage): one kind, by name, searched and paged on the
// server, the inactive ones when asked for. One is added, renamed (with its Tally name), merged into another of its kind with a
// reason, deactivated with one once no active item uses it, and brought back with one; never deleted.
import { GitMerge, ListTree, Pencil, Plus, Power, RotateCcw } from 'lucide-react';
import { useId, useState } from 'react';
import { TAXON_LIMITS, type ApiTaxon, type TaxonKind } from '../../api/taxa';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { TaxonPicker } from '../../components/MasterPicker';
import { LoadFailed } from '../../components/messages';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { flag, text, useListFilters } from '../../hooks/useListFilters';
import { Badge, Button, ButtonKey, Dialog, ErrorBox, Pagination, ResultsRegion, SkeletonTable, Table, TableScroll, TBody, TD, TH, THead, TR } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useAction } from '../../hooks/useApi';
import { useAppMutation } from '../../hooks/useAppMutation';
import { useSettled } from '../../hooks/usePagedLists';
import { usePageState } from '../../hooks/usePager';
import { useTaxonActions, useTaxonPage } from '../../hooks/useTaxa';
import { useKeys } from '../../keyboard/useKeys';
import { keyHint } from '../../keyboard/keys';
import { countOf } from '../../lib/format';
import { formatInstant } from '../../lib/time';
import { askReason } from '../../store/noteDialog';
import { toast } from '../../store/toast';

const ONE: Record<TaxonKind, string> = { BRAND: 'brand', CATEGORY: 'category', GROUP: 'group' };
const MANY: Record<TaxonKind, string> = { BRAND: 'brands', CATEGORY: 'categories', GROUP: 'groups' };
/** The service takes a reason of 3 to 500 characters. */
const REASON_MAX = 500;

export function Taxa({ kind }: { kind: TaxonKind }) {
  const canManage = useActor().can(DESK_ACCESS.itemListsManage);
  // The search and the switch live in the address (?q=, ?inactive=1; 27 Nov 2026): a refresh or Back keeps them
  const f = useListFilters({ q: text(), includeInactive: flag('inactive') });
  const { q: search, includeInactive } = f.values;
  const settled = useSettled(search.trim());
  const pages = usePageState(`${settled}|${includeInactive}`);
  const { data, isLoading, isFetching, error, refetch } = useTaxonPage({ kind, search: settled, includeInactive, page: pages.page, limit: pages.pageSize });
  const rows = data?.rows ?? [];
  const taxa = useTaxonActions();
  const off = useAction((v: { id: string; reason: string }) => taxa.deactivate(v.id, v.reason));
  const on = useAction((v: { id: string; reason: string }) => taxa.reactivate(v.id, v.reason));
  const [editing, setEditing] = useState<ApiTaxon | 'new' | null>(null);
  const [merging, setMerging] = useState<ApiTaxon | null>(null);
  useKeys(`Add ${ONE[kind]}`, canManage ? [{ id: 'create', run: () => setEditing('new') }] : []);

  const onDeactivate = async (t: ApiTaxon) => {
    const reason = await askReason({ title: `Deactivate ${t.name}?`, message: 'It leaves the pickers, and no item takes it from now on. Its history stays. You can bring it back later.', confirmLabel: 'Deactivate', tone: 'danger' }, REASON_MAX);
    if (reason) off.mutate({ id: t.id, reason }, { onSuccess: () => toast.info(`${t.name} deactivated.`) });
  };
  const onReactivate = async (t: ApiTaxon) => {
    const reason = await askReason({ title: `Bring ${t.name} back?`, message: 'It shows in the pickers again.', confirmLabel: 'Bring back', tone: 'primary' }, REASON_MAX);
    if (reason) on.mutate({ id: t.id, reason }, { onSuccess: () => toast.success(`${t.name} is back in use.`) });
  };

  return (
    <section className="space-y-3" aria-label={MANY[kind]}>
      <SearchFilterBar
        onClear={f.clear}
        search={{ value: search, onChange: (v) => f.set('q', v), placeholder: 'Name', label: `Search ${MANY[kind]}` }}
        toggles={[{ id: 'inactive', label: 'Show inactive and merged ones', value: includeInactive, onChange: (v) => f.set('includeInactive', v) }]}
        count={{ total: isLoading ? null : data?.total, capped: data?.capped, noun: [ONE[kind], MANY[kind]] }}
        keysName="Brands and groups"
        actions={
          canManage && (
            <Button onClick={() => setEditing('new')}>
              <Plus className="h-4 w-4" /> Add a {ONE[kind]} <ButtonKey>{keyHint('create')}</ButtonKey>
            </Button>
          )
        }
      />
      <ResultsRegion aria-busy={isFetching || undefined}>
        {error && !data ? (
          <LoadFailed error={error} onRetry={refetch} what={`the ${MANY[kind]}`} />
        ) : isLoading ? (
          <SkeletonTable columns={4} rows={6} tableOnly label={`Loading the ${MANY[kind]}…`} />
        ) : rows.length === 0 ? (
          <FilteredEmpty compact filtered={!!settled} noun={MANY[kind]} onClear={f.clear} empty={{ icon: ListTree, title: `No ${MANY[kind]} yet` }} />
        ) : (
          <div>
            <TableScroll label={MANY[kind]} className="card">
              <Table className="min-w-[46rem]">
                <THead>
                  <TH>Name</TH>
                  <TH width="13rem">Name in Tally</TH>
                  <TH numeric width="7rem">
                    Items
                  </TH>
                  <TH width="19rem" />
                </THead>
                <TBody>
                  {rows.map((t) => (
                    <TR key={t.id} muted={!t.active}>
                      <TD className="min-w-[12rem]">
                        <span className="break-words font-medium">{t.name}</span>
                        {!t.active && (
                          <Badge tone="slate" className="ml-2">
                            {t.mergedIntoName ? 'Merged' : 'Inactive'}
                          </Badge>
                        )}
                        {!t.active && (
                          <span className="block break-words text-xs text-slate-600">
                            {t.mergedIntoName ? `Into ${t.mergedIntoName}` : 'Deactivated'}
                            {t.deactivatedAt ? ` ${formatInstant(t.deactivatedAt)}` : ''}
                            {t.deactivatedByName ? ` by ${t.deactivatedByName}` : ''}
                            {t.deactivateReason ? `: ${t.deactivateReason}` : ''}
                          </span>
                        )}
                      </TD>
                      <TD className="break-words">{t.tallyName || <span className="text-slate-500">The same name</span>}</TD>
                      <TD numeric>{(t.items ?? 0).toLocaleString('en-IN')}</TD>
                      <TD align="right">
                        {canManage && t.active && (
                          <span className="inline-flex flex-wrap justify-end gap-1">
                            <Button size="sm" variant="ghost" onClick={() => setEditing(t)}>
                              <Pencil className="h-3.5 w-3.5" /> Change<span className="sr-only"> {t.name}</span>
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => setMerging(t)}>
                              <GitMerge className="h-3.5 w-3.5" /> Merge<span className="sr-only"> {t.name}</span>
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              offline="pause"
                              className="text-rose-700"
                              disabled={(t.activeItems ?? 0) > 0}
                              tooltip={(t.activeItems ?? 0) > 0 ? `${countOf(t.activeItems ?? 0, 'active item')} on it: merge it into another, or move them first` : undefined}
                              busy={off.isPending && off.variables?.id === t.id}
                              busyLabel="Deactivating…"
                              onClick={() => void onDeactivate(t)}
                            >
                              <Power className="h-3.5 w-3.5" /> Deactivate<span className="sr-only"> {t.name}</span>
                            </Button>
                          </span>
                        )}
                        {canManage && !t.active && !t.mergedIntoId && (
                          <span className="inline-flex flex-wrap justify-end gap-1">
                            <Button size="sm" variant="ghost" onClick={() => setEditing(t)}>
                              <Pencil className="h-3.5 w-3.5" /> Change<span className="sr-only"> {t.name}</span>
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => setMerging(t)}>
                              <GitMerge className="h-3.5 w-3.5" /> Merge<span className="sr-only"> {t.name}</span>
                            </Button>
                            <Button size="sm" variant="ghost" offline="pause" busy={on.isPending && on.variables?.id === t.id} busyLabel="Bringing back…" onClick={() => void onReactivate(t)}>
                              <RotateCcw className="h-3.5 w-3.5" /> Bring back<span className="sr-only"> {t.name}</span>
                            </Button>
                          </span>
                        )}
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </TableScroll>
            <Pagination page={pages.page} pageSize={pages.pageSize} total={data?.total ?? 0} more={data?.capped} onPageChange={pages.setPage} onPageSizeChange={pages.setPageSize} noun={MANY[kind]} loading={isFetching} />
          </div>
        )}
      </ResultsRegion>
      {editing && <TaxonDialog kind={kind} taxon={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {merging && <MergeDialog taxon={merging} onClose={() => setMerging(null)} />}
    </section>
  );
}

function TaxonDialog({ kind, taxon, onClose }: { kind: TaxonKind; taxon: ApiTaxon | null; onClose: () => void }) {
  const [name, setName] = useState(taxon?.name ?? '');
  const [tallyName, setTallyName] = useState(taxon?.tallyName ?? '');
  const taxa = useTaxonActions();
  const body = { name, tallyName: tallyName.trim() || null };
  const save = useAppMutation(() => (taxon ? taxa.update(taxon.id, body) : taxa.create(kind, body)), {
    quietError: true,
    success: (t) => (taxon ? `${t.name} saved.` : `${t.name} added.`),
    onSuccess: onClose,
  });
  const dirty = name.trim() !== (taxon?.name ?? '') || tallyName.trim() !== (taxon?.tallyName ?? '');
  const ready = !!name.trim() && dirty;
  const submit = () => {
    if (ready && !save.isPending) save.mutate();
  };
  useKeys('Brand or group form', [{ id: 'save', run: submit }]);
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      dirty={dirty}
      dismissible={!save.isPending}
      title={taxon ? `Change ${taxon.name}` : `Add a ${ONE[kind]}`}
      subtitle={taxon && (taxon.items ?? 0) > 0 ? `A new name shows on its ${countOf(taxon.items ?? 0, 'item')} at once; documents already made keep the old one.` : undefined}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="taxon-form" disabled={!ready} busy={save.isPending} busyLabel="Saving…" data-primary>
            {taxon ? 'Save' : 'Add'} <ButtonKey>{keyHint('save')}</ButtonKey>
          </Button>
        </>
      }
    >
      <form
        id="taxon-form"
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label className="block">
          <span className="label">Name</span>
          <input className="input" value={name} maxLength={TAXON_LIMITS.name} onChange={(e) => setName(e.target.value)} data-autofocus />
        </label>
        {kind !== 'GROUP' && (
          <label className="block">
            <span className="label">Name in Tally (optional)</span>
            <input className="input" value={tallyName} maxLength={TAXON_LIMITS.tallyName} onChange={(e) => setTallyName(e.target.value)} />
            <span className="mt-1 block text-xs text-slate-500">{kind === 'BRAND' ? 'The stock group in Tally, when it is named differently there.' : 'The stock category in Tally, when it is named differently there.'}</span>
          </label>
        )}
        <ErrorBox error={save.error} />
      </form>
    </Dialog>
  );
}

function MergeDialog({ taxon, onClose }: { taxon: ApiTaxon; onClose: () => void }) {
  const [intoId, setIntoId] = useState('');
  const [reason, setReason] = useState('');
  const ids = useId();
  const taxa = useTaxonActions();
  const merge = useAppMutation(() => taxa.merge(taxon.id, intoId, reason), {
    quietError: true,
    success: (t) => `${taxon.name} merged into ${t.name}.`,
    onSuccess: onClose,
  });
  const ready = !!intoId && reason.trim().length >= 3;
  const submit = () => {
    if (ready && !merge.isPending) merge.mutate();
  };
  useKeys('Merge form', [{ id: 'save', run: submit }]);
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      dirty={!!intoId || !!reason.trim()}
      dismissible={!merge.isPending}
      title={`Merge ${taxon.name}`}
      subtitle={`Every item of ${taxon.name} (${(taxon.items ?? 0).toLocaleString('en-IN')} now)${taxon.kind === 'GROUP' ? ' and its count schedules' : ''} move to the one you choose. ${taxon.name} stays only as another name for it. This cannot be undone.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={merge.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="taxon-merge" variant="danger" disabled={!ready} busy={merge.isPending} busyLabel="Merging…" data-primary>
            Merge
          </Button>
        </>
      }
    >
      <form
        id="taxon-merge"
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div>
          <label htmlFor={`${ids}-into`} className="label">
            Merge into
          </label>
          <TaxonPicker kind={taxon.kind} id={`${ids}-into`} value={intoId} onChange={setIntoId} except={taxon.id} placeholder={`Choose the ${ONE[taxon.kind]} that stays`} autoFocus />
        </div>
        <label className="block">
          <span className="label">Reason</span>
          <input className="input" value={reason} maxLength={REASON_MAX} onChange={(e) => setReason(e.target.value)} placeholder="The same brand, written twice" />
        </label>
        <ErrorBox error={merge.error} />
      </form>
    </Dialog>
  );
}
