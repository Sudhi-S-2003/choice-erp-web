// The purchase desk's Items page: the item master, searched and paged on the server. With product:master_manage (purchase
// and the supervisor) an item is added or edited here, and the master is exported as a CSV, edited and imported again
// after a preview. A GST rate or HSN change needs a reason: orders and bills keep the rate on their lines, so it applies
// to new ones only. Without the permission the page reads only (the MD).
import { Download, Package, Plus, Upload } from 'lucide-react';
import { useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { STORAGE_ZONES, ZONE_LABEL, type ItemBody, type ItemImportPreview, type StorageZone } from '../../api/itemMaster';
import type { LiveItem } from '../../api/masters';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { KeyTable, type Column } from '../../components/KeyTable';
import { Pagination } from '../../components/Pagination';
import { Badge, Button, Dialog, EmptyState, ErrorBox, PageHeader, ResultsRegion, Select, Table, TableScroll, TBody, TD, TH, THead, TR, cx } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useAction } from '../../hooks/useApi';
import { SEARCH_DEBOUNCE_MS, useDebouncedValue } from '../../hooks/useDebounce';
import { useItemMasterActions, useItemMasterPage } from '../../hooks/useItemMaster';
import { usePageState } from '../../hooks/usePager';
import { keyHint } from '../../keyboard/keys';
import { useKeys } from '../../keyboard/useKeys';
import { downloadCsv } from '../../lib/csv';
import { countOf, formatINR, formatQty } from '../../lib/format';
import { toast } from '../../store/toast';
import { GST_RATE_CHOICES } from './purchaseRules';

const rowKey = (i: LiveItem) => i.id;
const zoneOf = (z: string | null | undefined): StorageZone => ((STORAGE_ZONES as readonly string[]).includes(z ?? '') ? (z as StorageZone) : 'DRY');

export default function Items() {
  const canManage = useActor().can(DESK_ACCESS.itemMasterManage);
  const actions = useItemMasterActions();
  const [q, setQ] = useState('');
  const [showDormant, setShowDormant] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const tableWrap = useRef<HTMLDivElement>(null);
  const search = useDebouncedValue(q.trim(), SEARCH_DEBOUNCE_MS);
  const pages = usePageState(`${search}|${showDormant}`);
  const paged = useItemMasterPage({ page: pages.page, limit: pages.pageSize, search, showDormant });
  const [editing, setEditing] = useState<LiveItem | 'new' | null>(null);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  useKeys('Items', [
    { id: 'filter', run: () => searchRef.current?.focus() },
    ...(canManage ? [{ id: 'create' as const, run: () => setEditing('new') }] : []),
  ]);

  const exportAll = async () => {
    setExporting(true);
    try {
      const name = `items_${new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })}.csv`;
      downloadCsv(name, await actions.exportCsv());
      toast.success(`${name} downloaded.`);
    } catch (e) {
      toast.error(e as Error);
    } finally {
      setExporting(false);
    }
  };

  // Fixed column widths (the item's name takes what is left): a search or the dormant switch changes the rows, never where
  // the columns are
  const columns = useMemo<Column<LiveItem>[]>(
    () => [
      {
        key: 'name',
        header: 'Item',
        mobile: 'title',
        cell: (i) => (
          <span className="block break-words">
            <span className="font-medium text-slate-900">{i.name}</span>
            {i.dormant && <Badge tone="slate" className="ml-2">Dormant</Badge>}
            <span className="block font-mono text-xs text-slate-500">
              {i.sku}
              {i.shortCode ? ` · ${i.shortCode}` : ''}
            </span>
          </span>
        ),
      },
      { key: 'brand', header: 'Brand and group', width: '8.5rem', cell: (i) => <span className="block break-words">{[i.brand, i.group].filter(Boolean).join(' · ') || '—'}</span> },
      { key: 'hsn', header: 'HSN', width: '6.5rem', className: 'whitespace-nowrap font-mono text-xs', cell: (i) => i.hsnCode ?? '—' },
      { key: 'gst', header: 'GST', numeric: true, width: '5rem', className: 'whitespace-nowrap', cell: (i) => `${i.gstRate}%` },
      { key: 'mrp', header: 'MRP', numeric: true, width: '8rem', className: 'whitespace-nowrap', cell: (i) => formatINR(i.mrp) },
      { key: 'unit', header: 'Unit', width: '5.5rem', className: 'whitespace-nowrap', cell: (i) => i.primaryUom },
      { key: 'zone', header: 'Storage', width: '7rem', className: 'whitespace-nowrap', cell: (i) => ZONE_LABEL[zoneOf(i.storageZone)] },
      { key: 'stock', header: 'Available', numeric: true, width: '9rem', className: 'whitespace-nowrap', cell: (i) => `${formatQty(i.stock.totalAvailable, i.uomPrecision)} ${i.primaryUom}` },
    ],
    [],
  );

  const total = paged.data?.total ?? 0;
  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Purchase"
        title="Items"
        subtitle={paged.data ? `${countOf(total, 'item')}${search ? ' matching the search' : ''}${showDormant ? ', dormant included' : ''}` : 'The item master: names, HSN, GST rate, MRP, unit and storage.'}
        actions={
          canManage && (
            <>
              <Button variant="secondary" onClick={() => void exportAll()} busy={exporting} busyLabel="Preparing…">
                <Download className="h-4 w-4" /> Download items CSV
              </Button>
              <Button variant="secondary" onClick={() => setImporting(true)}>
                <Upload className="h-4 w-4" /> Import CSV
              </Button>
              <Button onClick={() => setEditing('new')} offline="ok">
                <Plus className="h-4 w-4" /> Add item <kbd className="kbd ml-1 bg-white/15 text-white ring-white/30">{keyHint('create')}</kbd>
              </Button>
            </>
          )
        }
      />
      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-[14rem] max-w-md flex-1">
          <span className="label">
            Search <kbd className="kbd ml-1">{keyHint('filter')}</kbd>
          </span>
          <input
            ref={searchRef}
            className="input"
            type="search"
            placeholder="Name, SKU, brand, HSN, code or barcode"
            value={q}
            maxLength={100}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                tableWrap.current?.querySelector<HTMLElement>('table, [data-row]')?.focus();
              }
            }}
          />
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-700 [@media(pointer:coarse)]:min-h-[48px]">
          <input type="checkbox" className="h-4 w-4" checked={showDormant} onChange={(e) => setShowDormant(e.target.checked)} />
          Show dormant items
        </label>
      </div>
      {/* The results keep their place while the search changes: the search box never moves. KeyTable gives its table no
          room of its own, so the wrapper sets the table's least width (the columns' widths plus room for the name) */}
      <ResultsRegion className="space-y-5" aria-busy={paged.isFetching || undefined}>
        {paged.error && <ErrorBox error={paged.error} />}
        <div ref={tableWrap} className="[&_table]:min-w-[940px]">
          <KeyTable
            label="Items"
            rows={paged.data?.rows}
            columns={columns}
            rowKey={rowKey}
            onOpen={canManage ? (i) => setEditing(i) : undefined}
            loading={paged.isFetching}
            muted={(i) => i.dormant}
            empty={
              !paged.isLoading &&
              !paged.error && (
                <EmptyState
                  icon={Package}
                  title={search ? 'No item matches the search.' : 'No items yet.'}
                  description={search ? 'Search looks at the name, SKU, brand, HSN, the 3-letter code and the barcode.' : undefined}
                  action={
                    canManage && !search ? (
                      <Button onClick={() => setEditing('new')} offline="ok">
                        Add item
                      </Button>
                    ) : undefined
                  }
                />
              )
            }
          />
        </div>
        {canManage && (paged.data?.rows.length ?? 0) > 0 && <p className="text-xs text-slate-500">Open an item to edit it. Its prices are set in Price lists, its Tally names and 3-letter code in their own screens.</p>}
        <Pagination page={pages.page} pageSize={pages.pageSize} total={total} onPageChange={pages.setPage} onPageSizeChange={pages.setPageSize} noun="items" loading={paged.isFetching} />
      </ResultsRegion>
      {editing && <ItemForm item={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {importing && <ImportItems onClose={() => setImporting(false)} />}
    </div>
  );
}

// ---------------------------------------------------------------- add and edit

/**
 * A form field with its label and its message. `htmlFor` names a control by its id from a <label> beside it, for a control
 * that must not sit inside a <label> (Select: a click in its open list would reach the label and open it again).
 */
function Field({ label, hint, problem, children, wide, htmlFor }: { label: string; hint?: ReactNode; problem?: string; children: ReactNode; wide?: boolean; htmlFor?: string }) {
  const message = problem ? <span className="mt-1 block text-xs text-rose-700">{problem}</span> : hint ? <span className="mt-1 block text-xs text-slate-500">{hint}</span> : null;
  if (htmlFor) {
    return (
      <div className={cx('block', wide && 'sm:col-span-2')}>
        <label htmlFor={htmlFor} className="label">
          {label}
        </label>
        {children}
        {message}
      </div>
    );
  }
  return (
    <label className={cx('block', wide && 'sm:col-span-2')}>
      <span className="label">{label}</span>
      {children}
      {message}
    </label>
  );
}

const DECIMAL_CHOICES = [0, 1, 2, 3].map((d) => ({ value: String(d), label: String(d) }));
const ZONE_CHOICES = STORAGE_ZONES.map((z) => ({ value: z, label: ZONE_LABEL[z] }));

const amount = (raw: string) => Number(raw.replace(/[₹,\s]/g, ''));
const twoDecimals = (raw: string) => !raw.includes('.') || raw.split('.')[1].length <= 2;

/** Add an item (no `item`), or edit one. */
function ItemForm({ item, onClose }: { item?: LiveItem; onClose: () => void }) {
  const actions = useItemMasterActions();
  const [requestId] = useState(() => `item-${crypto.randomUUID()}`);
  const [name, setName] = useState(item?.name ?? '');
  const [brand, setBrand] = useState(item?.brand ?? '');
  const [category, setCategory] = useState(item?.category ?? '');
  const [group, setGroup] = useState(item?.group ?? '');
  const [hsn, setHsn] = useState(item?.hsnCode ?? '');
  const [gst, setGst] = useState(item ? String(item.gstRate) : '');
  const [mrp, setMrp] = useState(item ? item.mrp.toFixed(2) : '');
  const [unit, setUnit] = useState(item?.primaryUom ?? '');
  const [decimals, setDecimals] = useState(item ? String(item.uomPrecision) : '0');
  const [reorder, setReorder] = useState(item ? String(item.reorderLevel) : '0');
  const [zone, setZone] = useState<StorageZone>(zoneOf(item?.storageZone));
  const [barcode, setBarcode] = useState(item?.barcode ?? '');
  const [purchaseRate, setPurchaseRate] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const fieldId = useId();

  const taxChanges = !!item && (Number(gst) !== item.gstRate || hsn.trim() !== (item.hsnCode ?? ''));
  const problems: Record<string, string> = {};
  if (name.trim().length < 3) problems.name = 'At least 3 letters.';
  if (!group.trim()) problems.group = 'The group it sits in (Dairy, Frozen meat…).';
  if (!/^(\d{4}|\d{6}|\d{8})$/.test(hsn.trim())) problems.hsn = '4, 6 or 8 digits.';
  if (gst === '') problems.gst = 'Choose the rate.';
  if (!(amount(mrp) > 0) || !twoDecimals(mrp)) problems.mrp = 'An amount in rupees, at most 2 decimals.';
  if (!unit.trim()) problems.unit = 'Kg, Nos, Pack, Ltr…';
  if (!(Number(reorder) >= 0)) problems.reorder = 'A quantity of 0 or more.';
  if (barcode.trim() && !/^[0-9A-Za-z.-]{4,32}$/.test(barcode.trim())) problems.barcode = '4 to 32 letters and digits, no spaces.';
  if (!item) {
    if (!(amount(purchaseRate) > 0) || !twoDecimals(purchaseRate)) problems.purchaseRate = 'What this book pays, in rupees.';
    if (!(amount(sellingPrice) > 0) || !twoDecimals(sellingPrice)) problems.sellingPrice = 'Every price list starts here.';
    else if (amount(sellingPrice) < amount(purchaseRate)) problems.sellingPrice = 'Not below the purchase rate.';
    else if (amount(mrp) > 0 && amount(sellingPrice) > amount(mrp)) problems.sellingPrice = 'Not above the MRP.';
  }
  if (taxChanges && reason.trim().length < 3) problems.reason = 'Say why, for the record.';
  const show = (k: string) => (tried ? problems[k] : undefined);

  const body: ItemBody = {
    name: name.trim(),
    brand: brand.trim() || null,
    category: category.trim() || null,
    group: group.trim(),
    hsnCode: hsn.trim(),
    gstRate: Number(gst),
    mrp: amount(mrp),
    primaryUom: unit.trim(),
    uomPrecision: Number(decimals),
    reorderLevel: Number(reorder),
    storageZone: zone,
    barcode: barcode.trim() || null,
  };
  const save = useAction(() =>
    item
      ? actions.update(item.id, { ...body, ...(taxChanges ? { reason: reason.trim() } : {}) })
      : actions.create({
          sourceRequestId: requestId,
          ...body,
          brand: body.brand ?? undefined,
          category: body.category ?? undefined,
          barcode: body.barcode ?? undefined,
          purchaseRate: amount(purchaseRate),
          sellingPrice: amount(sellingPrice),
        }),
  );
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    setTried(true);
    if (Object.keys(problems).length || save.isPending) return;
    save.mutate(undefined, {
      onSuccess: (saved) => {
        toast.success(item ? `${saved.name} saved.` : `${saved.name} added as ${saved.sku}.`);
        onClose();
      },
    });
  };
  useKeys('Item form', [{ id: 'save', run: () => submit() }]);

  const dirty = item
    ? name !== item.name || brand !== (item.brand ?? '') || category !== (item.category ?? '') || group !== (item.group ?? '') || hsn !== (item.hsnCode ?? '') || gst !== String(item.gstRate) || mrp !== item.mrp.toFixed(2) || unit !== item.primaryUom || decimals !== String(item.uomPrecision) || reorder !== String(item.reorderLevel) || zone !== zoneOf(item.storageZone) || barcode !== (item.barcode ?? '')
    : !!(name || brand || category || group || hsn || gst || mrp || unit || barcode || purchaseRate || sellingPrice);
  return (
    <Dialog
      open
      size="lg"
      title={item ? `Edit ${item.name}` : 'Add an item'}
      subtitle={item ? `${item.sku}${item.shortCode ? ` · ${item.shortCode}` : ''}. The unit cannot change once the item has stock on record.` : 'It gets the next SKU. Both books start every price list at the selling price; this book records the purchase rate.'}
      dirty={dirty}
      dismissible={!save.isPending}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending} offline="ok">
            Cancel
          </Button>
          <Button type="submit" form="item-form" busy={save.isPending} busyLabel="Saving…" data-primary>
            {item ? 'Save' : 'Add item'} <kbd className="kbd ml-1 bg-white/15 text-white ring-white/30">{keyHint('save')}</kbd>
          </Button>
        </>
      }
    >
      <form id="item-form" noValidate onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" problem={show('name')} wide>
          <input className="input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} data-autofocus />
        </Field>
        <Field label="Brand">
          <input className="input" value={brand} maxLength={60} onChange={(e) => setBrand(e.target.value)} />
        </Field>
        <Field label="Category">
          <input className="input" value={category} maxLength={60} onChange={(e) => setCategory(e.target.value)} />
        </Field>
        <Field label="Group" problem={show('group')}>
          <input className="input" value={group} maxLength={40} onChange={(e) => setGroup(e.target.value)} />
        </Field>
        <Field label="HSN" problem={show('hsn')}>
          <input className="input font-mono" inputMode="numeric" value={hsn} maxLength={8} onChange={(e) => setHsn(e.target.value.replace(/\D/g, ''))} />
        </Field>
        <Field label="GST rate" problem={show('gst')} htmlFor={`${fieldId}-gst`}>
          <Select id={`${fieldId}-gst`} value={gst} onChange={setGst} options={GST_RATE_CHOICES} placeholder="Choose…" />
        </Field>
        <Field label="MRP (₹)" problem={show('mrp')}>
          <input className="input text-right" inputMode="decimal" value={mrp} onChange={(e) => setMrp(e.target.value)} />
        </Field>
        {taxChanges && (
          <Field label="Why the GST rate or HSN changes" problem={show('reason')} hint="Applies to new orders and bills only: those already made keep their rate." wide>
            <input className="input" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="Rate changed by a GST notification" />
          </Field>
        )}
        <Field label="Unit" problem={show('unit')}>
          <input className="input" value={unit} maxLength={20} onChange={(e) => setUnit(e.target.value)} placeholder="Kg" />
        </Field>
        <Field label="Unit decimals" hint="0 for whole packs; 3 for weighed goods." htmlFor={`${fieldId}-decimals`}>
          <Select id={`${fieldId}-decimals`} value={decimals} onChange={setDecimals} options={DECIMAL_CHOICES} />
        </Field>
        <Field label="Reorder level" problem={show('reorder')} hint="Available stock below this shows on the reorder list.">
          <input className="input text-right" inputMode="decimal" value={reorder} onChange={(e) => setReorder(e.target.value)} />
        </Field>
        <Field label="Storage" htmlFor={`${fieldId}-zone`}>
          <Select id={`${fieldId}-zone`} value={zone} onChange={(z) => setZone(zoneOf(z))} options={ZONE_CHOICES} />
        </Field>
        <Field label="Barcode" problem={show('barcode')} hint="As printed on the carton; scanned at picking.">
          <input className="input font-mono" value={barcode} maxLength={32} onChange={(e) => setBarcode(e.target.value)} autoComplete="off" spellCheck={false} />
        </Field>
        {!item && (
          <>
            <Field label="Purchase rate (₹)" problem={show('purchaseRate')}>
              <input className="input text-right" inputMode="decimal" value={purchaseRate} onChange={(e) => setPurchaseRate(e.target.value)} />
            </Field>
            <Field label="Selling price (₹)" problem={show('sellingPrice')}>
              <input className="input text-right" inputMode="decimal" value={sellingPrice} onChange={(e) => setSellingPrice(e.target.value)} />
            </Field>
          </>
        )}
      </form>
    </Dialog>
  );
}

// ---------------------------------------------------------------- import

const ACTION_LABEL = { NEW: 'New item', UPDATE: 'Changed', UNCHANGED: 'Unchanged' } as const;

function ImportItems({ onClose }: { onClose: () => void }) {
  const actions = useItemMasterActions();
  const fileRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [preview, setPreview] = useState<ItemImportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [reading, setReading] = useState(false);
  const post = useAction(() => actions.importCsv(text!, preview?.needsReason ? reason : undefined));

  const downloadSample = async () => {
    try {
      downloadCsv('items-sample.csv', await actions.sampleCsv());
      toast.success('items-sample.csv downloaded.');
    } catch (e) {
      toast.error(e as Error);
    }
  };
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setReading(true);
    const t = await file.text();
    setName(file.name);
    setText(t);
    try {
      setPreview(await actions.preview(t));
      setError(null);
    } catch (e) {
      setPreview(null);
      setError((e as Error).message);
    } finally {
      setReading(false);
    }
  };
  const ready = !!preview && preview.invalid === 0 && preview.creates + preview.updates > 0 && (!preview.needsReason || reason.trim().length >= 3);
  const confirm = () =>
    post.mutate(undefined, {
      onSuccess: (r) => {
        toast.success(`${countOf(r.created, 'item')} added, ${countOf(r.updated, 'item')} changed.`);
        onClose();
      },
    });

  return (
    <Dialog
      open
      size="xl"
      title="Import items (CSV)"
      subtitle="Download the items CSV, edit it and upload it. A row with a SKU changes that item (a blank cell leaves the field as it is); a row with no SKU adds an item."
      dirty={!!text}
      dismissible={!post.isPending}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={post.isPending} offline="ok">
            Cancel
          </Button>
          <Button onClick={confirm} disabled={!ready} busy={post.isPending} busyLabel="Importing…" data-primary>
            Confirm import
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => void pick(e.target.files?.[0])} />
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => fileRef.current?.click()} busy={reading} busyLabel="Reading…" data-autofocus>
            <Upload className="h-4 w-4" /> {name ? `Replace ${name}` : 'Choose a CSV file'}
          </Button>
          <Button variant="secondary" offline="ok" onClick={() => void downloadSample()}>
            <Download className="h-4 w-4" /> Download sample CSV
          </Button>
        </div>
        <p className="text-xs text-slate-600">
          <b>Columns:</b> sku, name, brand, category, group, hsn_code, gst_rate, mrp, unit, unit_decimals, reorder_level, storage_zone (DRY, CHILLED or FROZEN), barcode, purchase_rate, selling_price. A new item needs every one
          but brand, category, reorder_level, storage_zone and barcode; purchase_rate and selling_price are for new items only (prices are changed in Price lists). Brand, category and barcode are cleared on the item, not by
          the file.
        </p>
        {error && <div className="rounded-xl bg-rose-50 px-3 py-2 text-rose-800" role="alert">{error}</div>}
        {preview && (
          <>
            <div className="flex flex-wrap gap-2" role="status">
              <Badge tone="emerald">{countOf(preview.valid, 'row')} read</Badge>
              <Badge tone={preview.invalid ? 'rose' : 'slate'}>{preview.invalid} refused</Badge>
              <Badge tone="indigo">{countOf(preview.creates, 'new item')}</Badge>
              <Badge tone="indigo">{countOf(preview.updates, 'change')}</Badge>
              <Badge tone="slate">{preview.unchanged} unchanged</Badge>
            </div>
            {preview.invalid > 0 && <p className="text-rose-700">The file is refused until every row is fixed. Refused rows come first.</p>}
            {/* No box of its own to scroll down in: the dialog's body is the one scroller */}
            <TableScroll label="Rows of the file" className="rounded-xl border border-slate-200">
              <Table density="compact" className="text-xs">
                <THead>
                  <TH>Line</TH>
                  <TH>Item</TH>
                  <TH>What happens</TH>
                </THead>
                <TBody>
                  {preview.items
                    .filter((r) => !r.ok || r.action !== 'UNCHANGED')
                    .map((r) => (
                      <TR key={r.line} hover={false} className={cx('align-top', !r.ok && 'bg-rose-50')}>
                        <TD className="tabular-nums">{r.line}</TD>
                        <TD>
                          {r.name || '—'}
                          {r.sku && <span className="block font-mono text-slate-500">{r.sku}</span>}
                        </TD>
                        <TD>
                          {r.ok ? (
                            <>
                              <span className="font-medium">{r.action ? ACTION_LABEL[r.action] : ''}</span>
                              {r.changes && <span className="block text-slate-600">{r.changes}</span>}
                            </>
                          ) : (
                            <span className="text-rose-700">{r.error}</span>
                          )}
                        </TD>
                      </TR>
                    ))}
                </TBody>
              </Table>
            </TableScroll>
            {preview.needsReason && (
              <label className="block">
                <span className="label">Why GST rates or HSN codes change (logged)</span>
                <input className="input" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="Rate changed by a GST notification" />
                <span className="mt-1 block text-xs text-slate-500">Applies to new orders and bills only: those already made keep their rate.</span>
              </label>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}
