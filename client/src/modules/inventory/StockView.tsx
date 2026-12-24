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
import { DormantBadge } from '../../components/ItemFilters';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { TaxonPicker } from '../../components/MasterPicker';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { id, range, text, useListFilters } from '../../hooks/useListFilters';
import { useServerList } from '../../hooks/useServerList';
import { Badge, Button, Modal, Notice, PageHeader, Pagination, ResultsRegion, Segmented, cx, Table, TableEmpty, TableScroll, TBody, TD, TH, THead, TR, Tooltip } from '../../components/ui';
import { PageLoadingIndicator } from '../../components/LoadingStates';
import { usePageState } from '../../hooks/usePager';
import { MobileHeader, MobileSheet } from '../../layouts/Layouts';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useAdminActions } from '../../hooks/useAdminActions';
import { useAction, useGodowns, useItemMovements } from '../../hooks/useApi';
import { useDamagePage, useEstimatedStockExists, useItemBatchesAt, useItemBatchesEverywhere, useItemStockPage, useLowStockItemPage } from '../../hooks/useGodownPages';
import { round2, round3 } from '../../lib/calc';
import { formatINR, formatQty } from '../../lib/format';
import { formatRate } from '../../lib/rate';
import { businessToday, formatInstant } from '../../lib/time';
import { DateRangeField, EMPTY_RANGE, formatRange, isRangeSet, type DateRange } from '../../components/DateRangeField';
import { shortGodown } from '../../lib/godown';
import type { ItemFilter } from '../../domain/itemMaster';
import type { ItemView } from '../../domain/views';
import type { Godown } from '../../types';
import { tallyNameAt, WM_LINK_LABEL } from '../../domain/worldMarket';
import { askNote } from '../../store/noteDialog';
import { toast } from '../../store/toast';
import { DAMAGE_CATEGORIES } from './DamageLogger';
import { ExpiryBadge } from './PickVerify';
import { PhoneCardsSkeleton, PhoneReadProblem, readProblem } from './PhoneSkeletons';
import { batchLabel } from '../../domain/inventory';
import { TallyFreshness } from '../../components/TallyFreshness';
import { ErrorRef } from '../../components/messages';
import { CodeLookup } from './CodeLookup';

type View = 'ALL' | 'LOW' | 'DAMAGE';
/** The brand and category pickers: as the shared ItemFilters' fields, 48 px under a finger (the godown desk). */
const TAXON_FIELD = 'h-9 w-auto min-w-[9rem] max-w-[14rem] py-1 text-sm [@media(pointer:coarse)]:h-12';

/**
 * Damage logged, valued at the estimated purchase cost (supervisor / MD view). Real write-offs are A4's stock documents.
 * 0.2.0 step 2a-2: one page by cursor, newest first; the days (?from=&to=, the dashboard's link) go to the server.
 */
function DamageTable() {
  const list = useServerList({ filters: { logged: range('from', 'to') }, sorts: ['loggedAt'] as const, sort: { by: 'loggedAt', order: 'desc' }, prefix: 'damage' });
  const { data, isFetching } = useDamagePage({ ...list.query, from: list.values.logged.from, to: list.values.logged.to });
  const shown = data?.rows ?? [];
  return (
    <div className="space-y-2">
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
                  <TD className="text-xs text-slate-600">{formatInstant(l.loggedAt)}</TD>
                  <TD>
                    <div className="font-medium">{l.item.name}</div>
                    <div className="text-xs text-slate-600">
                      {shortGodown(l.godown.name)} · {batchLabel(l.batch)}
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
      <Pagination {...list.bar(data, isFetching)} noun="damage entries" />
    </div>
  );
}


/**
 * One item's batches by godown, read for this card alone (GET /inventory/batches?itemId=, up to 100, cached per item and shared
 * with the other stock screens). 0.2.0 step 2a-2 (A2): the card no longer takes them from a master of every item with every batch
 * of the book; a one-godown drill-down reads that godown's batches only (the filter is the server's, not the card's).
 */
function ItemBatches({ item, godownId, godowns }: { item: ItemView; godownId: string | null; godowns: readonly Godown[] }) {
  const here = useItemBatchesAt(item.id, godownId, !!godownId);
  const everywhere = useItemBatchesEverywhere(item.id, !godownId);
  const read = godownId ? here : everywhere;
  const batches = read.data ?? [];
  return (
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
          {read.isLoading ? (
            <TableEmpty colSpan={5} title="Loading batches…" />
          ) : read.error && !read.data ? (
            <TableEmpty colSpan={5} title="The batches could not be read." />
          ) : batches.length === 0 ? (
            <TableEmpty colSpan={5} title="No batch holds stock." />
          ) : (
            batches.map((b) => {
              const avail = round3(b.qtyPhysical - b.qtyReservedInProgress - b.qtyQuarantinedDamaged);
              return (
                <TR key={b.id}>
                  <TD>
                    <span className="font-semibold">{shortGodown(godowns.find((g) => g.id === b.godownId)?.name ?? '')}</span> · {batchLabel(b)} <ExpiryBadge iso={b.expiryDate} />
                  </TD>
                  <TD numeric>{formatQty(b.qtyPhysical, item.uomPrecision)}</TD>
                  <TD numeric className={cx(b.qtyReservedInProgress > 0 && 'font-semibold text-blue-700')}>
                    {formatQty(b.qtyReservedInProgress, item.uomPrecision)}
                  </TD>
                  <TD numeric className={cx(b.qtyQuarantinedDamaged > 0 && 'font-semibold text-rose-700')}>
                    {formatQty(b.qtyQuarantinedDamaged, item.uomPrecision)}
                  </TD>
                  <TD numeric className={cx('font-bold', avail <= 0 ? 'text-rose-600' : 'text-emerald-700')}>
                    {formatQty(avail, item.uomPrecision)}
                  </TD>
                </TR>
              );
            })
          )}
        </TBody>
      </Table>
    </TableScroll>
  );
}

export default function StockView({ desktop }: { desktop?: boolean }) {
  // 0.2.0 step 2a-2: no master of every item and batch. The estimate note asks the server whether any estimated lot exists
  // (GET /inventory/batches?estimated=true, one row); a one-godown drill-down is the items list's own heldIn= filter
  const estimated = useEstimatedStockExists();
  const { data: godowns = [] } = useGodowns();
  const [params, setParams] = useSearchParams();
  // The search, brand and category in the address beside the drill-downs (27 Nov 2026: lost on refresh and Back before)
  const f = useListFilters({ q: text(), brand: id(), category: id() });
  const q = f.values.q;
  const [historyFor, setHistoryFor] = useState<string | null>(null);
  const filter: ItemFilter = { brandId: f.values.brand || undefined, categoryId: f.values.category || undefined };
  const navigate = useNavigate();
  const actor = useActor();
  const admin = useAdminActions();
  const canRaisePo = actor.heldCan(DESK_ACCESS.poWork);
  const supervisor = desktop && actor.can(DESK_ACCESS.itemDormant);
  const hasWm = godowns.some((g) => g.tallyPosting === 'WM_ITEMS');
  // The reason is asked first, so the button turns only while the change is on its way, not while the dialog is open
  const setDormant = useAction(({ id, dormant, reason }: { id: string; dormant: boolean; reason: string }) => admin.setItemDormant(id, dormant, reason || undefined));
  const askDormant = async (item: ItemView) => {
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
  const low = (i: ItemView) => i.reorderLevel > 0 && i.totalAvailable <= i.reorderLevel;
  // The search goes to the server once typing pauses, not on every key
  const search = q.trim();
  const resetKey = `${search}|${JSON.stringify(filter)}|${view}|${godown ?? ''}|${itemOnly ?? ''}`;
  // A1: real data has thousands of items: 25 a page from the server, with its search, brand and category and its count
  // (a new filter or search goes back to page 1). Low stock pages on the server too (review P9): GET /inventory/alerts
  // with the same search, brand and category, one godown or one item, most critical first. One godown's stock (a
  // dashboard drill-down) is the item list's heldIn= filter (0.2.0 B5), on the server like the rest.
  const onLow = view === 'LOW';
  const onServer = view === 'ALL';
  const serverPage = usePageState(resetKey);
  const serverQ = useItemStockPage({
    page: serverPage.page,
    limit: serverPage.pageSize,
    search,
    brandId: filter.brandId,
    categoryId: filter.categoryId,
    showDormant: filter.showDormant !== false,
    heldIn: godown ?? undefined,
    enabled: onServer,
  });
  const lowQ = useLowStockItemPage({
    page: serverPage.page,
    limit: serverPage.pageSize,
    search,
    brandId: filter.brandId,
    categoryId: filter.categoryId,
    godownId: godown ?? undefined,
    itemId: itemOnly ?? undefined,
    enabled: onLow,
  });
  const paged = onLow ? lowQ : serverQ;
  const listQ = paged;
  const problem = readProblem(listQ);
  const isLoading = problem === 'loading';
  const shown = paged.data?.rows ?? [];
  const bar = { page: serverPage.page, pageSize: serverPage.pageSize, total: paged.data?.total ?? 0, more: paged.data?.capped, onPageChange: serverPage.setPage, onPageSizeChange: serverPage.setPageSize };
  const refreshing = paged.isFetching && !paged.isLoading;
  // An older inventory service could not pick out the one item: the list shows every low item, and says so
  const itemWider = onLow && !!itemOnly && lowQ.data?.itemFiltered === false;
  const itemName = onLow && itemOnly && !itemWider ? shown.find((i) => i.id === itemOnly)?.name : undefined;
  const taxa = (
    <>
      <TaxonPicker kind="BRAND" ariaLabel="Brand" className={TAXON_FIELD} value={f.values.brand} none="All brands" onChange={(v) => f.set('brand', v)} />
      <TaxonPicker kind="CATEGORY" ariaLabel="Category" className={TAXON_FIELD} value={f.values.category} none="All categories" onChange={(v) => f.set('category', v)} />
    </>
  );

  const body = (
    <>
      {/* Web 0.1.0: a scanned or typed code names the item and its batches (GET /inventory/items/lookup) */}
      {actor.can(DESK_ACCESS.itemLookup) && <CodeLookup large={!desktop} className="mb-3" />}
      {/* 27 Nov 2026: brand and category search inventory's own lists on the server, so they are pickers of their own, each
          with its "All" choice; the bare "Clear filters" link beside them (no padding, under the godown's 48 px) is gone: the
          empty list offers Clear filters at 48 px. The desk gets the shared bar (a real search box with Ctrl+F, the count);
          the godown phone keeps its large search box, as the bar's controls are 44 px under a finger */}
      {desktop ? (
        <SearchFilterBar
          className="mb-3"
          search={{ value: q, onChange: (v) => f.set('q', v), placeholder: 'Filter by SKU or name…', label: 'Filter stock' }}
          count={{ total: paged.data?.total, capped: !!paged.data?.capped, noun: ['item', 'items'], loading: isLoading }}
          onClear={f.clear}
          keysName="Stock"
          actions={taxa}
        />
      ) : (
        <>
          <input type="search" className="input-lg mb-3" aria-label="Filter stock" placeholder="Filter by SKU or name…" value={q} onChange={(e) => f.set('q', e.target.value)} />
          <div className="mb-3 flex flex-wrap items-center gap-2">{taxa}</div>
        </>
      )}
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
          <FilteredEmpty filtered={f.active > 0} noun="items" onClear={f.clear} empty={{ title: view === 'LOW' ? 'No item is at or below its reorder level.' : 'No items on record yet.' }} />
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
                  Available {formatQty(i.totalAvailable, i.uomPrecision)} · {i.reorderLevel > 0 ? `reorder at ${formatQty(i.reorderLevel, i.uomPrecision)}` : 'no reorder level set'}
                  {/* Cost comes back only for those who may see it */}
                  {i.lastPurchaseRate > 0 && ` · cost ${formatRate(i.lastPurchaseRate)} (estimate)`}
                  {hasWm && (i.wmTallyName || i.stock.some((s) => s.physical > 0 && godowns.find((g) => g.id === s.godownId)?.tallyPosting === 'WM_ITEMS')) && (
                    <Tooltip content={i.wmLink ? WM_LINK_LABEL[i.wmLink] : WM_LINK_LABEL.NONE} focusable block>
                      <span className="block font-mono text-[11px] text-slate-600">
                        Tally: Main {tallyNameAt(i, { tallyPosting: 'MAIN_LOCATION' }) ?? '—'} · World Market {tallyNameAt(i, { tallyPosting: 'WM_ITEMS' })}
                      </span>
                    </Tooltip>
                  )}
                </div>
              )}
              <ItemBatches item={i} godownId={godown} godowns={godowns} />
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
      <TallyFreshness className="mb-3" />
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
      {view === 'DAMAGE' ? <DamageTable /> : body}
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
  // Moved between two business days, asked of the server; held per item and godown, so another item opens on every day
  const place = `${itemId ?? ''}|${godownId ?? ''}`;
  const [chosen, setChosen] = useState<{ place: string; range: DateRange }>({ place, range: EMPTY_RANGE });
  const moved = chosen.place === place ? chosen.range : EMPTY_RANGE;
  const pages = usePageState(`${place}|${moved.from}~${moved.to}`);
  const { data, error, isFetching } = useItemMovements(itemId, godownId, pages.page, pages.pageSize, moved);
  const { data: godowns = [] } = useGodowns();
  if (!itemId) return null;
  if (!data || data.item.id !== itemId) {
    // A refusal or an unreachable server says so; while loading, the button stays as it is
    if (!error) return null;
    return (
      <Modal open onClose={onClose} title="Movement history">
        <p className="text-sm text-rose-700" role="alert">
          The movement history could not be loaded: {error.message}
          <ErrorRef error={error} />
        </p>
      </Modal>
    );
  }
  const { item } = data;
  const qty = (n: number) => formatQty(n, item.uomPrecision);
  const godownName = (id: string) => godowns.find((g) => g.id === id)?.name ?? '';
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`${item.name} · movement history`}
      subtitle={`${item.sku} · ${godownId ? godownName(godownId) : 'every godown'} · physical stock in ${item.uom}`}
    >
      <DateRangeField label="Moved" placeholder="Every movement" value={moved} onChange={(range) => setChosen({ place, range })} max={businessToday()} className="mb-3 w-full sm:w-[15.5rem]" />
      <ul className="divide-y divide-slate-100 text-sm">
        <li className="flex justify-between gap-3 pb-2 font-semibold text-slate-900">
          <span>Physical stock now</span>
          <span className="tabular-nums">{qty(data.closing)}</span>
        </li>
        {data.rows.map((m) => (
          <li key={m.id} className="flex items-start justify-between gap-3 py-2">
            <div className="min-w-0">
              <div className="break-words font-medium text-slate-900">
                {m.label} {m.ref && <span className="font-mono text-xs text-slate-600">{m.ref}</span>}
              </div>
              <div className="break-words text-xs text-slate-600">
                {formatInstant(m.timestamp)} · {shortGodown(godownName(m.godownId))}
                {m.batchNumber ? ` · ${batchLabel({ batchNumber: m.batchNumber, lot: m.lot })}` : ''}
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
        {data.rows.length > 0 && (
          <li className="flex justify-between gap-3 pt-2 text-slate-600">
            <span>{data.capped || pages.page * pages.pageSize < data.total ? 'Before the oldest one shown' : 'Before the first movement'}</span>
            <span className="font-semibold tabular-nums text-slate-900">{qty(data.opening)}</span>
          </li>
        )}
      </ul>
      {data.rows.length === 0 && <p className="mt-2 text-sm text-slate-600">{isRangeSet(moved) ? `No movement ${formatRange(moved, 'text')}.` : 'No movements yet.'}</p>}
      <Pagination page={pages.page} pageSize={pages.pageSize} total={data.total} more={data.capped} onPageChange={pages.setPage} onPageSizeChange={pages.setPageSize} noun="movements" loading={isFetching} keyboard={false} />
    </Modal>
  );
}
