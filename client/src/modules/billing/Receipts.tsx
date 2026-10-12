// Receipts: auto-generated for every non-credit settlement (blueprint Module D).
import { ReceiptText } from 'lucide-react';
import { useState } from 'react';
import { shortName } from '../../components/RoleSwitcherBar';
import { Badge, EmptyState, KpiTile, PageHeader } from '../../components/ui';
import { useReceipts } from '../../hooks/useApi';
import { round2 } from '../../lib/calc';
import { formatDateTime, formatINR } from '../../lib/format';
import { api } from '../../services/api';
import type { OrderView } from '../../services/views';
import type { TenderMode } from '../../types';
import { InvoiceModal, tenderLabel } from './shared';

export default function Receipts() {
  const { data: receipts = [] } = useReceipts();
  const [order, setOrder] = useState<OrderView | null>(null);
  const totals = receipts.reduce(
    (acc, r) => {
      for (const c of r.components) acc[c.mode] = round2((acc[c.mode] ?? 0) + c.amount);
      return acc;
    },
    {} as Partial<Record<TenderMode, number>>,
  );
  const grand = round2(receipts.reduce((s, r) => s + r.total, 0));

  return (
    <div>
      <PageHeader eyebrow="Billing" title="Receipts" subtitle="Created automatically for every cash, UPI, card, bank or cheque settlement — at the counter or by the driver." />
      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile icon={<ReceiptText className="h-5 w-5" />} label="Receipts" value={receipts.length} sub={`${formatINR(grand)} collected`} />
        {(['CASH', 'UPI', 'CARD'] as TenderMode[]).map((m) => (
          <KpiTile key={m} icon={<span className="text-sm font-bold">{m[0]}</span>} accent={m === 'CASH' ? 'emerald' : m === 'UPI' ? 'violet' : 'teal'} label={tenderLabel(m)} value={formatINR(totals[m] ?? 0)} />
        ))}
      </div>
      {receipts.length === 0 ? (
        <EmptyState icon={<ReceiptText className="h-7 w-7" />} title="No receipts yet" hint="Complete a counter sale or a cash-on-delivery stop and the receipt appears here instantly." />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="table-head">
              <tr>
                <th className="px-4 py-3">Receipt</th>
                <th className="px-3 py-3">Invoice</th>
                <th className="px-3 py-3">Customer</th>
                <th className="px-3 py-3">Modes</th>
                <th className="px-3 py-3 text-right">Amount</th>
                <th className="px-4 py-3">By</th>
              </tr>
            </thead>
            <tbody>
              {receipts.map((r) => (
                <tr key={r.id} className="cursor-pointer border-t border-slate-100 hover:bg-brand-50/40" onClick={async () => setOrder(await api.order(r.orderId))}>
                  <td className="px-4 py-3">
                    <div className="font-mono font-semibold">{r.receiptNo}</div>
                    <div className="text-xs text-slate-400">{formatDateTime(r.createdAt)}</div>
                  </td>
                  <td className="px-3 py-3 font-mono text-xs">{r.order.invoiceNo}</td>
                  <td className="px-3 py-3 font-medium">{r.customer.name}</td>
                  <td className="px-3 py-3">
                    <div className="flex flex-wrap gap-1">
                      {r.components.map((c, i) => (
                        <Badge key={i} tone={c.mode === 'CASH' ? 'emerald' : c.mode === 'UPI' ? 'violet' : 'blue'}>
                          {tenderLabel(c.mode)} {formatINR(c.amount)}
                        </Badge>
                      ))}
                    </div>
                  </td>
                  <td className="px-3 py-3 text-right font-semibold tabular-nums">{formatINR(r.total)}</td>
                  <td className="px-4 py-3 text-xs text-slate-500">
                    {r.user ? shortName(r.user.fullName) : '—'}
                    <div>{r.context === 'DELIVERY' ? 'on delivery' : 'at counter'}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <InvoiceModal order={order} onClose={() => setOrder(null)} />
    </div>
  );
}
