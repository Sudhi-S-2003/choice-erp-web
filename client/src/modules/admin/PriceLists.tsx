// A3: Rules & settings → Price lists (and Purchase → Price lists). One list per level — Institutional, Cash & Carry,
// Retail and Lulu ("S" in Tally) — per company. The supervisor or purchase edits a price from a date (today or later),
// sees each item's change history, exports the lists as CSV and imports an edited file (every row checked, previewed,
// then confirmed); the MD views. Customer prices override the level on that customer's orders (the supervisor sets them).
// Tally keeps no price lists: in real mode each list starts from the latest sampled rate for that level (else at any
// level) and items never sampled stay blank until a price is entered.
import { Download, History, Search, Tags, Trash2, Upload, UserRound } from 'lucide-react';
import { useRef, useState } from 'react';
import { Combobox, tokenMatch } from '../../components/Combobox';
import { ItemFilters } from '../../components/ItemFilters';
import { Badge, Button, EmptyState, Modal, PageHeader, Segmented, cx } from '../../components/ui';
import { DEMO_ACCESS } from '../../data/demoAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useCustomerPrices, useCustomers, useItems, usePriceHistory, usePriceLists } from '../../hooks/useApi';
import { csvFileName, downloadCsv } from '../../lib/csv';
import { formatDate, formatDateTime, formatINR } from '../../lib/format';
import { api } from '../../services/api';
import type { ItemFilter } from '../../services/itemMaster';
import { LEVEL_LABEL, LEVEL_TALLY_LABEL, LIST_LEVELS, type PriceImportPreview, type PriceListRow } from '../../services/pricing';
import type { CustomerView, ItemView } from '../../services/views';
import { askNote } from '../../store/noteDialog';
import { toast } from '../../store/toast';
import type { ListLevel } from '../../types';
import { SettingsShell } from './SettingsPage';

const SHOWN = 150;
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
      <PageHeader eyebrow="Purchase · A3" title="Price lists" subtitle={SUBTITLE} />
      {body}
    </div>
  );
}

function PriceListsBody() {
  const [tab, setTab] = useState<'LISTS' | 'CUSTOMER'>('LISTS');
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
  const actor = useActor();
  const canEdit = actor.heldCan(DEMO_ACCESS.priceListEdit);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<ItemFilter>({});
  const [blankOn, setBlankOn] = useState<ListLevel | ''>('');
  const { data: items = [] } = useItems('');
  const { data } = usePriceLists({ search, brand: filter.brand, category: filter.category, blankOn: blankOn || undefined });
  const [editing, setEditing] = useState<PriceListRow | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const rows = data?.rows ?? [];

  const exportCsv = async () => {
    const csv = await api.exportPriceCsv();
    const name = csvFileName('price-lists', today());
    downloadCsv(name, csv);
    toast.success(`${name} downloaded.`);
  };

  return (
    <div className="space-y-4">
      <section className="card flex flex-wrap items-center gap-2 p-4">
        <label className="relative min-w-[14rem] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="Search item, SKU, Tally name or code…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <ItemFilters items={items} value={filter} onChange={setFilter} />
        <select aria-label="No price on" className="input h-9 w-auto py-1 text-sm" value={blankOn} onChange={(e) => setBlankOn(e.target.value as ListLevel | '')}>
          <option value="">All items</option>
          {LIST_LEVELS.map((l) => (
            <option key={l} value={l}>
              No {LEVEL_LABEL[l]} price ({data?.blank[l] ?? 0})
            </option>
          ))}
        </select>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button variant="secondary" offline="ok" onClick={exportCsv}>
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
              {(data?.total ?? 0) - (data?.blank[l] ?? 0)} <span className="text-sm font-normal text-slate-500">priced · {data?.blank[l] ?? 0} blank</span>
            </div>
          </div>
        ))}
      </div>

      {rows.length === 0 ? (
        <EmptyState icon={<Tags className="h-7 w-7" />} title="No items match" hint="Clear the search or the filters." />
      ) : (
        <section className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="table-head">
                <tr>
                  <th className="px-4 py-2.5">Item</th>
                  {LIST_LEVELS.map((l) => (
                    <th key={l} className="px-2 py-2.5 text-right">
                      {LEVEL_LABEL[l]}
                    </th>
                  ))}
                  <th className="px-2 py-2.5 text-right">MRP</th>
                  <th className="w-24 px-3" />
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, SHOWN).map((r) => (
                  <tr key={r.item.id} className="border-t border-slate-100 align-top">
                    <td className="px-4 py-2">
                      <div className="font-medium text-slate-900">{r.item.name}</div>
                      <div className="text-xs text-slate-500">
                        {r.item.sku} · {r.item.primaryUom} · GST {r.item.gstRate}%{r.item.brand && ` · ${r.item.brand}`}
                        {r.customerPrices > 0 && <span className="text-indigo-700"> · {r.customerPrices} customer price(s)</span>}
                      </div>
                    </td>
                    {LIST_LEVELS.map((l) => {
                      const p = r.levels[l];
                      return (
                        <td key={l} className="px-2 py-2 text-right tabular-nums">
                          {p.price != null ? <span className="font-semibold">{p.price.toFixed(2)}</span> : <span className="text-amber-600">blank</span>}
                          {p.source === 'SAMPLES' && p.sampledAt && <div className="text-[11px] text-slate-400">sampled {formatDate(p.sampledAt)}</div>}
                          {p.scheduled && (
                            <div className="text-[11px] text-indigo-700">
                              → {p.scheduled.price.toFixed(2)} from {formatDate(p.scheduled.effectiveFrom)}
                            </div>
                          )}
                        </td>
                      );
                    })}
                    <td className="px-2 py-2 text-right tabular-nums text-slate-500">{r.item.mrp ? r.item.mrp.toFixed(2) : '—'}</td>
                    <td className="px-3 py-2 text-right">
                      <Button size="sm" variant="ghost" offline="ok" onClick={() => setEditing(r)}>
                        {canEdit ? 'Edit' : 'History'}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length > SHOWN && <div className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500">Showing {SHOWN} of {rows.length}: search or filter to narrow the rest.</div>}
        </section>
      )}

      <EditPriceModal row={editing} canEdit={canEdit} onClose={() => setEditing(null)} />
      <ImportModal open={importOpen} onClose={() => setImportOpen(false)} />
    </div>
  );
}

function EditPriceModal({ row, canEdit, onClose }: { row: PriceListRow | null; canEdit: boolean; onClose: () => void }) {
  const actor = useActor();
  const [level, setLevel] = useState<ListLevel>('Cash & Carry');
  const [price, setPrice] = useState('');
  const [from, setFrom] = useState(today());
  const [reason, setReason] = useState('');
  const { data: history } = usePriceHistory(row?.item.id ?? null);
  const save = useAction(() => api.setListPrice({ itemId: row!.item.id, level, price: Number(price), effectiveFrom: from, reason }, actor.id));
  const cancelScheduled = useAction((args: { level: ListLevel; effectiveFrom: string }) => api.cancelScheduledPrice({ itemId: row!.item.id, ...args }, actor.id));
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
            disabled={!(Number(price) > 0) || reason.trim().length < 3 || save.isPending}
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
            <label>
              <span className="label">List</span>
              <select className="input" value={level} onChange={(e) => setLevel(e.target.value as ListLevel)}>
                {LIST_LEVELS.map((l) => (
                  <option key={l} value={l}>
                    {LEVEL_LABEL[l]} — now {row.levels[l].price != null ? formatINR(row.levels[l].price!) : 'blank'}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="label">New price (₹ per {row.item.primaryUom}, before GST)</span>
              <input type="number" min={0} step="0.01" className="input text-right tabular-nums" value={price} onChange={(e) => setPrice(e.target.value)} placeholder={current.price != null ? current.price.toFixed(2) : '0.00'} />
            </label>
            <label>
              <span className="label">Effective from</span>
              <input type="date" className="input" min={today()} value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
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
                  <Button size="sm" variant="ghost" onClick={() => cancelScheduled.mutate({ level: l, effectiveFrom: row.levels[l].scheduled!.effectiveFrom }, { onSuccess: () => toast.info('Scheduled change cancelled.') })}>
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
                  {LEVEL_LABEL[o.level]}: started at {formatINR(o.price!)} {o.source === 'SAMPLES' ? `(latest sampled rate${o.sampledAt ? `, ${formatDate(o.sampledAt)}` : ''})` : o.source === 'SEED' ? '(demo seed)' : ''}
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
  const actor = useActor();
  const fileRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [preview, setPreview] = useState<PriceImportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const post = useAction(() => api.importPriceCsv(text!, reason, actor.id));
  const close = () => {
    setText(null);
    setPreview(null);
    setError(null);
    setReason('');
    onClose();
  };
  const downloadSample = async () => {
    const sample = 'price-lists-sample.csv';
    downloadCsv(sample, await api.priceSampleCsv());
    toast.success(`${sample} downloaded.`);
  };
  const pick = async (file: File | undefined) => {
    if (!file) return;
    const t = await file.text();
    setName(file.name);
    setText(t);
    try {
      setPreview(await api.previewPriceCsv(t));
      setError(null);
    } catch (e) {
      setPreview(null);
      setError((e as Error).message);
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
          disabled={!preview || preview.invalid > 0 || preview.changes === 0 || reason.trim().length < 3 || post.isPending}
          onClick={() =>
            post.mutate(undefined, {
              onSuccess: (r) => {
                toast.success(`${r.changes} price(s) changed on ${r.items} item(s).`);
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
        <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => void pick(e.target.files?.[0])} />
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => fileRef.current?.click()}>
            <Upload className="h-4 w-4" /> {name ? `Replace ${name}` : 'Choose a CSV file'}
          </Button>
          <Button variant="secondary" offline="ok" onClick={() => void downloadSample()}>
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
              <Badge tone="emerald">{preview.valid} row(s) read</Badge>
              <Badge tone={preview.invalid ? 'rose' : 'slate'}>{preview.invalid} refused</Badge>
              <Badge tone="indigo">{preview.changes} price change(s)</Badge>
              <Badge tone="slate">{preview.unchanged} unchanged</Badge>
            </div>
            {preview.invalid > 0 && <p className="text-rose-700">The file is refused until every row is fixed.</p>}
            <div className="max-h-72 overflow-auto rounded-xl border border-slate-200">
              <table className="w-full text-xs">
                <thead className="table-head sticky top-0">
                  <tr>
                    <th className="px-3 py-1.5">Line</th>
                    <th className="px-2">Item</th>
                    <th className="px-2">Changes / problem</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows
                    .filter((r) => !r.ok || r.changes.length)
                    .map((r) => (
                      <tr key={r.line} className={cx('border-t border-slate-100', !r.ok && 'bg-rose-50')}>
                        <td className="px-3 py-1 tabular-nums">{r.line}</td>
                        <td className="px-2 py-1">{r.item}</td>
                        <td className="px-2 py-1">
                          {r.ok
                            ? r.changes.map((c) => `${LEVEL_LABEL[c.level]} ${c.old != null ? c.old.toFixed(2) : 'blank'} → ${c.price.toFixed(2)}${c.effectiveFrom !== today() ? ` from ${c.effectiveFrom}` : ''}`).join(' · ')
                            : <span className="text-rose-700">{r.error}</span>}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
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
  const actor = useActor();
  const canEdit = actor.heldCan(DEMO_ACCESS.customerPrices);
  const { data: customers = [] } = useCustomers('');
  const { data: items = [] } = useItems('');
  const [customerId, setCustomerId] = useState<string | null>(null);
  const customer = customers.find((c) => c.id === customerId) ?? null;
  const { data: rows = [] } = useCustomerPrices(customerId);
  const [item, setItem] = useState<ItemView | null>(null);
  const [price, setPrice] = useState('');
  const [reason, setReason] = useState('');
  const save = useAction((args: { itemId: string; price: number; reason: string }) => api.setCustomerPrice({ customerId, ...args }, actor.id));
  const remove = useAction((args: { itemId: string; reason: string }) => api.removeCustomerPrice({ customerId, ...args }, actor.id));
  
  /** Edit = the add form below, filled in (saving replaces the customer's price for that item). */
  const edit = (itemId: string, current: number) => {
    setItem(items.find((i) => i.id === itemId) ?? null);
    setPrice(String(current));
    setReason('');
  };

  return (
    <div className="space-y-4">
      <section className="card space-y-3 p-4">
        <span className="label">Customer</span>
        <Combobox<CustomerView>
          options={customers}
          value={customer}
          getKey={(c) => c.id}
          getLabel={(c) => c.name}
          filter={(c, q) => tokenMatch(q, c.name, c.code, c.phone, c.gstin)}
          onSelect={(c) => setCustomerId(c.id)}
          placeholder="Search a customer…"
          renderOption={(c) => (
            <div className="flex justify-between gap-2">
              <span className="font-semibold">{c.name}</span>
              <span className="text-xs text-slate-500">{c.code}</span>
            </div>
          )}
        />
        {customer && (
          <p className="text-xs text-slate-500">
            {customer.name}'s orders use these prices before the {LEVEL_LABEL[customer.defaultPriceLevel]} list. In real data each starts from their most frequent sampled rate.
          </p>
        )}
      </section>

      {customer && (
        <section className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="table-head">
                <tr>
                  <th className="px-4 py-2.5">Item</th>
                  <th className="px-2 py-2.5 text-right">Customer price</th>
                  <th className="px-2 py-2.5 text-right">{LEVEL_LABEL[customer.defaultPriceLevel]} list</th>
                  <th className="px-2 py-2.5">Source</th>
                  <th className="w-36 px-3" />
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                      <UserRound className="mx-auto mb-1 h-5 w-5" /> No customer prices: the level list applies.
                    </td>
                  </tr>
                )}
                {rows.map((r) => (
                  <tr key={r.id} className="border-t border-slate-100">
                    <td className="px-4 py-2">
                      <div className="font-medium text-slate-900">{r.item.name}</div>
                      <div className="text-xs text-slate-500">{r.item.sku}</div>
                    </td>
                    <td className="px-2 py-2 text-right font-semibold tabular-nums">{r.unitPrice.toFixed(2)}</td>
                    <td className="px-2 py-2 text-right tabular-nums text-slate-500">{r.levelPrice != null ? r.levelPrice.toFixed(2) : 'blank'}</td>
                    <td className="px-2 py-2 text-xs text-slate-600">
                      {r.source === 'SAMPLES'
                        ? `Most frequent sampled rate: ${r.sampleCount}× , last ${r.lastDate ? formatDate(r.lastDate) : '—'}${r.levelLabel ? ` (${r.levelLabel})` : ''}`
                        : r.source === 'SEED'
                          ? 'Demo seed'
                          : `Set by staff ${formatDateTime(r.updatedAt)}`}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {canEdit && (
                        <div className="flex justify-end gap-1">
                          <Button size="sm" variant="ghost" onClick={() => edit(r.itemId, r.unitPrice)}>
                            Edit
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-rose-600"
                            aria-label="Remove customer price"
                            onClick={async () => {
                              const why = await askNote({ title: `Remove ${customer.name}'s price for ${r.item.name}?`, message: `The ${LEVEL_LABEL[customer.defaultPriceLevel]} list price applies again.`, label: 'Reason', confirmLabel: 'Remove', tone: 'danger' });
                              if (why) remove.mutate({ itemId: r.itemId, reason: why }, { onSuccess: () => toast.info('Customer price removed.') });
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {canEdit && (
            <div className="grid gap-2 border-t border-slate-100 p-4 sm:grid-cols-[minmax(0,2fr)_8rem_minmax(0,2fr)_auto] sm:items-end">
              <label>
                <span className="label">Add or change a customer price</span>
                <Combobox<ItemView>
                  options={items}
                  value={item}
                  getKey={(i) => i.id}
                  getLabel={(i) => `${i.sku} — ${i.name}`}
                  filter={(i, q) => tokenMatch(q, i.sku, i.name, i.shortCode)}
                  onSelect={setItem}
                  placeholder="Item…"
                  renderOption={(i) => (
                    <div className="flex justify-between gap-2">
                      <span className="font-medium">{i.name}</span>
                      <span className="font-mono text-xs text-slate-400">{i.sku}</span>
                    </div>
                  )}
                />
              </label>
              <label>
                <span className="label">Price</span>
                <input type="number" min={0} step="0.01" className="input text-right" value={price} onChange={(e) => setPrice(e.target.value)} />
              </label>
              <label>
                <span className="label">Reason</span>
                <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Annual contract rate" />
              </label>
              <Button
                disabled={!item || !(Number(price) > 0) || reason.trim().length < 3 || save.isPending}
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
    </div>
  );
}
