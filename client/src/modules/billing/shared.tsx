import { Banknote, Building2, ChevronDown, CreditCard, Landmark, Plus, Printer, QrCode, ScrollText, Trash2, Wallet } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import type { DocumentTotalsProps } from '../../components/DocumentTotals';
import { DocumentCopies, DocumentPdfView } from '../../components/DocumentPdfView';
import { fillsDialog, FOOTER_ROW, SWITCH_ROW } from '../../components/preview';
import { MetricValue } from '../../components/MetricValue';
import { Notice } from '../../components/messages';
import { DocNo, FromTallyBadge, NoNumberYet, type TallyDoc } from '../../components/DocNo';
import { Badge, Button, CreditStageBadge, Modal, NumberInput, Table, TableScroll, TBody, TD, TH, THead, TR, cx } from '../../components/ui';
import type { ApiAllowanceLeft } from '../../api/creditAllowances';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useAllowanceLeft, useGodowns, useOrder, useSettings, useTallyChip } from '../../hooks/useApi';
import { FREIGHT_SAC, round2 } from '../../lib/calc';
import { invoiceChoices, receiptDoc } from '../../lib/documentRefs';
import { EMAIL_WAITS_FOR_NUMBER, hasNumber, isInvoiced, namedDoc, PRINT_HAS_NO_NUMBER, PRINT_WAITS_FOR_NUMBER } from '../../lib/docNo';
import { quickCashAmounts } from '../../lib/quickCash';
import { formatINR, formatQty } from '../../lib/format';
import { daysUntil, formatBusinessDate, formatExpiry } from '../../lib/time';
import { shortGodown, shortUom } from '../../lib/godown';
import type { CreditAssessment } from '../../domain/credit';
import { allowanceWords } from '../../domain/creditAllowance';
import { termsOf } from '../../domain/creditTerms';
import { allNumbered, severalInvoices } from '../../domain/orderInvoices';
import type { GodownStock } from '../../domain/stock';
import type { OrderAllowanceView, OrderView, ReceiptView } from '../../domain/views';
import type { CreditAllowanceStatus, Customer, PaymentComponent, TenderMode } from '../../types';
import { InvoiceSwitch } from '../documents/OrderInvoices';
import { ReceiptTallyPanel } from './ReceiptReversal';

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
          {credit.limit <= 0 && !credit.applies ? <Badge tone={credit.stage === 'GOOD' ? 'slate' : 'amber'}>Cash only</Badge> : <CreditStageBadge stage={credit.stage} />}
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
          <div className={cx('mt-3 grid gap-x-4 gap-y-2', compact ? 'grid-cols-2' : 'grid-cols-[repeat(auto-fit,minmax(7.25rem,1fr))]')}>
            <Figure label="Outstanding" value={`${formatINR(credit.outstanding)} Dr`} tone={base > 80 ? 'rose' : undefined} />
            <Figure label="Overdue" value={formatINR(credit.overdueAmount)} tone={credit.overdueAmount > 0 ? 'amber' : undefined} sub={credit.oldestOverdueDays ? `oldest ${credit.oldestOverdueDays}d past due` : 'none'} />
            <Figure label="Available now" value={formatINR(credit.available)} tone={credit.available < 0 ? 'rose' : 'emerald'} />
            {credit.applies && credit.orderAmount > 0 && (
              <>
                <Figure label="This order" value={`− ${formatINR(credit.orderAmount)}`} />
                <Figure label="Available after" value={formatINR(credit.availableAfter)} tone={credit.availableAfter < 0 ? 'rose' : 'emerald'} />
                <Figure label="Utilisation" value={credit.utilisationPct === null ? 'No limit set' : `${Math.round(credit.utilisationPct)}%`} tone={credit.stage === 'BLOCK' ? 'rose' : credit.stage === 'WARN' ? 'amber' : undefined} />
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
            {/* 0.2.0 A4: the service sends the 20 most overdue bills and how many there are in all */}
            {open ? 'Hide' : 'Show'} bill-wise outstanding (
            {credit.billsTotal && credit.billsTotal > credit.bills.length ? `${credit.bills.length} most overdue of ${credit.billsTotal}` : credit.bills.length})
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
                        <DocNo no={b.ref} short />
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

type OrderTotals = Pick<OrderView, 'subtotal' | 'cgstAmount' | 'sgstAmount' | 'igstAmount' | 'extraCharges' | 'freightCgst' | 'freightSgst' | 'freightIgst' | 'roundOff' | 'grandTotal'> & {
  discountAmount?: number;
};

/**
 * An order's (or a draft's) totals as the shared DocumentTotals reads them: `<DocumentTotals {...totalsOf(order, inter)} />`.
 * `ledgers`: the Tally ledgers freight and the discount post to (A3; on screen, never on the printed invoice). The discount
 * comes after tax: GST is on the full taxable value. Freight is taxed at 18% (SAC 9965, D2-52 piece 9e): its GST is the
 * server's figure for a saved order, calc's for a draft.
 */
export function totalsOf(order: OrderTotals, interState: boolean | undefined, ledgers?: { freight: string; discount: string }): DocumentTotalsProps {
  return {
    taxable: order.subtotal,
    cgst: order.cgstAmount,
    sgst: order.sgstAmount,
    igst: order.igstAmount,
    interState: !!interState,
    freight: order.extraCharges,
    freightCgst: order.freightCgst ?? 0,
    freightSgst: order.freightSgst ?? 0,
    freightIgst: order.freightIgst ?? 0,
    discount: order.discountAmount ?? 0,
    roundOff: order.roundOff,
    showRoundOff: true,
    grandTotal: order.grandTotal,
    freightLabel: ledgers ? `Freight, SAC ${FREIGHT_SAC} (${ledgers.freight})` : `Freight (SAC ${FREIGHT_SAC})`,
    discountLabel: ledgers ? `Less discount (${ledgers.discount})` : 'Less discount (after tax)',
    className: 'w-full sm:w-72',
  };
}

// ---------------------------------------------------------------------------
// Printed documents (0.2.0 D2-48): the owner service's one PDF, never a sheet drawn here
// ---------------------------------------------------------------------------

/** A receipt (counter, delivery or against old bills) as receivables' PDF, with Download and Print. */
export function CollectionReceiptModal({ receipt, onClose }: { receipt: Pick<ReceiptView, 'id' | 'receiptNo'> | null; onClose: () => void }) {
  const actor = useActor();
  return (
    <Modal
      open={!!receipt}
      onClose={onClose}
      size="xl"
      title={
        <span className="flex flex-wrap items-center gap-2">
          Receipt <NumberBadge no={receipt?.receiptNo} tally={{ kind: 'RECEIPT', docId: receipt?.id }} />
        </span>
      }
    >
      {receipt &&
        (actor.can(DESK_ACCESS.receiptPdf) ? (
          <>
            {/* 0.2.0 piece 13a: where the receipt stands with Tally, its Reverse and its Withdraw */}
            <ReceiptTallyPanel receiptId={receipt.id} />
            {/* 0.2.0 step 4-5: the print waits for Tally's number (receivables refuses it meanwhile, 409 NUMBER_PENDING) */}
            {hasNumber(receipt.receiptNo) ? <DocumentPdfView doc={receiptDoc(receipt.id)} title={namedDoc('Receipt', receipt.receiptNo)} /> : <Notice tone="neutral">{`The receipt is saved. ${PRINT_WAITS_FOR_NUMBER}`}</Notice>}
          </>
        ) : (
          <Notice tone="neutral">Opening a receipt needs the customer ledger or collections access.</Notice>
        ))}
    </Modal>
  );
}

/** A document's number in a dialog's title: the number in a green badge, or what stands in its place while there is none. */
function NumberBadge({ no, tally }: { no: string | null | undefined; tally: TallyDoc }) {
  return hasNumber(no) ? <Badge tone="emerald">{no}</Badge> : <NoNumberYet tally={tally} />;
}

/**
 * An invoiced order's documents: the tax invoice as compliance's PDF, its copy chosen (all three, or the original, duplicate
 * or triplicate alone), and each receipt taken on it (counter or delivery) as receivables' PDF. `receiptId` opens on that
 * receipt. Each document shows only to those its route lets through.
 *
 * 0.2.0 step 4-5: an invoiced order may still wait for its number from Tally (a counter sale completes at once). Then the
 * dialog says so, with the amber chip, and reads the order again (useOrder `untilNumbered`, every 5 seconds at first, stopping when the
 * number is there): the invoice opens for printing as soon as the number arrives. A receipt waits for its own number the same way.
 *
 * An order invoiced godown by godown has several invoices: a switch over the PDF chooses which, the first at the start.
 */
export function InvoiceModal({ order, onClose, extra, receiptId }: { order: OrderView | null; onClose: () => void; extra?: ReactNode; receiptId?: string | null }) {
  if (!order) return null;
  // A new order or receipt starts again on its own document and the first copy
  return <InvoiceDocuments key={`${order.id}|${receiptId ?? ''}`} order={order} onClose={onClose} extra={extra} openOn={receiptId ?? null} />;
}

/** Whether an invoiced order's dialog has a number (or a receipt's) still to wait for. */
const waitsForNumbers = (o: OrderView): boolean => (isInvoiced(o) && !allNumbered(o)) || o.receipts.some((r) => !hasNumber(r.receiptNo));

function InvoiceDocuments({ order: given, onClose, extra, openOn }: { order: OrderView; onClose: () => void; extra?: ReactNode; openOn: string | null }) {
  const actor = useActor();
  // Read live only while a number is still to come; the read stops itself once Tally's invoice number is there
  const [waiting] = useState(() => waitsForNumbers(given));
  // A sale that is not sent to Tally gets no number: nothing to wait for (0.3.0)
  const notSent = useTallyChip('SALES', waiting ? given.id : null).data?.notSent === true;
  const live = useOrder(waiting && !notSent ? given.id : undefined, { untilNumbered: true }).data;
  const order = live && live.id === given.id ? live : given;
  const mayInvoice = actor.can(DESK_ACCESS.taxInvoicePdf) && isInvoiced(order);
  // Which invoice, when the order has several: each opens by its own id
  const several = severalInvoices(order);
  const [docId, setDocId] = useState<string | null>(null);
  const one = several.find((i) => i.docId === docId) ?? several[0];
  const saleId = one?.docId ?? order.id;
  const invoiceNo = one ? one.invoiceNo : order.invoiceNo;
  const canInvoice = mayInvoice && hasNumber(invoiceNo);
  const invoicePending = mayInvoice && !hasNumber(invoiceNo);
  const receipts = actor.can(DESK_ACCESS.receiptPdf) ? order.receipts : [];
  // An invoice still waiting for its number opens on itself, so it shows for printing the moment the number comes
  const [receiptId, setReceiptId] = useState<string | null>(() => (openOn && receipts.some((r) => r.id === openOn) ? openOn : mayInvoice ? null : (receipts[0]?.id ?? null)));
  const receipt = receipts.find((r) => r.id === receiptId) ?? null;
  const footer = receipts.length > 0 ? FOOTER_ROW : 0;
  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={
        <span className="flex flex-wrap items-center gap-2">
          {receipt ? 'Receipt' : 'Invoice'} <NumberBadge no={receipt ? receipt.receiptNo : invoiceNo} tally={receipt ? { kind: 'RECEIPT', docId: receipt.id } : { kind: 'SALES', docId: saleId }} />
          {!receipt && <FromTallyBadge origin={order.origin} />}
        </span>
      }
      subtitle={extra}
      footer={
        receipts.length > 0 && (
          <>
            {receipt && mayInvoice && (
              <Button variant="secondary" onClick={() => setReceiptId(null)}>
                Back to invoice
              </Button>
            )}
            {receipts
              .filter((r) => r.id !== receipt?.id)
              .map((r) => (
                <Button key={r.id} variant="secondary" onClick={() => setReceiptId(r.id)}>
                  {namedDoc('Receipt', r.receiptNo)}
                </Button>
              ))}
          </>
        )
      }
    >
      {one && mayInvoice && !receipt && (
        <div className="mb-3">
          <InvoiceSwitch invoices={several} value={one.docId} onChange={setDocId} />
        </div>
      )}
      {receipt ? (
        hasNumber(receipt.receiptNo) ? (
          <DocumentPdfView doc={receiptDoc(receipt.id)} title={namedDoc('Receipt', receipt.receiptNo)} height={fillsDialog(footer)} />
        ) : (
          <Notice tone="neutral">{`The receipt is saved. ${PRINT_WAITS_FOR_NUMBER}`}</Notice>
        )
      ) : canInvoice ? (
        <DocumentCopies choices={invoiceChoices(saleId)} title={`Invoice ${invoiceNo}`} height={fillsDialog(SWITCH_ROW + (one ? SWITCH_ROW : 0) + footer)} />
      ) : invoicePending && notSent ? (
        <Notice tone="neutral">The sale is invoiced. {PRINT_HAS_NO_NUMBER}</Notice>
      ) : invoicePending ? (
        <Notice tone="neutral">
          <span role="status">The sale is invoiced. {PRINT_WAITS_FOR_NUMBER} The invoice opens here for printing as soon as the number comes; nothing needs doing. {EMAIL_WAITS_FOR_NUMBER}</span>
        </Notice>
      ) : (
        <Notice tone="neutral">{isInvoiced(order) ? 'Opening the invoice needs invoice access.' : 'This order has no invoice yet.'}</Notice>
      )}
    </Modal>
  );
}
