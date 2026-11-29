import { Banknote, Building2, ChevronDown, CreditCard, Landmark, Plus, Printer, QrCode, ScrollText, Trash2, Wallet } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { QrCode as QrImage } from '../../components/QrCode';
import { shortName } from '../../lib/format';
import { DocumentTotals, type DocumentTotalsProps } from '../../components/DocumentTotals';
import { MetricValue } from '../../components/MetricValue';
import { Badge, Button, CreditStageBadge, Modal, NumberInput, Table, TableScroll, TBody, TD, TH, THead, TR, cx } from '../../components/ui';
import type { ApiAllowanceLeft } from '../../api/creditAllowances';
import { useAllowanceLeft, useGodowns, useSettings } from '../../hooks/useApi';
import { amountInWords, hsnSummary, round2 } from '../../lib/calc';
import { quickCashAmounts } from '../../lib/quickCash';
import { formatINR, formatQty } from '../../lib/format';
import { formatRate } from '../../lib/rate';
import { businessZone, daysUntil, formatBusinessDate, formatExpiry, formatInstant } from '../../lib/time';
import { shortGodown, shortUom } from '../../lib/godown';
import { placeOfSupplyLabel } from '../../lib/gstStates';
import type { CreditAssessment } from '../../domain/credit';
import { allowanceWords } from '../../domain/creditAllowance';
import { termsOf } from '../../domain/creditTerms';
import { batchLabel } from '../../domain/inventory';
import type { GodownStock } from '../../domain/stock';
import type { OrderAllowanceView, OrderView, ReceiptView } from '../../domain/views';
import type { Company, CreditAllowanceStatus, Customer, PaymentComponent, Receipt, TenderMode } from '../../types';
import { OrderDocuments } from '../documents/Downloads';
import { useLevelName } from '../../hooks/usePriceLevels';

// ---------------------------------------------------------------------------
// Stock & expiry
// ---------------------------------------------------------------------------

/** "Chackai: 12 Pk | Pettah: 5 Pk | Total: 17" (frontend-ui-spec.md §4.1 column 3). */
export function StockGlance({ stock, uom, precision, highlight }: { stock: GodownStock[]; uom: string; precision: number; highlight?: string }) {
  const { data: godowns = [] } = useGodowns();
  const total = stock.reduce((s, g) => s + g.available, 0);
  return (
    <span className="inline-flex flex-wrap items-center gap-1 text-xs tabular-nums text-slate-600">
      {stock.map((g) => {
        const name = shortGodown(godowns.find((x) => x.id === g.godownId)?.name ?? '');
        return (
          <span
            key={g.godownId}
            className={cx(
              'rounded-md px-1.5 py-0.5',
              g.godownId === highlight ? 'bg-brand-50 font-semibold text-brand-700 ring-1 ring-inset ring-brand-200' : 'bg-slate-100',
              g.available <= 0 && 'bg-rose-50 text-rose-600 ring-0',
            )}
          >
            {name} {formatQty(g.available, precision)}
          </span>
        );
      })}
      <span className="font-semibold text-slate-800">
        = {formatQty(total, precision)} {shortUom(uom)}
      </span>
    </span>
  );
}

/** PRD seed includes a "(Near-Expiry Alert)" item: flag stock that will be picked from a batch expiring soon. */
export function NearExpiryChip({ iso }: { iso: string | null }) {
  const { data: settings } = useSettings();
  if (!iso || !settings) return null;
  const d = daysUntil(iso);
  if (d > settings.nearExpiryDays) return null;
  // Expired from the expiry day itself (0 days left)
  return <Badge tone={d <= 0 ? 'rose' : 'amber'}>{d <= 0 ? 'Expired' : `Exp ${formatExpiry(iso)} · ${d}d`}</Badge>;
}

// ---------------------------------------------------------------------------
// Credit panel (B.1 Financial Health Card, A.1 exposure breakdown)
// ---------------------------------------------------------------------------

/**
 * What the customer's supervisor's allowance has left today (release 0.1.0, S2), from GET /orders/credit-allowances/left:
 * nothing at all when the customer has none running today (or no credit facility). The answer alone, so it renders in tests.
 */
export function AllowanceLeftNote({ left, className }: { left: ApiAllowanceLeft | undefined; className?: string }) {
  const a = left?.allowance;
  if (!a) return null;
  return (
    <div className={cx('rounded-xl bg-violet-50 px-3 py-2 text-xs text-violet-900 ring-1 ring-inset ring-violet-200', className)} aria-label="Supervisor's allowance">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <span className="font-semibold">Supervisor&rsquo;s allowance</span>
        <span className="whitespace-nowrap tabular-nums">
          <b className="text-sm">{formatINR(a.leftToday)}</b> left today
        </span>
      </div>
      <div className="mt-0.5 break-words">
        {allowanceWords(a)} · {formatINR(a.usedToday)} used today
      </div>
      <div className="mt-0.5 text-violet-800">
        {a.leftToday > 0
          ? 'A credit bill over the limit, or overdue past the grace days, passes without a new approval while this covers it.'
          : 'Nothing left today: a credit bill over the limit goes to the supervisor for approval.'}
      </div>
    </div>
  );
}

const ALLOWANCE_NOW: Record<CreditAllowanceStatus, string> = { ACTIVE: 'running today', ENDED: 'ended', REVOKED: 'revoked' };

/**
 * Release 0.1.0 (S2, S2-CREDIT.md 3.8): the order passed under the supervisor's allowance, in one plain line with the amount it
 * counted against it (and the credit covered, when more), and the allowance as it is now. Nothing for an order that did not.
 */
export function OrderAllowanceNote({ passed, className }: { passed: OrderAllowanceView | null | undefined; className?: string }) {
  if (!passed) return null;
  const a = passed.allowance;
  const covered = ` (credit covered up to ${formatINR(passed.coveredUpTo)})`;
  return (
    <div className={cx('rounded-xl border border-violet-200 bg-violet-50 px-3.5 py-2.5 text-sm text-violet-900', className)}>
      <b>Passed under the supervisor&rsquo;s allowance</b>
      {!a ? (
        <>: credit covered up to {formatINR(passed.coveredUpTo)}.</>
      ) : a.counted > 0 ? (
        <>
          : {formatINR(a.counted)} of this bill&rsquo;s credit counted against it{passed.coveredUpTo > a.counted ? covered : ''}. The allowance: {a.label}, {ALLOWANCE_NOW[a.status]}
          {a.status === 'ACTIVE' ? `, ${formatINR(a.leftToday)} left today` : ''}.
        </>
      ) : (
        <>
          ; what it counted was given back{passed.coveredUpTo > 0 ? covered : ''}. The allowance: {a.label}, {ALLOWANCE_NOW[a.status]}.
        </>
      )}
    </div>
  );
}

/** The allowance left today for a customer, read only by those who may (order:create, DESK_ACCESS.creditAllowanceLeft). */
export function AllowanceLeft({ customerId, className }: { customerId: string | null | undefined; className?: string }) {
  const { data } = useAllowanceLeft(customerId);
  return <AllowanceLeftNote left={data} className={className} />;
}

/** `allowance`: also what the customer's supervisor's allowance has left today (order entry), when there is one. */
export function CreditPanel({ customer, credit, compact, allowance }: { customer: Customer; credit: CreditAssessment; compact?: boolean; allowance?: boolean }) {
  const [open, setOpen] = useState(false);
  const pct = credit.limit > 0 ? Math.min(100, (credit.projected / credit.limit) * 100) : 0;
  const base = credit.limit > 0 ? Math.min(100, (credit.outstanding / credit.limit) * 100) : 0;
  const bar = credit.stage === 'BLOCK' ? 'bg-rose-500' : credit.stage === 'WARN' ? 'bg-amber-500' : 'bg-emerald-500';
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-slate-900">Credit position</span>
          <CreditStageBadge stage={credit.stage} />
        </div>
        <span className="text-xs text-slate-500">
          {termsOf(customer)} · limit {formatINR(credit.limit)}
        </span>
      </div>

      {credit.limit > 0 ? (
        <>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
            <div className="relative h-full">
              <div className={cx('absolute inset-y-0 left-0 rounded-full opacity-40', bar)} style={{ width: `${pct}%` }} />
              <div className={cx('absolute inset-y-0 left-0 rounded-full', bar)} style={{ width: `${base}%` }} />
            </div>
          </div>
          <div className={cx('mt-3 grid gap-x-4 gap-y-2', compact ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3')}>
            <Figure label="Outstanding" value={`${formatINR(credit.outstanding)} Dr`} tone={base > 80 ? 'rose' : undefined} />
            <Figure label="Overdue" value={formatINR(credit.overdueAmount)} tone={credit.overdueAmount > 0 ? 'amber' : undefined} sub={credit.oldestOverdueDays ? `oldest ${credit.oldestOverdueDays}d past due` : 'none'} />
            <Figure label="Available now" value={formatINR(credit.available)} tone={credit.available < 0 ? 'rose' : 'emerald'} />
            {credit.applies && credit.orderAmount > 0 && (
              <>
                <Figure label="This order" value={`− ${formatINR(credit.orderAmount)}`} />
                <Figure label="Available after" value={formatINR(credit.availableAfter)} tone={credit.availableAfter < 0 ? 'rose' : 'emerald'} />
                <Figure label="Utilisation" value={`${Math.round(credit.utilisationPct)}%`} tone={credit.stage === 'BLOCK' ? 'rose' : credit.stage === 'WARN' ? 'amber' : undefined} />
              </>
            )}
          </div>
        </>
      ) : (
        <p className="mt-2 text-sm text-slate-500">Cash account — no credit facility. Collect payment at billing.</p>
      )}

      {allowance && <AllowanceLeft customerId={customer.id} className="mt-3" />}

      {credit.reasons.length > 0 && (
        <ul className="mt-3 space-y-1">
          {credit.reasons.map((r) => (
            <li
              key={r}
              className={cx(
                'flex items-start gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium',
                credit.stage === 'BLOCK' && credit.applies ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-800',
              )}
            >
              <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-current" />
              {r}
            </li>
          ))}
        </ul>
      )}

      {credit.bills.length > 0 && (
        <div className="mt-3">
          <button type="button" onClick={() => setOpen(!open)} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:text-brand-800 [@media(pointer:coarse)]:min-h-[44px]">
            <ChevronDown className={cx('h-3.5 w-3.5 transition-transform', open && 'rotate-180')} />
            {open ? 'Hide' : 'Show'} bill-wise outstanding ({credit.bills.length})
          </button>
          {open && (
            <TableScroll label="Bill-wise outstanding" className="mt-2">
              {/* A small sheet inside the credit card: compact rows in the card's small type */}
              <Table density="compact" className="min-w-[420px] text-xs tabular-nums">
                <THead>
                  <TH>Bill</TH>
                  <TH>Date</TH>
                  <TH>Due</TH>
                  <TH numeric>Pending</TH>
                  <TH align="right">Status</TH>
                </THead>
                <TBody>
                  {credit.bills.map((b) => (
                    <TR key={b.id} hover={false}>
                      <TD nowrap className="font-mono text-[11px]">
                        {b.ref}
                      </TD>
                      <TD nowrap>{formatBusinessDate(b.billDate)}</TD>
                      <TD nowrap>{formatBusinessDate(b.dueDate)}</TD>
                      <TD numeric>{formatINR(b.pending)}</TD>
                      <TD align="right" nowrap>
                        {b.overdueDays > 0 ? <span className="font-semibold text-rose-600">{b.overdueDays}d overdue</span> : <span className="text-emerald-600">Current</span>}
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </TableScroll>
          )}
        </div>
      )}
    </div>
  );
}

function Figure({ label, value, tone, sub }: { label: string; value: string; tone?: 'rose' | 'emerald' | 'amber'; sub?: string }) {
  const color = tone === 'rose' ? 'text-rose-600' : tone === 'emerald' ? 'text-emerald-600' : tone === 'amber' ? 'text-amber-600' : 'text-slate-900';
  return (
    <div className="metric min-w-0">
      <div className="text-[11px] text-slate-500">{label}</div>
      <MetricValue value={value} size="sm" className={cx('font-semibold', color)} />
      {sub && <div className="text-[11px] text-slate-400">{sub}</div>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Split payment (blueprint Module D)
// ---------------------------------------------------------------------------

const TENDERS: { mode: TenderMode; label: string; Icon: typeof Banknote; refLabel?: string; refRequired?: boolean }[] = [
  { mode: 'CASH', label: 'Cash', Icon: Banknote },
  { mode: 'UPI', label: 'UPI', Icon: QrCode, refLabel: 'UPI ref' },
  { mode: 'CARD', label: 'Card', Icon: CreditCard, refLabel: 'Approval code' },
  { mode: 'BANK', label: 'Bank transfer', Icon: Landmark, refLabel: 'UTR / reference', refRequired: true },
  { mode: 'CHEQUE', label: 'Cheque', Icon: ScrollText, refLabel: 'Cheque no.', refRequired: true },
];

export const tenderLabel = (m: TenderMode) => TENDERS.find((t) => t.mode === m)?.label ?? m;

/** Reference as printed: a driver's cheque adds its bank and date (C1). */
export const tenderRef = (c: Pick<PaymentComponent, 'reference' | 'cheque'>) =>
  c.cheque ? `${c.reference ?? ''} · ${c.cheque.bankName} · ${formatBusinessDate(c.cheque.chequeDate)}` : c.reference;

export interface CounterPayment {
  components: { mode: TenderMode; amount: number; reference?: string }[];
  creditAmount: number;
  cashTendered?: number;
}

interface Row {
  key: number;
  mode: TenderMode | 'CREDIT';
  amount: string;
  reference: string;
}

let rowKey = 0;

export function PaymentModal({
  open,
  total,
  customer,
  creditAvailable,
  busy,
  onClose,
  onConfirm,
  title = 'Collect payment',
  confirmLabel,
  allowOnAccount = true,
  children,
}: {
  open: boolean;
  total: number;
  customer: Customer | null;
  creditAvailable: number;
  busy?: boolean;
  onClose: () => void;
  onConfirm: (p: CounterPayment) => void;
  title?: string;
  confirmLabel?: ReactNode;
  /** Collections against old bills cannot go back on account. */
  allowOnAccount?: boolean;
  /** Extra context shown above the tender lines (e.g. which bills the payment settles). */
  children?: ReactNode;
}) {
  const [rows, setRows] = useState<Row[]>([]);
  const [tendered, setTendered] = useState('');

  useEffect(() => {
    if (open) {
      setRows([{ key: rowKey++, mode: 'CASH', amount: String(total), reference: '' }]);
      setTendered('');
    }
  }, [open, total]);

  const sum = round2(rows.reduce((s, r) => s + (Number(r.amount) || 0), 0));
  const remaining = round2(total - sum);
  const cash = round2(rows.filter((r) => r.mode === 'CASH').reduce((s, r) => s + (Number(r.amount) || 0), 0));
  const credit = round2(rows.filter((r) => r.mode === 'CREDIT').reduce((s, r) => s + (Number(r.amount) || 0), 0));
  const tenderedNum = tendered === '' ? null : Number(tendered);
  const change = tenderedNum != null ? round2(tenderedNum - cash) : 0;
  const missingRef = rows.some((r) => r.mode !== 'CREDIT' && TENDERS.find((t) => t.mode === r.mode)?.refRequired && !r.reference.trim());
  const allowCredit = allowOnAccount && !!customer && customer.creditLimit > 0;
  const valid = Math.abs(remaining) < 0.005 && rows.every((r) => Number(r.amount) > 0) && !missingRef && (tenderedNum == null || tenderedNum >= cash);

  const add = (mode: Row['mode']) => setRows((rs) => [...rs, { key: rowKey++, mode, amount: remaining > 0 ? String(remaining) : '', reference: '' }]);
  const patch = (key: number, p: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      subtitle={customer ? `${customer.name} · split across modes if needed` : undefined}
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="success"
            disabled={busy || !valid}
            onClick={() =>
              onConfirm({
                components: rows
                  .filter((r) => r.mode !== 'CREDIT')
                  .map((r) => ({ mode: r.mode as TenderMode, amount: Number(r.amount), reference: r.reference.trim() || undefined })),
                creditAmount: credit,
                cashTendered: tenderedNum ?? undefined,
              })
            }
          >
            {confirmLabel ?? (
              <>
                <Printer className="h-4 w-4" /> Finalize & print invoice
              </>
            )}
          </Button>
        </>
      }
    >
      <div className="mb-4 flex items-end justify-between rounded-2xl bg-slate-950 px-4 py-3 text-white">
        <div>
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">Net payable</div>
          <div className="font-display text-3xl font-semibold tracking-tight tabular-nums">{formatINR(total)}</div>
        </div>
        <div className="text-right text-xs">
          <div className={cx('font-semibold tabular-nums', Math.abs(remaining) < 0.005 ? 'text-emerald-400' : remaining > 0 ? 'text-amber-300' : 'text-rose-300')}>
            {Math.abs(remaining) < 0.005 ? 'Balanced ✓' : remaining > 0 ? `${formatINR(remaining)} to allocate` : `${formatINR(-remaining)} over`}
          </div>
          {credit > 0 && <div className="text-slate-400">On account {formatINR(credit)}</div>}
        </div>
      </div>
      {children}

      <div className="space-y-2">
        {rows.map((r) => {
          const t = TENDERS.find((x) => x.mode === r.mode);
          const Icon = t?.Icon ?? Wallet;
          return (
            <div key={r.key} className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 p-2">
              <span className="flex w-36 items-center gap-2 text-sm font-semibold text-slate-700">
                <span className={cx('flex h-8 w-8 items-center justify-center rounded-lg', r.mode === 'CREDIT' ? 'bg-violet-50 text-violet-600' : 'bg-brand-50 text-brand-600')}>
                  {r.mode === 'CREDIT' ? <Building2 className="h-4 w-4" /> : <Icon className="h-4 w-4" />}
                </span>
                {r.mode === 'CREDIT' ? 'On account' : t?.label}
              </span>
              <NumberInput
                min={0}
                step="0.01"
                aria-label={`${r.mode} amount`}
                className="w-32 text-right font-semibold"
                value={r.amount}
                onChange={(e) => patch(r.key, { amount: e.target.value })}
              />
              {t?.refLabel ? (
                <input
                  className={cx('input min-w-[8rem] flex-1', t.refRequired && !r.reference.trim() && 'border-amber-400')}
                  placeholder={`${t.refLabel}${t.refRequired ? ' *' : ''}`}
                  value={r.reference}
                  onChange={(e) => patch(r.key, { reference: e.target.value })}
                />
              ) : (
                <span className="flex-1" />
              )}
              {remaining > 0.004 && (
                <button type="button" className="text-xs font-semibold text-brand-700" onClick={() => patch(r.key, { amount: String(round2((Number(r.amount) || 0) + remaining)) })}>
                  + balance
                </button>
              )}
              {rows.length > 1 && (
                <button type="button" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))} className="rounded p-1 text-slate-400 hover:text-rose-600" aria-label="Remove payment line">
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {TENDERS.map((t) => (
          <button
            key={t.mode}
            type="button"
            onClick={() => add(t.mode)}
            className="inline-flex items-center gap-1 rounded-full border border-dashed border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:border-brand-400 hover:text-brand-700"
          >
            <Plus className="h-3 w-3" /> {t.label}
          </button>
        ))}
        {allowCredit && !rows.some((r) => r.mode === 'CREDIT') && (
          <button
            type="button"
            onClick={() => add('CREDIT')}
            className="inline-flex items-center gap-1 rounded-full border border-dashed border-violet-300 px-2.5 py-1 text-xs font-semibold text-violet-700 hover:border-violet-500"
          >
            <Plus className="h-3 w-3" /> On account <span className="font-normal text-violet-500">(avail. {formatINR(creditAvailable)})</span>
          </button>
        )}
      </div>

      {cash > 0 && (
        <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3">
          <label>
            <span className="label">Notes tendered</span>
            <NumberInput min={0} className="text-right font-semibold" placeholder={String(cash)} value={tendered} onChange={(e) => setTendered(e.target.value)} />
          </label>
          <div className="flex flex-col justify-end">
            <div className="label">{change < 0 ? 'Short' : 'Change to return'}</div>
            <div className={cx('text-xl font-semibold tabular-nums', change < 0 ? 'text-rose-600' : 'text-emerald-600')}>{formatINR(Math.abs(change))}</div>
          </div>
          {/* Quick cash: the exact amount and the next round notes above it fill "Notes tendered", as typing it would */}
          <div className="col-span-2 flex flex-wrap gap-2" role="group" aria-label="Quick cash amounts">
            {quickCashAmounts(cash).map((amount, i) => (
              <Button
                key={amount}
                size="sm"
                variant="secondary"
                offline="ok"
                aria-pressed={tenderedNum === amount}
                onClick={() => setTendered(String(amount))}
                className={cx('tabular-nums [@media(pointer:coarse)]:h-12', tenderedNum === amount && 'bg-brand-50 text-brand-800 ring-brand-300')}
              >
                {i === 0 ? `Exact ${formatINR(amount)}` : formatINR(amount)}
              </Button>
            ))}
          </div>
        </div>
      )}
      {missingRef && <p className="mt-2 text-xs text-amber-700">Bank transfers and cheques need a reference number.</p>}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Totals
// ---------------------------------------------------------------------------

type OrderTotals = Pick<OrderView, 'subtotal' | 'cgstAmount' | 'sgstAmount' | 'igstAmount' | 'extraCharges' | 'roundOff' | 'grandTotal'> & { discountAmount?: number };

/**
 * An order's (or a draft's) totals as the shared DocumentTotals reads them: `<DocumentTotals {...totalsOf(order, inter)} />`.
 * `ledgers`: the Tally ledgers freight and the discount post to (A3; on screen, never on the printed invoice). The discount
 * comes after tax: GST is on the full taxable value.
 */
export function totalsOf(order: OrderTotals, interState: boolean | undefined, ledgers?: { freight: string; discount: string }): DocumentTotalsProps {
  return {
    taxable: order.subtotal,
    cgst: order.cgstAmount,
    sgst: order.sgstAmount,
    igst: order.igstAmount,
    interState: !!interState,
    freight: order.extraCharges,
    discount: order.discountAmount ?? 0,
    roundOff: order.roundOff,
    showRoundOff: true,
    grandTotal: order.grandTotal,
    freightLabel: ledgers ? `Freight (${ledgers.freight})` : 'Freight',
    discountLabel: ledgers ? `Less discount (${ledgers.discount})` : 'Less discount (after tax)',
    className: 'w-full sm:w-72',
  };
}

// ---------------------------------------------------------------------------
// Printable documents
// ---------------------------------------------------------------------------

export function CompanyHeader({ company: c, title, number, date, copyLabel }: { company: Company; title: string; number: string; date: string; copyLabel?: string }) {
  // Each line only with what the profile holds. Every desk reads the open book's seller block (hooks/useApi.ts
  // useBillingLookups, GET /compliance/companies/current); until it loads, or if it cannot be read, only the name is known
  const place = [[c.address, c.city].filter(Boolean).join(', '), c.stateCode && placeOfSupplyLabel(c.stateCode)].filter(Boolean).join(' · ');
  const contact = [c.phone, c.email].filter(Boolean).join(' · ');
  const known = !!(place || c.gstin || c.fssai || contact);
  return (
    <div className="flex items-start justify-between gap-6 border-b-2 border-slate-900 pb-4">
      <div>
        <div className="text-xl font-black uppercase tracking-tight">{c.name}</div>
        <div className="mt-1 text-[11px] leading-4 text-slate-600">
          {place && <div>{place}</div>}
          {(c.gstin || c.fssai) && (
            <div>
              {c.gstin && (
                <>
                  GSTIN <b className="font-mono">{c.gstin}</b>
                </>
              )}
              {c.gstin && c.fssai && ' · '}
              {c.fssai && `FSSAI ${c.fssai}`}
            </div>
          )}
          {contact && <div>{contact}</div>}
          {/* Printed too, so a paper copy from this screen never passes for the full document */}
          {!known && <div className="font-semibold">Address, GSTIN and FSSAI: see the PDF copy.</div>}
        </div>
      </div>
      <div className="text-right">
        {copyLabel && <div className="mb-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">{copyLabel}</div>}
        <div className="inline-block rounded-md bg-slate-900 px-2.5 py-1 text-xs font-bold tracking-widest text-white">{title}</div>
        <div className="mt-2 font-mono text-base font-bold">{number}</div>
        <div className="text-[11px] text-slate-500">{date}</div>
      </div>
    </div>
  );
}

/** e-Invoice strip on the tax invoice: IRN, Ack and the QR the IRP returns (stand-ins until the GSP is wired in). */
function EInvoiceStrip({ order }: { order: OrderView }) {
  const e = order.einvoice!;
  return (
    <div className="flex items-center justify-between gap-4 border-b border-slate-200 py-2">
      <div className="min-w-0 text-[11px] leading-5">
        <div>
          <span className="font-bold uppercase tracking-wider text-slate-400">IRN </span>
          <span className="break-all font-mono">{e.irn}</span>
        </div>
        <div>
          <span className="font-bold uppercase tracking-wider text-slate-400">Ack No </span>
          <span className="font-mono">{e.ackNo}</span>
          <span className="ml-3 font-bold uppercase tracking-wider text-slate-400">Ack Date </span>
          {formatInstant(e.ackDate, businessZone(), 'dateTimeYear')}
        </div>
        <div className="text-[11px] font-semibold text-amber-700">Not registered with the IRP: a stand-in until the GSP connection is live</div>
      </div>
      <QrImage value={e.signedQr} size={84} className="shrink-0" />
    </div>
  );
}

/**
 * The seller's PAN and bank on the invoice's foot, each part only when the profile holds it: until the book's profile
 * loads (or where it cannot be read) none of them prints, never "Bank: , ·" with blanks.
 */
export function sellerFootParts(c: Pick<Company, 'pan' | 'bankName' | 'bankBranch' | 'bankAccount' | 'bankIfsc'>): { label: string; value: string; mono?: boolean }[] {
  const bank = [c.bankName, c.bankBranch].filter(Boolean).join(', ');
  const parts: { label: string; value: string; mono?: boolean }[] = [];
  if (c.pan) parts.push({ label: 'PAN', value: c.pan, mono: true });
  if (bank) parts.push({ label: 'Bank:', value: bank });
  if (c.bankAccount) parts.push({ label: 'A/c', value: c.bankAccount, mono: true });
  if (c.bankIfsc) parts.push({ label: 'IFSC', value: c.bankIfsc, mono: true });
  return parts;
}

/** Printable tax invoice. Title follows the Tally print settings: CW / FW / CLU / FLU → TAX INVOICE, CR / FR → RETAIL INVOICE. */
export function InvoiceSheet({ order, copyLabel }: { order: OrderView; copyLabel?: string }) {
  // A2: the retail series of either company (A1 renamed CTL's to CR- and this only knew FR-).
  const levelName = useLevelName();
  const retail = /^[CF]R-/.test(order.invoiceNo ?? '');
  const inter = order.isInterState;
  const summary = hsnSummary(order.items.map((l) => ({ ...l, hsnCode: l.item.hsnCode })));
  const due = round2(order.grandTotal - order.amountReceived - order.creditAmount);
  const c = order.customer;
  const foot = sellerFootParts(order.company);
  return (
    <div className="print-area mx-auto max-w-[800px] bg-white text-[12px] text-slate-900">
      <CompanyHeader company={order.company} title={retail ? 'RETAIL INVOICE' : 'TAX INVOICE'} number={order.invoiceNo ?? 'PROFORMA'} date={order.invoiceDate ? `${formatBusinessDate(order.invoiceDate)}${order.invoicedAt ? `, ${formatInstant(order.invoicedAt, businessZone(), 'time')}` : ''}` : ''} copyLabel={copyLabel} />
      {order.einvoice && <EInvoiceStrip order={order} />}

      <div className="grid grid-cols-3 gap-4 border-b border-slate-200 py-3">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Buyer (Bill to / Ship to)</div>
          <div className="font-semibold">{c.name}</div>
          <div className="text-slate-600">
            {c.address}, {c.pincode}
          </div>
          <div className="text-slate-600">Ph {c.phone}</div>
          <div className="mt-0.5">
            GSTIN/UIN: <span className="font-mono">{c.gstin ?? 'Unregistered/Consumer'}</span>
          </div>
        </div>
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Reference</div>
          <div>Order No: {order.orderNo}</div>
          <div>
            Place of supply: <b>{order.placeOfSupplyLabel}</b>
          </div>
          <div>{inter ? 'Inter-state supply (IGST)' : 'Intra-state supply (CGST + SGST)'}</div>
          <div>Price level: {levelName(order.priceLevel)}</div>
        </div>
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Dispatch details</div>
          {order.deliveryRequired ? (
            <>
              <div>Motor vehicle: {order.vehicle?.regNumber ?? '—'}</div>
              <div>Trip: {order.trip?.tripNumber ?? '—'}</div>
              <div>Destination: {c.area}</div>
              {order.ewayBill ? (
                <div>
                  e-Way Bill: <b className="font-mono">{order.ewayBill.ewbNo}</b>
                  <div className="text-[11px] text-slate-500">Valid upto {formatInstant(order.ewayBill.validUpto, businessZone(), 'dateTimeYear')}</div>
                </div>
              ) : (
                order.ewayBillRequired && <div className="font-semibold text-amber-700">e-Way Bill generated at dispatch</div>
              )}
            </>
          ) : (
            <div>Counter sale · goods handed over at billing</div>
          )}
        </div>
      </div>

      <table className="mt-3 w-full">
        <thead>
          <tr className="border-y border-slate-300 bg-slate-50 text-left text-[11px] uppercase tracking-wider text-slate-500">
            <th className="py-1.5 pl-1">#</th>
            <th>Description · HSN</th>
            <th>Batch</th>
            <th className="text-right">Qty</th>
            <th className="text-right">Rate</th>
            <th className="text-right">Taxable</th>
            <th className="text-right">GST</th>
            <th className="pr-1 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {order.items.map((l, i) => (
            <tr key={l.id} className="border-b border-slate-100 align-top">
              <td className="py-1.5 pl-1 text-slate-400">{i + 1}</td>
              <td>
                <div className="font-medium">{l.item.name}</div>
                <div className="text-[11px] text-slate-500">HSN {l.item.hsnCode}</div>
              </td>
              <td className="text-[11px]">
                {/* "B-123 (lot 2)" for a later lot (0.1.0, A6) */}
                {l.batch && batchLabel(l.batch)}
                {l.batch && <div className="text-[11px] text-slate-500">Exp {formatExpiry(l.batch.expiryDate)}</div>}
              </td>
              <td className="text-right tabular-nums">
                {formatQty(l.requestedQty, l.item.uomPrecision)} {l.item.primaryUom}
              </td>
              <td className="text-right tabular-nums">{formatRate(l.unitPrice)}</td>
              <td className="text-right tabular-nums">{formatINR(l.taxableAmount)}</td>
              <td className="text-right tabular-nums">
                {l.gstRate}%
                <div className="text-[11px] text-slate-500">{inter ? `IGST ${formatINR(l.igstAmount)}` : `${formatINR(l.cgstAmount + l.sgstAmount)}`}</div>
              </td>
              <td className="pr-1 text-right font-medium tabular-nums">{formatINR(l.lineTotal)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-3 grid grid-cols-[1fr_auto] gap-6">
        <div>
          <table className="w-full text-[11px] tabular-nums">
            <thead>
              <tr className="border-b border-slate-300 text-left text-[11px] uppercase tracking-wider text-slate-500">
                <th className="py-1">HSN</th>
                <th className="text-right">Taxable</th>
                <th className="text-right">Rate</th>
                {inter ? (
                  <th className="text-right">IGST</th>
                ) : (
                  <>
                    <th className="text-right">CGST</th>
                    <th className="text-right">SGST</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {summary.map((s) => (
                <tr key={`${s.hsnCode}-${s.gstRate}`} className="border-b border-slate-100">
                  <td className="py-0.5">{s.hsnCode}</td>
                  <td className="text-right">{formatINR(s.taxable)}</td>
                  <td className="text-right">{s.gstRate}%</td>
                  {inter ? (
                    <td className="text-right">{formatINR(s.igst)}</td>
                  ) : (
                    <>
                      <td className="text-right">{formatINR(s.cgst)}</td>
                      <td className="text-right">{formatINR(s.sgst)}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-3">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Amount in words</div>
            <div className="font-semibold">{amountInWords(order.grandTotal)}</div>
          </div>
        </div>
        <DocumentTotals {...totalsOf(order, inter)} />
      </div>

      <div className="mt-4 grid grid-cols-2 gap-4 border-t border-slate-200 pt-3">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Payment</div>
          {order.receipts.flatMap((r) =>
            r.components.map((p, i) => (
              <div key={`${r.id}-${i}`} className="flex justify-between tabular-nums">
                <span>
                  {tenderLabel(p.mode)} {p.reference ? <span className="text-slate-500">({tenderRef(p)})</span> : null} · {r.receiptNo}
                </span>
                <span>{formatINR(p.amount)}</span>
              </div>
            )),
          )}
          {order.creditAmount > 0 && (
            <div className="flex justify-between tabular-nums">
              <span>
                On account ({termsOf(c)}){order.dueDate ? `, due ${formatBusinessDate(order.dueDate)}` : ''}
              </span>
              <span>{formatINR(order.creditAmount)}</span>
            </div>
          )}
          {due > 0.004 && (
            <div className="flex justify-between font-semibold tabular-nums text-amber-700">
              <span>To collect on delivery</span>
              <span>{formatINR(due)}</span>
            </div>
          )}
          {foot.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-x-1.5 text-[11px] text-slate-600 [&>span]:whitespace-nowrap">
              {foot.map((p, i) => (
                <span key={p.label}>
                  {p.label} <span className={cx(p.mono && 'font-mono')}>{p.value}</span>
                  {i < foot.length - 1 && ' ·'}
                </span>
              ))}
            </div>
          )}
        </div>
        <div className="flex flex-col items-end justify-between text-right">
          <div className="text-[11px] text-slate-500">For {order.company.name}</div>
          <div className="mt-10 border-t border-slate-400 pt-1 text-[11px]">Authorised signatory</div>
        </div>
      </div>
      <div className="mt-3 flex justify-between border-t border-slate-100 pt-2 text-[11px] text-slate-500">
        <span>
          Certified that the particulars given above are true and correct. Goods once sold will not be taken back.{order.company.city ? ` Subject to ${order.company.city} jurisdiction.` : ''}
        </span>
        <span className="shrink-0 pl-4">Prepared by {order.billingAgent ? shortName(order.billingAgent.fullName) : '—'}</span>
      </div>
    </div>
  );
}

export function ReceiptSheet({ receipt, order }: { receipt: Receipt | ReceiptView; order: OrderView }) {
  return (
    <div className="print-area mx-auto max-w-[640px] bg-white text-[12px] text-slate-900">
      <CompanyHeader company={order.company} title="RECEIPT" number={receipt.receiptNo} date={formatInstant(receipt.createdAt, businessZone(), 'dateTimeYear')} />
      <div className="grid grid-cols-2 gap-4 py-3">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Received with thanks from</div>
          <div className="font-semibold">{order.customer.name}</div>
          <div className="text-slate-600">{order.customer.address}</div>
        </div>
        <div className="text-right">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Against invoice</div>
          <div className="font-mono font-semibold">{order.invoiceNo}</div>
          <div className="text-slate-600">Invoice value {formatINR(order.grandTotal)}</div>
          <div className="text-slate-600">{receipt.context === 'DELIVERY' ? 'Collected on delivery' : 'Collected at counter'}</div>
        </div>
      </div>
      <table className="w-full tabular-nums">
        <thead>
          <tr className="border-y border-slate-300 bg-slate-50 text-left text-[11px] uppercase tracking-wider text-slate-500">
            <th className="py-1.5 pl-1">Mode</th>
            <th>Reference</th>
            <th className="pr-1 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {receipt.components.map((c, i) => (
            <tr key={i} className="border-b border-slate-100">
              <td className="py-1.5 pl-1">{tenderLabel(c.mode)}</td>
              <td className="font-mono text-[11px]">{tenderRef(c) ?? '—'}</td>
              <td className="pr-1 text-right">{formatINR(c.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-2 flex items-baseline justify-between">
        <span className="font-semibold">{amountInWords(receipt.total)}</span>
        <span className="text-xl font-semibold tabular-nums">{formatINR(receipt.total)}</span>
      </div>
      {receipt.change > 0 && <div className="text-right text-[11px] text-slate-500">Change returned {formatINR(receipt.change)}</div>}
      <div className="mt-10 flex justify-between text-[11px]">
        <span className="text-slate-500">Issued on payment</span>
        <span className="border-t border-slate-400 pt-1">Received by</span>
      </div>
    </div>
  );
}

/** Receipt for a payment against old bills (Module H): lists the bills it settled. */
export function CollectionReceiptSheet({ receipt }: { receipt: ReceiptView }) {
  const c = receipt.customer;
  return (
    <div className="print-area mx-auto max-w-[640px] bg-white text-[12px] text-slate-900">
      <CompanyHeader company={receipt.company} title="RECEIPT" number={receipt.receiptNo} date={formatInstant(receipt.createdAt, businessZone(), 'dateTimeYear')} />
      <div className="grid grid-cols-2 gap-4 py-3">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Received with thanks from</div>
          <div className="font-semibold">{c.name}</div>
          <div className="text-slate-600">{c.address}</div>
          {c.gstin && <div className="font-mono text-[11px]">GSTIN {c.gstin}</div>}
        </div>
        <div className="text-right">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Towards</div>
          <div className="font-semibold">Payment against bill-wise outstanding</div>
          <div className="text-slate-600">Collected at counter</div>
        </div>
      </div>
      <table className="w-full tabular-nums">
        <thead>
          <tr className="border-y border-slate-300 bg-slate-50 text-left text-[11px] uppercase tracking-wider text-slate-500">
            <th className="py-1.5 pl-1">Bill settled</th>
            <th className="pr-1 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {receipt.allocations.map((a) => (
            <tr key={a.billId} className="border-b border-slate-100">
              <td className="py-1.5 pl-1 font-mono text-[11px]">{a.ref}</td>
              <td className="pr-1 text-right">{formatINR(a.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <table className="mt-3 w-full tabular-nums">
        <thead>
          <tr className="border-y border-slate-300 bg-slate-50 text-left text-[11px] uppercase tracking-wider text-slate-500">
            <th className="py-1.5 pl-1">Mode</th>
            <th>Reference</th>
            <th className="pr-1 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {receipt.components.map((p, i) => (
            <tr key={i} className="border-b border-slate-100">
              <td className="py-1.5 pl-1">{tenderLabel(p.mode)}</td>
              <td className="font-mono text-[11px]">{tenderRef(p) ?? '—'}</td>
              <td className="pr-1 text-right">{formatINR(p.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-2 flex items-baseline justify-between">
        <span className="font-semibold">{amountInWords(receipt.total)}</span>
        <span className="text-xl font-semibold tabular-nums">{formatINR(receipt.total)}</span>
      </div>
      {receipt.change > 0 && <div className="text-right text-[11px] text-slate-500">Change returned {formatINR(receipt.change)}</div>}
      <div className="mt-10 flex justify-between text-[11px]">
        <span className="text-slate-500">Received by {receipt.user ? shortName(receipt.user.fullName) : '—'}</span>
        <span className="border-t border-slate-400 pt-1">Authorised signatory</span>
      </div>
    </div>
  );
}

export function CollectionReceiptModal({ receipt, onClose }: { receipt: ReceiptView | null; onClose: () => void }) {
  return (
    <Modal
      open={!!receipt}
      onClose={onClose}
      size="lg"
      title={
        <span className="flex items-center gap-2">
          Receipt <Badge tone="emerald">{receipt?.receiptNo}</Badge>
        </span>
      }
      footer={
        <Button offline="ok" onClick={() => window.print()}>
          <Printer className="h-4 w-4" /> Print
        </Button>
      }
    >
      <div className="rounded-xl bg-slate-100 p-3 sm:p-6">
        <div className="rounded-lg bg-white p-6 shadow-card">{receipt && <CollectionReceiptSheet receipt={receipt} />}</div>
      </div>
    </Modal>
  );
}

export function InvoiceModal({ order, onClose, extra }: { order: OrderView | null; onClose: () => void; extra?: ReactNode }) {
  const [receiptId, setReceiptId] = useState<string | null>(null);
  const receipt = order?.receipts.find((r) => r.id === receiptId) ?? null;
  return (
    <Modal
      open={!!order}
      onClose={() => {
        setReceiptId(null);
        onClose();
      }}
      size="xl"
      title={
        <span className="flex items-center gap-2">
          {receipt ? 'Receipt' : 'Invoice'} <Badge tone="emerald">{receipt ? receipt.receiptNo : order?.invoiceNo}</Badge>
        </span>
      }
      subtitle={extra}
      footer={
        <>
          {order?.receipts.map((r) =>
            receipt?.id === r.id ? (
              <Button key={r.id} variant="secondary" onClick={() => setReceiptId(null)}>
                Back to invoice
              </Button>
            ) : (
              <Button key={r.id} variant="secondary" onClick={() => setReceiptId(r.id)}>
                Receipt {r.receiptNo}
              </Button>
            ),
          )}
          {order && !receipt && <OrderDocuments order={order} />}
          <Button offline="ok" onClick={() => window.print()}>
            <Printer className="h-4 w-4" /> Print
          </Button>
        </>
      }
    >
      {/* The sheet keeps its printed width; on a phone it scrolls sideways instead of squashing to a column */}
      <TableScroll label={receipt ? 'Receipt preview' : 'Invoice preview'} className="rounded-xl bg-slate-100">
        <div className="p-3 sm:p-6">
          <div className="min-w-[680px] rounded-lg bg-white p-6 shadow-card">{order && (receipt ? <ReceiptSheet receipt={receipt} order={order} /> : <InvoiceSheet order={order} />)}</div>
        </div>
      </TableScroll>
    </Modal>
  );
}
