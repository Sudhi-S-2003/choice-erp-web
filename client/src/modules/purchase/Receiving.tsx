// E: receiving notes (GRN) — arrivals waiting for the godown's inspection and inspected notes, with what
// was accepted into stock and what was not. ?grn=<id> opens one (activity log and PO links).
// Stage 8: the notes page on the server (GET /purchase/receiving, `status` for the waiting ones); the chips count each
// status's `totalItems`. A note opened by link and not on the page on screen is read on its own.
// 27 Nov 2026: the status and the received days live in the address (?status=ALL, ?from=&to=) and sit in the one filter bar
// (the status as chips) with the count; opening and closing a note keeps them. The service takes no search here.
import { PackageCheck, Truck } from 'lucide-react';
import { useRef, useState } from 'react';
import { useKeys } from '../../keyboard/useKeys';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { shortName } from '../../lib/format';
import { PageLoadingIndicator, SkeletonTable } from '../../components/LoadingStates';
import { LoadFailed } from '../../components/messages';
import { Pagination } from '../../components/Pagination';
import { SearchSelect } from '../../components/SearchSelect';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { oneOf, range, useListFilters } from '../../hooks/useListFilters';
import { withParam } from '../../domain/listParams';
import { Badge, Button, Modal, PageHeader, ResultsRegion, Table, TableScroll, TBody, TD, TH, THead, TR } from '../../components/ui';
import { VirtualList, blockSpacer, tableSpacer } from '../../components/VirtualList';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useInspectors, usePurchaseOrders, useReceivingNote } from '../../hooks/useApi';
import { useReceivingCount, useReceivingPage } from '../../hooks/usePagedLists';
import { usePageState } from '../../hooks/usePager';
import { usePurchaseActions } from '../../hooks/usePurchaseActions';
import { formatQty } from '../../lib/format';
import { businessToday, formatBusinessDate, formatExpiry, formatInstant } from '../../lib/time';
import { isRangeSet } from '../../components/DateRangeField';
import { shortGodown } from '../../lib/godown';
import { REJECT_REASON_LABEL, type GrnView } from '../../domain/purchase';
import { toast } from '../../store/toast';
import { ArrivalModal } from './PoPage';
import { GrnStatusBadge } from './shared';

const NO_GRNS: GrnView[] = [];
const CONDITION_LABEL = { GOOD: 'Good', PACKAGING_DAMAGED: 'Packaging damaged', DAMAGED: 'Damaged' } as const;

export default function Receiving() {
  const tableBox = useRef<HTMLDivElement>(null);
  const cardBox = useRef<HTMLDivElement>(null);
  // The arrival form's choice of PO: every sent or partly received one (a short list, held whole)
  const { data: open = [] } = usePurchaseOrders(['SENT', 'PARTLY_RECEIVED']);
  const [params, setParams] = useSearchParams();
  // No status in the address is Awaiting inspection, the list's usual view
  const f = useListFilters({ status: oneOf(['ALL'] as const), made: range('from', 'to') });
  const filter: 'WAITING' | 'ALL' = f.values.status || 'WAITING';
  const setFilter = (v: 'WAITING' | 'ALL') => f.set('status', v === 'ALL' ? 'ALL' : '');
  const made = f.values.made;
  const [poId, setPoId] = useState('');
  const [arrival, setArrival] = useState(false);
  const navigate = useNavigate();
  const actor = useActor();
  const canRecord = actor.heldCan(DESK_ACCESS.grnArrival);
  // The receipt note key on this screen goes to "Goods arrived against…", where an arrival starts
  useKeys('Receiving', [
    {
      id: 'receiptNote',
      run: () => {
        const field = document.getElementById('receiving-po');
        if (!canRecord || !field) return false;
        field.focus();
      },
    },
  ]);
  // The days the notes were made, sent to the server; the chips count inside them too
  const pages = usePageState(`${filter}|${made.from}~${made.to}`);
  const { data, isLoading, isFetching, error, refetch } = useReceivingPage({ page: pages.page, limit: pages.pageSize, status: filter === 'WAITING' ? 'AWAITING_INSPECTION' : null, from: made.from, to: made.to });
  const grns = data?.rows ?? NO_GRNS;
  const refreshing = isFetching && !isLoading;
  // Every note is awaiting inspection or inspected: the two counts make "All"
  const waitingCount = useReceivingCount('AWAITING_INSPECTION', made.from, made.to).data;
  const inspectedCount = useReceivingCount('INSPECTED', made.from, made.to).data;
  const allCount = waitingCount === undefined || inspectedCount === undefined ? undefined : waitingCount + inspectedCount;
  // ?grn=<id>: the row on this page, else the note read on its own (an older one, a link from a PO or the activity log)
  const grnId = params.get('grn');
  const onPage = grnId ? grns.find((g) => g.id === grnId) : undefined;
  const { data: linked } = useReceivingNote(grnId && !onPage ? grnId : undefined);
  const selected = onPage ?? (linked && linked.id === grnId ? linked : null);
  const po = open.find((p) => p.id === poId);
  const inspection = (g: GrnView) =>
    g.status === 'INSPECTED' ? `${g.inspectedByUser ? shortName(g.inspectedByUser.fullName) : ''}, ${g.inspectedAt ? formatInstant(g.inspectedAt) : ''}` : `Assigned to ${g.assignee ? shortName(g.assignee.fullName) : ''}`;

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Purchase"
        title="Receiving"
        subtitle="Step 1: record what arrived against a sent PO and assign it. Step 2: the godown person inspects every line on the phone app; only accepted goods enter stock."
        actions={
          canRecord && (
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <SearchSelect
              className="min-h-[40px] w-full sm:w-72"
              id="receiving-po"
              placeholder="Goods arrived against…"
              value={poId}
              onChange={setPoId}
              ariaLabel="Purchase order"
              // Searchable by PO number, supplier name or code
              options={open.map((p) => ({
                value: p.id,
                label: `${p.poNo} · ${p.supplier.name}`,
                hint: [p.supplier.code, `expected ${formatBusinessDate(p.expectedDate)}`, p.status === 'PARTLY_RECEIVED' && 'partly received'].filter(Boolean).join(' · '),
              }))}
            />
            <Button disabled={!po} onClick={() => setArrival(true)}>
              <Truck className="h-4 w-4" /> Record arrival
            </Button>
          </div>
          )
        }
      />
      <SearchFilterBar
        onClear={f.clear}
        dates={[{ id: 'received', label: 'Received', placeholder: 'Received any day', value: made, onChange: (r) => f.set('made', r), max: businessToday() }]}
        chips={{
          id: 'status',
          label: 'Status',
          value: filter,
          allValue: 'ALL',
          defaultValue: 'WAITING',
          allCount: allCount ?? null,
          onChange: (v) => setFilter(v as 'WAITING' | 'ALL'),
          options: [{ value: 'WAITING', label: 'Awaiting inspection', count: waitingCount ?? null }],
        }}
        count={{ total: isLoading ? null : data?.total, capped: data?.capped, noun: ['receiving note', 'receiving notes'] }}
        keysName="Receiving"
      />
      {/* The results keep their place while the filter changes: the chips never move */}
      <ResultsRegion aria-busy={refreshing || undefined}>
        {error && !data ? (
          <LoadFailed error={error} onRetry={refetch} what="the receiving notes" />
        ) : isLoading ? (
          <SkeletonTable columns={6} rows={8} widths={[1.4, 1.8, 1.3, 1.1, 1.6, 1.2]} label="Loading receiving notes…" />
        ) : grns.length === 0 ? (
          <FilteredEmpty
            filtered={isRangeSet(made)}
            noun={filter === 'WAITING' ? 'receiving notes awaiting inspection' : 'receiving notes'}
            onClear={f.clear}
            hint="Choose other days, or clear the filters to see every note."
            empty={
              filter === 'WAITING'
                ? {
                    icon: PackageCheck,
                    title: 'Nothing waiting for inspection',
                    description: 'Every receiving note has been inspected. Record an arrival when goods come in against a sent purchase order, or see all the notes.',
                    actionLabel: 'Show all notes',
                    onAction: () => setFilter('ALL'),
                  }
                : { icon: PackageCheck, title: 'No receiving notes yet', description: 'A receiving note is made when goods arrive against a sent purchase order: choose the PO above and record the arrival.' }
            }
          />
        ) : (
          <div className="relative">
            <PageLoadingIndicator active={refreshing} />
            {error && <LoadFailed error={error} onRetry={refetch} what="the latest receiving notes" />}
            <div ref={cardBox} className="md:hidden">
              <ul aria-label="Receiving notes">
                <VirtualList rows={grns} scrollRef={cardBox} estimate={128} getKey={(g) => g.id} spacer={blockSpacer}>
                  {(g, measure) => (
                    <li {...measure} className="pb-2">
                      <button type="button" onClick={() => setParams((p) => withParam(p, 'grn', g.id))} className="card block min-h-[48px] w-full p-4 text-left hover:bg-brand-50/40">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-[13px] font-semibold">{g.grnNo}</span>
                          <span className="flex flex-wrap gap-1">
                            <GrnStatusBadge status={g.status} />
                            {g.billId && <Badge tone="violet">Billed</Badge>}
                          </span>
                        </div>
                        <div className="mt-1 break-words font-medium text-slate-900">{g.supplier.name}</div>
                        <div className="mt-0.5 text-xs text-slate-600 [overflow-wrap:anywhere]">
                          {g.po.poNo} · {g.supplierDocNo} · {shortGodown(g.godown.name)}
                        </div>
                        <div className="mt-1 break-words text-xs text-slate-600">{inspection(g)}</div>
                      </button>
                    </li>
                  )}
                </VirtualList>
              </ul>
            </div>
            {/* Every column at every width: a narrow window scrolls the table sideways (with the cue) instead of hiding Godown and Inspection.
                Fixed column widths: another filter changes the rows, never where the columns are */}
            <TableScroll label="Receiving notes" stickyFirst className="card hidden md:block" scrollRef={tableBox}>
              <Table className="min-w-[940px]">
                <THead tint="trip">
                  <TH width="10rem">Receiving note</TH>
                  <TH>Supplier · PO</TH>
                  <TH width="9rem">Delivery note</TH>
                  <TH width="8rem">Godown</TH>
                  <TH width="12rem">Inspection</TH>
                  <TH width="11rem">Status</TH>
                </THead>
                <TBody>
                  <VirtualList rows={grns} scrollRef={tableBox} estimate={65} getKey={(g) => g.id} spacer={tableSpacer(6)}>
                    {(g, measure) => (
                      <TR {...measure} onOpen={() => setParams((p) => withParam(p, 'grn', g.id))}>
                        <TD nowrap>
                          <div className="font-mono text-[13px] font-semibold">{g.grnNo}</div>
                          <div className="text-xs text-slate-600">{formatInstant(g.createdAt)}</div>
                        </TD>
                        <TD>
                          <div className="break-words font-medium text-slate-900">{g.supplier.name}</div>
                          <button type="button" className="whitespace-nowrap font-mono text-xs text-brand-700 hover:underline" onClick={(e) => (e.stopPropagation(), navigate(`/purchase/orders/${g.po.id}`))}>
                            {g.po.poNo}
                          </button>
                        </TD>
                        <TD className="text-slate-600">
                          <div className="[overflow-wrap:anywhere]">{g.supplierDocNo}</div>
                          <div className="whitespace-nowrap text-xs text-slate-600">{formatBusinessDate(g.supplierDocDate)}</div>
                        </TD>
                        <TD className="break-words text-slate-600">{shortGodown(g.godown.name)}</TD>
                        <TD className="break-words text-slate-600">{inspection(g)}</TD>
                        <TD>
                          <span className="flex flex-wrap gap-1">
                            <GrnStatusBadge status={g.status} />
                            {g.billId && <Badge tone="violet">Billed</Badge>}
                          </span>
                        </TD>
                      </TR>
                    )}
                  </VirtualList>
                </TBody>
              </Table>
            </TableScroll>
            <Pagination page={pages.page} pageSize={pages.pageSize} total={data?.total ?? 0} more={data?.capped} onPageChange={pages.setPage} onPageSizeChange={pages.setPageSize} noun="receiving notes" loading={refreshing} />
          </div>
        )}
      </ResultsRegion>
      <GrnModal grn={selected} onClose={() => setParams((p) => withParam(p, 'grn', ''))} />
      {po && <ArrivalModal po={po} open={arrival} onClose={() => setArrival(false)} />}
    </div>
  );
}

export function GrnModal({ grn, onClose }: { grn: GrnView | null; onClose: () => void }) {
  const actor = useActor();
  const inspectors = useInspectors();
  const purchase = usePurchaseActions();
  const reassign = useAction((to: string) => purchase.reassignGrn(grn!.id, to, actor.id));
  if (!grn) return null;
  const canReassign = grn.status === 'AWAITING_INSPECTION' && actor.heldCan(DESK_ACCESS.grnReassign);
  return (
    <Modal open onClose={onClose} size="xl" title={`${grn.grnNo} · ${grn.supplier.name}`} subtitle={`${grn.po.poNo} · ${grn.supplierDocNo} of ${formatBusinessDate(grn.supplierDocDate)} · into ${grn.godown.name}`}>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <GrnStatusBadge status={grn.status} />
        {grn.status === 'AWAITING_INSPECTION' ? (
          <span className="text-slate-600">
            Waiting for {grn.assignee ? shortName(grn.assignee.fullName) : ''} to inspect on the godown app.
            {canReassign && (
              <SearchSelect
                className="ml-2 inline-flex h-8 w-44 py-0 disabled:cursor-progress disabled:opacity-60"
                value={grn.assignedTo}
                busy={reassign.isPending}
                onChange={(v) => {
                  if (v === grn.assignedTo) return; // the same person again is not a reassignment
                  reassign.mutate(v, {
                    onSuccess: (_, to) => {
                      const who = inspectors.find((u) => u.id === to);
                      toast.success(`${grn.grnNo} reassigned: ${who ? shortName(who.fullName) : 'the person chosen'} inspects it now.`);
                    },
                  });
                }}
                ariaLabel="Reassign inspection"
                options={[...inspectors, ...(grn.assignee && !inspectors.some((u) => u.id === grn.assignedTo) ? [grn.assignee] : [])].map((u) => ({ value: u.id, label: shortName(u.fullName), hint: u.username }))}
              />
            )}
          </span>
        ) : (
          <span className="text-slate-600">
            Inspected by {grn.inspectedByUser ? shortName(grn.inspectedByUser.fullName) : ''} at {formatInstant(grn.inspectedAt!)}
          </span>
        )}
      </div>
      <TableScroll label="Receiving note lines">
        <Table density="compact" className="min-w-[820px] tabular-nums">
          <THead>
            <TH>Item</TH>
            <TH numeric>As per note</TH>
            <TH numeric>Received</TH>
            <TH>Batch · expiry</TH>
            <TH>Condition</TH>
            <TH numeric>Accepted</TH>
            <TH>Not accepted</TH>
          </THead>
          <TBody>
            {grn.lines.map((l) => (
              <TR key={l.id} className="align-top">
                <TD>
                  <div className="font-medium text-slate-900">{l.item.name}</div>
                  <div className="text-xs text-slate-600">ordered {formatQty(l.ordered, l.item.uomPrecision)} {l.item.primaryUom}</div>
                </TD>
                <TD numeric>{formatQty(l.deliveredQty, l.item.uomPrecision)}</TD>
                <TD numeric>{l.receivedQty == null ? '—' : formatQty(l.receivedQty, l.item.uomPrecision)}</TD>
                <TD className="text-xs">{l.batchNumber ? `${l.batchNumber} · ${formatExpiry(l.expiryDate!)}` : '—'}</TD>
                <TD className="text-xs">{l.condition ? CONDITION_LABEL[l.condition] : '—'}</TD>
                <TD numeric className="font-semibold text-emerald-700">
                  {l.acceptedQty == null ? '—' : formatQty(l.acceptedQty, l.item.uomPrecision)}
                </TD>
                <TD className="text-xs text-rose-700">
                  {l.notAccepted.length === 0
                    ? '—'
                    : l.notAccepted.map((n) => (
                        <div key={n.reason}>
                          {formatQty(n.qty, l.item.uomPrecision)} {l.item.primaryUom} · {REJECT_REASON_LABEL[n.reason]}
                          {n.note ? ` — ${n.note}` : ''}
                        </div>
                      ))}
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </TableScroll>
      <p className="mt-3 text-xs text-slate-600">Goods not accepted never enter stock; they are recorded for the supplier. Purchase returns and debit notes come in a later phase.</p>
    </Modal>
  );
}
