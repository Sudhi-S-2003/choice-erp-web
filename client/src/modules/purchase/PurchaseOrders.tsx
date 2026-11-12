// E: purchase orders — low stock to reorder (grouped by the supplier each item was last bought from),
// then the list (open / received / all) with a link to raise a new one.
import { ChevronRight, ClipboardList, FilePlus2, PackagePlus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, EmptyState, PageHeader, Segmented, cx } from '../../components/ui';
import { DEMO_ACCESS } from '../../data/demoAccess';
import { useActor } from '../../hooks/useActor';
import { usePurchaseOrders, useReorderList } from '../../hooks/useApi';
import { formatDate, formatINR, formatQty } from '../../lib/format';
import { shortGodown } from '../../lib/godown';
import type { ReorderSuggestion } from '../../services/reorder';
import type { PoStatus } from '../../types';
import { PoStatusBadge } from './shared';

type Filter = 'OPEN' | 'APPROVAL' | 'DONE' | 'ALL';
const FILTER: Record<Filter, PoStatus[] | null> = {
  OPEN: ['DRAFT', 'AWAITING_APPROVAL', 'APPROVED', 'SENT', 'PARTLY_RECEIVED'],
  APPROVAL: ['AWAITING_APPROVAL'],
  DONE: ['RECEIVED', 'CLOSED', 'CANCELLED'],
  ALL: null,
};

export default function PurchaseOrders() {
  const { data: pos = [] } = usePurchaseOrders();
  const navigate = useNavigate();
  const actor = useActor();
  const [filter, setFilter] = useState<Filter>('OPEN');
  const shown = pos.filter((p) => !FILTER[filter] || FILTER[filter]!.includes(p.status));
  const count = (f: Filter) => pos.filter((p) => !FILTER[f] || FILTER[f]!.includes(p.status)).length;

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Purchase"
        title="Purchase orders"
        subtitle="Raise a PO, get it approved when it is above the limit, mark it sent and receive against it."
        actions={
          actor.heldCan(DEMO_ACCESS.poWork) && (
            <Button offline="ok" onClick={() => navigate('/purchase/orders/new')}>
              <FilePlus2 className="h-4 w-4" /> New purchase order
            </Button>
          )
        }
      />
      <ReorderPanel canRaise={actor.heldCan(DEMO_ACCESS.poWork)} />
      <Segmented<Filter>
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'OPEN', label: `Open · ${count('OPEN')}` },
          { value: 'APPROVAL', label: `Awaiting approval · ${count('APPROVAL')}` },
          { value: 'DONE', label: `Received / closed · ${count('DONE')}` },
          { value: 'ALL', label: `All · ${count('ALL')}` },
        ]}
      />
      {shown.length === 0 ? (
        <EmptyState icon={<ClipboardList className="h-7 w-7" />} title="No purchase orders here" hint="Raise a new purchase order, or pick another filter." />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="table-head tint-order">
              <tr>
                <th className="px-4 py-3">PO</th>
                <th className="px-3 py-3">Supplier</th>
                <th className="px-3 py-3">Godown</th>
                <th className="px-3 py-3">Expected</th>
                <th className="px-3 py-3 text-right">Total</th>
                <th className="px-3 py-3 text-right">Pending qty</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-2 py-3" />
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => (
                <tr key={p.id} onClick={() => navigate(`/purchase/orders/${p.id}`)} className="cursor-pointer border-t border-slate-100 hover:bg-brand-50/40">
                  <td className="px-4 py-3">
                    <div className="font-mono text-[13px] font-semibold text-slate-900">{p.poNo}</div>
                    <div className="text-xs text-slate-500">{formatDate(p.createdAt)}</div>
                  </td>
                  <td className="px-3 py-3">
                    <div className="font-medium text-slate-900">{p.supplier.name}</div>
                    <div className="text-xs text-slate-500">{p.lines.length} line(s)</div>
                  </td>
                  <td className="px-3 py-3 text-slate-600">{shortGodown(p.godown.name)}</td>
                  <td className="px-3 py-3 text-slate-600">{formatDate(p.expectedDate)}</td>
                  <td className="px-3 py-3 text-right font-semibold tabular-nums">{formatINR(p.grandTotal)}</td>
                  <td className={cx('px-3 py-3 text-right tabular-nums', p.pendingQty > 0 ? 'text-slate-900' : 'text-slate-300')}>{p.pendingQty > 0 ? p.pendingQty.toLocaleString('en-IN') : '—'}</td>
                  <td className="px-3 py-3">
                    <PoStatusBadge status={p.status} />
                  </td>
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

/** Low-stock items grouped by the supplier they were last bought from; one PO per supplier, pre-filled. */
function ReorderPanel({ canRaise }: { canRaise: boolean }) {
  const { data: list = [] } = useReorderList();
  const navigate = useNavigate();
  if (list.length === 0) return null;
  const groups = new Map<string, { supplierId: string; supplierName: string; items: ReorderSuggestion[] }>();
  for (const r of list) {
    const key = r.supplierId ?? '';
    if (!groups.has(key)) groups.set(key, { supplierId: key, supplierName: r.supplierName ?? 'Not bought before', items: [] });
    groups.get(key)!.items.push(r);
  }
  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <h2 className="font-semibold text-slate-900">Low stock to reorder · {list.length}</h2>
        <span className="text-xs text-slate-500">Suggested: enough to reach twice the reorder level, after what is available and on order. Change it on the PO.</span>
      </div>
      <div className="divide-y divide-slate-100">
        {[...groups.values()].map((g) => {
          const toOrder = g.items.filter((r) => r.suggestedQty > 0);
          const raise = () => navigate(`/purchase/orders/new?items=${toOrder.map((r) => r.itemId).join(',')}${g.supplierId ? `&supplier=${g.supplierId}` : ''}`);
          return (
            <div key={g.supplierId || 'none'} className="px-4 py-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium text-slate-900">{g.supplierName}</span>
                {canRaise && toOrder.length > 0 && (
                  <Button size="sm" variant="secondary" onClick={raise}>
                    <PackagePlus className="h-4 w-4" /> Raise PO · {toOrder.length} item(s)
                  </Button>
                )}
              </div>
              <table className="w-full text-sm tabular-nums">
                <thead className="text-xs text-slate-500">
                  <tr>
                    <th className="py-1 text-left font-medium">Item</th>
                    <th className="px-2 py-1 text-right font-medium">Available / reorder at</th>
                    <th className="px-2 py-1 text-right font-medium">On order</th>
                    <th className="py-1 text-right font-medium">Suggested</th>
                  </tr>
                </thead>
                <tbody>
                  {g.items.map((r) => (
                    <tr key={r.itemId} className="border-t border-slate-50">
                      <td className="py-1.5">
                        <span className="font-mono text-xs text-slate-400">{r.sku}</span> {r.name}
                      </td>
                      <td className="px-2 py-1.5 text-right">
                        <b className="text-rose-700">{formatQty(r.available, r.precision)}</b> / {formatQty(r.reorderLevel, r.precision)} {r.uom}
                      </td>
                      <td className="px-2 py-1.5 text-right text-sky-700">{r.onOrder > 0 ? formatQty(r.onOrder, r.precision) : '—'}</td>
                      <td className="py-1.5 text-right font-semibold">
                        {r.suggestedQty > 0 ? `${formatQty(r.suggestedQty, r.precision)} ${r.uom} at ${formatINR(r.rate)}` : <span className="font-normal text-slate-400">covered by open POs</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })}
      </div>
    </section>
  );
}
