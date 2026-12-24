// Screen B.1: High-Speed Order Intake & Line Items (prd-requirements.md §2, frontend-ui-spec.md §4.1)
import { useKeys } from '../../keyboard/useKeys';
import { AlertTriangle, Banknote, BadgePercent, Flame, Globe2, Minus, Plus, Save, Send, Split, Trash2, X } from 'lucide-react';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Combobox, tokenMatch } from '../../components/Combobox';
import { DormantBadge } from '../../components/ItemFilters';
import { Badge, Button, CodeChip, CreditStageBadge, DateField, Modal, NumberInput, Segmented, Select, StatusBadge, cx, Table, TableScroll, TBody, TD, TextArea, TH, THead, Tooltip, TR } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { invoiceSeries } from '../../api/billingViews';
import { customerInactiveMessage, customerInactiveWords, type OrderWarning } from '../../api/orders';
import { useSession as useAuthSession } from '../../auth/session';
import type { CompanyCode } from '../../types';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useAction, useCreditCheck, useCustomer, useCustomerPicker, useGodowns, useItemPicker, useItemViews, useNumbering, useOrder, usePricePreview, useSettings } from '../../hooks/useApi';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { LG_UP, useMediaQuery } from '../../hooks/useMediaQuery';
import { stepQuantity } from '../../lib/quantity';
import { saleOrderOf, useBillingActions } from '../../hooks/useBillingActions';
import { lineAmounts, orderTotals, round2, round3 } from '../../lib/calc';
import { countOf, formatINR, formatLedger, formatQty, formatSigned } from '../../lib/format';
import { formatRate, rateOf, rateProblem, RATE_STEP } from '../../lib/rate';
import { addDays, businessToday, formatBusinessDate, formatInstant } from '../../lib/time';
import { mainGodownOf, shortGodown, usableGodowns } from '../../lib/godown';
import { placeOfSupplyLabel } from '../../lib/gstStates';
import { CHANNEL_LABEL, CHANNEL_SERIES, CHANNELS } from '../../domain/channels';
import { levelChain, orderLevelOf } from '../../domain/priceLevels';
import { rankItems } from '../../domain/lookups';
import type { CreditCheck } from '../../domain/orders';
import { DISCOUNT_REASONS, DISCOUNT_REASON_LABEL, RATE_REASONS, RATE_REASON_LABEL, limitText, type LineCheck, type PriceCheckInput } from '../../domain/pricing';
import type { CustomerView, ItemView, OrderView } from '../../domain/views';
import { useDraftOrder, wantedByOf, type DraftLine } from '../../store/draftOrder';
import { toast } from '../../store/toast';
import { confirmFinal } from '../../store/confirm';
import { counterSaleReview, orderSubmitReview } from './finalReviews';
import type { Channel, DiscountReason, PaymentMode, PriceLevel, RateReason } from '../../types';
import { DocumentTotals } from '../../components/DocumentTotals';
import { CreditPanel, InvoiceModal, NearExpiryChip, PaymentModal, StockGlance, totalsOf, type CounterPayment } from './shared';
import { hasNumber } from '../../lib/docNo';
import { BatchChoice, ItemExpiryBadge } from './BatchChoice';
import { shelfLifeShortWords, shelfNoteMissing } from '../../domain/batchChoice';
import { useLevelName, usePriceLevels } from '../../hooks/usePriceLevels';
import { readOwnPrices, useOwnPrices } from '../../hooks/useCustomerPrices';
import { placeOfSupplyFor, shipToBody, shipToProblem } from '../../domain/shipTo';
import { ShipToSection } from './ShipToSection';

const NO_PRICES: ReadonlyMap<string, number> = new Map();
const RATE_REASON_OPTIONS = RATE_REASONS.map((r) => ({ value: r, label: RATE_REASON_LABEL[r] }));
const DISCOUNT_REASON_OPTIONS = DISCOUNT_REASONS.map((r) => ({ value: r, label: DISCOUNT_REASON_LABEL[r] }));
const NO_CUSTOMERS: CustomerView[] = [];
const NO_ITEMS: ItemView[] = [];

/** The server's matches for the text: an exact 3-letter code first (rankItems), and those it matched on the brand kept too. */
const rankMatches = (options: ItemView[], q: string) => {
  if (!q.trim()) return options;
  const ranked = rankItems(options, q);
  const seen = new Set(ranked.map((i) => i.id));
  return [...ranked, ...options.filter((i) => !seen.has(i.id) && tokenMatch(q, i.name, i.sku, i.hsnCode, i.shortCode, i.brand))];
};
/** A business date `offset` days from today in the business zone. */
const isoDay = (offset = 0) => addDays(businessToday(), offset);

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
  // Stage 2: orders, price checks, credit and counter sales on the live API
  const billing = useBillingActions();
  const company = useAuthSession((s) => s.activeCompany);
  const navigate = useNavigate();
  const { data: godowns = [] } = useGodowns();
  // The pickers offer active godowns only, plus any the draft already holds (U16)
  const pickable = usableGodowns(godowns, [draft.godownId, ...draft.lines.map((l) => l.godownId)]);
  const { data: settings } = useSettings();
  // The lines as a grid from 1024 px, as cards below it
  const wide = useMediaQuery(LG_UP);
  const customerRef = useRef<HTMLInputElement>(null);
  const refs = useRef<Record<string, HTMLInputElement | null>>({});
  const [focusNext, setFocusNext] = useState<string | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const [requestNote, setRequestNote] = useState('');
  const [result, setResult] = useState<(OrderView & { creditCheck: CreditCheck | null }) | null>(null);
  const [invoice, setInvoice] = useState<OrderView | null>(null);
  const { data: numbering = [] } = useNumbering();
  // Customers and products are searched on the server as they are typed (one page of matches per pause), never the whole
  // directory. The search covers name, SKU, brand, HSN and the 3-letter code; dormant items stay out unless asked for.
  const [customerText, setCustomerText] = useState('');
  const customerSearch = useCustomerPicker(useDebouncedValue(customerText));
  const customerMatches = customerSearch.data;
  const [pickedCustomer, setPickedCustomer] = useState<CustomerView | null>(null);
  const [showDormant, setShowDormant] = useState(false);
  const [itemText, setItemText] = useState('');
  // The order's godown (0.1.0, A8): each match's near-expiry badge is of that godown
  const itemSearch = useItemPicker(useDebouncedValue(itemText), { showDormant, godownId: draft.godownId || undefined });
  const searchable = itemSearch.data?.rows ?? NO_ITEMS;
  // The items the lines hold: the picker's copy at once, then each read by id with its live stock and next expiry
  const [pickedItems, setPickedItems] = useState<ReadonlyMap<string, ItemView>>(new Map());
  const lineItems = useItemViews(draft.lines.map((l) => l.itemId ?? ''));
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

  // The chosen customer read by id (a draft kept from before opens on it too), the picker's copy until that lands
  const { data: customerById } = useCustomer(draft.customerId || null);
  const customer = customerById ?? (pickedCustomer && pickedCustomer.id === draft.customerId ? pickedCustomer : null);
  // A2: the channel picks the invoice series; billing may bill one order on another channel, with a reason.
  const channel: Channel | null = draft.channel ?? customer?.channel ?? null;
  const channelChanged = !!customer && !!channel && channel !== customer.channel;
  // Live, billing may not read the numbering series (the supervisor's): the book and channel name the prefix
  const seriesPrefixOf = (ch: Channel) => numbering.find((r) => r.key === CHANNEL_SERIES[ch])?.prefix ?? (company ? invoiceSeries(company as CompanyCode, ch) : '');
  const itemById = useMemo(() => new Map([...pickedItems, ...lineItems.items]), [pickedItems, lineItems.items]);
  // The place of supply as order-sales will decide it (0.2.0 D2-52, D8): the Ship to's state, else (or with third party delivery)
  // the customer's; the tax splits on it
  const shipTo = draft.shipTo ?? null;
  const thirdPartyDelivery = !!draft.thirdPartyDelivery;
  const shipToBlocked = shipToProblem(shipTo, thirdPartyDelivery);
  const placeOfSupply = customer ? placeOfSupplyFor(customer.stateCode, shipTo, thirdPartyDelivery) : null;
  const interState = !!placeOfSupply && !!settings && placeOfSupply !== settings.companyStateCode;
  // A draft kept from an earlier day asks for today at the earliest; a submitted order keeps its own date
  const usualDay = isoDay(draft.deliveryRequired ? 1 : 0);
  const wantedBy = editing ? draft.wantedBy || usualDay : wantedByOf(draft.wantedBy, isoDay(0), usualDay);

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
  const totals = orderTotals(validLines.map((l) => l.amounts!), 0, discount, interState);
  const stockBlocked = validLines.some((l) => l.overBy > 0);
  // A selling rate has up to 4 decimals: one with more is said under its box and goes nowhere, not even to the price check
  const rateRefused = validLines.some((l) => rateProblem(l.unitPrice));
  // A3: customer prices for this customer, and the server's live check of every rate and the discount (reasons
  // needed, holds, margin warnings). Billing gets flags only; cost and margin % come back only for those roles.
  const mayReadPrices = actor.can(DESK_ACCESS.customerPricesView);
  const { data: customerPrice = NO_PRICES } = useOwnPrices(draft.customerId, mayReadPrices);
  // 0.1.0 (P6e): the book's levels, each with the one it falls back to
  const { data: levels } = usePriceLevels();
  const levelName = useLevelName();
  const levelOptions = useMemo(() => {
    const open = (levels ?? []).filter((l) => l.active || l.code === draft.priceLevel).map((l) => ({ value: l.code, label: l.fallback ? `${l.name} (else ${l.fallback.name})` : l.name }));
    return open.some((o) => o.value === draft.priceLevel) ? open : [{ value: draft.priceLevel, label: levelName(draft.priceLevel) }, ...open];
  }, [levels, draft.priceLevel, levelName]);
  const previewInput: PriceCheckInput | null = useMemo(
    () =>
      customer && validLines.length && !rateRefused
        ? {
            customerId: customer.id,
            ...(draft.orderId ? { orderId: draft.orderId } : {}),
            priceLevel: draft.priceLevel,
            // 0.1.0: each line's godown (A6: the guard walks the same godown as the order) and its batch choice (A7)
            items: validLines.map((l) => ({
              lineId: l.key,
              itemId: l.itemId!,
              godownId: l.godownId,
              quantity: l.qty,
              unitPrice: l.price,
              rateReason: l.rateReason ?? null,
              rateNote: l.rateNote ?? null,
              chosenBatchId: l.chosenBatchId ?? null,
              shelfNote: l.shelfNote ?? null,
            })),
            discountAmount: discount,
            discountReason: draft.discountReason,
            discountNote: draft.discountNote,
            // The Ship to's state and the tick (0.2.0 D2-52), when the form has a state: the preview splits the tax as the order will
            ...(shipTo?.stateCode ? { shipToStateCode: shipTo.stateCode, thirdPartyDelivery } : {}),
          }
        : null,
    [customer, validLines, rateRefused, draft.orderId, draft.priceLevel, discount, draft.discountReason, draft.discountNote, shipTo?.stateCode, thirdPartyDelivery],
  );
  const { data: priceCheck } = usePricePreview(previewInput, actor.id);
  const lineCheck = (key: string): LineCheck | undefined => priceCheck?.lines.find((x) => x.lineId === key);
  const pricesReady = !previewInput || (!!priceCheck && priceCheck.missing.length === 0);
  // 0.1.0 (A7): a chosen batch short of the customer's minimum needs its shelf note before the order goes (the preview's
  // `missing` says so too, once its answer for the typed note is back)
  const shelfBlocked = validLines.some((l) => !!l.chosenBatchId && !!lineCheck(l.key)?.shortShelf && shelfNoteMissing(l.shelfNote));
  // An edit already approved for these prices is not held again (the service checks the approval exactly).
  const priceHold = !!previewInput && !!priceCheck?.needsApproval && !(editing && editedOrder?.priceApproval);
  // The receivables service's own check with this order added
  const { data: liveCredit } = useCreditCheck(customer?.id, totals.grandTotal, draft.paymentMode === 'CREDIT');
  const credit = liveCredit ?? null;
  const coveredByOverride = !!editedOrder?.creditOverrideApproved && editedOrder.creditApprovedAmount != null && totals.grandTotal <= editedOrder.creditApprovedAmount;
  const creditRechecked = !editing || !editedOrder || totals.grandTotal > editedOrder.grandTotal || editedOrder.status === 'CREDIT_HOLD' || editedOrder.status === 'DISCREPANCY_FLAGGED';
  const willHold = !!credit && credit.applies && credit.stage === 'BLOCK' && validLines.length > 0 && creditRechecked && !coveredByOverride;
  // M3: a new order for a deactivated customer is refused (409 CUSTOMER_INACTIVE), so it is not offered; an order or a draft
  // already placed for them goes on
  const inactiveCustomer = !!customer && !customer.active && !draft.orderId;
  const canSubmit = !!customer && validLines.length > 0 && !stockBlocked && (!channelChanged || draft.channelReason.trim().length >= 3) && pricesReady && !shelfBlocked && !rateRefused && !inactiveCustomer && !shipToBlocked;

  // A likely duplicate (the same customer and items lately) is the order service's own check: its POSSIBLE_DUPLICATE
  // warning comes back with the saved order (onSubmit below)

  // A1: a draft whose godown is not this book's (a fresh one, or one started in the other book) starts from the main
  // godown once the godowns have loaded; lines with an item keep theirs
  useEffect(() => {
    const d = useDraftOrder.getState();
    if (godowns.length === 0 || godowns.some((g) => g.id === d.godownId)) return;
    const main = mainGodownOf(godowns);
    d.set({ godownId: main, lines: d.lines.map((l) => (l.itemId ? l : { ...l, godownId: main })) });
  }, [godowns, draft.godownId]);

  // ---- focus management for Enter-to-advance ------------------------------------------
  // After every render on purpose: the field to focus may only mount a render later; it clears itself once focused
  // eslint-disable-next-line react-hooks/exhaustive-deps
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
    (item: ItemView, level: PriceLevel, own: ReadonlyMap<string, number> = customerPrice) => {
      const p =
        own.get(item.id) ??
        levelChain(levels ?? [], level)
          .map((code) => item.prices[code])
          .find((x) => x != null);
      return p ? String(p) : '';
    },
    [customerPrice, levels],
  );
  // A rate this screen filled in itself, where the service's check has another price that applies (a wider rule, a price just worked
  // out again): taken once. What a person typed, or gave a reason for, is never touched
  const filled = useRef(new Set<string>());
  const corrected = useRef(new Set<string>());
  useEffect(() => {
    for (const l of useDraftOrder.getState().lines) {
      const c = priceCheck?.lines.find((x) => x.lineId === l.key);
      const item = l.itemId ? itemById.get(l.itemId) : null;
      if (!filled.current.has(l.key) || !c || !item || c.itemId !== l.itemId || c.listPrice == null || l.rateReason) continue;
      const mark = `${l.key}|${l.itemId}|${draft.customerId}|${draft.priceLevel}`;
      if (corrected.current.has(mark) || l.unitPrice !== priceFor(item, draft.priceLevel) || rateOf(l.unitPrice) === c.listPrice) continue;
      corrected.current.add(mark);
      draft.updateLine(l.key, { unitPrice: String(c.listPrice) });
    }
  }, [priceCheck, priceFor, itemById, draft]);
  const repriced = (level: PriceLevel, own: ReadonlyMap<string, number> = customerPrice) =>
    draft.lines.map((l) => {
      const item = l.itemId ? itemById.get(l.itemId) : null;
      if (!item) return l;
      filled.current.add(l.key);
      return { ...l, unitPrice: priceFor(item, level, own), rateReason: null, rateNote: '' };
    });

  const selectCustomer = async (c: CustomerView) => {
    setPickedCustomer(c);
    // A refusal for the customer before (deactivated) does not stand for this one
    submit.reset();
    counterSale.reset();
    const delivery = c.customerType !== 'WALKIN';
    const level = orderLevelOf(c, c.channel);
    // The customer's own prices (pricing:view): without them, or if they cannot be read, the level's prices apply and the
    // customer is still chosen
    let own: ReadonlyMap<string, number> = NO_PRICES;
    if (mayReadPrices) {
      try {
        own = new Map((await readOwnPrices(c.id)).map((p) => [p.itemId, p.price]));
      } catch (e) {
        toast.warning(`Could not read ${c.name}'s own prices, so the ${levelName(level)} prices apply.${e instanceof Error ? ` ${e.message}` : ''}`);
      }
    }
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

  /** A2: another channel for this order resets the price level (orderLevelOf). */
  const changeChannel = (next: Channel) => {
    if (!customer) return;
    const level = orderLevelOf(customer, next);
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
    // Ship to (0.2.0 D2-52): the whole form, so none means none
    shipTo: shipToBody(shipTo),
    thirdPartyDelivery: !!shipTo && thirdPartyDelivery,
    submitToInventory,
    items: validLines.map((l) => ({ itemId: l.itemId!, godownId: l.godownId, quantity: l.qty, unitPrice: l.price, ...reasonOf(l), ...batchOf(l) })),
  });
  /** 0.1.0 (A7): the line's batch choice (null: earliest expiry) and, with a chosen batch, its shelf note. */
  function batchOf(l: ComputedLine) {
    return { chosenBatchId: l.chosenBatchId ?? null, shelfNote: l.chosenBatchId ? l.shelfNote?.trim() || null : null };
  }
  /** A3: a line's rate reason travels only when its rate differs from the price that applies. */
  function reasonOf(l: ComputedLine) {
    const needs = lineCheck(l.key)?.needsReason ?? !!l.rateReason;
    return needs ? { rateReason: l.rateReason ?? null, rateNote: l.rateNote?.trim() || null } : { rateReason: null, rateNote: null };
  }
  function discountPayload() {
    return { discountAmount: discount, discountReason: discount > 0 ? draft.discountReason : null, discountNote: discount > 0 ? draft.discountNote.trim() || undefined : undefined };
  }

  // 409 CUSTOMER_INACTIVE (M3): said in plain words, in the toast and above the buttons
  const inactiveWords = (e: Error) => customerInactiveMessage(e, customer?.name);
  const submit = useAction((submitToInventory: boolean) => billing.createOrder(payload(submitToInventory), actor.id), inactiveWords);
  const saveEdit = useAction(() =>
    billing.adjustOrder(
      draft.orderId!,
      {
        resubmitToInventory: true,
        // An edit sends the Ship to as the form has it: null clears it (0.2.0 D2-52)
        shipTo: shipToBody(shipTo),
        thirdPartyDelivery: !!shipTo && thirdPartyDelivery,
        priceLevel: draft.priceLevel,
        creditRequestNote: requestNote.trim() || undefined,
        ...discountPayload(),
        adjustedItems: validLines.map((l) => ({ ...(lineIds.has(l.key) && { lineId: l.key }), itemId: l.itemId!, godownId: l.godownId, quantity: l.qty, unitPrice: l.price, ...reasonOf(l), ...batchOf(l) })),
      },
      actor.id,
    ),
  );
  // D2-50: F4, Ctrl+Enter and the buttons check the order first, then open the review; only its Confirm sends it
  const reviewLines = () =>
    validLines.map((l) => ({ name: l.item!.name, qty: l.qty, uom: l.item!.primaryUom, godown: shortGodown(godowns.find((g) => g.id === l.godownId)?.name ?? '') || undefined }));
  const onSaveEdit = async () => {
    if (!canSubmit || saveEdit.isPending) return;
    const no = draft.editOrderNo;
    await confirmFinal({
      ...orderSubmitReview({ orderNo: no, customer: customer?.name ?? '', total: totals.grandTotal, lines: reviewLines(), editing: true }),
      send: () =>
        saveEdit.mutateAsync(undefined, {
          onSuccess: (r) => {
            if (r.status === 'CREDIT_HOLD' || r.status === 'PRICE_HOLD') toast.warning(`${no}: ${r.message}`);
            else toast.success(`${no}: ${r.message}`);
            setRequestNote('');
            draft.reset();
            navigate('/billing/orders');
          },
        }),
    });
  };
  // 409 SHELF_LIFE_SHORT (0.1.0, A7): which line, and its days left against the customer's minimum, said above the buttons
  const counterSale = useAction((p: CounterPayment) => billing.counterSale(payload(false), p, actor.id), (e) => inactiveWords(e) ?? shelfShortOf(e)?.lead ?? null);
  const inactiveRefusal = customerInactiveMessage(submit.error, customer?.name) ?? customerInactiveMessage(counterSale.error, customer?.name);
  /** The counter's shelf-life refusal in words, each line named by its place on screen and its item. */
  function shelfShortOf(e: unknown) {
    return shelfLifeShortWords(e, (index) => {
      const l = validLines[index];
      return l?.item ? { lineNo: lines.findIndex((x) => x.key === l.key) + 1, name: l.item.name, uom: l.item.primaryUom } : null;
    });
  }
  const shelfRefusal = shelfShortOf(counterSale.error);

  const onSubmit = async () => {
    if (!canSubmit || submit.isPending) return;
    await confirmFinal({
      ...orderSubmitReview({ customer: customer?.name ?? '', total: totals.grandTotal, lines: reviewLines(), editing: false }),
      send: () =>
        submit.mutateAsync(true, {
          onSuccess: (o) => {
            setResult(o);
            toast.success(`Order ${o.orderNo} created.`, { key: 'order-created' });
            setRequestNote('');
            draft.reset();
            // Live: the order service spots a likely duplicate (same customer and items lately); it never blocks the save
            for (const w of (o as { warnings?: OrderWarning[] }).warnings ?? []) {
              if (w.code === 'POSSIBLE_DUPLICATE') toast.warning(`Possible duplicate of ${w.orderNo} (${w.status.replace(/_/g, ' ').toLowerCase()}, raised ${formatInstant(w.at)}).`);
            }
          },
        }),
    });
  };

  const onSaveDraft = () =>
    submit.mutate(false, {
      onSuccess: (o) => {
        toast.success(`Draft ${o.orderNo} saved.`);
        draft.reset();
      },
    });

  // ---- this screen's keys: F2/Ctrl+K customer, F4/Ctrl+Enter submit (keyboard/keys.ts orderCustomer, orderSubmit) ----
  // Through the key engine, so they win over the shell's F4 (Contra) and Ctrl+K (Go To) here, and an open dialog (the
  // payment dialog) blocks them. A raw window listener lost F4 to the shell, which opened Office cash instead. D2-50: the key
  // never posts: it opens the review (confirmFinal), as the button does.
  const submitRef = useRef(onSubmit);
  submitRef.current = editing ? onSaveEdit : onSubmit;
  useKeys('New order', [
    { id: 'orderCustomer', run: () => customerRef.current?.focus() },
    { id: 'orderSubmit', run: () => void submitRef.current() },
  ]);

  // ---- one line's fields, shared by the grid row (from 1024 px) and the card: same refs, same handlers ----------
  const itemPicker = (l: ComputedLine) => (
    <Combobox<ItemView>
      ref={(el) => {
        refs.current[`${l.key}:item`] = el;
      }}
      options={searchable}
      value={l.item}
      getKey={(i) => i.id}
      getLabel={(i) => `${i.shortCode ? `${i.shortCode} · ` : ''}${i.sku} — ${i.name}`}
      filter={(i, q) => tokenMatch(q, i.sku, i.name, i.shortCode)}
      search={rankMatches}
      onQueryChange={setItemText}
      source={itemSearch}
      onSelect={(i) => {
        setPickedItems((m) => new Map(m).set(i.id, i));
        filled.current.add(l.key);
        // Another item: its own batches, so the line's batch choice starts over (earliest expiry first)
        draft.updateLine(l.key, { itemId: i.id, unitPrice: priceFor(i, draft.priceLevel), rateReason: null, rateNote: '', ...(i.id !== l.itemId && { chosenBatchId: null, shelfNote: '' }) });
        setFocusNext(`${l.key}:qty`);
      }}
      onEnterClosed={() => l.item && setFocusNext(`${l.key}:qty`)}
      placeholder="3-letter code, SKU or description…"
      ariaLabel="Item"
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
            {/* 0.1.0 (A8): the earliest unexpired batch with free stock in the order's godown */}
            <ItemExpiryBadge item={i} nearExpiryDays={settings?.nearExpiryDays} />
          </div>
        </div>
      )}
    />
  );
  /**
   * Under the item: its near expiry, the line's batch (0.1.0, A7: earliest expiry first unless one is chosen, with the shelf
   * note a short batch needs), and the split offer when the godown cannot supply the quantity.
   */
  const lineAlerts = (l: ComputedLine, idx: number) => (
    <>
      {l.item && <div className="mt-1">{<NearExpiryChip iso={l.item.nextExpiry} />}</div>}
      {l.item && l.itemId && (
        <BatchChoice
          lineNo={idx + 1}
          itemId={l.itemId}
          godownId={l.godownId}
          uom={l.item.primaryUom}
          precision={l.item.uomPrecision}
          minShelfLifeDays={customer?.minShelfLifeDays}
          customerName={customer?.name}
          value={l.chosenBatchId ?? null}
          shelfNote={l.shelfNote ?? ''}
          check={lineCheck(l.key)}
          onChange={(chosenBatchId) => draft.updateLine(l.key, { chosenBatchId, ...(chosenBatchId === null && { shelfNote: '' }) })}
          onShelfNote={(shelfNote) => draft.updateLine(l.key, { shelfNote })}
        />
      )}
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
    </>
  );
  const godownPicker = (l: ComputedLine, idx: number) => (
    <Select
      ariaLabel={`Godown, line ${idx + 1}`}
      value={l.godownId}
      // Another godown holds other batches: the line's batch choice starts over (0.1.0, A7)
      onChange={(godownId) => draft.updateLine(l.key, { godownId, ...(godownId !== l.godownId && { chosenBatchId: null, shelfNote: '' }) })}
      options={pickable.map((g) => ({ value: g.id, label: shortGodown(g.name) }))}
    />
  );
  const qtyInput = (l: ComputedLine, idx: number, className?: string) => (
    <NumberInput
      ref={(el) => {
        refs.current[`${l.key}:qty`] = el;
      }}
      aria-label={`Quantity, line ${idx + 1}`}
      min={0}
      step={l.item ? 10 ** -l.item.uomPrecision : 1}
      className={cx('text-right tabular-nums', l.overBy > 0 && 'border-amber-400', className)}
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
  );
  const rateInput = (l: ComputedLine, idx: number, className?: string) => (
    <NumberInput
      ref={(el) => {
        refs.current[`${l.key}:rate`] = el;
      }}
      aria-label={`Rate, line ${idx + 1}`}
      min={0}
      step={RATE_STEP}
      className={cx('text-right tabular-nums', className)}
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
  );
  /** A3: the reason for a rate other than the price that applies, when the server's check asks for one. */
  const rateNoteOf = (l: ComputedLine) => {
    const c = lineCheck(l.key);
    if (!l.item || !c || (!c.needsReason && !c.belowCost && !c.belowMinMargin)) return null;
    return (
      <RateNote
        check={c}
        reason={l.rateReason ?? null}
        note={l.rateNote ?? ''}
        onReason={(rateReason) => draft.updateLine(l.key, { rateReason })}
        onNote={(rateNote) => draft.updateLine(l.key, { rateNote })}
        onUse={(price) => draft.updateLine(l.key, { unitPrice: String(price), rateReason: null, rateNote: '' })}
      />
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="mb-1 text-xs font-semibold uppercase tracking-wider text-brand-600">Billing</div>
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
              options={customerMatches?.rows ?? NO_CUSTOMERS}
              value={customer}
              getKey={(c) => c.id}
              getLabel={(c) => c.name}
              filter={(c, q) => tokenMatch(q, c.name, c.phone, c.gstin, c.area, c.code)}
              onQueryChange={setCustomerText}
              source={customerSearch}
              onSelect={(c) => void selectCustomer(c)}
              placeholder="Search name, phone, GSTIN or area…"
              ariaLabel="Customer"
              inputClassName="h-11 text-base"
              renderOption={(c) => (
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="break-words font-semibold text-slate-900">{c.name}</div>
                    <div className="break-words text-xs text-slate-500">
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
                    <Globe2 className="h-3 w-3" /> Inter-state · IGST · {placeOfSupplyLabel(placeOfSupply ?? customer.stateCode)}
                  </Badge>
                ) : (
                  <Badge tone="slate">POS {placeOfSupplyLabel(placeOfSupply ?? customer.stateCode)} · CGST + SGST</Badge>
                )}
                <span className="min-w-0 break-words">
                  {customer.address} · <span className="whitespace-nowrap">{customer.phone}</span>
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
                  The customer's channel. Changing it for this order needs a reason and is audited; the price level goes back to its default.
                </p>
              )}
            </div>
          )}

          {customer && (
            <ShipToSection
              shipTo={shipTo}
              thirdPartyDelivery={thirdPartyDelivery}
              placeOfSupply={placeOfSupply}
              onChange={(patch) => draft.set(patch)}
            />
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            {/* A <div> with label-for, not a wrapping <label>: a click in the open list would reach the label and reopen it */}
            <div>
              <label htmlFor="order-price-level" className="label">
                Price level
              </label>
              <Select id="order-price-level" value={draft.priceLevel} onChange={(v) => changePriceLevel(v)} options={levelOptions} />
            </div>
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
              <Segmented<string> value={draft.godownId} onChange={changeGodown} options={pickable.map((g) => ({ value: g.id, label: shortGodown(g.name) }))} />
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
            {/* Named by label-for: a wrapping <label> would read the field's hint and calendar button into its name */}
            <div>
              <label htmlFor="order-wanted-by" className="label">
                Wanted by
              </label>
              {/* Off with the fieldset while editing a submitted order, and greyed as a disabled field is */}
              <DateField id="order-wanted-by" min={isoDay(0)} value={wantedBy} onChange={(v) => draft.set({ wantedBy: v })} disabled={editing} />
            </div>
            </fieldset>
          </div>
        </section>

        <section className={cx('card p-5', credit?.stage === 'BLOCK' && credit.applies ? 'ring-1 ring-rose-200' : credit?.stage === 'WARN' ? 'ring-1 ring-amber-200' : '')}>
          {customer && credit ? (
            // With what the customer's supervisor's allowance has left today, when there is one (0.1.0, S2)
            <CreditPanel customer={customer} credit={credit} allowance />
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
          <label className="ml-auto flex items-center gap-1.5 text-xs text-slate-600 [@media(pointer:coarse)]:min-h-[48px]">
            <input type="checkbox" className="h-4 w-4 rounded border-slate-300" checked={showDormant} onChange={(e) => setShowDormant(e.target.checked)} />
            Show dormant items
          </label>
          <span className="text-xs text-slate-500">{countOf(validLines.length, 'line')}</span>
        </div>
        {wide ? (
        <TableScroll label="Line items">
          {/* An entry grid: compact rows; the field cells keep the table's padding, and the text cells beside them sit a
              little lower so their text lines up with the text in the fields. The columns keep their own widths, and the
              table's minimum is worked out from them (fixed columns + 13rem for the product): 920 px, so the whole line and its
              Remove button show beside the menu at 1276 px. The unit stands under the quantity and the GST rate under the amount:
              as columns of their own they pushed Remove out of view (24 Dec 2026). */}
          <Table density="compact" flexMin="13rem">
            <THead>
              <TH width="2.5rem">#</TH>
              <TH>Product / SKU</TH>
              <TH width="8rem">Godown</TH>
              <TH width="10rem">Available</TH>
              <TH numeric width="6rem">
                Qty
              </TH>
              <TH numeric width="7.5rem">
                Rate
              </TH>
              <TH numeric width="8rem">
                Amount
              </TH>
              <TH width="2.5rem" />
            </THead>
            <TBody>
              {lines.map((l, idx) => {
                const rateNote = rateNoteOf(l);
                return (
                  <Fragment key={l.key}>
                    <TR hover={false} className={cx('align-top', l.overBy > 0 && 'bg-amber-50/60')}>
                      <TD flush className="py-3 pl-3 pr-2 text-slate-400">
                        {idx + 1}
                      </TD>
                      <TD>
                        {itemPicker(l)}
                        {lineAlerts(l, idx)}
                      </TD>
                      <TD>{godownPicker(l, idx)}</TD>
                      <TD flush className="px-2 py-2.5">
                        {l.item ? <StockGlance stock={l.item.stock} uom={l.item.primaryUom} precision={l.item.uomPrecision} highlight={l.godownId} /> : <span className="text-slate-300">—</span>}
                      </TD>
                      <TD>
                        {qtyInput(l, idx)}
                        {l.item && <p className="mt-1 text-right text-[11px] text-slate-500">{l.item.primaryUom}</p>}
                      </TD>
                      <TD>
                        {rateInput(l, idx)}
                        {l.item && rateProblem(l.unitPrice) && <p className="mt-1 text-right text-[11px] text-rose-700">{rateProblem(l.unitPrice)}</p>}
                        {l.item && customer && <PriceSourceChip check={lineCheck(l.key)} level={draft.priceLevel} />}
                      </TD>
                      <TD flush numeric className="px-2 py-3 font-semibold">
                        {l.amounts ? formatINR(l.amounts.lineTotal) : ''}
                        {l.amounts && <div className="text-[11px] font-normal text-slate-500">{formatINR(l.amounts.taxableAmount)} +</div>}
                        {l.item && (
                          <Badge tone={interState ? 'violet' : 'slate'}>
                            {interState ? 'IGST' : 'GST'} {l.item.gstRate}%
                          </Badge>
                        )}
                      </TD>
                      <TD>
                        <button type="button" onClick={() => draft.removeLine(l.key)} className="inline-flex items-center justify-center rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11" aria-label="Remove line">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </TD>
                    </TR>
                    {rateNote && (
                      // Part of the line above it: no dividing line between them
                      <TR hover={false} joined className="bg-slate-50/70">
                        <TD />
                        <TD colSpan={7} flush className="px-2 pb-2.5">
                          {rateNote}
                        </TD>
                      </TR>
                    )}
                  </Fragment>
                );
              })}
            </TBody>
          </Table>
        </TableScroll>
        ) : (
          // Below 1024 px (a tablet too, where the grid hid Remove): each line is a card with the same fields and handlers as the grid row (one is mounted, never both,
          // so Enter-to-advance always finds the field on screen). Steppers and Remove are 48 px.
          <ol className="space-y-3 p-3" aria-label="Line items">
            {lines.map((l, idx) => {
              const rateNote = rateNoteOf(l);
              return (
                <li key={l.key} className={cx('rounded-xl border p-3', l.overBy > 0 ? 'border-amber-300 bg-amber-50/60' : 'border-slate-200')}>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <span className="text-label-sm font-semibold uppercase tracking-wider text-slate-500">Line {idx + 1}</span>
                    {l.item && (
                      <Badge tone={interState ? 'violet' : 'slate'}>
                        GST {l.item.gstRate}%{interState ? ' · IGST' : ''}
                      </Badge>
                    )}
                  </div>
                  {itemPicker(l)}
                  {lineAlerts(l, idx)}
                  <div className="mt-3 space-y-3">
                    {/* A <div>, not a wrapping <label>: the picker carries its own name, and a click in its open list must
                        not reach a label and reopen it */}
                    <div>
                      <span className="label">Godown</span>
                      {godownPicker(l, idx)}
                    </div>
                    {l.item && (
                      <div>
                        <span className="label">Available</span>
                        <StockGlance stock={l.item.stock} uom={l.item.primaryUom} precision={l.item.uomPrecision} highlight={l.godownId} />
                      </div>
                    )}
                    <div>
                      <span className="label">Quantity{l.item ? ` (${l.item.primaryUom})` : ''}</span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={!l.item}
                          onClick={() => draft.updateLine(l.key, { quantity: stepQuantity(l.quantity, -1) })}
                          className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:text-slate-300"
                          aria-label={`One less, line ${idx + 1}`}
                        >
                          <Minus className="h-5 w-5" />
                        </button>
                        {qtyInput(l, idx, 'h-12 min-w-0 flex-1')}
                        <button
                          type="button"
                          disabled={!l.item}
                          onClick={() => draft.updateLine(l.key, { quantity: stepQuantity(l.quantity, 1) })}
                          className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:text-slate-300"
                          aria-label={`One more, line ${idx + 1}`}
                        >
                          <Plus className="h-5 w-5" />
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 items-start gap-3">
                      <div className="min-w-0">
                        <span className="label">Rate</span>
                        {rateInput(l, idx, 'h-12')}
                        {l.item && rateProblem(l.unitPrice) && <p className="mt-1 text-right text-[11px] text-rose-700">{rateProblem(l.unitPrice)}</p>}
                        {l.item && customer && <PriceSourceChip check={lineCheck(l.key)} level={draft.priceLevel} />}
                      </div>
                      <div className="min-w-0 text-right">
                        <span className="label">Amount</span>
                        <div className="flex min-h-[48px] flex-col justify-center tabular-nums">
                          <span className="whitespace-nowrap font-semibold text-slate-900">{l.amounts ? formatINR(l.amounts.lineTotal) : '—'}</span>
                          {l.amounts && <span className="whitespace-nowrap text-[11px] text-slate-500">{formatINR(l.amounts.taxableAmount)} + tax</span>}
                        </div>
                      </div>
                    </div>
                    {rateNote && <div className="rounded-lg bg-slate-50 p-2">{rateNote}</div>}
                    <div className="flex justify-end">
                      <Button variant="ghost" size="md" offline="ok" onClick={() => draft.removeLine(l.key)} aria-label={`Remove line ${idx + 1}`} className="h-12 text-rose-600 hover:bg-rose-50 hover:text-rose-700">
                        <Trash2 className="h-4 w-4" /> Remove
                      </Button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        <div className="border-t border-slate-100 px-4 py-2">
          <Button variant="ghost" size={wide ? 'sm' : 'md'} onClick={() => setFocusNext(`${draft.addLine()}:item`)} className={wide ? undefined : 'h-12 w-full'}>
            + Add line item
          </Button>
        </div>
      </section>

      {/* ---------- Footer ---------- */}
      <section className="card flex flex-wrap items-start justify-between gap-6 p-5">
        <div className="max-w-xl flex-1 space-y-3">
          {(inactiveRefusal || inactiveCustomer) && (
            <div role="alert">
              <Alert tone="rose" icon={<AlertTriangle className="h-4 w-4" />}>
                <b>Customer deactivated.</b> {inactiveRefusal ?? customerInactiveWords(customer?.name)}
              </Alert>
            </div>
          )}
          {shelfRefusal && (
            <div role="alert">
              <Alert tone="rose" icon={<AlertTriangle className="h-4 w-4" />}>
                <b>Shelf life too short for an instant counter sale.</b> {shelfRefusal.lead}
                <ul className="mt-1 list-disc pl-5">
                  {shelfRefusal.lines.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
                <div className="mt-1 text-xs">{shelfRefusal.next}</div>
              </Alert>
            </div>
          )}
          {shelfBlocked && (
            <Alert tone="amber" icon={<AlertTriangle className="h-4 w-4" />}>
              <b>Short shelf life.</b> A chosen batch has fewer days left than {customer?.name ?? 'the customer'} takes: give the reason under that line (at least 3 characters) before submitting.
            </Alert>
          )}
          {willHold && customer && credit && (
            <Alert tone="rose" icon={<AlertTriangle className="h-4 w-4" />}>
              <b>Credit blocked — this order will go on Credit Hold.</b> {credit.reasons.filter((r) => !r.includes('%')).join(' · ')}. Stock is still reserved while the supervisor decides.
              <TextArea
                className="mt-2 bg-white"
                minRows={2}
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
          <DocumentTotals {...totalsOf(totals, interState, settings ? { freight: settings.freightLedger, discount: settings.discountLedger } : undefined)} />
          {editing ? (
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" onClick={draft.reset}>
                Discard changes
              </Button>
              <Button onClick={onSaveEdit} disabled={!canSubmit} busy={saveEdit.isPending} busyLabel="Saving…">
                <Save className="h-4 w-4" /> Save changes <span className="kbd ml-1 border-brand-400 bg-brand-500 text-brand-50">F4</span>
              </Button>
            </div>
          ) : (
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={draft.reset}>
              Clear
            </Button>
            <Button variant="secondary" offline="pause" onClick={onSaveDraft} disabled={!customer || validLines.length === 0 || rateRefused || inactiveCustomer} busy={submit.isPending && submit.variables === false} busyLabel="Saving draft…">
              <Save className="h-4 w-4" /> Save draft
            </Button>
            {/* POST /orders/counter-sale (order:counter_sale): shown only to those it lets through */}
            {actor.can(DESK_ACCESS.counterSale) && (
              <Tooltip content={priceHold ? 'Needs the supervisor’s price approval: submit as a counter pickup' : null} focusable={priceHold}>
                <Button variant="success" onClick={() => setPayOpen(true)} disabled={!canSubmit || priceHold}>
                  <Banknote className="h-4 w-4" /> Instant counter sale
                </Button>
              </Tooltip>
            )}
            <Button onClick={onSubmit} disabled={!canSubmit} busy={submit.isPending && submit.variables === true} busyLabel="Submitting…">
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
        // D2-50: the payment checked by the dialog, then the review; only its Confirm makes the invoice. A failure keeps the
        // review open: its Confirm again sends the same sale (the form names the order the server kept, below)
        onConfirm={(p) =>
          void confirmFinal({
            ...counterSaleReview({ customer: customer?.name ?? '', total: totals.grandTotal, payment: p, lines: reviewLines() }),
            send: () =>
              counterSale.mutateAsync(p, {
                onSuccess: (o) => {
                  setPayOpen(false);
                  setInvoice(o);
                  draft.reset();
                  // 0.2.0 step 4-5: the sale completes at once; its invoice opens for printing when Tally gives the number (InvoiceModal waits)
                  toast.success(hasNumber(o.invoiceNo) ? `${o.invoiceNo}: counter sale paid; the invoice is ready to print.` : `${o.orderNo}: counter sale paid and invoiced. The invoice opens for printing as soon as Tally gives its number.`);
                  if (o.changeDue > 0) toast.info(`Return change: ${formatINR(o.changeDue)}`);
                },
                // Taking payment cannot help a deactivated customer, nor a batch short of the customer's minimum shelf life: the
                // dialog closes and the screen says why
                onError: (e) => {
                  // The sale exists (0.2.0 F5): its receipt was taken. The form now names that order, so the next Confirm finishes it
                  // (the server answers SALE_IN_PROGRESS and the till completes it) and never sells it a second time
                  const saleOrder = saleOrderOf(e);
                  if (saleOrder && draft.orderId !== saleOrder) draft.set({ orderId: saleOrder });
                  if (customerInactiveMessage(e) || shelfShortOf(e)) setPayOpen(false);
                },
              }),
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
              {result.customer.name} · {formatINR(result.grandTotal)} · {countOf(result.items.length, 'line')}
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

/** Which price applies to the line: the customer's own, a wider rule's, the order's level's or a fallback's, or none yet; and whether it is being updated. */
function PriceSourceChip({ check, level }: { check: LineCheck | undefined; level: PriceLevel }) {
  const levelName = useLevelName();
  if (!check) return null;
  const at = check.priceLevelCode ?? level;
  const state = check.priceState === 'UPDATING' ? ' · being updated' : check.priceState === 'STOPPED' ? ' · its update stopped: tell the supervisor' : '';
  const from =
    check.source === 'CUSTOMER_RULE'
      ? `${check.priceLabel ?? 'Customer rule'} ${formatRate(check.listPrice!)}`
      : check.source === 'CUSTOMER'
      ? `Customer ${formatRate(check.listPrice!)}${check.customer?.sampleCount ? ` · ${check.customer.sampleCount}× to ${check.customer.lastDate ? formatBusinessDate(check.customer.lastDate) : ''}` : ''}`
      : check.source === 'LEVEL'
        ? `${levelName(at)} ${formatRate(check.listPrice!)}${check.fallback ? ` (${levelName(level)} has none)` : ''}`
        : 'No list price';
  const text = from + state;
  const own = check.source === 'CUSTOMER' || check.source === 'CUSTOMER_RULE';
  return (
    // The whole label shows, wrapped in the narrow rate column; the tooltip (hover, focus or a tap) adds where a customer rate came from
    <Tooltip content={check.source === 'CUSTOMER' && check.customer?.sampleCount ? `${text}. The customer's most frequent sampled rate: ${countOf(check.customer.sampleCount, 'invoice line')}, last on ${check.customer.lastDate}` : text} focusable block className="mt-1">
      <span className={cx('block break-words text-right text-[11px] leading-snug', own ? 'text-indigo-700' : check.source === 'NONE' || check.fallback ? 'text-amber-700' : 'text-slate-500')}>{text}</span>
    </Tooltip>
  );
}

/** A3: a rate other than the price that applies — the reason (presets + note) and what it triggers. Never a cost. */
function RateNote({ check: c, reason, note, onReason, onNote, onUse }: { check: LineCheck; reason: RateReason | null; note: string; onReason: (r: RateReason | null) => void; onNote: (n: string) => void; onUse: (price: number) => void }) {
  const missing = c.reasonMissing;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      {c.listPrice != null && c.needsReason && (
        <Badge tone={c.cutHold ? 'rose' : c.above ? 'indigo' : 'amber'}>
          {c.deviationPct! > 0 ? '+' : ''}
          {c.deviationPct}% vs {c.source === 'CUSTOMER' || c.source === 'CUSTOMER_RULE' ? 'customer' : 'list'} {formatRate(c.listPrice)}
        </Badge>
      )}
      {c.listPrice != null && c.needsReason && (
        <button type="button" className="min-h-[28px] font-semibold text-brand-700 hover:underline" onClick={() => onUse(c.listPrice!)}>
          Use {formatRate(c.listPrice)}
        </button>
      )}
      {c.cutHold && <Badge tone="rose">more than the allowed cut · needs supervisor approval</Badge>}
      {c.belowCost && <Badge tone="rose">below cost (needs supervisor approval)</Badge>}
      {c.belowMinMargin && <Badge tone="amber">below minimum margin</Badge>}
      {c.cost != null && <span className="text-slate-500">cost {formatINR(c.cost)} · margin {c.marginPct ?? '—'}%</span>}
      {c.needsReason && (
        <>
          <Select
            ariaLabel="Reason for the rate"
            className={cx('h-8 w-auto py-0 text-xs', missing && !reason && 'border-amber-400')}
            value={reason ?? ''}
            placeholder="Reason for this rate…"
            onChange={(v) => onReason((v || null) as RateReason | null)}
            options={RATE_REASON_OPTIONS}
          />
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
      <NumberInput
        min={0}
        step="0.01"
        aria-label="Discount amount"
        className={cx('h-9 text-right tabular-nums', check?.over && 'border-rose-400')}
        placeholder="0.00"
        value={amount}
        onChange={(e) => onChange({ discountAmount: e.target.value })}
      />
      {value > 0 && (
        <>
          <Select
            ariaLabel="Reason for the discount"
            className={cx('h-8 py-0 text-xs', check?.reasonMissing && !reason && 'border-amber-400')}
            value={reason ?? ''}
            placeholder="Reason for the discount…"
            onChange={(v) => onChange({ discountReason: (v || null) as DiscountReason | null })}
            options={DISCOUNT_REASON_OPTIONS}
          />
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
