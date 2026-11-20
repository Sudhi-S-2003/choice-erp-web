// Receipts: auto-generated for every non-credit settlement (blueprint Module D) and for
// collections against old bills (Module H). Accepts ?from=YYYY-MM-DD&context= drill-downs.
import { ReceiptText, X } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { shortName } from '../../lib/format';
import { Badge, EmptyState, KpiTile, PageHeader, ResultsRegion, Table, TBody, TD, TH, THead, TR } from '../../components/ui';
import { TableScroll } from '../../components/TableScroll';
import { PageLoadingIndicator, SkeletonMetricGrid, SkeletonTable } from '../../components/LoadingStates';
import { Pagination } from '../../components/Pagination';
import { useReceiptPage } from '../../hooks/usePagedLists';
import { usePageState } from '../../hooks/usePager';
import { useBillingActions } from '../../hooks/useBillingActions';
import { round2 } from '../../lib/calc';
import { formatDate, formatDateTime, formatINR } from '../../lib/format';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { LoadFailed } from '../../components/messages';
import { useActor } from '../../hooks/useActor';
import { toast } from '../../store/toast';
import type { OrderView, ReceiptView } from '../../domain/views';
import type { Receipt, TenderMode } from '../../types';
import { CollectionReceiptModal, InvoiceModal, tenderLabel } from './shared';
import { TallyChip } from '../../components/TallyChip';
import { RECEIPT_COLUMNS } from './columns';

const CONTEXT_LABEL: Record<Receipt['context'], string> = { COUNTER: 'at counter', DELIVERY: 'on delivery', COLLECTION: 'old-bill collection' };

export default function Receipts() {
  const billing = useBillingActions();
  const [params, setParams] = useSearchParams();
  const from = params.get('from');
  const context = params.get('context') as Receipt['context'] | null;
  // One page at a time from the server, with the drill-down's day and context as its own filters
  const pages = usePageState(`${from ?? ''}|${context ?? ''}`);
  const { data, isLoading, isFetching, error, refetch } = useReceiptPage({ page: pages.page, limit: pages.pageSize, context, from });
  const receipts = data?.rows ?? [];
  const count = data?.total ?? 0;
  const refreshing = isFetching && !isLoading;
  const [order, setOrder] = useState<OrderView | null>(null);
  const [collection, setCollection] = useState<ReceiptView | null>(null);
  // A sale's receipt opens with its invoice (GET /orders/:id), for those who may read orders; a collection opens on its own
  const readsOrders = useActor().can(DESK_ACCESS.ordersView);
  const opens = (r: ReceiptView) => !r.orderId || readsOrders;
  const [opening, setOpening] = useState<string | null>(null);
  const openReceipt = async (r: ReceiptView) => {
    if (!r.orderId) return setCollection(r);
    setOpening(r.id);
    try {
      setOrder(await billing.order(r.orderId));
    } catch (e) {
      toast.error(`Could not open the invoice for ${r.receiptNo}.${e instanceof Error ? ` ${e.message}` : ''}`);
    } finally {
      setOpening(null);
    }
  };
  const totals = receipts.reduce(
    (acc, r) => {
      for (const c of r.components) acc[c.mode] = round2((acc[c.mode] ?? 0) + c.amount);
      return acc;
    },
    {} as Partial<Record<TenderMode, number>>,
  );
  const grand = round2(receipts.reduce((s, r) => s + r.total, 0));

  return (
    <div>
      <PageHeader eyebrow="Billing" title="Receipts" subtitle="Created automatically for every cash, UPI, card, bank or cheque settlement — at the counter, by the driver, or against old bills." />
      {(from || context) && (
        <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-slate-500">Showing</span>
          {from && <Badge tone="indigo">from {formatDate(from)}</Badge>}
          {context && <Badge tone="indigo">{CONTEXT_LABEL[context]}</Badge>}
          <button type="button" onClick={() => setParams({})} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700">
            <X className="h-3.5 w-3.5" /> Clear filter
          </button>
        </div>
      )}
      {!data && error ? (
        <LoadFailed error={error} onRetry={refetch} what="the receipts" />
      ) : isLoading ? (
        <SkeletonMetricGrid className="mb-5" />
      ) : (
      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile icon={<ReceiptText className="h-5 w-5" />} label="Receipts" value={count.toLocaleString('en-IN')} sub={count > receipts.length ? `${formatINR(grand)} on this page` : `${formatINR(grand)} collected`} />
        {(['CASH', 'UPI', 'CARD'] as TenderMode[]).map((m) => (
          <KpiTile key={m} icon={<span className="text-sm font-bold">{m[0]}</span>} accent={m === 'CASH' ? 'emerald' : m === 'UPI' ? 'violet' : 'teal'} label={tenderLabel(m)} value={formatINR(totals[m] ?? 0)} sub={count > receipts.length ? 'On this page' : undefined} />
        ))}
      </div>
      )}
      {/* The receipts keep their place under the filter, whatever it brings */}
      <ResultsRegion aria-busy={refreshing || undefined}>
      {!data && error ? null : isLoading ? (
        <SkeletonTable columns={6} rows={10} widths={[1.5, 1.5, 2, 2, 1, 1.2]} label="Loading receipts…" />
      ) : receipts.length === 0 ? (
        <EmptyState
          icon={ReceiptText}
          title={from || context ? 'No receipts for this filter' : 'No receipts yet'}
          description={from || context ? 'Nothing was received for the day or kind chosen. Clear the filter to see every receipt.' : 'Complete a counter sale or a cash-on-delivery stop and the receipt appears here instantly.'}
          {...(from || context ? { actionLabel: 'Clear the filter', onAction: () => setParams({}) } : {})}
        />
      ) : (
        <div className="relative">
        <PageLoadingIndicator active={refreshing} />
        <TableScroll label="Receipts" stickyFirst floatingHeader className="card">
          {/* The columns keep their widths whatever the filter or the page brings; the customer takes the rest */}
          <Table className={RECEIPT_COLUMNS.min}>
            <THead tint="cash">
              <TH width={RECEIPT_COLUMNS.widths.receipt}>Receipt</TH>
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
                    <div className="whitespace-nowrap font-mono font-semibold">{r.receiptNo}</div>
                    <TallyChip kind="RECEIPT" docId={r.id} />
                    <div className="whitespace-nowrap text-xs text-slate-400">{formatDateTime(r.createdAt)}</div>
                  </TD>
                  <TD className="font-mono text-xs [overflow-wrap:anywhere]">
                    {r.order ? r.order.invoiceNo : r.allocations.map((a) => a.ref).join(', ')}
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
        <Pagination page={pages.page} pageSize={pages.pageSize} total={count} onPageChange={pages.setPage} onPageSizeChange={pages.setPageSize} noun="receipts" loading={refreshing} />
        </div>
      )}
      </ResultsRegion>
      <InvoiceModal order={order} onClose={() => setOrder(null)} />
      <CollectionReceiptModal receipt={collection} onClose={() => setCollection(null)} />
    </div>
  );
}
