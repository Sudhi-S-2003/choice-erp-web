import { AlertTriangle, Ban, Banknote, CalendarClock, FileMinus2, FileText, Lock, MapPin, MoreHorizontal, PencilLine, RotateCcw, Truck, Undo2 } from 'lucide-react';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { shortName } from '../../lib/format';
import { Badge, Button, CodeChip, CreditStatusBadge, Menu, Modal, OFFLINE_PAUSED_TITLE, PriorityBadge, StatusBadge, TripBadge, cx, Table, TableScroll, TBody, TD, TH, THead, TR, type MenuItem } from '../../components/ui';
import { useWritesPaused } from '../../store/network';
import { HistoryPanel, orderActionWords } from '../../components/HistoryPanel';
import { splitPhoneActions, type RankedAction } from './footerActions';
import { BILLING_STAGES } from '../../domain/duties';
import { HandoverButton } from '../staff/Handover';
import { DESK_ACCESS, DESK_BY_NAME } from '../../auth/deskAccess';
import { ROUTES } from '../../auth/routes.generated';
import { useActor } from '../../hooks/useActor';
import { useAction, useCustomer, useGodowns, useItemViews, useOrder, useOrderAudit, useTrip } from '../../hooks/useApi';
import { useBillingActions } from '../../hooks/useBillingActions';
import { useLogisticsActions } from '../../hooks/useLogisticsActions';
import { countOf, formatINR, formatQty } from '../../lib/format';
import { formatRate } from '../../lib/rate';
import { businessToday, formatBusinessDate, formatInstant } from '../../lib/time';
import { mainGodownOf, shortGodown } from '../../lib/godown';
import { discrepancyLabel, shortShelfHold } from '../../domain/batchChoice';
import { batchLabel } from '../../domain/inventory';
import { ClaimActions, ClaimTagNote, OrderClaimPanel } from './OrderClaims';
import { pickedBatchName } from './WrongBatch';
import type { OrderLineView, OrderView } from '../../domain/views';
import { useDraftOrder } from '../../store/draftOrder';
import { toast } from '../../store/toast';
import type { OrderStatus } from '../../types';
import { DocumentTotals } from '../../components/DocumentTotals';
import { AllowanceLeft, InvoiceModal, OrderAllowanceNote, PaymentModal, tenderLabel, tenderRef, totalsOf, type CounterPayment } from './shared';
import { CHANNEL_LABEL, channelOf } from '../../domain/channels';
import { termsOf } from '../../domain/creditTerms';
import { DISCOUNT_REASON_LABEL, RATE_REASON_LABEL } from '../../domain/pricing';
import { askNote } from '../../store/noteDialog';
import { confirmFinal } from '../../store/confirm';
import { counterCompleteReview } from './finalReviews';
import { Photo } from '../../components/Photo';
import { TallyChip } from '../../components/TallyChip';
import { StatutoryDocs } from '../documents/StatutoryDocs';
import { useLevelName } from '../../hooks/usePriceLevels';
import { shipToDraftOf, shipToLine } from '../../domain/shipTo';
import { FromTallyBadge, NoNumberYet } from '../../components/DocNo';
import { namedInvoices, paidWords, severalInvoices } from '../../domain/orderInvoices';
import { docNoText, hasNumber, isInvoiced } from '../../lib/docNo';

/** One footer action: a button from 640 px, and below it a button or an item under More (`splitPhoneActions`). */
interface FooterAction extends RankedAction {
  label: string;
  icon: ReactNode;
  onSelect: () => void;
  variant?: ComponentProps<typeof Button>['variant'];
  offline?: 'ok' | 'pause';
  /** Paused offline, as the button is (a saving variant, or `offline: 'pause'`). */
  pausable?: boolean;
  busy?: boolean;
  busyLabel?: string;
  className?: string;
}

const CANCELLABLE: OrderStatus[] =['DRAFT', 'CREDIT_HOLD', 'PRICE_HOLD', 'PENDING_INVENTORY', 'DISCREPANCY_FLAGGED', 'VERIFIED'];
/** C1: a recheck can be asked for from the godown's verification until release. */
const RECHECKABLE: OrderStatus[] = ['VERIFIED', 'LOADING', 'LOAD_CHECKED'];

/**
 * Loads a saved draft, or (C1) any order not yet released, into the B.1 entry grid. Line keys are the order's line ids.
 * `mainGodown` is the book's main godown, for an order with no lines (order entry picks one when it is left empty).
 */
export function loadDraftIntoEntry(o: OrderView, mainGodown = '') {
  const today = businessToday();
  useDraftOrder.getState().set({
    orderId: o.id,
    editStatus: o.status,
    editOrderNo: o.orderNo,
    customerId: o.customerId,
    channel: o.channel ?? null,
    channelReason: o.channelReason ?? '',
    priceLevel: o.priceLevel,
    godownId: o.items[0]?.godownId ?? mainGodown,
    deliveryRequired: o.deliveryRequired,
    paymentMode: o.paymentMode === 'CASH' || o.paymentMode === 'UPI' ? o.paymentMode : 'CREDIT',
    priority: o.priority,
    wantedBy: o.wantedBy >= today ? o.wantedBy : '',
    lines: o.items.map((l) => ({
      key: l.id,
      itemId: l.itemId,
      godownId: l.godownId,
      quantity: String(l.requestedQty),
      unitPrice: String(l.unitPrice),
      rateReason: l.rateReason ?? null,
      rateNote: l.rateNote ?? '',
      // 0.1.0 (A7): an edit sends the line's batch choice again, or the service removes it
      chosenBatchId: l.chosenBatchId ?? null,
      shelfNote: l.shelfNote ?? '',
    })),
    // A3: the invoice discount and its reason.
    discountAmount: o.discountAmount ? String(o.discountAmount) : '',
    discountReason: o.discountReason ?? null,
    discountNote: o.discountNote ?? '',
    // 0.2.0 D2-52 (D8): the Ship to and the tick, so an edit sends them again (none sent clears it)
    shipTo: shipToDraftOf(o.shipTo),
    thirdPartyDelivery: !!o.thirdPartyDelivery,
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
  const levelName = useLevelName();
  const { data: order } = useOrder(orderId ?? undefined);
  const { data: events = [] } = useOrderAudit(orderId ?? undefined);
  // Only while an order is open: the dialog stays mounted, closed, on every screen that can open one
  const { data: godowns = [] } = useGodowns(!!orderId);
  const actor = useActor();
  const navigate = useNavigate();
  // The live API in the real app (cancel, counter payment and recheck with billing's writes; revoke with the trip writes)
  const billing = useBillingActions();
  const logistics = useLogisticsActions();
  const [payOpen, setPayOpen] = useState(false);
  const [invoice, setInvoice] = useState<OrderView | null>(null);
  // The customer for the counter payment's credit, and the trip (status, route, vehicle), each read by id
  const { data: customerView } = useCustomer(order?.customerId);
  const { data: trip } = useTrip(order?.deliveryTripId ?? undefined);
  // 0.1.0 (A7): a chosen batch's name ("B-123 (lot 2)"), from its item's batches, read by id only for the lines with a choice
  const chosenItems = useItemViews(order?.items.filter((l) => l.chosenBatchId).map((l) => l.itemId) ?? []);
  const chosenBatchLabel = (l: OrderLineView) => {
    const b = chosenItems.items.get(l.itemId)?.batches.find((x) => x.id === l.chosenBatchId);
    return b ? batchLabel(b) : null;
  };

  const cancel = useAction((reason: string) => billing.cancelOrder(orderId!, reason, actor.id));
  const counter = useAction((p: CounterPayment) => billing.counterComplete(orderId!, p, actor.id));
  const recheck = useAction((reason: string) => billing.requestRecheck(orderId!, reason, actor.id));
  const revoke = useAction((reason: string) => logistics.revokeFromTrip(orderId!, reason, actor.id));
  // Offline on a desktop screen the saving buttons pause; their items under the phone's More pause with them
  const writesPaused = useWritesPaused();

  if (!orderId) return null;
  const orderNo = order?.orderNo ?? 'The order';
  // Each button shows only to those the route lets through
  const mayCancel = actor.can(ROUTES['POST /orders/:id/cancel'].anyOf);
  const mayRevoke = actor.can(ROUTES['POST /orders/:id/revoke'].anyOf);
  const mayRecheck = actor.can(ROUTES['POST /orders/:id/recheck'].anyOf);
  const mayCollect = actor.can(ROUTES['POST /orders/:id/counter-complete'].anyOf);
  // A draft opens in order entry to be saved again (POST /orders); a submitted order is edited by PUT /orders/:id/adjust
  const mayEdit = !!order && actor.can(order.status === 'DRAFT' ? DESK_ACCESS.orderDraftSave : DESK_ACCESS.orderAdjust);

  const onRecheck = async () => {
    const reason = await askNote({ title: 'Send for a recheck?', message: 'The godown checks the pick again.', label: 'Why should the godown recheck it?', confirmLabel: 'Request recheck', tone: 'warning' });
    if (!reason) return;
    recheck.mutate(reason, { onSuccess: () => toast.success(`${orderNo} sent to the godown for a recheck.`) });
  };

  const onRevoke = async () => {
    const reason = await askNote({ title: 'Revoke this order from its truck?', message: 'It goes back to dispatch staging.', label: 'Reason', required: false, confirmLabel: 'Revoke', tone: 'warning' });
    if (reason === null) return;
    revoke.mutate(reason, { onSuccess: () => toast.success(`${orderNo} revoked from the truck; back in dispatch staging.`) });
  };

  const onCancel = async () => {
    const reason = await askNote({ title: 'Cancel this order?', message: 'Its reserved stock is released.', label: 'Reason for cancelling', required: false, confirmLabel: 'Cancel order', tone: 'danger' });
    if (reason === null) return;
    cancel.mutate(reason, { onSuccess: () => toast.success(`${orderNo} cancelled; reserved stock released.`) });
  };

  // Invoiced godown by godown: each invoice is listed with its own papers, and its own credit note (StatutoryDocs)
  const several = order ? severalInvoices(order) : [];
  // A4: a delivered invoice or a counter sale can take a credit note.
  const creditable = !!order && isInvoiced(order) && (order.status === 'DELIVERED' || order.status === 'COMPLETED_COUNTER') && actor.canByName(DESK_BY_NAME.creditNoteRaise);
  const startCreditNote = (docId: string) => navigate(`/billing/credit-notes/new?order=${docId}`);

  // The footer's actions in their desktop order; `rank` picks the phone's buttons (1 is the most important)
  const actions: FooterAction[] = [];
  if (order) {
    if (CANCELLABLE.includes(order.status) && mayCancel)
      actions.push({ key: 'cancel', rank: 7, danger: true, label: 'Cancel order', icon: <Ban className="h-4 w-4" />, onSelect: onCancel, variant: 'ghost', offline: 'pause', pausable: true, busy: cancel.isPending, busyLabel: 'Cancelling…', className: 'mr-auto text-rose-600 hover:bg-rose-50 hover:text-rose-700' });
    if (order.onLoadingTruck && mayRevoke)
      actions.push({ key: 'revoke', rank: 6, danger: true, label: 'Revoke from truck', icon: <Undo2 className="h-4 w-4" />, onSelect: onRevoke, variant: 'ghost', offline: 'pause', pausable: true, busy: revoke.isPending, busyLabel: 'Revoking…', className: 'text-rose-700 hover:bg-rose-50' });
    if (RECHECKABLE.includes(order.status) && mayRecheck)
      actions.push({ key: 'recheck', rank: 4, label: 'Request recheck', icon: <RotateCcw className="h-4 w-4" />, onSelect: onRecheck, variant: 'secondary', offline: 'pause', pausable: true, busy: recheck.isPending, busyLabel: 'Sending…' });
    if (order.editable && mayEdit)
      actions.push({
        key: 'edit',
        rank: 2,
        label: order.status === 'DRAFT' ? 'Open in order entry' : 'Edit order',
        icon: <PencilLine className="h-4 w-4" />,
        onSelect: () => {
          loadDraftIntoEntry(order, mainGodownOf(godowns));
          onClose();
          navigate('/billing/new');
        },
        offline: 'ok',
      });
    if (order.status === 'VERIFIED' && !order.deliveryRequired && mayCollect)
      actions.push({ key: 'collect', rank: 1, label: 'Collect payment & invoice', icon: <Banknote className="h-4 w-4" />, onSelect: () => setPayOpen(true), variant: 'success', pausable: true });
    // The e-Invoice JSON is downloaded from the statutory documents below (GET /compliance/orders/:orderId/einvoice.json)
    if (creditable && several.length === 0)
      actions.push({ key: 'creditNote', rank: 5, label: 'Credit note', icon: <FileMinus2 className="h-4 w-4" />, onSelect: () => startCreditNote(order.id), variant: 'ghost' });
    if (isInvoiced(order)) actions.push({ key: 'invoice', rank: 3, label: several.length > 0 ? 'Invoices & receipts' : 'Invoice & receipts', icon: <FileText className="h-4 w-4" />, onSelect: () => setInvoice(order), variant: 'secondary' });
  }
  const phone = splitPhoneActions(actions);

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
              {/* Several invoices: how many, and each with its number and its place in Tally in the list below */}
              {several.length > 0 ? (
                <Badge tone="emerald">{countOf(several.length, 'invoice')}</Badge>
              ) : (
                isInvoiced(order) && (hasNumber(order.invoiceNo) ? <Badge tone="emerald">{order.invoiceNo}</Badge> : <NoNumberYet tally={{ kind: 'SALES', docId: order.id }} />)
              )}
              <FromTallyBadge origin={order.origin} />
              {several.length === 0 && <TallyChip kind="SALES" docId={order.id} />}
            </span>
          ) : (
            'Order'
          )
        }
        subtitle={order ? `${order.customer.name} · raised ${formatInstant(order.createdAt)}` : undefined}
        footer={
          order && (
            <>
              {/* Below 640 px: the main one or two actions stay buttons and the rest are under More (./footerActions.ts) */}
              {phone.more.length > 0 && (
                <Menu
                  label={
                    <>
                      <MoreHorizontal className="h-4 w-4" aria-hidden /> More
                    </>
                  }
                  ariaLabel={`More actions: ${phone.more.map((a) => a.label).join(', ')}`}
                  align="start"
                  buttonClassName="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-white px-3.5 text-sm font-semibold text-slate-700 shadow-sm ring-1 ring-inset ring-slate-300 hover:bg-slate-50 hover:text-slate-900 sm:hidden [@media(pointer:coarse)]:h-12"
                  items={phone.more.flatMap((a, i): MenuItem[] => {
                    const paused = a.pausable && writesPaused;
                    const item: MenuItem = {
                      key: a.key,
                      label: a.busy ? a.busyLabel ?? a.label : a.label,
                      text: a.label,
                      icon: a.icon,
                      tone: a.danger ? 'danger' : undefined,
                      onSelect: a.onSelect,
                      disabled: a.busy || paused,
                      reason: a.busy ? a.busyLabel : paused ? OFFLINE_PAUSED_TITLE : undefined,
                    };
                    // A line before the actions that cancel or undo
                    return a.danger && i > 0 && !phone.more[i - 1].danger ? [{ key: `${a.key}-line`, label: '', kind: 'separator' }, item] : [item];
                  })}
                />
              )}
              {actions.map((a) => (
                <Button
                  key={a.key}
                  variant={a.variant}
                  offline={a.offline}
                  onClick={a.onSelect}
                  busy={a.busy}
                  busyLabel={a.busyLabel}
                  // Under More on a phone: shown from 640 px only. A phone button shares the row with the others.
                  className={cx(a.className, phone.buttons.has(a.key) ? 'max-sm:flex-1' : 'hidden sm:inline-flex')}
                >
                  {a.icon} {a.label}
                </Button>
              ))}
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
                {/* 0.2.0 D2-52 (D8): where the goods go when not the customer's address */}
                {order.shipTo && (
                  <div className="mt-2 border-t border-slate-100 pt-2 text-xs">
                    <div className="flex items-center gap-1 font-semibold text-slate-700">
                      <MapPin className="h-3.5 w-3.5" /> Ship to
                    </div>
                    <div className="break-words text-slate-700">{shipToLine(order.shipTo)}</div>
                    {order.shipTo.gstin && <div>GSTIN {order.shipTo.gstin}</div>}
                    {order.thirdPartyDelivery && <div className="text-amber-800">Third party delivery: GST follows the customer's own state</div>}
                  </div>
                )}
              </Panel>
              <Panel title="Terms">
                <div>
                  {levelName(order.priceLevel)} · {order.paymentMode === 'CREDIT' ? `Credit, ${termsOf(order.customer)}` : order.paymentMode}
                </div>
                <div className="flex items-center gap-1 text-xs text-slate-500">
                  <CalendarClock className="h-3.5 w-3.5" /> {order.deliveryRequired ? 'Route delivery' : 'Counter pickup'} · wanted by {formatBusinessDate(order.wantedBy)}
                </div>
                <div className="mt-1 text-xs">
                  POS {order.placeOfSupplyLabel} · {order.isInterState ? <b className="text-violet-700">IGST</b> : 'CGST + SGST'}
                </div>
                {/* A2: the channel picked the invoice series; billing's reason when it differs from the customer's. */}
                <div className="mt-1 text-xs">
                  Channel {CHANNEL_LABEL[order.channel ?? channelOf(order.customer)]}
                  {order.channelReason && <span className="text-amber-800"> · not the customer's ({CHANNEL_LABEL[channelOf(order.customer)]}): “{order.channelReason}”</span>}
                </div>
              </Panel>
              <Panel title="Chain of custody">
                <div className="space-y-0.5 text-xs">
                  <div>
                    Billing <b>{order.billingAgent ? shortName(order.billingAgent.fullName) : '—'}</b>
                    {order.billingOwnerId && order.billingOwner && (
                      <>
                        {' '}
                        → responsible now <b>{shortName(order.billingOwner.fullName)}</b>
                      </>
                    )}
                  </div>
                  {order.picker && (
                    <div>
                      Pick claimed by <b>{shortName(order.picker.fullName)}</b>
                    </div>
                  )}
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
                  {BILLING_STAGES.includes(order.status) && (
                    <div className="pt-1">
                      <HandoverButton kind="ORDER_BILLING" orderId={order.id} doc={order.orderNo} holderId={order.billingOwner?.id ?? null} />
                    </div>
                  )}
                </div>
              </Panel>
            </div>
            {isInvoiced(order) && <StatutoryDocs orderId={order.id} invoiceNo={order.invoiceNo ?? null} invoices={order.invoices} onCreditNote={creditable && several.length > 0 ? startCreditNote : undefined} />}
            {/* 0.1.0 (A10): the claim tag on the whole sale (each line's is with the line) */}
            <OrderClaimPanel order={order} />

            {order.status === 'RECHECK' && order.recheckReason && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  <b>With the godown for a recheck</b>
                  {order.recheckRequestedByUser && ` (asked by ${shortName(order.recheckRequestedByUser.fullName)}${order.recheckRequestedAt ? `, ${formatInstant(order.recheckRequestedAt)}` : ''})`}: {order.recheckReason}
                </span>
              </div>
            )}
            {!order.editable && order.deliveryRequired && isInvoiced(order) && (
              <div className="flex items-center gap-2 rounded-xl bg-slate-50 px-3.5 py-2 text-xs text-slate-600 ring-1 ring-inset ring-slate-200">
                <Lock className="h-3.5 w-3.5" /> Released with {several.length > 0 ? namedInvoices(order) : hasNumber(order.invoiceNo) ? `invoice ${order.invoiceNo}` : 'its invoice (number pending from Tally)'}: the order can no longer be edited, rechecked or revoked.
              </div>
            )}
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
            {/* 0.1.0 (S2): passed under the supervisor's allowance, with the amount; and on a credit order, what the customer's
                allowance has left today, when there is one */}
            <OrderAllowanceNote passed={order.passedUnderAllowance} />
            {order.paymentMode === 'CREDIT' && <AllowanceLeft customerId={order.customerId} />}

            {/* A3: the price hold and the supervisor's decision; the discount and its reason. Never a cost. */}
            {(order.status === 'PRICE_HOLD' || order.priceApproval) && (
              <div className={cx('rounded-xl border px-3.5 py-2.5 text-sm', order.status === 'PRICE_HOLD' ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-violet-200 bg-violet-50 text-violet-900')}>
                {order.status === 'PRICE_HOLD' ? <b>Waiting for the supervisor's price approval.</b> : <b>Prices approved by the supervisor.</b>}
                {/* 0.1.0 (A7): held because a chosen batch has fewer days left than the customer's minimum */}
                {shortShelfHold(order) && (
                  <Badge tone="amber" className="ml-2">
                    Short shelf life
                  </Badge>
                )}
                {(order.priceHoldReasons ?? []).length > 0 && <div className="mt-0.5">{order.priceHoldReasons!.join(' · ')}</div>}
                {order.priceApproval && <div className="mt-0.5">Note: “{order.priceApproval.note}” · {formatInstant(order.priceApproval.at)}</div>}
              </div>
            )}
            {(order.discountAmount ?? 0) > 0 && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-700">
                Discount after tax <b>{formatINR(order.discountAmount)}</b>
                {order.discountReason && ` · ${DISCOUNT_REASON_LABEL[order.discountReason]}`}
                {order.discountNote && `: ${order.discountNote}`}
              </div>
            )}

            <TableScroll label="Order lines" className="rounded-xl border border-slate-200/80">
              {/* A document's lines, read only: compact rows, no hover */}
              <Table density="compact" className="min-w-[720px]">
                <THead>
                  <TH>Item</TH>
                  <TH>Godown / Batch</TH>
                  <TH numeric>Requested</TH>
                  <TH numeric>Verified</TH>
                  <TH numeric>Rate</TH>
                  <TH numeric>GST</TH>
                  <TH numeric>Total</TH>
                </THead>
                <TBody>
                  {order.items.map((l) => (
                    <TR key={l.id} hover={false} className={cx('align-top', l.isDiscrepancy && 'bg-amber-50/70')}>
                      <TD>
                        <div className="flex items-center gap-1.5 font-medium text-slate-900">
                          <CodeChip code={l.item.shortCode} /> {l.item.name}
                        </div>
                        {l.isDiscrepancy && l.discrepancyReason && (
                          <div className="text-xs text-amber-800">
                            {discrepancyLabel(l.discrepancyReason)}
                            {l.discrepancyNotes ? ` — ${l.discrepancyNotes}` : ''}
                            {/* 0.1.0 (A7): on a wrong batch, what the godown picked */}
                            {l.pickedBatch && <span className="block">The godown picked {pickedBatchName(l) ?? 'another batch'}.</span>}
                          </div>
                        )}
                        {/* 0.1.0 (A10): the line's claim tag, and tag or change it */}
                        {l.claim && <ClaimTagNote claim={l.claim} className="mt-1" />}
                        <div className="mt-1">
                          <ClaimActions order={order} line={l} />
                        </div>
                      </TD>
                      <TD className="text-xs text-slate-600">
                        {shortGodown(l.godown.name)}
                        {l.batch && ` · ${batchLabel(l.batch)}`}
                        {/* 0.1.0 (A7): the batch chosen at billing, and why a short one is sold anyway */}
                        {l.chosenBatchId && <div className="text-slate-700">Batch chosen: {chosenBatchLabel(l) ?? 'at billing'}</div>}
                        {l.shelfNote && <div className="break-words text-amber-800">Short shelf life: {l.shelfNote}</div>}
                      </TD>
                      <TD numeric>
                        {formatQty(l.requestedQty, l.item.uomPrecision)} {l.item.primaryUom}
                      </TD>
                      <TD numeric>{l.verifiedQty == null ? '—' : formatQty(l.verifiedQty, l.item.uomPrecision)}</TD>
                      {/* The rate on one line; the reason for it under it, wrapped */}
                      <TD align="right" className="tabular-nums">
                        <span className="whitespace-nowrap">{formatRate(l.unitPrice)}</span>
                        {l.rateReason && (
                          <div className="text-[11px] text-amber-800">
                            {l.listPrice != null ? `${l.priceSource === 'CUSTOMER' || l.priceSource === 'CUSTOMER_RULE' ? 'customer' : 'list'} ${formatRate(l.listPrice)} · ` : 'no list price · '}
                            {RATE_REASON_LABEL[l.rateReason]}
                            {l.rateNote ? `: ${l.rateNote}` : ''}
                          </div>
                        )}
                      </TD>
                      <TD align="right">
                        {l.gstRate}%{order.isInterState && <div className="text-[11px] text-violet-600">IGST</div>}
                      </TD>
                      <TD numeric className="font-semibold">
                        {formatINR(l.lineTotal)}
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </TableScroll>

            <div className="grid gap-4 md:grid-cols-[1fr_auto]">
              <Panel title="Payment">
                {order.receipts.length === 0 && order.creditAmount === 0 && <div className="text-slate-500">{isInvoiced(order) ? '—' : 'Not invoiced yet.'}</div>}
                {order.receipts.map((r) => (
                  <div key={r.id} className="mb-1">
                    <div className="text-xs font-semibold text-slate-500">
                      {docNoText(r.receiptNo)} · {r.context === 'DELIVERY' ? 'on delivery' : r.context === 'COLLECTION' ? 'against bills' : 'at counter'} · {formatInstant(r.createdAt)}
                    </div>
                    {r.components.map((c, i) => (
                      <div key={i} className="flex justify-between tabular-nums">
                        <span>
                          {tenderLabel(c.mode)}
                          {c.reference && <span className="text-slate-400"> · {tenderRef(c)}</span>}
                        </span>
                        <span>{formatINR(c.amount)}</span>
                      </div>
                    ))}
                  </div>
                ))}
                {order.creditAmount > 0 && (
                  <div className="flex justify-between tabular-nums">
                    <span>On account{order.dueDate ? ` · due ${formatBusinessDate(order.dueDate)}` : ''}</span>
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
              <DocumentTotals {...totalsOf(order, order.isInterState)} />
            </div>

            {/* The order names its trip and vehicle; the trip itself (read by id, for those who may) has its status, route and distance */}
            {(trip || order.trip) && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-teal-200 bg-teal-50/60 px-3.5 py-2.5 text-xs text-teal-900">
                <Truck className="h-4 w-4" />
                <span className="font-semibold">{trip?.tripNumber ?? order.trip?.tripNumber}</span>
                {trip && <TripBadge status={trip.status} />}
                {trip?.routeName && <span>{trip.routeName}</span>}
                {order.tripStopPriority != null && <span>· Stop {order.tripStopPriority}</span>}
                {(trip?.vehicle.regNumber || order.vehicle?.regNumber) && <span>· {trip?.vehicle.regNumber || order.vehicle?.regNumber}</span>}
                {trip?.totalDistance != null && <span>· {trip.totalDistance} km</span>}
              </div>
            )}

            {order.receipts.flatMap((r) => r.components.filter((c) => c.cheque)).map((c, i) => (
              <div key={i} className="grid gap-3 sm:grid-cols-[220px_1fr]">
                <Photo src={c.cheque!.photoUrl} alt={`Cheque ${c.reference}`} className="h-32 w-full" />
                <Panel title="Cheque collected on delivery">
                  Cheque <b className="font-mono">{c.reference}</b> on {c.cheque!.bankName}, dated {formatBusinessDate(c.cheque!.chequeDate)} · <b>{formatINR(c.amount)}</b>
                  <div className="text-xs text-slate-500">Handed to the billing counter with the trip; not counted as cash.</div>
                </Panel>
              </div>
            ))}

            {order.podPhotoUrl && (
              <div className="grid gap-3 sm:grid-cols-[220px_1fr]">
                <Photo src={order.podPhotoUrl} alt="Proof of delivery" className="h-32 w-full" />
                <Panel title="Proof of delivery">
                  Received by <b>{order.podReceiverName}</b> at {order.deliveredAt && formatInstant(order.deliveredAt)}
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
                        <span className="rounded bg-slate-100 px-1.5 text-[11px] text-slate-600">{orderActionWords(e.action)}</span>
                        <span className="text-slate-400">{formatInstant(e.at)}</span>
                      </div>
                      <div className="mt-0.5 text-slate-600">{e.detail}</div>
                    </li>
                  ))}
                </ol>
              </div>
            )}
            {/* 0.2.0 part 5-20b: the order's dispatch trail (put on a trip, moved, taken off, delivered), with the dispatch book's permission */}
            <HistoryPanel of={{ kind: 'orderDispatch', id: order.id }} title="Dispatch history" className="rounded-xl border border-slate-200 p-3" />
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
        // D2-50: the payment checked by the dialog, then the review; only its Confirm settles the pickup. The service takes no
        // request key here: a repeat is refused by the order's state
        onConfirm={(p) =>
          void confirmFinal({
            ...counterCompleteReview({ orderNo, customer: order?.customer.name ?? '', total: order?.grandTotal ?? 0, payment: p }),
            send: () =>
              counter.mutateAsync(p, {
                onSuccess: async (r) => {
                  setPayOpen(false);
                  // 0.2.0 step 4-5: the sale completes at once; the invoice prints once Tally gives its number (the dialog waits for it)
                  toast.success(paidWords({ ...r, orderNo }, 'payment recorded'));
                  // The change due comes from the API's answer, not from the order
                  if (r.changeDue > 0) toast.info(`Return change: ${formatINR(r.changeDue)}`);
                  // The paid order read again, for the invoice to print
                  try {
                    setInvoice(await billing.order(r.id));
                  } catch (e) {
                    toast.error(e);
                  }
                },
              }),
          })
        }
      />
      <InvoiceModal order={invoice} onClose={() => setInvoice(null)} />
    </>
  );
}
