// Price lists → Price levels (release 0.1.0, P6e; pricing:manage): the book's levels in their order, which are the price lists' columns and
// what a customer may be priced at. A level's code never changes; its name, fallback, Tally text and place do. Deactivated once nothing
// prices by it (the service says what still does), never deleted.
import { Layers, Pencil, Plus, Power, RotateCcw } from 'lucide-react';
import { useId, useState } from 'react';
import { LEVEL_CODE, LEVEL_NAME_MAX, type ApiPriceLevel } from '../../../api/priceLevels';
import { DESK_ACCESS } from '../../../auth/deskAccess';
import { LoadFailed } from '../../../components/messages';
import { SearchFilterBar } from '../../../components/SearchFilterBar';
import { flag, useListFilters } from '../../../hooks/useListFilters';
import { Badge, Button, ButtonKey, Dialog, EmptyState, ErrorBox, ResultsRegion, Select, SkeletonTable, Table, TableScroll, TBody, TD, TH, THead, TR } from '../../../components/ui';
import { CHANNEL_LABEL } from '../../../domain/channels';
import { useActor } from '../../../hooks/useActor';
import { useAction } from '../../../hooks/useApi';
import { useAppMutation } from '../../../hooks/useAppMutation';
import { usePriceLevelActions, usePriceLevels } from '../../../hooks/usePriceLevels';
import { keyHint } from '../../../keyboard/keys';
import { useKeys } from '../../../keyboard/useKeys';
import { formatInstant } from '../../../lib/time';
import { askReason } from '../../../store/noteDialog';
import { toast } from '../../../store/toast';
import type { Channel } from '../../../types';

const channelWord = (c: string) => CHANNEL_LABEL[c as Channel] ?? c;

export function PriceLevels() {
  const canEdit = useActor().heldCan(DESK_ACCESS.priceLevelManage);
  const { data, isLoading, isFetching, error, refetch } = usePriceLevels();
  // "Show deactivated" in the address (27 Nov 2026), as ?all=1
  const f = useListFilters({ all: flag('all') });
  const showInactive = f.values.all;
  const rows = (data ?? []).filter((l) => l.active || showInactive);
  const [editing, setEditing] = useState<ApiPriceLevel | 'new' | null>(null);
  const actions = usePriceLevelActions();
  const status = useAction(({ l, reason }: { l: ApiPriceLevel; reason: string }) => (l.active ? actions.deactivate(l.id, reason) : actions.reactivate(l.id, reason)));
  useKeys('Price levels', canEdit ? [{ id: 'create', run: () => setEditing('new') }] : []);
  const ask = async (l: ApiPriceLevel) => {
    const reason = await askReason(
      l.active
        ? { title: `Deactivate ${l.name}?`, message: 'It leaves the price lists and the pickers. Its prices are kept, and are its own again when it is brought back.', confirmLabel: 'Deactivate', tone: 'danger' }
        : { title: `Bring ${l.name} back?`, message: 'It is a price list again, with the prices it had.', confirmLabel: 'Bring back', tone: 'primary' },
    );
    if (reason) status.mutate({ l, reason }, { onSuccess: () => toast.success(l.active ? `${l.name} deactivated.` : `${l.name} is back in use.`) });
  };
  return (
    <section className="space-y-3" aria-label="Price levels">
      <SearchFilterBar
        toggles={[{ id: 'all', label: 'Show deactivated', value: showInactive, onChange: (v) => f.set('all', v) }]}
        count={{ total: data ? rows.length : null, noun: ['level', 'levels'] }}
        onClear={f.clear}
        keysName="Price levels"
        actions={
          canEdit && (
            <Button offline="pause" onClick={() => setEditing('new')}>
              <Plus className="h-4 w-4" /> Add a level <ButtonKey>{keyHint('create')}</ButtonKey>
            </Button>
          )
        }
      />
      <ResultsRegion aria-busy={isFetching || undefined}>
        {error && !data ? (
          <LoadFailed error={error} onRetry={refetch} what="the price levels" />
        ) : isLoading ? (
          <SkeletonTable columns={5} rows={5} tableOnly label="Loading the price levels…" />
        ) : rows.length === 0 ? (
          <EmptyState compact icon={Layers} title="No price level" />
        ) : (
          <TableScroll label="Price levels" className="card">
            <Table className="min-w-[50rem]">
              <THead>
                <TH numeric width="5rem">
                  Order
                </TH>
                <TH>Level</TH>
                <TH>Where it has no price</TH>
                <TH>Tally text</TH>
                <TH>Default of</TH>
                {canEdit && <TH width="14rem" />}
              </THead>
              <TBody>
                {rows.map((l) => (
                  <TR key={l.id} muted={!l.active}>
                    <TD numeric>{l.sortOrder}</TD>
                    <TD>
                      <span className="font-medium text-slate-900">{l.name}</span> <span className="font-mono text-xs text-slate-600">{l.code}</span>
                      {l.kind === 'MRP' && <span className="block text-xs text-slate-600">The item’s MRP, not a list</span>}
                      {!l.active && (
                        <span className="block text-xs text-slate-600">
                          Deactivated {l.deactivatedAt ? formatInstant(l.deactivatedAt) : ''}
                          {l.deactivatedByName ? ` by ${l.deactivatedByName}` : ''}
                          {l.deactivateReason ? `: ${l.deactivateReason}` : ''}
                        </span>
                      )}
                    </TD>
                    <TD>{l.fallback ? `${l.fallback.name}’s` : 'Blank'}</TD>
                    <TD>{l.tallyUdf ?? l.code}</TD>
                    <TD>{l.defaultOfChannels.length ? l.defaultOfChannels.map((c) => <Badge key={c} className="mr-1">{channelWord(c)}</Badge>) : '—'}</TD>
                    {canEdit && (
                      <TD align="right">
                        <span className="inline-flex gap-1">
                          <Button size="sm" variant="ghost" onClick={() => setEditing(l)}>
                            <Pencil className="h-3.5 w-3.5" /> Change<span className="sr-only"> {l.name}</span>
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            offline="pause"
                            className={l.active ? 'text-rose-700' : undefined}
                            disabled={l.active && l.defaultOfChannels.length > 0}
                            tooltip={l.active && l.defaultOfChannels.length > 0 ? `${l.defaultOfChannels.map(channelWord).join(' and ')} customers without a level of their own are priced at it` : undefined}
                            busy={status.isPending && status.variables?.l.id === l.id}
                            busyLabel={l.active ? 'Deactivating…' : 'Bringing back…'}
                            onClick={() => void ask(l)}
                          >
                            {l.active ? <Power className="h-3.5 w-3.5" /> : <RotateCcw className="h-3.5 w-3.5" />} {l.active ? 'Deactivate' : 'Bring back'}
                            <span className="sr-only"> {l.name}</span>
                          </Button>
                        </span>
                      </TD>
                    )}
                  </TR>
                ))}
              </TBody>
            </Table>
          </TableScroll>
        )}
      </ResultsRegion>
      {editing && <LevelDialog level={editing === 'new' ? null : editing} all={data ?? []} onClose={() => setEditing(null)} />}
    </section>
  );
}

function LevelDialog({ level, all, onClose }: { level: ApiPriceLevel | null; all: ApiPriceLevel[]; onClose: () => void }) {
  const [code, setCode] = useState('');
  const [name, setName] = useState(level?.name ?? '');
  const [fallback, setFallback] = useState(level?.fallback?.id ?? '');
  const [tally, setTally] = useState(level?.tallyUdf ?? '');
  const [order, setOrder] = useState(level ? String(level.sortOrder) : '');
  const id = useId();
  const actions = usePriceLevelActions();
  const typedCode = code.trim().toUpperCase().replace(/[ -]/g, '_');
  const badCode = !level && code.trim() !== '' && !LEVEL_CODE.test(typedCode) ? '2 to 30 letters, digits or underscores, starting with a letter.' : null;
  const badOrder = order !== '' && !/^\d{1,4}$/.test(order) ? 'A whole number, 0 to 9,999.' : null;
  const dirty = !!code || name.trim() !== (level?.name ?? '') || fallback !== (level?.fallback?.id ?? '') || tally.trim() !== (level?.tallyUdf ?? '') || order !== (level ? String(level.sortOrder) : '');
  const ready = !!name.trim() && !badOrder && dirty && (!!level || (!!typedCode && !badCode));
  const body = { name, fallbackLevelId: fallback || null, tallyUdf: tally || null, ...(order !== '' ? { sortOrder: Number(order) } : {}) };
  const save = useAppMutation(() => (level ? actions.update(level.id, body) : actions.create(typedCode, body)), { quietError: true, success: (l) => `${l.name} saved.`, onSuccess: onClose });
  const submit = () => {
    if (ready && !save.isPending) save.mutate();
  };
  useKeys('Price level form', [{ id: 'save', run: submit }]);
  return (
    <Dialog
      open
      size="sm"
      title={level ? `Change ${level.name}` : 'Add a price level'}
      subtitle={level ? `The code (${level.code}) never changes: documents and the CSV know the level by it.` : 'It starts with no price: its customers pay the fallback’s until it is filled.'}
      onClose={onClose}
      dirty={dirty}
      dismissible={!save.isPending}
      footer={
        <>
          <Button variant="secondary" disabled={save.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button offline="pause" disabled={!ready} busy={save.isPending} busyLabel="Saving…" onClick={submit} data-primary>
            {level ? 'Save' : 'Add'}
          </Button>
        </>
      }
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <ErrorBox error={save.error} />
        {!level && (
          <div>
            <label className="label" htmlFor={`${id}-c`}>
              Code
            </label>
            <input id={`${id}-c`} className="input font-mono uppercase" maxLength={30} value={code} onChange={(e) => setCode(e.target.value)} placeholder="HOTEL_CHAIN" aria-invalid={!!badCode || undefined} data-autofocus />
            {badCode && <p className="mt-1 text-xs text-rose-700">{badCode}</p>}
          </div>
        )}
        <div>
          <label className="label" htmlFor={`${id}-n`}>
            Name
          </label>
          <input id={`${id}-n`} className="input" maxLength={LEVEL_NAME_MAX} value={name} onChange={(e) => setName(e.target.value)} data-autofocus={level ? true : undefined} />
        </div>
        {level?.kind !== 'MRP' && (
          <div>
            <label className="label" htmlFor={`${id}-f`}>
              Where it has no price
            </label>
            <Select
              id={`${id}-f`}
              value={fallback}
              onChange={setFallback}
              options={[{ value: '', label: 'Blank: billing types the rate' }, ...all.filter((l) => l.id !== level?.id && (l.active || l.id === fallback)).map((l) => ({ value: l.id, label: `${l.name}’s price` }))]}
            />
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor={`${id}-t`}>
              Tally text <span className="font-normal text-slate-500">(empty: the code)</span>
            </label>
            <input id={`${id}-t`} className="input" maxLength={60} value={tally} onChange={(e) => setTally(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor={`${id}-o`}>
              Order <span className="font-normal text-slate-500">(empty: last)</span>
            </label>
            <input id={`${id}-o`} className="input w-24" inputMode="numeric" value={order} onChange={(e) => setOrder(e.target.value.trim())} aria-invalid={!!badOrder || undefined} />
            {badOrder && <p className="mt-1 text-xs text-rose-700">{badOrder}</p>}
          </div>
        </div>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
