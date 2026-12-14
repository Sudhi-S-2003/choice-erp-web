// A3: orders held for price approval — a rate cut beyond the setting, a line below cost, or a discount above billing's
// limit. Like the credit hold: the supervisor approves with a note (the credit check runs next) or rejects back to Draft.
// Each line shows its cost, rate and margin: this screen is for the supervisor and the MD only. 0.1.0 (A7): a short-shelf
// hold also lists each short batch the approval accepts, with its days left against the customer's minimum and billing's
// reason (ShortShelfPanel).
import { BadgePercent, CalendarClock, MessageSquareQuote, ShieldCheck, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { SkeletonTable } from '../../components/LoadingStates';
import { LoadFailed } from '../../components/messages';
import { Pagination } from '../../components/Pagination';
import { countOf, shortName } from '../../lib/format';
import { Avatar, Badge, Button, EmptyState, PageHeader, PriorityBadge, Table, TableScroll, TBody, TD, TH, TextArea, THead, TR, cx } from '../../components/ui';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { grossMargin } from '../../api/adminViews';
import { useAction, useOrder, usePriceReview, useSettings } from '../../hooks/useApi';
import { useOrderQueuePage, useSettled } from '../../hooks/usePagedLists';
import { text, useListFilters } from '../../hooks/useListFilters';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { usePageState, useStayOnLastPage } from '../../hooks/usePager';
import { formatINR, formatQty } from '../../lib/format';
import { formatRate } from '../../lib/rate';
import { formatBusinessDate, formatInstant } from '../../lib/time';
import { useAdminActions } from '../../hooks/useAdminActions';
import { DISCOUNT_REASON_LABEL, RATE_REASON_LABEL, limitText } from '../../domain/pricing';
import { dayWords, shortShelfFromCheck, shortShelfFromOrder, shortShelfHold, type ShortShelfLine } from '../../domain/batchChoice';
import type { OrderView } from '../../domain/views';
import { confirmFinal } from '../../store/confirm';
import { toast } from '../../store/toast';
import { CARD_PAGE_SIZES, DecisionGridSkeleton } from './CreditOverrides';
import { holdDecisionReview } from './ApproveCreditDialog';
import { useLevelName } from '../../hooks/usePriceLevels';

const NO_ORDERS: OrderView[] = [];

// The orders in PRICE_HOLD, a page at a time from the server (ten cards a page by default: each reads its order and a price
// review), newest first, with the server's search on order number or customer in the address (29 Nov 2026: the queue was read
// whole, up to 1,000 orders, and paged here). A decided order leaves the queue and the page stays on the last one there is.
export default function PriceApprovals() {
  const f = useListFilters({ q: text() });
  const search = useSettled(f.values.q.trim());
  const pages = usePageState(search, CARD_PAGE_SIZES[0]);
  const { data, isLoading, isFetching, isPlaceholderData, error, refetch } = useOrderQueuePage({ page: pages.page, limit: pages.pageSize, status: 'PRICE_HOLD', search });
  const holds = data?.rows ?? NO_ORDERS;
  const total = data?.total ?? 0;
  useStayOnLastPage(pages, total, !!data && !isPlaceholderData && holds.length === 0);
  return (
    <div>
      <PageHeader
        eyebrow="Supervisor"
        title="Price approvals"
        subtitle="Orders whose rates or discount need you: a cut beyond the allowed %, a line below cost, or a discount above billing's limit. Stock stays reserved while you decide."
      />
      {(total > 0 || search) && (
        <SearchFilterBar
          className="mb-4"
          search={{ value: f.values.q, onChange: (v) => f.set('q', v), placeholder: 'Order number or customer', label: 'Search the orders waiting for price approval' }}
          count={{ total: isLoading ? null : total, capped: data?.capped, noun: ['order', 'orders'] }}
          onClear={f.clear}
          keysName="Price approvals"
        />
      )}
      {isLoading ? (
        <DecisionGridSkeleton />
      ) : error && !data ? (
        <LoadFailed error={error} onRetry={refetch} what="the orders waiting for price approval" />
      ) : holds.length === 0 ? (
        search ? (
          <FilteredEmpty filtered noun="orders" onClear={f.clear} empty={{ title: 'No orders waiting for price approval' }} />
        ) : (
          <EmptyState
            icon={BadgePercent}
            title="No orders waiting for price approval"
            description="Nothing needs your sign-off. When billing cuts a rate beyond the allowed %, sells a line below cost or gives a discount above its limit, the order waits here for you."
          />
        )
      ) : (
        <div className="relative">
          <div className="grid gap-5 xl:grid-cols-2">
            {holds.map((o) => (
              <PriceHoldCard key={o.id} order={o} />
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
            noun="orders"
          />
        </div>
      )}
    </div>
  );
}

function PriceHoldCard({ order }: { order: OrderView }) {
  const levelName = useLevelName();
  const admin = useAdminActions();
  const actor = useActor();
  const { data: settings } = useSettings();
  // The review carries cost and margin: its route (GET /orders/:id/price-review) asks pricing:cost_view, so without it
  // the review is not asked and the card says why instead of waiting for it
  const seesCost = actor.can(DESK_ACCESS.seeCost);
  const { data: review, error, refetch: recheck } = usePriceReview(order.id, actor.id);
  // The order whole (the queue row has no lines): the review's lines are joined to it by line id for the quantities
  const { data: full } = useOrder(order.id);
  const o = full ?? order;
  const lineOf = (l: { lineId?: string | null; index: number }) => o.items.find((x) => x.id === l.lineId) ?? o.items[l.index];
  const [note, setNote] = useState('');
  const approve = useAction(() => admin.approvePrice(order.id, note, actor.id));
  const reject = useAction(() => admin.rejectPrice(order.id, note, actor.id));
  const canDecide = actor.heldCan(DESK_ACCESS.priceDecide);
  const check = review?.check;
  // 0.1.0 (A7): the short-shelf lines, from the review's re-run check (the batches the approval will record), else from the
  // order's lines for someone who may not read the review (it carries cost)
  const shortShelf = check ? shortShelfFromCheck(check, o) : full && shortShelfHold(o) ? shortShelfFromOrder(full) : [];
  // Gross margin over the lines whose cost is known (before tax): the review carries cost only for those who may see it
  const margin = check ? grossMargin(check.lines.map((l) => ({ rate: l.rate, cost: l.cost, qty: lineOf(l)?.requestedQty ?? 0 }))) : null;

  return (
    <section className="card overflow-hidden">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 bg-gradient-to-r from-rose-50/80 to-white px-5 py-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-mono font-semibold">{order.orderNo}</span>
            <PriorityBadge priority={order.priority} />
            <Badge tone="slate">{levelName(order.priceLevel)}</Badge>
          </div>
          <div className="text-lg font-semibold tracking-tight text-slate-900">{order.customer.name}</div>
          <div className="text-xs text-slate-600">
            {countOf(order.itemCount ?? order.items.length, 'line')} · {order.deliveryRequired ? 'route delivery' : 'counter pickup'} · {formatInstant(order.updatedAt)}
          </div>
        </div>
        <div className="text-right">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-600">Order value</div>
          <div className="font-display text-2xl font-semibold tracking-tight tabular-nums">{formatINR(order.grandTotal)}</div>
        </div>
      </header>

      <div className="space-y-4 p-5">
        <ul className="space-y-1 text-sm text-rose-800">
          {(order.priceHoldReasons ?? []).map((r) => (
            <li key={r}>• {r}</li>
          ))}
        </ul>

        {/* 0.1.0 (A7): the short-shelf batches this approval accepts, each for its line (priceApproval.shortShelf) */}
        <ShortShelfPanel lines={shortShelf} fromOrderOnly={!check} />

        {!seesCost ? (
          <p className="rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-600 ring-1 ring-slate-200/70">
            The line-by-line price check shows cost and margin, which your role does not see. The reasons for the hold are listed above.
          </p>
        ) : error ? (
          <LoadFailed error={error} onRetry={recheck} what={`the price check of ${order.orderNo}`} />
        ) : !check ? (
          <SkeletonTable columns={6} rows={Math.min(Math.max(order.itemCount ?? order.items.length, 1), 6)} widths={[2.2, 1, 1, 1, 1, 1.8]} tableOnly label={`Checking the prices of ${order.orderNo}…`} />
        ) : (
          check && (
            <TableScroll label="Price check lines" className="rounded-xl border border-slate-200/80">
              <Table density="compact" className="min-w-[460px] tabular-nums">
                <THead>
                  <TH>Line</TH>
                  <TH numeric>Price</TH>
                  <TH numeric>Rate</TH>
                  <TH numeric>Cost</TH>
                  <TH numeric>Margin</TH>
                  <TH>Billing's reason</TH>
                </THead>
                <TBody className="text-xs">
                  {check.lines.map((l) => {
                    const line = lineOf(l);
                    return (
                      <TR key={l.index} hover={false} className={cx('align-top', (l.cutHold || l.belowCost) && 'bg-rose-50/60')}>
                        <TD>
                          <div className="font-medium text-slate-900">{l.name}</div>
                          {line && (
                            <div className="text-slate-600">
                              {formatQty(line.requestedQty, line.item.uomPrecision)} {line.item.primaryUom}
                            </div>
                          )}
                        </TD>
                        <TD numeric>
                          {l.listPrice != null ? formatRate(l.listPrice) : '—'}
                          <div className="text-slate-600">{l.priceLabel || (l.source === 'NONE' ? 'none' : l.source === 'LEVEL' ? 'list' : 'customer')}</div>
                        </TD>
                        <TD numeric className="font-semibold">
                          {formatRate(l.rate)}
                          {l.deviationPct != null && l.deviationPct !== 0 && <div className={l.cutHold ? 'text-rose-700' : 'text-slate-600'}>{l.deviationPct > 0 ? '+' : ''}{l.deviationPct}%</div>}
                        </TD>
                        <TD numeric>{l.cost ? formatINR(l.cost) : '—'}</TD>
                        <TD numeric className={cx('font-semibold', l.belowCost ? 'text-rose-700' : l.belowMinMargin ? 'text-amber-700' : 'text-emerald-700')}>
                          {l.marginPct != null ? `${l.marginPct}%` : '—'}
                          {l.belowCost && <div className="font-normal">below cost</div>}
                          {l.belowMinMargin && <div className="font-normal">under {check.rules.minMarginPct}%</div>}
                        </TD>
                        <TD className="text-slate-600">{line?.rateReason ? `${RATE_REASON_LABEL[line.rateReason]}${line.rateNote ? `: ${line.rateNote}` : ''}` : '—'}</TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
            </TableScroll>
          )
        )}

        {margin && (
          <div className={cx('flex flex-wrap items-baseline justify-between gap-2 rounded-xl px-3 py-2 text-sm ring-1', margin.margin < 0 ? 'bg-rose-50 text-rose-800 ring-rose-200' : 'bg-emerald-50 text-emerald-900 ring-emerald-200')}>
            <span>Gross margin on these lines, before tax</span>
            <span className="font-semibold tabular-nums">
              {formatINR(margin.margin)}
              {margin.pct != null && ` (${margin.pct}%)`} on {formatINR(margin.revenue)}
            </span>
          </div>
        )}

        {(order.discountAmount ?? 0) > 0 && check && settings && (
          <div className={cx('rounded-xl px-3 py-2 text-sm ring-1', check.discount.over ? 'bg-rose-50 text-rose-800 ring-rose-200' : 'bg-slate-50 text-slate-700 ring-slate-200')}>
            Discount after tax <b>{formatINR(check.discount.amount)}</b> ({check.discount.pct}% of {formatINR(check.discount.gross)}) · billing's limit {limitText(settings)}
            {order.discountReason && ` · ${DISCOUNT_REASON_LABEL[order.discountReason]}`}
            {order.discountNote && `: ${order.discountNote}`}
          </div>
        )}

        {order.billingAgent && (
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <Avatar name={shortName(order.billingAgent.fullName)} className="h-6 w-6 text-[10px]" />
            <MessageSquareQuote className="h-3.5 w-3.5" /> Raised by {shortName(order.billingAgent.fullName)}
          </div>
        )}

        {canDecide ? (
          <>
            <label className="block">
              <span className="label">Decision note (logged)</span>
              <TextArea minRows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Clearance stock agreed with the MD" />
            </label>
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                variant="secondary"
                offline="pause"
                disabled={!note.trim() || approve.isPending}
                busy={reject.isPending}
                busyLabel="Rejecting…"
                onClick={() =>
                  void confirmFinal({
                    ...holdDecisionReview({ hold: 'price', decision: 'reject', orderNo: order.orderNo, customer: order.customer.name, amount: order.grandTotal, note }),
                    send: () => reject.mutateAsync(undefined, { onSuccess: () => toast.info(`${order.orderNo} returned to billing as a draft; stock released.`) }),
                  })
                }
              >
                <Undo2 className="h-4 w-4" /> Reject to draft<span className="sr-only"> {order.orderNo}</span>
              </Button>
              <Button
                variant="success"
                disabled={!note.trim() || reject.isPending}
                busy={approve.isPending}
                busyLabel="Approving…"
                onClick={() =>
                  void confirmFinal({
                    ...holdDecisionReview({ hold: 'price', decision: 'approve', orderNo: order.orderNo, customer: order.customer.name, amount: order.grandTotal, note }),
                    send: () => approve.mutateAsync(undefined, { onSuccess: (o) => toast.success(`${order.orderNo} prices approved${o.status === 'CREDIT_HOLD' ? '; now on credit hold' : ''}.`) }),
                  })
                }
              >
                <ShieldCheck className="h-4 w-4" /> Approve prices<span className="sr-only"> of {order.orderNo}</span>
              </Button>
            </div>
          </>
        ) : (
          <p className="text-xs text-slate-600">Only the supervisor approves or rejects prices.</p>
        )}
      </div>
    </section>
  );
}

/**
 * 0.1.0 (A7): a short-shelf hold's lines, so the supervisor sees what the approval accepts: each line's item, the batch
 * billing chose (with its lot), its expiry and days left against the customer's minimum, and billing's reason. Approving
 * records each batch for its line (the service's priceApproval.shortShelf, from its own re-run check: the approve route takes
 * the note alone), so that batch is not held again; another batch on the line would be. Never a cost.
 */
export function ShortShelfPanel({ lines, fromOrderOnly = false }: { lines: readonly ShortShelfLine[]; fromOrderOnly?: boolean }) {
  if (lines.length === 0) return null;
  return (
    <section className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm text-amber-950" aria-label="Short shelf life">
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <CalendarClock className="h-4 w-4 shrink-0" aria-hidden="true" />
        <b>Short shelf life</b>
        <span className="text-xs text-amber-900">Approving accepts each batch below for its line; another batch on the line would be held again.</span>
      </div>
      <ul className="divide-y divide-amber-200/70">
        {lines.map((l) => (
          <li key={l.lineId ?? l.itemName} className="py-2 first:pt-1 last:pb-0">
            <div className="break-words font-semibold text-slate-900">{l.itemName}</div>
            {l.batch ? (
              <div className="text-xs text-slate-700">
                Batch <span className="font-mono">{l.batch}</span>
                {l.expiryDate && `, expires ${formatBusinessDate(l.expiryDate)}`}
              </div>
            ) : (
              <div className="text-xs text-slate-700">The batch billing chose (named in the reasons above)</div>
            )}
            {l.daysLeft != null && (
              <div className="text-xs font-semibold text-rose-700">
                {dayWords(l.daysLeft)} left{l.minShelfLifeDays ? `; the customer takes at least ${dayWords(l.minShelfLifeDays)}` : ''}
              </div>
            )}
            {l.daysLeft == null && l.minShelfLifeDays ? <div className="text-xs text-slate-700">The customer takes at least {dayWords(l.minShelfLifeDays)}</div> : null}
            <div className={cx('mt-0.5 break-words text-xs', l.shelfNote ? 'text-slate-800' : 'text-rose-700')}>
              Billing&rsquo;s reason: {l.shelfNote ? <q>{l.shelfNote}</q> : 'none given'}
            </div>
          </li>
        ))}
      </ul>
      {fromOrderOnly && <p className="mt-1 text-xs text-amber-900">The price check with each batch&rsquo;s days left needs the cost permission; the reasons above name them.</p>}
    </section>
  );
}
