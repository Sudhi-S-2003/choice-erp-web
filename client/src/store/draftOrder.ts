// Active order being keyed at the billing desk (claude.md §2: Zustand for draft orders).
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Channel, DiscountReason, OrderPriority, OrderStatus, PaymentMode, PriceLevel, RateReason } from '../types';
import type { ShipToDraft } from '../domain/shipTo';

export interface DraftLine {
  key: string;
  itemId: string | null;
  godownId: string;
  quantity: string;
  unitPrice: string;
  /** A3: billing's reason when the rate differs from the price that applies. */
  rateReason?: RateReason | null;
  rateNote?: string;
  /**
   * 0.1.0 (A7): the batch chosen for the line (null or absent: earliest expiry first), cleared when the item or the godown
   * changes; and why a batch short of the customer's minimum shelf life is sold anyway.
   */
  chosenBatchId?: string | null;
  shelfNote?: string;
}

interface DraftFields {
  orderId: string | null;
  /** C1: status of the submitted order being edited (null for a new order; 'DRAFT' for a saved draft). */
  editStatus: OrderStatus | null;
  editOrderNo: string | null;
  customerId: string | null;
  /** A2: the order's channel (null = the customer's) and billing's reason when it differs. */
  channel: Channel | null;
  channelReason: string;
  priceLevel: PriceLevel;
  godownId: string;
  deliveryRequired: boolean;
  paymentMode: PaymentMode;
  priority: OrderPriority;
  /** YYYY-MM-DD; empty means "default for the fulfilment type". */
  wantedBy: string;
  /** A3: the invoice discount after tax (rupees, as typed) and its reason. */
  discountAmount: string;
  discountReason: DiscountReason | null;
  discountNote: string;
  /** 0.2.0 D2-52 (D8): the bill's Ship to (null: the customer's address) and "third party delivery" (the customer's state stays the place of supply). */
  shipTo: ShipToDraft | null;
  thirdPartyDelivery: boolean;
  lines: DraftLine[];
}

interface DraftState extends DraftFields {
  set: (patch: Partial<DraftFields>) => void;
  updateLine: (key: string, patch: Partial<DraftLine>) => void;
  addLine: (after?: string, init?: Partial<DraftLine>) => string;
  removeLine: (key: string) => void;
  reset: () => void;
  /**
   * A1: another company's book was opened — start a fresh order. `godownId` is that book's main godown when the caller
   * has it; left out, order entry starts the order from the main godown once the book's godowns have loaded.
   */
  clearForBook: (godownId?: string) => void;
}

/** The day an order not yet submitted is wanted by: the draft's own, or the default when it has none or its day has passed (YYYY-MM-DD). */
export const wantedByOf = (kept: string, today: string, usual: string) => (kept >= today ? kept : usual);

let seq = 0;
const lineKey = () => `ln-${Date.now().toString(36)}-${seq++}`;
export const blankLine = (godownId: string): DraftLine => ({ key: lineKey(), itemId: null, godownId, quantity: '', unitPrice: '' });

// C1: Cash & Carry is every order's default level; a customer with a level of its own, or an order for Lulu, takes that one (orderLevelOf).
const initial = {
  orderId: null,
  editStatus: null,
  editOrderNo: null,
  customerId: null,
  channel: null as Channel | null,
  channelReason: '',
  priceLevel: 'CASH_AND_CARRY' as PriceLevel,
  godownId: 'gdn-chk',
  deliveryRequired: true,
  paymentMode: 'CREDIT' as PaymentMode,
  priority: 'STANDARD' as OrderPriority,
  wantedBy: '',
  discountAmount: '',
  discountReason: null as DiscountReason | null,
  discountNote: '',
  shipTo: null as ShipToDraft | null,
  thirdPartyDelivery: false,
};

const OLD_LEVELS: Readonly<Record<string, PriceLevel>> = { 'Cash & Carry': 'CASH_AND_CARRY', Retail: 'RETAIL', Lulu: 'LULU' };

export const useDraftOrder = create<DraftState>()(
  persist(
    (set, get) => ({
      ...initial,
      lines: [blankLine(initial.godownId)],
      set: (patch) => set(patch),
      updateLine: (key, patch) => set({ lines: get().lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }),
      addLine: (after, init) => {
        const line = { ...blankLine(get().godownId), ...init };
        const lines = [...get().lines];
        const idx = after ? lines.findIndex((l) => l.key === after) : lines.length - 1;
        lines.splice(idx + 1, 0, line);
        set({ lines });
        return line.key;
      },
      removeLine: (key) => {
        const lines = get().lines.filter((l) => l.key !== key);
        set({ lines: lines.length ? lines : [blankLine(get().godownId)] });
      },
      reset: () => set({ ...initial, godownId: get().godownId, lines: [blankLine(get().godownId)] }),
      clearForBook: (godownId = '') => set({ ...initial, godownId, lines: [blankLine(godownId)] }),
    }),
    {
      name: 'choice-erp-draft-order-v5',
      version: 1,
      // Before 0.1.0 a level was kept by its name on screen; it is its code now
      migrate: (kept) => {
        const draft = kept as DraftState;
        return { ...draft, priceLevel: OLD_LEVELS[draft.priceLevel] ?? draft.priceLevel };
      },
    },
  ),
);
