// A3: orders held for price approval — a rate cut beyond the setting, a line below cost, or a discount above billing's
// limit. Like the credit hold: the supervisor approves with a note (the credit check runs next) or rejects back to Draft.
// Each line shows its cost, rate and margin: this screen is for the supervisor and the MD only.
import { BadgePercent, MessageSquareQuote, ShieldCheck, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { shortName } from '../../components/RoleSwitcherBar';
import { Avatar, Badge, Button, EmptyState, PageHeader, PriorityBadge, cx } from '../../components/ui';
import { DEMO_ACCESS } from '../../data/demoAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useOrders, usePriceReview, useSettings } from '../../hooks/useApi';
import { formatDateTime, formatINR, formatQty } from '../../lib/format';
import { api } from '../../services/api';
import { DISCOUNT_REASON_LABEL, LEVEL_LABEL, RATE_REASON_LABEL, limitText } from '../../services/pricing';
import type { OrderView } from '../../services/views';
import { toast } from '../../store/toast';

export default function PriceApprovals() {
  const { data: holds = [] } = useOrders(['PRICE_HOLD']);
  return (
    <div>
      <PageHeader
        eyebrow="Supervisor · A3"
        title="Price approvals"
        subtitle="Orders whose rates or discount need you: a cut beyond the allowed %, a line below cost, or a discount above billing's limit. Stock stays reserved while you decide."
      />
      {holds.length === 0 ? (
        <EmptyState icon={<BadgePercent className="h-7 w-7" />} title="No orders waiting for price approval" hint="Billing's rate cuts beyond the limit, lines below cost and large discounts wait here for your sign-off." />
      ) : (
        <div className="grid gap-5 xl:grid-cols-2">
          {holds.map((o) => (
            <PriceHoldCard key={o.id} order={o} />
          ))}
        </div>
      )}
    </div>
  );
}

function PriceHoldCard({ order }: { order: OrderView }) {
  const actor = useActor();
  const { data: settings } = useSettings();
  const { data: review, error } = usePriceReview(order.id, actor.id, actor.role);
  const [note, setNote] = useState('');
  const approve = useAction(() => api.approvePrice(order.id, note, actor.id));
  const reject = useAction(() => api.rejectPrice(order.id, note, actor.id));
  const canDecide = actor.heldCan(DEMO_ACCESS.priceDecide);
  const check = review?.check;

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
          <div className="text-xs text-slate-500">
            {order.items.length} line(s) · {order.deliveryRequired ? 'route delivery' : 'counter pickup'} · {formatDateTime(order.updatedAt)}
          </div>
        </div>
        <div className="text-right">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">Order value</div>
          <div className="font-display text-2xl font-semibold tracking-tight tabular-nums">{formatINR(order.grandTotal)}</div>
        </div>
      </header>

      <div className="space-y-4 p-5">
        <ul className="space-y-1 text-sm text-rose-800">
          {(order.priceHoldReasons ?? []).map((r) => (
            <li key={r}>• {r}</li>
          ))}
        </ul>

        {error ? (
          <p className="text-sm text-slate-500">{(error as Error).message}</p>
        ) : (
          check && (
            <div className="overflow-x-auto rounded-xl border border-slate-200/80">
              <table className="w-full min-w-[460px] text-xs tabular-nums">
                <thead className="table-head">
                  <tr>
                    <th className="px-3 py-2">Line</th>
                    <th className="px-2 text-right">Price</th>
                    <th className="px-2 text-right">Rate</th>
                    <th className="px-2 text-right">Cost</th>
                    <th className="px-2 text-right">Margin</th>
                    <th className="px-3">Billing's reason</th>
                  </tr>
                </thead>
                <tbody>
                  {check.lines.map((l) => {
                    const line = order.items[l.index];
                    return (
                      <tr key={l.index} className={cx('border-t border-slate-100 align-top', (l.cutHold || l.belowCost) && 'bg-rose-50/60')}>
                        <td className="px-3 py-1.5">
                          <div className="font-medium text-slate-900">{l.name}</div>
                          <div className="text-slate-500">
                            {formatQty(line.requestedQty, line.item.uomPrecision)} {line.item.primaryUom}
                          </div>
                        </td>
                        <td className="px-2 py-1.5 text-right">
                          {l.listPrice != null ? formatINR(l.listPrice) : '—'}
                          <div className="text-slate-400">{l.source === 'CUSTOMER' ? 'customer' : l.source === 'LEVEL' ? 'list' : 'none'}</div>
                        </td>
                        <td className="px-2 py-1.5 text-right font-semibold">
                          {formatINR(l.rate)}
                          {l.deviationPct != null && l.deviationPct !== 0 && <div className={l.cutHold ? 'text-rose-700' : 'text-slate-500'}>{l.deviationPct > 0 ? '+' : ''}{l.deviationPct}%</div>}
                        </td>
                        <td className="px-2 py-1.5 text-right">{l.cost ? formatINR(l.cost) : '—'}</td>
                        <td className={cx('px-2 py-1.5 text-right font-semibold', l.belowCost ? 'text-rose-700' : l.belowMinMargin ? 'text-amber-700' : 'text-emerald-700')}>
                          {l.marginPct != null ? `${l.marginPct}%` : '—'}
                          {l.belowCost && <div className="font-normal">below cost</div>}
                          {l.belowMinMargin && <div className="font-normal">under {check.rules.minMarginPct}%</div>}
                        </td>
                        <td className="px-3 py-1.5 text-slate-600">{line.rateReason ? `${RATE_REASON_LABEL[line.rateReason]}${line.rateNote ? `: ${line.rateNote}` : ''}` : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        )}

        {(order.discountAmount ?? 0) > 0 && check && settings && (
          <div className={cx('rounded-xl px-3 py-2 text-sm ring-1', check.discount.over ? 'bg-rose-50 text-rose-800 ring-rose-200' : 'bg-slate-50 text-slate-700 ring-slate-200')}>
            Discount after tax <b>{formatINR(check.discount.amount)}</b> ({check.discount.pct}% of {formatINR(check.discount.gross)}) · billing's limit {limitText(settings)}
            {order.discountReason && ` · ${DISCOUNT_REASON_LABEL[order.discountReason]}`}
            {order.discountNote && `: ${order.discountNote}`}
          </div>
        )}

        {order.billingAgent && (
          <div className="flex items-center gap-2 text-xs text-slate-500">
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
                disabled={!note.trim() || reject.isPending}
                onClick={() => reject.mutate(undefined, { onSuccess: () => toast.info(`${order.orderNo} returned to billing as a draft; stock released.`) })}
              >
                <Undo2 className="h-4 w-4" /> Reject to draft
              </Button>
              <Button
                variant="success"
                disabled={!note.trim() || approve.isPending}
                onClick={() => approve.mutate(undefined, { onSuccess: (o) => toast.success(`${order.orderNo} prices approved${o.status === 'CREDIT_HOLD' ? '; now on credit hold' : ''}.`) })}
              >
                <ShieldCheck className="h-4 w-4" /> Approve prices
              </Button>
            </div>
          </>
        ) : (
          <p className="text-xs text-slate-500">Only the supervisor approves or rejects prices.</p>
        )}
      </div>
    </section>
  );
}
