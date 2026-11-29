// A3: Rules & settings → Price lists (and Purchase → Price lists). One list per price level (0.1.0: the book's own levels, in their
// order) per company. The supervisor or purchase edits a price from a date (today or later),
// sees each item's change history, exports the lists as CSV and imports an edited file (every row checked, previewed,
// then confirmed); the MD views. Customer prices, the levels and the updates at work are in ./prices.
// Tally keeps no price lists: each list starts from the latest sampled rate for that level (else at any
// level) and items never sampled stay blank until a price is entered.
// The lists page on the server: the search (once typing pauses), the filters and the page go to the service, and the
// counts on screen are the service's own.
import { Download, History, Tags, Upload } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { ItemFilters } from '../../components/ItemFilters';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { SectionNav } from '../../components/SectionNav';
import { oneOf as oneOfParam, withParam } from '../../domain/listParams';
import { id, text, useListFilters } from '../../hooks/useListFilters';
import { LoadFailed } from '../../components/messages';
import {
  Badge,
  Button,
  DateField,
  FileButton,
  Modal,
  NumberInput,
  PageHeader,
  Pagination,
  ResultsRegion,
  Select,
  SkeletonTable,
  Table,
  TableScroll,
  TBody,
  TD,
  TH,
  THead,
  TR,
  cx,
} from '../../components/ui';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, usePriceHistory } from '../../hooks/useApi';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { useLevelName } from '../../hooks/usePriceLevels';
import { usePriceListPage } from '../../hooks/useSupervisorPages';
import { csvFileName, downloadCsv } from '../../lib/csv';
import { countOf, formatINR } from '../../lib/format';
import { formatRate, rateOf, rateProblem, rateText, RATE_STEP } from '../../lib/rate';
import { businessToday, formatBusinessDate, formatInstant } from '../../lib/time';
import { DateRangeField, EMPTY_RANGE, formatRange, isRangeSet, type DateRange } from '../../components/DateRangeField';
import { useAdminActions } from '../../hooks/useAdminActions';
import type { ItemFilter } from '../../domain/itemMaster';
import type { PriceImportPreview, PriceListRow } from '../../domain/pricing';
import { toast } from '../../store/toast';
import type { ListLevel } from '../../types';
import { CustomerPrices } from './prices/CustomerPrices';
import { PriceLevels } from './prices/PriceLevels';
import { PriceRefreshes } from './prices/PriceRefreshes';
import { SettingsShell } from './SettingsPage';

type Level = { id: string; code: ListLevel; name: string };
const NO_LEVELS: readonly Level[] = [];

/** Rows a page of the price lists; the service sends at most 100. */
const PAGE_SIZES = [25, 50, 100] as const;
const today = () => businessToday();

const SUBTITLE = "One list per price level for this company. A rate other than the price that applies needs billing's reason; a cut beyond the setting, a line below cost or a large discount waits for the supervisor.";

/** `inSettings`: under Rules & settings (supervisor, MD), with its tabs; else the Purchase desk's own page. */
export default function PriceLists({ inSettings }: { inSettings?: boolean }) {
  // Under Rules & settings these tabs are a second row under the settings tabs; on the purchase desk they are the page's own
  const body = <PriceListsBody tabs={inSettings ? 'secondary' : 'primary'} />;
  return inSettings ? (
    <SettingsShell wide title="Price lists" subtitle={SUBTITLE}>
      {body}
    </SettingsShell>
  ) : (
    <div className="space-y-5">
      <PageHeader eyebrow="Purchase" title="Price lists" subtitle={SUBTITLE} />
      {body}
    </div>
  );
}

const TABS = ['LISTS', 'CUSTOMER', 'LEVELS', 'UPDATES'] as const;
type Tab = (typeof TABS)[number];

function PriceListsBody({ tabs }: { tabs: 'primary' | 'secondary' }) {
  const actor = useActor();
  // The part in the address with its filters (27 Nov 2026), so a refresh or Back keeps the view; another part starts clean
  const [params] = useSearchParams();
  // The page is under Rules & settings and on the Purchase desk: the parts are links on whichever address it has
  const { pathname } = useLocation();
  // Customer prices start from choosing a customer (GET /customers, customer:read), which not every role that reads the
  // price lists holds (purchase's does not): without it the tab is not offered
  const customers = actor.can(DESK_ACCESS.customerRead) && actor.can(DESK_ACCESS.customerPricesView);
  // A Customer prices link opened by someone without that part shows the first part, as the tabs do
  const asked: Tab = oneOfParam(params, 'tab', TABS) || 'LISTS';
  const tab: Tab = asked === 'CUSTOMER' && !customers ? 'LISTS' : asked;
  // The parts as tabs (29 Nov 2026: a switch, which is for views of one list, not for parts of a page); each part in the
  // address (?tab=), another part opening clean as before, and Back returning to the last part
  const sections = useMemo(
    () => [
      { to: pathname, label: 'Level price lists' },
      ...(customers ? [{ to: `${pathname}?tab=CUSTOMER`, label: 'Customer prices' }] : []),
      { to: `${pathname}?tab=LEVELS`, label: 'Price levels' },
      { to: `${pathname}?tab=UPDATES`, label: 'Updates at work' },
    ],
    [pathname, customers],
  );
  return (
    <div className="space-y-5">
      <SectionNav label="Prices" sections={sections} className="" level={tabs} />
      {tab === 'LISTS' && <LevelLists />}
      {tab === 'CUSTOMER' && customers && <CustomerPrices />}
      {tab === 'LEVELS' && <PriceLevels />}
      {tab === 'UPDATES' && <PriceRefreshes />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Level lists
// ---------------------------------------------------------------------------

function LevelLists() {
  const admin = useAdminActions();
  const actor = useActor();
  const canEdit = actor.heldCan(DESK_ACCESS.priceListEdit);
  // The search, brand, category and "No price on" in the address (27 Nov 2026: lost on refresh and Back before)
  const f = useListFilters({ q: text(), brand: id(), category: id(), blank: id() });
  const [, setParams] = useSearchParams();
  const search = f.values.q;
  // One request when typing pauses, not one per key
  const term = useDebouncedValue(search.trim());
  const filter: ItemFilter = { brandId: f.values.brand || undefined, categoryId: f.values.category || undefined };
  const blankOn = f.values.blank as ListLevel | '';
  const [page, setPage] = useState(1);
  const [size, setSize] = useState<number>(PAGE_SIZES[1]);
  const query = useMemo(() => ({ search: term, brandId: filter.brandId, categoryId: filter.categoryId, blankOn: blankOn || undefined }), [term, filter.brandId, filter.categoryId, blankOn]);
  const { data, isLoading, isFetching, error, refetch } = usePriceListPage(query, page, size);
  const levels = data?.levels ?? NO_LEVELS;
  // Each level that has items without a price, with its count ("All items" is the bar's own first choice)
  const blankOptions = useMemo(() => levels.map((l) => ({ value: l.code, label: `No ${l.name} price (${(data?.blank[l.code] ?? 0).toLocaleString('en-IN')})` })), [levels, data?.blank]);
  // The row being edited is read by its id from the latest answer, so the modal shows the prices as saved
  const [editingId, setEditingId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const rows = data?.rows ?? [];
  const matching = data?.matching ?? 0;
  const editing = editingId ? (rows.find((r) => r.item.id === editingId) ?? null) : null;
  // A new search or filter starts again at the first page (and lets go of a row that has left the page)
  const refine = (change: () => void) => {
    change();
    setPage(1);
    setEditingId(null);
  };
  const setFilter = (next: ItemFilter) =>
    refine(() => {
      // Brand and category change one at a time (ItemFilters), but its own "Clear filters" takes both off at once: one write
      if (next.brandId !== filter.brandId && next.categoryId !== filter.categoryId) setParams((p) => withParam(withParam(p, 'brand', next.brandId), 'category', next.categoryId), { replace: true });
      else if (next.brandId !== filter.brandId) f.set('brand', next.brandId ?? '');
      else f.set('category', next.categoryId ?? '');
    });

  const exportCsv = useAction(async () => {
    const csv = await admin.exportPriceCsv();
    const name = csvFileName('price-lists', today());
    downloadCsv(name, csv);
    return name;
  });

  return (
    <div className="space-y-4">
      {/* The shared filter bar (27 Nov 2026; it was a row of its own in a card). Brand and category search the item master
          on the server, so they stay their own pickers, after the bar's filters */}
      <SearchFilterBar
        search={{ value: search, onChange: (v) => refine(() => f.set('q', v)), placeholder: 'Search item, SKU, Tally name or code…', label: 'Search the price list' }}
        filters={[{ id: 'blank', label: 'No price on', value: blankOn, onChange: (v) => refine(() => f.set('blank', v)), allLabel: 'All items', options: blankOptions }]}
        count={{ total: data?.matching, noun: ['item', 'items'], loading: isLoading }}
        onClear={() => refine(f.clear)}
        keysName="Price lists"
        actions={
          <>
            <ItemFilters value={filter} onChange={setFilter} />
            <Button variant="secondary" offline="ok" busy={exportCsv.isPending} busyLabel="Exporting…" onClick={() => exportCsv.mutate(undefined, { onSuccess: (name) => toast.success(`${name} downloaded.`) })}>
              <Download className="h-4 w-4" /> Export CSV
            </Button>
            {canEdit && (
              <Button variant="secondary" onClick={() => setImportOpen(true)}>
                <Upload className="h-4 w-4" /> Import CSV
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {levels.map((l) => (
          <div key={l.code} className="card p-3">
            <div className="text-xs font-medium text-slate-500">{l.name}</div>
            <div className="text-lg font-semibold tabular-nums text-slate-900">
              {((data?.total ?? 0) - (data?.blank[l.code] ?? 0)).toLocaleString('en-IN')} <span className="text-sm font-normal text-slate-500">priced · {(data?.blank[l.code] ?? 0).toLocaleString('en-IN')} blank</span>
            </div>
          </div>
        ))}
      </div>

      {/* The results keep their place while the search and the filters change them: the columns keep their widths, and
          a shorter page never pulls the filter bar up */}
      <ResultsRegion aria-busy={isFetching || undefined}>
        {error && !data ? (
          <LoadFailed error={error} onRetry={refetch} what="the price lists" />
        ) : isLoading ? (
          <SkeletonTable columns={7} rows={8} widths={[2.6, 1, 1, 1, 1, 1, 0.8]} label="Loading the price lists…" />
        ) : rows.length === 0 ? (
          <FilteredEmpty filtered={f.active > 0} noun="items" onClear={() => refine(f.clear)} empty={{ icon: <Tags className="h-7 w-7" />, title: 'No items yet' }} />
        ) : (
          <section className="card overflow-hidden">
            <TableScroll label="Price list items" floatingHeader>
              {/* A book may have up to 20 lists: the table widens with them and scrolls */}
              <Table style={{ minWidth: `${30 + levels.length * 8}rem` }}>
                <THead>
                  <TH>Item</TH>
                  {levels.map((l) => (
                    <TH key={l.code} numeric width="8rem">
                      {l.name}
                    </TH>
                  ))}
                  <TH numeric width="7rem">
                    MRP
                  </TH>
                  <TH width="6.5rem" />
                </THead>
                <TBody>
                  {rows.map((r) => (
                    <TR key={r.item.id} className="align-top">
                      <TD>
                        <div className="font-medium text-slate-900">{r.item.name}</div>
                        <div className="text-xs text-slate-500">
                          {r.item.sku} · {r.item.primaryUom} · GST {r.item.gstRate}%{r.item.brand && ` · ${r.item.brand}`}
                          {r.customerPrices > 0 && <span className="text-indigo-700"> · {countOf(r.customerPrices, 'customer price')}</span>}
                        </div>
                      </TD>
                      {levels.map(({ code: l }) => {
                        const p = r.levels[l];
                        if (!p) return <TD key={l} />;
                        return (
                          // Right-aligned figures; the price stays on one line, the scheduled change below it may wrap
                          <TD key={l} align="right" className="tabular-nums">
                            {p.price != null ? <span className="whitespace-nowrap font-semibold">{formatRate(p.price)}</span> : <span className="text-amber-600">blank</span>}
                            {p.source === 'SAMPLES' && p.sampledAt && <div className="text-[11px] text-slate-400">sampled {formatBusinessDate(p.sampledAt)}</div>}
                            {p.scheduled && (
                              <div className="text-[11px] text-indigo-700">
                                → {formatRate(p.scheduled.price)} from {formatBusinessDate(p.scheduled.effectiveFrom)}
                              </div>
                            )}
                          </TD>
                        );
                      })}
                      <TD numeric className="text-slate-500">
                        {r.item.mrp ? formatINR(r.item.mrp) : '—'}
                      </TD>
                      <TD align="right">
                        <Button size="sm" variant="ghost" offline="ok" onClick={() => setEditingId(r.item.id)}>
                          {canEdit ? 'Edit' : 'History'}
                          <span className="sr-only"> {r.item.name}</span>
                        </Button>
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </TableScroll>
            <div className="border-t border-slate-100 px-4 py-2">
              <Pagination
                page={page}
                pageSize={size}
                total={matching}
                onPageChange={setPage}
                onPageSizeChange={(s) => {
                  setSize(s);
                  setPage(1);
                }}
                pageSizeOptions={PAGE_SIZES}
                loading={isFetching}
                noun="items"
              />
            </div>
          </section>
        )}
      </ResultsRegion>

      <EditPriceModal row={editing} levels={levels} canEdit={canEdit} onClose={() => setEditingId(null)} />
      <ImportModal open={importOpen} onClose={() => setImportOpen(false)} />
    </div>
  );
}

function EditPriceModal({ row, levels, canEdit, onClose }: { row: PriceListRow | null; levels: readonly Level[]; canEdit: boolean; onClose: () => void }) {
  const levelName = useLevelName();
  const admin = useAdminActions();
  const actor = useActor();
  const [chosen, setLevel] = useState<ListLevel>('CASH_AND_CARRY');
  const level = levels.some((l) => l.code === chosen) ? chosen : (levels[0]?.code ?? chosen);
  const [price, setPrice] = useState('');
  const [from, setFrom] = useState(today());
  const [reason, setReason] = useState('');
  const fieldId = useId();
  // The history between two business days (the newest 100 changes in them), asked of the server
  const [changed, setChanged] = useState<DateRange>(EMPTY_RANGE);
  const { data: history } = usePriceHistory(row?.item.id ?? null, changed);
  const save = useAction(() => admin.setListPrice({ itemId: row!.item.id, level, price: rateOf(price)!, effectiveFrom: from, reason }, actor.id));
  const cancelScheduled = useAction((args: { level: ListLevel; effectiveFrom: string }) => admin.cancelScheduledPrice({ itemId: row!.item.id, ...args }, actor.id));
  if (!row) return null;
  const current: PriceListRow['levels'][string] | undefined = row.levels[level];
  const scheduled = levels.filter((l) => row.levels[l.code]?.scheduled);
  const reset = () => {
    setPrice('');
    setReason('');
    setFrom(today());
  };
  return (
    <Modal
      open={!!row}
      onClose={() => {
        reset();
        setChanged(EMPTY_RANGE);
        onClose();
      }}
      size="lg"
      title={row.item.name}
      subtitle={`${row.item.sku}${row.item.tallyName ? ` · Tally ${row.item.tallyName}` : ''}`}
      footer={
        canEdit && (
          <Button
            disabled={!((rateOf(price) ?? 0) > 0) || reason.trim().length < 3}
            busy={save.isPending}
            busyLabel="Saving…"
            onClick={() =>
              save.mutate(undefined, {
                onSuccess: (c) => {
                  toast.success(`${levelName(level)} price ${formatRate(c.newPrice!)} ${c.effectiveFrom === today() ? 'from today' : `from ${formatBusinessDate(c.effectiveFrom!)}`}.`);
                  reset();
                },
              })
            }
          >
            Save price
          </Button>
        )
      }
    >
      <div className="space-y-4 text-sm">
        {canEdit && (
          <div className="grid gap-3 sm:grid-cols-2">
            {/* The list and the date are named by a label beside them, not round them: a click in the open list or the
                calendar must not reach the field again */}
            <div>
              <label htmlFor={`${fieldId}-level`} className="label">
                List
              </label>
              <Select
                id={`${fieldId}-level`}
                value={level}
                onChange={(v) => setLevel(v as ListLevel)}
                options={levels.map((l) => ({ value: l.code, label: `${l.name}: now ${row.levels[l.code]?.price != null ? formatRate(row.levels[l.code].price!) : 'blank'}` }))}
              />
            </div>
            <label>
              <span className="label">New price (₹ per {row.item.primaryUom}, before GST)</span>
              <NumberInput min={0} step={RATE_STEP} className="text-right tabular-nums" value={price} onChange={(e) => setPrice(e.target.value)} placeholder={current?.price != null ? rateText(current.price) : '0.00'} />
              {rateProblem(price) && <span className="mt-1 block text-xs text-rose-700">{rateProblem(price)}</span>}
            </label>
            <div>
              <label htmlFor={`${fieldId}-from`} className="label">
                Effective from
              </label>
              <DateField id={`${fieldId}-from`} min={today()} value={from} onChange={setFrom} />
            </div>
            <label>
              <span className="label">Reason (logged)</span>
              <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Supplier price increase from 1 Dec" />
            </label>
          </div>
        )}
        {scheduled.length > 0 && (
          <div className="space-y-1 rounded-xl bg-indigo-50 px-3 py-2 text-xs text-indigo-900">
            {scheduled.map(({ code: l }) => (
              <div key={l} className="flex items-center justify-between gap-2">
                <span>
                  {levelName(l)}: {formatRate(row.levels[l].scheduled!.price)} from {formatBusinessDate(row.levels[l].scheduled!.effectiveFrom)}
                </span>
                {canEdit && (
                  <Button
                    size="sm"
                    variant="ghost"
                    offline="pause"
                   
                    busy={cancelScheduled.isPending && cancelScheduled.variables?.level === l}
                    busyLabel="Cancelling…"
                    onClick={() =>
                      cancelScheduled.mutate(
                        { level: l, effectiveFrom: row.levels[l].scheduled!.effectiveFrom },
                        { onSuccess: () => toast.info(`${levelName(l)} change from ${formatBusinessDate(row.levels[l].scheduled!.effectiveFrom)} cancelled; the price stays ${row.levels[l].price != null ? formatRate(row.levels[l].price!) : 'blank'}.`) },
                      )
                    }
                  >
                    Cancel change
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
              <History className="h-3.5 w-3.5" /> History
            </div>
            <DateRangeField label="Changed" placeholder="Any day" value={changed} onChange={setChanged} max={today()} className="w-full sm:w-[15.5rem]" />
          </div>
          <ul className="space-y-1 text-xs text-slate-600">
            {history?.origins
              .filter((o) => o.price != null)
              .map((o) => (
                <li key={o.level}>
                  {levelName(o.level)}: started at {formatRate(o.price!)} {o.source === 'SAMPLES' ? `(latest sampled rate${o.sampledAt ? `, ${formatBusinessDate(o.sampledAt)}` : ''})` : o.source === 'SEED' ? '(set at setup)' : ''}
                </li>
              ))}
            {history?.changes.map((c) => (
              <li key={c.id} className="rounded-lg bg-slate-50 px-2 py-1">
                <b>{c.priceLevel ? levelName(c.priceLevel) : `Customer ${c.customerName}`}</b>: {c.oldPrice != null ? formatRate(c.oldPrice) : '—'} → {c.newPrice != null ? formatRate(c.newPrice) : 'removed'}
                {c.effectiveFrom && ` from ${formatBusinessDate(c.effectiveFrom)}`} · {c.source === 'CSV' ? 'CSV import' : 'edit'} by {c.byName.split(' (')[0]}, {formatInstant(c.at)}
                {c.reason && <span className="text-slate-500"> — {c.reason}</span>}
              </li>
            ))}
            {history && history.changes.length === 0 && <li className="text-slate-400">{isRangeSet(changed) ? `No changes ${formatRange(changed, 'text')}.` : 'No changes since the lists were built.'}</li>}
          </ul>
        </div>
      </div>
    </Modal>
  );
}

function ImportModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const levelName = useLevelName();
  const admin = useAdminActions();
  const actor = useActor();
  const [text, setText] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [preview, setPreview] = useState<PriceImportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [checking, setChecking] = useState(false);
  const post = useAction(() => admin.importPriceCsv(text!, reason, actor.id));
  const close = () => {
    setText(null);
    setName('');
    setPreview(null);
    setError(null);
    setReason('');
    onClose();
  };
  const sample = useAction(async () => {
    const fileName = 'price-lists-sample.csv';
    downloadCsv(fileName, await admin.priceSampleCsv());
    return fileName;
  });
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setChecking(true);
    try {
      const t = await file.text();
      setName(file.name);
      setText(t);
      setPreview(await admin.previewPriceCsv(t));
      setError(null);
    } catch (e) {
      setPreview(null);
      setError((e as Error).message);
    } finally {
      setChecking(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={close}
      size="xl"
      title="Import price lists (CSV)"
      subtitle="Export the lists or start from the sample, edit the price columns (blank = leave as it is), optionally add effective_from (YYYY-MM-DD, today or later), then upload."
      footer={
        <Button
          disabled={!preview || preview.invalid > 0 || preview.changes === 0 || reason.trim().length < 3}
          busy={post.isPending}
          busyLabel="Importing…"
          onClick={() =>
            post.mutate(undefined, {
              onSuccess: (r) => {
                toast.success(`${countOf(r.changes, 'price')} changed on ${countOf(r.items, 'item')}.`);
                close();
              },
            })
          }
        >
          Confirm import
        </Button>
      }
    >
      <div className="space-y-3 text-sm">
        <div className="flex flex-wrap gap-2">
          {/* The app's file button: the same file can be chosen again (after fixing it) and is read again; with a mouse a
              CSV can also be dropped on it. Its words name the file already read, so no second name is shown beside it. */}
          <FileButton
            label={name ? `Replace ${name}` : 'Choose a CSV file'}
            accept=".csv,text/csv"
            busy={checking}
            busyLabel="Checking the file…"
            showChosen={false}
            onFiles={([file]) => void pick(file)}
          />
          <Button variant="secondary" offline="ok" busy={sample.isPending} busyLabel="Downloading…" onClick={() => sample.mutate(undefined, { onSuccess: (fileName) => toast.success(`${fileName} downloaded.`) })}>
            <Download className="h-4 w-4" /> Download sample CSV
          </Button>
        </div>
        <p className="text-xs text-slate-500">
          <b>Columns:</b> sku, tally_name or item picks the item (the first one filled in); brand, category and unit are only for reading. The sample uses this book's items with example prices: replace them before uploading.
        </p>
        {error &&<div className="rounded-xl bg-rose-50 px-3 py-2 text-rose-800">{error}</div>}
        {preview && (
          <>
            <div className="flex flex-wrap gap-2">
              <Badge tone="emerald">{countOf(preview.valid, 'row')} read</Badge>
              <Badge tone={preview.invalid ? 'rose' : 'slate'}>{preview.invalid} refused</Badge>
              <Badge tone="indigo">{countOf(preview.changes, 'price change')}</Badge>
              <Badge tone="slate">{preview.unchanged} unchanged</Badge>
            </div>
            {preview.invalid > 0 && <p className="text-rose-700">The file is refused until every row is fixed.</p>}
            {/* No box of its own: the rows scroll with the dialog's body */}
            <TableScroll label="Rows that change a price or are refused" className="rounded-xl border border-slate-200">
              <Table density="compact">
                <THead>
                  <TH>Line</TH>
                  <TH>Item</TH>
                  <TH>Changes / problem</TH>
                </THead>
                <TBody className="text-xs">
                  {preview.rows
                    .filter((r) => !r.ok || r.changes.length)
                    .map((r) => (
                      <TR key={r.line} hover={false} className={cx(!r.ok && 'bg-rose-50')}>
                        <TD className="tabular-nums">{r.line}</TD>
                        <TD>{r.item}</TD>
                        <TD>
                          {r.ok
                            ? r.changes.map((c) => `${levelName(c.level)} ${c.old != null ? formatRate(c.old) : 'blank'} → ${formatRate(c.price)}${c.effectiveFrom !== today() ? ` from ${formatBusinessDate(c.effectiveFrom)}` : ''}`).join(' · ')
                            : <span className="text-rose-700">{r.error}</span>}
                        </TD>
                      </TR>
                    ))}
                </TBody>
              </Table>
            </TableScroll>
            <label className="block">
              <span className="label">Reason for the import (logged)</span>
              <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="November price revision" />
            </label>
          </>
        )}
      </div>
    </Modal>
  );
}
