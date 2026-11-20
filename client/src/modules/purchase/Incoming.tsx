// A1: Purchase → Incoming from the sister company. Each invoice the sister issued to this company arrives here,
// pre-filled from that invoice (number, date, lines, rates, GST, total). Purchase receives it — a PO from the
// sister and a receiving note for the godown to inspect — and, once inspected, enters it as the supplier bill
// through the ordinary 3-way check. No stock or ledger moves in this book until then (as Tally books it).
// Review 19 Nov 2026: the invoices page on the server by stage (GET /purchase/incoming `stage`, `page`), each chip's count is
// that stage's `totalItems`; Receive and Enter bill show only to those whose permissions the two routes accept.
import { ArrowDownToLine, CheckCircle2, FileCheck2, PackageCheck, Truck } from 'lucide-react';
import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageLoadingIndicator, SkeletonTable } from '../../components/LoadingStates';
import { LoadFailed, Notice } from '../../components/messages';
import { Pagination } from '../../components/Pagination';
import { SearchSelect } from '../../components/SearchSelect';
import { Badge, Button, EmptyState, PageHeader, ResultsRegion, Segmented, Select, type Tone, Table, TableScroll, TBody, TD, TH, THead, TR } from '../../components/ui';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import type { IncomingView } from '../../api/procurementViews';
import type { IncomingStageFilter } from '../../api/procurement';
import { useAction, useBillingLookups, useGodowns, useInspectors } from '../../hooks/useApi';
import { useIncomingCount, useIncomingPage, useItemPicker } from '../../hooks/usePurchaseLists';
import { usePageState } from '../../hooks/usePager';
import { usePurchaseActions } from '../../hooks/usePurchaseActions';
import { formatDate, formatINR, formatQty } from '../../lib/format';
import { INCOMING_STAGE_LABEL, type IncomingStage } from '../../domain/intercompany';
import { askNote } from '../../store/noteDialog';
import { toast } from '../../store/toast';

const STAGE_TONE: Record<IncomingStage, Tone> = { NEW: 'amber', AWAITING_INSPECTION: 'blue', TO_BILL: 'violet', BILLED: 'emerald' };
const NONE: never[] = [];
const PAGE_SIZES = [10, 25, 50] as const;
/** The empty state of each stage. */
const EMPTY: Record<IncomingStageFilter, string> = {
  ALL: 'A sale to this company in the sister company\'s book appears here as soon as it is invoiced.',
  NEW: 'Every invoice from the sister company has been received. New ones appear here as soon as they are invoiced.',
  AWAITING_INSPECTION: 'No received invoice is waiting for the godown to inspect it.',
  TO_BILL: 'No inspected invoice is waiting to be entered as the supplier bill.',
  BILLED: 'No invoice from the sister company has been billed yet.',
};

/** "To receive · 4" once the count is in; the bare label while it loads or where the service does not count. */
const chip = (label: string, n: number | null | undefined) => (n == null ? label : `${label} · ${n.toLocaleString('en-IN')}`);

export default function Incoming() {
  const [stage, setStage] = useState<IncomingStageFilter>('ALL');
  const pages = usePageState(stage, 10);
  const { data, isLoading, isFetching, error, refetch } = useIncomingPage({ page: pages.page, limit: pages.pageSize, stage });
  const rows = data?.rows ?? NONE;
  const refreshing = isFetching && !isLoading;
  const counts = {
    NEW: useIncomingCount('NEW').data,
    AWAITING_INSPECTION: useIncomingCount('AWAITING_INSPECTION').data,
    TO_BILL: useIncomingCount('TO_BILL').data,
    BILLED: useIncomingCount('BILLED').data,
    ALL: useIncomingCount('ALL').data,
  };
  const open = counts.NEW != null && counts.AWAITING_INSPECTION != null && counts.TO_BILL != null ? counts.NEW + counts.AWAITING_INSPECTION + counts.TO_BILL : 0;
  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader
        eyebrow="Purchase"
        title="Incoming from the sister company"
        subtitle="Invoices the sister company issued to us, pre-filled from its invoice. Receive them into a godown, let the godown inspect, then enter the bill (3-way check)."
        actions={open ? <Badge tone="amber">{open} open</Badge> : undefined}
      />
      <Segmented<IncomingStageFilter>
        value={stage}
        onChange={setStage}
        options={[
          { value: 'ALL', label: chip('All', counts.ALL) },
          { value: 'NEW', label: chip(INCOMING_STAGE_LABEL.NEW, counts.NEW) },
          { value: 'AWAITING_INSPECTION', label: chip(INCOMING_STAGE_LABEL.AWAITING_INSPECTION, counts.AWAITING_INSPECTION) },
          { value: 'TO_BILL', label: chip('To bill', counts.TO_BILL) },
          { value: 'BILLED', label: chip(INCOMING_STAGE_LABEL.BILLED, counts.BILLED) },
        ]}
      />
      {/* The results keep their place while the stage changes: the chips never move */}
      <ResultsRegion aria-busy={refreshing || undefined}>
        {error && !data ? (
          <LoadFailed error={error} onRetry={refetch} what="the sister company's invoices" />
        ) : isLoading ? (
          <SkeletonTable columns={6} rows={4} widths={[2.2, 2, 1, 1, 0.8, 1.1]} tableOnly label="Loading the sister company's invoices…" />
        ) : rows.length === 0 ? (
          <EmptyState icon={Truck} title={stage === 'ALL' ? 'Nothing incoming' : `Nothing ${stage === 'TO_BILL' ? 'to bill' : INCOMING_STAGE_LABEL[stage].toLowerCase()}`} description={EMPTY[stage]} {...(stage !== 'ALL' ? { actionLabel: 'Show all invoices', onAction: () => setStage('ALL') } : {})} />
        ) : (
          <div className="relative space-y-4">
            <PageLoadingIndicator active={refreshing} />
            {error && <LoadFailed error={error} onRetry={refetch} what="the latest invoices" />}
            <ul className="space-y-4">
              {rows.map((r) => (
                <IncomingCard key={r.id} row={r} />
              ))}
            </ul>
            <Pagination
              page={pages.page}
              pageSize={pages.pageSize}
              total={data?.total ?? (pages.page - 1) * pages.pageSize + rows.length}
              more={data?.total == null && !!data?.more}
              onPageChange={pages.setPage}
              onPageSizeChange={pages.setPageSize}
              pageSizeOptions={PAGE_SIZES}
              noun="invoices"
              loading={refreshing}
            />
          </div>
        )}
      </ResultsRegion>
    </div>
  );
}

type Row = IncomingView;

function IncomingCard({ row }: { row: Row }) {
  const actor = useActor();
  // Receiving needs the godowns and the item list as well as its own route (U1: a role without them sees why, not empty pickers)
  const mayReceive = actor.can(DESK_ACCESS.incomingReceive);
  const readsMasters = actor.can(DESK_ACCESS.godownsView) && actor.can(DESK_ACCESS.itemsView);
  const mayBill = actor.can(DESK_ACCESS.incomingBill);
  const receiving = row.stage === 'NEW' && mayReceive && readsMasters;
  const { data: godowns = NONE } = useGodowns();
  const checkers = useInspectors();
  const purchase = usePurchaseActions();
  const lookups = useBillingLookups();
  const [itemText, setItemText] = useState('');
  const picker = useItemPicker(itemText, receiving);
  const active = godowns.filter((g) => g.active !== false);
  const [godownId, setGodownId] = useState<string>('');
  const [assignedTo, setAssignedTo] = useState<string>('');
  const checkerField = useId();
  const godownField = useId();
  // Our product chosen for a line the service did not match: its id and the name it was chosen by
  const [chosen, setChosen] = useState<Record<number, { id: string; name: string }>>({});
  const nameOf = (id: string | null | undefined) => (id ? (lookups.items?.get(id)?.name ?? null) : null);

  const receive = useAction(() =>
    purchase.receiveIncoming(
      row.id,
      {
        godownId: godownId || active[0]?.id || '',
        assignedTo: assignedTo || checkers[0]?.id || '',
        // A line chosen by hand names our product; live, by the seller's line id
        items: Object.entries(chosen).map(([lineNo, item]) => ({ lineNo: Number(lineNo), itemId: item.id, lineId: row.lines.find((l) => l.lineNo === Number(lineNo))?.lineId })),
      },
      actor.id,
    ),
  );
  const bill = useAction((note: string | undefined) => purchase.billIncoming(row.id, note, actor.id));

  const unmatched = row.lines.filter((l, i) => !row.matches[i] && !chosen[l.lineNo]);
  const enterBill = async () => {
    const note = await askNote({
      title: `Enter ${row.invoiceNo} as the supplier bill?`,
      message: 'The 3-way check compares the invoice with the PO and what the godown accepted. Any difference you explain here is noted; otherwise it waits for the supervisor.',
      label: 'Note on differences (optional)',
      required: false,
      confirmLabel: 'Enter bill',
    });
    if (note === null) return;
    bill.mutate(note || undefined, { onSuccess: (b) => toast.success(`${row.invoiceNo} entered as ${b.billRef}${b.flags.length ? ' — the 3-way check flagged differences' : ' — matches'}.`) });
  };

  return (
    <li className="card tint-order overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-order-200 p-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <b className="font-mono text-slate-900">{row.invoiceNo}</b>
            <Badge tone={STAGE_TONE[row.stage]}>{INCOMING_STAGE_LABEL[row.stage]}</Badge>
          </div>
          <div className="mt-0.5 text-xs text-slate-600">
            From <b>{row.sellerName}</b> ({row.fromCompany}) · {formatDate(row.invoiceDate)}
            {row.irn && ' · IRN'}
            {row.ewbNo && ` · e-Way Bill ${row.ewbNo}`}
            {row.vehicleNo && ` · ${row.vehicleNo}`}
          </div>
          {(row.poNo || row.grnNo || row.billRef) && (
            <div className="mt-1 flex flex-wrap gap-2 text-xs">
              {row.poNo && <span className="font-mono text-slate-600">{row.poNo}</span>}
              {row.grnNo &&
                (actor.can(DESK_ACCESS.grnView) ? (
                  <Link to={row.grnId ? `/purchase/receiving?grn=${row.grnId}` : '/purchase/receiving'} className="font-mono text-brand-700 hover:underline">
                    {row.grnNo}
                  </Link>
                ) : (
                  <span className="font-mono text-slate-600">{row.grnNo}</span>
                ))}
              {row.billRef &&
                (actor.can(DESK_ACCESS.billsView) ? (
                  <Link to="/purchase/bills" className="font-mono text-brand-700 hover:underline">
                    {row.billRef}
                  </Link>
                ) : (
                  <span className="font-mono text-slate-600">{row.billRef}</span>
                ))}
            </div>
          )}
        </div>
        <div className="text-right">
          <div className="text-lg font-bold tabular-nums text-slate-900">{formatINR(row.grandTotal)}</div>
          <div className="text-[11px] text-slate-600">
            Taxable {formatINR(row.subtotal)} · GST {formatINR(row.cgstAmount + row.sgstAmount + row.igstAmount)}
          </div>
        </div>
      </div>
      <TableScroll label="Incoming invoices" className="bg-white">
        <Table density="compact" className="min-w-[620px]">
          <THead>
            <TH>Invoice line</TH>
            <TH>Our product</TH>
            <TH numeric>Qty</TH>
            <TH numeric>Rate</TH>
            <TH numeric>GST</TH>
            <TH numeric>Amount</TH>
          </THead>
          <TBody>
            {row.lines.map((l, i) => {
              const picked = chosen[l.lineNo];
              const ours = picked?.name ?? nameOf(row.matches[i]);
              return (
                <TR key={l.lineNo}>
                  <TD>
                    <div className="font-medium text-slate-900">{l.name}</div>
                    <div className="font-mono text-[11px] text-slate-600">
                      {l.sku} · HSN {l.hsnCode}
                    </div>
                  </TD>
                  <TD>
                    {receiving && !row.matches[i] ? (
                      <div className="min-w-[220px]">
                        <SearchSelect
                          ariaLabel={`Our product for ${l.name}`}
                          placeholder="Choose our product…"
                          value={picked?.id ?? ''}
                          selectedLabel={picked?.name}
                          onSearch={setItemText}
                          loading={picker.loading}
                          more={picker.total > picker.rows.length ? `Showing ${picker.rows.length} of ${picker.total.toLocaleString('en-IN')}: type to narrow` : undefined}
                          options={picker.rows.map((x) => ({ value: x.id, label: x.name, hint: [x.shortCode, x.sku].filter(Boolean).join(' · ') }))}
                          onChange={(id) => {
                            const x = picker.rows.find((r) => r.id === id);
                            if (x) setChosen((c) => ({ ...c, [l.lineNo]: { id: x.id, name: x.name } }));
                          }}
                        />
                      </div>
                    ) : (
                      <span className="text-slate-700">{ours ?? '—'}</span>
                    )}
                  </TD>
                  <TD numeric>
                    {formatQty(l.qty, Number.isInteger(l.qty) ? 0 : 3)} {l.uom}
                  </TD>
                  <TD numeric>{formatINR(l.rate)}</TD>
                  <TD numeric>{l.gstRate}%</TD>
                  <TD numeric>{formatINR(l.taxableAmount)}</TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      </TableScroll>
      <div className="flex flex-wrap items-end justify-end gap-3 border-t border-order-200 p-4">
        {row.stage === 'NEW' &&
          (!mayReceive ? (
            <span className="text-sm text-slate-600">Waiting for purchase to receive it.</span>
          ) : !readsMasters ? (
            <div className="w-full">
              <Notice>Receiving needs the godowns and the item list, which your role cannot read. Ask the supervisor to add them to your role.</Notice>
            </div>
          ) : (
            <>
              <div className="text-xs">
                <label htmlFor={godownField} className="label">
                  Arrives at
                </label>
                <Select
                  id={godownField}
                  className="min-h-[40px] min-w-[11rem]"
                  value={godownId || active[0]?.id || ''}
                  onChange={setGodownId}
                  options={active.map((g) => ({ value: g.id, label: g.name }))}
                />
              </div>
              {/* A <div> with label-for, not a wrapping <label>: a click in the open list would reach the label and reopen it */}
              <div className="text-xs">
                <label htmlFor={checkerField} className="label">
                  Inspected by
                </label>
                <SearchSelect
                  id={checkerField}
                  className="min-h-[40px] min-w-[11rem]"
                  value={assignedTo || checkers[0]?.id || ''}
                  onChange={setAssignedTo}
                  options={checkers.map((u) => ({ value: u.id, label: u.fullName.split(' (')[0], hint: u.username }))}
                />
              </div>
              <Button
                disabled={unmatched.length > 0 || active.length === 0}
                busy={receive.isPending}
                busyLabel="Receiving…"
                tooltip={unmatched.length ? 'Choose our product for every line first' : active.length === 0 ? 'No active godown to receive into' : undefined}
                onClick={() => receive.mutate(undefined, { onSuccess: (r) => toast.success(`Received as ${r.grnNo}: the godown inspects it next.`) })}
              >
                <ArrowDownToLine className="h-4 w-4" /> Receive
              </Button>
            </>
          ))}
        {row.stage === 'AWAITING_INSPECTION' && (
          <span className="inline-flex items-center gap-1.5 text-sm text-slate-600">
            <PackageCheck className="h-4 w-4" /> Waiting for the godown to inspect {row.grnNo}.
          </span>
        )}
        {row.stage === 'TO_BILL' &&
          (mayBill ? (
            <Button busy={bill.isPending} busyLabel="Entering…" onClick={() => void enterBill()}>
              <FileCheck2 className="h-4 w-4" /> Enter bill from this invoice
            </Button>
          ) : (
            <span className="text-sm text-slate-600">Inspected: waiting for purchase to enter the bill.</span>
          ))}
        {row.stage === 'BILLED' && (
          <span className="inline-flex items-center gap-1.5 text-sm text-emerald-700">
            <CheckCircle2 className="h-4 w-4" /> Billed as {row.billRef}.
          </span>
        )}
      </div>
    </li>
  );
}
