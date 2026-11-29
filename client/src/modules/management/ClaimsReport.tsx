// Possible claims (release 0.1.0, A10; choice-doc plans/0.1.0/S3-BUILD-CONTRACT.md sections 7.4, 7.5 and 7.7), a tab of the
// reports page for holders of reports:claims_view. Its own route, GET /reports/CLAIMS, not the report registry's: sale lines
// billed below their frozen batch cost (LOSS) and sales billing tagged as a possible claim (TAGGED), newest invoice first, a
// keyset page at a time. The filters live in the address bar (domain/claimsReport.ts): kind, brand, supplier, the invoice
// dates and "tagged between". Tagged between lists tagged sales only, in the order they were tagged, and the service refuses
// kind LOSS with it, so choosing one takes the other off and the screen says so. No range limit. The first page carries the totals, the
// cards and the count, kept on screen while later pages load. Loss amounts are cost: the service sends them only to holders of
// pricing:cost_view or reports:margin_view, and the columns follow what it sends. The CSV is the service's own, streamed.
// Keys: Tab through the filters and the table's links; [ ] PageUp PageDown turn the page.
import { Download, FileWarning } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { ApiClaimRow, ApiClaimsPage } from '../../api/analyticsClaims';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { LoadFailed } from '../../components/messages';
import { type SelectOption } from '../../components/SearchSelect';
import { Button, EmptyState, PageLoadingIndicator, Pagination, ResultsRegion, SkeletonTable, Table, TableScroll, TBody, TD, TFoot, TH, THead, TR, cx } from '../../components/ui';
import { SearchFilterBar, type FilterFacet } from '../../components/SearchFilterBar';
import { CLAIM_KIND_LABEL, CLAIM_KINDS, claimsFiltered, claimsFiltersOf, clearClaimsFilters, taggedBetween, withClaimsFilter, type ClaimsFilterKey, type ClaimsFilters } from '../../domain/claimsReport';
import type { ColumnKind } from '../../domain/reports';
import { useActor } from '../../hooks/useActor';
import { useAction } from '../../hooks/useApi';
import { useAnalyticsActions } from '../../hooks/useAnalyticsActions';
import { keysetBar, useKeysetPages, useLearnNext } from '../../hooks/useKeysetPages';
import { useSupplierSearch } from '../../hooks/usePurchaseLists';
import { useTaxonOptions } from '../../hooks/useTaxa';
import { useClaimsPage, useClaimsTotals } from '../../hooks/useSupervisorPages';
import { countOf, formatINR, formatQty } from '../../lib/format';
import { businessToday, formatBusinessDate, formatInstant } from '../../lib/time';
import { toast } from '../../store/toast';
import { OrderDetailModal } from '../billing/OrderDetail';
import { isNumericKind, reportCellLayout, reportColumnWidth } from './reportColumns';
import { formatRate } from '../../lib/rate';

type Column = ApiClaimsPage['columns'][number];

/** A cell by its column's kind: amounts in rupees, rates with 2 to 4 decimals, quantities to three places, dates as 17 Nov 2026; a dash for nothing. */
export function claimCell(kind: ColumnKind | null | undefined, v: unknown) {
  if (v == null || v === '') return <span className="text-slate-400">—</span>;
  switch (kind) {
    case 'money':
      return <span className={cx(Number(v) < 0 && 'text-rose-700')}>{formatINR(Number(v))}</span>;
    case 'rate':
      return <span className={cx(Number(v) < 0 && 'text-rose-700')}>{formatRate(Number(v))}</span>;
    case 'qty':
      return formatQty(Number(v), 3);
    case 'int':
      return Number(v).toLocaleString('en-IN');
    case 'date':
      return formatBusinessDate(String(v));
    default:
      return String(v);
  }
}

export default function ClaimsReport() {
  const actor = useActor();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => claimsFiltersOf(params), [params]);
  const filterKey = JSON.stringify(filters);
  const pages = useKeysetPages(filterKey, 50);
  const { data, isLoading, isFetching, isPlaceholderData, error, refetch } = useClaimsPage(filters, pages.cursor, pages.pageSize);
  useLearnNext(pages, data, !isPlaceholderData);
  // The totals, cards and count come on the first page: on a later page they are page 1's (the same cached answer)
  const first = useClaimsTotals(filters, pages.pageSize, pages.page > 1);
  const head = pages.page === 1 ? data : first.data;
  const rows = data?.items ?? [];
  const refreshing = isFetching && !isLoading;
  const setFilter = (key: ClaimsFilterKey, value: string | null) => setParams((p) => withClaimsFilter(p, key, value), { replace: true });
  const [today] = useState(() => businessToday());
  const bar = keysetBar(pages.page, pages.pageSize, rows.length, data?.nextCursor);
  const columns = (data?.columns ?? []).filter((c) => !c.csvOnly);
  const [orderId, setOrderId] = useState<string | null>(null);

  // The brand filter goes by its id; a brand merged into it counts with it, so a row may carry another name. Its list needs a
  // permission of its own: without it the filter in the address is shown and can be taken off, not chosen (a pill). The brand
  // list is asked once its filter opens
  const mayPickBrand = actor.can(DESK_ACCESS.taxaRead);
  const [brandText, setBrandText] = useState<string | null>(null);
  const brands = useTaxonOptions('BRAND', brandText ?? '', mayPickBrand && brandText !== null);
  const brandName = filters.brandId ? (rows.find((r) => r.brandId === filters.brandId)?.brand ?? brands.options.find((b) => b.value === filters.brandId)?.label ?? 'The chosen brand') : undefined;

  // The supplier filter searches the suppliers on the server as you type
  const [supplierText, setSupplierText] = useState('');
  const suppliers = useSupplierSearch(supplierText, true, true);
  const supplierOptions = useMemo<SelectOption[]>(() => suppliers.rows.map((s) => ({ value: s.id, label: `${s.name}${s.active ? '' : ' (inactive)'}`, hint: s.code })), [suppliers.rows]);
  const supplierName = filters.supplierId ? (rows.find((r) => r.supplierId === filters.supplierId)?.supplier ?? suppliers.rows.find((s) => s.id === filters.supplierId)?.name ?? 'The chosen supplier') : undefined;

  // The supplier and the brand are filters of the bar searched on the server (they led the strip as pickers of their own until
  // 29 Nov 2026); with the two date ranges that is four, so the bar keeps the supplier and the invoice date in the strip and
  // folds the brand and Tagged between under "More filters" on a desktop
  const supplierId = filters.supplierId ?? '';
  const brandId = filters.brandId ?? '';
  const facets = useMemo<FilterFacet[]>(
    () => [
      {
        id: 'supplier',
        label: 'Supplier',
        value: supplierId,
        allLabel: 'All suppliers',
        options: supplierOptions,
        onChange: (v) => setParams((p) => withClaimsFilter(p, 'supplier', v || null), { replace: true }),
        search: { placeholder: 'Supplier name or code', onSearch: setSupplierText, loading: suppliers.loading, total: suppliers.total, capped: suppliers.capped, selectedName: supplierName },
      },
      ...(mayPickBrand
        ? [
            {
              id: 'brand',
              label: 'Brand',
              value: brandId,
              allLabel: 'All brands',
              options: brands.options,
              onChange: (v: string) => setParams((p) => withClaimsFilter(p, 'brandId', v || null), { replace: true }),
              search: { placeholder: 'Brand name', onSearch: setBrandText, loading: brands.loading, total: brands.total, capped: brands.capped, selectedName: brandName },
            },
          ]
        : []),
    ],
    [supplierId, supplierOptions, suppliers.loading, suppliers.total, suppliers.capped, supplierName, mayPickBrand, brandId, brands.options, brands.loading, brands.total, brands.capped, brandName, setParams],
  );

  const analytics = useAnalyticsActions();
  const save = useAction(() => analytics.downloadClaims(filters));
  const download = () => save.mutate(undefined, { onSuccess: (r) => toast.success(`${r.fileName} downloaded.`) });
  const filtered = claimsFiltered(filters);
  const clear = () => setParams((p) => clearClaimsFilters(p), { replace: true });
  const mayOpenOrder = actor.can(DESK_ACCESS.ordersView);
  const mayOpenSupplier = actor.can(DESK_ACCESS.supplierLedgerView);
  const mayOpenCustomer = actor.can(DESK_ACCESS.customerLedgerView);
  const linkFor = (key: string, r: ApiClaimRow): (() => void) | null => {
    if (key === 'invoiceNo' && mayOpenOrder) return () => setOrderId(r.orderId);
    if (key === 'customer' && r.customerId && mayOpenCustomer) return () => navigate(`/billing/customers/${r.customerId}`);
    if (key === 'supplier' && r.supplierId && mayOpenSupplier) return () => navigate(`/purchase/suppliers/${r.supplierId}`);
    return null;
  };

  return (
    <div className="space-y-4">
      <div className="min-w-0">
        <h2 className="text-base font-semibold text-slate-900">Possible claims</h2>
        <p className="text-sm text-slate-600">Sale lines billed below the batch cost frozen when they were billed, and sales billing tagged as a claim to make, newest invoice first.</p>
      </div>
      {/* One filter strip (29 Nov 2026, the owner's review: a card of chips, two pickers, two dates and a help line). The kind is
          the main view, as chips; the supplier and the brand, searched on the server as you type, and the two date ranges are
          its filters; the CSV on the right. */}
      <SearchFilterBar
        filters={facets}
        dates={[
          {
            id: 'invoiced',
            label: 'Invoice date',
            inline: true,
            placeholder: 'This month',
            value: { from: filters.from ?? '', to: filters.to ?? '' },
            max: today,
            onChange: (r) => setParams((p) => withClaimsFilter(withClaimsFilter(p, 'from', r.from || null), 'to', r.to || null), { replace: true }),
          },
          {
            id: 'tagged',
            label: 'Tagged between',
            placeholder: 'Tagged any day',
            value: { from: filters.taggedFrom ?? '', to: filters.taggedTo ?? '' },
            max: today,
            onChange: (r) => setParams((p) => withClaimsFilter(withClaimsFilter(p, 'taggedFrom', r.from || null), 'taggedTo', r.to || null), { replace: true }),
          },
        ]}
        chips={{ id: 'kind', label: 'Kind', value: filters.kind ?? '', allLabel: 'Both', onChange: (k) => setFilter('kind', k || null), options: KIND_CHIPS }}
        pills={!mayPickBrand && filters.brandId ? [{ id: 'brand', text: `Brand: ${brandName}`, onRemove: () => setFilter('brandId', null) }] : undefined}
        onClear={clear}
        keysName="Possible claims"
        actions={
          <Button offline="pause" onClick={download} disabled={!data || !!error} busy={save.isPending} busyLabel="Downloading…">
            <Download className="h-4 w-4" /> Download CSV
          </Button>
        }
      />
      {/* Loss lines and Tagged between cannot go together (the service lists only tagged sales by tag day): both stay offered,
          and choosing one takes the other off, said here (29 Nov 2026: the Loss chip used to vanish without a word) */}
      <p className="-mt-2 text-xs text-slate-600">{claimsKindHint(filters)}</p>

      <ResultsRegion aria-busy={refreshing || undefined}>
        {error && !data ? (
          <LoadFailed error={error} onRetry={refetch} what="the possible claims" />
        ) : !data ? (
          <SkeletonTable columns={8} rows={8} widths={[1, 1, 1.2, 2, 2, 1.2, 1.6, 1.2]} label="Loading the possible claims…" />
        ) : (
          <div className="space-y-4">
            {head?.summary && (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {head.summary.map((s) => (
                  <div key={s.label} className="card p-4">
                    <div className="text-xs font-medium text-slate-600">{s.label}</div>
                    <div className="mt-0.5 text-xl font-semibold tracking-tight text-slate-900 tabular-nums">{s.kind === 'money' ? formatINR(s.value) : s.value.toLocaleString('en-IN')}</div>
                    {s.hint && <div className="mt-0.5 text-xs text-slate-600">{s.hint}</div>}
                  </div>
                ))}
              </div>
            )}
            {head?.gathered && (head.gathered.asOf === null || !head.gathered.complete || head.gathered.stopped) && (
              <p role="status" className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-900 ring-1 ring-inset ring-amber-200">
                {head.gathered.stopped
                  ? 'The gathering of loss lines stopped and waits for a person (Settings, Jobs): those of the latest sales may be missing.'
                  : head.gathered.asOf === null
                    ? 'Loss lines are not gathered yet: none can show. Tagged sales show as usual.'
                    : `Loss lines are gathered up to ${formatInstant(head.gathered.asOf)}; the sales before are still being gathered, so some do not show yet.`}
              </p>
            )}
            {rows.length === 0 ? (
              <EmptyState
                icon={FileWarning}
                title={filtered ? 'No possible claims match these filters' : 'No possible claims this month'}
                description={filtered ? 'No loss line or tagged sale for this kind, brand, supplier or dates. Widen the dates or clear the filters.' : 'No sale line was billed below its batch cost this month, and no sale is tagged as a claim.'}
                {...(filtered ? { actionLabel: 'Clear filters', onAction: clear } : {})}
              />
            ) : (
              <div className="relative">
                <PageLoadingIndicator active={refreshing} />
                <TableScroll label="Possible claims" stickyFirst floatingHeader className="card">
                  <Table className="min-w-[1080px]" widths={columns.map((c) => reportColumnWidth({ key: c.key, kind: c.kind ?? undefined }))}>
                    <THead>
                      {columns.map((c) => (
                        <TH key={c.key} align={isNumericKind(c.kind ?? undefined) ? 'right' : undefined}>
                          {c.label}
                        </TH>
                      ))}
                    </THead>
                    <TBody className="tabular-nums">
                      {rows.map((r) => (
                        <TR key={r.id} hover={false}>
                          {columns.map((c) => (
                            <ClaimTd key={c.key} column={c} row={r} go={linkFor(c.key, r)} />
                          ))}
                        </TR>
                      ))}
                    </TBody>
                    {head?.totals && (
                      <TFoot className="tabular-nums">
                        {columns.map((c, i) => (
                          <TD key={c.key} numeric={isNumericKind(c.kind ?? undefined)}>
                            {i === 0 ? `Total · ${countOf(head.pagination.totalItems ?? 0, 'row')}` : c.total ? claimCell(c.kind, head.totals?.[c.key] ?? 0) : ''}
                          </TD>
                        ))}
                      </TFoot>
                    )}
                  </Table>
                </TableScroll>
                <Pagination page={pages.page} pageSize={pages.pageSize} total={bar.total} more={bar.more} onPageChange={pages.setPage} onPageSizeChange={pages.setPageSize} pageSizeOptions={[25, 50, 100]} noun="rows" loading={refreshing} />
              </div>
            )}
            {data.notes.length > 0 && (
              <ul className="space-y-1 px-1 text-xs text-slate-600">
                {data.notes.map((n) => (
                  <li key={n}>· {n}</li>
                ))}
                <li>· The CSV carries every row of these filters with the note, who tagged and when, and a totals line.</li>
              </ul>
            )}
          </div>
        )}
      </ResultsRegion>
      <OrderDetailModal orderId={orderId} onClose={() => setOrderId(null)} />
    </div>
  );
}

/** The kind's chips ("Both" is the bar's All). */
const KIND_CHIPS = CLAIM_KINDS.map((k) => ({ value: k, label: CLAIM_KIND_LABEL[k] }));

/** The line under the strip: what Tagged between does, and that Loss lines and Tagged between take each other off. */
export function claimsKindHint(f: ClaimsFilters): string {
  if (f.kind === 'LOSS') return 'Loss lines only. Tagged between is for tagged sales: setting it shows the tagged sales instead and takes Loss lines off.';
  if (taggedBetween(f)) return 'Tagged between: the sales tagged on those days, in the order they were tagged; loss lines are left out. Choosing Loss lines takes Tagged between off.';
  return 'Tagged between lists the tags added on those days, for the claim to send next.';
}

function ClaimTd({ column: c, row, go }: { column: Column; row: ApiClaimRow; go: (() => void) | null }) {
  const v = (row as Record<string, unknown>)[c.key];
  const content = claimCell(c.kind, v);
  return (
    <TD numeric={isNumericKind(c.kind ?? undefined)} className={reportCellLayout({ key: c.key, kind: c.kind ?? undefined })}>
      {go && v ? (
        <button type="button" onClick={go} className="cursor-pointer text-left font-medium text-brand-700 hover:underline">
          {content}
        </button>
      ) : (
        content
      )}
    </TD>
  );
}
