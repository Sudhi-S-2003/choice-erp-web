// Supervisor > Rate changes (release 0.1.0, A9; choice-doc plans/0.1.0/S3-BUILD-CONTRACT.md sections 7.2 and 7.7). Every change
// of a selling rate or a purchase cost, newest first, read a page at a time from GET /inventory/rate-changes by keyset (at most
// 100 a page, no total: the bar reads "of 50+" while more lie past), with the service's filters kept in the address bar
// (domain/rateChanges.ts: kind, item, customer, big, seen, from, to). A big change (at least the book's alert percentage) is
// marked. Purchase-cost rates, and each price list's margin at the new cost, come only to someone holding pricing:cost_view:
// the service leaves them out otherwise, and the row says the rates are hidden. Marking seen (pricing:rate_changes_ack): one
// entry, this page's unseen entries, or every unseen entry up to now (asked first). The menu's badge is the unseen count.
// Keys: Tab through the filters, the rows' buttons and the page bar; [ ] PageUp PageDown turn the page.
import { CheckCheck, Eye, TrendingUp } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { RateChangeRowView } from '../../api/adminViews';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { LoadFailed } from '../../components/messages';
import { type SelectOption } from '../../components/SearchSelect';
import { Badge, Button, EmptyState, PageHeader, PageLoadingIndicator, Pagination, ResultsRegion, SkeletonTable, Table, TableScroll, TBody, TD, TH, THead, TR, confirm, cx } from '../../components/ui';
import { SearchFilterBar, type ChipFacet, type FilterFacet } from '../../components/SearchFilterBar';
import { pctWords, RATE_CHANGE_KIND_LABEL, RATE_CHANGE_KINDS, rateChangeFiltersOf, rateChangesFiltered, withRateChangeFilter, type RateChangeFilterKey, type RateChangeFilters } from '../../domain/rateChanges';
import { useActor } from '../../hooks/useActor';
import { useAction, useCustomerSearch, useItemSearch } from '../../hooks/useApi';
import { useRateChangeActions } from '../../hooks/useAdminActions';
import { keysetBar, useKeysetPages, useLearnNext } from '../../hooks/useKeysetPages';
import { useRateChangePage, useRateChangesUnseen } from '../../hooks/useSupervisorPages';
import { countOf, LIST_COUNT_CAP, listCount } from '../../lib/format';
import { formatRate } from '../../lib/rate';
import { businessToday, formatBusinessDate, formatInstant, nowIso } from '../../lib/time';
import { toast } from '../../store/toast';
import { useLevelName } from '../../hooks/usePriceLevels';
import { levelWords } from '../../domain/priceLevels';

export default function RateChanges() {
  const actor = useActor();
  const mayAck = actor.can(DESK_ACCESS.rateChangesAck);
  const levelName = useLevelName();
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => rateChangeFiltersOf(params), [params]);
  const filterKey = JSON.stringify(filters);
  const pages = useKeysetPages(filterKey);
  const { data, isLoading, isFetching, isPlaceholderData, error, refetch } = useRateChangePage(filters, pages.cursor, pages.pageSize);
  // The next page's cursor is learnt from this page's own answer, never from the last page's still on screen
  useLearnNext(pages, data, !isPlaceholderData);
  const { data: unseen = 0 } = useRateChangesUnseen();
  const rows = data?.rows ?? [];
  const refreshing = isFetching && !isLoading;
  const filtered = rateChangesFiltered(filters);
  const setFilter = useCallback((key: RateChangeFilterKey, value: string | null) => setParams((p) => withRateChangeFilter(p, key, value), { replace: true }), [setParams]);
  const clearFilters = useCallback(() => setParams({}, { replace: true }), [setParams]);
  const [today] = useState(() => businessToday());
  const bar = keysetBar(pages.page, pages.pageSize, rows.length, data?.nextCursor);

  // The item and customer filters search the server as you type (one page of matches), never a whole directory
  const [itemText, setItemText] = useState('');
  const itemSearch = useItemSearch(itemText);
  const items = itemSearch.data?.rows;
  const itemOptions = useMemo<SelectOption[]>(() => (items ?? []).map((i) => ({ value: i.id, label: i.name, hint: i.sku })), [items]);
  const itemName = filters.itemId ? (rows.find((r) => r.itemId === filters.itemId)?.itemName ?? items?.find((i) => i.id === filters.itemId)?.name ?? 'The chosen item') : undefined;
  const [customerText, setCustomerText] = useState('');
  const customerSearch = useCustomerSearch(customerText);
  const customers = customerSearch.data?.rows;
  const customerOptions = useMemo<SelectOption[]>(() => (customers ?? []).map((c) => ({ value: c.id, label: c.name, hint: c.code ?? undefined })), [customers]);
  const customerName = filters.customerId ? (rows.find((r) => r.customerId === filters.customerId)?.customerName ?? customers?.find((c) => c.id === filters.customerId)?.name ?? 'The chosen customer') : undefined;

  const marks = useRateChangeActions();
  const mark = useAction((body: { ids: string[] } | { upTo: string }) => marks.markSeen(body));
  const pageUnseen = rows.filter((r) => !r.seenAt).map((r) => r.id);
  const markAll = async () => {
    const ok = await confirm({
      title: `Mark ${countOf(unseen, 'rate change', undefined, unseen >= LIST_COUNT_CAP)} seen?`,
      message: 'Every rate change entered up to now is marked as seen by you, on every page and filter. This cannot be undone.',
      confirmLabel: 'Mark all seen',
      tone: 'warning',
    });
    if (ok) mark.mutate({ upTo: nowIso() }, { onSuccess: (r) => toast.success(`${countOf(r.marked, 'rate change')} marked seen.`) });
  };
  // The item (the usual question: what happened to this item's rates) and the kind stay in the strip; the customer, the days
  // and the switch fold under "More filters" on a desktop
  const facets = useMemo<FilterFacet[]>(
    () => [
      {
        id: 'item',
        label: 'Item',
        inline: true,
        value: filters.itemId ?? '',
        allLabel: 'All items',
        options: itemOptions,
        onChange: (v) => setFilter('item', v || null),
        search: { placeholder: 'SKU, name, barcode or shortcode', onSearch: setItemText, loading: itemSearch.isFetching, total: itemSearch.data?.total, capped: itemSearch.data?.capped, selectedName: itemName },
      },
      { id: 'kind', label: 'Kind', inline: true, value: filters.kinds?.length === 1 ? filters.kinds[0] : '', options: KIND_OPTIONS, onChange: (v) => setFilter('kind', v || null) },
      {
        id: 'customer',
        label: 'Customer',
        value: filters.customerId ?? '',
        allLabel: 'All customers',
        options: customerOptions,
        onChange: (v) => setFilter('customer', v || null),
        search: { placeholder: 'Name, code, phone or GSTIN', onSearch: setCustomerText, loading: customerSearch.isFetching, total: customerSearch.data?.total, capped: customerSearch.data?.capped, selectedName: customerName },
      },
    ],
    [filters.itemId, filters.kinds, filters.customerId, itemOptions, itemSearch.isFetching, itemSearch.data, itemName, customerOptions, customerSearch.isFetching, customerSearch.data, customerName, setFilter],
  );
  const pills = useMemo(() => rateChangePills(filters, setFilter), [filters, setFilter]);

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Supervisor"
        title="Rate changes"
        subtitle="Every change to a price list, a customer's price, a rate billed off its list and a purchase cost, newest first. Big changes are the ones at or above the book's alert percentage."
        actions={
          mayAck &&
          unseen > 0 && (
            <Button variant="secondary" offline="pause" busy={mark.isPending && 'upTo' in (mark.variables ?? {})} busyLabel="Marking…" onClick={() => void markAll()}>
              <CheckCheck className="h-4 w-4" /> Mark all seen · {listCount(unseen)}
            </Button>
          )
        }
      />
      {!mayAck && <p className="rounded-xl bg-slate-50 px-4 py-2.5 text-sm text-slate-700 ring-1 ring-inset ring-slate-200">Read only: marking changes seen is the supervisor&rsquo;s.</p>}

      {/* One filter strip (29 Nov 2026, the owner's review: a card of three chip rows, two pickers and a date). Seen is the main
          view, as chips. The item and the customer are filters searched on the server as you type (they led the strip as
          pickers of their own until 29 Nov 2026). The kind is one dropdown (several kinds only from an old link, shown as a
          pill); "Big changes only" a switch (an old link's small changes, a pill). */}
      <SearchFilterBar
        filters={facets}
        dates={[
          {
            id: 'changed',
            label: 'Changed',
            placeholder: 'Changed any day',
            value: { from: filters.from ?? '', to: filters.to ?? '' },
            max: today,
            onChange: (r) => setParams((p) => withRateChangeFilter(withRateChangeFilter(p, 'from', r.from || null), 'to', r.to || null), { replace: true }),
          },
        ]}
        toggles={[{ id: 'big', label: 'Big changes only', value: filters.big === true, onChange: (on) => setFilter('big', on ? 'yes' : null) }]}
        chips={rateSeenChips(filters, unseen, (v) => setFilter('seen', v || null))}
        pills={pills}
        onClear={clearFilters}
        keysName="Rate changes"
      />

      <ResultsRegion aria-busy={refreshing || undefined}>
        {error && !data ? (
          <LoadFailed error={error} onRetry={refetch} what="the rate changes" />
        ) : !data ? (
          <SkeletonTable columns={6} rows={8} widths={[1.2, 1, 2.4, 1.6, 1.5, 1.2]} label="Loading the rate changes…" />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={TrendingUp}
            title={filtered ? 'No rate changes match these filters' : 'No rate changes yet'}
            description={filtered ? 'Nothing of this kind, item, customer, size or dates. Clear the filters to see every change.' : 'Changes to price lists, customer prices, invoice rates and purchase costs are listed here as they happen.'}
            {...(filtered ? { actionLabel: 'Clear filters', onAction: clearFilters } : {})}
          />
        ) : (
          <div className="relative space-y-2">
            <PageLoadingIndicator active={refreshing} />
            {mayAck && pageUnseen.length > 0 && (
              <div className="flex justify-end">
                <Button size="sm" variant="ghost" offline="pause" busy={mark.isPending && 'ids' in (mark.variables ?? {}) && (mark.variables as { ids: string[] }).ids.length > 1} busyLabel="Marking…" onClick={() => mark.mutate({ ids: pageUnseen }, { onSuccess: (r) => toast.success(`${countOf(r.marked, 'rate change')} marked seen.`) })}>
                  <Eye className="h-3.5 w-3.5" /> Mark this page seen · {pageUnseen.length}
                </Button>
              </div>
            )}
            <RateChangeRows rows={rows} levelName={levelName} mayAck={mayAck} markingId={mark.isPending && mark.variables && 'ids' in mark.variables && mark.variables.ids.length === 1 ? mark.variables.ids[0] : null} onMark={(r) => mark.mutate({ ids: [r.id] }, { onSuccess: () => toast.success(`${r.itemName}: marked seen.`) })} />
            <Pagination page={pages.page} pageSize={pages.pageSize} total={bar.total} more={bar.more} onPageChange={pages.setPage} onPageSizeChange={pages.setPageSize} noun="rate changes" loading={refreshing} />
          </div>
        )}
      </ResultsRegion>
    </div>
  );
}

/** The kinds as the dropdown lists them, in the log's order. */
const KIND_OPTIONS = RATE_CHANGE_KINDS.map((k) => ({ value: k, label: RATE_CHANGE_KIND_LABEL[k] }));

/**
 * Seen as the list's chips: All, Not seen yet, Seen. The unseen count (the menu badge's figure) is the whole log's, so it is
 * said only while no other filter narrows the list, and never as 0 (still being read, or none left): a 0 would fold the chip
 * under More. Seen has no count from the service.
 */
export function rateSeenChips(f: RateChangeFilters, unseen: number, onChange: (v: string) => void): ChipFacet {
  const others = !!(f.kinds || f.itemId || f.customerId || f.big !== undefined || f.from || f.to);
  return {
    id: 'seen',
    label: 'Seen',
    value: f.seen === undefined ? '' : f.seen ? 'yes' : 'no',
    onChange,
    options: [
      { value: 'no', label: 'Not seen yet', count: others ? null : unseen || null },
      { value: 'yes', label: 'Seen', count: null },
    ],
  };
}

/**
 * Filters an old link can hold that have no control of their own now (29 Nov 2026: the kind became one choice and the size a
 * switch): several kinds at once, and small changes only. Each a pill, removable, cleared with the rest.
 */
export function rateChangePills(f: RateChangeFilters, setFilter: (key: RateChangeFilterKey, value: string | null) => void) {
  const out: { id: string; text: string; onRemove: () => void }[] = [];
  if (f.kinds && f.kinds.length > 1) out.push({ id: 'kinds', text: `Kind: ${f.kinds.map((k) => RATE_CHANGE_KIND_LABEL[k]).join(', ')}`, onRemove: () => setFilter('kind', null) });
  if (f.big === false) out.push({ id: 'small', text: 'Small changes only', onRemove: () => setFilter('big', null) });
  return out;
}

/** The old and new rate: a dash where the change has none (a new or removed customer price). */
const rate = (n: number | null) => (n == null ? '—' : formatRate(n));

/**
 * The log's table. How much the rate moved is said under the rate, so the row and its Mark seen fit a 1280 px screen without
 * scrolling sideways (23 Dec 2026). A purchase cost read without pricing:cost_view says its rates are hidden; with it, each price list's margin
 * at the new cost follows. Mark seen shows on unseen rows to someone holding pricing:rate_changes_ack.
 */
export function RateChangeRows({ rows, mayAck, onMark, markingId = null, levelName = levelWords }: { rows: readonly RateChangeRowView[]; mayAck: boolean; onMark: (r: RateChangeRowView) => void; markingId?: string | null; levelName?: (code: string) => string }) {
  return (
    <TableScroll label="Rate changes" stickyFirst floatingHeader className="card">
      <Table flexMin="11rem">
        <THead>
          <TH width="9rem">When</TH>
          <TH width="7.5rem">Kind</TH>
          <TH>Item</TH>
          <TH numeric width="12rem">
            Rate and change
          </TH>
          <TH width="10rem">Reason</TH>
          <TH width="9.5rem">Seen</TH>
        </THead>
        <TBody>
          {rows.map((r) => (
            <TR key={r.id} className="align-top" hover={false} muted={!!r.seenAt}>
              <TD className="text-xs text-slate-700">
                <div className="whitespace-nowrap">{formatInstant(r.at)}</div>
                <div className="break-words font-medium text-slate-800">by {r.byName}</div>
                <div className="whitespace-nowrap text-slate-500">from {formatBusinessDate(r.effectiveFrom)}</div>
              </TD>
              <TD className="text-xs">
                <div className="font-semibold text-slate-800">{r.kind ? RATE_CHANGE_KIND_LABEL[r.kind] : r.kindRaw}</div>
                {r.priceLevel && <div className="text-slate-600">{levelName(r.priceLevel)}</div>}
              </TD>
              <TD>
                <div className="break-words font-medium text-slate-900">{r.itemName}</div>
                {r.customerName && <div className="break-words text-xs text-slate-600">for {r.customerName}</div>}
                {r.documentRef && <div className="font-mono text-xs text-slate-500">{r.documentRef}</div>}
              </TD>
              <TD numeric>
                {r.ratesHidden ? (
                  <span className="text-xs text-slate-600">Rates hidden: a purchase cost, for those who may see cost</span>
                ) : (
                  <div className="whitespace-nowrap tabular-nums">
                    <span className="text-slate-500">{rate(r.oldRate)}</span> <span aria-label="to">→</span> <b className="text-slate-900">{rate(r.newRate)}</b>
                  </div>
                )}
                <div className="mt-0.5 flex flex-wrap items-center justify-end gap-x-2 gap-y-0.5">
                  {r.big && <Badge tone="amber">Big</Badge>}
                  <span className={cx('whitespace-nowrap font-semibold tabular-nums', (r.pct ?? 0) > 0 ? 'text-emerald-700' : (r.pct ?? 0) < 0 ? 'text-rose-700' : 'text-slate-700')}>{pctWords(r.pct) || '—'}</span>
                </div>
                {r.margins && r.margins.length > 0 && (
                  <ul className="mt-1 space-y-0.5 text-right text-[11px] text-slate-600">
                    {r.margins.map((m) => (
                      <li key={m.level}>
                        {levelName(m.level)}: {m.price == null ? 'no list price' : `${formatRate(m.price)}${m.marginPct == null ? '' : ` · ${m.marginPct.toLocaleString('en-IN', { maximumFractionDigits: 2 })}% margin`}`}
                      </li>
                    ))}
                  </ul>
                )}
              </TD>
              <TD className="break-words text-xs text-slate-700">{r.reason ?? <span className="text-slate-400">—</span>}</TD>
              <TD className="text-xs text-slate-600">
                {r.seenAt ? (
                  <>
                    <div className="break-words font-medium text-slate-800">Seen by {r.seenByName ?? 'someone'}</div>
                    <div className="whitespace-nowrap">{formatInstant(r.seenAt)}</div>
                  </>
                ) : mayAck ? (
                  <Button size="sm" variant="secondary" offline="pause" busy={markingId === r.id} busyLabel="Marking…" onClick={() => onMark(r)}>
                    <Eye className="h-3.5 w-3.5" /> Mark seen<span className="sr-only"> {r.itemName}</span>
                  </Button>
                ) : (
                  <span>Not seen yet</span>
                )}
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </TableScroll>
  );
}
