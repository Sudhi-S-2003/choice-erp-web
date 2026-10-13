// Customers & dues (blueprint Module H / K): bill-wise outstanding with ageing, the way Tally's
// "Bill-wise Details" groups it. Accepts ?bucket=D30_PLUS and ?overdue=1 drill-downs.
import { BookUser, ChevronRight, X } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Badge, CreditStageBadge, EmptyState, PageHeader, cx } from '../../components/ui';
import { useReceivables } from '../../hooks/useApi';
import { round2 } from '../../lib/calc';
import { formatDate, formatINR } from '../../lib/format';
import { AGE_BUCKETS, type AgeBucket } from '../../services/collections';
import type { CustomerType } from '../../types';

export const CUSTOMER_TYPE_LABEL: Record<CustomerType, string> = { HORECA: 'HoReCa', SUPERMARKET: 'Supermarket', RETAIL: 'Retail', WALKIN: 'Walk-in' };

/** Ordinal one-hue ramp for days past due (light → dark as debt ages); text stays in ink. */
export const BUCKET_STYLE: Record<AgeBucket, { bar: string; text: string }> = {
  CURRENT: { bar: 'bg-slate-300', text: 'text-slate-600' },
  D0_7: { bar: 'bg-rose-300', text: 'text-rose-700' },
  D8_15: { bar: 'bg-rose-400', text: 'text-rose-700' },
  D16_30: { bar: 'bg-rose-600', text: 'text-rose-700' },
  D30_PLUS: { bar: 'bg-rose-800', text: 'text-rose-800' },
};

export default function Customers() {
  const { data: rows = [] } = useReceivables();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const bucket = params.get('bucket') as AgeBucket | null;
  const overdueOnly = params.get('overdue') === '1';
  const shown = rows.filter((r) => (!bucket || r.buckets.find((b) => b.key === bucket)!.amount > 0) && (!overdueOnly || r.overdueAmount > 0));
  const totals = AGE_BUCKETS.map((b) => ({ ...b, amount: round2(rows.reduce((s, r) => s + r.buckets.find((x) => x.key === b.key)!.amount, 0)) }));
  const grand = round2(totals.reduce((s, t) => s + t.amount, 0));

  return (
    <div>
      <PageHeader eyebrow="Collections" title="Customers & dues" subtitle="Bill-wise outstanding by age, past the due date. Open a customer for the ledger and to record a payment against old bills." />

      <section className="card mb-5 p-5">
        <div className="mb-3 flex items-baseline justify-between">
          <span className="text-sm font-semibold text-slate-900">Receivables ageing</span>
          <span className="text-lg font-semibold tabular-nums">{formatINR(grand)}</span>
        </div>
        <div className="flex h-3 gap-0.5 overflow-hidden rounded-full">
          {totals
            .filter((t) => t.amount > 0)
            .map((t) => (
              <div key={t.key} className={BUCKET_STYLE[t.key].bar} style={{ width: `${(t.amount / grand) * 100}%` }} title={`${t.label}: ${formatINR(t.amount)}`} />
            ))}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
          {totals.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setParams(bucket === t.key ? {} : { bucket: t.key })}
              className={cx('rounded-xl border px-3 py-2 text-left transition hover:border-brand-200', bucket === t.key ? 'border-brand-400 bg-brand-50/60' : 'border-slate-200')}
            >
              <span className="flex items-center gap-1.5 text-xs text-slate-500">
                <span className={cx('h-2 w-2 rounded-full', BUCKET_STYLE[t.key].bar)} />
                {t.key === 'CURRENT' ? t.label : `${t.label} past due`}
              </span>
              <span className="block text-sm font-semibold tabular-nums text-slate-900">{formatINR(t.amount)}</span>
            </button>
          ))}
        </div>
      </section>

      {(bucket || overdueOnly) && (
        <div className="mb-3 flex items-center gap-2 text-sm">
          <span className="text-slate-500">Showing customers with</span>
          <Badge tone="indigo">{bucket ? `${AGE_BUCKETS.find((b) => b.key === bucket)!.label}${bucket === 'CURRENT' ? '' : ' past due'}` : 'overdue bills'}</Badge>
          <button type="button" onClick={() => setParams({})} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700">
            <X className="h-3.5 w-3.5" /> Clear filter
          </button>
        </div>
      )}

      {shown.length === 0 ? (
        <EmptyState icon={<BookUser className="h-7 w-7" />} title="No customers match" hint="Clear the filter to see every account." />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[1040px] text-sm">
            <thead className="table-head">
              <tr>
                <th className="px-4 py-3">Customer</th>
                <th className="px-3 py-3">Standing</th>
                <th className="px-3 py-3 text-right">Outstanding / limit</th>
                {AGE_BUCKETS.map((b) => (
                  <th key={b.key} className="whitespace-nowrap px-3 py-3 text-right">
                    {b.key === 'CURRENT' ? 'Not due' : b.label.replace(' days', ' d')}
                  </th>
                ))}
                <th className="px-3 py-3">Last payment</th>
                <th className="px-2 py-3" />
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.customer.id} onClick={() => navigate(`/billing/customers/${r.customer.id}`)} className="cursor-pointer border-t border-slate-100 hover:bg-brand-50/40">
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{r.customer.name}</div>
                    <div className="text-xs text-slate-500">
                      {r.customer.code} · {CUSTOMER_TYPE_LABEL[r.customer.customerType]} · {r.customer.creditDays} days
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <CreditStageBadge stage={r.customer.standing.stage} />
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums">
                    <div className="font-semibold">{formatINR(r.customer.currentOutstanding)}</div>
                    <div className="text-xs text-slate-400">{r.customer.creditLimit > 0 ? `of ${formatINR(r.customer.creditLimit)}` : 'cash only'}</div>
                  </td>
                  {r.buckets.map((b) => (
                    <td key={b.key} className={cx('px-3 py-3 text-right tabular-nums', b.amount > 0 ? cx('text-slate-900', b.key === 'D30_PLUS' ? 'font-bold' : 'font-medium') : 'text-slate-300')}>
                      {b.amount > 0 ? formatINR(b.amount) : '—'}
                    </td>
                  ))}
                  <td className="px-3 py-3 text-xs text-slate-500">{r.lastReceiptAt ? formatDate(r.lastReceiptAt) : '—'}</td>
                  <td className="px-2 py-3 text-slate-300">
                    <ChevronRight className="h-4 w-4" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
