// A3: Rules & settings → Price lists (and Purchase → Price lists). One list per level — Institutional, Cash & Carry,
// Retail and Lulu ("S" in Tally) — per company. The supervisor or purchase edits a price from a date (today or later),
// sees each item's change history, exports the lists as CSV and imports an edited file (every row checked, previewed,
// then confirmed); the MD views. Customer prices override the level on that customer's orders (the supervisor sets them).
// Tally keeps no price lists: each list starts from the latest sampled rate for that level (else at any
// level) and items never sampled stay blank until a price is entered.
// The lists page on the server: the search (once typing pauses), the filters and the page go to the service, and the
// counts on screen are the service's own.
import { Download, History, Search, Tags, Trash2, Upload, UserRound } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { ItemFilters } from '../../components/ItemFilters';
import { LoadFailed } from '../../components/messages';
import { moreMatches, SearchSelect, type SelectOption } from '../../components/SearchSelect';
import {
  Badge,
  Button,
  DateField,
  EmptyState,
  FileButton,
  Modal,
  NumberInput,
  PageHeader,
  Pagination,
  ResultsRegion,
  Segmented,
  Select,
  SkeletonTable,
  Table,
  TableEmpty,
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
import { useAction, useCustomer, useCustomerPicker, useCustomerPrices, useItems, useItemSearch, usePriceHistory } from '../../hooks/useApi';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { usePriceListPage } from '../../hooks/useSupervisorPages';
import { csvFileName, downloadCsv } from '../../lib/csv';
import { countOf, formatDate, formatDateTime, formatINR } from '../../lib/format';
import { useAdminActions } from '../../hooks/useAdminActions';
import type { ItemFilter } from '../../domain/itemMaster';
import { LEVEL_LABEL, LEVEL_TALLY_LABEL, LIST_LEVELS, type PriceImportPreview, type PriceListRow } from '../../domain/pricing';
import { askNote } from '../../store/noteDialog';
import { toast } from '../../store/toast';
import type { ListLevel } from '../../types';
import { SettingsShell } from './SettingsPage';

/** Rows a page of the price lists; the service sends at most 100. */
const PAGE_SIZES = [25, 50, 100] as const;
const today = () => new Date().toLocaleDateString('en-CA');

const SUBTITLE = "One list per price level for this company. A rate other than the price that applies needs billing's reason; a cut beyond the setting, a line below cost or a large discount waits for the supervisor.";

/** `inSettings`: under Rules & settings (supervisor, MD), with its tabs; else the Purchase desk's own page. */
export default function PriceLists({ inSettings }: { inSettings?: boolean }) {
  const body = <PriceListsBody />;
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

function PriceListsBody() {
  const actor = useActor();
  const [tab, setTab] = useState<'LISTS' | 'CUSTOMER'>('LISTS');
  // Customer prices start from choosing a customer (GET /customers, customer:read), which not every role that reads the
  // price lists holds (purchase's does not): without it the tab is not offered
  if (!actor.can(DESK_ACCESS.customerRead)) return <LevelLists />;
  return (
    <div className="space-y-5">
      <Segmented<'LISTS' | 'CUSTOMER'>
        value={tab}
        onChange={setTab}
        options={[
          { value: 'LISTS', label: 'Level price lists' },
          { value: 'CUSTOMER', label: 'Customer prices' },
        ]}
      />
      {tab === 'LISTS' ? <LevelLists /> : <CustomerPrices />}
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
  const [search, setSearch] = useState('');
  // One request when typing pauses, not one per key
  const term = useDebouncedValue(search.trim());
  const [filter, setFilter] = useState<ItemFilter>({});
  const [blankOn, setBlankOn] = useState<ListLevel | ''>('');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState<number>(PAGE_SIZES[1]);
  // The brand and category choices come from the item master the desk already holds; the filters go to the service
  const { data: items = [] } = useItems('');
  const query = useMemo(() => ({ search: term, brand: filter.brand, category: filter.category, blankOn: blankOn || undefined }), [term, filter.brand, filter.category, blankOn]);
  const { data, isLoading, isFetching, error, refetch } = usePriceListPage(query, page, size);
  // "All items", then each level that has items without a price, with its count
  const blankOptions = useMemo(
    () => [{ value: '', label: 'All items' }, ...LIST_LEVELS.map((l) => ({ value: l, label: `No ${LEVEL_LABEL[l]} price (${(data?.blank[l] ?? 0).toLocaleString('en-IN')})` }))],
    [data?.blank],
  );
  // The row being edited is read by its id from the latest answer, so the modal shows the prices as saved
  const [editingId, setEditingId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const rows = data?.rows ?? [];
  const matching = data?.matching ?? 0;
  const editing = editingId ? (rows.find((r) => r.item.id === editingId) ?? null) : null;
  // A new search or filter starts again at the first page (and lets go of a row that has left the page)
  const refine =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setPage(1);
      setEditingId(null);
    };

  const exportCsv = useAction(async () => {
    const csv = await admin.exportPriceCsv();
    const name = csvFileName('price-lists', today());
    downloadCsv(name, csv);
    return name;
  });

  return (
    <div className="space-y-4">
      <section className="card flex flex-wrap items-center gap-2 p-4">
        <label className="relative min-w-[14rem] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input type="search" className="input pl-9" aria-label="Search the price list" placeholder="Search item, SKU, Tally name or code…" value={search} onChange={(e) => refine(setSearch)(e.target.value)} />
        </label>
        <ItemFilters items={items} value={filter} onChange={refine(setFilter)} />
        <Select ariaLabel="No price on" className="h-9 w-auto py-1 text-sm" value={blankOn} options={blankOptions} onChange={(v) => refine(setBlankOn)(v as ListLevel | '')} />
        <div className="ml-auto flex flex-wrap gap-2">
          <Button variant="secondary" offline="ok" busy={exportCsv.isPending} busyLabel="Exporting…" onClick={() => exportCsv.mutate(undefined, { onSuccess: (name) => toast.success(`${name} downloaded.`) })}>
            <Download className="h-4 w-4" /> Export CSV
          </Button>
          {canEdit && (
            <Button variant="secondary" onClick={() => setImportOpen(true)}>
              <Upload className="h-4 w-4" /> Import CSV
            </Button>
          )}
        </div>
      </section>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {LIST_LEVELS.map((l) => (
          <div key={l} className="card p-3">
            <div className="text-xs font-medium text-slate-500">
              {LEVEL_LABEL[l]} {LEVEL_TALLY_LABEL[l] && <span className="text-slate-400">· Tally “{LEVEL_TALLY_LABEL[l]}”</span>}
            </div>
            <div className="text-lg font-semibold tabular-nums text-slate-900">
              {((data?.total ?? 0) - (data?.blank[l] ?? 0)).toLocaleString('en-IN')} <span className="text-sm font-normal text-slate-500">priced · {(data?.blank[l] ?? 0).toLocaleString('en-IN')} blank</span>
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
          <EmptyState icon={<Tags className="h-7 w-7" />} title="No items match" hint="Clear the search or the filters." />
        ) : (
          <section className="card overflow-hidden">
            <TableScroll label="Price list items" floatingHeader>
              <Table className="min-w-[940px]">
                <THead>
                  <TH>Item</TH>
                  {LIST_LEVELS.map((l) => (
                    <TH key={l} numeric width="8rem">
                      {LEVEL_LABEL[l]}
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
                      {LIST_LEVELS.map((l) => {
                        const p = r.levels[l];
                        return (
                          // Right-aligned figures; the price stays on one line, the scheduled change below it may wrap
                          <TD key={l} align="right" className="tabular-nums">
                            {p.price != null ? <span className="whitespace-nowrap font-semibold">{formatINR(p.price)}</span> : <span className="text-amber-600">blank</span>}
                            {p.source === 'SAMPLES' && p.sampledAt && <div className="text-[11px] text-slate-400">sampled {formatDate(p.sampledAt)}</div>}
                            {p.scheduled && (
                              <div className="text-[11px] text-indigo-700">
                                → {formatINR(p.scheduled.price)} from {formatDate(p.scheduled.effectiveFrom)}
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

      <EditPriceModal row={editing} canEdit={canEdit} onClose={() => setEditingId(null)} />
      <ImportModal open={importOpen} onClose={() => setImportOpen(false)} />
    </div>
  );
}

function EditPriceModal({ row, canEdit, onClose }: { row: PriceListRow | null; canEdit: boolean; onClose: () => void }) {
  const admin = useAdminActions();
  const actor = useActor();
  const [level, setLevel] = useState<ListLevel>('Cash & Carry');
  const [price, setPrice] = useState('');
  const [from, setFrom] = useState(today());
  const [reason, setReason] = useState('');
  const fieldId = useId();
  const { data: history } = usePriceHistory(row?.item.id ?? null);
  const save = useAction(() => admin.setListPrice({ itemId: row!.item.id, level, price: Number(price), effectiveFrom: from, reason }, actor.id));
  const cancelScheduled = useAction((args: { level: ListLevel; effectiveFrom: string }) => admin.cancelScheduledPrice({ itemId: row!.item.id, ...args }, actor.id));
  if (!row) return null;
  const current = row.levels[level];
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
        onClose();
      }}
      size="lg"
      title={row.item.name}
      subtitle={`${row.item.sku}${row.item.tallyName ? ` · Tally ${row.item.tallyName}` : ''}`}
      footer={
        canEdit && (
          <Button
            disabled={!(Number(price) > 0) || reason.trim().length < 3}
            busy={save.isPending}
            busyLabel="Saving…"
            onClick={() =>
              save.mutate(undefined, {
                onSuccess: (c) => {
                  toast.success(`${LEVEL_LABEL[level]} price ${formatINR(c.newPrice!)} ${c.effectiveFrom === today() ? 'from today' : `from ${formatDate(c.effectiveFrom!)}`}.`);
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
                options={LIST_LEVELS.map((l) => ({ value: l, label: `${LEVEL_LABEL[l]} — now ${row.levels[l].price != null ? formatINR(row.levels[l].price!) : 'blank'}` }))}
              />
            </div>
            <label>
              <span className="label">New price (₹ per {row.item.primaryUom}, before GST)</span>
              <NumberInput min={0} step="0.01" className="text-right tabular-nums" value={price} onChange={(e) => setPrice(e.target.value)} placeholder={current.price != null ? current.price.toFixed(2) : '0.00'} />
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
        {LIST_LEVELS.some((l) => row.levels[l].scheduled) && (
          <div className="space-y-1 rounded-xl bg-indigo-50 px-3 py-2 text-xs text-indigo-900">
            {LIST_LEVELS.filter((l) => row.levels[l].scheduled).map((l) => (
              <div key={l} className="flex items-center justify-between gap-2">
                <span>
                  {LEVEL_LABEL[l]}: {formatINR(row.levels[l].scheduled!.price)} from {formatDate(row.levels[l].scheduled!.effectiveFrom)}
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
                        { onSuccess: () => toast.info(`${LEVEL_LABEL[l]} change from ${formatDate(row.levels[l].scheduled!.effectiveFrom)} cancelled; the price stays ${row.levels[l].price != null ? formatINR(row.levels[l].price!) : 'blank'}.`) },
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
          <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
            <History className="h-3.5 w-3.5" /> History
          </div>
          <ul className="space-y-1 text-xs text-slate-600">
            {history?.origins
              .filter((o) => o.price != null)
              .map((o) => (
                <li key={o.level}>
                  {LEVEL_LABEL[o.level]}: started at {formatINR(o.price!)} {o.source === 'SAMPLES' ? `(latest sampled rate${o.sampledAt ? `, ${formatDate(o.sampledAt)}` : ''})` : o.source === 'SEED' ? '(set at setup)' : ''}
                </li>
              ))}
            {history?.changes.map((c) => (
              <li key={c.id} className="rounded-lg bg-slate-50 px-2 py-1">
                <b>{c.priceLevel ? LEVEL_LABEL[c.priceLevel] : `Customer ${c.customerName}`}</b>: {c.oldPrice != null ? formatINR(c.oldPrice) : '—'} → {c.newPrice != null ? formatINR(c.newPrice) : 'removed'}
                {c.effectiveFrom && ` from ${formatDate(c.effectiveFrom)}`} · {c.source === 'CSV' ? 'CSV import' : 'edit'} by {c.byName.split(' (')[0]}, {formatDateTime(c.at)}
                {c.reason && <span className="text-slate-500"> — {c.reason}</span>}
              </li>
            ))}
            {history && history.changes.length === 0 && <li className="text-slate-400">No changes since the lists were built.</li>}
          </ul>
        </div>
      </div>
    </Modal>
  );
}

function ImportModal({ open, onClose }: { open: boolean; onClose: () => void }) {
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
                            ? r.changes.map((c) => `${LEVEL_LABEL[c.level]} ${c.old != null ? formatINR(c.old) : 'blank'} → ${formatINR(c.price)}${c.effectiveFrom !== today() ? ` from ${formatDate(c.effectiveFrom)}` : ''}`).join(' · ')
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

// ---------------------------------------------------------------------------
// Customer prices
// ---------------------------------------------------------------------------

function CustomerPrices() {
  const admin = useAdminActions();
  const actor = useActor();
  const canEdit = actor.heldCan(DESK_ACCESS.customerPrices);
  const fieldId = useId();
  // Customers and items are searched on the server as you type (one page of matches per pause), never read whole
  const [customerText, setCustomerText] = useState('');
  const customerSearch = useCustomerPicker(customerText);
  const customerOptions = useMemo<SelectOption[]>(
    () => (customerSearch.data?.rows ?? []).map((c) => ({ value: c.id, label: c.name, hint: [c.code, c.area].filter(Boolean).join(' · ') || undefined })),
    [customerSearch.data],
  );
  const [customerId, setCustomerId] = useState<string | null>(null);
  // The chosen customer by id (its price level), whatever the last search found
  const customerQuery = useCustomer(customerId);
  const customer = customerQuery.data ?? null;
  const pricesQuery = useCustomerPrices(customerId);
  const rows = pricesQuery.data ?? [];
  const [item, setItem] = useState<{ id: string; name: string; sku: string } | null>(null);
  const [itemText, setItemText] = useState('');
  const itemSearch = useItemSearch(itemText, canEdit && !!customer);
  const itemOptions = useMemo<SelectOption[]>(
    () => (itemSearch.data?.rows ?? []).map((i) => ({ value: i.id, label: i.name, hint: [i.sku, i.shortCode].filter(Boolean).join(' · ') || undefined })),
    [itemSearch.data],
  );
  const [price, setPrice] = useState('');
  const [reason, setReason] = useState('');
  const save = useAction((args: { itemId: string; price: number; reason: string }) => admin.setCustomerPrice({ customerId, ...args }, actor.id));
  const remove = useAction((args: { itemId: string; reason: string }) => admin.removeCustomerPrice({ customerId, ...args }, actor.id));

  /** Edit = the add form below, filled in (saving replaces the customer's price for that item). */
  const edit = (row: { itemId: string; item: { name: string; sku: string } }, current: number) => {
    setItem({ id: row.itemId, name: row.item.name, sku: row.item.sku });
    setPrice(String(current));
    setReason('');
  };
  const pickItem = (id: string) => {
    const found = itemSearch.data?.rows.find((i) => i.id === id);
    setItem(found ? { id: found.id, name: found.name, sku: found.sku } : null);
  };

  return (
    <div className="space-y-4">
      <section className="card space-y-3 p-4">
        {/* The label sits beside the field, not around it: a click in the open list must not reach the field again */}
        <label htmlFor={`${fieldId}-customer`} className="label">
          Customer
        </label>
        <SearchSelect
          id={`${fieldId}-customer`}
          value={customerId ?? ''}
          onChange={(id) => setCustomerId(id || null)}
          options={customerOptions}
          onSearch={setCustomerText}
          loading={customerSearch.isFetching}
          more={moreMatches(customerOptions.length, customerSearch.data?.total)}
          selectedLabel={customer?.name}
          searchPlaceholder="Name, code, phone or GSTIN"
          placeholder="Search a customer…"
        />
        {customerQuery.error && <LoadFailed error={customerQuery.error} onRetry={customerQuery.refetch} what="this customer" />}
        {customer && (
          <p className="text-xs text-slate-500">
            {customer.name}'s orders use these prices before the {LEVEL_LABEL[customer.defaultPriceLevel]} list. Each starts from the rate they were most often billed, until it is changed here.
          </p>
        )}
      </section>

      {/* Choosing another customer changes the rows: they keep their place and their columns */}
      {customerId && (
        <ResultsRegion aria-busy={pricesQuery.isFetching || undefined}>
          {customer && pricesQuery.error && !pricesQuery.data && <LoadFailed error={pricesQuery.error} onRetry={pricesQuery.refetch} what={`${customer.name}'s prices`} />}
          {customer && pricesQuery.isLoading && <SkeletonTable columns={5} rows={4} widths={[2.4, 1, 1, 1.6, 0.8]} tableOnly label={`Loading ${customer.name}'s prices…`} />}
          {customer && pricesQuery.data && (
            <section className="card overflow-hidden">
              <TableScroll label="Customer prices">
                <Table className="min-w-[54rem]">
                  <THead>
                    <TH>Item</TH>
                    <TH numeric width="8.5rem">
                      Customer price
                    </TH>
                    <TH numeric width="8.5rem">
                      {LEVEL_LABEL[customer.defaultPriceLevel]} list
                    </TH>
                    <TH width="15rem">Source</TH>
                    <TH width="8rem" />
                  </THead>
                  <TBody>
                    {rows.length === 0 && <TableEmpty colSpan={5} icon={UserRound} title="No customer prices" description="The level list applies to this customer." />}
                    {rows.map((r) => (
                      <TR key={r.id}>
                        <TD>
                          <div className="font-medium text-slate-900">{r.item.name}</div>
                          <div className="text-xs text-slate-500">{r.item.sku}</div>
                        </TD>
                        <TD numeric className="font-semibold">
                          {formatINR(r.unitPrice)}
                        </TD>
                        <TD numeric className="text-slate-500">
                          {r.levelPrice != null ? formatINR(r.levelPrice) : 'blank'}
                        </TD>
                        <TD className="text-xs text-slate-600">
                          {r.source === 'SAMPLES'
                            ? `Most frequent sampled rate: ${r.sampleCount}× , last ${r.lastDate ? formatDate(r.lastDate) : '—'}${r.levelLabel ? ` (${r.levelLabel})` : ''}`
                            : r.source === 'SEED'
                              ? 'Set at setup'
                              : `Set by staff ${formatDateTime(r.updatedAt)}`}
                        </TD>
                        <TD align="right">
                          {canEdit && (
                            <div className="flex justify-end gap-1">
                              <Button size="sm" variant="ghost" onClick={() => edit(r, r.unitPrice)}>
                                Edit<span className="sr-only"> {r.item.name}</span>
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="text-rose-600"
                                aria-label="Remove customer price"
                                offline="pause"
                               
                                busy={remove.isPending && remove.variables?.itemId === r.itemId}
                                busyLabel={<span className="sr-only">Removing…</span>}
                                onClick={async () => {
                                  const why = await askNote({ title: `Remove ${customer.name}'s price for ${r.item.name}?`, message: `The ${LEVEL_LABEL[customer.defaultPriceLevel]} list price applies again.`, label: 'Reason', confirmLabel: 'Remove', tone: 'danger' });
                                  if (why)
                                    remove.mutate(
                                      { itemId: r.itemId, reason: why },
                                      { onSuccess: () => toast.info(`${customer.name}'s price for ${r.item.name} removed; the ${LEVEL_LABEL[customer.defaultPriceLevel]} list price applies again.`) },
                                    );
                                }}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          )}
                        </TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </TableScroll>
              {canEdit && (
                <div className="grid gap-2 border-t border-slate-100 p-4 sm:grid-cols-[minmax(0,2fr)_8rem_minmax(0,2fr)_auto] sm:items-end">
                  <div>
                    <label htmlFor={`${fieldId}-item`} className="label">
                      Add or change a customer price
                    </label>
                    <SearchSelect
                      id={`${fieldId}-item`}
                      value={item?.id ?? ''}
                      onChange={pickItem}
                      options={itemOptions}
                      onSearch={setItemText}
                      loading={itemSearch.isFetching}
                      more={moreMatches(itemOptions.length, itemSearch.data?.total)}
                      selectedLabel={item ? `${item.sku} — ${item.name}` : undefined}
                      searchPlaceholder="Name, SKU, brand or code"
                      placeholder="Item…"
                    />
                  </div>
                  <label>
                    <span className="label">Price</span>
                    <NumberInput min={0} step="0.01" className="text-right" value={price} onChange={(e) => setPrice(e.target.value)} />
                  </label>
                  <label>
                    <span className="label">Reason</span>
                    <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Annual contract rate" />
                  </label>
                  <Button
                    disabled={!item || !(Number(price) > 0) || reason.trim().length < 3}
                    busy={save.isPending}
                    busyLabel="Saving…"
                    onClick={() =>
                      save.mutate(
                        { itemId: item!.id, price: Number(price), reason },
                        {
                          onSuccess: () => {
                            toast.success(`${item!.name}: customer price ${formatINR(Number(price))}.`);
                            setItem(null);
                            setPrice('');
                            setReason('');
                          },
                        },
                      )
                    }
                  >
                    Save
                  </Button>
                </div>
              )}
              {!canEdit && <p className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500">Only the supervisor adds, edits or removes customer prices.</p>}
            </section>
          )}
        </ResultsRegion>
      )}
    </div>
  );
}
