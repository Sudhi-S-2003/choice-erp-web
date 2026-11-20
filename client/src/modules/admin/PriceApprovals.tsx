// A3: orders held for price approval — a rate cut beyond the setting, a line below cost, or a discount above billing's
// limit. Like the credit hold: the supervisor approves with a note (the credit check runs next) or rejects back to Draft.
// Each line shows its cost, rate and margin: this screen is for the supervisor and the MD only.
import { BadgePercent, MessageSquareQuote, ShieldCheck, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { SkeletonTable } from '../../components/LoadingStates';
import { LoadFailed } from '../../components/messages';
import { Pagination } from '../../components/Pagination';
import { countOf, shortName } from '../../lib/format';
import { Avatar, Badge, Button, EmptyState, PageHeader, PriorityBadge, Table, TableScroll, TBody, TD, TH, THead, TR, cx } from '../../components/ui';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { grossMargin } from '../../api/adminViews';
import { useAction, useOrder, useOrders, usePriceReview, useSettings } from '../../hooks/useApi';
import { usePager } from '../../hooks/usePager';
import { formatDateTime, formatINR, formatQty } from '../../lib/format';
import { useAdminActions } from '../../hooks/useAdminActions';
import { DISCOUNT_REASON_LABEL, LEVEL_LABEL, RATE_REASON_LABEL, limitText } from '../../domain/pricing';
import type { OrderView } from '../../domain/views';
import { toast } from '../../store/toast';
import { CARD_PAGE_SIZES, DecisionGridSkeleton } from './CreditOverrides';

const NO_ORDERS: OrderView[] = [];

// The orders in PRICE_HOLD are a bounded queue, held whole and paged here (ten cards a page by default: each reads its
// order and a price review). A decided order leaves the queue and the page stays on the last one there is.
export default function PriceApprovals() {
  const { data, isLoading, error, refetch } = useOrders(['PRICE_HOLD']);
  const holds = data ?? NO_ORDERS;
  const pager = usePager(holds, '', CARD_PAGE_SIZES[0]);
  return (
    <div>
      <PageHeader
        eyebrow="Supervisor"
        title="Price approvals"
        subtitle="Orders whose rates or discount need you: a cut beyond the allowed %, a line below cost, or a discount above billing's limit. Stock stays reserved while you decide."
      />
      {isLoading ? (
        <DecisionGridSkeleton />
      ) : error && !data ? (
        <LoadFailed error={error} onRetry={refetch} what="the orders waiting for price approval" />
      ) : holds.length === 0 ? (
        <EmptyState
          icon={BadgePercent}
          title="No orders waiting for price approval"
          description="Nothing needs your sign-off. When billing cuts a rate beyond the allowed %, sells a line below cost or gives a discount above its limit, the order waits here for you."
        />
      ) : (
        <div className="relative">
          <div className="grid gap-5 xl:grid-cols-2">
            {pager.rows.map((o) => (
              <PriceHoldCard key={o.id} order={o} />
            ))}
          </div>
          <Pagination {...pager.bar} pageSizeOptions={CARD_PAGE_SIZES} noun="orders" />
        </div>
      )}
    </div>
  );
}

function PriceHoldCard({ order }: { order: OrderView }) {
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
  // Gross margin over the lines whose cost is known (before tax): the review carries cost only for those who may see it
  const margin = check ? grossMargin(check.lines.map((l) => ({ rate: l.rate, cost: l.cost, qty: lineOf(l)?.requestedQty ?? 0 }))) : null;

  return (
    <section className="card overflow-hidden">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 bg-gradient-to-r from-rose-50/80 to-white px-5 py-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-mono font-semibold">{order.orderNo}</span>
            <PriorityBadge priority={order.priority} />
            <Badge tone="slate">{LEVEL_LABEL[order.priceLevel]}</Badge>
          </div>
          <div className="text-lg font-semibold tracking-tight text-slate-900">{order.customer.name}</div>
          <div className="text-xs text-slate-600">
            {countOf(order.itemCount ?? order.items.length, 'line')} · {order.deliveryRequired ? 'route delivery' : 'counter pickup'} · {formatDateTime(order.updatedAt)}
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
                          {l.listPrice != null ? formatINR(l.listPrice) : '—'}
                          <div className="text-slate-600">{l.source === 'CUSTOMER' ? 'customer' : l.source === 'LEVEL' ? 'list' : 'none'}</div>
                        </TD>
                        <TD numeric className="font-semibold">
                          {formatINR(l.rate)}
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
              <textarea className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Clearance stock agreed with the MD" />
            </label>
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                variant="secondary"
                offline="pause"
                disabled={!note.trim() || approve.isPending}
                busy={reject.isPending}
                busyLabel="Rejecting…"
                onClick={() => reject.mutate(undefined, { onSuccess: () => toast.info(`${order.orderNo} returned to billing as a draft; stock released.`) })}
              >
                <Undo2 className="h-4 w-4" /> Reject to draft<span className="sr-only"> {order.orderNo}</span>
              </Button>
              <Button
                variant="success"
                disabled={!note.trim() || reject.isPending}
                busy={approve.isPending}
                busyLabel="Approving…"
                onClick={() => approve.mutate(undefined, { onSuccess: (o) => toast.success(`${order.orderNo} prices approved${o.status === 'CREDIT_HOLD' ? '; now on credit hold' : ''}.`) })}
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
