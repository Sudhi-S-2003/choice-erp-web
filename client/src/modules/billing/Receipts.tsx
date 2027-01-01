// Receipts: auto-generated for every non-credit settlement (blueprint Module D) and for
// collections against old bills (Module H). Accepts ?from=YYYY-MM-DD(&to=)&context= drill-downs; the days are the shared range field.
// 27 Nov 2026: the days and the kind (?context=) sit in the one filter bar with the count and Clear filters (the kind was a
// badge row of its own). No search box: GET /receivables/receipts takes `search`, but refuses a broad one without a day
// (400 SEARCH_TOO_BROAD) and the receipt page hook does not send it yet.
import { ReceiptText } from 'lucide-react';
import { useState } from 'react';
import { shortName } from '../../lib/format';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { oneOf, range } from '../../hooks/useListFilters';
import { useServerList } from '../../hooks/useServerList';
import { Badge, KpiTile, PageHeader, ResultsRegion, Table, TBody, TD, TH, THead, TR } from '../../components/ui';
import { TableScroll } from '../../components/TableScroll';
import { PageLoadingIndicator, SkeletonMetricGrid, SkeletonTable } from '../../components/LoadingStates';
import { Pagination } from '../../components/Pagination';
import { useReceiptPage } from '../../hooks/usePagedLists';
import { useBillingActions } from '../../hooks/useBillingActions';
import { round2 } from '../../lib/calc';
import { formatINR, countText } from '../../lib/format';
import { businessToday, formatInstant } from '../../lib/time';
import { isRangeSet } from '../../components/DateRangeField';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { LoadFailed } from '../../components/messages';
import { useActor } from '../../hooks/useActor';
import { toast } from '../../store/toast';
import type { OrderView, ReceiptView } from '../../domain/views';
import type { Receipt, TenderMode } from '../../types';
import { CollectionReceiptModal, InvoiceModal, tenderLabel } from './shared';
import { TallyChip } from '../../components/TallyChip';
import { TALLY_STANDINGS, tallyFacet } from '../../components/tallyFilter';
import { TallyRequestBadge } from '../../components/TallyRequestNote';
import { RECEIPT_COLUMNS } from './columns';
import { DocNo } from '../../components/DocNo';
import { billRefText, docNoText, namedDoc } from '../../lib/docNo';

const CONTEXT_LABEL: Record<Receipt['context'], string> = { COUNTER: 'at counter', DELIVERY: 'on delivery', COLLECTION: 'old-bill collection' };
/** The kind filter's choices, as a dropdown says them. */
const CONTEXT_CHOICE: Record<Receipt['context'], string> = { COUNTER: 'At counter', DELIVERY: 'On delivery', COLLECTION: 'Old-bill collection' };
const CONTEXTS = ['COUNTER', 'DELIVERY', 'COLLECTION'] as const satisfies readonly Receipt['context'][];
/** GET /receivables/receipts sorts by the time received (receiptNo only on the whole list, and it follows the time). */
const RECEIPT_SORTS = ['createdAt'] as const;

export default function Receipts() {
  const billing = useBillingActions();
  // The days (?from=&to=, a drill-down may give only from) and the context, from the address, sent as the list's own filters.
  // 0.2.0 step 2a-2: paged by cursor (useServerList: the cursor, order and size in the address), by the time received
  const list = useServerList({ filters: { dates: range('from', 'to'), context: oneOf(CONTEXTS), tally: oneOf(TALLY_STANDINGS) }, sorts: RECEIPT_SORTS, sort: { by: 'createdAt', order: 'desc' } });
  const dates = list.values.dates;
  const dated = isRangeSet(dates);
  const context: Receipt['context'] | null = list.values.context || null;
  const tally = list.values.tally;
  const { data, isLoading, isFetching, error, refetch } = useReceiptPage({ ...list.query, context, tally: tally || undefined, from: dates.from, to: dates.to });
  const receipts = data?.rows ?? [];
  const counted = list.count(data);
  // The page holds every receipt the filters match (page 1 with no page after it): the tiles then say "collected"
  const onePage = list.page === 1 && !data?.nextCursor;
  const refreshing = isFetching && !isLoading;
  const [order, setOrder] = useState<OrderView | null>(null);
  // The sale receipt that opened the invoice dialog: it opens on that receipt's PDF
  const [orderReceipt, setOrderReceipt] = useState<string | null>(null);
  const [collection, setCollection] = useState<ReceiptView | null>(null);
  // A sale's receipt opens with its invoice (GET /orders/:id), for those who may read orders; a collection opens on its own
  const readsOrders = useActor().can(DESK_ACCESS.ordersView);
  const opens = (r: ReceiptView) => !r.orderId || readsOrders;
  const [opening, setOpening] = useState<string | null>(null);
  const openReceipt = async (r: ReceiptView) => {
    if (!r.orderId) return setCollection(r);
    setOpening(r.id);
    try {
      setOrderReceipt(r.id);
      setOrder(await billing.order(r.orderId));
      setOrderReceipt(r.id);
    } catch (e) {
      toast.error(`Could not open the invoice for ${namedDoc('receipt', r.receiptNo)}.${e instanceof Error ? ` ${e.message}` : ''}`);
    } finally {
      setOpening(null);
    }
  };
  // A reversed receipt (0.2.0 piece 13a) stays in the list with its badge, and out of what the page says was collected
  const totals = receipts.reduce(
    (acc, r) => {
      if (r.status === 'REVERSED') return acc;
      for (const c of r.components) acc[c.mode] = round2((acc[c.mode] ?? 0) + c.amount);
      return acc;
    },
    {} as Partial<Record<TenderMode, number>>,
  );
  const grand = round2(receipts.reduce((s, r) => (r.status === 'REVERSED' ? s : s + r.total), 0));

  return (
    <div>
      <PageHeader eyebrow="Billing" title="Receipts" subtitle="Created automatically for every cash, UPI, card, bank or cheque settlement — at the counter, by the driver, or against old bills." />
      <SearchFilterBar
        onClear={list.clear}
        className="mb-4"
        dates={[{ id: 'received', label: 'Received', placeholder: 'Received any day', value: dates, onChange: (r) => list.set('dates', r), max: businessToday() }]}
        filters={[
          {
            id: 'context',
            label: 'Kind',
            value: context ?? '',
            onChange: (v) => list.set('context', v as Receipt['context'] | ''),
            allLabel: 'Every kind',
            options: CONTEXTS.map((c) => ({ value: c, label: CONTEXT_CHOICE[c] })),
          },
          tallyFacet(tally, (t) => list.set('tally', t)),
        ]}
        count={{ total: isLoading ? null : counted.total, capped: counted.capped, noun: ['receipt', 'receipts'] }}
        keysName="Receipts"
      />
      {!data && error ? (
        <LoadFailed error={error} onRetry={refetch} what="the receipts" />
      ) : isLoading ? (
        <SkeletonMetricGrid className="mb-5" />
      ) : (
      <div className="mb-5 grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 sm:gap-4 xl:grid-cols-4">
        <KpiTile icon={<ReceiptText className="h-5 w-5" />} label="Receipts" value={counted.total === null ? '—' : countText(counted.total, counted.capped)} sub={onePage ? `${formatINR(grand)} collected` : `${formatINR(grand)} on this page`} />
        {(['CASH', 'UPI', 'CARD'] as TenderMode[]).map((m) => (
          <KpiTile key={m} icon={<span className="text-sm font-bold">{m[0]}</span>} accent={m === 'CASH' ? 'emerald' : m === 'UPI' ? 'violet' : 'teal'} label={tenderLabel(m)} value={formatINR(totals[m] ?? 0)} sub={onePage ? undefined : 'On this page'} />
        ))}
      </div>
      )}
      {/* The receipts keep their place under the filter, whatever it brings */}
      <ResultsRegion aria-busy={refreshing || undefined}>
      {!data && error ? null : isLoading ? (
        <SkeletonTable columns={6} rows={10} widths={[1.5, 1.5, 2, 2, 1, 1.2]} label="Loading receipts…" />
      ) : receipts.length === 0 ? (
        <FilteredEmpty
          filtered={dated || !!context || !!tally}
          noun="receipts"
          onClear={list.clear}
          hint="No receipt matches the filters chosen. Clear the filters to see every receipt."
          empty={{ icon: ReceiptText, title: 'No receipts yet', description: 'Complete a counter sale or a cash-on-delivery stop and the receipt appears here instantly.' }}
        />
      ) : (
        <div className="relative">
        <PageLoadingIndicator active={refreshing} />
        <TableScroll label="Receipts" stickyFirst floatingHeader className="card">
          {/* The columns keep their widths whatever the filter or the page brings; the customer takes the rest */}
          <Table className={RECEIPT_COLUMNS.min}>
            <THead>
              {/* The service lists by the time received (receiptNo follows it): the header turns the order, newest or oldest first */}
              <TH width={RECEIPT_COLUMNS.widths.receipt} sort={list.sortOf('createdAt')} onSort={() => list.onSort('createdAt')}>
                Receipt
              </TH>
              <TH width={RECEIPT_COLUMNS.widths.invoice}>Invoice</TH>
              <TH>Customer</TH>
              <TH width={RECEIPT_COLUMNS.widths.modes}>Modes</TH>
              <TH numeric width={RECEIPT_COLUMNS.widths.amount}>
                Amount
              </TH>
              <TH width={RECEIPT_COLUMNS.widths.by}>By</TH>
            </THead>
            <TBody>
              {receipts.map((r) => (
                // A receipt opens with its invoice for those who may read orders; a collection's opens on its own
                <TR key={r.id} aria-busy={opening === r.id || undefined} onOpen={opens(r) ? () => void openReceipt(r) : undefined} hover={opens(r)}>
                  <TD>
                    <div className="font-semibold"><DocNo no={r.receiptNo} origin={r.origin} tally={{ kind: 'RECEIPT', docId: r.id }} short /></div>
                    <TallyChip kind="RECEIPT" docId={r.id} />
                    {/* 0.2.0 piece 13a: reversed, or a reversal waiting for Tally, or refused by Tally */}
                    {(r.status === 'REVERSED' || r.tallyRequest || r.tallyRefusal) && (
                      <div className="mt-0.5 flex flex-wrap gap-1">
                        {r.status === 'REVERSED' && <Badge tone="rose">Reversed</Badge>}
                        <TallyRequestBadge doc={r} undone={r.status === 'REVERSED'} />
                      </div>
                    )}
                    <div className="whitespace-nowrap text-xs text-slate-400">{formatInstant(r.createdAt)}</div>
                  </TD>
                  <TD className="font-mono text-xs [overflow-wrap:anywhere]">
                    {r.order ? docNoText(r.order.invoiceNo) : r.allocations.map((a) => billRefText(a.ref)).join(', ')}
                    {!r.order && <div className="font-sans text-[11px] text-violet-600">old bill{r.allocations.length > 1 ? 's' : ''}</div>}
                  </TD>
                  <TD className="break-words font-medium">{r.customer.name}</TD>
                  <TD>
                    <div className="flex flex-wrap gap-1">
                      {r.components.map((c, i) => (
                        <Badge key={i} tone={c.mode === 'CASH' ? 'emerald' : c.mode === 'UPI' ? 'violet' : 'blue'}>
                          {tenderLabel(c.mode)} {formatINR(c.amount)}
                        </Badge>
                      ))}
                    </div>
                  </TD>
                  <TD numeric className="font-semibold">
                    {formatINR(r.total)}
                  </TD>
                  <TD className="break-words text-xs text-slate-500">
                    {r.user ? shortName(r.user.fullName) : '—'}
                    <div>{CONTEXT_LABEL[r.context]}</div>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </TableScroll>
        <Pagination {...list.bar(data, refreshing)} noun="receipts" />
        </div>
      )}
      </ResultsRegion>
      <InvoiceModal order={order} receiptId={orderReceipt} onClose={() => setOrder(null)} />
      <CollectionReceiptModal receipt={collection} onClose={() => setCollection(null)} />
    </div>
  );
}
