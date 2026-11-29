// A godown's bins (release 0.1.0, M2), opened from its card on the Godowns settings screen: searched and paged on the
// server, in use or with the deactivated ones. The supervisor adds a bin, changes its code, zone and label, deactivates it
// with a reason once no stock is in it, and brings it back. A bin is never deleted: documents keep its code.
import { Boxes, Pencil, Plus, Power, RotateCcw } from 'lucide-react';
import { useId, useState } from 'react';
import { Badge, Button, Dialog, ErrorBox, Pagination, ResultsRegion, Select, SkeletonTable, Table, TableScroll, TBody, TD, TH, THead, TR } from '../../components/ui';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { LoadFailed } from '../../components/messages';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { binCodeSchema, tidyBinCode, ZONE_LABEL, ZONES, type BinRow, type Zone } from '../../domain/bins';
import { useAppMutation } from '../../hooks/useAppMutation';
import { useBinActions, useBinPage } from '../../hooks/useBins';
import { flag, oneOf, text, useListFilters } from '../../hooks/useListFilters';
import { useSettled } from '../../hooks/usePagedLists';
import { usePageState } from '../../hooks/usePager';
import { countOf } from '../../lib/format';
import { formatInstant } from '../../lib/time';
import { askReason } from '../../store/noteDialog';
import { toast } from '../../store/toast';

/** The dialog's filters in the address (27 Nov 2026), under keys of their own beside the open godown (`bins`): Godowns
 *  removes them all when the dialog closes. */
export const BIN_FILTER_KEYS = ['binQ', 'zone', 'binAll'] as const;

export interface BinGodown {
  id: string;
  name: string;
  zones: Zone[];
  active: boolean;
}

export function GodownBins({ godown, canEdit, onClose }: { godown: BinGodown; canEdit: boolean; onClose: () => void }) {
  const f = useListFilters({ q: text('binQ'), zone: oneOf(ZONES, 'zone'), all: flag('binAll') });
  const { q: search, zone, all: showAll } = f.values;
  const settled = useSettled(search.trim());
  const pages = usePageState(`${zone}|${showAll}|${settled}`);
  const { data, isLoading, isFetching, error, refetch } = useBinPage(godown.id, { zone: zone || undefined, includeInactive: showAll, search: settled, page: pages.page, limit: pages.pageSize });
  const rows = data?.rows ?? [];
  const bins = useBinActions();
  // Refusals show in the dialog: 409 BIN_HAS_STOCK names the batches that keep it
  const status = useAppMutation((v: { bin: BinRow; reason: string }) => (v.bin.active ? bins.deactivate(v.bin.id, v.reason) : bins.reactivate(v.bin.id, v.reason)), { quietError: true });
  const [editing, setEditing] = useState<BinRow | 'new' | null>(null);
  const mayWrite = canEdit && godown.active;

  const onStatus = async (b: BinRow) => {
    const reason = await askReason(
      b.active
        ? { title: `Deactivate bin ${b.code}?`, message: 'No new stock goes into it; its history stays. You can bring it back later.', confirmLabel: 'Deactivate', tone: 'danger' }
        : { title: `Bring bin ${b.code} back?`, message: 'Stock can be placed in it again.', confirmLabel: 'Bring back', tone: 'primary' },
    );
    if (reason) status.mutate({ bin: b, reason }, { onSuccess: () => toast.success(b.active ? `Bin ${b.code} deactivated.` : `Bin ${b.code} is back in use.`) });
  };

  return (
    <Dialog
      open
      size="lg"
      onClose={onClose}
      dismissible={!status.isPending}
      title={`Bins of ${godown.name}`}
      subtitle={data ? countOf(data.total, 'bin', 'bins', data.capped) : undefined}
      footer={
        <>
          <Button variant="secondary" offline="ok" onClick={onClose}>
            Close
          </Button>
          {mayWrite && (
            <Button offline="pause" onClick={() => setEditing('new')}>
              <Plus className="h-4 w-4" /> Add a bin
            </Button>
          )}
        </>
      }
    >
      <SearchFilterBar
        className="mb-3"
        search={{ value: search, onChange: (v) => f.set('q', v), placeholder: 'Code or label', label: 'Search the bins' }}
        chips={{ id: 'zone', label: 'Zone', value: zone, onChange: (v) => f.set('zone', v as Zone | ''), allLabel: 'Every zone', options: ZONES.map((z) => ({ value: z, label: ZONE_LABEL[z] })) }}
        toggles={[{ id: 'binAll', label: 'Show deactivated', value: showAll, onChange: (v) => f.set('all', v) }]}
        count={{ total: data?.total, capped: data?.capped, noun: ['bin', 'bins'], loading: isLoading }}
        onClear={f.clear}
        keysName="Bins"
      />
      <ErrorBox error={status.error} />
      <ResultsRegion aria-busy={isFetching || undefined}>
        {error && !data ? (
          <LoadFailed error={error} onRetry={refetch} what="the bins" />
        ) : isLoading ? (
          <SkeletonTable columns={4} rows={5} tableOnly label="Loading the bins…" />
        ) : rows.length === 0 ? (
          <FilteredEmpty compact filtered={!!settled || !!zone} noun="bins" onClear={f.clear} empty={{ icon: Boxes, title: 'No bin yet' }} />
        ) : (
          <div>
            <TableScroll label={`Bins of ${godown.name}`}>
              <Table className="min-w-[38rem]">
                <THead tint="trip">
                  <TH>Bin</TH>
                  <TH width="7rem">Zone</TH>
                  <TH numeric width="8rem">
                    Batches in it
                  </TH>
                  {canEdit && <TH width="13rem" />}
                </THead>
                <TBody>
                  {rows.map((b) => (
                    <TR key={b.id} muted={!b.active}>
                      <TD className="min-w-[12rem]">
                        <span className="font-mono font-medium">{b.code}</span>
                        {b.label && <span className="ml-2 text-slate-600">{b.label}</span>}
                        {!b.active && (
                          <span className="block text-xs text-slate-600">
                            Deactivated {b.deactivatedAt ? formatInstant(b.deactivatedAt) : ''}
                            {b.deactivatedByName ? ` by ${b.deactivatedByName}` : ''}
                            {b.deactivateReason ? `: ${b.deactivateReason}` : ''}
                          </span>
                        )}
                      </TD>
                      <TD>
                        <Badge tone={b.zone === 'DRY' ? 'slate' : b.zone === 'CHILLED' ? 'blue' : 'indigo'}>{ZONE_LABEL[b.zone]}</Badge>
                      </TD>
                      <TD numeric>{b.stockedBatches.toLocaleString('en-IN')}</TD>
                      {canEdit && (
                        <TD align="right">
                          <span className="inline-flex gap-1">
                            <Button size="sm" variant="ghost" offline="pause" onClick={() => setEditing(b)}>
                              <Pencil className="h-3.5 w-3.5" /> Change<span className="sr-only"> {b.code}</span>
                            </Button>
                            {b.active ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                offline="pause"
                                className="text-rose-700"
                                disabled={b.stockedBatches > 0}
                                tooltip={b.stockedBatches > 0 ? 'A bin with stock in it cannot be deactivated' : undefined}
                                busy={status.isPending && status.variables?.bin.id === b.id}
                                busyLabel="Deactivating…"
                                onClick={() => void onStatus(b)}
                              >
                                <Power className="h-3.5 w-3.5" /> Deactivate<span className="sr-only"> {b.code}</span>
                              </Button>
                            ) : (
                              godown.active && (
                                <Button size="sm" variant="ghost" offline="pause" busy={status.isPending && status.variables?.bin.id === b.id} busyLabel="Bringing back…" onClick={() => void onStatus(b)}>
                                  <RotateCcw className="h-3.5 w-3.5" /> Bring back<span className="sr-only"> {b.code}</span>
                                </Button>
                              )
                            )}
                          </span>
                        </TD>
                      )}
                    </TR>
                  ))}
                </TBody>
              </Table>
            </TableScroll>
            <Pagination page={pages.page} pageSize={pages.pageSize} total={data?.total ?? 0} more={data?.capped} onPageChange={pages.setPage} onPageSizeChange={pages.setPageSize} noun="bins" loading={isFetching} keyboard={false} />
          </div>
        )}
      </ResultsRegion>
      {editing && <BinDialog godown={godown} bin={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </Dialog>
  );
}

function BinDialog({ godown, bin, onClose }: { godown: BinGodown; bin: BinRow | null; onClose: () => void }) {
  const [code, setCode] = useState(bin?.code ?? '');
  const [zone, setZone] = useState<Zone>(bin?.zone ?? godown.zones[0] ?? 'DRY');
  const [label, setLabel] = useState(bin?.label ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  const zoneId = useId();
  const bins = useBinActions();
  const body = { code: tidyBinCode(code), zone, label };
  const save = useAppMutation(() => (bin ? bins.update(bin.id, body) : bins.create(godown.id, body)), { quietError: true });
  const dirty = body.code !== (bin?.code ?? '') || zone !== (bin?.zone ?? godown.zones[0] ?? 'DRY') || label.trim() !== (bin?.label ?? '');
  // The bin's own zone stays offered even when it left the godown since
  const zones = ZONES.filter((z) => godown.zones.includes(z) || z === bin?.zone);
  const submit = () => {
    const r = binCodeSchema.safeParse(code);
    if (!r.success) return setProblem(r.error.issues[0].message);
    setProblem(null);
    save.mutate(undefined, {
      onSuccess: (b) => {
        toast.success(bin ? `Bin ${b.code} saved.` : `Bin ${b.code} added.`);
        onClose();
      },
    });
  };
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      dirty={dirty}
      dismissible={!save.isPending}
      title={bin ? `Change bin ${bin.code}` : `Add a bin to ${godown.name}`}
      subtitle={bin ? 'Documents already written keep the old code.' : undefined}
      footer={
        <>
          <Button variant="secondary" offline="ok" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="bin-form" disabled={!body.code || !dirty} busy={save.isPending} busyLabel="Saving…">
            {bin ? 'Save' : 'Add'}
          </Button>
        </>
      }
    >
      <form
        id="bin-form"
        noValidate
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (body.code && dirty && !save.isPending) submit();
        }}
      >
        <label className="block">
          <span className="label">Code (as on the rack)</span>
          <input className="input font-mono uppercase" value={code} maxLength={30} onChange={(e) => setCode(e.target.value)} placeholder="A-01" autoComplete="off" spellCheck={false} data-autofocus />
        </label>
        <div>
          <label htmlFor={zoneId} className="label">
            Zone
          </label>
          <Select id={zoneId} value={zone} onChange={(v) => setZone(v as Zone)} options={zones.map((z) => ({ value: z, label: ZONE_LABEL[z] }))} />
          <p className="mt-1 text-xs text-slate-600">One of the godown&apos;s zones; add a zone by editing the godown.</p>
        </div>
        <label className="block">
          <span className="label">Label (optional)</span>
          <input className="input" value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} placeholder="Top shelf, left" autoComplete="off" />
        </label>
        {problem && <ErrorBox>{problem}</ErrorBox>}
        <ErrorBox error={save.error} />
      </form>
    </Dialog>
  );
}
