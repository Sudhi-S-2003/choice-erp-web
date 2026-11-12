// Screen B.1: High-Speed Order Intake & Line Items (prd-requirements.md §2, frontend-ui-spec.md §4.1)
import { AlertTriangle, Banknote, BadgePercent, Copy, Flame, Globe2, Save, Send, Split, Trash2, X } from 'lucide-react';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Combobox, tokenMatch } from '../../components/Combobox';
import { DormantBadge, ItemFilters } from '../../components/ItemFilters';
import { Badge, Button, CodeChip, CreditStageBadge, Modal, Segmented, StatusBadge, cx } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useAction, useCustomerPrices, useCustomers, useGodowns, useItems, useNumbering, useOrder, useOrders, usePricePreview, useSettings } from '../../hooks/useApi';
import { lineAmounts, orderTotals, round2, round3 } from '../../lib/calc';
import { formatDate, formatDateTime, formatINR, formatLedger, formatQty, formatSigned } from '../../lib/format';
import { shortGodown } from '../../lib/godown';
import { placeOfSupplyLabel } from '../../lib/gstStates';
import { api } from '../../services/api';
import { CHANNEL_LABEL, CHANNEL_SERIES, CHANNELS, channelPriceLevel } from '../../services/channels';
import { assessCredit } from '../../services/credit';
import { filterItems, type ItemFilter } from '../../services/itemMaster';
import { rankItems } from '../../services/lookups';
import type { CreditCheck } from '../../services/orders';
import { DISCOUNT_REASONS, DISCOUNT_REASON_LABEL, LEVEL_LABEL, RATE_REASONS, RATE_REASON_LABEL, limitText, type LineCheck, type PriceCheckInput } from '../../services/pricing';
import type { CustomerView, ItemView, OrderView } from '../../services/views';
import { useDraftOrder, type DraftLine } from '../../store/draftOrder';
import { toast } from '../../store/toast';
import type { Channel, DiscountReason, PaymentMode, PriceLevel, RateReason } from '../../types';
import { CreditPanel, InvoiceModal, NearExpiryChip, PaymentModal, StockGlance, TotalsBlock, type CounterPayment } from './shared';

const PRICE_LEVELS: PriceLevel[] = ['INSTITUTIONAL', 'Cash & Carry', 'Retail', 'Lulu', 'MRP'];
const DAY_MS = 24 * 60 * 60 * 1000;
const isoDay = (offset = 0) => new Date(Date.now() + offset * DAY_MS).toLocaleDateString('en-CA');

interface ComputedLine extends DraftLine {
  item: ItemView | null;
  qty: number;
  price: number;
  amounts: ReturnType<typeof lineAmounts> | null;
  /** Requested beyond what the line's godown can supply (summed across lines for the same item+godown). */
  overBy: number;
}

export default function OrderEntry() {
  const draft = useDraftOrder();
  const actor = useActor();
  const navigate = useNavigate();
  const { data: customers = [] } = useCustomers('');
  const { data: items = [] } = useItems('');
  const { data: godowns = [] } = useGodowns();
  const { data: settings } = useSettings();
  const { data: recentOrders = [] } = useOrders();
  const customerRef = useRef<HTMLInputElement>(null);
  const refs = useRef<Record<string, HTMLInputElement | null>>({});
  const [focusNext, setFocusNext] = useState<string | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const [requestNote, setRequestNote] = useState('');
  const [result, setResult] = useState<(OrderView & { creditCheck: CreditCheck | null }) | null>(null);
  const [invoice, setInvoice] = useState<OrderView | null>(null);
  const { data: numbering = [] } = useNumbering();
  // A2: brand / category filters and "Show dormant" for the product search (dormant items hidden by default).
  const [itemFilter, setItemFilter] = useState<ItemFilter>({});
  const searchable = useMemo(() => filterItems(items, { ...itemFilter, showDormant: !!itemFilter.showDormant }), [items, itemFilter]);
  // C1: editing a submitted order (anything before release) instead of a new order or a draft.
  const editing = !!draft.orderId && !!draft.editStatus && draft.editStatus !== 'DRAFT';
  const { data: editedOrder } = useOrder(editing ? draft.orderId! : undefined);
  const lineIds = useMemo(() => new Set(editedOrder?.items.map((l) => l.id) ?? []), [editedOrder]);
  /** Stock the edited order already holds counts as available to its own lines. */
  const ownReserved = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of editedOrder?.items ?? []) m.set(`${l.itemId}|${l.godownId}`, round3((m.get(`${l.itemId}|${l.godownId}`) ?? 0) + l.reservedQty));
    return m;
  }, [editedOrder]);

  const customer = customers.find((c) => c.id === draft.customerId) ?? null;
  // A2: the channel picks the invoice series; billing may bill one order on another channel, with a reason.
  const channel: Channel | null = draft.channel ?? customer?.channel ?? null;
  const channelChanged = !!customer && !!channel && channel !== customer.channel;
  const seriesPrefixOf = (ch: Channel) => numbering.find((r) => r.key === CHANNEL_SERIES[ch])?.prefix ?? '';
  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const interState = !!customer && !!settings && customer.stateCode !== settings.companyStateCode;
  const wantedBy = draft.wantedBy || isoDay(draft.deliveryRequired ? 1 : 0);

  // ---- derived lines & totals --------------------------------------------------------
  const lines: ComputedLine[] = useMemo(() => {
    const base = draft.lines.map((l) => {
      const item = l.itemId ? itemById.get(l.itemId) ?? null : null;
      const qty = Number(l.quantity) || 0;
      const price = Number(l.unitPrice) || 0;
      return { ...l, item, qty, price, amounts: item && qty > 0 ? lineAmounts(qty, price, item.gstRate, interState) : null, overBy: 0 };
    });
    const demand = new Map<string, number>();
    for (const l of base) if (l.item) demand.set(`${l.itemId}|${l.godownId}`, round3((demand.get(`${l.itemId}|${l.godownId}`) ?? 0) + l.qty));
    for (const l of base) {
      if (!l.item) continue;
      const avail = round3((l.item.stock.find((s) => s.godownId === l.godownId)?.available ?? 0) + (ownReserved.get(`${l.itemId}|${l.godownId}`) ?? 0));
      l.overBy = Math.max(0, round3((demand.get(`${l.itemId}|${l.godownId}`) ?? 0) - avail));
    }
    return base;
  }, [draft.lines, itemById, interState, ownReserved]);

  const validLines = lines.filter((l) => l.item && l.qty > 0);
  // A3: the invoice discount comes after tax (GST stays on the full taxable value).
  const discount = round2(Math.max(0, Number(draft.discountAmount) || 0));
  const totals = orderTotals(validLines.map((l) => l.amounts!), 0, discount);
  const stockBlocked = validLines.some((l) => l.overBy > 0);
  // A3: customer prices for this customer, and the server's live check of every rate and the discount (reasons
  // needed, holds, margin warnings). Billing gets flags only; cost and margin % come back only for those roles.
  const { data: customerPriceRows = [] } = useCustomerPrices(draft.customerId);
  const customerPrice = useMemo(() => new Map(customerPriceRows.map((p) => [p.itemId, p.unitPrice])), [customerPriceRows]);
  const previewInput: PriceCheckInput | null = useMemo(
    () =>
      customer && validLines.length
        ? {
            customerId: customer.id,
            priceLevel: draft.priceLevel,
            items: validLines.map((l) => ({ lineId: l.key, itemId: l.itemId!, quantity: l.qty, unitPrice: l.price, rateReason: l.rateReason ?? null, rateNote: l.rateNote ?? null })),
            discountAmount: discount,
            discountReason: draft.discountReason,
            discountNote: draft.discountNote,
          }
        : null,
    [customer, validLines, draft.priceLevel, discount, draft.discountReason, draft.discountNote],
  );
  const { data: priceCheck } = usePricePreview(previewInput, actor.id, actor.role);
  const lineCheck = (key: string): LineCheck | undefined => priceCheck?.lines.find((x) => x.lineId === key);
  const pricesReady = !previewInput || (!!priceCheck && priceCheck.missing.length === 0);
  // An edit already approved for these prices is not held again (the service checks the approval exactly).
  const priceHold = !!previewInput && !!priceCheck?.needsApproval && !(editing && editedOrder?.priceApproval);
  const credit = customer && settings ? assessCredit(customer, customer.standing.bills, settings, totals.grandTotal, draft.paymentMode) : null;
  const coveredByOverride = !!editedOrder?.creditOverrideApproved && editedOrder.creditApprovedAmount != null && totals.grandTotal <= editedOrder.creditApprovedAmount;
  const creditRechecked = !editing || !editedOrder || totals.grandTotal > editedOrder.grandTotal || editedOrder.status === 'CREDIT_HOLD' || editedOrder.status === 'DISCREPANCY_FLAGGED';
  const willHold = !!credit && credit.applies && credit.stage === 'BLOCK' && validLines.length > 0 && creditRechecked && !coveredByOverride;
  const canSubmit = !!customer && validLines.length > 0 && !stockBlocked && (!channelChanged || draft.channelReason.trim().length >= 3) && pricesReady;

  // Blueprint Module B: duplicate warning for the same customer & items inside 24 hours.
  const duplicate = useMemo(() => {
    if (!customer || validLines.length === 0) return null;
    const ids = [...new Set(validLines.map((l) => l.itemId))].sort().join(',');
    return (
      recentOrders.find(
        (o) =>
          o.id !== draft.orderId &&
          o.customerId === customer.id &&
          o.status !== 'CANCELLED' &&
          Date.now() - new Date(o.createdAt).getTime() < DAY_MS &&
          [...new Set(o.items.map((l) => l.itemId))].sort().join(',') === ids,
      ) ?? null
    );
  }, [customer, validLines, recentOrders, draft.orderId]);

  // ---- focus management for Enter-to-advance ------------------------------------------
  useEffect(() => {
    if (!focusNext) return;
    const el = refs.current[focusNext];
    if (el) {
      el.focus();
      setFocusNext(null);
    }
  });

  // A3: the price that applies — the customer's own price, else the order's level; an item with no price stays blank
  // for billing to type (with a reason).
  const priceFor = useCallback(
    (item: ItemView, level: PriceLevel, own: Map<string, number> = customerPrice) => {
      const p = own.get(item.id) ?? item.prices[level];
      return p ? String(p) : '';
    },
    [customerPrice],
  );
  const repriced = (level: PriceLevel, own: Map<string, number> = customerPrice) =>
    draft.lines.map((l) => {
      const item = l.itemId ? itemById.get(l.itemId) : null;
      return item ? { ...l, unitPrice: priceFor(item, level, own), rateReason: null, rateNote: '' } : l;
    });

  const selectCustomer = async (c: CustomerView) => {
    const delivery = c.customerType !== 'WALKIN';
    const level = channelPriceLevel(c, c.channel);
    const own = new Map((await api.customerPrices(c.id)).map((p) => [p.itemId, p.unitPrice]));
    draft.set({
      customerId: c.id,
      channel: null,
      channelReason: '',
      priceLevel: level,
      paymentMode: c.creditLimit > 0 ? 'CREDIT' : 'CASH',
      deliveryRequired: delivery,
      wantedBy: isoDay(delivery ? 1 : 0),
      lines: repriced(level, own),
    });
    setRequestNote('');
    const first = draft.lines[0];
    if (first) setFocusNext(`${first.key}:item`);
  };

  const changePriceLevel = (level: PriceLevel) => draft.set({ priceLevel: level, lines: repriced(level) });

  /** A2: another channel for this order resets the price level to that channel's default (A3: Lulu → the Lulu list). */
  const changeChannel = (next: Channel) => {
    if (!customer) return;
    const level = channelPriceLevel(customer, next);
    draft.set({
      channel: next === customer.channel ? null : next,
      channelReason: next === customer.channel ? '' : draft.channelReason,
      priceLevel: level,
      lines: repriced(level),
    });
  };

  const changeGodown = (godownId: string) => draft.set({ godownId, lines: draft.lines.map((l) => (l.itemId ? l : { ...l, godownId })) });

  const advanceFromRate = (key: string) => {
    const idx = draft.lines.findIndex((l) => l.key === key);
    const nextLine = draft.lines[idx + 1];
    if (nextLine) setFocusNext(`${nextLine.key}:item`);
    else setFocusNext(`${draft.addLine(key)}:item`);
  };

  const splitLine = (line: ComputedLine) => {
    if (!line.item) return;
    const here = line.item.stock.find((s) => s.godownId === line.godownId)!;
    const usedElsewhereHere = round3(
      lines.filter((l) => l.key !== line.key && l.itemId === line.itemId && l.godownId === line.godownId).reduce((s, l) => s + l.qty, 0),
    );
    const keep = Math.max(0, round3(here.available - usedElsewhereHere));
    let remaining = round3(line.qty - keep);
    const additions: Partial<DraftLine>[] = [];
    for (const other of line.item.stock.filter((s) => s.godownId !== line.godownId && s.available > 0)) {
      const already = lines.filter((l) => l.itemId === line.itemId && l.godownId === other.godownId).reduce((s, l) => s + l.qty, 0);
      const take = Math.min(remaining, round3(other.available - already));
      if (take <= 0) continue;
      additions.push({ itemId: line.itemId, godownId: other.godownId, quantity: String(take), unitPrice: line.unitPrice });
      remaining = round3(remaining - take);
    }
    if (keep > 0) draft.updateLine(line.key, { quantity: String(keep) });
    else draft.removeLine(line.key);
    let after = line.key;
    for (const a of additions) after = draft.addLine(after, a);
    const name = (id: string) => shortGodown(godowns.find((g) => g.id === id)?.name ?? '');
    const parts = [keep > 0 ? `${keep} from ${name(line.godownId)}` : null, ...additions.map((a) => `${a.quantity} from ${name(a.godownId!)}`)].filter(Boolean);
    if (remaining > 0) toast.warning(`Allocated ${parts.join(' + ')}. ${remaining} ${line.item.primaryUom} short across both godowns — confirm a reduced quantity with the customer.`);
    else toast.info(`Split: ${parts.join(' + ')}.`);
  };

  // ---- actions ----------------------------------------------------------------------
  const payload = (submitToInventory: boolean) => ({
    orderId: draft.orderId ?? undefined,
    customerId: draft.customerId,
    channel: channel ?? undefined,
    channelReason: channelChanged ? draft.channelReason.trim() : undefined,
    priceLevel: draft.priceLevel,
    deliveryRequired: draft.deliveryRequired,
    paymentMode: draft.paymentMode,
    priority: draft.priority,
    wantedBy,
    creditRequestNote: requestNote.trim() || undefined,
    ...discountPayload(),
    submitToInventory,
    items: validLines.map((l) => ({ itemId: l.itemId!, godownId: l.godownId, quantity: l.qty, unitPrice: l.price, ...reasonOf(l) })),
  });
  /** A3: a line's rate reason travels only when its rate differs from the price that applies. */
  function reasonOf(l: ComputedLine) {
    const needs = lineCheck(l.key)?.needsReason ?? !!l.rateReason;
    return needs ? { rateReason: l.rateReason ?? null, rateNote: l.rateNote?.trim() || null } : { rateReason: null, rateNote: null };
  }
  function discountPayload() {
    return { discountAmount: discount, discountReason: discount > 0 ? draft.discountReason : null, discountNote: discount > 0 ? draft.discountNote.trim() || undefined : undefined };
  }

  const submit = useAction((submitToInventory: boolean) => api.createOrder(payload(submitToInventory), actor.id));
  const saveEdit = useAction(() =>
    api.adjustOrder(
      draft.orderId!,
      {
        resubmitToInventory: true,
        priceLevel: draft.priceLevel,
        creditRequestNote: requestNote.trim() || undefined,
        ...discountPayload(),
        adjustedItems: validLines.map((l) => ({ ...(lineIds.has(l.key) && { lineId: l.key }), itemId: l.itemId!, godownId: l.godownId, quantity: l.qty, unitPrice: l.price, ...reasonOf(l) })),
      },
      actor.id,
    ),
  );
  const onSaveEdit = () => {
    if (!canSubmit || saveEdit.isPending) return;
    const no = draft.editOrderNo;
    saveEdit.mutate(undefined, {
      onSuccess: (r) => {
        if (r.status === 'CREDIT_HOLD' || r.status === 'PRICE_HOLD') toast.warning(`${no}: ${r.message}`);
        else toast.success(`${no}: ${r.message}`);
        setRequestNote('');
        draft.reset();
        navigate('/billing/orders');
      },
    });
  };
  const counterSale = useAction((p: CounterPayment) => api.counterSale(payload(false), p, actor.id));

  const onSubmit = () => {
    if (!canSubmit || submit.isPending) return;
    submit.mutate(true, {
      onSuccess: (o) => {
        setResult(o);
        setRequestNote('');
        draft.reset();
      },
    });
  };

  const onSaveDraft = () =>
    submit.mutate(false, {
      onSuccess: (o) => {
        toast.success(`Draft ${o.orderNo} saved.`);
        draft.reset();
      },
    });

  // ---- global shortcuts: F2/Ctrl+K customer, F4/Ctrl+Enter submit --------------------
  const submitRef = useRef(onSubmit);
  submitRef.current = editing ? onSaveEdit : onSubmit;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F2' || (e.ctrlKey && e.key.toLowerCase() === 'k')) {
        e.preventDefault();
        customerRef.current?.focus();
      } else if (e.key === 'F4' || (e.ctrlKey && e.key === 'Enter')) {
        e.preventDefault();
        submitRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="mb-1 text-xs font-semibold uppercase tracking-wider text-brand-600">Billing · B.1</div>
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight">
            {editing ? (
              <>
                Edit {draft.editOrderNo} {editedOrder && <StatusBadge status={editedOrder.status} />}
              </>
            ) : draft.orderId ? (
              'Edit draft order'
            ) : (
              'New sales order'
            )}
          </h1>
          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-slate-500">
            <span className="kbd">F2</span> customer <span className="kbd">Enter</span> next field <span className="kbd">F4</span> submit
          </p>
        </div>
        {draft.orderId && (
          <Button variant="ghost" size="sm" onClick={draft.reset}>
            <X className="h-3.5 w-3.5" /> {editing ? 'Discard changes' : 'Discard draft edits'}
          </Button>
        )}
      </div>

      {editing && editedOrder && (
        <Alert tone="amber" icon={<AlertTriangle className="h-4 w-4" />}>
          <b>Editing a submitted order.</b> Changed and new lines go back to the godown to pick; untouched lines keep their pick verification.
          {editedOrder.onLoadingTruck && ` It stays on ${editedOrder.trip?.tripNumber}, and security re-checks it before the trip can be released.`} A higher total re-runs the credit check
          {editedOrder.creditApprovedAmount != null && ` (the supervisor approved up to ${formatINR(editedOrder.creditApprovedAmount)})`}. Customer, terms and fulfilment stay as raised.
        </Alert>
      )}

      {/* ---------- Customer & terms ---------- */}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <section className="card space-y-4 p-5">
          <div>
            <span className="label">Customer</span>
            {editing && customer ? (
              <div className="input flex h-11 items-center bg-slate-50 text-base font-semibold text-slate-900">{customer.name}</div>
            ) : (
            <Combobox<CustomerView>
              ref={customerRef}
              autoFocus={!draft.customerId}
              options={customers}
              value={customer}
              getKey={(c) => c.id}
              getLabel={(c) => c.name}
              filter={(c, q) => tokenMatch(q, c.name, c.phone, c.gstin, c.area, c.code)}
              onSelect={selectCustomer}
              placeholder="Search name, phone, GSTIN or area…"
              inputClassName="h-11 text-base"
              renderOption={(c) => (
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-slate-900">{c.name}</div>
                    <div className="text-xs text-slate-500">
                      {c.area} · {c.phone} {c.gstin ? `· ${c.gstin}` : ''}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-0.5">
                    <span className="text-xs tabular-nums text-slate-600">{formatLedger(c.currentOutstanding)}</span>
                    {c.creditLimit > 0 && <CreditStageBadge stage={c.standing.stage} />}
                  </div>
                </div>
              )}
            />
            )}
            {customer && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                <Badge tone="slate">{customer.customerType}</Badge>
                <Badge tone="indigo">{customer.owner ? `Owner: ${customer.owner.name}` : 'Unassigned'}</Badge>
                {interState ? (
                  <Badge tone="violet">
                    <Globe2 className="h-3 w-3" /> Inter-state · IGST · {placeOfSupplyLabel(customer.stateCode)}
                  </Badge>
                ) : (
                  <Badge tone="slate">POS {placeOfSupplyLabel(customer.stateCode)} · CGST + SGST</Badge>
                )}
                <span className="truncate">
                  {customer.address} · {customer.phone}
                </span>
              </div>
            )}
          </div>

          {customer && channel && (
            <div>
              <span className="label">Channel · invoice series</span>
              <fieldset disabled={editing} className={cx('contents', editing && '[&>div]:opacity-60')}>
                <Segmented<Channel>
                  value={channel}
                  onChange={changeChannel}
                  options={CHANNELS.map((ch) => ({
                    value: ch,
                    label: `${CHANNEL_LABEL[ch]} · ${seriesPrefixOf(ch)}`,
                  }))}
                />
              </fieldset>
              {channelChanged ? (
                <input
                  className={cx('input mt-2', draft.channelReason.trim().length < 3 && 'border-amber-400')}
                  placeholder={`Reason for billing as ${CHANNEL_LABEL[channel]} (customer's channel is ${CHANNEL_LABEL[customer.channel]})`}
                  value={draft.channelReason}
                  disabled={editing}
                  onChange={(e) => draft.set({ channelReason: e.target.value })}
                />
              ) : (
                <p className="mt-1 text-xs text-slate-500">
                  The customer's channel. Changing it for this order needs a reason and is audited; the price level resets to the channel's default.
                </p>
              )}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <label>
              <span className="label">Price level</span>
              <select className="input" value={draft.priceLevel} onChange={(e) => changePriceLevel(e.target.value as PriceLevel)}>
                {PRICE_LEVELS.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </label>
            <fieldset disabled={editing} className={cx('contents', editing && '[&>div]:opacity-60')}>
            <div>
              <span className="label">Payment terms</span>
              <Segmented<PaymentMode>
                value={draft.paymentMode}
                onChange={(v) => draft.set({ paymentMode: v })}
                options={[
                  ...(customer && customer.creditLimit <= 0 ? [] : [{ value: 'CREDIT' as PaymentMode, label: 'Credit' }]),
                  { value: 'CASH', label: draft.deliveryRequired ? 'Cash (COD)' : 'Cash' },
                  { value: 'UPI', label: draft.deliveryRequired ? 'UPI (COD)' : 'UPI' },
                ]}
              />
            </div>
            <div>
              <span className="label">Fulfilment</span>
              <Segmented<boolean>
                value={draft.deliveryRequired}
                onChange={(v) => draft.set({ deliveryRequired: v, wantedBy: isoDay(v ? 1 : 0) })}
                options={[
                  { value: true, label: 'Route delivery' },
                  { value: false, label: 'Counter pickup' },
                ]}
              />
            </div>
            <div>
              <span className="label">Source godown</span>
              <Segmented<string> value={draft.godownId} onChange={changeGodown} options={godowns.map((g) => ({ value: g.id, label: shortGodown(g.name) }))} />
            </div>
            <div>
              <span className="label">Priority</span>
              <Segmented
                value={draft.priority}
                onChange={(v) => draft.set({ priority: v })}
                options={[
                  { value: 'STANDARD', label: 'Standard' },
                  {
                    value: 'URGENT',
                    label: (
                      <>
                        <Flame className={cx('h-3.5 w-3.5', draft.priority === 'URGENT' && 'text-rose-500')} /> Urgent
                      </>
                    ),
                  },
                ]}
              />
            </div>
            <label>
              <span className="label">Wanted by</span>
              <input type="date" className="input" min={isoDay(0)} value={wantedBy} onChange={(e) => draft.set({ wantedBy: e.target.value })} />
            </label>
            </fieldset>
          </div>
        </section>

        <section className={cx('card p-5', credit?.stage === 'BLOCK' && credit.applies ? 'ring-1 ring-rose-200' : credit?.stage === 'WARN' ? 'ring-1 ring-amber-200' : '')}>
          {customer && credit ? (
            <CreditPanel customer={customer} credit={credit} />
          ) : (
            <div className="flex h-full min-h-[160px] flex-col items-center justify-center gap-2 text-center text-sm text-slate-400">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">₹</span>
              Select a customer to see ledger balance, overdue bills and credit headroom.
            </div>
          )}
        </section>
      </div>

      {/* ---------- Line items ---------- */}
      <section className="card overflow-visible">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3">
          <h2 className="text-sm font-semibold">Line items</h2>
          <ItemFilters items={items} value={itemFilter} onChange={setItemFilter} dormantToggle className="ml-auto" />
          <span className="text-xs text-slate-500">{validLines.length} line(s)</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-sm">
            <thead className="table-head">
              <tr>
                <th className="w-10 px-4 py-2.5">#</th>
                <th className="px-2 py-2.5">Product / SKU</th>
                <th className="w-32 px-2 py-2.5">Godown</th>
                <th className="px-2 py-2.5">Available</th>
                <th className="w-24 px-2 py-2.5 text-right">Qty</th>
                <th className="w-14 px-2 py-2.5">UOM</th>
                <th className="w-28 px-2 py-2.5 text-right">Rate</th>
                <th className="w-16 px-2 py-2.5 text-center">GST</th>
                <th className="w-32 px-2 py-2.5 text-right">Amount</th>
                <th className="w-10 px-2 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {lines.map((l, idx) => (
                <Fragment key={l.key}>
                <tr className={cx('border-t border-slate-100 align-top', l.overBy > 0 && 'bg-amber-50/60')}>
                  <td className="px-4 py-3 text-slate-400">{idx + 1}</td>
                  <td className="px-2 py-2">
                    <Combobox<ItemView>
                      ref={(el) => {
                        refs.current[`${l.key}:item`] = el;
                      }}
                      options={searchable}
                      value={l.item}
                      getKey={(i) => i.id}
                      getLabel={(i) => `${i.shortCode ? `${i.shortCode} · ` : ''}${i.sku} — ${i.name}`}
                      filter={(i, q) => tokenMatch(q, i.sku, i.name, i.shortCode)}
                      search={rankItems}
                      onSelect={(i) => {
                        draft.updateLine(l.key, { itemId: i.id, unitPrice: priceFor(i, draft.priceLevel), rateReason: null, rateNote: '' });
                        setFocusNext(`${l.key}:qty`);
                      }}
                      onEnterClosed={() => l.item && setFocusNext(`${l.key}:qty`)}
                      placeholder="3-letter code, SKU or description…"
                      renderOption={(i) => (
                        <div className="space-y-1">
                          <div className="flex justify-between gap-2">
                            <span className="flex items-center gap-1.5 font-semibold text-slate-900">
                              <CodeChip code={i.shortCode} /> {i.name} {i.dormant && <DormantBadge />}
                            </span>
                            <span className="font-mono text-xs text-slate-400">{i.sku}</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StockGlance stock={i.stock} uom={i.primaryUom} precision={i.uomPrecision} />
                            <NearExpiryChip iso={i.nextExpiry} />
                          </div>
                        </div>
                      )}
                    />
                    {l.item && <div className="mt-1">{<NearExpiryChip iso={l.item.nextExpiry} />}</div>}
                    {l.overBy > 0 && l.item && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-amber-800">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        Requested {formatQty(l.qty, l.item.uomPrecision)} exceeds {shortGodown(godowns.find((g) => g.id === l.godownId)?.name ?? '')} stock by{' '}
                        {formatQty(l.overBy, l.item.uomPrecision)}.
                        <Button size="sm" variant="warning" offline="ok" onClick={() => splitLine(l)}>
                          <Split className="h-3 w-3" /> Split across godowns
                        </Button>
                      </div>
                    )}
                  </td>
                  <td className="px-2 py-2">
                    <select className="input" value={l.godownId} onChange={(e) => draft.updateLine(l.key, { godownId: e.target.value })}>
                      {godowns.map((g) => (
                        <option key={g.id} value={g.id}>
                          {shortGodown(g.name)}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-2 py-2.5">
                    {l.item ? <StockGlance stock={l.item.stock} uom={l.item.primaryUom} precision={l.item.uomPrecision} highlight={l.godownId} /> : <span className="text-slate-300">—</span>}
                  </td>
                  <td className="px-2 py-2">
                    <input
                      ref={(el) => {
                        refs.current[`${l.key}:qty`] = el;
                      }}
                      type="number"
                      min={0}
                      step={l.item ? 10 ** -l.item.uomPrecision : 1}
                      className={cx('input text-right tabular-nums', l.overBy > 0 && 'border-amber-400')}
                      value={l.quantity}
                      onChange={(e) => draft.updateLine(l.key, { quantity: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          setFocusNext(`${l.key}:rate`);
                        }
                      }}
                      disabled={!l.item}
                    />
                  </td>
                  <td className="px-2 py-3 text-slate-500">{l.item?.primaryUom ?? ''}</td>
                  <td className="px-2 py-2">
                    <input
                      ref={(el) => {
                        refs.current[`${l.key}:rate`] = el;
                      }}
                      type="number"
                      min={0}
                      step="0.01"
                      className="input text-right tabular-nums"
                      value={l.unitPrice}
                      onChange={(e) => draft.updateLine(l.key, { unitPrice: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          advanceFromRate(l.key);
                        }
                      }}
                      disabled={!l.item}
                    />
                    {l.item && customer && <PriceSourceChip check={lineCheck(l.key)} level={draft.priceLevel} />}
                  </td>
                  <td className="px-2 py-3 text-center">{l.item && <Badge tone={interState ? 'violet' : 'slate'}>{l.item.gstRate}%</Badge>}</td>
                  <td className="px-2 py-3 text-right font-semibold tabular-nums">
                    {l.amounts ? formatINR(l.amounts.lineTotal) : ''}
                    {l.amounts && <div className="text-[11px] font-normal text-slate-400">{formatINR(l.amounts.taxableAmount)} + tax</div>}
                  </td>
                  <td className="px-2 py-2">
                    <button type="button" onClick={() => draft.removeLine(l.key)} className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600" aria-label="Remove line">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
                {(() => {
                  const c = lineCheck(l.key);
                  if (!l.item || !c || (!c.needsReason && !c.belowCost && !c.belowMinMargin)) return null;
                  return (
                    <tr className="bg-slate-50/70">
                      <td />
                      <td colSpan={9} className="px-2 pb-2.5">
                        <RateNote
                          check={c}
                          reason={l.rateReason ?? null}
                          note={l.rateNote ?? ''}
                          onReason={(rateReason) => draft.updateLine(l.key, { rateReason })}
                          onNote={(rateNote) => draft.updateLine(l.key, { rateNote })}
                        />
                      </td>
                    </tr>
                  );
                })()}
              </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        <div className="border-t border-slate-100 px-4 py-2">
          <Button variant="ghost" size="sm" onClick={() => setFocusNext(`${draft.addLine()}:item`)}>
            + Add line item
          </Button>
        </div>
      </section>

      {/* ---------- Footer ---------- */}
      <section className="card flex flex-wrap items-start justify-between gap-6 p-5">
        <div className="max-w-xl flex-1 space-y-3">
          {duplicate && (
            <Alert tone="amber" icon={<Copy className="h-4 w-4" />}>
              <b>Possible duplicate.</b> {duplicate.orderNo} for the same customer and items was raised {formatDateTime(duplicate.createdAt)} ({duplicate.status.replace(/_/g, ' ').toLowerCase()}).
            </Alert>
          )}
          {willHold && customer && credit && (
            <Alert tone="rose" icon={<AlertTriangle className="h-4 w-4" />}>
              <b>Credit blocked — this order will go on Credit Hold.</b> {credit.reasons.filter((r) => !r.includes('%')).join(' · ')}. Stock is still reserved while the supervisor decides.
              <textarea
                className="input mt-2 bg-white"
                rows={2}
                placeholder="Reason for the supervisor (e.g. customer promised payment Friday)"
                value={requestNote}
                onChange={(e) => setRequestNote(e.target.value)}
              />
            </Alert>
          )}
          {!willHold && credit?.stage === 'WARN' && credit.applies && validLines.length > 0 && (
            <Alert tone="amber" icon={<AlertTriangle className="h-4 w-4" />}>
              <b>Credit warning.</b> {credit.reasons.join(' · ')}. The order will still be released.
            </Alert>
          )}
          {stockBlocked && (
            <Alert tone="amber" icon={<AlertTriangle className="h-4 w-4" />}>
              One or more lines exceed available stock in their godown. Split across godowns or reduce the quantity before submitting.
            </Alert>
          )}
          {priceHold && priceCheck && (
            <Alert tone="rose" icon={<AlertTriangle className="h-4 w-4" />}>
              <b>Prices need the supervisor — this order will wait in Price approval.</b> Stock is reserved meanwhile; the godown sees it once approved.
              <ul className="mt-1 list-disc pl-5">
                {priceCheck.holdReasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
              {!editing && <div className="mt-1 text-xs">An instant counter sale cannot wait for approval: submit it with Counter pickup instead.</div>}
            </Alert>
          )}
          {priceCheck && priceCheck.warnings.length > 0 && (
            <Alert tone="amber" icon={<AlertTriangle className="h-4 w-4" />}>
              <b>Below the minimum margin.</b> {priceCheck.warnings.join(' · ')}. A warning only: the order is not held.
            </Alert>
          )}
          {priceCheck && priceCheck.missing.length > 0 && (
            <Alert tone="amber" icon={<AlertTriangle className="h-4 w-4" />}>
              <b>Give a reason before submitting.</b> {priceCheck.missing.join(' · ')}.
            </Alert>
          )}
        </div>
        <div className="flex flex-col items-end gap-4">
          {customer && settings && (
            <DiscountBox
              amount={draft.discountAmount}
              reason={draft.discountReason}
              note={draft.discountNote}
              check={priceCheck?.discount}
              limit={limitText(settings)}
              ledger={settings.discountLedger}
              onChange={(patch) => draft.set(patch)}
            />
          )}
          <TotalsBlock order={totals} interState={interState} ledgers={settings ? { freight: settings.freightLedger, discount: settings.discountLedger } : undefined} />
          {editing ? (
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" onClick={draft.reset}>
                Discard changes
              </Button>
              <Button onClick={onSaveEdit} disabled={!canSubmit || saveEdit.isPending}>
                <Save className="h-4 w-4" /> Save changes <span className="kbd ml-1 border-brand-400 bg-brand-500 text-brand-50">F4</span>
              </Button>
            </div>
          ) : (
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={draft.reset}>
              Clear
            </Button>
            <Button variant="secondary" offline="pause" onClick={onSaveDraft} disabled={!customer || validLines.length === 0 || submit.isPending}>
              <Save className="h-4 w-4" /> Save draft
            </Button>
            <Button variant="success" onClick={() => setPayOpen(true)} disabled={!canSubmit || priceHold} title={priceHold ? 'Needs the supervisor’s price approval: submit as a counter pickup' : undefined}>
              <Banknote className="h-4 w-4" /> Instant counter sale
            </Button>
            <Button onClick={onSubmit} disabled={!canSubmit || submit.isPending}>
              <Send className="h-4 w-4" /> Submit to inventory <span className="kbd ml-1 border-brand-400 bg-brand-500 text-brand-50">F4</span>
            </Button>
          </div>
          )}
        </div>
      </section>

      <PaymentModal
        open={payOpen}
        total={totals.grandTotal}
        customer={customer}
        creditAvailable={customer?.availableCredit ?? 0}
        busy={counterSale.isPending}
        onClose={() => setPayOpen(false)}
        onConfirm={(p) =>
          counterSale.mutate(p, {
            onSuccess: (o) => {
              setPayOpen(false);
              setInvoice(o);
              draft.reset();
              if (o.changeDue > 0) toast.info(`Return change: ${formatINR(o.changeDue)}`);
            },
          })
        }
      />
      <InvoiceModal order={invoice} onClose={() => setInvoice(null)} />

      <Modal
        open={!!result}
        onClose={() => setResult(null)}
        title={result?.status === 'CREDIT_HOLD' ? 'Order placed on credit hold' : result?.status === 'PRICE_HOLD' ? 'Order held for price approval' : 'Order sent to godown'}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => navigate('/billing/orders')}>
              View orders
            </Button>
            <Button
              onClick={() => {
                setResult(null);
                setTimeout(() => customerRef.current?.focus(), 0);
              }}
            >
              Next order
            </Button>
          </>
        }
      >
        {result && (
          <div className="space-y-3 text-sm">
            <div className="flex items-center justify-between">
              <span className="font-mono text-base font-semibold">{result.orderNo}</span>
              <StatusBadge status={result.status} />
            </div>
            <div className="text-slate-600">
              {result.customer.name} · {formatINR(result.grandTotal)} · {result.items.length} line(s)
              {result.roundOff !== 0 && <span className="text-slate-400"> (round-off {formatSigned(result.roundOff)})</span>}
            </div>
            {result.status === 'PRICE_HOLD' ? (
              <Alert tone="rose">
                {(result.priceHoldReasons ?? []).join(' · ')}. Stock is reserved; the supervisor approves the prices (then the credit check runs) or returns it to you as a draft.
              </Alert>
            ) : result.status === 'CREDIT_HOLD' && result.creditCheck ? (
              <Alert tone="rose">
                {result.creditCheck.reasons.join(' · ')}. Stock is reserved; the order goes to the godown once the supervisor approves the override.
              </Alert>
            ) : result.creditStatus === 'WARNED' ? (
              <Alert tone="amber">Released with a credit warning: {result.creditReasons.join(' · ')}.</Alert>
            ) : (
              <Alert tone="emerald">Stock is reserved and the pick list is live in the godown queue.</Alert>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

/** A3: which price applies to the line — the customer's own, the order's level, or none yet. */
function PriceSourceChip({ check, level }: { check: LineCheck | undefined; level: PriceLevel }) {
  if (!check) return null;
  const text =
    check.source === 'CUSTOMER'
      ? `Customer ${formatINR(check.listPrice!)}${check.customer?.sampleCount ? ` · ${check.customer.sampleCount}× to ${check.customer.lastDate ? formatDate(check.customer.lastDate) : ''}` : ''}`
      : check.source === 'LEVEL'
        ? `${LEVEL_LABEL[level]} ${formatINR(check.listPrice!)}`
        : 'No list price';
  return (
    <div
      className={cx('mt-1 truncate text-right text-[11px]', check.source === 'CUSTOMER' ? 'text-indigo-700' : check.source === 'NONE' ? 'text-amber-700' : 'text-slate-400')}
      title={check.source === 'CUSTOMER' && check.customer?.sampleCount ? `The customer's most frequent sampled rate: ${check.customer.sampleCount} invoice line(s), last on ${check.customer.lastDate}` : undefined}
    >
      {text}
    </div>
  );
}

/** A3: a rate other than the price that applies — the reason (presets + note) and what it triggers. Never a cost. */
function RateNote({ check: c, reason, note, onReason, onNote }: { check: LineCheck; reason: RateReason | null; note: string; onReason: (r: RateReason | null) => void; onNote: (n: string) => void }) {
  const missing = c.reasonMissing;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      {c.listPrice != null && c.needsReason && (
        <Badge tone={c.cutHold ? 'rose' : c.above ? 'indigo' : 'amber'}>
          {c.deviationPct! > 0 ? '+' : ''}
          {c.deviationPct}% vs {c.source === 'CUSTOMER' ? 'customer' : 'list'} {formatINR(c.listPrice)}
        </Badge>
      )}
      {c.cutHold && <Badge tone="rose">more than the allowed cut · needs supervisor approval</Badge>}
      {c.belowCost && <Badge tone="rose">below cost (needs supervisor approval)</Badge>}
      {c.belowMinMargin && <Badge tone="amber">below minimum margin</Badge>}
      {c.cost != null && <span className="text-slate-500">cost {formatINR(c.cost)} · margin {c.marginPct ?? '—'}%</span>}
      {c.needsReason && (
        <>
          <select
            aria-label="Reason for the rate"
            className={cx('input h-8 w-auto py-0 text-xs', missing && !reason && 'border-amber-400')}
            value={reason ?? ''}
            onChange={(e) => onReason((e.target.value || null) as RateReason | null)}
          >
            <option value="">Reason for this rate…</option>
            {RATE_REASONS.map((r) => (
              <option key={r} value={r}>
                {RATE_REASON_LABEL[r]}
              </option>
            ))}
          </select>
          <input
            aria-label="Note on the rate"
            className={cx('input h-8 min-w-[12rem] flex-1 py-0 text-xs', reason === 'OTHER' && note.trim().length < 3 && 'border-amber-400')}
            placeholder={reason === 'OTHER' ? 'Note (required)' : 'Note (optional)'}
            value={note}
            onChange={(e) => onNote(e.target.value)}
          />
        </>
      )}
    </div>
  );
}

/** A3: one invoice discount after tax, with a reason; above billing's limit it waits for the supervisor. */
function DiscountBox({
  amount, reason, note, check, limit, ledger, onChange,
}: {
  amount: string;
  reason: DiscountReason | null;
  note: string;
  check: { amount: number; allowed: number | null; over: boolean; pct: number | null; reasonMissing: boolean } | undefined;
  limit: string;
  ledger: string;
  onChange: (patch: { discountAmount?: string; discountReason?: DiscountReason | null; discountNote?: string }) => void;
}) {
  const value = Number(amount) || 0;
  return (
    <div className="w-full space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/60 p-3 text-sm sm:w-72">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
        <BadgePercent className="h-3.5 w-3.5" /> Discount after tax <span className="font-normal text-slate-400">· {ledger}</span>
      </div>
      <input
        type="number"
        min={0}
        step="0.01"
        aria-label="Discount amount"
        className={cx('input h-9 text-right tabular-nums', check?.over && 'border-rose-400')}
        placeholder="0.00"
        value={amount}
        onChange={(e) => onChange({ discountAmount: e.target.value })}
      />
      {value > 0 && (
        <>
          <select
            aria-label="Reason for the discount"
            className={cx('input h-8 py-0 text-xs', check?.reasonMissing && !reason && 'border-amber-400')}
            value={reason ?? ''}
            onChange={(e) => onChange({ discountReason: (e.target.value || null) as DiscountReason | null })}
          >
            <option value="">Reason for the discount…</option>
            {DISCOUNT_REASONS.map((r) => (
              <option key={r} value={r}>
                {DISCOUNT_REASON_LABEL[r]}
              </option>
            ))}
          </select>
          <input
            aria-label="Note on the discount"
            className={cx('input h-8 py-0 text-xs', reason === 'OTHER' && note.trim().length < 3 && 'border-amber-400')}
            placeholder={reason === 'OTHER' ? 'Note (required)' : 'Note (optional)'}
            value={note}
            onChange={(e) => onChange({ discountNote: e.target.value })}
          />
        </>
      )}
      <p className={cx('text-[11px]', check?.over ? 'font-semibold text-rose-700' : 'text-slate-500')}>
        {check?.over
          ? `${check.pct}% of the invoice: above your limit (${limit}) — needs supervisor approval.`
          : `GST stays on the full value. Your limit: ${limit}${check?.allowed != null ? ` (up to ${formatINR(check.allowed)} here)` : ''}.`}
      </p>
    </div>
  );
}

function Alert({ tone, icon, children }: { tone: 'rose' | 'amber' | 'emerald'; icon?: React.ReactNode; children: React.ReactNode }) {
  const cls = {
    rose: 'border-rose-200 bg-rose-50 text-rose-800',
    amber: 'border-amber-200 bg-amber-50 text-amber-900',
    emerald: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  }[tone];
  return (
    <div className={cx('flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm', cls)}>
      {icon && <span className="mt-0.5 shrink-0">{icon}</span>}
      <div className="flex-1">{children}</div>
    </div>
  );
}
