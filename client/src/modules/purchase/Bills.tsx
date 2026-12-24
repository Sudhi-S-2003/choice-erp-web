// E: supplier bills with the 3-way check — PO rate × accepted quantity (receiving notes) against what the
// supplier billed. Differences need purchase's note or the supervisor's acceptance before payment.
// ?bill=<id> opens one (activity log links), read on its own when it is not on the page on screen.
// Review 19 Nov 2026 (U7): every filter pages on the server (GET /payables/bills with `status`, `search` and, since release
// the 19 Nov 2026 update, `toPay` and `dueBefore`: To pay is what a voucher can pay now, Overdue is that past its due date); each chip's
// count is that filter's `totalItems`. A service from before 19 Nov 2026 refuses `toPay` / `dueBefore`: those two filters then
// say they come with the update (never an empty list), and Awaiting supervisor and All work as before.
// A payer without the rate permissions reads bills without their lines' rates and amounts: a dash there.
// 27 Nov 2026: the filters live in the address (?q=, ?status=, ?from=&to= bill date, ?dueFrom=&dueTo=), so Back from a bill
// keeps the view; the status is chips in the one filter bar ("All" first), with the count under it.
// 0.2.0 step 2a-2: the list pages by cursor (useServerList: the cursor, sort and size in the address too) and sorts on the server
// by entry, bill date or due date where the dates set serve it.
import { AlertTriangle, Ban, CheckCircle2, FileCheck2, ReceiptText } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useKeys } from '../../keyboard/useKeys';
import { Link, useSearchParams } from 'react-router-dom';
import { countOf, shortName } from '../../lib/format';
import { DocumentTotals, TotalRow } from '../../components/DocumentTotals';
import { PageLoadingIndicator, SkeletonTable } from '../../components/LoadingStates';
import { ErrorBox, ErrorRef, LoadFailed, Notice } from '../../components/messages';
import { HistoryPanel } from '../../components/HistoryPanel';
import { Pagination } from '../../components/Pagination';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { moreMatches, SearchSelect } from '../../components/SearchSelect';
import { Badge, Button, DateField, EmptyState, Modal, NumberInput, PageHeader, ResultsRegion, Select, cx, Table, TableScroll, TBody, TD, TextArea, TH, THead, TR } from '../../components/ui';
import { VirtualList, blockSpacer, tableSpacer } from '../../components/VirtualList';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useBillPreview, useLookupsFor, useExpectedBillLines, useSupplierBill, useUnbilledGrns } from '../../hooks/useApi';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { useServerList } from '../../hooks/useServerList';
import { servedSort } from '../../hooks/servedSort';
import { oneOf, range, text } from '../../hooks/useListFilters';
import { withParam } from '../../domain/listParams';
import { supplierPick, useBillCount, useBillPage, useSupplierSearch } from '../../hooks/usePurchaseLists';
import { usePurchaseActions } from '../../hooks/usePurchaseActions';
import { formatINR, formatQty } from '../../lib/format';
import { formatRate, PURCHASE_RATE_STEP, purchaseRateProblem, sameRate } from '../../lib/rate';
import { businessToday, formatBusinessDate, formatInstant } from '../../lib/time';
import { isRangeSet } from '../../components/DateRangeField';
import { BILL_SORTS, billSortsServed, type BillBody, type BillFilter, type CostRule } from '../../api/procurement';
import { isFromTally, type BillView, type ExpectedLine } from '../../domain/payables';
import { costRuleRefusal, costRulesReady, savedRuleWords, withCostRules, type BillCostQuestion, type CostChoices } from '../../domain/costRule';
import { CostRuleQuestions } from './CostRuleQuestions';
import { toast } from '../../store/toast';
import { BILL_STATUS_WIDTH, BillStatusBadge } from './shared';
import { expectedLinesKey, GST_RATE_CHOICES, linesFromExpected } from './purchaseRules';
import { askNote } from '../../store/noteDialog';
import { confirmFinal } from '../../store/confirm';
import { billCancelReview, billEntryReview } from './finalReviews';
import { TallyChip } from '../../components/TallyChip';
import { TALLY_STANDINGS, tallyFacet } from '../../components/tallyFilter';
import { TallyRequestNote } from '../../components/TallyRequestNote';
import { canWithdraw, mayRequestCancel, PROVEN_IN_T0 } from '../../domain/tallyRequest';
import { useTallyRequestActions } from '../../hooks/useTallyRequestActions';
import { useTallyWithdraw } from '../../hooks/useTallyWithdraw';
import { DocNo } from '../../components/DocNo';
import { docNoText, numberOr } from '../../lib/docNo';

type Filter = BillFilter;

/** Why a filter shows nothing, and what to do next. */
const EMPTY: Record<Filter, { noun: string; title: string; description: string }> = {
  TO_PAY: {
    noun: 'bills to pay',
    title: 'Nothing to pay',
    description: 'No supplier bill can be paid now: each is paid in full or waits for the supervisor. Pick All to see every bill, or enter a new bill once the godown has inspected the goods.',
  },
  OVERDUE: {
    noun: 'overdue bills',
    title: 'Nothing overdue',
    description: 'No bill still to pay is past its due date. Pick To pay to see what falls due next.',
  },
  AWAITING_SUPERVISOR: {
    noun: 'bills awaiting the supervisor',
    title: 'Nothing awaiting the supervisor',
    description: "Bills whose 3-way check differences need the supervisor's acceptance wait here. None is waiting now.",
  },
  ALL: { noun: 'supplier bills', title: 'No supplier bills yet', description: 'Bills are entered against receiving notes once the godown has inspected the goods.' },
};

/** Stable empty list, so effects keyed on the expected lines do not re-run every render. */
const NO_LINES: ExpectedLine[] = [];
const NO_BILLS: BillView[] = [];
const NO_QUESTIONS: BillCostQuestion[] = [];

/** The status in the address: none is To pay, the list's usual view. */
const FILTERS = ['TO_PAY', 'OVERDUE', 'AWAITING_SUPERVISOR', 'ALL'] as const satisfies readonly Filter[];

export default function Bills() {
  const [params, setParams] = useSearchParams();
  const f = useServerList({ filters: { q: text(), status: oneOf(FILTERS), billed: range('from', 'to'), due: range('dueFrom', 'dueTo'), tally: oneOf(TALLY_STANDINGS) }, sorts: BILL_SORTS, sort: { by: 'createdAt', order: 'desc' } });
  const filter: Filter = f.values.status || 'TO_PAY';
  const setFilter = (v: Filter) => f.set('status', v === 'TO_PAY' ? '' : v);
  const search = f.values.q;
  const [entering, setEntering] = useState(false);
  const actor = useActor();
  const tableBox = useRef<HTMLDivElement>(null);
  const cardBox = useRef<HTMLDivElement>(null);
  // A new filter, search, sort or size opens on page 1 (no cursor)
  const settled = search.trim();
  // Overdue is "due before today", the business day on this device
  const today = businessToday();
  // One page from the server with the filter and its search; each chip counts its own filter
  // Bill date and due date ranges go to the server too (the service sorts by them), and count in every chip
  const { billed, due, tally } = f.values;
  const dates = { tally, from: billed.from, to: billed.to, dueFrom: due.from, dueTo: due.to };
  // Bill or due dates narrow the sorts the route serves to their own column (billSortsServed), the Tally status alone to the time
  // made: the sort sent is one of them
  const dated = isRangeSet(billed) || isRangeSet(due);
  const sort = servedSort(f, tally && !dated ? (['createdAt'] as const) : billSortsServed({ billed: isRangeSet(billed), due: isRangeSet(due) }));
  const active = useBillPage({ ...f.query, sortBy: sort.sortBy, sortOrder: sort.sortOrder, filter, today, search: settled, ...dates });
  const toPayCount = useBillCount('TO_PAY', today, settled, dates).data;
  const overdueCount = useBillCount('OVERDUE', today, settled, dates).data;
  const supervisorCount = useBillCount('AWAITING_SUPERVISOR', today, settled, dates).data;
  const allCount = useBillCount('ALL', today, settled, dates).data;
  const view = { rows: active.data?.rows ?? NO_BILLS, counted: f.count(active.data) };
  // An older purchase service does not know To pay and Overdue yet
  const unsupported = active.data?.unsupported === true;
  const loading = active.isLoading;
  const refreshing = active.isFetching && !loading;
  const canEnter = actor.heldCan(DESK_ACCESS.billWork);
  // F9 (Purchase) on this screen opens "Enter bill", as in Tally
  useKeys('Supplier bills', [{ id: 'purchase', run: () => (canEnter ? setEntering(true) : false) }]);
  const billId = params.get('bill');
  const listed = (billId && view.rows.find((b) => b.id === billId)) || null;
  // Opening a bill keeps the filters in the address (Back closes it and the list is as it was)
  const open = (b: BillView) => setParams((p) => withParam(p, 'bill', b.id));
  const overdue = (b: BillView) => b.pending > 0 && b.dueDate < businessToday();

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Purchase"
        title="Supplier bills"
        subtitle="Enter the supplier's bill against inspected receiving notes. The 3-way check compares it with the PO rates and the accepted quantities."
        actions={
          canEnter && (
            <Button onClick={() => setEntering(true)}>
              <FileCheck2 className="h-4 w-4" /> Enter supplier bill
            </Button>
          )
        }
      />
      <SearchFilterBar onClear={f.clear} search={{ value: search, onChange: (v) => f.set('q', v), placeholder: 'Bill ref, supplier bill no. or supplier', label: 'Search supplier bills' }}
        dates={[
          { id: 'billed', label: 'Bill date', value: billed, onChange: (r) => f.set('billed', r), max: today },
          { id: 'due', label: 'Due date', value: due, onChange: (r) => f.set('due', r), lookAhead: true },
        ]}
        filters={[tallyFacet(tally, (t) => f.set('tally', t))]}
        chips={{
          id: 'status',
          label: 'Status',
          value: filter,
          allValue: 'ALL',
          defaultValue: 'TO_PAY',
          allCount: allCount ?? null,
          onChange: (v) => setFilter(v as Filter),
          options: [
            { value: 'TO_PAY', label: 'To pay', count: toPayCount ?? null },
            { value: 'OVERDUE', label: 'Overdue', count: overdueCount ?? null },
            { value: 'AWAITING_SUPERVISOR', label: 'Awaiting supervisor', count: supervisorCount ?? null },
          ],
        }}
        count={{ total: loading || unsupported ? null : view.counted.total, capped: view.counted.capped, noun: ['bill', 'bills'] }}
        keysName="Supplier bills"
      />
      {/* The results keep their place while the search or the filter changes: the filter bar never moves */}
      <ResultsRegion aria-busy={refreshing || undefined}>
        {unsupported ? (
          <Notice>
            {filter === 'OVERDUE' ? 'Overdue' : 'To pay'} comes with the next update of the purchase service. Until then pick All: each bill there shows what is still to pay and when it is due.
          </Notice>
        ) : active.error && !active.data ? (
          <LoadFailed error={active.error} onRetry={active.refetch} what="the supplier bills" />
        ) : loading ? (
          <SkeletonTable columns={7} rows={8} widths={[1.3, 2, 1.1, 1.1, 1.1, 1.1, 1.3]} label="Loading supplier bills…" />
        ) : view.rows.length === 0 ? (
          dated || tally || settled ? (
            // A search or a date narrows it: one Clear filters for all of them (it offered only "Clear the dates" with both)
            <FilteredEmpty
              filtered
              noun={EMPTY[filter].noun}
              onClear={f.clear}
              hint={
                tally
                  ? 'Choose another Tally status, or clear the filters.'
                  : dated
                  ? "Bill date is the date on the supplier's bill; due date is when it is to be paid. Choose other dates, or clear the filters."
                  : "Search looks at our bill ref, the supplier's bill number and the supplier's name and code. Check the spelling, or clear the filters."
              }
              empty={{ title: EMPTY[filter].title }}
            />
          ) : filter !== 'ALL' ? (
            <EmptyState icon={ReceiptText} title={EMPTY[filter].title} description={EMPTY[filter].description} actionLabel="Show all bills" onAction={() => setFilter('ALL')} />
          ) : (
            <EmptyState
              icon={ReceiptText}
              title={EMPTY.ALL.title}
              description={EMPTY.ALL.description}
              {...(canEnter ? { actionLabel: 'Enter supplier bill', onAction: () => setEntering(true) } : {})}
            />
          )
        ) : (
          <div className="relative">
            <PageLoadingIndicator active={refreshing} />
            {active.error && <LoadFailed error={active.error} onRetry={active.refetch} what="the latest bills" />}
            <div ref={cardBox} className="md:hidden">
              <ul aria-label="Supplier bills">
                <VirtualList rows={view.rows} scrollRef={cardBox} estimate={128} getKey={(b) => b.id} spacer={blockSpacer}>
                  {(b, measure) => (
                    <li {...measure} className="pb-2">
                      <button type="button" onClick={() => open(b)} className="card block min-h-[48px] w-full p-4 text-left hover:bg-brand-50/40">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[13px] font-semibold"><DocNo no={b.billRef} origin={b.origin} tally={{ kind: 'PURCHASE', docId: b.id }} short /></span>
                          <BillStatusBadge status={b.status} origin={b.origin} />
                        </div>
                        <div className="mt-1 break-words font-medium text-slate-900">{b.supplier.name}</div>
                        <div className="mt-0.5 text-xs text-slate-600">
                          <span className="[overflow-wrap:anywhere]">{b.supplierBillNo}</span> · <span className="whitespace-nowrap">{formatBusinessDate(b.billDate)}</span> · <span className={cx('whitespace-nowrap', overdue(b) && 'font-semibold text-rose-700')}>due {formatBusinessDate(b.dueDate)}</span>
                        </div>
                        <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2 text-sm tabular-nums">
                          <span className="whitespace-nowrap text-slate-600">Total {formatINR(b.total)}</span>
                          <span className="whitespace-nowrap font-semibold text-slate-900">{b.pending > 0 ? `To pay ${formatINR(b.pending)}` : 'Paid'}</span>
                        </div>
                      </button>
                    </li>
                  )}
                </VirtualList>
              </ul>
            </div>
            {/* Every column at every width: a narrow window scrolls the table sideways (with the cue) instead of hiding Bill date and Total.
                Fixed column widths: a search or a filter changes the rows, never where the columns are */}
            <TableScroll label="Supplier bills" stickyFirst className="card hidden md:block" scrollRef={tableBox}>
              <Table className="min-w-[940px]">
                <THead tint="cash">
                  <TH width="9rem" {...sort.th('createdAt')}>
                    Ref
                  </TH>
                  <TH>Supplier · bill no.</TH>
                  <TH width="7rem" {...sort.th('billDate')}>
                    Bill date
                  </TH>
                  <TH width="7rem" {...sort.th('dueDate')}>
                    Due
                  </TH>
                  <TH numeric width="8rem">
                    Total
                  </TH>
                  <TH numeric width="8rem">
                    To pay
                  </TH>
                  <TH width={BILL_STATUS_WIDTH}>3-way check</TH>
                </THead>
                <TBody>
                  <VirtualList rows={view.rows} scrollRef={tableBox} estimate={73} getKey={(b) => b.id} spacer={tableSpacer(7)}>
                    {(b, measure) => (
                      <TR {...measure} onOpen={() => open(b)}>
                        <TD nowrap className="font-mono text-[13px] font-semibold">
                          <DocNo no={b.billRef} origin={b.origin} tally={{ kind: 'PURCHASE', docId: b.id }} short />
                          <div>
                            <TallyChip kind="PURCHASE" docId={b.id} />
                          </div>
                        </TD>
                        <TD>
                          <div className="break-words font-medium text-slate-900">{b.supplier.name}</div>
                          <div className="text-xs text-slate-600 [overflow-wrap:anywhere]">{b.supplierBillNo}</div>
                        </TD>
                        <TD nowrap className="text-slate-600">
                          {formatBusinessDate(b.billDate)}
                        </TD>
                        <TD nowrap className={overdue(b) ? 'font-semibold text-rose-700' : 'text-slate-600'}>
                          {formatBusinessDate(b.dueDate)}
                        </TD>
                        <TD numeric>{formatINR(b.total)}</TD>
                        <TD numeric className="font-semibold">
                          {b.pending > 0 ? formatINR(b.pending) : <span className="font-normal text-slate-600">paid</span>}
                        </TD>
                        <TD nowrap>
                          <BillStatusBadge status={b.status} origin={b.origin} />
                        </TD>
                      </TR>
                    )}
                  </VirtualList>
                </TBody>
              </Table>
            </TableScroll>
            <Pagination {...f.bar(active.data, refreshing)} noun="bills" />
          </div>
        )}
      </ResultsRegion>
      <BillModal billId={billId} listed={listed} onClose={() => setParams((p) => withParam(p, 'bill', ''))} />
      <EnterBillModal open={entering} onClose={() => setEntering(false)} />
    </div>
  );
}

const diff = (a: number, b: number) => Math.abs(a - b) > 0.0005;

/**
 * One bill: the row on the page heads it while the bill itself is read (it carries the lines and the payments the list leaves out),
 * else read by id. The lines are the read bill's only (Q15).
 */
export function BillModal({ billId, listed, onClose }: { billId: string | null; listed: BillView | null; onClose: () => void }) {
  const actor = useActor();
  const purchase = usePurchaseActions();
  const { data: full, error, refetch } = useSupplierBill(billId ?? undefined);
  const bill = full?.id === billId ? full : listed?.id === billId ? listed : null;
  const accept = useAction((note: string) => purchase.acceptBill(bill!.id, note, actor.id));
  const cancel = useAction((note: string) => purchase.cancelBill(bill!.id, note, actor.id));
  const tally = useTallyRequestActions();
  const withdraw = useTallyWithdraw(tally.withdrawBill);
  if (!billId) return null;
  if (!bill) {
    return (
      <Modal open onClose={onClose} size="xl" title="Supplier bill">
        {error ? <LoadFailed error={error} onRetry={refetch} what="the bill" /> : <SkeletonTable columns={5} rows={4} tableOnly label="Loading the bill…" />}
      </Modal>
    );
  }
  // A bill brought in from Tally has no difference to accept: no order or receiving note in the app (19 Dec 2026, M-10)
  const canAccept = actor.can(DESK_ACCESS.billAcceptDifference) && (bill.status === 'AWAITING_ACCEPTANCE' || bill.status === 'NOTED') && !isFromTally(bill);
  // 0.2.0 piece 13a (TALLY-NUMBERS-AND-IDS section 7): the Purchase voucher's Cancel is not proven on the local Tally in T0, so
  // Cancel bill stays hidden until it is (PROVEN_IN_T0). A cancel already asked (through the API) still shows, with its Withdraw.
  const canCancel = PROVEN_IN_T0.supplierBillCancel && mayRequestCancel(bill) && actor.heldCan(DESK_ACCESS.billWork) && bill.status !== 'CANCELLED' && bill.status !== 'OPENING' && bill.pending === bill.total;
  const seePayments = actor.can(DESK_ACCESS.paymentsView);
  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={<span className="flex flex-wrap items-center gap-2"><DocNo no={bill.billRef} origin={bill.origin} tally={{ kind: 'PURCHASE', docId: bill.id }} />{` · ${bill.supplier.name}`}<TallyChip kind="PURCHASE" docId={bill.id} /></span>}
      subtitle={`Supplier bill ${bill.supplierBillNo} of ${formatBusinessDate(bill.billDate)} · due ${formatBusinessDate(bill.dueDate)} · ${bill.grns.map((g) => `${g.grnNo} (${g.poNo})`).join(', ')}`}
      footer={
        <>
          {canCancel && (
            <Button
              variant="ghost"
              offline="pause"
              busy={cancel.isPending}
              busyLabel="Cancelling…"
              onClick={async () => {
                const note = await askNote({ title: `Cancel ${numberOr(bill.billRef, 'the bill')}?`, message: 'Its receiving notes can be billed again.', label: 'Why is it cancelled?', confirmLabel: 'Cancel bill', tone: 'danger', review: billCancelReview(bill) });
                if (note) cancel.mutate(note, { onSuccess: () => (toast.info(`${numberOr(bill.billRef, 'The bill')} cancelled; its receiving notes can be billed again.`), onClose()) });
              }}
            >
              <Ban className="h-4 w-4" /> Cancel bill
            </Button>
          )}
          {canAccept && (
            <Button
              variant="success"
              busy={accept.isPending}
              busyLabel="Accepting…"
              onClick={async () => {
                const note = await askNote({ title: `Accept the difference on ${numberOr(bill.billRef, 'the bill')}?`, message: 'The bill can then be paid as billed.', label: 'Why is the difference accepted?', confirmLabel: 'Accept difference', tone: 'success' });
                if (note) accept.mutate(note, { onSuccess: () => toast.success(`${numberOr(bill.billRef, 'Bill')}: difference accepted; it can be paid.`) });
              }}
            >
              <CheckCircle2 className="h-4 w-4" /> Accept difference
            </Button>
          )}
        </>
      }
    >
      <TallyRequestNote
        doc={bill}
        undone={bill.status === 'CANCELLED'}
        noun="bill"
        className="mb-3"
        withdrawing={withdraw.busyId === bill.id}
        onWithdraw={
          actor.heldCan(DESK_ACCESS.billRequestWithdraw) && canWithdraw(bill, withdraw.wasSent(bill.id))
            ? () => void withdraw.ask({ id: bill.id, noun: 'bill', number: bill.billRef, action: 'CANCEL' })
            : undefined
        }
      />
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <BillStatusBadge status={bill.status} origin={bill.origin} />
        <span className="text-slate-600">
          Total {formatINR(bill.total)} · to pay <b>{formatINR(bill.pending)}</b> · input {bill.isInterState ? `IGST ${formatINR(bill.igstAmount)}` : `CGST ${formatINR(bill.cgstAmount)} + SGST ${formatINR(bill.sgstAmount)}`}
        </span>
      </div>
      {/* The lines come from the bill read by id (GET /payables/bills/:id, 0.2.0 step 5-20a Q15), never from the list row */}
      {full?.id === billId ? (
        <BillLinesTable lines={full.lines.map((l) => ({ ...l, name: l.item.name, precision: l.item.uomPrecision }))} />
      ) : error ? (
        <LoadFailed error={error} onRetry={refetch} what="the bill's lines" />
      ) : (
        <SkeletonTable columns={5} rows={3} tableOnly label="Loading the bill's lines…" />
      )}
      {bill.flagTexts.length > 0 && (
        <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4" /> 3-way check differences
          </div>
          <ul className="mt-1 list-disc pl-5 text-xs">
            {bill.flagTexts.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          {bill.differenceNote && <p className="mt-2 text-xs">Purchase's note: {bill.differenceNote}</p>}
          {bill.acceptedNote && (
            <p className="mt-1 text-xs">
              Accepted by {bill.acceptedByUser ? shortName(bill.acceptedByUser.fullName) : 'the supervisor'} {bill.acceptedAt ? `on ${formatInstant(bill.acceptedAt)}` : ''}: {bill.acceptedNote}
            </p>
          )}
          {bill.status === 'AWAITING_ACCEPTANCE' && <p className="mt-2 text-xs font-semibold">Waiting for the supervisor to accept the difference before it can be paid.</p>}
        </div>
      )}
      {bill.payments.length > 0 && (
        <div className="mt-3 text-sm">
          <div className="label">Payments</div>
          {bill.payments.map((p) => (
            <div key={p.id} className="flex justify-between border-t border-slate-100 py-1.5">
              {seePayments ? (
                <Link to={`/purchase/payments?pay=${p.id}`} className="font-mono text-brand-700 hover:underline">
                  {docNoText(p.voucherNo)}
                </Link>
              ) : (
                <span className="font-mono">{docNoText(p.voucherNo)}</span>
              )}
              <span className="tabular-nums">
                {p.status === 'REVERSED' && (
                  <Badge tone="rose" className="mr-2">
                    Reversed
                  </Badge>
                )}
                {formatINR(p.amount)} · {formatInstant(p.createdAt)}
              </span>
            </div>
          ))}
        </div>
      )}
      {/* 0.2.0 part 5-20b: the bill's trail (the 3-way check, purchase reports or payments); amounts "[amount hidden]" without the bill's rates */}
      <HistoryPanel of={{ kind: 'bill', id: bill.id }} className="mt-4 rounded-xl border border-slate-200 p-4" />
    </Modal>
  );
}

interface LineRow {
  /** Null on a saved bill brought in from Tally: it has no order. */
  poLineId: string | null;
  name: string;
  precision: number;
  /** S3 A6: a saved line's cost rule and its reason (null before 0.1.0); absent on the entry form's preview. */
  costRule?: CostRule | null;
  costRuleReason?: string | null;
  qty: number;
  /** Null for a payer who may not see the rates: shown as a dash. */
  rate: number | null;
  gstRate: number;
  lineTotal: number | null;
  expectedQty: number;
  expectedRate: number | null;
  expectedGstRate: number;
}

/** An amount, or a dash where the answer left it out (a payer without the rate permissions). */
const amountOrDash = (n: number | null) => (n == null ? '—' : formatINR(n));
/** The same for a rate per unit. */
const rateOrDash = (n: number | null) => (n == null ? '—' : formatRate(n));

/** A saved line's cost rule in words (S3 A6), and the reason when it is not the average; nothing before 0.1.0. */
function RuleNote({ rule, reason }: { rule: CostRule | null; reason: string | null }) {
  const words = savedRuleWords(rule, reason);
  return words ? <div className="mt-0.5 break-words text-[11px] text-slate-600">{words}</div> : null;
}

function BillLinesTable({ lines }: { lines: LineRow[] }) {
  const cell = (billed: string, expected: string, off: boolean) => (
    <TD numeric className={cx(off && 'bg-amber-50 font-semibold text-amber-800')}>
      {billed}
      {off && <div className="text-[11px] font-normal text-slate-600">expected {expected}</div>}
    </TD>
  );
  return (
    <TableScroll label="Bill lines">
      <Table density="compact" className="min-w-[640px] tabular-nums">
        <THead>
          <TH>Item</TH>
          <TH numeric>Qty billed</TH>
          <TH numeric>Rate</TH>
          <TH numeric>GST</TH>
          <TH numeric>Line total</TH>
        </THead>
        <TBody>
          {lines.map((l, i) => (
            <TR key={l.poLineId ?? `line-${i}`}>
              <TD className="min-w-[12rem]">
                <div className="font-medium text-slate-900">{l.name}</div>
                <RuleNote rule={l.costRule ?? null} reason={l.costRuleReason ?? null} />
              </TD>
              {cell(formatQty(l.qty, l.precision), formatQty(l.expectedQty, l.precision), diff(l.qty, l.expectedQty))}
              {cell(rateOrDash(l.rate), rateOrDash(l.expectedRate), l.rate != null && l.expectedRate != null && !sameRate(l.rate, l.expectedRate))}
              {cell(`${l.gstRate}%`, `${l.expectedGstRate}%`, l.gstRate !== l.expectedGstRate)}
              <TD numeric>{amountOrDash(l.lineTotal)}</TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </TableScroll>
  );
}

/** How long the 3-way check waits after the last figure typed before it asks the server again. */
const PREVIEW_PAUSE_MS = 400;

/** Enter a supplier bill: choose the receiving notes, key in the billed lines, see the 3-way check live. */
function EnterBillModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const actor = useActor();
  const [supplierId, setSupplierId] = useState('');
  const [supplierLabel, setSupplierLabel] = useState('');
  // The supplier picker searches the server (name, code or GSTIN), one page of matches per pause in typing
  const [supplierText, setSupplierText] = useState('');
  const suppliers = useSupplierSearch(supplierText, open, true);
  const supplierOptions = useMemo(() => suppliers.rows.map(supplierPick), [suppliers.rows]);
  const [grnIds, setGrnIds] = useState<string[]>([]);
  const [lines, setLines] = useState<Record<string, { qty: string; rate: string; gstRate: number }>>({});
  const [head, setHead] = useState({ no: '', date: businessToday(), total: '', note: '' });
  // S3 A6: the cost rule chosen for each line the preview asks it of (AVERAGE until changed)
  const [costChoices, setCostChoices] = useState<CostChoices>({});
  const { data: unbilled = [], isLoading: unbilledLoading, error: unbilledError, refetch: refetchUnbilled } = useUnbilledGrns(supplierId);
  const { data: expected = NO_LINES, error: expectedError, refetch: refetchExpected } = useExpectedBillLines(supplierId, grnIds);
  // The expected lines' items named by id (0.2.0 B2: no item directory)
  const lookups = useLookupsFor({ items: expected.map((e) => e.itemId) }, ['items']);
  // The billed lines start again only when the expected set itself changes: a refresh of the shared lookups gives the same
  // set a new object, and must not wipe the figures typed
  const expectedKey = expectedLinesKey(expected);
  const expectedRef = useRef(expected);
  expectedRef.current = expected;
  useEffect(() => {
    setLines(linesFromExpected(expectedRef.current));
    setCostChoices({});
  }, [expectedKey]);
  useEffect(() => {
    if (!open) {
      setSupplierId('');
      setSupplierLabel('');
      setGrnIds([]);
      setHead({ no: '', date: businessToday(), total: '', note: '' });
      setCostChoices({});
    }
  }, [open]);

  const billLines = useMemo(
    () => expected.map((e) => ({ poLineId: e.poLineId, qty: Number(lines[e.poLineId]?.qty) || 0, rate: Number(lines[e.poLineId]?.rate) || 0, gstRate: lines[e.poLineId]?.gstRate ?? e.expectedGstRate })),
    [expected, lines],
  );
  // A rate with too many decimals is said under its box and goes nowhere, not even to the check
  const rateRefused = expected.some((e) => purchaseRateProblem(lines[e.poLineId]?.rate ?? ''));
  const supplierTotal = head.total === '' ? undefined : Number(head.total);
  // What the 3-way check needs: the bill number and the note change nothing in it, so typing them asks nothing; the
  // figures wait for a pause in typing before the check is asked again
  const previewBody = useMemo<BillBody>(
    () => ({ supplierId, supplierBillNo: '—', billDate: head.date, grnIds, lines: billLines, supplierTotal }),
    [supplierId, head.date, grnIds, billLines, supplierTotal],
  );
  const settledPreview = useDebouncedValue(previewBody, PREVIEW_PAUSE_MS);
  const checking = settledPreview !== previewBody;
  const { data: check, error: checkError } = useBillPreview(expected.length > 0 && !rateRefused ? settledPreview : null);
  const purchase = usePurchaseActions();
  // The lines the preview marks needsCostRule: each sends its rule (and reason); the rest send nothing more
  const questions = check?.costQuestions ?? NO_QUESTIONS;
  const rulesReady = costRulesReady(questions, costChoices);
  const enter = useAction(
    () => purchase.enterBill({ ...previewBody, lines: withCostRules(previewBody.lines, questions, costChoices), supplierBillNo: head.no, note: head.note }, actor.id),
    costRuleRefusal,
  );
  /** An item's name: from the expected lines the service sent (they carry it), else the catalogue. */
  const itemLabel = (itemId: string) => expected.find((e) => e.itemId === itemId)?.itemName ?? lookups.items?.get(itemId)?.name ?? 'an item';
  const grnsWaiting = !!supplierId && grnIds.length > 0 && expected.length === 0;
  const ready = !!head.no.trim() && !!check && !checkError && !expectedError && !checking && !rateRefused && rulesReady;
  // D2-50: the review opens only when the bill is ready (the button's own checks); the bill goes to Tally as a Purchase
  // voucher. Procurement takes no request key here: a second entry of the same supplier bill number is refused (DUPLICATE_DOC)
  const enterNow = async () => {
    if (!ready || !check) return;
    await confirmFinal({
      ...billEntryReview({
        supplierName: supplierLabel || 'the supplier',
        supplierBillNo: head.no.trim(),
        billDate: head.date,
        check,
        grnNos: unbilled.filter((g) => grnIds.includes(g.id)).map((g) => g.grnNo),
        lines: expected.map((e) => ({ name: itemLabel(e.itemId), qty: Number(lines[e.poLineId]?.qty) || 0, rate: Number(lines[e.poLineId]?.rate) || 0, gstRate: lines[e.poLineId]?.gstRate ?? e.expectedGstRate, precision: lookups.items?.get(e.itemId)?.uomPrecision })),
      }),
      send: () =>
        enter.mutateAsync(undefined, {
          onSuccess: (b) => {
            toast[b.status === 'AWAITING_ACCEPTANCE' ? 'warning' : 'success'](
              `${numberOr(b.billRef, 'Bill')} entered${b.status === 'AWAITING_ACCEPTANCE' ? ' — differences wait for the supervisor' : b.status === 'NOTED' ? ' with your note on the differences' : ': matches the PO and receipts'}.`,
            );
            onClose();
          },
        }),
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title="Enter supplier bill"
      subtitle="Quantities and rates start from the receiving notes and the PO; change them to what the supplier billed."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button
            disabled={!ready}
            busy={enter.isPending}
            busyLabel="Entering…"
            onClick={() => void enterNow()}
          >
            <FileCheck2 className="h-4 w-4" /> Enter bill
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-4">
        {/* A <div> with label-for, not a wrapping <label>: a click in the open list would reach the label and reopen it */}
        <div className="sm:col-span-2">
          <label htmlFor="bill-supplier" className="label">
            Supplier
          </label>
          <SearchSelect
            id="bill-supplier"
            placeholder="Choose a supplier…"
            value={supplierId}
            selectedLabel={supplierLabel || undefined}
            onSearch={setSupplierText}
            loading={suppliers.loading}
            more={moreMatches(suppliers.rows.length, suppliers.total, suppliers.capped)}
            onChange={(v) => {
              if (v === supplierId) return; // the same supplier again keeps the ticked receiving notes
              setSupplierId(v);
              setSupplierLabel(supplierOptions.find((o) => o.value === v)?.label ?? '');
              setGrnIds([]);
            }}
            options={supplierOptions}
          />
          {suppliers.error && <span className="mt-1 block text-xs text-rose-700">Could not search the suppliers. {suppliers.error.message}<ErrorRef error={suppliers.error} /></span>}
        </div>
        <label>
          <span className="label">Supplier bill no.</span>
          <input className="input" value={head.no} maxLength={100} onChange={(e) => setHead({ ...head, no: e.target.value })} placeholder="KCC/26-27/0918" />
        </label>
        <div>
          <label htmlFor="bill-date" className="label">
            Bill date
          </label>
          <DateField id="bill-date" value={head.date} max={businessToday()} onChange={(date) => setHead({ ...head, date })} />
        </div>
      </div>
      {supplierId && (
        <div className="mt-4">
          <div className="label">Receiving notes on this bill</div>
          {unbilledError ? (
            <LoadFailed error={unbilledError} onRetry={refetchUnbilled} what="the supplier's receiving notes" />
          ) : unbilledLoading ? (
            <p className="text-sm text-slate-600">Reading the supplier's receiving notes…</p>
          ) : unbilled.length === 0 ? (
            <p className="text-sm text-slate-600">No inspected, unbilled receiving notes for this supplier.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {unbilled.map((g) => (
                <label key={g.id} className={cx('flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm', grnIds.includes(g.id) ? 'border-brand-400 bg-brand-50' : 'border-slate-200')}>
                  <input type="checkbox" checked={grnIds.includes(g.id)} onChange={(e) => setGrnIds((xs) => (e.target.checked ? [...xs, g.id] : xs.filter((x) => x !== g.id)))} />
                  <span>
                    <span className="font-mono font-semibold">{g.grnNo}</span>
                    <span className="block text-xs text-slate-600">
                      {g.poNo} · {g.supplierDocNo}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          )}
        </div>
      )}
      {/* The expected lines could not be read: said here, never a "loading" that waits for ever */}
      {expectedError && (
        <div className="mt-4">
          <LoadFailed error={expectedError} onRetry={refetchExpected} what="what the receiving notes let the supplier bill" />
        </div>
      )}
      {expected.length > 0 && (
        <>
          <TableScroll label="Expected lines" className="mt-4">
            <Table density="compact" className="min-w-[600px] tabular-nums">
              <THead>
                <TH>Item</TH>
                <TH numeric>Accepted × PO rate</TH>
                <TH numeric className="w-28">
                  Qty billed
                </TH>
                <TH numeric className="w-28">
                  Rate billed
                </TH>
                <TH numeric className="w-24">
                  GST
                </TH>
              </THead>
              <TBody>
                {expected.map((e) => {
                  // The catalogue needs inventory:stock_read or order:create, which a procurement role may not hold: the
                  // service's own name for the line stands in, and the quantity keeps its decimals
                  const known = lookups.items?.get(e.itemId);
                  const it = { name: known?.name ?? e.itemName, uomPrecision: known?.uomPrecision ?? (Number.isInteger(e.expectedQty) ? 0 : 3) };
                  const l = lines[e.poLineId] ?? { qty: '', rate: '', gstRate: e.expectedGstRate };
                  const set = (p: Partial<typeof l>) => setLines((xs) => ({ ...xs, [e.poLineId]: { ...l, ...p } }));
                  return (
                    <TR key={e.poLineId}>
                      <TD>
                        <div className="font-medium text-slate-900">{it.name}</div>
                        <div className="text-xs text-slate-600">{e.poNo}</div>
                      </TD>
                      <TD numeric className="text-slate-600">
                        {formatQty(e.expectedQty, it.uomPrecision)} × {formatRate(e.expectedRate)} · {e.expectedGstRate}%
                      </TD>
                      <TD>
                        <NumberInput min={0} className={cx('text-right', diff(Number(l.qty), e.expectedQty) && 'border-amber-400 bg-amber-50')} value={l.qty} onChange={(x) => set({ qty: x.target.value })} aria-label={`${it.name} quantity billed`} />
                      </TD>
                      <TD>
                        <NumberInput min={0} step={PURCHASE_RATE_STEP} className={cx('text-right', !sameRate(Number(l.rate), e.expectedRate) && 'border-amber-400 bg-amber-50')} value={l.rate} onChange={(x) => set({ rate: x.target.value })} aria-label={`${it.name} rate billed`} />
                        {purchaseRateProblem(l.rate) && <span className="mt-1 block text-xs text-rose-700">{purchaseRateProblem(l.rate)}</span>}
                      </TD>
                      <TD>
                        <Select
                          ariaLabel={`${it.name} GST billed`}
                          className={cx('text-right', l.gstRate !== e.expectedGstRate && 'border-amber-400 bg-amber-50')}
                          value={String(l.gstRate)}
                          onChange={(v) => set({ gstRate: Number(v) })}
                          options={GST_RATE_CHOICES}
                        />
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          </TableScroll>
          <CostRuleQuestions
            questions={questions}
            nameOf={(poLineId) => expected.find((e) => e.poLineId === poLineId)?.itemName ?? 'This line'}
            choices={costChoices}
            onChange={(poLineId, c) => setCostChoices((xs) => ({ ...xs, [poLineId]: c }))}
            dim={checking}
          />
          <div className="mt-4 grid gap-4 md:grid-cols-[1fr_300px]">
            <div className="space-y-3">
              {checkError ? (
                <ErrorBox error={checkError}>{costRuleRefusal(checkError) ?? undefined}</ErrorBox>
              ) : check && check.flags.length > 0 ? (
                <div className={cx('rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 transition-opacity', checking && 'opacity-60')}>
                  <div className="flex items-center gap-2 font-semibold">
                    <AlertTriangle className="h-4 w-4" /> 3-way check: {countOf(check.flags.length, 'difference')}, {formatINR(check.total - check.expectedTotal)} vs PO × accepted
                  </div>
                  <ul className="mt-1 list-disc pl-5 text-xs">
                    {check.flagTexts?.map((t) => <li key={t}>{t}</li>)}
                    {!check.flagTexts && check.flags.map((f, i) => (
                      <li key={i}>
                        {f.kind === 'TOTAL' ? 'Bill total' : `${{ QTY: 'Quantity', RATE: 'Rate', TAX: 'GST rate' }[f.kind]} · ${itemLabel(f.itemId ?? '')}`}: expected {f.kind === 'TAX' ? `${f.expected}%` : f.kind === 'QTY' ? f.expected : (f.kind === 'RATE' ? formatRate : formatINR)(f.expected)}, billed{' '}
                        {f.kind === 'TAX' ? `${f.billed}%` : f.kind === 'QTY' ? f.billed : (f.kind === 'RATE' ? formatRate : formatINR)(f.billed)} ({f.amount >= 0 ? '+' : '−'}
                        {formatINR(Math.abs(f.amount))})
                      </li>
                    ))}
                  </ul>
                  <label className="mt-2 block">
                    <span className="label text-amber-800">Your note on the differences (or leave it for the supervisor to accept)</span>
                    <TextArea minRows={2} value={head.note} onChange={(e) => setHead({ ...head, note: e.target.value })} placeholder="Price rise agreed by phone; debit note requested for 6 damaged packs" />
                  </label>
                </div>
              ) : check ? (
                <p className={cx('flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 transition-opacity', checking && 'opacity-60')}>
                  <CheckCircle2 className="h-4 w-4" /> Matches the PO rates and the accepted quantities.
                </p>
              ) : null}
              <label className="block w-60">
                <span className="label">Total on the supplier's bill (optional)</span>
                <NumberInput min={0} step="0.01" className="text-right" value={head.total} onChange={(e) => setHead({ ...head, total: e.target.value })} placeholder={check ? String(check.total) : ''} />
              </label>
            </div>
            {check && (
              <div className={cx('rounded-xl bg-slate-50 p-4 ring-1 ring-inset ring-slate-200 transition-opacity', checking && 'opacity-60')}>
                <DocumentTotals
                  className="w-full"
                  taxable={check.subtotal}
                  cgst={check.cgstAmount}
                  sgst={check.sgstAmount}
                  igst={check.igstAmount}
                  interState={check.isInterState}
                  roundOff={check.roundOff}
                  showRoundOff
                  grandTotal={check.total}
                  totalLabel="Bill total"
                  extra={<TotalRow label="PO × accepted" value={formatINR(check.expectedTotal)} />}
                />
              </div>
            )}
          </div>
        </>
      )}
      {grnsWaiting && !expectedError && <Badge tone="amber">Loading the receiving notes…</Badge>}
    </Modal>
  );
}
