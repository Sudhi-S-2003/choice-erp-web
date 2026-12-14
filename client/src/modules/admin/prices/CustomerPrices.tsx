// Price lists → Customer prices (release 0.1.0, P6e): a customer's products with what each costs it and where that comes from (its own
// price, a wider rule, its level or a fallback), its own prices typed one by one and saved together (at most 100, all or nothing), a
// percentage or dates for one, the CSV, the rules, the history, and the updates that are working its prices out again.
// Keys: Tab through the price boxes; Ctrl+S saves what was typed; [ ] PageUp PageDown turn the page.
import { Download, Pencil, Undo2, Upload, X } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { MAX_PRICE, MAX_PRICE_ROWS, type ApiCustomerProduct, type PriceRowBody } from '../../../api/customerPrices';
import { isApiError } from '../../../api/errors';
import { DESK_ACCESS } from '../../../auth/deskAccess';
import { LoadFailed } from '../../../components/messages';
import { SearchFilterBar } from '../../../components/SearchFilterBar';
import { SectionNav } from '../../../components/SectionNav';
import { moreMatches, SearchSelect, type SelectOption } from '../../../components/SearchSelect';
import { Badge, Button, DateField, Dialog, Disclosure, ErrorBox, NumberInput, Pagination, ResultsRegion, Segmented, Select, SkeletonTable, Table, TableEmpty, TableScroll, TBody, TD, TH, THead, TR } from '../../../components/ui';
import { idParam, oneOf, withParam } from '../../../domain/listParams';
import { CUSTOMER_LEVEL } from '../../../domain/priceLevels';
import { flag, text as textFilter, useListFilters } from '../../../hooks/useListFilters';
import { useActor } from '../../../hooks/useActor';
import { useAction, useCustomer, useCustomerPicker } from '../../../hooks/useApi';
import { useAppMutation } from '../../../hooks/useAppMutation';
import { useCustomerPriceActions, useCustomerProducts } from '../../../hooks/useCustomerPrices';
import { useDebouncedValue } from '../../../hooks/useDebounce';
import { keysetBar, useKeysetPages, useLearnNext } from '../../../hooks/useKeysetPages';
import { useLevelName, usePriceLevels } from '../../../hooks/usePriceLevels';
import { useUnsavedGuard } from '../../../hooks/useUnsavedGuard';
import { useKeys } from '../../../keyboard/useKeys';
import { csvFileName, downloadCsv } from '../../../lib/csv';
import { countOf, formatINR } from '../../../lib/format';
import { formatRate, rateOf, rateProblem, rateText, RATE_STEP } from '../../../lib/rate';
import { businessToday, formatBusinessDate, formatInstant } from '../../../lib/time';
import { askReason } from '../../../store/noteDialog';
import { toast } from '../../../store/toast';
import { CustomerPriceImport } from './CustomerPriceImport';
import { CustomerPriceHistory, PriceRefreshes, PriceStateBadge } from './PriceRefreshes';
import { PriceRules } from './PriceRules';

const PARTS = ['products', 'rules', 'history', 'updates'] as const;
type Tab = (typeof PARTS)[number];
/** Each part's filters in the address: the products' search and "own only", the rules' deactivated, the history's days. */
const CUSTOMER_FILTER_KEYS = ['part', 'q', 'own', 'rulesAll', 'changedFrom', 'changedTo'] as const;

export function CustomerPrices() {
  const actor = useActor();
  const canEdit = actor.heldCan(DESK_ACCESS.customerPrices);
  const fieldId = useId();
  // Customers are searched on the server as you type (one page of matches per pause), never read whole
  const [text, setText] = useState('');
  const search = useCustomerPicker(text);
  const options = useMemo<SelectOption[]>(() => (search.data?.rows ?? []).map((c) => ({ value: c.id, label: c.name, hint: [c.code, c.area].filter(Boolean).join(' · ') || undefined })), [search.data]);
  // The customer, the part and each part's filters in the address (27 Nov 2026), so a refresh or Back keeps the view
  const [params, setParams] = useSearchParams();
  const customerId = idParam(params, 'customer') || null;
  const customerQuery = useCustomer(customerId);
  const customer = customerQuery.data ?? null;
  const tab: Tab = oneOf(params, 'part', PARTS) || 'products';
  // The parts as the shared tabs (29 Nov 2026; a Segmented before): each a link to this address with its `part`, the products
  // with none, so the customer and the filters stay
  const { pathname } = useLocation();
  const partTabs = useMemo(() => {
    const at = (t: Tab) => `${pathname}?${withParam(params, 'part', t === 'products' ? '' : t).toString()}`;
    return [
      { to: at('products'), label: 'Products and prices' },
      { to: at('rules'), label: 'Wider rules' },
      { to: at('history'), label: 'History' },
      { to: at('updates'), label: 'Updates at work' },
    ];
  }, [pathname, params]);
  // Another customer starts on its products with no filter of the last one
  const setCustomerId = (id: string | null) =>
    setParams(
      (p) => {
        const q = withParam(p, 'customer', id);
        for (const k of CUSTOMER_FILTER_KEYS) q.delete(k);
        return q;
      },
      { replace: true },
    );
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
          options={options}
          onSearch={setText}
          loading={search.isFetching}
          more={moreMatches(options.length, search.data?.total, search.data?.capped)}
          selectedLabel={customer?.name}
          searchPlaceholder="Name, code, phone or GSTIN"
          placeholder="Search a customer…"
        />
        {customerQuery.error && <LoadFailed error={customerQuery.error} onRetry={customerQuery.refetch} what="this customer" />}
        {customerId && <SectionNav label="Part of the customer’s prices" sections={partTabs} className="" level="secondary" />}
      </section>
      {customerId && tab === 'products' && <Products key={customerId} customerId={customerId} name={customer?.name ?? 'This customer'} active={customer?.active ?? true} canEdit={canEdit} />}
      {customerId && tab === 'rules' && <PriceRules key={customerId} customerId={customerId} canEdit={canEdit && (customer?.active ?? true)} />}
      {customerId && tab === 'history' && <CustomerPriceHistory key={customerId} customerId={customerId} />}
      {customerId && tab === 'updates' && <PriceRefreshes key={customerId} customerId={customerId} />}
    </div>
  );
}

/** What was typed for one product, kept across pages until it is saved or put back. */
interface Draft {
  name: string;
  body: Omit<PriceRowBody, 'itemId' | 'version'>;
  /** The version the row was read with when it was typed: a save refuses the row once somebody changed it since. */
  version: number | null;
  /** Somebody changed it since it was typed (PRICES_CHANGED): what it is now. */
  changed?: string;
}

const days = (from: string, to: string | null | undefined) => `${from > businessToday() ? `from ${formatBusinessDate(from)}` : ''}${to ? `${from > businessToday() ? ' ' : ''}to ${formatBusinessDate(to)}` : ''}`;

function Products({ customerId, name, active, canEdit }: { customerId: string; name: string; active: boolean; canEdit: boolean }) {
  const levelName = useLevelName();
  const edits = canEdit && active;
  const f = useListFilters({ q: textFilter(), own: flag('own') });
  const text = f.values.q;
  const words = useDebouncedValue(text.trim());
  const ownOnly = f.values.own;
  const pages = useKeysetPages(`${words}|${ownOnly}`);
  const { data, isLoading, isFetching, isPlaceholderData, error, refetch } = useCustomerProducts(customerId, { search: words, ownOnly, cursor: pages.cursor, limit: pages.pageSize });
  useLearnNext(pages, data, !isPlaceholderData);
  const rows = data?.items ?? [];
  const bar = keysetBar(pages.page, pages.pageSize, rows.length, data?.nextCursor);

  // What is typed: the box's own text by item, and the changes it makes
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const list = Object.entries(drafts);
  const bad = list.some(([, d]) => d.body.kind === 'FIXED' && d.body.action !== 'REMOVE' && !((d.body.price ?? 0) > 0));
  useUnsavedGuard(list.length > 0, 'the prices typed');
  const [editing, setEditing] = useState<ApiCustomerProduct | null>(null);
  const [importing, setImporting] = useState(false);
  const actions = useCustomerPriceActions();

  const put = (itemId: string, d: Draft | null) =>
    setDrafts((all) => {
      const next = { ...all };
      if (d) next[itemId] = d;
      else delete next[itemId];
      return next;
    });
  const unset = (itemId: string) => {
    put(itemId, null);
    setTyped((all) => Object.fromEntries(Object.entries(all).filter(([id]) => id !== itemId)));
  };
  const clear = () => {
    setDrafts({});
    setTyped({});
  };
  /** A price typed in the row's box: the same as before is no change. */
  const type = (r: ApiCustomerProduct, raw: string) => {
    setTyped((t) => ({ ...t, [r.itemId]: raw }));
    const price = rateOf(raw);
    const same = r.own?.kind === 'FIXED' && price === r.own.unitPrice;
    if (raw.trim() === '' || same) return put(r.itemId, null);
    put(r.itemId, { name: r.item.name ?? r.item.sku ?? r.itemId, body: { kind: 'FIXED', price: price ?? 0 }, version: drafts[r.itemId]?.version ?? r.version });
  };

  const save = useAppMutation(({ reason }: { reason: string }) => actions.save(customerId, list.map(([itemId, d]) => ({ itemId, ...d.body, version: d.version })), reason), {
    quietError: true,
    onSuccess: (r) => {
      toast.success(`${countOf(r.changed, 'price')} saved for ${name}.`);
      clear();
    },
    onError: (e) => {
      // Each changed row is shown with what it is now; saving again is then the person's choice, on that version
      if (!isApiError(e) || e.code !== 'PRICES_CHANGED') return;
      const now = (e.details as { rows?: { itemId: string; version: number | null; unitPrice: number | null }[] } | null)?.rows ?? [];
      setDrafts((all) => {
        const next = { ...all };
        for (const r of now) if (next[r.itemId]) next[r.itemId] = { ...next[r.itemId], version: r.version, changed: r.unitPrice != null ? formatRate(r.unitPrice) : 'no price of its own' };
        return next;
      });
    },
  });
  const askSave = async () => {
    if (!list.length || bad || list.length > MAX_PRICE_ROWS) return;
    const reason = await askReason({ title: `Save ${countOf(list.length, 'price')} for ${name}?`, message: 'All of them are saved, or none. Orders made from now on take them.', confirmLabel: 'Save', label: 'Reason (logged)', placeholder: 'Annual contract rates', review: { document: `Customer prices for ${name}`, party: name, figures: [{ label: 'Prices saved', value: list.length.toLocaleString('en-IN') }], tally: false } });
    if (reason) save.mutate({ reason });
  };
  useKeys('Customer prices', edits ? [{ id: 'save', run: () => void askSave() }] : []);
  const exportCsv = useAction(async () => {
    const file = csvFileName('customer-prices', businessToday());
    downloadCsv(file, await actions.exportCsv(customerId));
    return file;
  });

  return (
    <div className="space-y-3">
      <SearchFilterBar
        search={{ value: text, onChange: (v) => f.set('q', v), placeholder: 'Product name or SKU', label: 'Search the products' }}
        toggles={[{ id: 'own', label: 'Only products with a price of its own', value: ownOnly, onChange: (v) => f.set('own', v) }]}
        onClear={f.clear}
        keysName="Customer products"
        actions={
          <span className="flex flex-wrap gap-2">
            <Button variant="secondary" offline="ok" busy={exportCsv.isPending} busyLabel="Exporting…" onClick={() => exportCsv.mutate(undefined, { onSuccess: (f) => toast.success(`${f} downloaded.`) })}>
              <Download className="h-4 w-4" /> Export CSV
            </Button>
            {edits && (
              <Button variant="secondary" offline="pause" onClick={() => setImporting(true)}>
                <Upload className="h-4 w-4" /> Import CSV
              </Button>
            )}
          </span>
        }
      />
      <div className="flex flex-wrap items-center gap-3 text-sm text-slate-700">
        {data && (
          <span>
            Level: <b>{data.customer.levelName}</b>
            {data.customer.priceLevelCode ? '' : ' (its channel’s)'}
          </span>
        )}
        {!active && <Badge>Deactivated: its prices are kept as they are</Badge>}
        {!canEdit && <span className="text-slate-600">Only whoever manages customer prices changes them.</span>}
      </div>
      <ResultsRegion aria-busy={isFetching || undefined}>
        {error && !data ? (
          <LoadFailed error={error} onRetry={refetch} what={`${name}'s prices`} />
        ) : isLoading ? (
          <SkeletonTable columns={5} rows={8} widths={[2.4, 1, 1.6, 1.2, 0.8]} tableOnly label="Loading the products…" />
        ) : (
          <section className="card overflow-hidden">
            <TableScroll label="Products and prices" floatingHeader>
              <Table className="min-w-[60rem]">
                <THead>
                  <TH>Product</TH>
                  <TH numeric width="9rem">
                    Pays today
                  </TH>
                  <TH width="16rem">Where it comes from</TH>
                  <TH numeric width="11rem">
                    Price of its own
                  </TH>
                  {edits && <TH width="9rem" />}
                </THead>
                <TBody>
                  {rows.length === 0 && (
                    <TableEmpty
                      colSpan={edits ? 5 : 4}
                      title={ownOnly && !words ? 'No price of its own' : words ? 'No products match these filters' : 'No product yet'}
                      description={data?.searchCapped ? 'The search looked through many products and found none yet: the next page goes on.' : undefined}
                      {...(f.active > 0 ? { actionLabel: 'Clear filters', onAction: f.clear } : {})}
                    />
                  )}
                  {rows.map((r) => {
                    const d = drafts[r.itemId];
                    const raw = typed[r.itemId];
                    const problem = raw !== undefined ? (rateProblem(raw) ?? ((rateOf(raw) ?? 0) > MAX_PRICE ? `At most ${formatINR(MAX_PRICE)}.` : null)) : null;
                    const own = r.own;
                    return (
                      <TR key={r.itemId} className="align-top">
                        <TD>
                          <div className="font-medium text-slate-900">{r.item.name ?? r.itemId}</div>
                          <div className="text-xs text-slate-600">{[r.item.sku, r.item.uom].filter(Boolean).join(' · ')}</div>
                        </TD>
                        <TD numeric className="font-semibold">
                          {r.price != null ? formatRate(r.price) : <span className="text-amber-700">blank</span>}
                          <PriceStateBadge state={r.priceState} />
                        </TD>
                        <TD className="text-xs text-slate-700">
                          {r.label ?? levelName(r.levelCode)}
                          {r.fallback && <span className="block text-amber-800">{levelName(r.level)} has no price: the fallback’s is taken</span>}
                          {r.percent != null && r.basePrice != null && (
                            <span className="block text-slate-600">
                              {formatRate(r.basePrice)} {r.percent >= 0 ? '+' : ''}
                              {r.percent}%
                            </span>
                          )}
                          {r.otherwise && (
                            <span className="block text-slate-600">
                              Otherwise {r.otherwise.price != null ? formatRate(r.otherwise.price) : 'blank'}
                              {r.otherwise.label ? ` (${r.otherwise.label})` : ''}
                            </span>
                          )}
                        </TD>
                        <TD align="right">
                          {edits ? (
                            d && (d.body.action === 'REMOVE' || d.body.kind === 'PERCENT') ? (
                              <span className="text-xs font-semibold text-indigo-800">{d.body.action === 'REMOVE' ? 'Taken off when saved' : `${d.body.percent}% on ${levelName(d.body.baseLevelCode)} when saved`}</span>
                            ) : (
                              <NumberInput
                                min={0}
                                step={RATE_STEP}
                                className="w-36 text-right tabular-nums"
                                aria-label={`Price of its own for ${r.item.name ?? r.item.sku ?? 'this product'}`}
                                aria-invalid={!!problem || undefined}
                                placeholder={own ? undefined : 'none'}
                                value={raw ?? (own?.kind === 'FIXED' && own.unitPrice != null ? rateText(own.unitPrice) : '')}
                                onChange={(e) => type(r, e.target.value)}
                              />
                            )
                          ) : own ? (
                            <span className="tabular-nums">{own.unitPrice != null ? formatRate(own.unitPrice) : '—'}</span>
                          ) : (
                            <span className="text-slate-500">none</span>
                          )}
                          {problem && <div className="mt-1 text-xs text-rose-700">{problem}</div>}
                          {d?.changed && <div className="mt-1 text-xs text-amber-800">Changed meanwhile: now {d.changed}. Save again to replace it.</div>}
                          {own && (
                            <div className="mt-1 text-[11px] text-slate-600">
                              {own.kind === 'PERCENT' && `${own.percent}% on ${levelName(own.baseLevelCode)}${own.unitPrice != null ? `, ${formatRate(own.unitPrice)}` : ''}. `}
                              {days(own.effectiveFrom, own.effectiveTo)}
                              {own.source === 'SAMPLES' ? ` Most billed rate, ${own.sampleCount ?? 0} times` : ` Set ${formatInstant(own.updatedAt)}`}
                            </div>
                          )}
                        </TD>
                        {edits && (
                          <TD align="right">
                            <span className="inline-flex gap-1">
                              {d ? (
                                <Button size="sm" variant="ghost" onClick={() => unset(r.itemId)}>
                                  <Undo2 className="h-3.5 w-3.5" /> Put back<span className="sr-only"> {r.item.name}</span>
                                </Button>
                              ) : (
                                <Button size="sm" variant="ghost" onClick={() => setEditing(r)}>
                                  <Pencil className="h-3.5 w-3.5" /> More<span className="sr-only"> for {r.item.name}</span>
                                </Button>
                              )}
                            </span>
                          </TD>
                        )}
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
            </TableScroll>
            <div className="border-t border-slate-100 px-4 py-2">
              <Pagination page={pages.page} pageSize={pages.pageSize} total={bar.total} more={bar.more} onPageChange={pages.setPage} onPageSizeChange={pages.setPageSize} noun="products" loading={isFetching} />
            </div>
          </section>
        )}
      </ResultsRegion>

      {edits && list.length > 0 && (
        <section className="card sticky bottom-2 z-10 space-y-2 p-4 shadow-lg" aria-label="Prices to save">
          <ErrorBox error={save.error} />
          {list.length > MAX_PRICE_ROWS && <p className="text-sm text-rose-700">At most {MAX_PRICE_ROWS} prices are saved at once: put some back, or use the CSV.</p>}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Disclosure summary={`${countOf(list.length, 'price')} to save`} summaryClassName="text-sm font-semibold text-slate-800" panelClassName="pt-2">
              <ul className="max-h-48 space-y-1 overflow-auto text-sm">
                {list.map(([itemId, d]) => (
                  <li key={itemId} className="flex items-center gap-2">
                    <span>
                      {d.name}: {d.body.action === 'REMOVE' ? 'taken off' : d.body.kind === 'PERCENT' ? `${d.body.percent}% on ${levelName(d.body.baseLevelCode)}` : formatRate(d.body.price ?? 0)}
                    </span>
                    <button type="button" className="rounded p-1 text-slate-600 hover:text-rose-700" aria-label={`Put back ${d.name}`} onClick={() => unset(itemId)}>
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            </Disclosure>
            <span className="flex gap-2">
              <Button variant="secondary" disabled={save.isPending} onClick={clear}>
                Put all back
              </Button>
              <Button offline="pause" disabled={bad || list.length > MAX_PRICE_ROWS} busy={save.isPending} busyLabel="Saving…" onClick={() => void askSave()}>
                Save prices
              </Button>
            </span>
          </div>
        </section>
      )}
      {editing && (
        <OnePrice
          row={editing}
          onClose={() => setEditing(null)}
          onSet={(body) => {
            put(editing.itemId, { name: editing.item.name ?? editing.itemId, body, version: editing.version });
            if (body.kind === 'FIXED' && body.price != null) setTyped((t) => ({ ...t, [editing.itemId]: rateText(body.price!) }));
            setEditing(null);
          }}
        />
      )}
      {importing && <CustomerPriceImport customerId={customerId} name={name} onClose={() => setImporting(false)} />}
    </div>
  );
}

/** One product's price whole: typed or a percentage on a base level, its days, or taken off. Added to what is to be saved. */
function OnePrice({ row, onSet, onClose }: { row: ApiCustomerProduct; onSet: (body: Draft['body']) => void; onClose: () => void }) {
  const { data: levels } = usePriceLevels();
  const own = row.own;
  const [kind, setKind] = useState<'FIXED' | 'PERCENT'>(own?.kind === 'PERCENT' ? 'PERCENT' : 'FIXED');
  const [price, setPrice] = useState(own?.kind === 'FIXED' && own.unitPrice != null ? rateText(own.unitPrice) : '');
  const [base, setBase] = useState(own?.baseLevelCode ?? CUSTOMER_LEVEL);
  const [percent, setPercent] = useState(own?.percent != null ? String(own.percent) : '');
  const [from, setFrom] = useState(own && own.effectiveFrom > businessToday() ? own.effectiveFrom : businessToday());
  const [to, setTo] = useState(own?.effectiveTo ?? '');
  const id = useId();
  const pct = Number(percent);
  const pctBad = percent !== '' && (!/^-?\d+(\.\d{1,4})?$/.test(percent.trim()) || pct <= -100 || pct > 1000) ? 'A percentage above -100, up to 1,000, with at most 4 decimals.' : null;
  const priceBad = rateProblem(price);
  const ready = (kind === 'FIXED' ? (rateOf(price) ?? 0) > 0 && (rateOf(price) ?? 0) <= MAX_PRICE : percent !== '' && !pctBad) && (!to || to >= from);
  const set = () => ready && onSet({ kind, ...(kind === 'FIXED' ? { price: rateOf(price)! } : { baseLevelCode: base, percent: pct }), effectiveFrom: from, effectiveTo: to || null });
  return (
    <Dialog
      open
      title={row.item.name ?? 'Price'}
      subtitle={`Now ${row.price != null ? formatRate(row.price) : 'blank'}${row.label ? ` (${row.label})` : ''}`}
      onClose={onClose}
      footer={
        <>
          {own && (
            <Button variant="secondary" className="mr-auto text-rose-700" onClick={() => onSet({ action: 'REMOVE' })}>
              Take its own price off
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!ready} onClick={set}>
            Add to the prices to save
          </Button>
        </>
      }
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          set();
        }}
      >
        <Segmented<'FIXED' | 'PERCENT'>
          ariaLabel="Kind"
          value={kind}
          onChange={setKind}
          options={[
            { value: 'FIXED', label: 'A price' },
            { value: 'PERCENT', label: 'A percentage on a level' },
          ]}
        />
        {kind === 'FIXED' ? (
          <div>
            <label className="label" htmlFor={`${id}-p`}>
              Price (₹ per {row.item.uom ?? 'unit'}, before GST)
            </label>
            <NumberInput id={`${id}-p`} min={0} step={RATE_STEP} className="w-40 text-right tabular-nums" value={price} onChange={(e) => setPrice(e.target.value)} data-autofocus />
            {priceBad && <p className="mt-1 text-xs text-rose-700">{priceBad}</p>}
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor={`${id}-b`}>
                On the price of
              </label>
              <Select id={`${id}-b`} value={base} onChange={setBase} options={[{ value: CUSTOMER_LEVEL, label: 'The customer’s level' }, ...(levels ?? []).filter((l) => l.active || l.code === base).map((l) => ({ value: l.code, label: l.name }))]} />
            </div>
            <div>
              <label className="label" htmlFor={`${id}-pct`}>
                Percentage (minus for less)
              </label>
              <input id={`${id}-pct`} className="input w-32 text-right tabular-nums" inputMode="decimal" value={percent} onChange={(e) => setPercent(e.target.value.trim())} />
              {pctBad && <p className="mt-1 text-xs text-rose-700">{pctBad}</p>}
            </div>
            <p className="text-xs text-slate-600 sm:col-span-2">The price follows the level: when the level’s price changes, this one is worked out again by itself.</p>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor={`${id}-f`}>
              From
            </label>
            <DateField id={`${id}-f`} min={businessToday()} value={from} onChange={setFrom} />
          </div>
          <div>
            <label className="label" htmlFor={`${id}-t`}>
              Last day <span className="font-normal text-slate-500">(empty: until changed)</span>
            </label>
            <DateField id={`${id}-t`} min={from} value={to} onChange={setTo} />
          </div>
        </div>
        {own && from > businessToday() && own.effectiveFrom <= businessToday() && <p className="text-xs text-amber-800">A price in force today cannot be replaced by one dated ahead: set the new one on its day, or end this one first.</p>}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
