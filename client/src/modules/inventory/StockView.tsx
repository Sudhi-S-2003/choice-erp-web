// Live multi-godown stock ledger: physical / reserved / quarantined / available per batch.
// The desktop view also takes dashboard drill-downs: ?godown=, ?filter=low, ?view=damage&from=.
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { shortName } from '../../components/RoleSwitcherBar';
import { Badge, PageHeader, Segmented, cx } from '../../components/ui';
import { MobileHeader, MobileSheet } from '../../layouts/Layouts';
import { useDamageLogs, useGodowns, useStock } from '../../hooks/useApi';
import { round2, round3 } from '../../lib/calc';
import { formatDateTime, formatINR, formatQty, localDay } from '../../lib/format';
import { shortGodown } from '../../lib/godown';
import { DAMAGE_CATEGORIES } from './DamageLogger';
import { ExpiryBadge } from './PickVerify';

type View = 'ALL' | 'LOW' | 'DAMAGE';

/** Damage written off, valued at the estimated purchase cost (supervisor / MD view). */
function DamageTable({ from }: { from: string | null }) {
  const { data: logs = [] } = useDamageLogs();
  const shown = logs.filter((l) => !from || localDay(l.loggedAt) >= from);
  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-[900px] text-sm">
        <thead className="table-head">
          <tr>
            <th className="px-4 py-3">Logged</th>
            <th className="px-3 py-3">Item · batch</th>
            <th className="px-3 py-3">Category</th>
            <th className="px-3 py-3 text-right">Qty</th>
            <th className="px-3 py-3 text-right">Value (est.)</th>
            <th className="px-4 py-3">By · remarks</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((l) => (
            <tr key={l.id} className="border-t border-slate-100">
              <td className="px-4 py-2.5 text-xs text-slate-500">{formatDateTime(l.loggedAt)}</td>
              <td className="px-3 py-2.5">
                <div className="font-medium">{l.item.name}</div>
                <div className="text-xs text-slate-500">
                  {shortGodown(l.godown.name)} · {l.batch.batchNumber}
                </div>
              </td>
              <td className="px-3 py-2.5">
                <Badge tone="rose">{DAMAGE_CATEGORIES.find((c) => c.value === l.category)?.label}</Badge>
              </td>
              <td className="px-3 py-2.5 text-right tabular-nums">
                {formatQty(l.quantity, l.item.uomPrecision)} {l.item.primaryUom}
              </td>
              <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{formatINR(round2(l.quantity * l.item.lastPurchaseRate))}</td>
              <td className="px-4 py-2.5 text-xs text-slate-500">
                {l.user ? shortName(l.user.fullName) : '—'}
                {l.remarks && <div className="italic">“{l.remarks}”</div>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {shown.length === 0 && <p className="p-4 text-sm text-slate-400">Nothing written off in this period.</p>}
    </div>
  );
}

export default function StockView({ desktop }: { desktop?: boolean }) {
  const { data: items = [] } = useStock();
  const { data: godowns = [] } = useGodowns();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const godown = desktop ? params.get('godown') : null;
  const view: View = !desktop ? 'ALL' : params.get('view') === 'damage' ? 'DAMAGE' : params.get('filter') === 'low' ? 'LOW' : 'ALL';
  const shown = items
    .filter((i) => `${i.sku} ${i.name}`.toLowerCase().includes(q.toLowerCase()))
    .filter((i) => view !== 'LOW' || i.totalAvailable <= i.reorderLevel)
    .filter((i) => !godown || i.batches.some((b) => b.godownId === godown));

  const body = (
    <>
      <input className="input-lg mb-3" placeholder="Filter by SKU or name…" value={q} onChange={(e) => setQ(e.target.value)} />
      <ul className={cx('gap-3', desktop ? 'grid xl:grid-cols-2' : 'space-y-3')}>
        {shown.map((i) => (
          <li key={i.id} className="card p-4">
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-semibold">
                {i.name} {desktop && i.totalAvailable <= i.reorderLevel && <Badge tone="rose">Low stock</Badge>}
              </span>
              <span className="font-mono text-xs text-slate-400">
                {i.sku} · {i.primaryUom}
              </span>
            </div>
            {desktop && (
              <div className="mb-2 text-xs text-slate-500">
                Available {formatQty(i.totalAvailable, i.uomPrecision)} · reorder at {formatQty(i.reorderLevel, i.uomPrecision)} · cost {formatINR(i.lastPurchaseRate)} (estimate)
              </div>
            )}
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
                  {i.batches.filter((b) => !godown || b.godownId === godown).map((b) => {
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

  const setView = (v: View) => setParams(v === 'ALL' ? (godown ? { godown } : {}) : v === 'LOW' ? { filter: 'low' } : { view: 'damage' });

  return desktop ? (
    <div>
      <PageHeader
        eyebrow="Supervisor"
        title="Stock ledger"
        subtitle="Available = Physical − Reserved − Quarantined, per batch and godown."
        actions={
          <Segmented<View>
            value={view}
            onChange={setView}
            options={[
              { value: 'ALL', label: 'All items' },
              { value: 'LOW', label: 'Low stock' },
              { value: 'DAMAGE', label: 'Damage written off' },
            ]}
          />
        }
      />
      {godown && view === 'ALL' && (
        <div className="mb-3 flex items-center gap-2 text-sm">
          <Badge tone="indigo">{godowns.find((g) => g.id === godown)?.name}</Badge>
          <button type="button" className="text-xs font-semibold text-brand-700" onClick={() => setParams({})}>
            Show both godowns
          </button>
        </div>
      )}
      {view === 'DAMAGE' ? <DamageTable from={params.get('from')} /> : body}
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
