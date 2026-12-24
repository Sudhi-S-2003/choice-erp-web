// E: supplier payments — cash (from the billing counter), bank or cheque, full or part, oldest-first or
// to chosen bills, the way customer collections allocate. Each payment has a PAY voucher PDF.
// Stage 8: the register pages on the server (GET /payables/payments, `search` on voucher, reference and supplier).
// U14: a `?pay=` link reads that one payment (GET /payables/payments/:id, the 19 Nov 2026 update), never the whole register.
// 27 Nov 2026: the search and the paid days live in the address (?q=, ?from=&to=), so a refresh or Back keeps the view; the
// count is under the bar, and clearing a `?pay=` link keeps the filters.
// 0.2.0 step 2a-2: the register pages by cursor (useServerList: the cursor, sort and size in the address too) and sorts on the
// server by date or amount (paid days keep it by date).
import { useRequestKey } from '../../hooks/useRequestKey';
import { Banknote, FileText, Wallet } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useKeys } from '../../keyboard/useKeys';
import { Link, useSearchParams } from 'react-router-dom';
import { PageLoadingIndicator, SkeletonTable } from '../../components/LoadingStates';
import { ErrorRef, LoadFailed, Notice } from '../../components/messages';
import { Pagination } from '../../components/Pagination';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { isRangeSet } from '../../components/DateRangeField';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { oneOf, range, text } from '../../hooks/useListFilters';
import { withParam } from '../../domain/listParams';
import { moreMatches, SearchSelect } from '../../components/SearchSelect';
import { Button, DateField, Modal, NumberInput, PageHeader, ResultsRegion, Segmented, cx, Table, TableScroll, TBody, TD, TH, THead, TR } from '../../components/ui';
import { VirtualList, blockSpacer, tableSpacer } from '../../components/VirtualList';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useSupplierPayment } from '../../hooks/useApi';
import { usePaymentPage } from '../../hooks/usePagedLists';
import { useServerList } from '../../hooks/useServerList';
import { servedSort } from '../../hooks/servedSort';
import { supplierPick, useSupplierLedgerSummary, useSupplierSearch } from '../../hooks/usePurchaseLists';
import { round2 } from '../../lib/calc';
import { formatINR } from '../../lib/format';
import { businessToday, formatBusinessDate, formatInstant } from '../../lib/time';
import { usePurchaseActions } from '../../hooks/usePurchaseActions';
import { PAYMENT_SORTS, paymentReferenceProblem } from '../../api/procurement';
import { allocatePayment } from '../../domain/collections';
import { payModeText, type PaymentView } from '../../domain/payables';
import { confirmFinal } from '../../store/confirm';
import { toast } from '../../store/toast';
import { paymentReview } from './finalReviews';
import type { SupplierPayMode } from '../../types';
import { DocumentButton } from '../../components/DocumentButton';
import { supplierPaymentDoc } from '../../lib/documentRefs';
import { BillStatusBadge } from './shared';
import { TallyChip } from '../../components/TallyChip';
import { TALLY_STANDINGS, tallyFacet } from '../../components/tallyFilter';
import { PaymentTallyActions, usePaymentReverser } from './PaymentReversal';
import { DocNo } from '../../components/DocNo';
import { billRefText, hasNumber, namedDoc, numberOr, printWaitsText } from '../../lib/docNo';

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

/** The payment voucher as procurement's one PDF (0.2.0 D2-48), for those its route lets through. */
export const VoucherButton = ({ payment, size = 'sm' }: { payment: PaymentView; size?: 'sm' | 'md' }) => (
  <DocumentButton size={size} label="Voucher PDF" title={namedDoc('Payment voucher', payment.voucherNo)} doc={supplierPaymentDoc(payment.id)} access={DESK_ACCESS.supplierPaymentPdf} icon={<FileText className="h-3.5 w-3.5" aria-hidden />} waitsFor={printWaitsText({ no: payment.voucherNo, origin: payment.origin })} />
);

export default function Payments() {
  const tableBox = useRef<HTMLDivElement>(null);
  const cardBox = useRef<HTMLDivElement>(null);
  const [params, setParams] = useSearchParams();
  const [paying, setPaying] = useState(false);
  const f = useServerList({ filters: { q: text(), paid: range('from', 'to'), tally: oneOf(TALLY_STANDINGS) }, sorts: PAYMENT_SORTS, sort: { by: 'createdAt', order: 'desc' } });
  const search = f.values.q;
  const actor = useActor();
  const canPay = actor.heldCan(DESK_ACCESS.supplierPay);
  // 0.2.0 piece 13a: the undo and the withdraw of a reversal waiting for Tally, one of each for the register
  const reverser = usePaymentReverser();
  // F5 (Payment) on this screen opens "Pay a supplier", as in Tally; without the permission it does what it does elsewhere
  useKeys('Supplier payments', [{ id: 'payment', run: () => (canPay ? setPaying(true) : false) }]);
  // A new search, sort or size opens on page 1 (no cursor)
  const settled = search.trim();
  // The days the vouchers were made, sent to the server with the search
  const { paid, tally } = f.values;
  // Paid days and the Tally status narrow the route's sorts to createdAt: the sort sent is one it serves
  const sort = servedSort(f, isRangeSet(paid) || tally ? (['createdAt'] as const) : PAYMENT_SORTS);
  const { data, isLoading, isFetching, error, refetch } = usePaymentPage({ ...f.query, sortBy: sort.sortBy, sortOrder: sort.sortOrder, search: settled, tally: tally || undefined, from: paid.from, to: paid.to });
  const counted = f.count(data);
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
        filters={[tallyFacet(tally, (t) => f.set('tally', t))]}
        count={{ total: isLoading ? null : counted.total, capped: counted.capped, noun: ['payment', 'payments'] }}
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
        <div className="card p-4 ring-2 ring-brand-400" aria-label={namedDoc('Payment', linked.voucherNo)}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[13px] font-semibold"><DocNo no={linked.voucherNo} origin={linked.origin} /></span>
            <span className="font-semibold tabular-nums">{formatINR(linked.amount)}</span>
          </div>
          <SupplierLink id={linked.supplierId} name={linked.supplier.name} className="mt-1 block font-medium" />
          <div className="mt-0.5 text-xs text-slate-600">
            {formatInstant(linked.createdAt)} · {linked.paidBy} · {payModeText(linked)}
            {linked.reference ? ` ${linked.reference}` : ''}
          </div>
          <div className="mt-1 text-xs text-slate-600">{linked.allocations.map((a) => `${billRefText(a.ref)} (${a.supplierBillNo})`).join(', ')}</div>
          <PaymentTallyActions p={linked} reverser={reverser} />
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
            filtered={isRangeSet(paid) || !!tally || !!settled}
            noun="payments"
            onClear={f.clear}
            hint={
              isRangeSet(paid) || tally
                ? 'Choose other filters, or clear the filters to see every payment.'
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
                          <span className="text-[13px] font-semibold"><DocNo no={p.voucherNo} origin={p.origin} tally={{ kind: 'SUPPLIER_PAYMENT', docId: p.id }} short /></span>
                          <span className="font-semibold tabular-nums">{formatINR(p.amount)}</span>
                        </div>
                        <SupplierLink id={p.supplierId} name={p.supplier.name} className="mt-1 block break-words font-medium" />
                        <div className="mt-0.5 text-xs text-slate-600 [overflow-wrap:anywhere]">
                          {formatInstant(p.createdAt)} · {p.paidBy} · {payModeText(p)}
                          {p.reference ? ` ${p.reference}` : ''}
                        </div>
                        <div className="mt-1 text-xs text-slate-600 [overflow-wrap:anywhere]">{p.allocations.map((a) => `${billRefText(a.ref)} (${a.supplierBillNo})`).join(', ')}</div>
                        <PaymentTallyActions p={p} reverser={reverser} compact />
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
                  <TH width="11rem" {...sort.th('createdAt')}>
                    Voucher
                  </TH>
                  <TH>Supplier</TH>
                  <TH width="9rem">Mode</TH>
                  <TH width="13rem">Against</TH>
                  <TH numeric width="8rem" {...sort.th('amount')}>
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
                          <div className="text-[13px] font-semibold"><DocNo no={p.voucherNo} origin={p.origin} tally={{ kind: 'SUPPLIER_PAYMENT', docId: p.id }} short /></div>
                          <TallyChip kind="SUPPLIER_PAYMENT" docId={p.id} />
                          <PaymentTallyActions p={p} reverser={reverser} compact />
                          <div className="text-xs text-slate-600">
                            <span className="whitespace-nowrap">{formatInstant(p.createdAt)}</span> · <span className="break-words">{p.paidBy}</span>
                          </div>
                        </TD>
                        <TD className="break-words">
                          <SupplierLink id={p.supplierId} name={p.supplier.name} className="font-medium" />
                        </TD>
                        <TD className="text-slate-600">
                          {payModeText(p)}
                          {p.reference && <div className="font-mono text-xs text-slate-600 [overflow-wrap:anywhere]">{p.reference}</div>}
                        </TD>
                        <TD className="text-xs text-slate-600 [overflow-wrap:anywhere]">{p.allocations.map((a) => `${billRefText(a.ref)} (${a.supplierBillNo})`).join(', ')}</TD>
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
            <Pagination {...f.bar(data, refreshing)} noun="payments" />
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
  // The supplier, its open bills and their ageing come with page 1 of its ledger: one entry asked for, not the whole ledger
  const { data: page, error: ledgerError, refetch: refetchLedger } = useSupplierLedgerSummary(supplierId || undefined);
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
  // One key per payment (0.2.0 F7): a second click after a lost reply answers the payment already made
  const payKey = useRequestKey('pay');
  const pay = useAction(() => {
    const body = { supplierId, mode, amount, reference: f.reference, bankName: f.bankName, chequeDate: mode === 'CHEQUE' ? f.chequeDate : undefined, allocation, billIds: allocation === 'SELECTED' ? selected : [], note: f.note };
    return payKey.run(body, (key) => purchase.paySupplier(body, actor.id, key));
  });
  // The service's own rule: a bank transfer needs its UTR, a cheque its 6-digit number
  const referenceProblem = paymentReferenceProblem(mode, f.reference);
  const payNow = async () => {
    // Opened only when the form is complete (the Pay button's own checks); a payment goes to Tally, so the review names
    // what is paid, to whom, how, and each bill it settles with its balance after (D2-50). The payment's key (payKey) stays
    // the same while the figures do, so Confirm again after a failure answers the payment already made
    if (!supplierId || !ledger || amount <= 0 || preview.error || referenceProblem) return;
    await confirmFinal({
      ...paymentReview({ supplierName: ledger.supplier.name, amount, mode, reference: f.reference, allocations: preview.allocations, pendingOf: (id) => payable.find((b) => b.id === id)?.pending ?? 0 }),
      send: () =>
        pay.mutateAsync(undefined, {
          onSuccess: (p) => {
            toast.success(`${numberOr(p.voucherNo, 'Payment')}: ${formatINR(p.amount)} paid${p.fromCounter ? ' from the counter' : ''}.`);
            setDone(p as PaymentView);
            setDoneId(p.id);
          },
        }),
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
      title={doneView ? `${numberOr(doneView.voucherNo, 'Payment')} · paid` : 'Pay a supplier'}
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
                {billRefText(a.ref)} <span className="font-sans text-xs text-slate-600">({a.supplierBillNo})</span>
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
              {suppliers.error && <span className="mt-1 block text-xs text-rose-700">Could not search the suppliers. {suppliers.error.message}<ErrorRef error={suppliers.error} /></span>}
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
                              <input type="checkbox" checked={selected.includes(b.id)} onChange={(e) => setSelected((xs) => (e.target.checked ? [...xs, b.id] : xs.filter((x) => x !== b.id)))} aria-label={`Pay ${hasNumber(b.billRef) ? b.billRef : `bill ${b.supplierBillNo}`}`} />
                            </TD>
                          )}
                          <TD>
                            <span className="text-xs font-semibold"><DocNo no={b.billRef} short /></span> <span className="text-xs text-slate-600">{b.supplierBillNo}</span>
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
                  {held.map((b) => billRefText(b.billRef)).join(', ')}: differences wait for the supervisor — <BillStatusBadge status="AWAITING_ACCEPTANCE" /> — so they cannot be paid yet.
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
