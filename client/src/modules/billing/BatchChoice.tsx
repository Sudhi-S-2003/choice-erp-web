// A line's batch on order entry (release 0.1.0 A7; choice-doc plans/0.1.0/S3-BUILD-CONTRACT.md sections 6 to 6.2): the batches
// of the line's item at its godown from GET /inventory/order-batches (batch, lot, expiry, days left and free quantity, never a
// cost), earliest expiry first, with "Earliest expiry first" as the default (no choice: allocation takes the earliest batch
// with the customer's minimum left and tops up from the next). A chosen batch with fewer days left than the customer's
// minimum needs a shelf note of at least 3 characters before the order is submitted, and the order then waits for the
// supervisor's price approval ("short shelf life"); the note field and that warning show under the picker.
//
// Keys: Tab to the batch field; Enter, Space or Down opens it, Up and Down move, a typed word searches (batch number, expiry,
// days left), Enter chooses, Esc closes (keys.ts `choose`, `pickByTyping`). Tab then reaches the shelf note when one is needed.
// Shown only to someone who may read the batch list (DESK_ACCESS.orderBatches: order:create or inventory:stock_read).
import { AlertTriangle, CalendarClock } from 'lucide-react';
import { useId, useMemo } from 'react';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { SearchSelect } from '../../components/SearchSelect';
import { cx } from '../../components/ui';
import { ErrorRef } from '../../components/messages';
import { AUTOMATIC_BATCH, batchPickerOptions, dayWords, daysLeftWords, expiryBadge, isShortShelf, SHELF_NOTE_MIN, shelfNoteMissing, type ExpiryBadge } from '../../domain/batchChoice';
import type { LineCheck } from '../../domain/pricing';
import type { ItemView } from '../../domain/views';
import { useActor } from '../../hooks/useActor';
import { useOrderBatches } from '../../hooks/useBillingReads';
import { formatQty } from '../../lib/format';
import { formatBusinessDate, hasExpiry } from '../../lib/time';
import { NearExpiryChip } from './shared';

export interface BatchChoiceProps {
  /** 1 for the first line: names the fields for screen readers. */
  lineNo: number;
  itemId: string;
  godownId: string;
  uom: string;
  precision: number;
  /** The customer's minimum shelf life (0 or absent: none). */
  minShelfLifeDays?: number | null;
  /** The line's chosen batch, null for earliest expiry first. */
  value: string | null;
  shelfNote: string;
  /** The line's price check: names a chosen batch the list does not hold, and says when it is short. */
  check?: LineCheck;
  /** The customer, for the short-shelf words. */
  customerName?: string | null;
  onChange: (batchId: string | null) => void;
  onShelfNote: (note: string) => void;
  disabled?: boolean;
}

/**
 * An item's near-expiry badge in order entry's search (0.1.0, A8): "Expires in 5 days" within the book's near-expiry window,
 * "Last day: expires tomorrow" in the stronger rose on the last day to sell, from the search's `earliestDaysLeft` (the order's
 * godown). An item read by id (no `earliestDaysLeft`) keeps the next-expiry chip. `nearExpiryDays` is the book's window, read
 * once by the screen (not once per option of the search's list).
 */
export function ItemExpiryBadge({ item, nearExpiryDays }: { item: Pick<ItemView, 'nextExpiry' | 'earliestDaysLeft' | 'earliestExpiry'>; nearExpiryDays: number | null | undefined }) {
  if (item.earliestDaysLeft === undefined) return <NearExpiryChip iso={item.nextExpiry} />;
  return <ExpiryBadgeView badge={expiryBadge(item.earliestDaysLeft, nearExpiryDays)} expiry={item.earliestExpiry ?? null} />;
}

/** The badge itself, from the settings already read (rendered alone in the tests). */
export function ExpiryBadgeView({ badge, expiry }: { badge: ExpiryBadge | null; expiry: string | null }) {
  if (!badge) return null;
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset',
        badge.lastDay ? 'bg-rose-600 text-white ring-rose-700' : 'bg-amber-50 text-amber-800 ring-amber-600/25',
      )}
    >
      <CalendarClock className="h-3 w-3" aria-hidden="true" />
      {badge.text}
      {/* The date for screen readers and copied text; the badge reads short on screen */}
      {expiry && <span className="sr-only"> (the earliest batch with free stock expires {formatBusinessDate(expiry)})</span>}
    </span>
  );
}

/** The batch field, and the shelf note when the chosen batch is short. Nothing for someone who may not read the batches. */
export function BatchChoice(p: BatchChoiceProps) {
  const mayRead = useActor().can(DESK_ACCESS.orderBatches);
  if (!mayRead) return null;
  return <BatchChoiceField {...p} />;
}

function BatchChoiceField({ lineNo, itemId, godownId, uom, precision, minShelfLifeDays, value, shelfNote, check, customerName, onChange, onShelfNote, disabled }: BatchChoiceProps) {
  const ids = useId();
  const { data, isLoading, error, refetch } = useOrderBatches(itemId, godownId, minShelfLifeDays);
  const batches = data?.items;
  const chosenRow = value ? batches?.find((b) => b.batchId === value) : undefined;
  // The chosen batch's days left: the list's row, else the price check's reading of it (a batch reserved for this order)
  const chosenDays = chosenRow?.daysLeft ?? (check?.chosenBatchId === value ? check?.chosenBatch?.daysLeft : undefined) ?? null;
  const chosenName = chosenRow ? null : check?.chosenBatchId === value && check?.chosenBatch ? check.chosenBatch.label : null;
  const options = useMemo(
    () =>
      batchPickerOptions(batches ?? [], {
        uom,
        minShelfLifeDays,
        preselectedBatchId: data?.preselectedBatchId ?? null,
        chosen: value ? { batchId: value, label: chosenName ?? 'The batch chosen before', daysLeft: chosenDays } : null,
        formatQty: (n) => formatQty(n, precision),
      }),
    [batches, uom, minShelfLifeDays, data?.preselectedBatchId, value, chosenName, chosenDays, precision],
  );
  const short = !!value && (chosenRow?.short || isShortShelf(chosenDays, minShelfLifeDays) || !!(check?.chosenBatchId === value && check?.shortShelf));
  const noteMissing = short && shelfNoteMissing(shelfNote);
  const more = data && data.pagination.totalItems > data.items.length ? `The earliest ${data.items.length} of ${data.pagination.totalItems} batches` : undefined;
  const noteId = `${ids}-note`;
  const shortId = `${ids}-short`;

  return (
    <div className="mt-2 space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={`${ids}-batch`} className="text-xs font-semibold text-slate-600">
          Batch
        </label>
        <div className="min-w-0 flex-1 basis-56">
          <SearchSelect
            id={`${ids}-batch`}
            ariaLabel={`Batch, line ${lineNo}`}
            value={value ?? AUTOMATIC_BATCH}
            onChange={(v) => onChange(v === AUTOMATIC_BATCH ? null : v)}
            options={options}
            searchPlaceholder="Batch number, expiry or days left"
            more={more}
            loading={isLoading}
            busy={isLoading}
            disabled={disabled}
            className="h-9 text-sm"
            invalid={noteMissing}
            describedBy={short ? shortId : undefined}
          />
        </div>
      </div>
      {error && !data && (
        <p className="text-xs text-rose-700" role="alert">
          Could not read the batches for this line: {error.message}{' '}
          <button type="button" className="font-semibold underline [@media(pointer:coarse)]:min-h-[44px]" onClick={() => void refetch()}>
            Try again
          </button>
          <ErrorRef error={error} />
        </p>
      )}
      {data && data.items.length === 0 && !value && <p className="text-xs text-slate-500">No batch with free, unexpired stock at this godown: the line takes what allocation finds.</p>}
      {/* The price check's own reading of the chosen batch (never a cost): what the order will be checked and held by */}
      {value && check?.chosenBatchId === value && (
        <p className={cx('text-xs', check.chosenBatch && check.chosenBatch.daysLeft > 0 ? 'text-slate-600' : 'font-semibold text-rose-700')} role="status">
          {check.chosenBatch
            ? `Price check: batch ${check.chosenBatch.label}, ${hasExpiry(check.chosenBatch.expiryDate) ? `expires ${formatBusinessDate(check.chosenBatch.expiryDate)}, ${daysLeftWords(check.chosenBatch.daysLeft).toLowerCase()}` : 'no expiry date'}${check.chosenBatch.daysLeft <= 0 ? ': expired stock cannot be sold, choose another batch' : ''}.`
            : 'The chosen batch is not stock of this item at this godown any more: choose another batch.'}
        </p>
      )}
      {short && (
        <div id={shortId} className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs text-amber-900">
          <div className="flex items-start gap-1.5">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              <b>Short shelf life.</b> This batch has {chosenDays != null ? dayWords(chosenDays) : 'fewer days'} left; {customerName || 'the customer'} takes at least{' '}
              {dayWords(minShelfLifeDays ?? 0)}. Give the reason to sell it anyway: the order then waits for the supervisor&rsquo;s price approval.
            </span>
          </div>
          <label htmlFor={noteId} className="sr-only">
            Shelf note, line {lineNo}
          </label>
          <input
            id={noteId}
            className={cx('input mt-1.5 h-9 bg-white py-0 text-xs', noteMissing && 'border-amber-500')}
            placeholder={`Why it is sold anyway (at least ${SHELF_NOTE_MIN} characters)`}
            maxLength={500}
            value={shelfNote}
            aria-invalid={noteMissing || undefined}
            onChange={(e) => onShelfNote(e.target.value)}
          />
        </div>
      )}
    </div>
  );
}
