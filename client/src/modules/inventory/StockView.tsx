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
import { SearchBox, SearchFilterBar } from '../../components/SearchFilterBar';
import { id, range, text } from '../../hooks/useListFilters';
import { useKeysetPages, useLearnNext } from '../../hooks/useKeysetPages';
import { useServerList } from '../../hooks/useServerList';
import { Badge, Button, Modal, PageHeader, Pagination, ResultsRegion, Segmented, cx, Table, TableEmpty, TableScroll, TBody, TD, TH, THead, TR, Tooltip } from '../../components/ui';
import { PageLoadingIndicator } from '../../components/LoadingStates';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useAdminActions } from '../../hooks/useAdminActions';
import { useAction, useGodowns, useItemMovements } from '../../hooks/useApi';
import { useOpenGodown } from '../../hooks/useOpenGodown';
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
import { CARDS, GodownPage, PageBar } from './GodownPage';
import { PhoneCardsSkeleton, PhoneReadProblem, readProblem } from './PhoneSkeletons';
import { batchLabel } from '../../domain/inventory';
import { TallyFreshness } from '../../components/TallyFreshness';
import { ErrorRef } from '../../components/messages';
import { CodeLookup } from './CodeLookup';

type Batch = NonNullable<ReturnType<typeof useItemBatchesAt>['data']>[number];

const availableOf = (b: Batch) => round3(b.qtyPhysical - b.qtyReservedInProgress - b.qtyQuarantinedDamaged);

type View = 'ALL' | 'LOW' | 'DAMAGE';
/** The brand and category pickers: as the shared ItemFilters' fields, 48 px under a finger (the godown desk). */
const TAXON_FIELD = { desktop: 'h-9 w-auto min-w-[9rem] max-w-[14rem] py-1 text-sm [@media(pointer:coarse)]:h-12', phone: 'h-12 w-full min-w-0 text-sm' };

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
function ItemBatches({ item, godownId, godowns, desktop }: { item: ItemView; godownId: string | null; godowns: readonly Godown[]; desktop?: boolean }) {
  const here = useItemBatchesAt(item.id, godownId, !!godownId);
  const everywhere = useItemBatchesEverywhere(item.id, !godownId);
  const read = godownId ? here : everywhere;
  const batches = read.data ?? [];
  const [every, setEvery] = useState(false);
  const godownOf = (b: Batch) => shortGodown(godowns.find((g) => g.id === b.godownId)?.name ?? '');
  const more = batches.length > FIRST_BATCHES && (
    <button type="button" aria-expanded={every} onClick={() => setEvery((v) => !v)} className="inline-flex min-h-[40px] items-center text-sm font-medium text-brand-700 [@media(pointer:coarse)]:min-h-[48px]">
      {every ? 'Show fewer batches' : `Show all ${batches.length} batches`}
      <span className="sr-only"> of {item.name}</span>
    </button>
  );
  if (!desktop)
    return read.isLoading ? (
      <p className="text-sm text-slate-600">Loading batches…</p>
    ) : read.error && !read.data ? (
      <p className="text-sm text-rose-700">The batches could not be read.</p>
    ) : batches.length === 0 ? (
      <p className="text-sm text-slate-600">No batch holds stock.</p>
    ) : (
      <div>
      <ul aria-label={`Batches of ${item.name}`} className="divide-y divide-slate-100 border-t border-slate-100">
        {(every ? batches : batches.slice(0, FIRST_BATCHES)).map((b) => (
          <PhoneBatch key={b.id} b={b} item={item} godown={godownId ? '' : godownOf(b)} />
        ))}
      </ul>
      {more}
      </div>
    );
  return (
    <>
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
            (every ? batches : batches.slice(0, FIRST_BATCHES)).map((b) => {
              const avail = availableOf(b);
              return (
                <TR key={b.id}>
                  <TD>
                    <span className="font-semibold">{godownOf(b)}</span> · {batchLabel(b)} <ExpiryBadge iso={b.expiryDate} />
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
    {more}
    </>
  );
}

/** Batches shown before "Show all": the soonest to expire, which are picked first. */
const FIRST_BATCHES = 3;

/** One batch on the phone: where it is and what is free, and what is held only when something is. No sideways scrolling. */
function PhoneBatch({ b, item, godown }: { b: Batch; item: ItemView; godown: string }) {
  const avail = availableOf(b);
  const qty = (n: number) => formatQty(n, item.uomPrecision);
  const held = [b.qtyReservedInProgress > 0 && `${qty(b.qtyReservedInProgress)} reserved`, b.qtyQuarantinedDamaged > 0 && `${qty(b.qtyQuarantinedDamaged)} quarantined`].filter(Boolean);
  return (
    <li className="flex items-center justify-between gap-3 py-2.5 text-sm">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {godown && <span className="font-semibold text-slate-900">{godown}</span>}
          <span className="break-all font-mono text-xs text-slate-700">{batchLabel(b)}</span>
          <ExpiryBadge iso={b.expiryDate} />
        </div>
        {held.length > 0 && (
          <div className="mt-0.5 text-xs text-slate-600 tabular-nums">
            {qty(b.qtyPhysical)} on the shelf, {held.join(', ')}
          </div>
        )}
      </div>
      <div className={cx('shrink-0 text-right font-bold tabular-nums', avail <= 0 ? 'text-rose-600' : 'text-emerald-700')}>
        {qty(avail)} <span className="text-xs font-medium text-slate-600">free</span>
      </div>
    </li>
  );
}

export default function StockView({ desktop }: { desktop?: boolean }) {
  // 0.2.0 step 2a-2: no master of every item and batch. The estimate note asks the server whether any estimated lot exists
  // (GET /inventory/batches?estimated=true, one row); a one-godown drill-down is the items list's own heldIn= filter
  const estimated = useEstimatedStockExists();
  const { data: godowns = [] } = useGodowns();
  const [params, setParams] = useSearchParams();
  // The search, brand and category in the address beside the drill-downs (27 Nov 2026: lost on refresh and Back before)
  const f = useServerList({ filters: { q: text(), brand: id(), category: id() }, sorts: ['name'] as const, sort: { by: 'name', order: 'asc' } });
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
  const { open } = useOpenGodown(!desktop);
  const godown = desktop ? params.get('godown') : open;
  // One item's low stock (a dashboard row): GET /inventory/alerts?itemId=
  const itemOnly = desktop ? params.get('item') : null;
  const view: View = !desktop ? 'ALL' : params.get('view') === 'damage' ? 'DAMAGE' : params.get('filter') === 'low' ? 'LOW' : 'ALL';
  const low = (i: ItemView) => i.reorderLevel > 0 && i.totalAvailable <= i.reorderLevel;
  const search = q.trim();
  // A1: real data has thousands of items: 25 a page by cursor, with the server's search, brand and category and page 1's count
  // (a new filter or search goes back to page 1). Low stock pages on the server too (review P9): GET /inventory/alerts
  // with the same search, brand and category, one godown or one item, most critical first. One godown's stock (a
  // dashboard drill-down) is the item list's heldIn= filter (0.2.0 B5), on the server like the rest.
  const onLow = view === 'LOW';
  const onServer = view === 'ALL';
  const serverQ = useItemStockPage({
    cursor: f.query.cursor,
    limit: f.query.limit,
    search,
    brandId: filter.brandId,
    categoryId: filter.categoryId,
    showDormant: filter.showDormant !== false,
    // The godown's own list is what is on its shelves; a search finds any product, also one it has none of
    heldIn: (desktop || !search ? godown : null) ?? undefined,
    enabled: onServer,
  });
  const lowQ = useLowStockItemPage({
    cursor: f.query.cursor,
    limit: f.query.limit,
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
  const counted = f.count(paged.data);
  const refreshing = paged.isFetching && !paged.isLoading;
  const itemName = onLow && itemOnly ? shown.find((i) => i.id === itemOnly)?.name : undefined;
  const taxa = (
    <>
      <TaxonPicker kind="BRAND" ariaLabel="Brand" className={TAXON_FIELD[desktop ? 'desktop' : 'phone']} value={f.values.brand} none="All brands" onChange={(v) => f.set('brand', v)} />
      <TaxonPicker kind="CATEGORY" ariaLabel="Category" className={TAXON_FIELD[desktop ? 'desktop' : 'phone']} value={f.values.category} none="All categories" onChange={(v) => f.set('category', v)} />
    </>
  );

  // Web 0.1.0: a scanned or typed code names the item and its batches (GET /inventory/items/lookup)
  const lookup = actor.can(DESK_ACCESS.itemLookup) && <CodeLookup large={!desktop} className="mb-3" />;
  const body = (
    <>
      {desktop && lookup}
      {/* 27 Nov 2026: brand and category search inventory's own lists on the server, so they are pickers of their own, each
          with its "All" choice; the bare "Clear filters" link beside them (no padding, under the godown's 48 px) is gone: the
          empty list offers Clear filters at 48 px. The desk gets the shared bar (a real search box with Ctrl+F, the count);
          the godown phone keeps its large search box, as the bar's controls are 44 px under a finger */}
      {desktop ? (
        <SearchFilterBar
          className="mb-3"
          search={{ value: q, onChange: (v) => f.set('q', v), placeholder: 'Filter by SKU or name…', label: 'Filter stock' }}
          count={{ total: counted.total ?? undefined, capped: counted.capped, noun: ['item', 'items'], loading: isLoading }}
          onClear={f.clear}
          keysName="Stock"
          actions={taxa}
        />
      ) : (
        <div className="card mb-3 p-4">
          {lookup}
          <SearchBox large className="relative mb-3" label="Filter stock" search={{ value: q, onChange: (v) => f.set('q', v), placeholder: 'Filter by SKU or name…' }} />
          <div className="grid grid-cols-2 gap-2">{taxa}</div>
        </div>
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
        <ul className={cx(desktop ? 'grid grid-cols-[minmax(0,1fr)] gap-3 xl:grid-cols-2' : CARDS)}>
          {shown.map((i) => (
            <li key={i.id} className="card p-4">
              <div className={cx('mb-2', desktop && 'flex flex-wrap items-baseline justify-between gap-2')}>
                <span className={cx('font-semibold', !desktop && 'block break-words leading-snug text-slate-900')}>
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
              <ItemBatches item={i} godownId={godown} godowns={godowns} desktop={desktop} />
              <div className={cx('flex flex-wrap gap-2', desktop ? 'mt-2' : '-mb-2 mt-1')}>
                <Button size={desktop ? 'sm' : 'lg'} variant={desktop ? 'secondary' : 'ghost'} className={desktop ? '' : '-ml-3 px-3 text-sm text-brand-700'} aria-label={`Movement history of ${i.name}`} onClick={() => setHistoryFor(i.id)}>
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
        {!isLoading && shown.length > 0 && <PageBar {...f.bar(paged.data, refreshing)} noun="items" />}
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
      {view === 'DAMAGE' ? <DamageTable /> : body}
    </div>
  ) : (
    <GodownPage title="Stock">{body}</GodownPage>
  );
}

const signed = (n: number, precision: number) => `${n > 0 ? '+' : '−'}${formatQty(Math.abs(n), precision)}`;

/** Every change to the item's physical stock, newest first, with the balance after each; a page at a time. */
function MovementHistory({ itemId, godownId, onClose }: { itemId: string | null; godownId: string | null; onClose: () => void }) {
  // Moved between two business days, asked of the server; held per item and godown, so another item opens on every day
  const place = `${itemId ?? ''}|${godownId ?? ''}`;
  const [chosen, setChosen] = useState<{ place: string; range: DateRange }>({ place, range: EMPTY_RANGE });
  const moved = chosen.place === place ? chosen.range : EMPTY_RANGE;
  const pages = useKeysetPages(`${place}|${moved.from}~${moved.to}`);
  const { data, error, isFetching, isPlaceholderData } = useItemMovements(itemId, godownId, { cursor: pages.cursor, limit: pages.pageSize }, moved);
  useLearnNext(pages, data, !isPlaceholderData);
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
            <span>{data.nextCursor ? 'Before the oldest one shown' : 'Before the first movement'}</span>
            <span className="font-semibold tabular-nums text-slate-900">{qty(data.opening)}</span>
          </li>
        )}
      </ul>
      {data.rows.length === 0 && <p className="mt-2 text-sm text-slate-600">{isRangeSet(moved) ? `No movement ${formatRange(moved, 'text')}.` : 'No movements yet.'}</p>}
      <Pagination {...pages.bar(data, isFetching)} noun="movements" keyboard={false} />
    </Modal>
  );
}
