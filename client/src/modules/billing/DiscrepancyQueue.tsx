// Screen B.2: Discrepancy Resolution & Sales Adjustment (prd-requirements.md §2, frontend-ui-spec.md §4.2)
import { AlertTriangle, Ban, CheckCircle2, Plus, Replace, Send, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Combobox, tokenMatch } from '../../components/Combobox';
import { shortName } from '../../lib/format';
import { Badge, Button, CodeChip, EmptyState, NumberInput, PageHeader, PriorityBadge, SkeletonTable, cx } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { LoadFailed, Notice } from '../../components/messages';
import { useAction, useCreditCheck, useGodowns, useItemPicker, useItemViews, useOrder, useOrders } from '../../hooks/useApi';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { useBillingActions } from '../../hooks/useBillingActions';
import { lineAmounts, orderTotals, round3 } from '../../lib/calc';
import { formatDateTime, formatINR, formatQty } from '../../lib/format';
import { shortGodown } from '../../lib/godown';
import { DISCREPANCY_LABELS } from '../../domain/inventory';
import type { ItemView, OrderLineView, OrderView } from '../../domain/views';
import { toast } from '../../store/toast';
import { askNote } from '../../store/noteDialog';

interface EditLine {
  key: string;
  itemId: string;
  godownId: string;
  quantity: string;
  unitPrice: number;
  origin: OrderLineView | null;
  resolved: boolean;
}

let k = 0;
const newKey = () => `edit-${k++}`;

export default function DiscrepancyQueue() {
  const { data: orders = [], isLoading, error, refetch } = useOrders(['DISCREPANCY_FLAGGED']);
  return (
    <div>
      <PageHeader eyebrow="Billing" title="Discrepancy resolution" subtitle="Orders the godown pushed back. Adjust, substitute or split, then re-submit." />
      {error && orders.length === 0 ? (
        <LoadFailed error={error} onRetry={refetch} what="the flagged orders" />
      ) : isLoading ? (
        <SkeletonTable columns={5} rows={4} widths={[2.4, 1, 1, 1, 1.2]} label="Loading the flagged orders…" />
      ) : orders.length === 0 ? (
        <EmptyState icon={<CheckCircle2 className="h-7 w-7" />} title="No flagged orders" hint="When inventory flags a shortage, damage or wrong brand, the order lands here instantly — no paper loop." />
      ) : (
        <div className="space-y-4">
          {orders.map((o) => (
            <DiscrepancyCard key={`${o.id}:${o.updatedAt}`} order={o} />
          ))}
        </div>
      )}
    </div>
  );
}

/** Live register rows carry no lines: the full order is loaded before the form starts from its lines. */
function DiscrepancyCard({ order }: { order: OrderView }) {
  const needsLines = order.itemCount !== undefined;
  const { data: full, error, refetch } = useOrder(needsLines ? order.id : undefined);
  if (needsLines && !full && error) return <LoadFailed error={error} onRetry={refetch} what={`${order.orderNo}'s lines`} />;
  if (needsLines && !full) return <SkeletonTable columns={5} rows={3} widths={[2.4, 1, 1, 1, 1.2]} tableOnly label={`Loading ${order.orderNo}…`} />;
  return <DiscrepancyForm order={full ?? order} />;
}

/** The substitute picker: the catalogue searched on the server, items with free stock other than the flagged one. */
function SubstitutePicker({ exclude, onPick }: { exclude: string; onPick: (item: ItemView) => void }) {
  const [text, setText] = useState('');
  const searched = useDebouncedValue(text);
  const { data } = useItemPicker(searched);
  const options = (data?.rows ?? []).filter((i) => i.id !== exclude && i.totalAvailable > 0);
  return (
    <Combobox<ItemView>
      autoFocus
      options={options}
      value={null}
      getKey={(i) => i.id}
      getLabel={(i) => i.name}
      filter={(i, q) => tokenMatch(q, i.sku, i.name, i.shortCode ?? '')}
      onQueryChange={setText}
      placeholder="Search substitute SKU…"
      renderOption={(i) => (
        <div className="flex justify-between gap-2">
          <span>{i.name}</span>
          <span className="text-xs text-slate-500">
            {formatQty(i.totalAvailable, i.uomPrecision)} {i.primaryUom} free
          </span>
        </div>
      )}
      onSelect={onPick}
    />
  );
}

function DiscrepancyForm({ order }: { order: OrderView }) {
  const actor = useActor();
  const billing = useBillingActions();
  const { data: godowns = [] } = useGodowns();
  // Each line's item read by id, for its live stock by godown; a substitute keeps the picker's copy until its own read lands
  const [picked, setPicked] = useState<ReadonlyMap<string, ItemView>>(new Map());
  const [subFor, setSubFor] = useState<string | null>(null);
  const [lines, setLines] = useState<EditLine[]>(() =>
    order.items.map((l) => ({
      key: l.id,
      itemId: l.itemId,
      godownId: l.godownId,
      quantity: String(l.requestedQty),
      unitPrice: l.unitPrice,
      origin: l,
      resolved: !l.isDiscrepancy,
    })),
  );
  const loaded = useItemViews(lines.map((l) => l.itemId));
  const itemById = useMemo(() => new Map([...picked, ...loaded.items]), [picked, loaded.items]);
  // Each write shows to those its route lets through: POST /orders/:id/cancel, PUT /orders/:id/adjust
  const mayCancel = actor.can(DESK_ACCESS.orderCancel);
  const mayResubmit = actor.can(DESK_ACCESS.orderAdjust);

  const resubmit = useAction(() =>
    billing.adjustOrder(
      order.id,
      {
        resubmitToInventory: true,
        adjustedItems: lines
          .filter((l) => Number(l.quantity) > 0)
          // A3: a kept line keeps billing's reason for its rate; a substitute is priced at the order's level.
          .map((l) => ({ ...(l.origin && { lineId: l.origin.id, rateReason: l.origin.rateReason ?? null, rateNote: l.origin.rateNote ?? null }), itemId: l.itemId, godownId: l.godownId, quantity: Number(l.quantity), unitPrice: l.unitPrice })),
      },
      actor.id,
    ),
  );
  const cancel = useAction((reason: string) => billing.cancelOrder(order.id, reason, actor.id));

  /** Stock this order already holds counts as available to itself on re-submit. */
  const availableFor = (itemId: string, godownId: string) => {
    const item = itemById.get(itemId);
    const pool = item?.stock.find((s) => s.godownId === godownId)?.available ?? 0;
    const own = order.items.filter((l) => l.itemId === itemId && l.godownId === godownId).reduce((s, l) => s + l.reservedQty, 0);
    return round3(pool + own);
  };

  const demand = new Map<string, number>();
  for (const l of lines) demand.set(`${l.itemId}|${l.godownId}`, round3((demand.get(`${l.itemId}|${l.godownId}`) ?? 0) + (Number(l.quantity) || 0)));

  const valid = lines.filter((l) => Number(l.quantity) > 0 && itemById.has(l.itemId));
  const totals = orderTotals(valid.map((l) => lineAmounts(Number(l.quantity), l.unitPrice, itemById.get(l.itemId)!.gstRate, order.isInterState)), 0, order.discountAmount ?? 0);
  const overStock = lines.some((l) => (demand.get(`${l.itemId}|${l.godownId}`) ?? 0) > availableFor(l.itemId, l.godownId));
  const unresolved = lines.some((l) => !l.resolved);
  const customer = order.customer;
  // The receivables service's own credit check with the re-submitted total
  const { data: credit } = useCreditCheck(customer.id, totals.grandTotal, order.paymentMode === 'CREDIT');
  const willHold =
    !!credit && credit.applies && credit.stage === 'BLOCK' && !(order.creditOverrideApproved && order.creditApprovedAmount != null && totals.grandTotal <= order.creditApprovedAmount);
  // Every line's item (its stock and GST) before the form: never a revised total without some of its lines
  const missing = lines.some((l) => !itemById.has(l.itemId));
  // Items this book's catalogue does not have (404): the lines cannot be adjusted, but the order can still be cancelled
  const gone = order.items.filter((l) => loaded.notFound.has(l.itemId));
  if (missing && gone.length && !loaded.error) {
    return (
      <section className="card space-y-3 border-alert-200 p-5">
        <Notice>
          {order.orderNo}, {order.customer.name}: {gone.length === 1 ? 'an item on it is' : 'items on it are'} not in this book’s item catalogue (
          {gone.map((l) => `${l.item?.sku ?? l.itemId} ${l.item?.name ?? ''}`.trim()).join(', ')}), so its lines cannot be adjusted or re-submitted here.{mayCancel ? ' Cancel it, and raise a new order with items the catalogue has.' : ''}
        </Notice>
        {mayCancel && (
          <div className="flex justify-end">
            <Button
              variant="ghost"
              className="text-rose-600"
              busy={cancel.isPending}
              busyLabel="Cancelling…"
              onClick={async () => {
                const reason = await askNote({ title: `Cancel ${order.orderNo}?`, message: 'Its reserved stock is released.', label: 'Reason for cancelling', required: false, confirmLabel: 'Cancel order', tone: 'danger' });
                if (reason !== null) cancel.mutate(reason, { onSuccess: () => toast.success(`${order.orderNo} cancelled; stock released.`) });
              }}
            >
              <Ban className="h-4 w-4" /> Cancel order
            </Button>
          </div>
        )}
      </section>
    );
  }
  if (missing && loaded.error) return <LoadFailed error={loaded.error} onRetry={loaded.refetch} what={`the stock for ${order.orderNo}'s lines`} />;
  if (missing && loaded.loading) return <SkeletonTable columns={5} rows={3} widths={[2.4, 1, 1, 1, 1.2]} tableOnly label={`Loading ${order.orderNo}…`} />;
  if (missing) return <Notice>{order.orderNo}, {order.customer.name}: its items’ stock cannot be read with this role, so its lines cannot be adjusted here.</Notice>;

  const patch = (key: string, p: Partial<EditLine>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l)));
  const addAfter = (key: string, line: Omit<EditLine, 'key'>) =>
    setLines((ls) => {
      const i = ls.findIndex((l) => l.key === key);
      const next = [...ls];
      next.splice(i + 1, 0, { ...line, key: newKey() });
      return next;
    });
  const priceAtLevel = (item: ItemView) => item.prices[order.priceLevel] ?? item.mrp;

  return (
    <section className="card overflow-hidden border-alert-200">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-alert-200 bg-alert-50 px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-base font-semibold">{order.orderNo}</span>
          <PriorityBadge priority={order.priority} />
          <span className="font-semibold">{customer.name}</span>
          <Badge tone="amber">
            <AlertTriangle className="h-3 w-3" /> Flagged {order.discrepancyFlaggedAt && formatDateTime(order.discrepancyFlaggedAt)}
          </Badge>
        </div>
        <div className="text-xs text-slate-500">
          Flagged by <b>{order.inventoryChecker ? shortName(order.inventoryChecker.fullName) : 'Godown'}</b> · Original total {formatINR(order.grandTotal)}
        </div>
      </header>

      <div className="divide-y divide-slate-100">
        {lines.map((l) => {
          const item = itemById.get(l.itemId);
          if (!item) return null;
          const o = l.origin;
          const flagged = o?.isDiscrepancy;
          const shortfall = o ? round3(o.requestedQty - (o.verifiedQty ?? 0)) : 0;
          const avail = availableFor(l.itemId, l.godownId);
          const over = (demand.get(`${l.itemId}|${l.godownId}`) ?? 0) > avail;
          return (
            <div key={l.key} className={cx('px-4 py-3', flagged && !l.resolved && 'bg-rose-50/40', flagged && l.resolved && 'bg-emerald-50/30')}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900">
                    <CodeChip code={item.shortCode} /> {item.name} <span className="font-mono text-xs font-normal text-slate-400">{item.sku}</span>
                    {!o && <Badge tone="blue" className="ml-2">Added</Badge>}
                  </div>
                  <div className="text-xs text-slate-500">
                    {shortGodown(godowns.find((g) => g.id === l.godownId)?.name ?? '')} · {formatINR(l.unitPrice)} · {item.gstRate}% GST · available to this order:{' '}
                    {formatQty(avail, item.uomPrecision)} {item.primaryUom}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <NumberInput
                    min={0}
                    className={cx('w-24 text-right tabular-nums', over && 'border-amber-400 bg-amber-50')}
                    value={l.quantity}
                    onChange={(e) => patch(l.key, { quantity: e.target.value, resolved: true })}
                    aria-label="Quantity"
                  />
                  <span className="w-10 text-sm text-slate-500">{item.primaryUom}</span>
                  <button type="button" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} className="rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600" aria-label="Remove line">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {flagged && o && (
                <div className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
                  <div className="flex flex-wrap gap-x-4">
                    <span>
                      <b>Issue:</b> {o.discrepancyReason ? DISCREPANCY_LABELS[o.discrepancyReason] : '—'}
                    </span>
                    <span>
                      <b>Requested:</b> {formatQty(o.requestedQty, item.uomPrecision)} · <b>Found sound:</b> {formatQty(o.verifiedQty ?? 0, item.uomPrecision)}
                    </span>
                  </div>
                  {o.discrepancyNotes && <div className="mt-0.5 italic">“{o.discrepancyNotes}”</div>}
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button size="sm" variant="success" offline="ok" onClick={() => patch(l.key, { quantity: String(o.verifiedQty ?? 0), resolved: true })}>
                      <CheckCircle2 className="h-3.5 w-3.5" /> Accept inventory qty (change to {formatQty(o.verifiedQty ?? 0, item.uomPrecision)})
                    </Button>
                    {shortfall > 0 &&
                      item.stock
                        .filter((s) => s.godownId !== l.godownId)
                        .map((s) => {
                          const free = round3(availableFor(item.id, s.godownId) - (demand.get(`${item.id}|${s.godownId}`) ?? 0));
                          const take = Math.min(shortfall, free);
                          if (take <= 0) return null;
                          return (
                            <Button
                              offline="ok"
                              key={s.godownId}
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                patch(l.key, { quantity: String(o.verifiedQty ?? 0), resolved: true });
                                addAfter(l.key, { itemId: item.id, godownId: s.godownId, quantity: String(take), unitPrice: l.unitPrice, origin: null, resolved: true });
                              }}
                            >
                              <Plus className="h-3.5 w-3.5" /> Split {formatQty(take, item.uomPrecision)} from {shortGodown(godowns.find((g) => g.id === s.godownId)?.name ?? '')}
                            </Button>
                          );
                        })}
                    <Button size="sm" variant="secondary" onClick={() => setSubFor(subFor === l.key ? null : l.key)}>
                      <Replace className="h-3.5 w-3.5" /> Substitute item
                    </Button>
                  </div>
                  {subFor === l.key && (
                    <div className="mt-2 max-w-lg">
                      <SubstitutePicker
                        exclude={item.id}
                        onPick={(sub) => {
                          setPicked((m) => new Map(m).set(sub.id, sub));
                          const godown = sub.stock.find((s) => s.godownId === l.godownId && s.available > 0) ?? sub.stock.find((s) => s.available > 0)!;
                          patch(l.key, { quantity: String(o.verifiedQty ?? 0), resolved: true });
                          addAfter(l.key, {
                            itemId: sub.id,
                            godownId: godown.godownId,
                            quantity: String(Math.min(shortfall, godown.available)),
                            unitPrice: priceAtLevel(sub),
                            origin: null,
                            resolved: true,
                          });
                          setSubFor(null);
                          toast.info(`Added ${sub.name} as a substitute — confirm the quantity with the customer.`);
                        }}
                      />
                    </div>
                  )}
                </div>
              )}
              {over && <div className="mt-1 text-xs text-amber-700">Quantity exceeds what this godown can supply.</div>}
            </div>
          );
        })}
      </div>

      <footer className="flex flex-wrap items-end justify-between gap-3 border-t border-slate-100 bg-slate-50/70 px-5 py-3.5">
        <div className="text-sm">
          <div className="text-slate-500">
            Revised total <b className="text-lg text-slate-900 tabular-nums">{formatINR(totals.grandTotal)}</b>{' '}
            <span className="text-xs">({formatINR(totals.subtotal)} + GST {formatINR(totals.cgstAmount + totals.sgstAmount + totals.igstAmount)})</span>
          </div>
          {willHold && credit && <div className="mt-1 text-xs font-semibold text-rose-700">Credit blocked ({credit.reasons[0]}) — re-submitting will route this order to the supervisor.</div>}
          {unresolved && <div className="mt-1 text-xs text-amber-700">Resolve each flagged line (accept, split, substitute or edit) before re-submitting.</div>}
        </div>
        <div className="flex flex-wrap gap-2">
          {mayCancel && (
          <Button
            variant="ghost"
            className="text-rose-600"
            busy={cancel.isPending}
            busyLabel="Cancelling…"
            onClick={async () => {
              const reason = await askNote({ title: `Cancel ${order.orderNo}?`, message: 'Its reserved stock is released.', label: 'Reason for cancelling', required: false, confirmLabel: 'Cancel order', tone: 'danger' });
              if (reason !== null) cancel.mutate(reason, { onSuccess: () => toast.success(`${order.orderNo} cancelled; stock released.`) });
            }}
          >
            <Ban className="h-4 w-4" /> Cancel order
          </Button>
          )}
          {mayResubmit && (
          <Button
            disabled={unresolved || overStock || valid.length === 0}
            busy={resubmit.isPending}
            busyLabel="Re-submitting…"
            onClick={() => resubmit.mutate(undefined, { onSuccess: (r) => (r.status === 'CREDIT_HOLD' ? toast.warning(r.message) : toast.success(r.message)) })}
          >
            <Send className="h-4 w-4" /> Re-submit to Inventory
          </Button>
          )}
        </div>
      </footer>
    </section>
  );
}
