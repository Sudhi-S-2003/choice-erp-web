// Live multi-godown stock ledger: physical / reserved / quarantined / available per batch.
import { useState } from 'react';
import { PageHeader, cx } from '../../components/ui';
import { MobileHeader, MobileSheet } from '../../layouts/Layouts';
import { useGodowns, useStock } from '../../hooks/useApi';
import { round3 } from '../../lib/calc';
import { formatQty } from '../../lib/format';
import { shortGodown } from '../../lib/godown';
import { ExpiryBadge } from './PickVerify';

export default function StockView({ desktop }: { desktop?: boolean }) {
  const { data: items = [] } = useStock();
  const { data: godowns = [] } = useGodowns();
  const [q, setQ] = useState('');
  const shown = items.filter((i) => `${i.sku} ${i.name}`.toLowerCase().includes(q.toLowerCase()));

  const body = (
    <>
      <input className="input-lg mb-3" placeholder="Filter by SKU or name…" value={q} onChange={(e) => setQ(e.target.value)} />
      <ul className={cx('gap-3', desktop ? 'grid xl:grid-cols-2' : 'space-y-3')}>
        {shown.map((i) => (
          <li key={i.id} className="card p-4">
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-semibold">{i.name}</span>
              <span className="font-mono text-xs text-slate-400">
                {i.sku} · {i.primaryUom}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-xs tabular-nums">
                <thead className="text-left text-slate-500">
                  <tr>
                    <th className="py-1">Godown / Batch</th>
                    <th className="text-right">Physical</th>
                    <th className="text-right">Reserved</th>
                    <th className="text-right">Quarantined</th>
                    <th className="text-right">Available</th>
                  </tr>
                </thead>
                <tbody>
                  {i.batches.map((b) => {
                    const avail = round3(b.qtyPhysical - b.qtyReservedInProgress - b.qtyQuarantinedDamaged);
                    return (
                      <tr key={b.id} className="border-t border-slate-100">
                        <td className="py-1.5">
                          <span className="font-semibold">{shortGodown(godowns.find((g) => g.id === b.godownId)?.name ?? '')}</span> · {b.batchNumber} <ExpiryBadge iso={b.expiryDate} />
                        </td>
                        <td className="text-right">{formatQty(b.qtyPhysical, i.uomPrecision)}</td>
                        <td className={cx('text-right', b.qtyReservedInProgress > 0 && 'font-semibold text-blue-700')}>{formatQty(b.qtyReservedInProgress, i.uomPrecision)}</td>
                        <td className={cx('text-right', b.qtyQuarantinedDamaged > 0 && 'font-semibold text-rose-700')}>{formatQty(b.qtyQuarantinedDamaged, i.uomPrecision)}</td>
                        <td className={cx('text-right font-bold', avail <= 0 ? 'text-rose-600' : 'text-emerald-700')}>{formatQty(avail, i.uomPrecision)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </li>
        ))}
      </ul>
    </>
  );

  return desktop ? (
    <div>
      <PageHeader eyebrow="Supervisor" title="Stock ledger" subtitle="Available = Physical − Reserved − Quarantined, per batch and godown." />
      {body}
    </div>
  ) : (
    <>
      <MobileHeader subtitle="Godown · live ledger" title="Stock" />
      <MobileSheet wide>
        <div className="mb-3 rounded-2xl bg-white px-4 py-2.5 text-xs text-slate-600 shadow-card">Available = Physical − Reserved − Quarantined</div>
        {body}
      </MobileSheet>
    </>
  );
}
