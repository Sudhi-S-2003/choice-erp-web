// Customer ledger & collections (blueprint Module H; Tally "Bill-wise Details"): open bills with
// ageing, the running Dr/Cr ledger, and payments against old bills through the split-payment dialog.
import { ArrowLeft, FileMinus2, HandCoins, Mail, Truck } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Badge, Button, EmptyState, KpiTile, PageHeader, Segmented, SectionTitle, cx } from '../../components/ui';
import { DEMO_ACCESS, DEMO_BY_NAME } from '../../data/demoAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useCustomerLedger, useReceipts } from '../../hooks/useApi';
import { round2 } from '../../lib/calc';
import { formatDate, formatDateTime, formatINR } from '../../lib/format';
import { api } from '../../services/api';
import { AGE_BUCKETS, allocatePayment, type LedgerEntry } from '../../services/collections';
import type { ReceiptView } from '../../services/views';
import { toast } from '../../store/toast';
import { BUCKET_STYLE, CUSTOMER_TYPE_LABEL } from './Customers';
import { CustomerMasterPanel } from './CustomerMasterPanel';
import { CustomerEmailButton } from '../email/CustomerEmail';
import { OrderDetailModal } from './OrderDetail';
import { CollectionReceiptModal, CreditPanel, PaymentModal, type CounterPayment } from './shared';

type Mode = 'OLDEST_FIRST' | 'SELECTED';

const STAGE_LABEL = { GOOD: 'Good', WARN: 'Warning', BLOCK: 'Blocked' } as const;

export default function CustomerLedger() {
  const { id } = useParams();
  const { data } = useCustomerLedger(id);
  const { data: receipts = [] } = useReceipts();
  const actor = useActor();
  const navigate = useNavigate();
  const canSetOff = actor.can(DEMO_ACCESS.creditNoteSetOff);
  const setOff = useAction((noteId: string) => api.setOffCredit(noteId, {}, actor.id));
  const [mode, setMode] = useState<Mode>('OLDEST_FIRST');
  const [amount, setAmount] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [paying, setPaying] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<ReceiptView | null>(null);

  const selectedDue = round2((data?.openBills ?? []).filter((b) => selected.includes(b.id)).reduce((s, b) => s + b.pending, 0));
  const payAmount = mode === 'SELECTED' && amount === '' ? selectedDue : Number(amount) || 0;
  const preview = useMemo(() => {
    if (!data || payAmount <= 0) return { allocations: [], error: null };
    try {
      return { allocations: allocatePayment(data.openBills, payAmount, mode === 'SELECTED' ? selected : undefined), error: null };
    } catch (e) {
      return { allocations: [], error: (e as Error).message };
    }
  }, [data, payAmount, mode, selected]);

  const collect = useAction((p: CounterPayment) =>
    api.recordCollection({ customerId: id, allocation: mode, billIds: mode === 'SELECTED' ? selected : [], components: p.components, cashTendered: p.cashTendered }, actor.id),
  );

  if (!data) return null;
  const c = data.customer;
  const entries = showAll ? data.entries : data.entries.slice(-25);
  const before = c.standing.stage;

  const confirm = (p: CounterPayment) =>
    collect.mutate(p, {
      onSuccess: (r) => {
        setPaying(false);
        setAmount('');
        setSelected([]);
        toast.success(
          `${r.receipt.receiptNo}: ${formatINR(r.receipt.total)} received against ${r.receipt.allocations.map((a) => a.ref).join(', ')}.${
            r.standing.stage !== before ? ` Credit standing ${STAGE_LABEL[before]} → ${STAGE_LABEL[r.standing.stage]}.` : ''
          }`,
        );
        setReceipt(r.receipt);
      },
    });

  const openEntry = (e: LedgerEntry) => {
    if (e.creditNoteId) navigate(`/billing/credit-notes?note=${e.creditNoteId}`);
    else if (e.kind === 'INVOICE' || (e.kind === 'RECEIPT' && e.orderId)) setOrderId(e.orderId);
    else if (e.kind === 'RECEIPT') setReceipt(receipts.find((r) => r.id === e.receiptId) ?? null);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={`${c.code} · ${CUSTOMER_TYPE_LABEL[c.customerType]} · ${c.area}`}
        title={c.name}
        subtitle={
          <Link to="/billing/customers" className="inline-flex items-center gap-1 text-brand-700 hover:text-brand-800">
            <ArrowLeft className="h-3.5 w-3.5" /> Customers & dues
          </Link>
        }
        actions={
          // F: where this customer's e-mail goes (invoice copies, receipts, reminders, statements).
          <span className="flex items-center gap-2 text-sm text-slate-600">
            <Mail className="h-4 w-4 text-slate-400" />
            {c.email ?? <span className="text-slate-400">No e-mail address</span>}
            <CustomerEmailButton customerId={c.id} name={c.name} email={c.email} />
            {actor.canByName(DEMO_BY_NAME.creditNoteRaise) && (
              <Button size="sm" variant="secondary" onClick={() => navigate(`/billing/credit-notes/new?customer=${c.id}`)}>
                <FileMinus2 className="h-4 w-4" /> Credit note
              </Button>
            )}
          </span>
        }
      />

      <CustomerMasterPanel customer={c} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile icon={<HandCoins className="h-5 w-5" />} accent="violet" label="Outstanding (Dr)" value={formatINR(c.currentOutstanding)} sub={`${data.openBills.length} open bill(s) · ledger balance ${formatINR(data.closingBalance)}`} />
        <KpiTile icon={<HandCoins className="h-5 w-5" />} accent="rose" label="Overdue" value={formatINR(c.standing.overdueAmount)} sub={c.standing.oldestOverdueDays ? `oldest ${c.standing.oldestOverdueDays} days past due` : 'nothing past due'} />
        <KpiTile icon={<HandCoins className="h-5 w-5" />} accent="emerald" label="Available credit" value={c.creditLimit > 0 ? formatINR(c.availableCredit) : 'Cash only'} sub={c.creditLimit > 0 ? `limit ${formatINR(c.creditLimit)} · ${c.creditDays} days` : undefined} />
        <KpiTile
          icon={<Truck className="h-5 w-5" />}
          accent="teal"
          label="With driver (COD)"
          value={formatINR(round2(data.awaitingCollection.reduce((s, a) => s + a.amount, 0)))}
          sub="Invoiced, collected on delivery — not on account"
        />
      </div>

      {/* A4: credit on account (New Ref) until it is set against bills. */}
      {data.credits.length > 0 && (
        <section className="card tint-cash p-5">
          <SectionTitle action={<span className="text-xs text-slate-500">Outstanding is already net of this credit.</span>}>Credit on account · {formatINR(data.creditOnAccount)}</SectionTitle>
          <ul className="divide-y divide-slate-100 text-sm tabular-nums">
            {data.credits.map((n) => (
              <li key={n.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <button type="button" className="font-mono text-xs font-semibold text-brand-700 hover:underline" onClick={() => navigate(`/billing/credit-notes?note=${n.id}`)}>
                    {n.cnNo}
                  </button>
                  <span className="ml-2 text-xs text-slate-500">{formatDateTime(n.issuedAt)} · {formatINR(n.total)} issued</span>
                </span>
                <span className="flex items-center gap-2">
                  <b>{formatINR(n.onAccount)}</b>
                  {canSetOff && (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={setOff.isPending || data.openBills.length === 0}
                      title={data.openBills.length === 0 ? 'No open bills to set it against' : undefined}
                      onClick={() => setOff.mutate(n.id, { onSuccess: (r) => toast.success(`${r.cnNo}: set against open bills; ${formatINR(r.onAccount)} left on account.`) })}
                    >
                      Set against bills
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] [&>*]:min-w-0">
        <section className="card p-5">
          <SectionTitle action={<span className="text-xs text-slate-500">{mode === 'SELECTED' ? 'Tick the bills being paid' : 'Payment goes to the oldest bill first'}</span>}>Open bills</SectionTitle>
          {data.openBills.length === 0 ? (
            <p className="text-sm text-slate-500">No open bills — the account is clear.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm tabular-nums">
                <thead className="text-left text-[11px] uppercase tracking-wider text-slate-500">
                  <tr>
                    {mode === 'SELECTED' && <th className="w-8 py-2" />}
                    <th className="py-2">Bill</th>
                    <th>Date</th>
                    <th>Due</th>
                    <th>Age</th>
                    <th className="text-right">Pending</th>
                    <th className="text-right">This payment</th>
                  </tr>
                </thead>
                <tbody>
                  {data.openBills.map((b) => {
                    const alloc = preview.allocations.find((a) => a.billId === b.id);
                    return (
                      <tr key={b.id} className={cx('border-t border-slate-100', alloc && 'bg-emerald-50/50')}>
                        {mode === 'SELECTED' && (
                          <td className="py-2">
                            <input
                              type="checkbox"
                              className="rounded border-slate-300 text-brand-600"
                              aria-label={`Select ${b.ref}`}
                              checked={selected.includes(b.id)}
                              onChange={(e) => setSelected((s) => (e.target.checked ? [...s, b.id] : s.filter((x) => x !== b.id)))}
                            />
                          </td>
                        )}
                        <td className="py-2 font-mono text-xs">{b.ref}</td>
                        <td className="text-xs">{formatDate(b.billDate)}</td>
                        <td className="text-xs">{formatDate(b.dueDate)}</td>
                        <td>
                          <span className={cx('text-xs font-semibold', BUCKET_STYLE[b.bucket].text)}>
                            {b.overdueDays > 0 ? `${b.overdueDays}d overdue` : 'Current'}
                          </span>
                        </td>
                        <td className="text-right font-semibold">{formatINR(b.pending)}</td>
                        <td className="text-right font-semibold text-emerald-700">{alloc ? formatINR(alloc.amount) : ''}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            {data.buckets
              .filter((b) => b.amount > 0)
              .map((b) => (
                <Badge key={b.key} tone="slate">
                  <span className={cx('h-1.5 w-1.5 rounded-full', BUCKET_STYLE[b.key].bar)} />
                  {AGE_BUCKETS.find((x) => x.key === b.key)!.label}
                  {b.key === 'CURRENT' ? '' : ' past due'}: {formatINR(b.amount)}
                </Badge>
              ))}
          </div>
        </section>

        <section className="card space-y-4 p-5">
          <SectionTitle>Record a payment</SectionTitle>
          <Segmented<Mode>
            value={mode}
            onChange={(m) => {
              setMode(m);
              setAmount('');
            }}
            options={[
              { value: 'OLDEST_FIRST', label: 'Oldest bills first' },
              { value: 'SELECTED', label: 'Selected bills' },
            ]}
          />
          <label className="block">
            <span className="label">Amount received</span>
            <input
              type="number"
              min={0}
              className="input text-right text-lg font-semibold"
              placeholder={mode === 'SELECTED' ? String(selectedDue || '') : String(c.standing.overdueAmount || c.currentOutstanding || '')}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
            <span className="mt-1 block text-xs text-slate-500">
              {mode === 'SELECTED' ? 'Defaults to the full pending on the ticked bills; enter less for a part payment.' : `Up to ${formatINR(c.currentOutstanding)} (advances are not supported yet).`}
            </span>
          </label>
          {preview.error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{preview.error}</p>}
          {preview.allocations.length > 0 && (
            <ul className="space-y-1 rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
              {preview.allocations.map((a) => (
                <li key={a.billId} className="flex justify-between tabular-nums">
                  <span className="font-mono">{a.ref}</span>
                  <span className="font-semibold">{formatINR(a.amount)}</span>
                </li>
              ))}
            </ul>
          )}
          <Button className="w-full" disabled={!preview.allocations.length || c.currentOutstanding <= 0} onClick={() => setPaying(true)}>
            <HandCoins className="h-4 w-4" /> Collect {payAmount > 0 ? formatINR(payAmount) : 'payment'}
          </Button>
          <CreditPanel customer={c} credit={c.standing} compact />
        </section>
      </div>

      <section className="card p-5">
        <SectionTitle
          action={
            data.entries.length > 25 && (
              <button type="button" className="text-xs font-semibold text-brand-700" onClick={() => setShowAll(!showAll)}>
                {showAll ? 'Show last 25' : `Show all ${data.entries.length}`}
              </button>
            )
          }
        >
          Ledger
        </SectionTitle>
        {data.entries.length === 0 ? (
          <EmptyState icon={<HandCoins className="h-7 w-7" />} title="No ledger entries yet" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm tabular-nums">
              <thead className="table-head tint-cash">
                <tr>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">Particulars</th>
                  <th className="px-3 py-2 text-right">Debit</th>
                  <th className="px-3 py-2 text-right">Credit</th>
                  <th className="px-3 py-2 text-right">Balance</th>
                </tr>
              </thead>
              <tbody>
                {!showAll && data.entries.length > 25 && (
                  <tr className="border-t border-slate-100 text-xs text-slate-400">
                    <td className="px-3 py-2" colSpan={4}>
                      Brought forward
                    </td>
                    <td className="px-3 py-2 text-right">{formatINR(data.entries[data.entries.length - 26].balance)} Dr</td>
                  </tr>
                )}
                {entries.map((e) => (
                  <tr key={`${e.kind}-${e.id}`} onClick={() => openEntry(e)} className={cx('border-t border-slate-100', e.kind !== 'OPENING_BILL' && 'cursor-pointer hover:bg-brand-50/40')}>
                    <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-500">{e.kind === 'OPENING_BILL' ? formatDate(e.date) : formatDateTime(e.date)}</td>
                    <td className="px-3 py-2">
                      <span className="font-mono text-xs font-semibold">{e.ref}</span>
                      <span className="ml-2 text-xs text-slate-500">{e.detail}</span>
                    </td>
                    <td className="px-3 py-2 text-right">{e.debit ? formatINR(e.debit) : ''}</td>
                    <td className="px-3 py-2 text-right text-emerald-700">{e.credit ? formatINR(e.credit) : ''}</td>
                    <td className="px-3 py-2 text-right font-medium">
                      {formatINR(Math.abs(e.balance))} {e.balance >= 0 ? 'Dr' : 'Cr'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data.awaitingCollection.length > 0 && (
          <p className="mt-3 text-xs text-slate-500">
            Not in the ledger yet: {data.awaitingCollection.map((a) => `${a.invoiceNo} (${formatINR(a.amount)})`).join(', ')} — cash on delivery, posted when the driver collects.
          </p>
        )}
      </section>

      <PaymentModal
        open={paying}
        total={payAmount}
        customer={c}
        creditAvailable={0}
        busy={collect.isPending}
        allowOnAccount={false}
        title="Collect against old bills"
        confirmLabel={
          <>
            <HandCoins className="h-4 w-4" /> Record payment & print receipt
          </>
        }
        onClose={() => setPaying(false)}
        onConfirm={confirm}
      >
        <div className="mb-3 rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
          Settles {preview.allocations.map((a) => `${a.ref} (${formatINR(a.amount)})`).join(', ')}
        </div>
      </PaymentModal>
      <OrderDetailModal orderId={orderId} onClose={() => setOrderId(null)} />
      <CollectionReceiptModal receipt={receipt} onClose={() => setReceipt(null)} />
    </div>
  );
}
