// Customers & dues (blueprint Module H / K): bill-wise outstanding with ageing, the way Tally's
// "Bill-wise Details" groups it. Accepts ?bucket=D30_PLUS, ?overdue=1 and (A2) ?owner=<id>|UNASSIGNED|MINE drill-downs.
// B6: the bucket and overdue drill-downs filter on the server (GET /receivables bucket= and overdue=), with
// the filtered figures (`filtered`) beside the book's; an older service refuses them and the screen says so.
// A2: collection owners — a filter (with "My customers" for a person linked to an owner), totals by owner with
// CSV, and the supervisor's bulk assign (select or filter customers → owner, with a reason; audited).
import { useQueryClient } from '@tanstack/react-query';
import { BookUser, ChevronRight, Download, Search, Upload, UserCheck, UserPlus, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import type { OwnerTotalsView } from '../../api/adminViews';
import type { ReceivableRowView } from '../../api/billingViews';
import { SearchSelect, type SelectOption } from '../../components/SearchSelect';
import { Badge, Button, CreditStageBadge, EmptyState, PageHeader, ResultsRegion, Table, TableScroll, TBody, TD, TH, THead, Tooltip, TR, cx } from '../../components/ui';
import { SkeletonTable } from '../../components/LoadingStates';
import { LoadFailed, Notice } from '../../components/messages';
import { Pagination } from '../../components/Pagination';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { LIVE, useOwners } from '../../hooks/useApi';
import { useReceivablesPage, useSettled } from '../../hooks/usePagedLists';
import { usePageState } from '../../hooks/usePager';
import { useAppMutation } from '../../hooks/useAppMutation';
import { useCustomerMasterActions } from '../../hooks/useCustomerMaster';
import { keyHint } from '../../keyboard/keys';
import { useKeys } from '../../keyboard/useKeys';
import { toast } from '../../store/toast';
import { CustomerForm, ImportCustomers } from './CustomerMaster';
import { CUSTOMER_COLUMNS } from './columns';
import { round2 } from '../../lib/calc';
import { csvFileName, downloadCsv, toCsv } from '../../lib/csv';
import { countOf, formatDate, formatINR, plural } from '../../lib/format';
import { CHANNEL_LABEL } from '../../domain/channels';
import { AGE_BUCKETS, type AgeBucket } from '../../domain/collections';
import { ownerLabel, UNASSIGNED, UNASSIGNED_GROUP } from '../../domain/owners';
import type { CustomerType } from '../../types';

export const CUSTOMER_TYPE_LABEL: Record<CustomerType, string> = { HORECA: 'HoReCa', SUPERMARKET: 'Supermarket', RETAIL: 'Retail', WALKIN: 'Walk-in' };

/** Ordinal one-hue ramp for days past due (light → dark as debt ages); text stays in ink. */
export const BUCKET_STYLE: Record<AgeBucket, { bar: string; text: string }> = {
  CURRENT: { bar: 'bg-slate-300', text: 'text-slate-600' },
  D0_7: { bar: 'bg-rose-300', text: 'text-rose-700' },
  D8_15: { bar: 'bg-rose-400', text: 'text-rose-700' },
  D16_30: { bar: 'bg-rose-600', text: 'text-rose-700' },
  D30_PLUS: { bar: 'bg-rose-800', text: 'text-rose-800' },
};

const MINE = 'MINE';
/** PUT /customers/owner takes at most this many customers at once. */
const MAX_ASSIGN = 500;
const NO_ROWS: ReceivableRowView[] = [];

const loadLive = () => import('../../api/billingLive');

export default function Customers() {
  const { data: ownerData } = useOwners();
  const owners = useMemo(() => ownerData?.owners ?? [], [ownerData]);
  const actor = useActor();
  // Assigning customers to collection owners.
  const supervisor = actor.can(DESK_ACCESS.ownerAssign);
  const mine = owners.filter((o) => o.staffUserId === actor.id);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const bucket = params.get('bucket') as AgeBucket | null;
  const overdueOnly = params.get('overdue') === '1';
  const owner = params.get('owner') ?? '';
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // One page from the server, searched (name or code) and filtered by owner there; a person is linked to one owner at most
  const ownerId = owner === MINE ? mine[0]?.id : owner || undefined;
  const [search, setSearch] = useState('');
  const settled = useSettled(search.trim());
  const pages = usePageState(`${settled}|${ownerId ?? ''}|${bucket ?? ''}|${overdueOnly}`);
  const page = useReceivablesPage({ page: pages.page, limit: pages.pageSize, search: settled, ownerId, bucket: bucket ? [bucket] : undefined, overdue: overdueOnly || undefined });
  const rows = page.data?.rows ?? NO_ROWS;
  // An older receivables service does not know the bucket and overdue filters yet: no page then, and no book summary
  const unsupported = page.data?.unsupported === true;
  const summary = unsupported ? undefined : page.data?.summary;
  const filtered = page.data?.filtered ?? null;
  // The customer master (customer:manage): add, import, download
  const canMaster = actor.can(DESK_ACCESS.customerMasterManage);
  const masterActions = useCustomerMasterActions();
  const [master, setMaster] = useState<'new' | 'import' | null>(null);
  const [exporting, setExporting] = useState(false);
  useKeys('Customers', canMaster ? [{ id: 'create', run: () => setMaster('new') }] : []);
  const exportCustomers = async () => {
    setExporting(true);
    try {
      const name = csvFileName('customers');
      downloadCsv(name, await masterActions.exportCsv());
      toast.success(`${name} downloaded.`);
    } catch (e) {
      toast.error(e as Error);
    } finally {
      setExporting(false);
    }
  };
  const [assignTo, setAssignTo] = useState('');
  const [reason, setReason] = useState('');
  const qc = useQueryClient();
  // PUT /customers/owner (customer:owner_assign): all or nothing, audited; the Tally group follows at the next sync
  const assign = useAppMutation(async () => (await loadLive()).assignCustomerOwner([...selected], assignTo === UNASSIGNED ? null : assignTo, reason), {
    success: (r) => `${countOf(r.changed, 'customer')} now ${r.owner ? `with ${r.owner.name}` : 'unassigned'}${r.unchanged ? ` (${r.unchanged} already ${plural(r.unchanged, 'was', 'were')})` : ''}.`,
    failure: 'Owner not changed',
    onSuccess: () => {
      setSelected(new Set());
      setReason('');
      void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === LIVE });
    },
  });

  // The age and overdue drill-downs are the service's own filters: every row shown matches them
  const shown = rows;
  const pageFiltered = !!(bucket || overdueOnly);

  // Totals by owner, as GET /owners sums them (Unassigned last; the sister company's ledger has no owner and is left out)
  const ownerTotals = useMemo(() => {
    const line = (id: string | null, name: string, count: number, t: OwnerTotalsView | null | undefined) => ({
      id,
      name,
      customers: t?.customers ?? count,
      outstanding: t?.outstanding ?? 0,
      overdue: t?.overdue ?? 0,
      buckets: t?.buckets ?? null,
    });
    return [...owners.map((o) => line(o.id, ownerLabel(o), o.customerCount, o.totals)), line(null, ownerLabel(null), ownerData?.unassigned.customerCount ?? 0, ownerData?.unassigned.totals)];
  }, [owners, ownerData]);
  // The ageing: the whole book's (the service's summary), or the owner's when one is chosen (GET /owners buckets)
  const ownerLine = ownerId ? ownerTotals.find((t) => (t.id ?? UNASSIGNED) === ownerId) : undefined;
  const ownerBuckets = ownerLine?.buckets && ownerLine.buckets.length === AGE_BUCKETS.length ? ownerLine.buckets : null;
  const totals = AGE_BUCKETS.map((b, i) => ({ ...b, amount: round2(ownerBuckets ? ownerBuckets[i] : (summary?.buckets.find((x) => x.key === b.key)?.amount ?? 0)) }));
  const grand = round2(totals.reduce((s, t) => s + t.amount, 0));
  const ageingOf = ownerId && ownerBuckets ? (owner === MINE ? 'my customers' : ownerLabel(owners.find((o) => o.id === owner))) : 'the whole book';

  const exportOwners = () =>
    downloadCsv(
      csvFileName('Receivables by collection owner'),
      toCsv(
        ['Collection owner', 'Customers with dues', 'Outstanding', 'Overdue', ...AGE_BUCKETS.map((b) => (b.key === 'CURRENT' ? b.label : `${b.label} past due`))],
        ownerTotals.map((t) => [t.name, t.customers, t.outstanding, t.overdue, ...(t.buckets ?? AGE_BUCKETS.map(() => null))]),
        [null, 0, 2, 2, 2, 2, 2, 2, 2],
      ),
    );

  const setOwner = (v: string) => {
    if (v === owner) return; // the same owner picked again keeps the ticked customers
    const next = new URLSearchParams(params);
    if (v) next.set('owner', v);
    else next.delete('owner');
    setParams(next);
    setSelected(new Set());
  };
  // The owner filter, and the bulk assign's owners (each with the Tally group the customers move to)
  const ownerFilterOptions: SelectOption[] = [
    { value: '', label: 'All owners' },
    ...(mine.length > 0 ? [{ value: MINE, label: 'My customers' }] : []),
    ...owners.map((o) => ({ value: o.id, label: ownerLabel(o) })),
    { value: UNASSIGNED, label: 'Unassigned' },
  ];
  const assignOptions: SelectOption[] = [...owners.map((o) => ({ value: o.id, label: ownerLabel(o), hint: o.tallyGroup })), { value: UNASSIGNED, label: 'Unassigned', hint: UNASSIGNED_GROUP }];
  const selectable = shown.filter((r) => !r.customer.sisterCompany);
  const allSelected = selectable.length > 0 && selectable.every((r) => selected.has(r.customer.id));
  const toggle = (id: string) => setSelected((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });

  return (
    <div>
      <PageHeader
        eyebrow="Collections"
        title="Customers & dues"
        subtitle="Bill-wise outstanding by age, past the due date. Open a customer for the ledger and to record a payment against old bills."
        actions={
          canMaster && (
            <>
              <Button variant="secondary" onClick={() => void exportCustomers()} busy={exporting} busyLabel="Preparing…">
                <Download className="h-4 w-4" /> Download customers CSV
              </Button>
              <Button variant="secondary" onClick={() => setMaster('import')}>
                <Upload className="h-4 w-4" /> Import CSV
              </Button>
              <Button onClick={() => setMaster('new')} offline="ok">
                <UserPlus className="h-4 w-4" /> New customer <kbd className="kbd ml-1 bg-white/15 text-white ring-white/30">{keyHint('create')}</kbd>
              </Button>
            </>
          )
        }
      />
      {master === 'new' && <CustomerForm onClose={() => setMaster(null)} onSaved={(id) => navigate(`/billing/customers/${id}`)} />}
      {master === 'import' && <ImportCustomers onClose={() => setMaster(null)} />}

      <section className="card mb-5 p-5">
        <div className="mb-3 flex items-baseline justify-between">
          <span className="text-sm font-semibold text-slate-900">Receivables ageing · {ageingOf}</span>
          <span className="text-lg font-semibold tabular-nums">{summary || ownerBuckets ? formatINR(grand) : '…'}</span>
        </div>
        {!summary && page.error && <LoadFailed error={page.error} onRetry={page.refetch} what="the receivables" />}
        <div className="flex h-3 gap-0.5 overflow-hidden rounded-full">
          {totals
            .filter((t) => t.amount > 0)
            .map((t) => (
              // The bucket's words and amount are on screen below; the tooltip repeats them over the bar for a mouse
              <Tooltip key={t.key} content={`${t.label}: ${formatINR(t.amount)}`} block className={BUCKET_STYLE[t.key]?.bar} style={{ width: `${(t.amount / grand) * 100}%` }}>
                <span aria-hidden="true" className="block h-full" />
              </Tooltip>
            ))}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
          {totals.map((t) => (
            <button
              key={t.key}
              type="button"
              aria-pressed={bucket === t.key}
              onClick={() => {
                const next = new URLSearchParams(owner ? { owner } : {});
                if (bucket !== t.key) next.set('bucket', t.key);
                setParams(next);
              }}
              className={cx('rounded-xl border px-3 py-2 text-left transition hover:border-brand-200', bucket === t.key ? 'border-brand-400 bg-brand-50/60' : 'border-slate-200')}
            >
              <span className="flex items-center gap-1.5 text-xs text-slate-500">
                <span className={cx('h-2 w-2 rounded-full', BUCKET_STYLE[t.key]?.bar)} />
                {t.key === 'CURRENT' ? t.label : `${t.label} past due`}
              </span>
              <span className="block text-sm font-semibold tabular-nums text-slate-900">{formatINR(t.amount)}</span>
            </button>
          ))}
        </div>
      </section>

      {owners.length > 0 && (
        <section className="card mb-5 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3">
            <span className="text-sm font-semibold text-slate-900">Totals by collection owner</span>
            <Button size="sm" variant="secondary" offline="ok" onClick={exportOwners}>
              <Download className="h-3.5 w-3.5" /> CSV
            </Button>
          </div>
          <TableScroll label="Totals by collection owner">
            <Table className="min-w-[560px]">
              <THead>
                <TH>Owner</TH>
                <TH numeric>Customers with dues</TH>
                <TH numeric>Outstanding</TH>
                <TH numeric>Overdue</TH>
                <TH numeric>30+ days</TH>
              </THead>
              <TBody>
                {ownerTotals.map((t) => (
                  // A row picks that owner as the filter (and again clears it); the chosen owner's row stays marked
                  <TR key={t.id ?? 'none'} onOpen={() => setOwner(owner === (t.id ?? UNASSIGNED) ? '' : t.id ?? UNASSIGNED)} selected={owner === (t.id ?? UNASSIGNED)}>
                    <TD className={cx('font-medium', t.id ? 'text-slate-900' : 'text-slate-500')}>{t.name}</TD>
                    <TD numeric>{t.customers}</TD>
                    <TD numeric className="font-semibold">
                      {formatINR(t.outstanding)}
                    </TD>
                    <TD numeric className={t.overdue > 0 ? 'text-rose-700' : 'text-slate-400'}>
                      {formatINR(t.overdue)}
                    </TD>
                    <TD numeric className="text-slate-600">
                      {t.buckets ? formatINR(t.buckets[4]) : '—'}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </TableScroll>
        </section>
      )}

      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        {owners.length > 0 && (
          <SearchSelect ariaLabel="Collection owner" className="h-9 w-auto py-1 text-sm" value={owner} onChange={setOwner} options={ownerFilterOptions} />
        )}
        {mine.length > 0 && owner !== MINE && (
          <Button size="sm" variant="secondary" onClick={() => setOwner(MINE)}>
            <UserCheck className="h-3.5 w-3.5" /> My customers
          </Button>
        )}
        <label className="relative">
          <span className="sr-only">Search customers</span>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input type="search" className="input h-9 w-56 max-w-full py-1 pl-8 text-sm" placeholder="Customer name or code…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        {(bucket || overdueOnly) && (
          <>
            <span className="text-slate-500">Customers with</span>
            <Badge tone="indigo">{bucket ? `${AGE_BUCKETS.find((b) => b.key === bucket)?.label ?? bucket}${bucket === 'CURRENT' ? '' : ' past due'}` : 'overdue bills'}</Badge>
          </>
        )}
        {(bucket || overdueOnly || owner) && (
          <button type="button" onClick={() => {
              setSelected(new Set());
              setParams({});
            }} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700">
            <X className="h-3.5 w-3.5" /> Clear filter
          </button>
        )}
      </div>

      {supervisor && owners.length > 0 && selected.size > 0 && (
        <section className="card mb-3 flex flex-wrap items-end gap-3 p-4 ring-1 ring-brand-200">
          <div className="text-sm font-semibold text-slate-900">
            Assign {countOf(selected.size, 'customer')} to
          </div>
          <SearchSelect ariaLabel="New owner" placeholder="Choose an owner…" className="h-9 w-auto py-1 text-sm" value={assignTo} onChange={setAssignTo} options={assignOptions} />
          <input className="input h-9 min-w-[min(16rem,100%)] flex-1 py-1 text-sm" placeholder="Reason (audited; the Tally group changes at the next sync)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <Button size="sm" disabled={!assignTo || reason.trim().length < 3 || selected.size > MAX_ASSIGN} busy={assign.isPending} busyLabel="Assigning…" onClick={() => assign.mutate()}>
            Assign
          </Button>
          {selected.size > MAX_ASSIGN && <span className="w-full text-xs text-rose-700">At most {MAX_ASSIGN} customers at a time: narrow the filter.</span>}
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
            Cancel
          </Button>
        </section>
      )}

      {/* The results keep their place under the search and the filters: a shorter answer never pulls the page up */}
      <ResultsRegion aria-busy={(page.isFetching && !page.isLoading) || undefined}>
      {filtered && (pageFiltered || settled || ownerId) && !unsupported && (
        <p className="mb-3 text-sm text-slate-600" role="status">
          {countOf(filtered.customers, 'customer')} · outstanding <b className="tabular-nums text-slate-900">{formatINR(filtered.totalOutstanding)}</b>
          {filtered.overdueCustomers > 0 && (
            <>
              {' '}
              · {countOf(filtered.overdueCustomers, 'customer')} overdue, <b className="tabular-nums text-rose-700">{formatINR(filtered.overdueTotal)}</b>
            </>
          )}
        </p>
      )}
      {unsupported ? (
        <Notice>The age and overdue filters come with the next update of the receivables service. Clear the filter to see every customer with their ageing.</Notice>
      ) : !page.data && page.error ? (
        summary ? null : <LoadFailed error={page.error} onRetry={page.refetch} what="the customers and their dues" />
      ) : page.isLoading ? (
        <SkeletonTable columns={8} rows={10} widths={[2.4, 1.2, 1, 1.4, 1, 1, 1, 1]} label="Loading customers and dues…" />
      ) : shown.length === 0 ? (
        <EmptyState
          icon={<BookUser className="h-7 w-7" />}
          title={pageFiltered ? 'No customer has bills in this age' : 'No customers match'}
          hint="Clear the search or the filter to see every account."
        />
      ) : (
        // The customer stays in view while the ageing columns scroll; the header floats under the top bar on a long list.
        // Every column but the customer keeps a fixed width (./columns.ts), so typing in the search or changing a filter
        // never reshuffles the columns; the customer takes what is left.
        <TableScroll label="Customers and dues" className="card" stickyFirst floatingHeader>
          <Table className={CUSTOMER_COLUMNS.min}>
            <THead>
              <TH>
                <span className="flex items-center gap-3">
                  {supervisor && owners.length > 0 && (
                    <input
                      type="checkbox"
                      aria-label="Select all shown"
                      className="h-4 w-4 rounded border-slate-300"
                      checked={allSelected}
                      onChange={() => setSelected(allSelected ? new Set() : new Set(selectable.map((r) => r.customer.id)))}
                    />
                  )}
                  Customer
                </span>
              </TH>
              <TH width={CUSTOMER_COLUMNS.widths.owner}>Owner</TH>
              <TH width={CUSTOMER_COLUMNS.widths.standing}>Standing</TH>
              {/* Right-aligned over the figures, but free to wrap onto two lines in its narrow column */}
              <TH align="right" width={CUSTOMER_COLUMNS.widths.outstanding}>
                Outstanding / limit
              </TH>
              {AGE_BUCKETS.map((b) => (
                <TH key={b.key} numeric width={CUSTOMER_COLUMNS.widths.bucket}>
                  {b.key === 'CURRENT' ? 'Not due' : b.label.replace(' days', ' d')}
                </TH>
              ))}
              <TH width={CUSTOMER_COLUMNS.widths.lastPayment}>Last payment</TH>
              <TH width={CUSTOMER_COLUMNS.widths.open}>
                <span className="sr-only">Open</span>
              </TH>
            </THead>
            <TBody>
              {shown.map((r) => (
                <TR key={r.customer.id} interactive onClick={() => navigate(`/billing/customers/${r.customer.id}`)}>
                  <TD>
                    <span className="flex items-start gap-3">
                      {supervisor && owners.length > 0 && (
                        <span onClick={(e) => e.stopPropagation()} className="pt-0.5">
                          {!r.customer.sisterCompany ? (
                            <input type="checkbox" aria-label={`Select ${r.customer.name}`} className="h-4 w-4 rounded border-slate-300" checked={selected.has(r.customer.id)} onChange={() => toggle(r.customer.id)} />
                          ) : (
                            <span className="inline-block h-4 w-4" />
                          )}
                        </span>
                      )}
                      <span className="min-w-0">
                        {/* A link, so the row opens from the keyboard too */}
                        <Link to={`/billing/customers/${r.customer.id}`} onClick={(e) => e.stopPropagation()} className="font-medium text-slate-900 hover:text-brand-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                          {r.customer.name}
                        </Link>
                        <span className="block text-xs text-slate-500">
                          {r.customer.code} · {CUSTOMER_TYPE_LABEL[r.customer.customerType]} · {CHANNEL_LABEL[r.customer.channel]} ({r.customer.seriesPrefix}) · {r.customer.creditDays} days
                        </span>
                      </span>
                    </span>
                  </TD>
                  <TD className="text-xs">
                    {r.customer.sisterCompany ? <span className="text-slate-400">—</span> : <span className={r.customer.owner ? 'text-slate-700' : 'text-slate-500'}>{ownerLabel(r.customer.owner)}</span>}
                  </TD>
                  <TD nowrap>
                    <CreditStageBadge stage={r.customer.standing.stage} />
                  </TD>
                  <TD numeric>
                    <div className="font-semibold">{formatINR(r.customer.currentOutstanding)}</div>
                    <div className="text-xs text-slate-500">{r.customer.creditLimit > 0 ? `of ${formatINR(r.customer.creditLimit)}` : 'cash only'}</div>
                  </TD>
                  {r.buckets.map((b) => (
                    <TD key={b.key} numeric className={b.amount > 0 ? cx('text-slate-900', b.key === 'D30_PLUS' ? 'font-bold' : 'font-medium') : 'text-slate-400'}>
                      {b.amount > 0 ? formatINR(b.amount) : '—'}
                    </TD>
                  ))}
                  <TD nowrap className="text-xs text-slate-500">
                    {r.lastReceiptAt ? formatDate(r.lastReceiptAt) : '—'}
                  </TD>
                  <TD className="text-slate-400">
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </TableScroll>
      )}
      {page.data && !unsupported && <Pagination page={pages.page} pageSize={pages.pageSize} total={page.data.total} onPageChange={pages.setPage} onPageSizeChange={pages.setPageSize} noun="customers" loading={page.isFetching && !page.isLoading} />}
      </ResultsRegion>
    </div>
  );
}
