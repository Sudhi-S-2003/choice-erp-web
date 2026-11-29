// E: supplier payments — cash (from the billing counter), bank or cheque, full or part, oldest-first or
// to chosen bills, the way customer collections allocate. Each payment has a PAY voucher PDF.
// Stage 8: the register pages on the server (GET /payables/payments, `search` on voucher, reference and supplier).
// U14: a `?pay=` link reads that one payment (GET /payables/payments/:id, the 19 Nov 2026 update), never the whole register.
// 27 Nov 2026: the search and the paid days live in the address (?q=, ?from=&to=), so a refresh or Back keeps the view; the
// count is under the bar, and clearing a `?pay=` link keeps the filters.
import { Banknote, FileText, Wallet } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useKeys } from '../../keyboard/useKeys';
import { Link, useSearchParams } from 'react-router-dom';
import { PageLoadingIndicator, SkeletonTable } from '../../components/LoadingStates';
import { LoadFailed, Notice } from '../../components/messages';
import { Pagination } from '../../components/Pagination';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { isRangeSet } from '../../components/DateRangeField';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { range, text, useListFilters } from '../../hooks/useListFilters';
import { withParam } from '../../domain/listParams';
import { moreMatches, SearchSelect } from '../../components/SearchSelect';
import { Button, DateField, Modal, NumberInput, PageHeader, ResultsRegion, Segmented, cx, Table, TableScroll, TBody, TD, TH, THead, TR } from '../../components/ui';
import { VirtualList, blockSpacer, tableSpacer } from '../../components/VirtualList';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useSupplierPayment } from '../../hooks/useApi';
import { usePaymentPage, useSettled } from '../../hooks/usePagedLists';
import { usePageState } from '../../hooks/usePager';
import { supplierPick, useSupplierLedgerPage, useSupplierSearch } from '../../hooks/usePurchaseLists';
import { round2 } from '../../lib/calc';
import { formatINR } from '../../lib/format';
import { businessToday, formatBusinessDate, formatInstant } from '../../lib/time';
import { pdfFileName } from '../../lib/pdf';
import { usePurchaseActions } from '../../hooks/usePurchaseActions';
import { paymentReferenceProblem } from '../../api/procurement';
import { allocatePayment } from '../../domain/collections';
import { PAY_MODE_LABEL, type PaymentView } from '../../domain/payables';
import { confirm } from '../../store/confirm';
import { toast } from '../../store/toast';
import { paymentConfirmation } from './purchaseRules';
import type { SupplierPayMode } from '../../types';
import { DownloadButton } from '../documents/Downloads';
import { BillStatusBadge, PaymentVoucherSheet } from './shared';
import { TallyChip } from '../../components/TallyChip';

const NO_PAYMENTS: PaymentView[] = [];

/** The supplier's name, a link to their ledger for those who may read it. */
function SupplierLink({ id, name, className }: { id: string; name: string; className?: string }) {
  const actor = useActor();
  return actor.can(DESK_ACCESS.supplierLedgerView) ? (
    <Link to={`/purchase/suppliers/${id}`} className={cx(className, 'text-brand-700 hover:underline')}>
      {name}
    </Link>
  ) : (
    <span className={cx(className, 'text-slate-900')}>{name}</span>
  );
}

/** The payment with its supplier's address, read by id when the register's row has none; as it is when that cannot be read. */
async function withSupplierAddress(payment: PaymentView): Promise<PaymentView> {
  if (payment.supplier.address) return payment;
  try {
    const { toSupplierView } = await import('../../api/procurementViews');
    const s = await (await import('../../api/suppliers')).getSupplier(payment.supplierId);
    return { ...payment, supplier: toSupplierView(s) };
  } catch {
    return payment;
  }
}

export const VoucherButton =({ payment, size = 'sm' }: { payment: PaymentView; size?: 'sm' | 'md' }) => (
  <DownloadButton
    size={size}
    label="Voucher PDF"
    icon={<FileText className="h-3.5 w-3.5" />}
    fileName={pdfFileName(payment.voucherNo, 'payment-voucher')}
    build={async () => [<PaymentVoucherSheet key="v" payment={await withSupplierAddress(payment)} />]}
  />
);

export default function Payments() {
  const tableBox = useRef<HTMLDivElement>(null);
  const cardBox = useRef<HTMLDivElement>(null);
  const [params, setParams] = useSearchParams();
  const [paying, setPaying] = useState(false);
  const f = useListFilters({ q: text(), paid: range('from', 'to') });
  const search = f.values.q;
  const actor = useActor();
  const canPay = actor.heldCan(DESK_ACCESS.supplierPay);
  // F5 (Payment) on this screen opens "Pay a supplier", as in Tally; without the permission it does what it does elsewhere
  useKeys('Supplier payments', [{ id: 'payment', run: () => (canPay ? setPaying(true) : false) }]);
  // The search goes to the server once typing pauses; a new search opens on page 1
  const settled = useSettled(search.trim());
  // The days the vouchers were made, sent to the server with the search
  const paid = f.values.paid;
  const pages = usePageState(`${settled}|${paid.from}~${paid.to}`);
  const { data, isLoading, isFetching, error, refetch } = usePaymentPage({ page: pages.page, limit: pages.pageSize, search: settled, from: paid.from, to: paid.to });
  const payments = data?.rows ?? NO_PAYMENTS;
  const refreshing = isFetching && !isLoading;
  // ?pay=<id> (links from a bill and a supplier's ledger): highlighted on this page, else read on its own and shown above
  // the list; one this book does not have says so
  const focus = params.get('pay');
  const onPage = !!focus && payments.some((p) => p.id === focus);
  const one = useSupplierPayment(focus && !onPage ? focus : null);
  const linked = focus && !onPage ? (one.data ?? null) : null;
  const linkMissing = !!focus && !onPage && one.data === null;
  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Purchase"
        title="Supplier payments"
        subtitle="Cash comes out of the billing counter drawer and shows as an expense line in that day's counter closing."
        actions={
          canPay && (
            <Button onClick={() => setPaying(true)}>
              <Wallet className="h-4 w-4" /> Pay a supplier
            </Button>
          )
        }
      />
      <SearchFilterBar onClear={f.clear} search={{ value: search, onChange: (v) => f.set('q', v), placeholder: 'Voucher, reference or supplier', label: 'Search supplier payments' }}
        dates={[{ id: 'paid', label: 'Paid', placeholder: 'Paid any day', value: paid, onChange: (r) => f.set('paid', r), max: businessToday() }]}
        count={{ total: isLoading ? null : data?.total, capped: data?.capped, noun: ['payment', 'payments'] }}
        keysName="Supplier payments"
      />
      {focus && !onPage && one.error && <LoadFailed error={one.error} onRetry={one.refetch} what="the linked payment" />}
      {linkMissing && (
        <div className="flex flex-wrap items-center gap-3">
          <Notice>That payment is not in this book. It may belong to the other book: switch with F3 and open the link again.</Notice>
          <button type="button" className="text-xs font-semibold text-brand-700" onClick={() => setParams((p) => withParam(p, 'pay', ''))}>
            Clear the link
          </button>
        </div>
      )}
      {linked && (
        <div className="card p-4 ring-2 ring-brand-400" aria-label={`Payment ${linked.voucherNo}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[13px] font-semibold">{linked.voucherNo}</span>
            <span className="font-semibold tabular-nums">{formatINR(linked.amount)}</span>
          </div>
          <SupplierLink id={linked.supplierId} name={linked.supplier.name} className="mt-1 block font-medium" />
          <div className="mt-0.5 text-xs text-slate-600">
            {formatInstant(linked.createdAt)} · {linked.paidBy} · {PAY_MODE_LABEL[linked.mode]}
            {linked.reference ? ` ${linked.reference}` : ''}
          </div>
          <div className="mt-1 text-xs text-slate-600">{linked.allocations.map((a) => `${a.ref} (${a.supplierBillNo})`).join(', ')}</div>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <VoucherButton payment={linked} />
            <button type="button" className="text-xs font-semibold text-brand-700" onClick={() => setParams((p) => withParam(p, 'pay', ''))}>
              Clear highlight
            </button>
          </div>
        </div>
      )}
      {/* The results keep their place while the search changes: the search box never moves */}
      <ResultsRegion aria-busy={refreshing || undefined}>
        {error && !data ? (
          <LoadFailed error={error} onRetry={refetch} what="the supplier payments" />
        ) : isLoading ? (
          <SkeletonTable columns={6} rows={8} widths={[1.6, 1.6, 1.2, 2, 1, 0.9]} label="Loading payments…" />
        ) : payments.length === 0 ? (
          <FilteredEmpty
            filtered={isRangeSet(paid) || !!settled}
            noun="payments"
            onClear={f.clear}
            hint={
              isRangeSet(paid)
                ? 'Choose other days, or clear the filters to see every payment.'
                : 'Search looks at the voucher number, the bank or cheque reference and the supplier. Check the spelling, or clear the filters.'
            }
            empty={{
              icon: Banknote,
              title: 'No supplier payments yet',
              description: 'Pay a supplier against their open bills: each payment gets a PAY voucher to download for the supplier.',
              ...(canPay ? { actionLabel: 'Pay a supplier', onAction: () => setPaying(true) } : {}),
            }}
          />
        ) : (
          <div className="relative">
            <PageLoadingIndicator active={refreshing} />
            {error && <LoadFailed error={error} onRetry={refetch} what="the latest payments" />}
            <div ref={cardBox} className="md:hidden">
              <ul aria-label="Supplier payments">
                <VirtualList rows={payments} scrollRef={cardBox} estimate={150} getKey={(p) => p.id} spacer={blockSpacer}>
                  {(p, measure) => (
                    <li {...measure} className="pb-2">
                      <div className={cx('card p-4', focus === p.id && 'ring-2 ring-brand-400')}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-[13px] font-semibold">{p.voucherNo}</span>
                          <span className="font-semibold tabular-nums">{formatINR(p.amount)}</span>
                        </div>
                        <SupplierLink id={p.supplierId} name={p.supplier.name} className="mt-1 block break-words font-medium" />
                        <div className="mt-0.5 text-xs text-slate-600 [overflow-wrap:anywhere]">
                          {formatInstant(p.createdAt)} · {p.paidBy} · {PAY_MODE_LABEL[p.mode]}
                          {p.reference ? ` ${p.reference}` : ''}
                        </div>
                        <div className="mt-1 text-xs text-slate-600 [overflow-wrap:anywhere]">{p.allocations.map((a) => `${a.ref} (${a.supplierBillNo})`).join(', ')}</div>
                        <div className="mt-2">
                          <VoucherButton payment={p} />
                        </div>
                      </div>
                    </li>
                  )}
                </VirtualList>
              </ul>
            </div>
            {/* Every column at every width: a narrow window scrolls the table sideways (with the cue) instead of hiding Against.
                Fixed column widths: a search changes the rows, never where the columns are */}
            <TableScroll label="Supplier payments" stickyFirst className="card hidden md:block" scrollRef={tableBox}>
              <Table className="min-w-[940px]">
                <THead tint="cash">
                  <TH width="11rem">Voucher</TH>
                  <TH>Supplier</TH>
                  <TH width="9rem">Mode</TH>
                  <TH width="13rem">Against</TH>
                  <TH numeric width="8rem">
                    Amount
                  </TH>
                  <TH width="9rem">
                    <span className="sr-only">Voucher PDF</span>
                  </TH>
                </THead>
                <TBody>
                  <VirtualList rows={payments} scrollRef={tableBox} estimate={77} getKey={(p) => p.id} spacer={tableSpacer(6)}>
                    {(p, measure) => (
                      <TR {...measure} selected={focus === p.id}>
                        <TD>
                          <div className="whitespace-nowrap font-mono text-[13px] font-semibold">{p.voucherNo}</div>
                          <TallyChip kind="SUPPLIER_PAYMENT" docId={p.id} />
                          <div className="text-xs text-slate-600">
                            <span className="whitespace-nowrap">{formatInstant(p.createdAt)}</span> · <span className="break-words">{p.paidBy}</span>
                          </div>
                        </TD>
                        <TD className="break-words">
                          <SupplierLink id={p.supplierId} name={p.supplier.name} className="font-medium" />
                        </TD>
                        <TD className="text-slate-600">
                          {PAY_MODE_LABEL[p.mode]}
                          {p.reference && <div className="font-mono text-xs text-slate-600 [overflow-wrap:anywhere]">{p.reference}</div>}
                        </TD>
                        <TD className="text-xs text-slate-600 [overflow-wrap:anywhere]">{p.allocations.map((a) => `${a.ref} (${a.supplierBillNo})`).join(', ')}</TD>
                        <TD numeric className="font-semibold">
                          {formatINR(p.amount)}
                        </TD>
                        <TD align="right">
                          <VoucherButton payment={p} />
                        </TD>
                      </TR>
                    )}
                  </VirtualList>
                </TBody>
              </Table>
            </TableScroll>
            <Pagination page={pages.page} pageSize={pages.pageSize} total={data?.total ?? 0} more={data?.capped} onPageChange={pages.setPage} onPageSizeChange={pages.setPageSize} noun="payments" loading={refreshing} />
          </div>
        )}
        {focus && !linked && (
          <button type="button" className="mt-4 text-xs font-semibold text-brand-700" onClick={() => setParams((p) => withParam(p, 'pay', ''))}>
            Clear highlight
          </button>
        )}
      </ResultsRegion>
      <PayModal open={paying} onClose={() => setPaying(false)} />
    </div>
  );
}

/** Pay a supplier (from the payments page, or from a supplier's ledger with `supplierId` fixed). */
export function PayModal({ open, onClose, supplierId: fixed }: { open: boolean; onClose: () => void; supplierId?: string }) {
  const actor = useActor();
  const [supplierId, setSupplierId] = useState(fixed ?? '');
  const supplierField = useId();
  const chequeDateField = useId();
  // The supplier picker searches the server (name, code or GSTIN), one page of matches per pause in typing
  const [supplierText, setSupplierText] = useState('');
  const suppliers = useSupplierSearch(supplierText, open && !fixed, true);
  const supplierOptions = useMemo(() => suppliers.rows.map((s) => ({ ...supplierPick(s), label: `${supplierPick(s).label} — ${formatINR(s.outstanding)} payable` })), [suppliers.rows]);
  // The supplier, its open bills and their ageing come with any page of its ledger: one entry asked for, not the whole ledger
  const { data: page, error: ledgerError, refetch: refetchLedger } = useSupplierLedgerPage(supplierId || undefined, 1, 1);
  const ledger = page?.supplier.id === supplierId ? page : undefined;
  const [mode, setMode] = useState<SupplierPayMode>('BANK');
  const [allocation, setAllocation] = useState<'OLDEST_FIRST' | 'SELECTED'>('OLDEST_FIRST');
  const [selected, setSelected] = useState<string[]>([]);
  const [f, setF] = useState({ amount: '', reference: '', bankName: '', chequeDate: businessToday(), note: '' });
  const [doneId, setDoneId] = useState<string | null>(null);
  useEffect(() => {
    if (open) {
      setSupplierId(fixed ?? '');
      setSelected([]);
      setAllocation('OLDEST_FIRST');
      setF({ amount: '', reference: '', bankName: '', chequeDate: businessToday(), note: '' });
      setDoneId(null);
    }
  }, [open, fixed]);

  const payable = (ledger?.openBills ?? []).filter((b) => b.status !== 'AWAITING_ACCEPTANCE');
  const held = (ledger?.openBills ?? []).filter((b) => b.status === 'AWAITING_ACCEPTANCE');
  const selectedDue = round2(payable.filter((b) => selected.includes(b.id)).reduce((s, b) => s + b.pending, 0));
  const amount = allocation === 'SELECTED' && f.amount === '' ? selectedDue : Number(f.amount) || 0;
  const preview = useMemo(() => {
    if (amount <= 0) return { allocations: [], error: null };
    try {
      return {
        allocations: allocatePayment(
          payable.map((b) => ({ id: b.id, ref: b.billRef, billDate: b.billDate, pending: b.pending })),
          amount,
          allocation === 'SELECTED' ? selected : undefined,
          'Advance payments to suppliers are not supported yet.',
        ),
        error: null,
      };
    } catch (e) {
      return { allocations: [], error: (e as Error).message };
    }
  }, [payable, amount, allocation, selected]);
  const purchase = usePurchaseActions();
  const [done, setDone] = useState<PaymentView | null>(null);
  const pay = useAction(() =>
    purchase.paySupplier(
      { supplierId, mode, amount, reference: f.reference, bankName: f.bankName, chequeDate: mode === 'CHEQUE' ? f.chequeDate : undefined, allocation, billIds: allocation === 'SELECTED' ? selected : [], note: f.note },
      actor.id,
    ),
  );
  // The service's own rule: a bank transfer needs its UTR, a cheque its 6-digit number
  const referenceProblem = paymentReferenceProblem(mode, f.reference);
  const payNow = async () => {
    // A payment has no reversal route: say exactly what is paid, to whom and how, before it is sent
    const words = paymentConfirmation({ amount, supplierName: ledger?.supplier.name ?? 'the supplier', mode, reference: f.reference, billCount: preview.allocations.length });
    if (!(await confirm({ ...words, tone: 'warning' }))) return;
    pay.mutate(undefined, {
      onSuccess: (p) => {
        toast.success(`${p.voucherNo}: ${formatINR(p.amount)} paid${p.fromCounter ? ' from the counter' : ''}.`);
        setDone(p as PaymentView);
        setDoneId(p.id);
      },
    });
  };
  // The saved voucher for the print view: the payment the service answered, with the supplier's address from its ledger
  // (already on screen), so nothing more is read
  const doneView = useMemo(() => {
    if (!doneId || done?.id !== doneId) return null;
    const s = ledger?.supplier;
    return s && s.id === done.supplierId ? { ...done, supplier: { ...done.supplier, gstin: s.gstin || done.supplier.gstin, stateCode: s.stateCode, address: s.address, city: s.city, phone: s.phone, email: s.email, paymentTermsDays: s.paymentTermsDays } } : done;
  }, [doneId, done, ledger]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={doneView ? `${doneView.voucherNo} · paid` : 'Pay a supplier'}
      subtitle={doneView ? `${formatINR(doneView.amount)} to ${doneView.supplier.name}` : 'Full or part payment, to the oldest bills first or to the bills you tick.'}
      footer={
        doneView ? (
          <>
            <VoucherButton payment={doneView} size="md" />
            <Button offline="ok" onClick={onClose}>Done</Button>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose}>
              Close
            </Button>
            <Button
              disabled={!supplierId || !ledger || amount <= 0 || !!preview.error || !!referenceProblem}
              tooltip={referenceProblem ?? undefined}
              busy={pay.isPending}
              busyLabel="Paying…"
              onClick={() => void payNow()}
            >
              <Wallet className="h-4 w-4" /> Pay {amount > 0 ? formatINR(amount) : ''}
            </Button>
          </>
        )
      }
    >
      {doneView ? (
        <ul className="text-sm">
          {doneView.allocations.map((a) => (
            <li key={a.billId} className="flex justify-between border-t border-slate-100 py-1.5">
              <span className="font-mono">
                {a.ref} <span className="font-sans text-xs text-slate-600">({a.supplierBillNo})</span>
              </span>
              <span className="tabular-nums">{formatINR(a.amount)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <div className="space-y-4">
          {!fixed && (
            // A <div> with label-for, not a wrapping <label>: a click in the open list would reach the label and reopen it
            <div>
              <label htmlFor={supplierField} className="label">
                Supplier
              </label>
              <SearchSelect
                id={supplierField}
                placeholder="Choose a supplier…"
                value={supplierId}
                selectedLabel={ledger ? `${ledger.supplier.code} · ${ledger.supplier.name}` : undefined}
                onSearch={setSupplierText}
                loading={suppliers.loading}
                more={moreMatches(suppliers.rows.length, suppliers.total, suppliers.capped)}
                onChange={(v) => {
                  if (v === supplierId) return; // the same supplier again keeps the ticked bills
                  setSupplierId(v);
                  setSelected([]);
                }}
                options={supplierOptions}
              />
              {suppliers.error && <span className="mt-1 block text-xs text-rose-700">Could not search the suppliers. {suppliers.error.message}</span>}
            </div>
          )}
          {supplierId && !ledger && (ledgerError ? <LoadFailed error={ledgerError} onRetry={refetchLedger} what="the supplier's open bills" /> : <p className="text-sm text-slate-600">Reading the supplier's open bills…</p>)}
          {ledger && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Segmented
                  value={allocation}
                  onChange={(v) => (setAllocation(v), setSelected([]))}
                  options={[
                    { value: 'OLDEST_FIRST', label: 'Oldest bills first' },
                    { value: 'SELECTED', label: 'Bills I tick' },
                  ]}
                />
                <span className="text-sm text-slate-600">
                  Payable <b className="tabular-nums">{formatINR(ledger.supplier.outstanding)}</b>
                </span>
              </div>
              <TableScroll label="Bills to pay">
                <Table density="compact" className="min-w-[480px] tabular-nums">
                  <THead>
                    {allocation === 'SELECTED' && (
                      <TH className="w-8" />
                    )}
                    <TH>Bill</TH>
                    <TH>Due</TH>
                    <TH numeric>Pending</TH>
                    <TH numeric>This payment</TH>
                  </THead>
                  <TBody>
                    {payable.map((b) => {
                      const a = preview.allocations.find((x) => x.billId === b.id);
                      return (
                        <TR key={b.id}>
                          {allocation === 'SELECTED' && (
                            <TD>
                              <input type="checkbox" checked={selected.includes(b.id)} onChange={(e) => setSelected((xs) => (e.target.checked ? [...xs, b.id] : xs.filter((x) => x !== b.id)))} aria-label={`Pay ${b.billRef}`} />
                            </TD>
                          )}
                          <TD>
                            <span className="font-mono text-xs font-semibold">{b.billRef}</span> <span className="text-xs text-slate-600">{b.supplierBillNo}</span>
                          </TD>
                          <TD className={cx(b.overdueDays > 0 && 'text-rose-700')}>
                            {formatBusinessDate(b.dueDate)}
                            {b.overdueDays > 0 && <span className="text-xs"> · {b.overdueDays}d late</span>}
                          </TD>
                          <TD numeric>{formatINR(b.pending)}</TD>
                          <TD numeric className="font-semibold text-emerald-700">
                            {a ? formatINR(a.amount) : ''}
                          </TD>
                        </TR>
                      );
                    })}
                  </TBody>
                </Table>
              </TableScroll>
              {held.length > 0 && (
                <p className="text-xs text-amber-700">
                  {held.map((b) => b.billRef).join(', ')}: differences wait for the supervisor — <BillStatusBadge status="AWAITING_ACCEPTANCE" /> — so they cannot be paid yet.
                </p>
              )}
              <div className="grid gap-3 sm:grid-cols-3">
                <label>
                  <span className="label">Amount</span>
                  <NumberInput
                    min={0}
                    step="0.01"
                    className="text-right font-semibold"
                    value={f.amount}
                    onChange={(e) => setF({ ...f, amount: e.target.value })}
                    placeholder={allocation === 'SELECTED' ? String(selectedDue) : ''}
                    aria-describedby={allocation === 'SELECTED' ? 'pay-amount-hint' : undefined}
                  />
                  {/* The greyed figure is what an empty box pays: said in words, as a placeholder alone is easy to miss */}
                  {allocation === 'SELECTED' && (
                    <span id="pay-amount-hint" className="mt-1 block text-xs text-slate-600">
                      {selectedDue > 0 ? `Leave it empty to pay the ticked bills in full (${formatINR(selectedDue)}).` : 'Tick the bills to pay.'}
                    </span>
                  )}
                </label>
                <div className="sm:col-span-2">
                  <span className="label">Mode</span>
                  <Segmented<SupplierPayMode>
                    value={mode}
                    onChange={setMode}
                    options={[
                      { value: 'BANK', label: 'Bank transfer' },
                      { value: 'CHEQUE', label: 'Cheque' },
                      { value: 'CASH', label: 'Cash from counter' },
                    ]}
                  />
                </div>
                {mode === 'BANK' && (
                  <label className="sm:col-span-2">
                    <span className="label">UTR / bank reference</span>
                    <input className="input" required aria-invalid={!!referenceProblem} value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} placeholder="NEFT/SIB/88231" />
                    {referenceProblem && <span className="mt-1 block text-xs text-slate-600">Needed for a bank transfer: the UTR or the bank's reference.</span>}
                  </label>
                )}
                {mode === 'CHEQUE' && (
                  <>
                    <label>
                      <span className="label">Cheque no. (6 digits)</span>
                      <input className="input font-mono" inputMode="numeric" maxLength={6} value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value.replace(/\D/g, '') })} placeholder="004512" />
                    </label>
                    <label>
                      <span className="label">Drawn on</span>
                      <input className="input" value={f.bankName} onChange={(e) => setF({ ...f, bankName: e.target.value })} placeholder="South Indian Bank" />
                    </label>
                    <div>
                      <label htmlFor={chequeDateField} className="label">
                        Cheque date
                      </label>
                      <DateField id={chequeDateField} value={f.chequeDate} onChange={(chequeDate) => setF({ ...f, chequeDate })} />
                    </div>
                  </>
                )}
                {mode === 'CASH' && <p className="sm:col-span-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Paid from the billing counter drawer: today's counter closing shows it as an expense line with this voucher, so expected cash goes down by the same amount.</p>}
                <label className="sm:col-span-3">
                  <span className="label">Note (optional)</span>
                  <input className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
                </label>
              </div>
              {preview.error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{preview.error}</p>}
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
