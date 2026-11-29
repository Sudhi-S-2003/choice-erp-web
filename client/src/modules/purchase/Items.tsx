// The purchase desk's Items page: the item master, searched and paged on the server. With product:master_manage (purchase
// and the supervisor) an item is added or edited here, and the master is exported as a CSV, edited and imported again
// after a preview. The brand, category, group and unit are chosen from their own lists (Brands, groups & units). A GST rate or
// HSN change needs a reason: orders and bills keep the rate on their lines, so it applies to new ones only. With
// admin:settings:manage the open book's own Tally names are edited here too (M10). Without either the page reads only (the MD).
// 27 Nov 2026: the search and "Show dormant items" live in the address (?q=, ?dormant=1) and sit in the shared filter bar,
// with the count under it (it was in the subtitle) and Clear filters on an empty search.
import { Download, Package, Plus, Upload } from 'lucide-react';
import { useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { STORAGE_ZONES, ZONE_LABEL, type ItemBody, type ItemImportPreview, type ItemView, type StorageZone } from '../../api/itemMaster';
import type { LiveItem } from '../../api/masters';
import type { TaxonKind } from '../../api/taxa';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useSession } from '../../auth/session';
import { KeyTable, type Column } from '../../components/KeyTable';
import { TaxonPicker, UnitPicker } from '../../components/MasterPicker';
import { Pagination } from '../../components/Pagination';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { flag, text, useListFilters } from '../../hooks/useListFilters';
import { Badge, Button, ButtonKey, Field, Dialog, ErrorBox, PageHeader, ResultsRegion, Select, Table, TableScroll, TBody, TD, TH, THead, TR, cx } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useGodowns } from '../../hooks/useApi';
import { useAppMutation } from '../../hooks/useAppMutation';
import { SEARCH_DEBOUNCE_MS, useDebouncedValue } from '../../hooks/useDebounce';
import { useItemMasterActions, useItemMasterPage } from '../../hooks/useItemMaster';
import { usePageState } from '../../hooks/usePager';
import { keyHint } from '../../keyboard/keys';
import { useKeys } from '../../keyboard/useKeys';
import { downloadCsv } from '../../lib/csv';
import { countOf, formatINR, formatQty } from '../../lib/format';
import { purchaseRateOf, purchaseRateProblem, rateOf, rateProblem } from '../../lib/rate';
import { toast } from '../../store/toast';
import { GST_RATE_CHOICES } from './purchaseRules';
import { businessToday } from '../../lib/time';

const rowKey = (i: LiveItem) => i.id;
const zoneOf = (z: string | null | undefined): StorageZone => ((STORAGE_ZONES as readonly string[]).includes(z ?? '') ? (z as StorageZone) : 'DRY');

export default function Items() {
  const actor = useActor();
  const canManage = actor.can(DESK_ACCESS.itemMasterManage);
  const canTally = actor.can(DESK_ACCESS.itemTallyNames);
  const canOpen = canManage || canTally;
  const actions = useItemMasterActions();
  const f = useListFilters({ q: text(undefined, 100), showDormant: flag('dormant') });
  const { q, showDormant } = f.values;
  const tableWrap = useRef<HTMLDivElement>(null);
  const search = useDebouncedValue(q.trim(), SEARCH_DEBOUNCE_MS);
  const pages = usePageState(`${search}|${showDormant}`);
  const paged = useItemMasterPage({ page: pages.page, limit: pages.pageSize, search, showDormant });
  const [editing, setEditing] = useState<LiveItem | 'new' | null>(null);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  // Ctrl+F to the search is the filter bar's (keysName "Items")
  useKeys('Items', canManage ? [{ id: 'create' as const, run: () => setEditing('new') }] : []);

  const exportAll = async () => {
    setExporting(true);
    try {
      const name = `items_${businessToday()}.csv`;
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
        subtitle="The item master: names, HSN, GST rate, MRP, unit and storage."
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
                <Plus className="h-4 w-4" /> Add item <ButtonKey>{keyHint('create')}</ButtonKey>
              </Button>
            </>
          )
        }
      />
      {/* Down arrow in the search box goes to the table, as before the shared bar (caught here as it bubbles) */}
      <div
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && (e.target as HTMLElement).matches('input[type="search"]')) {
            e.preventDefault();
            tableWrap.current?.querySelector<HTMLElement>('table, [data-row]')?.focus();
          }
        }}
      >
        <SearchFilterBar
        onClear={f.clear}
          search={{ value: q, onChange: (v) => f.set('q', v), placeholder: 'Name, SKU, brand, HSN, code or barcode', label: 'Search items' }}
          toggles={[{ id: 'dormant', label: 'Show dormant items', value: showDormant, onChange: (v) => f.set('showDormant', v) }]}
          count={{ total: paged.data ? total : null, capped: paged.data?.capped, noun: ['item', 'items'] }}
          keysName="Items"
        />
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
            onOpen={canOpen ? (i) => setEditing(i) : undefined}
            loading={paged.isFetching}
            muted={(i) => i.dormant}
            empty={
              !paged.isLoading &&
              !paged.error && (
                <FilteredEmpty
                  filtered={!!search}
                  noun="items"
                  onClear={f.clear}
                  hint="Search looks at the name, SKU, brand, HSN, the 3-letter code and the barcode. Check the spelling, or clear the filters."
                  empty={{
                    icon: Package,
                    title: 'No items yet.',
                    action: canManage ? (
                      <Button onClick={() => setEditing('new')} offline="ok">
                        Add item
                      </Button>
                    ) : undefined,
                  }}
                />
              )
            }
          />
        </div>
        {canOpen && (paged.data?.rows.length ?? 0) > 0 && <p className="text-xs text-slate-500">Open an item to edit it. Its prices are set in Price lists, its 3-letter code in Product codes.</p>}
        <Pagination page={pages.page} pageSize={pages.pageSize} total={total} more={paged.data?.capped} onPageChange={pages.setPage} onPageSizeChange={pages.setPageSize} noun="items" loading={paged.isFetching} />
      </ResultsRegion>
      {editing && <ItemForm item={editing === 'new' ? undefined : editing} canManage={canManage} canTally={canTally} onClose={() => setEditing(null)} />}
      {importing && <ImportItems onClose={() => setImporting(false)} />}
    </div>
  );
}

// ---------------------------------------------------------------- add and edit

const ZONE_CHOICES = STORAGE_ZONES.map((z) => ({ value: z, label: ZONE_LABEL[z] }));

const amount = (raw: string) => Number(raw.replace(/[₹,\s]/g, ''));
const twoDecimals = (raw: string) => !raw.includes('.') || raw.split('.')[1].length <= 2;

/** The longest Tally name the service takes. */
const TALLY_NAME_MAX = 80;
const WM_PREFIX = /^WM-/i;

/** Add an item (no `item`), or edit one: its fields with `canManage`, the open book's Tally names with `canTally`. */
function ItemForm({ item, canManage, canTally, onClose }: { item?: LiveItem; canManage: boolean; canTally: boolean; onClose: () => void }) {
  const actions = useItemMasterActions();
  const [requestId] = useState(() => `item-${crypto.randomUUID()}`);
  const [name, setName] = useState(item?.name ?? '');
  const [brandId, setBrandId] = useState(item?.brandId ?? '');
  const [categoryId, setCategoryId] = useState(item?.categoryId ?? '');
  const [groupId, setGroupId] = useState(item?.groupId ?? '');
  const [hsn, setHsn] = useState(item?.hsnCode ?? '');
  const [gst, setGst] = useState(item ? String(item.gstRate) : '');
  const [mrp, setMrp] = useState(item ? item.mrp.toFixed(2) : '');
  const [unitId, setUnitId] = useState(item?.unitId ?? '');
  const [reorder, setReorder] = useState(item ? String(item.reorderLevel) : '0');
  const [zone, setZone] = useState<StorageZone>(zoneOf(item?.storageZone));
  const [barcode, setBarcode] = useState(item?.barcode ?? '');
  const [purchaseRate, setPurchaseRate] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [reason, setReason] = useState('');
  // This book's Tally names, on an item that exists
  const book = useSession((s) => s.activeCompany);
  const tally = !!item && canTally;
  const { data: godowns } = useGodowns(tally);
  const wmOnly = item?.wmLink === 'WM_ONLY';
  const hasWm = !!item?.wmTallyName || !!godowns?.some((g) => g.tallyPosting === 'WM_ITEMS');
  const [tallyName, setTallyName] = useState(item?.tallyName ?? '');
  const [wmTallyName, setWmTallyName] = useState(item?.wmTallyName ?? '');
  const [tallyReason, setTallyReason] = useState('');
  // The fields are saved and the Tally names were refused (the form stays open)
  const [itemSaved, setItemSaved] = useState(false);
  const [tried, setTried] = useState(false);
  const fieldId = useId();

  const taxChanges = !!item && canManage && (Number(gst) !== item.gstRate || hsn.trim() !== (item.hsnCode ?? ''));
  const tallyDirty = tally && (tallyName.trim() !== (item.tallyName ?? '') || wmTallyName.trim() !== (item.wmTallyName ?? ''));
  const problems: Record<string, string> = {};
  if (name.trim().length < 3) problems.name = 'At least 3 letters.';
  if (!groupId) problems.group = 'Choose the group it sits in.';
  if (!/^(\d{4}|\d{6}|\d{8})$/.test(hsn.trim())) problems.hsn = '4, 6 or 8 digits.';
  if (gst === '') problems.gst = 'Choose the rate.';
  if (!(amount(mrp) > 0) || !twoDecimals(mrp)) problems.mrp = 'An amount in rupees, at most 2 decimals.';
  if (!unitId) problems.unit = 'Choose the unit it is kept in.';
  if (!(Number(reorder) >= 0)) problems.reorder = 'A quantity of 0 or more.';
  if (barcode.trim() && !/^[0-9A-Za-z.-]{4,32}$/.test(barcode.trim())) problems.barcode = '4 to 32 letters and digits, no spaces.';
  if (!item) {
    if (!((purchaseRateOf(purchaseRate) ?? 0) > 0)) problems.purchaseRate = purchaseRateProblem(purchaseRate) ?? 'What this book pays, in rupees.';
    if (!((rateOf(sellingPrice) ?? 0) > 0)) problems.sellingPrice = rateProblem(sellingPrice) ?? 'Every price list starts here.';
    else if (rateOf(sellingPrice)! < (purchaseRateOf(purchaseRate) ?? 0)) problems.sellingPrice = 'Not below the purchase rate.';
    else if (amount(mrp) > 0 && rateOf(sellingPrice)! > amount(mrp)) problems.sellingPrice = 'Not above the MRP.';
  }
  if (taxChanges && reason.trim().length < 3) problems.reason = 'Say why, for the record.';
  // Someone who may only set the Tally names is not shown the item's own fields
  if (!canManage) for (const k of Object.keys(problems)) delete problems[k];
  if (tallyDirty && WM_PREFIX.test(tallyName.trim())) problems.tallyName = 'A WM- name goes in the World Market field.';
  if (tallyDirty && wmTallyName.trim() && !WM_PREFIX.test(wmTallyName.trim())) problems.wmTallyName = 'It starts with WM-, as Tally names it.';
  const show = (k: string) => (tried ? problems[k] : undefined);

  const body: ItemBody = {
    name: name.trim(),
    brandId: brandId || null,
    categoryId: categoryId || null,
    groupId,
    hsnCode: hsn.trim(),
    gstRate: Number(gst),
    mrp: amount(mrp),
    unitId,
    reorderLevel: Number(reorder),
    storageZone: zone,
    barcode: barcode.trim() || null,
  };
  const fieldsDirty = item
    ? canManage &&
      (name !== item.name ||
        brandId !== (item.brandId ?? '') ||
        categoryId !== (item.categoryId ?? '') ||
        groupId !== (item.groupId ?? '') ||
        hsn !== (item.hsnCode ?? '') ||
        gst !== String(item.gstRate) ||
        mrp !== item.mrp.toFixed(2) ||
        unitId !== (item.unitId ?? '') ||
        reorder !== String(item.reorderLevel) ||
        zone !== zoneOf(item.storageZone) ||
        barcode !== (item.barcode ?? ''))
    : !!(name || brandId || categoryId || groupId || hsn || gst || mrp || unitId || barcode || purchaseRate || sellingPrice);
  const save = useAppMutation(
    async (): Promise<ItemView> => {
      if (!item) {
        return actions.create({
          sourceRequestId: requestId,
          ...body,
          brandId: body.brandId ?? undefined,
          categoryId: body.categoryId ?? undefined,
          barcode: body.barcode ?? undefined,
          purchaseRate: purchaseRateOf(purchaseRate)!,
          sellingPrice: rateOf(sellingPrice)!,
        });
      }
      let saved: ItemView = item;
      if (fieldsDirty) {
        // Sent again after a refused Tally name it changes nothing more
        saved = await actions.update(item.id, { ...body, ...(taxChanges ? { reason: reason.trim() } : {}) });
        setItemSaved(true);
      }
      return tallyDirty ? actions.tallyNames(item.id, { tallyName, wmTallyName, reason: tallyReason }) : saved;
    },
    {
      quietError: true,
      success: (saved) => (item ? `${saved.name} saved.` : `${saved.name} added as ${saved.sku}.`),
      onSuccess: onClose,
    },
  );
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    setTried(true);
    if (Object.keys(problems).length || save.isPending) return;
    setItemSaved(false);
    save.mutate();
  };
  useKeys('Item form', [{ id: 'save', run: () => submit() }]);

  const dirty = fieldsDirty || tallyDirty;
  // A picker has its label beside it: a click in its open list must not reach the label and open it again
  const taxonField = (kind: TaxonKind, label: string, value: string, set: (id: string) => void, chosen: string | null | undefined, none?: string, problem?: string) => (
    <Field label={label} problem={problem} htmlFor={`${fieldId}-${kind}`}>
      <TaxonPicker kind={kind} id={`${fieldId}-${kind}`} value={value} onChange={set} name={chosen} none={none} invalid={!!problem} />
    </Field>
  );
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
            {item ? 'Save' : 'Add item'} <ButtonKey>{keyHint('save')}</ButtonKey>
          </Button>
        </>
      }
    >
      <form id="item-form" noValidate onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        {canManage && (
          <>
            <Field label="Name" problem={show('name')} wide>
              <input className="input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} data-autofocus />
            </Field>
            {taxonField('BRAND', 'Brand', brandId, setBrandId, item?.brand, 'No brand')}
            {taxonField('CATEGORY', 'Category', categoryId, setCategoryId, item?.category, 'No category')}
            {taxonField('GROUP', 'Group', groupId, setGroupId, item?.group, undefined, show('group'))}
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
            <Field label="Unit" problem={show('unit')} hint="Its decimals are the unit's own, set in Brands, groups & units." htmlFor={`${fieldId}-unit`}>
              <UnitPicker id={`${fieldId}-unit`} value={unitId} onChange={setUnitId} name={item?.primaryUom} invalid={!!show('unit')} />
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
          </>
        )}
        {tally && (
          <fieldset className="border-t border-slate-200 pt-4 sm:col-span-2">
            <legend className="sr-only">Names in {book}&apos;s Tally</legend>
            <p className="mb-2 text-sm font-semibold text-slate-900">Names in {book}&apos;s Tally</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Tally name" problem={show('tallyName')} hint={wmOnly ? 'In Tally it is only World Market stock: it has no plain name.' : "Left empty: the item's own name."}>
                <input className="input" value={tallyName} maxLength={TALLY_NAME_MAX} disabled={wmOnly && !item.tallyName} onChange={(e) => setTallyName(e.target.value)} data-autofocus={canManage ? undefined : true} />
              </Field>
              {hasWm && (
                <Field label="World Market name (WM-)" problem={show('wmTallyName')} hint={wmOnly ? 'Its only Tally item: it cannot be cleared.' : 'Left empty: WM- and the Tally name.'}>
                  <input className="input" value={wmTallyName} maxLength={TALLY_NAME_MAX} onChange={(e) => setWmTallyName(e.target.value)} />
                </Field>
              )}
              {tallyDirty && (
                <Field label="Why the Tally names change (optional)" wide>
                  <input className="input" value={tallyReason} maxLength={200} onChange={(e) => setTallyReason(e.target.value)} placeholder="Renamed in Tally" />
                </Field>
              )}
            </div>
          </fieldset>
        )}
        {save.error && (
          <div className="sm:col-span-2">
            <ErrorBox error={save.error}>{itemSaved ? `The item's fields are saved, its Tally names are not. ${save.error.message}` : save.error.message}</ErrorBox>
          </div>
        )}
      </form>
    </Dialog>
  );
}

// ---------------------------------------------------------------- import

const KIND_LABEL: Record<TaxonKind, string> = { BRAND: 'Brand', CATEGORY: 'Category', GROUP: 'Group' };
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
  const [createMissing, setCreateMissing] = useState(false);
  const post = useAppMutation(() => actions.importCsv(text!, { createMissing, reason: preview?.needsReason ? reason : undefined }), {
    quietError: true,
    success: (r) => `${countOf(r.created, 'item')} added, ${countOf(r.updated, 'item')} changed${r.listsAdded ? `, ${countOf(r.listsAdded, 'list name')} added` : ''}.`,
    onSuccess: onClose,
  });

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
    setCreateMissing(false);
    await check(t, false);
  };
  // The file checked again, with or without adding the names the lists do not have: nothing is saved either way
  const check = async (t: string, create: boolean) => {
    setReading(true);
    post.reset();
    try {
      setPreview(await actions.preview(t, create));
      setCreateMissing(create);
      setError(null);
    } catch (e) {
      setPreview(null);
      setError((e as Error).message);
    } finally {
      setReading(false);
    }
  };
  const ready = !!preview && preview.invalid === 0 && preview.creates + preview.updates > 0 && (!preview.needsReason || reason.trim().length >= 3);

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
          <Button onClick={() => post.mutate()} disabled={!ready || reading} busy={post.isPending} busyLabel="Importing…" data-primary>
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
          <b>Columns:</b> sku, name, brand, category, group, hsn_code, gst_rate, mrp, unit, reorder_level, storage_zone (DRY, CHILLED or FROZEN), barcode, purchase_rate, selling_price. A new item needs every one
          but brand, category, reorder_level, storage_zone and barcode; purchase_rate and selling_price are for new items only (prices are changed in Price lists). Brand,
          category and barcode are cleared on the item, not by the file. A unit is one of the units list, by its code.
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
            {preview.missing.length > 0 && (
              <div className="rounded-xl bg-amber-50 px-3 py-2.5 text-amber-950 ring-1 ring-inset ring-amber-200">
                <p className="font-medium">{createMissing ? 'Added to the lists with this import:' : 'Not on the lists:'}</p>
                <ul className="mt-1 space-y-0.5 text-xs">
                  {preview.missing.map((m) => (
                    <li key={`${m.kind}-${m.name}`}>
                      {KIND_LABEL[m.kind]} <b>{m.name}</b> ({countOf(m.rows, 'row')})
                    </li>
                  ))}
                  {preview.missingMore > 0 && <li>and {preview.missingMore.toLocaleString('en-IN')} more</li>}
                </ul>
                <label className="mt-2 flex items-center gap-2 [@media(pointer:coarse)]:min-h-[48px]">
                  <input type="checkbox" className="h-4 w-4" checked={createMissing} disabled={reading || post.isPending} onChange={(e) => void check(text!, e.target.checked)} />
                  Add them to the lists. Check the spelling first: a misspelt name becomes a new one.
                </label>
              </div>
            )}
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
            {post.error && <ErrorBox error={post.error} />}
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
