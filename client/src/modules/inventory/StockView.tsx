// Live multi-godown stock ledger: physical / reserved / quarantined / available per batch.
// The desktop view also takes dashboard drill-downs: ?godown=, ?filter=low, ?view=damage&from=.
// Each item opens its movement history (services/movements.ts): what changed its stock, when and by whom.
// A2: brand / category filters, dormant labels (the supervisor marks items dormant or active), and CTL's Tally
// names per godown (Main → X, World Market → WM-X).
import { History, Moon, Sun } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { shortName } from '../../components/RoleSwitcherBar';
import { DormantBadge, ItemFilters } from '../../components/ItemFilters';
import { Badge, Button, Modal, PageHeader, Segmented, cx } from '../../components/ui';
import { MobileHeader, MobileSheet } from '../../layouts/Layouts';
import { DEMO_ACCESS } from '../../data/demoAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useDamageLogs, useGodowns, useItemMovements, useStock } from '../../hooks/useApi';
import { round2, round3 } from '../../lib/calc';
import { formatDateTime, formatINR, formatQty, localDay } from '../../lib/format';
import { shortGodown } from '../../lib/godown';
import { api } from '../../services/api';
import { filterItems, type ItemFilter } from '../../services/itemMaster';
import { MOVEMENT_LABEL } from '../../services/movements';
import { tallyNameAt, WM_LINK_LABEL } from '../../services/worldMarket';
import { askNote } from '../../store/noteDialog';
import { toast } from '../../store/toast';
import { DAMAGE_CATEGORIES } from './DamageLogger';
import { ExpiryBadge } from './PickVerify';

type View = 'ALL' | 'LOW' | 'DAMAGE';

/** Damage logged, valued at the estimated purchase cost (supervisor / MD view). Real write-offs are A4's stock documents. */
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
      {shown.length === 0 && <p className="p-4 text-sm text-slate-400">Nothing logged in this period.</p>}
    </div>
  );
}

const SHOW_MAX = 150;

export default function StockView({ desktop }: { desktop?: boolean }) {
  const { data: items = [] } = useStock();
  const { data: godowns = [] } = useGodowns();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [historyFor, setHistoryFor] = useState<string | null>(null);
  const [filter, setFilter] = useState<ItemFilter>({});
  const navigate = useNavigate();
  const actor = useActor();
  const canRaisePo = actor.heldCan(DEMO_ACCESS.poWork);
  const supervisor = desktop && actor.can(DEMO_ACCESS.itemDormant);
  const hasWm = godowns.some((g) => g.tallyPosting === 'WM_ITEMS');
  const setDormant = useAction(async ({ id, dormant }: { id: string; dormant: boolean }) => {
    const item = items.find((i) => i.id === id)!;
    const reason = await askNote({ title: `Mark ${item.name} ${dormant ? 'dormant' : 'active'}?`, label: 'Reason', required: false, confirmLabel: dormant ? 'Mark dormant' : 'Mark active' });
    if (reason === null) return null;
    return api.setItemDormant(id, dormant, reason || undefined, actor.id);
  });
  const godown = desktop ? params.get('godown') : null;
  const view: View = !desktop ? 'ALL' : params.get('view') === 'damage' ? 'DAMAGE' : params.get('filter') === 'low' ? 'LOW' : 'ALL';
  const low = (i: (typeof items)[number]) => i.reorderLevel > 0 && i.totalAvailable <= i.reorderLevel;
  const matching = filterItems(items, filter)
    .filter((i) => `${i.sku} ${i.name} ${i.tallyName ?? ''} ${i.wmTallyName ?? ''}`.toLowerCase().includes(q.toLowerCase()))
    .filter((i) => view !== 'LOW' || low(i))
    .filter((i) => !godown || i.batches.some((b) => b.godownId === godown));
  // A1: real data has thousands of items — show the first ones and let the filter narrow the rest.
  const shown = matching.slice(0, SHOW_MAX);
  const estimated = items.some((i) => i.batches.some((b) => b.source === 'ESTIMATE'));

  const body = (
    <>
      <input className="input-lg mb-3" placeholder="Filter by SKU or name…" value={q} onChange={(e) => setQ(e.target.value)} />
      <ItemFilters items={items} value={filter} onChange={setFilter} className="mb-3" />
      {estimated && (
        <p className="mb-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-inset ring-amber-200">
          <b>Estimated opening stock</b> (interim): real-data stock is about 10 days of sampled sales until the supervisor imports the opening stock.
        </p>
      )}
      {matching.length > shown.length && (
        <p className="mb-3 text-xs text-slate-500">
          Showing {shown.length} of {matching.length} items: type in the filter to narrow.
        </p>
      )}
      <ul className={cx('gap-3', desktop ? 'grid xl:grid-cols-2' : 'space-y-3')}>
        {shown.map((i) => (
          <li key={i.id} className="card p-4">
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-semibold">
                {i.name} {desktop && low(i) && <Badge tone="rose">Low stock</Badge>}
                {i.wmLink === 'WM_ONLY' && <Badge tone="violet">World Market only</Badge>}
                {i.wmCheck && <Badge tone="amber">WM- link: check</Badge>}
                {i.dormant && <DormantBadge />}
                {i.batches.some((b) => b.source === 'ESTIMATE') && <Badge tone="amber">Estimated</Badge>}
                {desktop && canRaisePo && low(i) && (
                  <button type="button" onClick={() => navigate(`/purchase/orders/new?items=${i.id}`)} className="ml-2 text-xs font-semibold text-brand-700 hover:underline">
                    Raise PO
                  </button>
                )}
              </span>
              <span className="font-mono text-xs text-slate-400">
                {i.sku} · {i.primaryUom}
              </span>
            </div>
            {(i.brand || i.category) && (
              <div className="mb-1 text-xs text-slate-500">
                {[i.brand, i.category].filter(Boolean).join(' · ')}
              </div>
            )}
            {desktop && (
              <div className="mb-2 text-xs text-slate-500">
                Available {formatQty(i.totalAvailable, i.uomPrecision)} · reorder at {formatQty(i.reorderLevel, i.uomPrecision)} · cost {formatINR(i.lastPurchaseRate)} (estimate)
                {hasWm && (i.wmTallyName || i.batches.some((b) => godowns.find((g) => g.id === b.godownId)?.tallyPosting === 'WM_ITEMS')) && (
                  <span className="block font-mono text-[11px] text-slate-400" title={i.wmLink ? WM_LINK_LABEL[i.wmLink] : WM_LINK_LABEL.NONE}>
                    Tally: Main {tallyNameAt(i, { tallyPosting: 'MAIN_LOCATION' }) ?? '—'} · World Market {tallyNameAt(i, { tallyPosting: 'WM_ITEMS' })}
                  </span>
                )}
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
            <div className={cx('flex flex-wrap gap-2', desktop ? 'mt-2' : 'mt-3')}>
              <Button size={desktop ? 'sm' : 'lg'} variant="secondary" className={desktop ? '' : 'w-full'} onClick={() => setHistoryFor(i.id)}>
                <History className="h-4 w-4" /> Movement history
              </Button>
              {supervisor && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={setDormant.isPending}
                  onClick={() => setDormant.mutate({ id: i.id, dormant: !i.dormant }, { onSuccess: (r) => r && toast.success(`${i.name} marked ${i.dormant ? 'active' : 'dormant'}.`) })}
                >
                  {i.dormant ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />} {i.dormant ? 'Mark active' : 'Mark dormant'}
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
      <MovementHistory itemId={historyFor} godownId={godown} onClose={() => setHistoryFor(null)} />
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
              { value: 'DAMAGE', label: 'Damage logged' },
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

const signed = (n: number, precision: number) => `${n > 0 ? '+' : '−'}${formatQty(Math.abs(n), precision)}`;

/** Every change to the item's physical stock, oldest first, with the balance after each. */
function MovementHistory({ itemId, godownId, onClose }: { itemId: string | null; godownId: string | null; onClose: () => void }) {
  const { data } = useItemMovements(itemId, godownId);
  const { data: godowns = [] } = useGodowns();
  if (!itemId || !data || data.item.id !== itemId) return null;
  const { item } = data;
  const qty = (n: number) => formatQty(n, item.precision);
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`${item.name} · movement history`}
      subtitle={`${item.sku} · ${godownId ? godowns.find((g) => g.id === godownId)?.name : 'both godowns'} · physical stock in ${item.uom}`}
    >
      <ul className="divide-y divide-slate-100 text-sm">
        <li className="flex justify-between gap-3 pb-2 text-slate-500">
          <span>Opening (before the first movement)</span>
          <span className="font-semibold tabular-nums text-slate-900">{qty(data.opening)}</span>
        </li>
        {data.movements.map((m) => (
          <li key={m.id} className="flex items-start justify-between gap-3 py-2">
            <div className="min-w-0">
              <div className="font-medium text-slate-900">
                {MOVEMENT_LABEL[m.kind]} <span className="font-mono text-xs text-slate-500">{m.docNo}</span>
              </div>
              <div className="text-xs text-slate-500">
                {formatDateTime(m.at)} · {shortGodown(m.godownName)}
                {m.batchNumber ? ` · ${m.batchNumber}` : ''}
                {m.by ? ` · ${m.by}` : ''}
                {m.note ? ` · ${m.note}` : ''}
              </div>
            </div>
            <div className="shrink-0 text-right tabular-nums">
              {m.qty !== 0 ? (
                <div className={cx('font-semibold', m.qty > 0 ? 'text-emerald-700' : 'text-rose-700')}>{signed(m.qty, item.precision)}</div>
              ) : (
                <div className="font-semibold text-amber-700">{qty(m.quarantined)} quarantined</div>
              )}
              <div className="text-xs text-slate-500">balance {qty(m.balance)}</div>
            </div>
          </li>
        ))}
        <li className="flex justify-between gap-3 pt-2 font-semibold text-slate-900">
          <span>Physical stock now</span>
          <span className="tabular-nums">{qty(data.closing)}</span>
        </li>
      </ul>
      {data.movements.length === 0 && <p className="mt-2 text-sm text-slate-500">No movements yet.</p>}
    </Modal>
  );
}
