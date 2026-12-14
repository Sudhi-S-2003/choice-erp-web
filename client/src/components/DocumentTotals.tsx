// A document's money summary: taxable value, the GST split (CGST + SGST within the state, IGST across states), freight and
// its GST (18%, SAC 9965, D2-52), a discount after tax, the round-off and the grand total, in Indian rupees (₹1,24,500.00,
// lib/format.ts). One component for every voucher: it replaces billing's TotalsBlock, the purchase order's PoTotals and the
// bill and credit-note blocks as each screen moves onto the API. A description list, so a screen reader reads each label
// with its amount.
import type { ReactNode } from 'react';
import { formatINR, formatSigned } from '../lib/format';
import { cx } from './ui';

export interface DocumentTotalsProps {
  /** Taxable value (before GST). */
  taxable: number;
  cgst?: number;
  sgst?: number;
  igst?: number;
  /** IGST instead of CGST + SGST. Left out: IGST when there is IGST and no CGST or SGST. */
  interState?: boolean;
  /** Freight or other charges added to the bill (a sale's freight is its taxable value, its GST below). Shown when above zero. */
  freight?: number;
  /** Freight's GST (D2-52, piece 9e: 18%, SAC 9965, as its own line): CGST 9% + SGST 9%, or IGST 18%. Shown when above zero. */
  freightCgst?: number;
  freightSgst?: number;
  freightIgst?: number;
  /** A discount taken after tax (GST stays on the full taxable value). Shown when above zero. */
  discount?: number;
  /** Shown when not zero, unless `showRoundOff` says always. */
  roundOff?: number;
  grandTotal: number;
  freightLabel?: string;
  discountLabel?: string;
  totalLabel?: string;
  /** Always show the round-off line, even at ₹0.00 (as printed invoices do). */
  showRoundOff?: boolean;
  /** Extra lines before the grand total (a TDS line, an advance adjusted). */
  extra?: ReactNode;
  /** Replaces the default width (full width on a phone, 320 px from 640 px). */
  className?: string;
}

export function DocumentTotals({
  taxable,
  cgst = 0,
  sgst = 0,
  igst = 0,
  interState,
  freight = 0,
  freightCgst = 0,
  freightSgst = 0,
  freightIgst = 0,
  discount = 0,
  roundOff = 0,
  grandTotal,
  freightLabel = 'Freight',
  discountLabel = 'Less discount (after tax)',
  totalLabel = 'Grand total',
  showRoundOff = false,
  extra,
  className,
}: DocumentTotalsProps) {
  const igstOnly = interState ?? (igst > 0 && cgst === 0 && sgst === 0);
  return (
    <div className={cx('min-w-0 text-sm tabular-nums', className ?? 'w-full sm:w-80')}>
      <dl className="space-y-1.5">
        <TotalRow label="Taxable value" value={formatINR(taxable)} />
        {igstOnly ? (
          <TotalRow label="IGST" value={formatINR(igst)} />
        ) : (
          <>
            <TotalRow label="CGST" value={formatINR(cgst)} />
            <TotalRow label="SGST" value={formatINR(sgst)} />
          </>
        )}
        {freight > 0 && <TotalRow label={freightLabel} value={formatINR(freight)} />}
        {freightIgst > 0 && <TotalRow label="IGST on freight (18%)" value={formatINR(freightIgst)} />}
        {freightCgst + freightSgst > 0 && (
          <>
            <TotalRow label="CGST on freight (9%)" value={formatINR(freightCgst)} />
            <TotalRow label="SGST on freight (9%)" value={formatINR(freightSgst)} />
          </>
        )}
        {discount > 0 && <TotalRow label={discountLabel} value={`−${formatINR(discount)}`} />}
        {(showRoundOff || roundOff !== 0) && <TotalRow label="Rounded off" value={formatSigned(roundOff)} />}
        {extra}
      </dl>
      <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 border-t border-slate-200 pt-2">
        <span className="text-sm font-semibold text-slate-900">{totalLabel}</span>
        <span className="whitespace-nowrap font-display text-xl font-semibold tracking-tight text-slate-900 tabular-nums sm:text-2xl">{formatINR(grandTotal)}</span>
      </div>
    </div>
  );
}

/** One label and amount, for DocumentTotals' `extra` too. */
export function TotalRow({ label, value }: { label: ReactNode; value: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-slate-500">
      <dt className="min-w-0">{label}</dt>
      <dd className="shrink-0 text-right text-slate-700">{value}</dd>
    </div>
  );
}
