// E: supplier payments — cash (from the billing counter), bank or cheque, full or part, oldest-first or
// to chosen bills, the way customer collections allocate. Each payment has a PAY voucher PDF.
import { Banknote, FileText, Wallet } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button, EmptyState, Modal, PageHeader, Segmented, cx } from '../../components/ui';
import { DEMO_ACCESS } from '../../data/demoAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useSupplierLedger, useSupplierPayments, useSuppliers } from '../../hooks/useApi';
import { round2 } from '../../lib/calc';
import { formatDate, formatDateTime, formatINR } from '../../lib/format';
import { pdfFileName } from '../../lib/pdf';
import { api } from '../../services/api';
import { allocatePayment } from '../../services/collections';
import { localDate } from '../../services/orders';
import { PAY_MODE_LABEL, type PaymentView } from '../../services/payables';
import { toast } from '../../store/toast';
import type { SupplierPayMode } from '../../types';
import { DownloadButton } from '../documents/Downloads';
import { BillStatusBadge, PaymentVoucherSheet } from './shared';
import { TallyChip } from '../../components/TallyChip';

export const VoucherButton = ({ payment, size = 'sm' }: { payment: PaymentView; size?: 'sm' | 'md' }) => (
  <DownloadButton size={size} label="Voucher PDF" icon={<FileText className="h-3.5 w-3.5" />} fileName={pdfFileName(payment.voucherNo, 'payment-voucher')} build={() => [<PaymentVoucherSheet key="v" payment={payment} />]} />
);

export default function Payments() {
  const { data: payments = [] } = useSupplierPayments();
  const [params, setParams] = useSearchParams();
  const [paying, setPaying] = useState(false);
  const actor = useActor();
  const focus = params.get('pay');
  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Purchase"
        title="Supplier payments"
        subtitle="Cash comes out of the billing counter drawer and shows as an expense line in that day's counter closing."
        actions={
          actor.heldCan(DEMO_ACCESS.supplierPay) && (
            <Button onClick={() => setPaying(true)}>
              <Wallet className="h-4 w-4" /> Pay a supplier
            </Button>
          )
        }
      />
      {payments.length === 0 ? (
        <EmptyState icon={<Banknote className="h-7 w-7" />} title="No payments yet" hint="Pay a supplier against their open bills." />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[920px] text-sm">
            <thead className="table-head tint-cash">
              <tr>
                <th className="px-4 py-3">Voucher</th>
                <th className="px-3 py-3">Supplier</th>
                <th className="px-3 py-3">Mode</th>
                <th className="px-3 py-3">Against</th>
                <th className="px-3 py-3 text-right">Amount</th>
                <th className="px-3 py-3" />
              </tr>
            </thead>
            <tbody>
              {payments.map((p) => (
                <tr key={p.id} className={cx('border-t border-slate-100', focus === p.id && 'bg-brand-50/60')}>
                  <td className="px-4 py-3">
                    <div className="font-mono text-[13px] font-semibold">{p.voucherNo}</div>
                    <TallyChip kind="SUPPLIER_PAYMENT" docId={p.id} />
                    <div className="text-xs text-slate-500">
                      {formatDateTime(p.createdAt)} · {p.paidBy}
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <Link to={`/purchase/suppliers/${p.supplierId}`} className="font-medium text-brand-700 hover:underline">
                      {p.supplier.name}
                    </Link>
                  </td>
                  <td className="px-3 py-3 text-slate-600">
                    {PAY_MODE_LABEL[p.mode]}
                    {p.reference && <div className="font-mono text-xs text-slate-500">{p.reference}</div>}
                  </td>
                  <td className="px-3 py-3 text-xs text-slate-600">{p.allocations.map((a) => `${a.ref} (${a.supplierBillNo})`).join(', ')}</td>
                  <td className="px-3 py-3 text-right font-semibold tabular-nums">{formatINR(p.amount)}</td>
                  <td className="px-3 py-3 text-right">
                    <VoucherButton payment={p} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {focus && (
        <button type="button" className="text-xs font-semibold text-brand-700" onClick={() => setParams({})}>
          Clear highlight
        </button>
      )}
      <PayModal open={paying} onClose={() => setPaying(false)} />
    </div>
  );
}

/** Pay a supplier (from the payments page, or from a supplier's ledger with `supplierId` fixed). */
export function PayModal({ open, onClose, supplierId: fixed }: { open: boolean; onClose: () => void; supplierId?: string }) {
  const actor = useActor();
  const { data: suppliers = [] } = useSuppliers();
  const [supplierId, setSupplierId] = useState(fixed ?? '');
  const { data: ledger } = useSupplierLedger(supplierId || undefined);
  const [mode, setMode] = useState<SupplierPayMode>('BANK');
  const [allocation, setAllocation] = useState<'OLDEST_FIRST' | 'SELECTED'>('OLDEST_FIRST');
  const [selected, setSelected] = useState<string[]>([]);
  const [f, setF] = useState({ amount: '', reference: '', bankName: '', chequeDate: localDate(), note: '' });
  const [doneId, setDoneId] = useState<string | null>(null);
  useEffect(() => {
    if (open) {
      setSupplierId(fixed ?? '');
      setSelected([]);
      setAllocation('OLDEST_FIRST');
      setF({ amount: '', reference: '', bankName: '', chequeDate: localDate(), note: '' });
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
  const pay = useAction(() =>
    api.paySupplier(
      { supplierId, mode, amount, reference: f.reference, bankName: f.bankName, chequeDate: mode === 'CHEQUE' ? f.chequeDate : undefined, allocation, billIds: allocation === 'SELECTED' ? selected : [], note: f.note },
      actor.id,
    ),
  );
  const { data: payments = [] } = useSupplierPayments();
  const doneView = doneId ? payments.find((p) => p.id === doneId) ?? null : null;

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
              disabled={!supplierId || amount <= 0 || !!preview.error || pay.isPending}
              onClick={() =>
                pay.mutate(undefined, {
                  onSuccess: (p) => {
                    toast.success(`${p.voucherNo}: ${formatINR(p.amount)} paid${p.fromCounter ? ' from the counter' : ''}.`);
                    setDoneId(p.id);
                  },
                })
              }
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
                {a.ref} <span className="font-sans text-xs text-slate-500">({a.supplierBillNo})</span>
              </span>
              <span className="tabular-nums">{formatINR(a.amount)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <div className="space-y-4">
          {!fixed && (
            <label className="block">
              <span className="label">Supplier</span>
              <select className="input" value={supplierId} onChange={(e) => (setSupplierId(e.target.value), setSelected([]))}>
                <option value="">Choose a supplier…</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} · {s.name} — {formatINR(s.outstanding)} payable
                  </option>
                ))}
              </select>
            </label>
          )}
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
              <table className="w-full text-sm tabular-nums">
                <thead className="text-left text-[11px] uppercase tracking-wider text-slate-500">
                  <tr>
                    {allocation === 'SELECTED' && <th className="w-8" />}
                    <th className="py-2">Bill</th>
                    <th>Due</th>
                    <th className="text-right">Pending</th>
                    <th className="text-right">This payment</th>
                  </tr>
                </thead>
                <tbody>
                  {payable.map((b) => {
                    const a = preview.allocations.find((x) => x.billId === b.id);
                    return (
                      <tr key={b.id} className="border-t border-slate-100">
                        {allocation === 'SELECTED' && (
                          <td>
                            <input type="checkbox" checked={selected.includes(b.id)} onChange={(e) => setSelected((xs) => (e.target.checked ? [...xs, b.id] : xs.filter((x) => x !== b.id)))} aria-label={`Pay ${b.billRef}`} />
                          </td>
                        )}
                        <td className="py-1.5">
                          <span className="font-mono text-xs font-semibold">{b.billRef}</span> <span className="text-xs text-slate-500">{b.supplierBillNo}</span>
                        </td>
                        <td className={cx(b.overdueDays > 0 && 'text-rose-700')}>
                          {formatDate(b.dueDate)}
                          {b.overdueDays > 0 && <span className="text-xs"> · {b.overdueDays}d late</span>}
                        </td>
                        <td className="text-right">{formatINR(b.pending)}</td>
                        <td className="text-right font-semibold text-emerald-700">{a ? formatINR(a.amount) : ''}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {held.length > 0 && (
                <p className="text-xs text-amber-700">
                  {held.map((b) => b.billRef).join(', ')}: differences wait for the supervisor — <BillStatusBadge status="AWAITING_ACCEPTANCE" /> — so they cannot be paid yet.
                </p>
              )}
              <div className="grid gap-3 sm:grid-cols-3">
                <label>
                  <span className="label">Amount</span>
                  <input type="number" min={0} step="0.01" className="input text-right font-semibold" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} placeholder={allocation === 'SELECTED' ? String(selectedDue) : ''} />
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
                    <input className="input" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} placeholder="NEFT/SIB/88231" />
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
                    <label>
                      <span className="label">Cheque date</span>
                      <input type="date" className="input" value={f.chequeDate} onChange={(e) => setF({ ...f, chequeDate: e.target.value })} />
                    </label>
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
