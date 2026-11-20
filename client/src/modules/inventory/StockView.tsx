// Live multi-godown stock ledger: physical / reserved / quarantined / available per batch (the item master and its
// batches: hooks/useApi.ts useStock). The desktop view also takes dashboard drill-downs: ?godown=, ?filter=low (and
// ?item= for one item, the 19 Nov 2026 update),
// ?view=damage&from=. Each item opens its movement history (GET /inventory/items/:id/movements): what changed its stock,
// when and by whom. A2: brand / category filters, dormant labels (the supervisor marks items dormant or active), and
// CTL's Tally names per godown (Main → X, World Market → WM-X).
import { History, Moon, Sun } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { shortName } from '../../lib/format';
import { DormantBadge, ItemFilters } from '../../components/ItemFilters';
import { Badge, Button, Modal, Notice, PageHeader, Pagination, ResultsRegion, Segmented, cx, Table, TableEmpty, TableScroll, TBody, TD, TH, THead, TR, Tooltip } from '../../components/ui';
import { PageLoadingIndicator } from '../../components/LoadingStates';
import { usePageState, usePager } from '../../hooks/usePager';
import { MobileHeader, MobileSheet } from '../../layouts/Layouts';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useAdminActions } from '../../hooks/useAdminActions';
import { useAction, useDamageLogs, useGodowns, useItemMovements, useStock } from '../../hooks/useApi';
import { useItemStockPage, useLowStockItemPage } from '../../hooks/useGodownPages';
import { useSettled } from '../../hooks/usePagedLists';
import { round2, round3 } from '../../lib/calc';
import { formatDateTime, formatINR, formatQty, localDay } from '../../lib/format';
import { shortGodown } from '../../lib/godown';
import { filterItems, type ItemFilter } from '../../domain/itemMaster';
import { tallyNameAt, WM_LINK_LABEL } from '../../domain/worldMarket';
import { askNote } from '../../store/noteDialog';
import { toast } from '../../store/toast';
import { DAMAGE_CATEGORIES } from './DamageLogger';
import { ExpiryBadge } from './PickVerify';
import { PhoneCardsSkeleton, PhoneReadProblem, readProblem } from './PhoneSkeletons';

type View = 'ALL' | 'LOW' | 'DAMAGE';

/** Damage logged, valued at the estimated purchase cost (supervisor / MD view). Real write-offs are A4's stock documents. */
function DamageTable({ from }: { from: string | null }) {
  const { data: logs = [] } = useDamageLogs();
  const shown = logs.filter((l) => !from || localDay(l.loggedAt) >= from);
  return (
    <TableScroll label="Stock" className="card">
      <Table className="min-w-[900px]">
        <THead>
          <TH>Logged</TH>
          <TH>Item · batch</TH>
          <TH>Category</TH>
          <TH numeric>Qty</TH>
          <TH numeric>Value (est.)</TH>
          <TH>By · remarks</TH>
        </THead>
        <TBody>
          {shown.length === 0 ? (
            <TableEmpty colSpan={6}>Nothing logged in this period.</TableEmpty>
          ) : (
            shown.map((l) => (
              <TR key={l.id}>
                <TD className="text-xs text-slate-600">{formatDateTime(l.loggedAt)}</TD>
                <TD>
                  <div className="font-medium">{l.item.name}</div>
                  <div className="text-xs text-slate-600">
                    {shortGodown(l.godown.name)} · {l.batch.batchNumber}
                  </div>
                </TD>
                <TD>
                  <Badge tone="rose">{DAMAGE_CATEGORIES.find((c) => c.value === l.category)?.label}</Badge>
                </TD>
                <TD numeric>
                  {formatQty(l.quantity, l.item.uomPrecision)} {l.item.primaryUom}
                </TD>
                <TD numeric className="font-semibold">
                  {formatINR(round2(l.quantity * l.item.lastPurchaseRate))}
                </TD>
                <TD className="text-xs text-slate-600">
                  {l.user ? shortName(l.user.fullName) : '—'}
                  {l.remarks && <div className="italic">“{l.remarks}”</div>}
                </TD>
              </TR>
            ))
          )}
        </TBody>
      </Table>
    </TableScroll>
  );
}


const NO_ITEMS: NonNullable<ReturnType<typeof useStock>['data']> = [];

export default function StockView({ desktop }: { desktop?: boolean }) {
  // The desk's loaded item master (every item with its batches): the brand and category lists, the estimate note, and
  // the dashboard's low-stock and one-godown drill-downs, which the item list cannot filter on the server yet
  const allQ = useStock();
  const items = allQ.data ?? NO_ITEMS;
  const { data: godowns = [] } = useGodowns();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [historyFor, setHistoryFor] = useState<string | null>(null);
  const [filter, setFilter] = useState<ItemFilter>({});
  const navigate = useNavigate();
  const actor = useActor();
  const admin = useAdminActions();
  const canRaisePo = actor.heldCan(DESK_ACCESS.poWork);
  const supervisor = desktop && actor.can(DESK_ACCESS.itemDormant);
  const hasWm = godowns.some((g) => g.tallyPosting === 'WM_ITEMS');
  // The reason is asked first, so the button turns only while the change is on its way, not while the dialog is open
  const setDormant = useAction(({ id, dormant, reason }: { id: string; dormant: boolean; reason: string }) => admin.setItemDormant(id, dormant, reason || undefined));
  const askDormant = async (item: (typeof items)[number]) => {
    const dormant = !item.dormant;
    const reason = await askNote({ title: `Mark ${item.name} ${dormant ? 'dormant' : 'active'}?`, label: 'Reason', required: false, confirmLabel: dormant ? 'Mark dormant' : 'Mark active' });
    if (reason === null) return;
    if (reason.length > 200) return toast.error('Not saved: the reason is at most 200 characters.');
    setDormant.mutate({ id: item.id, dormant, reason }, { onSuccess: () => toast.success(`${item.name} marked ${dormant ? 'dormant' : 'active'}.`) });
  };
  const godown = desktop ? params.get('godown') : null;
  // One item's low stock (a dashboard row): GET /inventory/alerts?itemId=
  const itemOnly = desktop ? params.get('item') : null;
  const view: View = !desktop ? 'ALL' : params.get('view') === 'damage' ? 'DAMAGE' : params.get('filter') === 'low' ? 'LOW' : 'ALL';
  const low = (i: (typeof items)[number]) => i.reorderLevel > 0 && i.totalAvailable <= i.reorderLevel;
  // The search goes to the server once typing pauses, not on every key
  const search = useSettled(q.trim(), 300);
  const resetKey = `${search}|${JSON.stringify(filter)}|${view}|${godown ?? ''}|${itemOnly ?? ''}`;
  // A1: real data has thousands of items: 25 a page from the server, with its search, brand and category and its count
  // (a new filter or search goes back to page 1). Low stock pages on the server too (review P9): GET /inventory/alerts
  // with the same search, brand and category, one godown or one item, most critical first. One godown's stock (a
  // dashboard drill-down) is paged here over the loaded master: the item list has no "held in this godown" filter.
  const onLow = view === 'LOW';
  const onServer = view === 'ALL' && !godown;
  const serverPage = usePageState(resetKey);
  const serverQ = useItemStockPage({
    page: serverPage.page,
    limit: serverPage.pageSize,
    search,
    brand: filter.brand,
    category: filter.category,
    showDormant: filter.showDormant !== false,
    enabled: onServer,
  });
  const lowQ = useLowStockItemPage({
    page: serverPage.page,
    limit: serverPage.pageSize,
    search,
    brand: filter.brand,
    category: filter.category,
    godownId: godown ?? undefined,
    itemId: itemOnly ?? undefined,
    enabled: onLow,
  });
  const paged = onLow ? lowQ : onServer ? serverQ : null;
  const matching = paged
    ? NO_ITEMS
    : filterItems(items, filter)
        .filter((i) => `${i.sku} ${i.name} ${i.tallyName ?? ''} ${i.wmTallyName ?? ''}`.toLowerCase().includes(search.toLowerCase()))
        .filter((i) => !godown || i.batches.some((b) => b.godownId === godown));
  const pages = usePager(matching, resetKey);
  const listQ = paged ?? allQ;
  const problem = readProblem(listQ);
  const isLoading = problem === 'loading';
  const shown = paged ? (paged.data?.rows ?? []) : pages.rows;
  const bar = paged
    ? { page: serverPage.page, pageSize: serverPage.pageSize, total: paged.data?.total ?? 0, onPageChange: serverPage.setPage, onPageSizeChange: serverPage.setPageSize }
    : pages.bar;
  const refreshing = !!paged && paged.isFetching && !paged.isLoading;
  // An older inventory service could not pick out the one item: the list shows every low item, and says so
  const itemWider = onLow && !!itemOnly && lowQ.data?.itemFiltered === false;
  const itemName = onLow && itemOnly && !itemWider ? shown.find((i) => i.id === itemOnly)?.name : undefined;
  const estimated = items.some((i) => i.batches.some((b) => b.source === 'ESTIMATE'));

  const body = (
    <>
      <input className="input-lg mb-3" aria-label="Filter stock" placeholder="Filter by SKU or name…" value={q} onChange={(e) => setQ(e.target.value)} />
      <ItemFilters items={items} value={filter} onChange={setFilter} className="mb-3" />
      {estimated && (
        <p className="mb-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-inset ring-amber-200">
          <b>Estimated opening stock</b> (interim): real-data stock is about 10 days of sampled sales until the supervisor imports the opening stock.
        </p>
      )}
      {/* The results keep their place while the search or a filter changes: the search box never moves */}
      <ResultsRegion aria-busy={refreshing || undefined}>
        {isLoading ? (
          <PhoneCardsSkeleton cards={4} label="Loading stock…" className={desktop ? 'xl:grid xl:grid-cols-2 xl:gap-3 xl:space-y-0' : undefined} />
        ) : problem === 'offline' || problem === 'failed' ? (
          <PhoneReadProblem problem={problem} query={listQ} what="the stock" />
        ) : shown.length === 0 ? (
          <p className="card p-4 text-sm text-slate-600">{search || filter.brand || filter.category ? 'No item matches this search or filter.' : view === 'LOW' ? 'No item is at or below its reorder level.' : 'No items on record yet.'}</p>
        ) : (
        <div className="relative">
        <PageLoadingIndicator active={refreshing} />
        <ul className={cx('gap-3', desktop ? 'grid grid-cols-[minmax(0,1fr)] xl:grid-cols-2' : 'space-y-3')}>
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
                    <button type="button" onClick={() => navigate(`/purchase/orders/new?items=${i.id}`)} className="ml-2 inline-flex items-center text-xs font-semibold text-brand-700 hover:underline [@media(pointer:coarse)]:min-h-[44px]">
                      Raise PO
                    </button>
                  )}
                </span>
                <span className="font-mono text-xs text-slate-600">
                  {i.sku} · {i.primaryUom}
                </span>
              </div>
              {(i.brand || i.category) && (
                <div className="mb-1 text-xs text-slate-600">
                  {[i.brand, i.category].filter(Boolean).join(' · ')}
                </div>
              )}
              {desktop && (
                <div className="mb-2 text-xs text-slate-600">
                  Available {formatQty(i.totalAvailable, i.uomPrecision)} · reorder at {formatQty(i.reorderLevel, i.uomPrecision)}
                  {/* Cost comes back only for those who may see it */}
                  {i.lastPurchaseRate > 0 && ` · cost ${formatINR(i.lastPurchaseRate)} (estimate)`}
                  {hasWm && (i.wmTallyName || i.batches.some((b) => godowns.find((g) => g.id === b.godownId)?.tallyPosting === 'WM_ITEMS')) && (
                    <Tooltip content={i.wmLink ? WM_LINK_LABEL[i.wmLink] : WM_LINK_LABEL.NONE} focusable block>
                      <span className="block font-mono text-[11px] text-slate-600">
                        Tally: Main {tallyNameAt(i, { tallyPosting: 'MAIN_LOCATION' }) ?? '—'} · World Market {tallyNameAt(i, { tallyPosting: 'WM_ITEMS' })}
                      </span>
                    </Tooltip>
                  )}
                </div>
              )}
              <TableScroll label="Batches by godown">
                <Table density="compact" className="min-w-[440px] text-xs tabular-nums">
                  <THead>
                    <TH>Godown / Batch</TH>
                    <TH numeric>Physical</TH>
                    <TH numeric>Reserved</TH>
                    <TH numeric>Quarantined</TH>
                    <TH numeric>Available</TH>
                  </THead>
                  <TBody>
                    {i.batches.filter((b) => !godown || b.godownId === godown).map((b) => {
                      const avail = round3(b.qtyPhysical - b.qtyReservedInProgress - b.qtyQuarantinedDamaged);
                      return (
                        <TR key={b.id}>
                          <TD>
                            <span className="font-semibold">{shortGodown(godowns.find((g) => g.id === b.godownId)?.name ?? '')}</span> · {b.batchNumber} <ExpiryBadge iso={b.expiryDate} />
                          </TD>
                          <TD numeric>{formatQty(b.qtyPhysical, i.uomPrecision)}</TD>
                          <TD numeric className={cx(b.qtyReservedInProgress > 0 && 'font-semibold text-blue-700')}>
                            {formatQty(b.qtyReservedInProgress, i.uomPrecision)}
                          </TD>
                          <TD numeric className={cx(b.qtyQuarantinedDamaged > 0 && 'font-semibold text-rose-700')}>
                            {formatQty(b.qtyQuarantinedDamaged, i.uomPrecision)}
                          </TD>
                          <TD numeric className={cx('font-bold', avail <= 0 ? 'text-rose-600' : 'text-emerald-700')}>
                            {formatQty(avail, i.uomPrecision)}
                          </TD>
                        </TR>
                      );
                    })}
                  </TBody>
                </Table>
              </TableScroll>
              <div className={cx('flex flex-wrap gap-2', desktop ? 'mt-2' : 'mt-3')}>
                <Button size={desktop ? 'sm' : 'lg'} variant="secondary" className={desktop ? '' : 'w-full'} aria-label={`Movement history of ${i.name}`} onClick={() => setHistoryFor(i.id)}>
                  <History className="h-4 w-4" /> Movement history
                </Button>
                {supervisor && (
                  <Button
                    size="sm"
                    className="[@media(pointer:coarse)]:h-12"
                    variant="ghost"
                   
                    busy={setDormant.isPending && setDormant.variables?.id === i.id}
                    busyLabel="Saving…"
                    onClick={() => void askDormant(i)}
                  >
                    {i.dormant ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />} {i.dormant ? 'Mark active' : 'Mark dormant'}<span className="sr-only">: {i.name}</span>
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
        </div>
        )}
        {!isLoading && shown.length > 0 && <Pagination {...bar} loading={refreshing} noun="items" />}
      </ResultsRegion>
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
      {godown && (view === 'ALL' || view === 'LOW') && (
        <div className="mb-3 flex items-center gap-2 text-sm">
          <Badge tone="indigo">{godowns.find((g) => g.id === godown)?.name}</Badge>
          <button
            type="button"
            className="inline-flex items-center rounded text-xs font-semibold text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [@media(pointer:coarse)]:min-h-[48px] [@media(pointer:coarse)]:px-2"
            onClick={() => setParams(view === 'LOW' ? { filter: 'low', ...(itemOnly ? { item: itemOnly } : {}) } : {})}
          >
            Show every godown
          </button>
        </div>
      )}
      {itemOnly && view === 'LOW' && (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          {itemName && <Badge tone="indigo">{itemName}</Badge>}
          <button
            type="button"
            className="inline-flex items-center rounded text-xs font-semibold text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [@media(pointer:coarse)]:min-h-[48px] [@media(pointer:coarse)]:px-2"
            onClick={() => setParams({ filter: 'low', ...(godown ? { godown } : {}) })}
          >
            Show every low item
          </button>
        </div>
      )}
      {itemWider && (
        <div className="mb-3">
          <Notice>This list shows every low item: picking out one item comes with the next update of the godown service.</Notice>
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

/** Every change to the item's physical stock, oldest first, with the balance after each (the latest 500 of a long history). */
function MovementHistory({ itemId, godownId, onClose }: { itemId: string | null; godownId: string | null; onClose: () => void }) {
  const { data, error } = useItemMovements(itemId, godownId);
  const { data: godowns = [] } = useGodowns();
  if (!itemId) return null;
  if (!data || data.item.id !== itemId) {
    // A refusal or an unreachable server says so; while loading, the button stays as it is
    if (!error) return null;
    return (
      <Modal open onClose={onClose} title="Movement history">
        <p className="text-sm text-rose-700" role="alert">
          The movement history could not be loaded: {error.message}
        </p>
      </Modal>
    );
  }
  const { item } = data;
  const qty = (n: number) => formatQty(n, item.uomPrecision);
  const godownName = (id: string) => godowns.find((g) => g.id === id)?.name ?? '';
  const partial = data.rows.length < data.total;
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`${item.name} · movement history`}
      subtitle={`${item.sku} · ${godownId ? godownName(godownId) : 'every godown'} · physical stock in ${item.uom}`}
    >
      {partial && (
        <p className="mb-2 text-xs text-slate-600">
          The latest {data.rows.length} of {data.total} movements.
        </p>
      )}
      <ul className="divide-y divide-slate-100 text-sm">
        <li className="flex justify-between gap-3 pb-2 text-slate-600">
          <span>{partial ? 'Before the first one shown' : 'Opening (before the first movement)'}</span>
          <span className="font-semibold tabular-nums text-slate-900">{qty(data.opening)}</span>
        </li>
        {data.rows.map((m) => (
          <li key={m.id} className="flex items-start justify-between gap-3 py-2">
            <div className="min-w-0">
              <div className="break-words font-medium text-slate-900">
                {m.label} {m.ref && <span className="font-mono text-xs text-slate-600">{m.ref}</span>}
              </div>
              <div className="break-words text-xs text-slate-600">
                {formatDateTime(m.timestamp)} · {shortGodown(godownName(m.godownId))}
                {m.batchNumber ? ` · ${m.batchNumber}` : ''}
                {m.createdByName ? ` · ${m.createdByName}` : ''}
                {m.note ? ` · ${m.note}` : ''}
              </div>
            </div>
            <div className="shrink-0 text-right tabular-nums">
              {m.delta !== 0 ? (
                <div className={cx('font-semibold', m.delta > 0 ? 'text-emerald-700' : 'text-rose-700')}>{signed(m.delta, item.uomPrecision)}</div>
              ) : (
                <div className="font-semibold text-amber-700">{signed(m.quarantinedDelta, item.uomPrecision)} quarantined</div>
              )}
              {m.balanceAfter !== null && <div className="text-xs text-slate-600">balance {qty(m.balanceAfter)}</div>}
            </div>
          </li>
        ))}
        <li className="flex justify-between gap-3 pt-2 font-semibold text-slate-900">
          <span>Physical stock now</span>
          <span className="tabular-nums">{qty(data.closing)}</span>
        </li>
      </ul>
      {data.rows.length === 0 && <p className="mt-2 text-sm text-slate-600">No movements yet.</p>}
    </Modal>
  );
}
