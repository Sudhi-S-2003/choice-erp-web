// Screen A.1: Credit Limit Breach Approval Queue (frontend-ui-spec.md §4.9)
// The queue is read a page at a time from the server (ten cards a page by default), oldest first, filtered by customer and
// request day: each card reads its order, its customer (by id, for the credit terms) and the customer's credit. Every hold
// gets a card: one whose customer cannot be read says so in the card. A decided order leaves the queue and the page stays on
// the last one there is.
// Approve opens ApproveCreditDialog (release 0.1.0, S2): this bill only, or also the supervisor's allowance for the customer.
import { MessageSquareQuote, ShieldCheck, Undo2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { countOf, shortName } from '../../lib/format';
import { LoadFailed } from '../../components/messages';
import { Pagination } from '../../components/Pagination';
import { Avatar, Button, Disclosure, EmptyState, PageHeader, PriorityBadge, TextArea, cx } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import type { CreditHoldRow } from '../../api/adminViews';
import { useAction, useCreditCheck, useCreditOverridePage, useCustomer, useCustomerPicker, useOrder } from '../../hooks/useApi';
import { id, range, useListFilters } from '../../hooks/useListFilters';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { SearchedSelect } from '../../components/MasterPicker';
import type { SelectOption } from '../../components/SearchSelect';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { isRangeSet } from '../../components/DateRangeField';
import { usePageState, useStayOnLastPage } from '../../hooks/usePager';
import { formatINR } from '../../lib/format';
import { businessToday, formatInstant } from '../../lib/time';
import { useAdminActions } from '../../hooks/useAdminActions';
import { confirmFinal } from '../../store/confirm';
import { toast } from '../../store/toast';
import { CreditPanel } from '../billing/shared';
import { ApproveCreditDialog, holdDecisionReview } from './ApproveCreditDialog';

const NO_HOLDS: CreditHoldRow[] = [];
/** Cards a page: each one reads its order and a credit check, so fewer than a register's rows. */
export const CARD_PAGE_SIZES = [10, 25, 50] as const;

const bone = 'block animate-pulse rounded bg-slate-200/80 motion-reduce:animate-none';

/** The shape of a decision card (credit or price hold) while its order is on the way. */
export function DecisionCardSkeleton({ orderNo }: { orderNo?: string }) {
  return (
    <section className="card overflow-hidden" role="status" aria-busy="true">
      <span className="sr-only">{orderNo ? `Loading ${orderNo}…` : 'Loading…'}</span>
      <header aria-hidden className="flex items-start justify-between gap-3 border-b border-slate-100 bg-gradient-to-r from-rose-50/80 to-white px-5 py-4">
        <div className="min-w-0 flex-1 space-y-2">
          {orderNo ? <span className="font-mono font-semibold">{orderNo}</span> : <span className={cx(bone, 'h-4 w-28')} />}
          <span className={cx(bone, 'h-5 w-48 max-w-full')} />
          <span className={cx(bone, 'h-3 w-40 max-w-full')} />
        </div>
        <div className="flex flex-col items-end gap-2">
          <span className={cx(bone, 'h-2.5 w-16')} />
          <span className={cx(bone, 'h-7 w-24')} />
        </div>
      </header>
      <div aria-hidden className="space-y-4 p-5">
        <span className={cx(bone, 'h-24 w-full rounded-xl')} />
        <span className={cx(bone, 'h-3 w-28')} />
        <span className={cx(bone, 'h-16 w-full rounded-xl')} />
        <div className="flex justify-end gap-2">
          <span className={cx(bone, 'h-9 w-36 rounded-xl')} />
          <span className={cx(bone, 'h-9 w-44 rounded-xl')} />
        </div>
      </div>
    </section>
  );
}

export function DecisionGridSkeleton({ count = 2 }: { count?: number }) {
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      {Array.from({ length: count }, (_, i) => (
        <DecisionCardSkeleton key={i} />
      ))}
    </div>
  );
}

/** One customer, searched on the server as you type, or every customer: the credit holds' filter. */
function CustomerFilter({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const [text, setText] = useState<string | null>(null);
  const found = useCustomerPicker(text ?? '', text !== null);
  const options = useMemo<SelectOption[]>(() => (found.data?.rows ?? []).map((c) => ({ value: c.id, label: c.name, hint: [c.code, c.area].filter(Boolean).join(' · ') || undefined })), [found.data]);
  // The chosen customer's name when the last search does not hold it (a view restored from the address)
  const { data: chosen } = useCustomer(value || null);
  return (
    <SearchedSelect
      ariaLabel="Customer"
      value={value}
      onChange={onChange}
      found={{ options, total: found.data?.total, capped: found.data?.capped, loading: found.isFetching }}
      onSearch={setText}
      none="Every customer"
      name={chosen?.name}
      className="min-w-[12rem] max-w-[18rem] [@media(pointer:coarse)]:min-h-[48px]"
    />
  );
}

// The holds a page at a time from the server, oldest first, with its customer and request days in the address (29 Nov 2026:
// up to 500 were read at once and paged here). A decided order leaves the queue and the page stays on the last one there is.
export default function CreditOverrides() {
  const f = useListFilters({ customer: id('customer'), requested: range('requestedFrom', 'requestedTo') });
  const { customer, requested } = f.values;
  const filtered = !!customer || isRangeSet(requested);
  const pages = usePageState(`${customer}|${requested.from}~${requested.to}`, CARD_PAGE_SIZES[0]);
  const { data, isLoading, isFetching, isPlaceholderData, error, refetch } = useCreditOverridePage({ page: pages.page, limit: pages.pageSize, customerId: customer, from: requested.from, to: requested.to });
  const holds = data?.rows ?? NO_HOLDS;
  const total = data?.total ?? 0;
  useStayOnLastPage(pages, total, !!data && !isPlaceholderData && holds.length === 0);
  return (
    <div>
      <PageHeader
        eyebrow="Supervisor"
        title="Credit approvals"
        subtitle="Credit orders blocked by the limit or by bills overdue past the grace period. Stock stays reserved while you decide."
      />
      {(total > 0 || filtered) && (
        <SearchFilterBar
          className="mb-4"
          dates={[{ id: 'requested', label: 'Requested', placeholder: 'Requested any day', value: requested, onChange: (r) => f.set('requested', r), max: businessToday() }]}
          // The customer is searched on the server, so it sits in the bar's actions slot, on every width
          actions={<CustomerFilter value={customer} onChange={(v) => f.set('customer', v)} />}
          count={{ total: isLoading ? null : total, capped: data?.capped, noun: ['credit hold', 'credit holds'] }}
          onClear={f.clear}
          keysName="Credit approvals"
        />
      )}
      {isLoading ? (
        <DecisionGridSkeleton />
      ) : error && !data ? (
        <LoadFailed error={error} onRetry={refetch} what="the orders on credit hold" />
      ) : holds.length === 0 ? (
        filtered ? (
          <FilteredEmpty filtered noun="credit holds" onClear={f.clear} empty={{ title: 'No orders on credit hold' }} />
        ) : (
          <EmptyState
            icon={ShieldCheck}
            title="No orders on credit hold"
            description="Nothing needs your sign-off. Credit orders that go past a customer's limit, or whose bills are overdue past the grace period, wait here until you approve or reject them."
          />
        )
      ) : (
        <div className="relative">
          <div className="grid gap-5 xl:grid-cols-2">
            {holds.map((h) => (
              <HoldCard key={h.orderId} hold={h} />
            ))}
          </div>
          <Pagination
            page={pages.page}
            pageSize={pages.pageSize}
            total={total}
            more={data?.capped}
            onPageChange={pages.setPage}
            onPageSizeChange={pages.setPageSize}
            loading={isFetching && !isLoading}
            pageSizeOptions={CARD_PAGE_SIZES}
            noun="credit holds"
          />
        </div>
      )}
    </div>
  );
}

function HoldCard({ hold }: { hold: CreditHoldRow }) {
  const admin = useAdminActions();
  const actor = useActor();

  // The order whole, for its lines and the request; the queue row only names it
  const orderQuery = useOrder(hold.orderId);
  const order = orderQuery.data;
  // The customer by id, for the credit terms on the panel (never the whole directory)
  const customerQuery = useCustomer(hold.customerId);
  const customer = customerQuery.data;
  // Not asked at all: the role cannot read customers (GET /customers/:id), so the card says so instead of waiting
  const customerClosed = customerQuery.isPending && customerQuery.fetchStatus === 'idle';
  // The customer's credit as receivables checks it now, with this order added
  const creditQuery = useCreditCheck(hold.customerId, hold.orderAmount, true);
  const [note, setNote] = useState('');
  // Approve opens the dialog: this bill only, or with the supervisor's allowance for the customer (0.1.0, S2)
  const [approving, setApproving] = useState(false);
  const reject = useAction(() => admin.rejectCredit(hold.orderId, note, actor.id));
  const credit = creditQuery.data ?? null;
  const failed = orderQuery.error ?? creditQuery.error;
  if (failed && (!order || !credit)) {
    return (
      <section className="card space-y-2 p-5 text-sm">
        <div className="font-mono font-semibold text-slate-900">{hold.orderNo}</div>
        <div className="font-medium text-slate-900">{hold.customerName}</div>
        <LoadFailed
          error={failed}
          onRetry={() => Promise.all([orderQuery.refetch(), creditQuery.refetch()])}
          what={orderQuery.error ? 'this order' : "this customer's credit"}
        />
      </section>
    );
  }
  if (!order || !credit) return <DecisionCardSkeleton orderNo={hold.orderNo} />;

  return (
    <section className="card overflow-hidden">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 bg-gradient-to-r from-rose-50/80 to-white px-5 py-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono font-semibold">{order.orderNo}</span>
            <PriorityBadge priority={order.priority} />
          </div>
          <div className="text-lg font-semibold tracking-tight text-slate-900">{customer?.name ?? hold.customerName}</div>
          <div className="text-xs text-slate-600">
            {countOf(order.items.length, 'line')} · {order.deliveryRequired ? 'route delivery' : 'counter pickup'} · {formatInstant(order.updatedAt)}
          </div>
        </div>
        <div className="text-right">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-600">Order value</div>
          <div className="font-display text-2xl font-semibold tracking-tight tabular-nums">{formatINR(order.grandTotal)}</div>
        </div>
      </header>

      <div className="space-y-4 p-5">
        {customer ? (
          <CreditPanel customer={customer} credit={credit} compact />
        ) : customerQuery.error ? (
          <LoadFailed error={customerQuery.error} onRetry={customerQuery.refetch} what={`${hold.customerName}'s credit terms`} />
        ) : customerClosed ? (
          <p className="rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-600 ring-1 ring-slate-200/70">
            {hold.customerName}'s customer record is not open to your role, so the credit position is not shown. The reasons for the hold are on the order.
          </p>
        ) : (
          <span role="status" className={cx(bone, 'h-24 w-full rounded-xl')}>
            <span className="sr-only">Loading {hold.customerName}'s credit terms…</span>
          </span>
        )}

        {order.creditRequestNote && (
          <div className="flex items-start gap-3 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/70">
            {order.billingAgent && <Avatar name={shortName(order.billingAgent.fullName)} className="h-7 w-7 text-[11px]" />}
            <div className="text-sm">
              <div className="flex items-center gap-1 text-xs font-semibold text-slate-600">
                <MessageSquareQuote className="h-3.5 w-3.5" /> {order.billingAgent ? shortName(order.billingAgent.fullName) : 'Billing'} asks
              </div>
              <div className="text-slate-800">“{order.creditRequestNote}”</div>
            </div>
          </div>
        )}

        <Disclosure summary="Order lines" className="text-xs text-slate-600" summaryClassName="font-semibold text-slate-600" panelClassName="pt-1">
          <ul className="space-y-0.5">
            {order.items.map((l) => (
              <li key={l.id} className="flex justify-between">
                <span>
                  {l.requestedQty} {l.item.primaryUom} × {l.item.name}
                </span>
                <span className="tabular-nums">{formatINR(l.lineTotal)}</span>
              </li>
            ))}
          </ul>
        </Disclosure>

        <label className="block">
          <span className="label">Decision note (logged)</span>
          <TextArea minRows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Approved by MD - long-standing key institutional account" />
        </label>
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            variant="secondary"
            offline="pause"
            disabled={!note.trim() || approving}
            busy={reject.isPending}
            busyLabel="Rejecting…"
            onClick={() =>
              void confirmFinal({
                ...holdDecisionReview({ hold: 'credit', decision: 'reject', orderNo: order.orderNo, customer: customer?.name ?? hold.customerName, amount: order.grandTotal, note }),
                send: () => reject.mutateAsync(undefined, { onSuccess: () => toast.info(`${order.orderNo} returned to billing as a draft; stock released.`) }),
              })
            }
          >
            <Undo2 className="h-4 w-4" /> Reject / request advance<span className="sr-only"> for {order.orderNo}</span>
          </Button>
          <Button variant="success" offline="pause" disabled={!note.trim() || reject.isPending} onClick={() => setApproving(true)} aria-haspopup="dialog">
            <ShieldCheck className="h-4 w-4" /> Approve credit…<span className="sr-only"> for {order.orderNo}</span>
          </Button>
        </div>
      </div>
      {approving && (
        <ApproveCreditDialog
          orderId={hold.orderId}
          orderNo={order.orderNo}
          customerId={hold.customerId}
          customerName={customer?.name ?? hold.customerName}
          orderAmount={order.grandTotal}
          creditFacility={credit.limit > 0}
          note={note}
          onClose={() => setApproving(false)}
          onApproved={(r) => {
            setApproving(false);
            toast.success(
              `${order.orderNo} approved and released to the godown queue.${r.creditAllowance ? ` ${customer?.name ?? hold.customerName} now has an allowance: ${r.creditAllowance.label}.` : ''}`,
            );
          }}
        />
      )}
    </section>
  );
}
