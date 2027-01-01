// Release 0.1.0, step 3 on the billing desk (choice-doc plans/0.1.0/S3-BUILD-CONTRACT.md sections 6 to 6.2 and 7.7): a line's
// batch choice and the customer's minimum shelf life (A7), the item search's near-expiry badge (A8), and the refusals of the
// counter and the discrepancy queue's wrong-batch actions, in plain words. Pure: no data access, never a cost.
//
// The rules are the services' own:
//  - A chosen batch is short when it has fewer days left than the customer's minimum and has not expired (order-sales
//    price-check.ts `shortShelf`). A short one needs a shelf note of at least 3 characters before the order is submitted,
//    and the order then waits in PRICE_HOLD with the reason "short shelf life" for the supervisor's approval.
//  - The minimum is 0 (none) to 365 days (customer-receivables UpdateShelfLifeDto), changed with a reason of at least 3
//    characters; the sister company's own ledger takes none.
//  - Days left count from today's business date; a batch is expired from its expiry day (0 days left or fewer), and its
//    last day to sell is the day before (1 day left: the LAST_DAY stage of inventory's near-expiry.ts).
import { isApiError } from '../api/errors';
import { countOf } from '../lib/format';
import { formatBusinessDate, hasExpiry } from '../lib/time';
import { batchLabel, DISCREPANCY_LABELS } from './inventory';

/** The fewest characters a shelf note, or the reason for a new minimum, may have (the services' own check). */
export const SHELF_NOTE_MIN = 3;
/** The customer's minimum shelf life: 0 (none) to 365 days. */
export const SHELF_LIFE_MAX = 365;

/** Fewer days left than the customer's minimum, and not yet expired: the line needs a shelf note and the supervisor. */
export function isShortShelf(daysLeft: number | null | undefined, minShelfLifeDays: number | null | undefined): boolean {
  const min = minShelfLifeDays ?? 0;
  return daysLeft != null && min > 0 && daysLeft > 0 && daysLeft < min;
}

/** A shelf note (or a reason) too short to send. */
export const shelfNoteMissing = (note: string | null | undefined) => (note ?? '').trim().length < SHELF_NOTE_MIN;

/** The chosen batch is short and the line has no usable shelf note yet: the order cannot be submitted. */
export const needsShelfNote = (daysLeft: number | null | undefined, minShelfLifeDays: number | null | undefined, note: string | null | undefined) =>
  isShortShelf(daysLeft, minShelfLifeDays) && shelfNoteMissing(note);

/** "1 day", "12 days" (the services' own count words). */
export const dayWords = (n: number) => countOf(n, 'day');

/** The customer's minimum in words: "No minimum" or "At least 30 days left". */
export const minShelfLifeWords = (min: number | null | undefined) => (!min || min <= 0 ? 'No minimum' : `At least ${dayWords(min)} left`);

/** A batch's days in words: "12 days left", "Last day: expires tomorrow", "Expired 2 days ago" (expired from its expiry day). */
export function daysLeftWords(daysLeft: number): string {
  if (daysLeft <= 0) return daysLeft === 0 ? 'Expired today' : `Expired ${dayWords(-daysLeft)} ago`;
  return daysLeft === 1 ? 'Last day: expires tomorrow' : `${dayWords(daysLeft)} left`;
}

// ---------------------------------------------------------------- the batch picker on an order line

/** A batch as the order-batches route gives it (no cost). */
export interface OrderBatchOption {
  batchId: string;
  batchNumber: string;
  lot: number;
  expiryDate: string;
  daysLeft: number;
  qtyFree: number;
  short: boolean;
}

/** The option's name: "B-123", or "B-123 (lot 2)" for a later lot. */
export const batchOptionLabel = (b: Pick<OrderBatchOption, 'batchNumber' | 'lot'>) => batchLabel(b);

/** What the option says under its name: expiry, days left, free quantity, and when it is short of the customer's minimum. */
export function batchOptionHint(b: OrderBatchOption, uom: string, minShelfLifeDays: number | null | undefined, formatQty: (n: number) => string): string {
  const parts = [...(hasExpiry(b.expiryDate) ? [`Expires ${formatBusinessDate(b.expiryDate)}`, daysLeftWords(b.daysLeft)] : ['No expiry date']), `${formatQty(b.qtyFree)} ${uom} free`];
  if (b.short || isShortShelf(b.daysLeft, minShelfLifeDays)) parts.push(`short of the customer's ${dayWords(minShelfLifeDays ?? 0)}: needs a reason and approval`);
  return parts.join(' · ');
}

/** The value the picker holds for "no choice": earliest expiry first, as allocation takes it. */
export const AUTOMATIC_BATCH = '';

/** The automatic option's words, naming the batch allocation would take first when the list says which. */
export function automaticBatchLabel(first: Pick<OrderBatchOption, 'batchNumber' | 'lot' | 'expiryDate'> | null | undefined): string {
  // Short, so the batch and its expiry show in a narrow line field (26 Nov 2026); the list's hint says it is earliest expiry first
  return first ? `Auto: ${batchLabel(first)}, ${hasExpiry(first.expiryDate) ? `exp. ${formatBusinessDate(first.expiryDate)}` : 'no expiry date'}` : 'Auto: earliest expiry first';
}

/**
 * The picker's options, in the order allocation takes the batches (the route's own order), the automatic one first. A chosen
 * batch the list does not hold (reserved for this order, or gone) stays as an option named from the price check, so an edit
 * never loses it silently.
 */
export function batchPickerOptions(
  batches: readonly OrderBatchOption[],
  opts: { uom: string; minShelfLifeDays?: number | null; preselectedBatchId?: string | null; chosen?: { batchId: string; label: string; daysLeft: number | null } | null; formatQty: (n: number) => string },
): { value: string; label: string; hint?: string }[] {
  const first = batches.find((b) => b.batchId === opts.preselectedBatchId) ?? null;
  const out: { value: string; label: string; hint?: string }[] = [{ value: AUTOMATIC_BATCH, label: automaticBatchLabel(first), hint: 'Earliest expiry first; tops up from the next batches when one runs out' }];
  for (const b of batches) out.push({ value: b.batchId, label: batchOptionLabel(b), hint: batchOptionHint(b, opts.uom, opts.minShelfLifeDays, opts.formatQty) });
  const chosen = opts.chosen;
  if (chosen && !batches.some((b) => b.batchId === chosen.batchId)) {
    out.push({ value: chosen.batchId, label: chosen.label, hint: chosen.daysLeft != null ? `${daysLeftWords(chosen.daysLeft)} · chosen before; not free now` : 'Chosen before; not free now' });
  }
  return out;
}

// ---------------------------------------------------------------- the item search's near-expiry badge (A8)

export interface ExpiryBadge {
  text: string;
  /** Amber within the near-expiry window; rose, the stronger style, on the last day to sell. */
  tone: 'amber' | 'rose';
  lastDay: boolean;
}

/**
 * The badge on an item in order entry's search, from its earliest unexpired batch with free stock (GET /inventory/items
 * `earliestDaysLeft`): "Expires in 5 days" within the book's near-expiry window, "Last day: expires tomorrow" on the last day
 * to sell, nothing outside the window or when there is no such batch.
 */
export function expiryBadge(daysLeft: number | null | undefined, nearExpiryDays: number | null | undefined): ExpiryBadge | null {
  if (daysLeft == null || daysLeft <= 0) return null;
  if (daysLeft === 1) return { text: 'Last day: expires tomorrow', tone: 'rose', lastDay: true };
  if (nearExpiryDays == null || daysLeft > nearExpiryDays) return null;
  return { text: `Expires in ${dayWords(daysLeft)}`, tone: 'amber', lastDay: false };
}

// ---------------------------------------------------------------- refusals in words

const record = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {});
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

/** How a counter sale's line is named in a refusal: its place in the sale and its item. */
export interface RefusedLine {
  /** 1 for the first line of the sale. */
  lineNo: number;
  name: string;
  uom: string;
}

/**
 * 409 SHELF_LIFE_SHORT on an instant counter sale (order-sales counter-sales.service.ts assertShelfLife), in words: each short
 * chosen batch with its days left against the minimum, and each line only short stock could cover. `lineAt` names a line
 * from its index in the sale's lines. Null for any other error.
 */
export function shelfLifeShortWords(e: unknown, lineAt: (index: number) => RefusedLine | null): { lead: string; lines: string[]; next: string } | null {
  if (!isApiError(e) || e.code !== 'SHELF_LIFE_SHORT') return null;
  const d = record(e.details);
  const min = num(d.minShelfLifeDays) ?? 0;
  const name = (index: unknown) => {
    const i = num(index);
    const l = i == null ? null : lineAt(i);
    return l ? `Line ${l.lineNo}, ${l.name}` : 'A line';
  };
  const lines: string[] = [];
  for (const b of Array.isArray(d.shortBatches) ? d.shortBatches : []) {
    const r = record(b);
    const left = num(r.daysLeft);
    lines.push(`${name(r.index)}: the chosen batch has ${left == null ? 'fewer days' : dayWords(left)} left, under the customer's minimum of ${dayWords(min)}.`);
  }
  for (const q of Array.isArray(d.shortQty) ? d.shortQty : []) {
    const r = record(q);
    const i = num(r.index);
    const l = i == null ? null : lineAt(i);
    const qty = num(r.qty);
    lines.push(`${name(r.index)}: ${qty == null ? 'part of it' : `${qty} ${l?.uom ?? ''}`.trim()} is short of stock with at least ${dayWords(min)} left.`);
  }
  return {
    lead: `This customer takes stock with at least ${dayWords(min)} of shelf life left, so the instant counter sale was not made.`,
    lines: lines.length ? lines : [e.message],
    next: 'Choose another batch or cut the quantity; or submit it as a counter pickup, where a short batch goes to the supervisor for approval.',
  };
}

/**
 * The discrepancy queue's wrong-batch refusals (order-sales orders.service.ts usePickedBatch, pickAgain), in words; null for
 * any other error, which shows the service's own sentence. `picked` names the batch the godown picked.
 */
export function wrongBatchRefusal(e: unknown, picked: string | null): string | null {
  if (!isApiError(e)) return null;
  const d = record(e.details);
  const batch = picked ? `batch ${picked}` : 'the batch the godown picked';
  switch (e.code) {
    case 'BATCH_EXPIRED': {
      const on = str(d.expiryDate);
      return `${upper(batch)} expired${on ? ` on ${formatBusinessDate(on)}` : ''}, and expired stock cannot be sold. Use Pick again, so the godown picks the right batch.`;
    }
    case 'SHELF_NOTE_REQUIRED': {
      const left = num(d.daysLeft);
      const min = num(d.minShelfLifeDays);
      return `${upper(batch)} has ${left == null ? 'fewer days' : dayWords(left)} left, under the customer's minimum${min == null ? '' : ` of ${dayWords(min)}`}. Give the reason to sell it anyway (at least ${SHELF_NOTE_MIN} characters); the order then waits for the supervisor's approval.`;
    }
    case 'CHOSEN_BATCH_GONE':
      return `${upper(batch)} is no longer stock of this item at this godown. Use Pick again instead.`;
    case 'NOT_WRONG_BATCH':
      return 'This line is no longer flagged as a wrong batch: someone may have resolved it already. Edit the order to resolve what is left.';
    case 'LINE_NOT_FOUND':
      return 'This line is no longer on the order: it was changed meanwhile. Close it and look at the order again.';
    case 'ORDER_INVALID_STATE':
      return 'The order is no longer waiting on this discrepancy: it was resolved or moved on meanwhile.';
    default:
      return null;
  }
}

const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The shelf note's need, when the service refused "Use the picked batch" for it: what the note dialog says. Null otherwise. */
export function shelfNoteAsked(e: unknown): { daysLeft: number | null; minShelfLifeDays: number | null } | null {
  if (!isApiError(e) || e.code !== 'SHELF_NOTE_REQUIRED') return null;
  const d = record(e.details);
  return { daysLeft: num(d.daysLeft), minShelfLifeDays: num(d.minShelfLifeDays) };
}

// ---------------------------------------------------------------- the godown's discrepancy reasons on billing's screens

/**
 * A flagged line's reason in the godown's words (inventory DISCREPANCY_LABELS: "Wrong Batch Picked", "Wrong Brand Stored in
 * Location", ...). A reason the screen does not know yet shows as its own words rather than nothing.
 */
export function discrepancyLabel(reason: string | null | undefined): string {
  if (!reason) return '—';
  return (DISCREPANCY_LABELS as Readonly<Record<string, string>>)[reason] ?? upper(reason.replace(/_/g, ' ').toLowerCase());
}

// ---------------------------------------------------------------- the order's short-shelf hold

/** The order waits in PRICE_HOLD for a short shelf life (the service's hold reason names it). */
export const shortShelfHold = (o: { status: string; priceHoldReasons?: readonly string[] | null }) =>
  o.status === 'PRICE_HOLD' && (o.priceHoldReasons ?? []).some((r) => /short shelf life/i.test(r));

/**
 * One short-shelf line the supervisor approves on a price hold: the item, the chosen batch with its lot, its expiry and days
 * left against the customer's minimum, and billing's shelf note. `batch`, `expiryDate` and `daysLeft` are null when only the
 * order (not the price review) was read.
 */
export interface ShortShelfLine {
  lineId: string | null;
  itemName: string;
  batch: string | null;
  expiryDate: string | null;
  daysLeft: number | null;
  minShelfLifeDays: number | null;
  shelfNote: string | null;
}

/**
 * The short-shelf lines of a price hold, from the price review's re-run check (GET /orders/:id/price-review: the lines the
 * approval will record in `priceApproval.shortShelf`, each with the service's batch label), billing's note from the check,
 * else from the order's line. The minimum is the one the order was submitted with, which the check used.
 */
export function shortShelfFromCheck(
  check: { lines: readonly { lineId: string | null; name: string; shortShelf?: boolean; chosenBatch?: { label: string; expiryDate: string; daysLeft: number } | null; shelfNote?: string | null }[] },
  order: { minShelfLifeDays?: number; items: readonly { id: string; shelfNote?: string | null }[] },
): ShortShelfLine[] {
  return check.lines
    .filter((l) => l.shortShelf)
    .map((l) => ({
      lineId: l.lineId,
      itemName: l.name,
      batch: l.chosenBatch?.label ?? null,
      expiryDate: l.chosenBatch?.expiryDate ?? null,
      daysLeft: l.chosenBatch?.daysLeft ?? null,
      minShelfLifeDays: order.minShelfLifeDays ?? null,
      shelfNote: l.shelfNote?.trim() || order.items.find((i) => i.id === l.lineId)?.shelfNote?.trim() || null,
    }));
}

/**
 * The same from the order alone, for someone who may not read the price review (it carries cost): each line with a chosen
 * batch and a shelf note (the service keeps a note only on a short chosen batch). The batch and days are in the hold reasons.
 */
export function shortShelfFromOrder(order: { minShelfLifeDays?: number; items: readonly { id: string; chosenBatchId?: string | null; shelfNote?: string | null; item: { name: string } }[] }): ShortShelfLine[] {
  return order.items
    .filter((l) => !!l.chosenBatchId && !!l.shelfNote?.trim())
    .map((l) => ({ lineId: l.id, itemName: l.item.name, batch: null, expiryDate: null, daysLeft: null, minShelfLifeDays: order.minShelfLifeDays ?? null, shelfNote: l.shelfNote!.trim() }));
}
