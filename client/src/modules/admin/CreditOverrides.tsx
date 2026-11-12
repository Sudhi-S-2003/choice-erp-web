// Screen A.1: Credit Limit Breach Approval Queue (frontend-ui-spec.md §4.9)
import { MessageSquareQuote, ShieldCheck, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { shortName } from '../../components/RoleSwitcherBar';
import { Avatar, Button, EmptyState, PageHeader, PriorityBadge } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useAction, useCustomers, useOrders, useSettings } from '../../hooks/useApi';
import { formatDateTime, formatINR } from '../../lib/format';
import { api } from '../../services/api';
import { assessCredit } from '../../services/credit';
import type { CustomerView, OrderView } from '../../services/views';
import { toast } from '../../store/toast';
import { CreditPanel } from '../billing/shared';

export default function CreditOverrides() {
  const { data: holds = [] } = useOrders(['CREDIT_HOLD']);
  const { data: customers = [] } = useCustomers('');
  return (
    <div>
      <PageHeader
        eyebrow="Supervisor · A.1"
        title="Credit approvals"
        subtitle="Credit orders blocked by the limit or by bills overdue past the grace period. Stock stays reserved while you decide."
      />
      {holds.length === 0 ? (
        <EmptyState icon={<ShieldCheck className="h-7 w-7" />} title="No orders on credit hold" hint="Credit orders that breach a customer's limit or overdue rule wait here for your sign-off." />
      ) : (
        <div className="grid gap-5 xl:grid-cols-2">
          {holds.map((o) => {
            const c = customers.find((x) => x.id === o.customerId);
            return c ? <HoldCard key={o.id} order={o} customer={c} /> : null;
          })}
        </div>
      )}
    </div>
  );
}

function HoldCard({ order, customer }: { order: OrderView; customer: CustomerView }) {
  const actor = useActor();
  const { data: settings } = useSettings();
  const [note, setNote] = useState('');
  const approve = useAction(() => api.approveCredit(order.id, note, actor.id));
  const reject = useAction(() => api.rejectCredit(order.id, note, actor.id));
  if (!settings) return null;
  const credit = assessCredit(customer, customer.standing.bills, settings, order.grandTotal, 'CREDIT');

  return (
    <section className="card overflow-hidden">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 bg-gradient-to-r from-rose-50/80 to-white px-5 py-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono font-semibold">{order.orderNo}</span>
            <PriorityBadge priority={order.priority} />
          </div>
          <div className="text-lg font-semibold tracking-tight text-slate-900">{customer.name}</div>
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
        <CreditPanel customer={customer} credit={credit} compact />

        {order.creditRequestNote && (
          <div className="flex items-start gap-3 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/70">
            {order.billingAgent && <Avatar name={shortName(order.billingAgent.fullName)} className="h-7 w-7 text-[11px]" />}
            <div className="text-sm">
              <div className="flex items-center gap-1 text-xs font-semibold text-slate-500">
                <MessageSquareQuote className="h-3.5 w-3.5" /> {order.billingAgent ? shortName(order.billingAgent.fullName) : 'Billing'} asks
              </div>
              <div className="text-slate-800">“{order.creditRequestNote}”</div>
            </div>
          </div>
        )}

        <details className="text-xs text-slate-600">
          <summary className="cursor-pointer font-semibold text-slate-500">Order lines</summary>
          <ul className="mt-1 space-y-0.5">
            {order.items.map((l) => (
              <li key={l.id} className="flex justify-between">
                <span>
                  {l.requestedQty} {l.item.primaryUom} × {l.item.name}
                </span>
                <span className="tabular-nums">{formatINR(l.lineTotal)}</span>
              </li>
            ))}
          </ul>
        </details>

        <label className="block">
          <span className="label">Decision note (logged)</span>
          <textarea className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Approved by MD - long-standing key institutional account" />
        </label>
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            variant="secondary"
            offline="pause"
            disabled={!note.trim() || reject.isPending}
            onClick={() => reject.mutate(undefined, { onSuccess: () => toast.info(`${order.orderNo} returned to billing as a draft; stock released.`) })}
          >
            <Undo2 className="h-4 w-4" /> Reject / request advance
          </Button>
          <Button
            variant="success"
            disabled={!note.trim() || approve.isPending}
            onClick={() => approve.mutate(undefined, { onSuccess: () => toast.success(`${order.orderNo} approved and released to the godown queue.`) })}
          >
            <ShieldCheck className="h-4 w-4" /> Approve credit override
          </Button>
        </div>
      </div>
    </section>
  );
}
