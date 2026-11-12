// E: one supplier — payables ageing, open bills, the running ledger (bills Cr, payments Dr) and payments.
import { ArrowLeft, CalendarClock, ClipboardList, Pencil, ShieldAlert, Wallet } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Badge, Button, KpiTile, PageHeader, SectionTitle, cx } from '../../components/ui';
import { DEMO_ACCESS } from '../../data/demoAccess';
import { useActor } from '../../hooks/useActor';
import { useSupplierLedger } from '../../hooks/useApi';
import { formatDate, formatINR } from '../../lib/format';
import { stateName } from '../../lib/gstStates';
import { AGE_BUCKETS } from '../../services/collections';
import { BUCKET_STYLE } from '../billing/Customers';
import { PayModal } from './Payments';
import { BillStatusBadge } from './shared';
import { SupplierForm } from './Suppliers';

export default function SupplierLedger() {
  const { id } = useParams();
  const { data } = useSupplierLedger(id);
  const actor = useActor();
  const navigate = useNavigate();
  const [paying, setPaying] = useState(false);
  const [editing, setEditing] = useState(false);
  const [showAll, setShowAll] = useState(false);
  if (!data) return null;
  const s = data.supplier;
  const canEdit = actor.heldCan(DEMO_ACCESS.supplierManage);
  const canPay = actor.heldCan(DEMO_ACCESS.supplierPay);
  const total = data.buckets.reduce((x, b) => x + b.amount, 0);
  const entries = showAll ? data.entries : data.entries.slice(-25);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={`${s.code} · ${stateName(s.stateCode)}${s.interState ? ' · inter-state (IGST)' : ''}`}
        title={s.name}
        subtitle={
          <Link to="/purchase/suppliers" className="inline-flex items-center gap-1 text-brand-700 hover:text-brand-800">
            <ArrowLeft className="h-3.5 w-3.5" /> Suppliers
          </Link>
        }
        actions={
          (canEdit || canPay) && (
            <>
              {canEdit && (
                <Button variant="secondary" onClick={() => setEditing(true)}>
                  <Pencil className="h-4 w-4" /> Edit
                </Button>
              )}
              {canPay && (
                <Button onClick={() => setPaying(true)} disabled={s.outstanding <= 0}>
                  <Wallet className="h-4 w-4" /> Pay
                </Button>
              )}
            </>
          )
        }
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile icon={<Wallet className="h-5 w-5" />} accent="violet" label="Payable (Cr)" value={formatINR(s.outstanding)} sub={`${s.openBills} open bill(s) · ledger ${formatINR(data.closingBalance)}`} />
        <KpiTile icon={<ShieldAlert className="h-5 w-5" />} accent="rose" label="Overdue" value={formatINR(s.overdue)} sub={s.oldestOverdueDays ? `oldest ${s.oldestOverdueDays} days past due` : 'nothing past due'} />
        <KpiTile icon={<CalendarClock className="h-5 w-5" />} accent="amber" label="Terms" value={`${s.paymentTermsDays} days`} sub={s.nextDue ? `next due ${formatDate(s.nextDue)}` : 'no bill coming due'} />
        <KpiTile icon={<ClipboardList className="h-5 w-5" />} label="Open purchase orders" value={s.openPos} sub={`GSTIN ${s.gstin}`} onClick={() => navigate('/purchase/orders')} />
      </div>

      <section className="card p-5">
        <SectionTitle action={<span className="text-xs text-slate-500">By days past each bill's due date (bill date + {s.paymentTermsDays} days)</span>}>Payables ageing</SectionTitle>
        {total > 0 && (
          <div className="mb-3 flex h-3 gap-0.5 overflow-hidden rounded-full">
            {data.buckets
              .filter((b) => b.amount > 0)
              .map((b) => (
                <div key={b.key} className={BUCKET_STYLE[b.key].bar} style={{ width: `${(b.amount / total) * 100}%` }} title={`${b.label}: ${formatINR(b.amount)}`} />
              ))}
          </div>
        )}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {data.buckets.map((b) => (
            <div key={b.key} className="rounded-xl border border-slate-200 px-3 py-2">
              <span className="flex items-center gap-1.5 text-xs text-slate-500">
                <span className={cx('h-2 w-2 rounded-full', BUCKET_STYLE[b.key].bar)} />
                {b.key === 'CURRENT' ? AGE_BUCKETS[0].label : `${b.label} past due`}
              </span>
              <span className="block text-sm font-semibold tabular-nums">{formatINR(b.amount)}</span>
            </div>
          ))}
        </div>
      </section>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <section className="card p-5">
          <SectionTitle>Open bills</SectionTitle>
          {data.openBills.length === 0 ? (
            <p className="text-sm text-slate-500">Nothing to pay — the account is clear.</p>
          ) : (
            <table className="w-full text-sm tabular-nums">
              <thead className="text-left text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="py-2">Bill</th>
                  <th>Due</th>
                  <th className="text-right">Pending</th>
                </tr>
              </thead>
              <tbody>
                {data.openBills.map((b) => (
                  <tr key={b.id} className="border-t border-slate-100 align-top">
                    <td className="py-2">
                      {b.status === 'OPENING' ? (
                        <span className="font-mono text-xs font-semibold">{b.billRef}</span>
                      ) : (
                        <Link to={`/purchase/bills?bill=${b.id}`} className="font-mono text-xs font-semibold text-brand-700 hover:underline">
                          {b.billRef}
                        </Link>
                      )}
                      <div className="flex items-center gap-1 text-xs text-slate-500">
                        {b.supplierBillNo} {b.status !== 'MATCHED' && <BillStatusBadge status={b.status} />}
                      </div>
                    </td>
                    <td className={cx(b.overdueDays > 0 && 'text-rose-700')}>
                      {formatDate(b.dueDate)}
                      {b.overdueDays > 0 && <div className="text-xs">{b.overdueDays} days late</div>}
                    </td>
                    <td className="text-right font-semibold">{formatINR(b.pending)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className="card p-5">
          <SectionTitle
            action={
              data.entries.length > 25 && (
                <button type="button" className="text-xs font-semibold text-brand-700" onClick={() => setShowAll(!showAll)}>
                  {showAll ? 'Show the last 25' : `Show all ${data.entries.length}`}
                </button>
              )
            }
          >
            Ledger
          </SectionTitle>
          <table className="w-full text-sm tabular-nums">
            <thead className="text-left text-[11px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="py-2">Date</th>
                <th>Entry</th>
                <th className="text-right">Bill (Cr)</th>
                <th className="text-right">Paid (Dr)</th>
                <th className="text-right">Balance</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id} className="border-t border-slate-100 align-top">
                  <td className="whitespace-nowrap py-2 text-xs text-slate-500">{formatDate(e.date)}</td>
                  <td className="py-2">
                    <Link
                      to={e.kind === 'PAYMENT' ? `/purchase/payments?pay=${e.paymentId}` : e.kind === 'BILL' ? `/purchase/bills?bill=${e.billId}` : '#'}
                      className={cx('font-mono text-xs font-semibold', e.kind === 'OPENING' ? 'pointer-events-none text-slate-700' : 'text-brand-700 hover:underline')}
                    >
                      {e.ref}
                    </Link>
                    {e.kind === 'PAYMENT' && <Badge tone="emerald" className="ml-1">Paid</Badge>}
                    <div className="text-xs text-slate-500">{e.detail}</div>
                  </td>
                  <td className="py-2 text-right">{e.credit ? formatINR(e.credit) : ''}</td>
                  <td className="py-2 text-right text-emerald-700">{e.debit ? formatINR(e.debit) : ''}</td>
                  <td className="py-2 text-right font-semibold">{formatINR(e.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-right text-xs text-slate-500">Closing balance {formatINR(data.closingBalance)} = open bills</p>
        </section>
      </div>
      <PayModal open={paying} onClose={() => setPaying(false)} supplierId={s.id} />
      <SupplierForm open={editing} onClose={() => setEditing(false)} supplier={s} />
    </div>
  );
}
