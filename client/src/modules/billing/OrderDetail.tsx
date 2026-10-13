import { Ban, Banknote, CalendarClock, FileText, MapPin, PencilLine, Truck } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { shortName } from '../../components/RoleSwitcherBar';
import { Badge, Button, CreditStatusBadge, Modal, PriorityBadge, StatusBadge, TripBadge, cx } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useAction, useCustomers, useOrder, useOrderAudit } from '../../hooks/useApi';
import { formatDate, formatDateTime, formatINR, formatQty } from '../../lib/format';
import { shortGodown } from '../../lib/godown';
import { api } from '../../services/api';
import { DISCREPANCY_LABELS } from '../../services/inventory';
import type { OrderView } from '../../services/views';
import { useDraftOrder } from '../../store/draftOrder';
import { toast } from '../../store/toast';
import type { OrderStatus } from '../../types';
import { InvoiceModal, PaymentModal, TotalsBlock, tenderLabel, type CounterPayment } from './shared';

const CANCELLABLE: OrderStatus[] = ['DRAFT', 'CREDIT_HOLD', 'PENDING_INVENTORY', 'DISCREPANCY_FLAGGED', 'VERIFIED'];

/** Loads a saved draft back into the B.1 entry grid. */
export function loadDraftIntoEntry(o: OrderView) {
  const today = new Date().toLocaleDateString('en-CA');
  useDraftOrder.getState().set({
    orderId: o.id,
    customerId: o.customerId,
    priceLevel: o.priceLevel,
    godownId: o.items[0]?.godownId ?? 'gdn-chk',
    deliveryRequired: o.deliveryRequired,
    paymentMode: o.paymentMode === 'CASH' || o.paymentMode === 'UPI' ? o.paymentMode : 'CREDIT',
    priority: o.priority,
    wantedBy: o.wantedBy >= today ? o.wantedBy : '',
    lines: o.items.map((l) => ({ key: l.id, itemId: l.itemId, godownId: l.godownId, quantity: String(l.requestedQty), unitPrice: String(l.unitPrice) })),
  });
}

function Panel({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <div className={cx('rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5', className)}>
      <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{title}</div>
      <div className="text-sm text-slate-700">{children}</div>
    </div>
  );
}

export function OrderDetailModal({ orderId, onClose }: { orderId: string | null; onClose: () => void }) {
  const { data: order } = useOrder(orderId ?? undefined);
  const { data: events = [] } = useOrderAudit(orderId ?? undefined);
  const { data: customers = [] } = useCustomers('');
  const actor = useActor();
  const navigate = useNavigate();
  const [payOpen, setPayOpen] = useState(false);
  const [invoice, setInvoice] = useState<OrderView | null>(null);

  const cancel = useAction((reason: string) => api.cancelOrder(orderId!, reason, actor.id));
  const counter = useAction((p: CounterPayment) => api.counterComplete(orderId!, p, actor.id));

  if (!orderId) return null;
  const customerView = customers.find((c) => c.id === order?.customerId) ?? null;

  const onCancel = () => {
    const reason = window.prompt('Reason for cancelling this order?');
    if (reason === null) return;
    cancel.mutate(reason, { onSuccess: () => toast.success('Order cancelled; reserved stock released.') });
  };

  return (
    <>
      <Modal
        open={!!orderId && !payOpen && !invoice}
        onClose={onClose}
        size="xl"
        title={
          order ? (
            <span className="flex flex-wrap items-center gap-2">
              <span className="font-mono">{order.orderNo}</span>
              <StatusBadge status={order.status} />
              <PriorityBadge priority={order.priority} />
              <CreditStatusBadge status={order.creditStatus} />
              {order.invoiceNo && <Badge tone="emerald">{order.invoiceNo}</Badge>}
            </span>
          ) : (
            'Order'
          )
        }
        subtitle={order ? `${order.customer.name} · raised ${formatDateTime(order.createdAt)}` : undefined}
        footer={
          order && (
            <>
              {CANCELLABLE.includes(order.status) && (
                <Button variant="ghost" onClick={onCancel} className="mr-auto text-rose-600 hover:bg-rose-50 hover:text-rose-700">
                  <Ban className="h-4 w-4" /> Cancel order
                </Button>
              )}
              {order.status === 'DRAFT' && (
                <Button
                  onClick={() => {
                    loadDraftIntoEntry(order);
                    onClose();
                    navigate('/billing/new');
                  }}
                >
                  <PencilLine className="h-4 w-4" /> Open in order entry
                </Button>
              )}
              {order.status === 'VERIFIED' && !order.deliveryRequired && (
                <Button variant="success" onClick={() => setPayOpen(true)}>
                  <Banknote className="h-4 w-4" /> Collect payment & invoice
                </Button>
              )}
              {order.invoiceNo && (
                <Button variant="secondary" onClick={() => setInvoice(order)}>
                  <FileText className="h-4 w-4" /> Invoice & receipts
                </Button>
              )}
            </>
          )
        }
      >
        {order && (
          <div className="space-y-4 text-sm">
            <div className="grid gap-3 md:grid-cols-3">
              <Panel title="Customer">
                <div className="font-semibold text-slate-900">{order.customer.name}</div>
                <div className="text-xs text-slate-500">
                  {order.customer.address} · {order.customer.phone}
                </div>
                <div className="mt-1 text-xs">GSTIN {order.customer.gstin ?? 'Unregistered'}</div>
              </Panel>
              <Panel title="Terms">
                <div>
                  {order.priceLevel} · {order.paymentMode === 'CREDIT' ? `Credit ${order.customer.creditDays} days` : order.paymentMode}
                </div>
                <div className="flex items-center gap-1 text-xs text-slate-500">
                  <CalendarClock className="h-3.5 w-3.5" /> {order.deliveryRequired ? 'Route delivery' : 'Counter pickup'} · wanted by {formatDate(order.wantedBy)}
                </div>
                <div className="mt-1 text-xs">
                  POS {order.placeOfSupplyLabel} · {order.isInterState ? <b className="text-violet-700">IGST</b> : 'CGST + SGST'}
                </div>
              </Panel>
              <Panel title="Chain of custody">
                <div className="space-y-0.5 text-xs">
                  <div>
                    Billing <b>{order.billingAgent ? shortName(order.billingAgent.fullName) : '—'}</b>
                  </div>
                  <div>
                    Verified by <b>{order.inventoryChecker ? shortName(order.inventoryChecker.fullName) : '—'}</b>
                  </div>
                  {order.creditOverrideUser && (
                    <div>
                      Credit decision <b>{shortName(order.creditOverrideUser.fullName)}</b>
                    </div>
                  )}
                  <div>
                    Delivered by <b>{order.deliveredBy ? shortName(order.deliveredBy.fullName) : '—'}</b>
                  </div>
                </div>
              </Panel>
            </div>

            {(order.creditReasons.length > 0 || order.creditRequestNote || order.creditOverrideNote) && (
              <div className={cx('rounded-xl border px-3.5 py-2.5 text-sm', order.creditOverrideApproved ? 'border-violet-200 bg-violet-50 text-violet-900' : order.creditStatus === 'BLOCKED' ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-amber-200 bg-amber-50 text-amber-900')}>
                {order.creditReasons.length > 0 && <div>Credit check: {order.creditReasons.join(' · ')}</div>}
                {order.creditRequestNote && <div className="mt-0.5">Billing's reason: “{order.creditRequestNote}”</div>}
                {order.creditOverrideNote && (
                  <div className="mt-0.5">
                    {order.creditOverrideApproved ? 'Approved' : 'Decision'} by {order.creditOverrideUser ? shortName(order.creditOverrideUser.fullName) : 'supervisor'}: {order.creditOverrideNote}
                  </div>
                )}
              </div>
            )}

            <div className="overflow-x-auto rounded-xl border border-slate-200/80">
              <table className="w-full min-w-[720px]">
                <thead className="table-head">
                  <tr>
                    <th className="px-3 py-2">Item</th>
                    <th className="px-2">Godown / Batch</th>
                    <th className="px-2 text-right">Requested</th>
                    <th className="px-2 text-right">Verified</th>
                    <th className="px-2 text-right">Rate</th>
                    <th className="px-2 text-right">GST</th>
                    <th className="px-3 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {order.items.map((l) => (
                    <tr key={l.id} className={cx('border-t border-slate-100 align-top', l.isDiscrepancy && 'bg-amber-50/70')}>
                      <td className="px-3 py-2">
                        <div className="font-medium text-slate-900">{l.item.name}</div>
                        {l.isDiscrepancy && l.discrepancyReason && (
                          <div className="text-xs text-amber-800">
                            ⚠ {DISCREPANCY_LABELS[l.discrepancyReason]}
                            {l.discrepancyNotes ? ` — ${l.discrepancyNotes}` : ''}
                          </div>
                        )}
                      </td>
                      <td className="px-2 py-2 text-xs text-slate-600">
                        {shortGodown(l.godown.name)}
                        {l.batch && ` · ${l.batch.batchNumber}`}
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums">
                        {formatQty(l.requestedQty, l.item.uomPrecision)} {l.item.primaryUom}
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums">{l.verifiedQty == null ? '—' : formatQty(l.verifiedQty, l.item.uomPrecision)}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{l.unitPrice.toFixed(2)}</td>
                      <td className="px-2 py-2 text-right">
                        {l.gstRate}%{order.isInterState && <div className="text-[10px] text-violet-600">IGST</div>}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums">{formatINR(l.lineTotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="grid gap-4 md:grid-cols-[1fr_auto]">
              <Panel title="Payment">
                {order.receipts.length === 0 && order.creditAmount === 0 && <div className="text-slate-500">{order.invoiceNo ? '—' : 'Not invoiced yet.'}</div>}
                {order.receipts.map((r) => (
                  <div key={r.id} className="mb-1">
                    <div className="text-xs font-semibold text-slate-500">
                      {r.receiptNo} · {r.context === 'DELIVERY' ? 'on delivery' : r.context === 'COLLECTION' ? 'against bills' : 'at counter'} · {formatDateTime(r.createdAt)}
                    </div>
                    {r.components.map((c, i) => (
                      <div key={i} className="flex justify-between tabular-nums">
                        <span>
                          {tenderLabel(c.mode)}
                          {c.reference && <span className="text-slate-400"> · {c.reference}</span>}
                        </span>
                        <span>{formatINR(c.amount)}</span>
                      </div>
                    ))}
                  </div>
                ))}
                {order.creditAmount > 0 && (
                  <div className="flex justify-between tabular-nums">
                    <span>On account{order.dueDate ? ` · due ${formatDate(order.dueDate)}` : ''}</span>
                    <span>{formatINR(order.creditAmount)}</span>
                  </div>
                )}
                {order.collectable > 0 && (
                  <div className="flex justify-between font-semibold tabular-nums text-amber-700">
                    <span>To collect on delivery</span>
                    <span>{formatINR(order.collectable)}</span>
                  </div>
                )}
              </Panel>
              <TotalsBlock order={order} interState={order.isInterState} />
            </div>

            {order.trip && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-teal-200 bg-teal-50/60 px-3.5 py-2.5 text-xs text-teal-900">
                <Truck className="h-4 w-4" />
                <span className="font-semibold">{order.trip.tripNumber}</span>
                <TripBadge status={order.trip.status} />
                <span>{order.trip.routeName}</span>
                <span>· Stop {order.tripStopPriority}</span>
                {order.vehicle && <span>· {order.vehicle.regNumber}</span>}
                {order.trip.totalDistance != null && <span>· {order.trip.totalDistance} km</span>}
              </div>
            )}

            {order.podPhotoUrl && (
              <div className="grid gap-3 sm:grid-cols-[220px_1fr]">
                <img src={order.podPhotoUrl} alt="Proof of delivery" className="w-full rounded-xl border border-slate-200 object-cover" />
                <Panel title="Proof of delivery">
                  Received by <b>{order.podReceiverName}</b> at {order.deliveredAt && formatDateTime(order.deliveredAt)}
                  {order.podGeo && (
                    <div className="flex items-center gap-1 text-xs text-slate-500">
                      <MapPin className="h-3 w-3" /> {order.podGeo}
                    </div>
                  )}
                  {order.podNotes && <div className="text-xs">Notes: {order.podNotes}</div>}
                </Panel>
              </div>
            )}

            {events.length > 0 && (
              <div>
                <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Audit trail</div>
                <ol className="relative space-y-3 border-l border-slate-200 pl-4">
                  {events.map((e) => (
                    <li key={e.id} className="relative text-xs">
                      <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full border-2 border-white bg-brand-500 ring-1 ring-brand-200" />
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-slate-800">{e.user ? shortName(e.user.fullName) : 'System'}</span>
                        <span className="rounded bg-slate-100 px-1.5 font-mono text-[10px] text-slate-500">{e.action}</span>
                        <span className="text-slate-400">{formatDateTime(e.at)}</span>
                      </div>
                      <div className="mt-0.5 text-slate-600">{e.detail}</div>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        )}
      </Modal>
      <PaymentModal
        open={payOpen}
        total={order?.grandTotal ?? 0}
        customer={order?.customer ?? null}
        creditAvailable={customerView?.availableCredit ?? 0}
        busy={counter.isPending}
        onClose={() => setPayOpen(false)}
        onConfirm={(p) =>
          counter.mutate(p, {
            onSuccess: async (r) => {
              setPayOpen(false);
              setInvoice(await api.order(r.id));
              if (r.changeDue > 0) toast.info(`Return change: ${formatINR(r.changeDue)}`);
            },
          })
        }
      />
      <InvoiceModal order={invoice} onClose={() => setInvoice(null)} />
    </>
  );
}
