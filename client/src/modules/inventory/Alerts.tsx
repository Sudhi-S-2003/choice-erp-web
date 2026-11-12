// Godown alerts (phone): batches near or past expiry and items at or below their reorder level.
// Same rules as the MD dashboard (services/alerts.ts reuses them). Tapping a batch opens the damage
// logger pre-filled with that batch and the EXPIRED category.
import { BellRing, CalendarX2, ChevronRight, PackageMinus, TrendingDown, Truck } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Badge, EmptyState, Segmented, cx } from '../../components/ui';
import { useGodowns, useInventoryAlerts } from '../../hooks/useApi';
import { formatDate, formatINR, formatQty } from '../../lib/format';
import { shortGodown } from '../../lib/godown';
import type { ExpiryAlert } from '../../services/alerts';
import { MobileHeader, MobileSheet } from '../../layouts/Layouts';

function daysText(a: Pick<ExpiryAlert, 'daysLeft' | 'expired'>) {
  const d = Math.abs(a.daysLeft);
  const days = `${d} day${d === 1 ? '' : 's'}`;
  if (a.expired) return d === 0 ? 'Expired today' : `Expired ${days} ago`;
  return d === 0 ? 'Expires today' : `${days} left`;
}

export default function Alerts() {
  const { data } = useInventoryAlerts();
  const { data: godowns = [] } = useGodowns();
  const navigate = useNavigate();
  const [godown, setGodown] = useState<string>('ALL');
  if (!data) return null;

  const expiring = data.expiring.filter((a) => godown === 'ALL' || a.godownId === godown);
  const lowStock = data.lowStock.filter((l) => godown === 'ALL' || l.byGodown.some((g) => g.godownId === godown));
  const expired = expiring.filter((a) => a.expired).length;

  const quarantine = (a: ExpiryAlert) => {
    const q = new URLSearchParams({ batch: a.batchId, category: 'EXPIRED' });
    if (a.expired && a.available > 0) q.set('qty', String(a.available));
    navigate(`/inventory/damaged?${q}`);
  };

  return (
    <>
      <MobileHeader
        subtitle="Godown · alerts"
        title="Stock alerts"
        right={
          <div className="rounded-2xl bg-white/15 px-3 py-2 text-right backdrop-blur">
            <div className="font-display text-2xl font-semibold leading-none">{data.count}</div>
            <div className="text-[11px] uppercase tracking-wider text-white/70">open</div>
          </div>
        }
      />
      <MobileSheet wide>
        <div className="mb-3 flex justify-center rounded-2xl bg-white p-2 shadow-card">
          <Segmented<string>
            size="lg"
            value={godown}
            onChange={setGodown}
            options={[{ value: 'ALL', label: 'Both godowns' }, ...godowns.map((g) => ({ value: g.id, label: shortGodown(g.name) }))]}
          />
        </div>

        {data.count === 0 ? (
          <EmptyState icon={<BellRing className="h-7 w-7" />} title="No alerts" hint="Nothing is below its reorder level and no batch is close to expiry." />
        ) : (
          <div className="space-y-5">
            <section>
              <h2 className="mb-2 flex items-center gap-2 px-1 text-sm font-semibold text-slate-900">
                <CalendarX2 className="h-4 w-4 text-rose-500" /> Expiring within {data.nearExpiryDays} days
                <span className="text-slate-400">· {expiring.length}</span>
                {expired > 0 && <Badge tone="rose">{expired} expired</Badge>}
              </h2>
              {expiring.length === 0 ? (
                <p className="card px-4 py-3 text-sm text-slate-500">No batch in this godown expires within {data.nearExpiryDays} days.</p>
              ) : (
                <ul className="space-y-3">
                  {expiring.map((a) => (
                    <li key={a.batchId}>
                      <button
                        type="button"
                        onClick={() => quarantine(a)}
                        className={cx('card tint-alert relative flex min-h-[96px] w-full items-center gap-3 overflow-hidden p-4 text-left transition active:scale-[0.99]', a.expired && 'ring-1 ring-rose-200')}
                      >
                        <span className={cx('absolute inset-y-0 left-0 w-1', a.expired ? 'bg-rose-500' : 'bg-amber-400')} />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge tone={a.expired ? 'rose' : 'amber'}>{daysText(a)}</Badge>
                            <span className="font-mono text-xs font-semibold text-slate-500">{a.batchNumber}</span>
                            <span className="text-xs font-medium text-slate-500">{shortGodown(a.godown)}</span>
                          </div>
                          <div className="mt-1 text-base font-semibold leading-snug text-slate-900">{a.name}</div>
                          <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
                            Exp {formatDate(a.expiryDate)} · on shelf <b className="text-slate-800">{formatQty(a.onShelf, a.precision)} {a.uom}</b>
                            {a.reserved > 0 && <> · {formatQty(a.reserved, a.precision)} reserved</>} · {formatINR(a.valueAtCost)} at cost
                          </div>
                          {a.reserved > 0 && <div className="mt-1 text-xs font-medium text-amber-700">Reserved for orders: tell billing before you pick from this batch.</div>}
                        </div>
                        <span className="flex shrink-0 flex-col items-center gap-0.5 text-[11px] font-semibold text-rose-600">
                          <PackageMinus className="h-6 w-6" />
                          Quarantine
                        </span>
                        <ChevronRight className="h-5 w-5 shrink-0 text-slate-300" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section>
              <h2 className="mb-2 flex items-center gap-2 px-1 text-sm font-semibold text-slate-900">
                <TrendingDown className="h-4 w-4 text-amber-500" /> At or below reorder level
                <span className="text-slate-400">· {lowStock.length}</span>
              </h2>
              {lowStock.length === 0 ? (
                <p className="card px-4 py-3 text-sm text-slate-500">Every item is above its reorder level.</p>
              ) : (
                <ul className="space-y-3">
                  {lowStock.map((l) => {
                    const pct = Math.min(100, (l.available / (l.reorderLevel || 1)) * 100);
                    return (
                      <li key={l.itemId} className="card tint-alert p-4">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-base font-semibold leading-snug text-slate-900">{l.name}</div>
                            <div className="font-mono text-xs text-slate-400">{l.sku}</div>
                          </div>
                          <Badge tone={l.available <= 0 ? 'rose' : 'amber'}>{l.shortfall > 0 ? `Short ${formatQty(l.shortfall, l.precision)} ${l.uom}` : 'At reorder level'}</Badge>
                        </div>
                        <div className="mt-3 flex items-baseline justify-between text-sm tabular-nums">
                          <span className="text-slate-500">Available, both godowns</span>
                          <span>
                            <b className="text-lg text-slate-900">{formatQty(l.available, l.precision)}</b> <span className="text-slate-500">/ {formatQty(l.reorderLevel, l.precision)} {l.uom}</span>
                          </span>
                        </div>
                        <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-slate-100">
                          <div className={cx('h-full rounded-full', l.available <= 0 ? 'bg-rose-500' : 'bg-amber-400')} style={{ width: `${pct}%` }} />
                        </div>
                        <div className="mt-3 grid grid-cols-2 gap-2">
                          {l.byGodown.map((g) => (
                            <div
                              key={g.godownId}
                              className={cx('rounded-xl px-3 py-2 ring-1 ring-inset', godown === g.godownId ? 'bg-brand-50 ring-brand-200' : 'bg-slate-50 ring-slate-200')}
                            >
                              <div className="text-xs text-slate-500">{shortGodown(g.godown)}</div>
                              <div className={cx('text-base font-semibold tabular-nums', g.available <= 0 ? 'text-rose-600' : 'text-slate-900')}>
                                {formatQty(g.available, l.precision)} {l.uom}
                              </div>
                            </div>
                          ))}
                        </div>
                        {l.onOrder > 0 && (
                          <p className="mt-2 flex items-center gap-1.5 text-sm font-medium text-sky-800">
                            <Truck className="h-4 w-4" /> On order: {formatQty(l.onOrder, l.precision)} {l.uom} pending on sent purchase orders
                          </p>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              <p className="mt-2 px-1 text-xs text-slate-500">Reorder levels count stock still free to sell: physical − reserved − quarantined, across both godowns.</p>
            </section>
          </div>
        )}
      </MobileSheet>
    </>
  );
}
