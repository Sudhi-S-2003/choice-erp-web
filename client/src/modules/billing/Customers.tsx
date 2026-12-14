// Customers & dues (blueprint Module H / K): bill-wise outstanding with ageing, the way Tally's
// "Bill-wise Details" groups it. Accepts ?bucket=D30_PLUS, ?overdue=1 and (A2) ?owner=<id>|UNASSIGNED|MINE drill-downs.
// B6: the bucket and overdue drill-downs filter on the server (GET /receivables bucket= and overdue=), with
// the filtered figures (`filtered`) beside the book's; an older service refuses them and the screen says so.
// A2: collection owners — a filter (with "My customers" for a person linked to an owner), totals by owner with
// CSV, and the supervisor's bulk assign (select or filter customers → owner, with a reason; audited).
// M3 (release 0.1.0): a deactivated customer is listed, marked Inactive, while it still owes money; "Show inactive"
// (?inactive=1, GET /receivables includeInactive=true) lists the ones that owe nothing too.
// 27 Nov 2026: one filter bar (the shared SearchFilterBar) in place of the hand-made row: the search (now in the address, ?q=),
// the owner, the age (?bucket=, also set by the ageing tiles), "Overdue only" (?overdue=1) and "Show inactive", with the
// count and one Clear filters; an empty filtered list offers Clear filters too.
import { useQueryClient } from '@tanstack/react-query';
import { BookUser, ChevronRight, Download, Upload, UserCheck, UserPlus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import type { OwnerTotalsView } from '../../api/adminViews';
import type { ReceivableRowView } from '../../api/billingViews';
import { moreMatches, SearchSelect, type SelectOption } from '../../components/SearchSelect';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { flag, id as idSpec, oneOf, text, useListFilters } from '../../hooks/useListFilters';
import { withParam } from '../../domain/listParams';
import { Badge, Button, ButtonKey, CreditStageBadge, PageHeader, ResultsRegion, Table, TableScroll, TBody, TD, TH, THead, Tooltip, TR, cx } from '../../components/ui';
import { SkeletonTable } from '../../components/LoadingStates';
import { LoadFailed, Notice } from '../../components/messages';
import { Pagination } from '../../components/Pagination';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { CUSTOMER_OWNER_SCOPES, invalidateLive } from '../../hooks/liveCache';
import { useMyOwner, useOwnerById, useOwnerPage, useOwnerSearch, type OwnerRow } from '../../hooks/useOwners';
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
import { csvFileName, downloadCsv } from '../../lib/csv';
import { exportOwnersCsv } from '../../api/owners';
import { countOf, formatINR, plural } from '../../lib/format';
import { formatBusinessDate } from '../../lib/time';
import { CHANNEL_LABEL } from '../../domain/channels';
import { termsOf } from '../../domain/creditTerms';
import { AGE_BUCKETS, type AgeBucket } from '../../domain/collections';
import { ownerHistoryLabel, ownerLabel, UNASSIGNED, UNASSIGNED_GROUP } from '../../domain/owners';
import type { CustomerType } from '../../types';
import { stepsOnly } from '../../api/paging';
import { TallyFreshness } from '../../components/TallyFreshness';

/** A selection box's label: 44 px to a finger (16 px box, 14 px of padding round it, taken back by a negative margin). */
const TOUCH_BOX = 'inline-flex [@media(pointer:coarse)]:-m-3.5 [@media(pointer:coarse)]:p-3.5';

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
const NO_OWNERS: OwnerRow[] = [];

const loadLive = () => import('../../api/billingLive');

/** One line of the totals by owner: GET /owners' totals of an owner, or of the customers with none. */
const ownerTotalsLine = (id: string | null, name: string, count: number, t: OwnerTotalsView | null | undefined) => ({
  id,
  name,
  customers: t?.customers ?? count,
  outstanding: t?.outstanding ?? 0,
  overdue: t?.overdue ?? 0,
  buckets: t?.buckets ?? null,
});

/**
 * The customer column: the name (a link, so the row opens from the keyboard too), its code, type, channel and terms in words,
 * and, for a deactivated customer (M3), a plain Inactive mark and why it is listed.
 */
export function CustomerCell({ row: r }: { row: ReceivableRowView }) {
  return (
    <span className="min-w-0">
      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <Link to={`/billing/customers/${r.customer.id}`} onClick={(e) => e.stopPropagation()} className="font-medium text-slate-900 hover:text-brand-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
          {r.customer.name}
        </Link>
        {!r.active && <Badge tone="rose">Inactive</Badge>}
      </span>
      <span className="block text-xs text-slate-500">
        {r.customer.code} · {CUSTOMER_TYPE_LABEL[r.customer.customerType]} · {CHANNEL_LABEL[r.customer.channel]} ({r.customer.seriesPrefix}) · {termsOf(r.customer)}
      </span>
      {!r.active && (
        <span className="block text-xs text-rose-700">Deactivated: no new orders{r.customer.currentOutstanding > 0 ? '; listed while it still owes money' : ''}.</span>
      )}
    </span>
  );
}

export default function Customers() {
  const actor = useActor();
  // Assigning customers to collection owners.
  const supervisor = actor.can(DESK_ACCESS.ownerAssign);
  // 0.2.0 9d: the owners are read a page or a search at a time (GET /owners?withDues=true: the active ones, and a deactivated
  // one (M1) while a customer of it still has a balance), never every owner into the browser. The totals by owner page on the
  // server; the owner filter and the bulk assign search there; the person's own owner is read by its link.
  const ownerPages = usePageState('owners');
  const ownerPanel = useOwnerPage({ page: ownerPages.page, limit: ownerPages.pageSize, withDues: true });
  const panelRows = ownerPanel.data?.rows ?? NO_OWNERS;
  const ownersTotal = ownerPanel.data?.total ?? 0;
  const hasOwners = ownersTotal > 0;
  const myOwner = useMyOwner(actor.id);
  const navigate = useNavigate();
  const [, setParams] = useSearchParams();
  // Every filter in the address, under the keys the dashboard's and owners' links already use
  const f = useListFilters({
    q: text(),
    owner: idSpec('owner'),
    bucket: oneOf(AGE_BUCKETS.map((b) => b.key)),
    overdue: flag('overdue'),
    inactive: flag('inactive'),
  });
  const bucket: AgeBucket | null = f.values.bucket || null;
  const overdueOnly = f.values.overdue;
  const owner = f.values.owner;
  // M3: deactivated customers that owe nothing only on asking (?inactive=1); one that still owes is always listed, marked
  const showInactive = f.values.inactive;
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // One page from the server, searched (name or code) and filtered by owner there; a person is linked to one owner at most
  const ownerId = owner === MINE ? myOwner?.id : owner || undefined;
  // The chosen owner, named and aged from its own read (a page of owners may not hold it)
  const byId = useOwnerById(owner && owner !== MINE ? owner : null);
  const chosenOwner = owner === MINE ? myOwner : byId.owner;
  // The owner filter searches the server: the owners the totals show (withDues), the first 50 matching what is typed
  const [ownerText, setOwnerText] = useState('');
  const ownerSearch = useOwnerSearch(ownerText, hasOwners, 'withDues');
  // The bulk assign searches the owners in use only
  const [assignText, setAssignText] = useState('');
  const search = f.values.q;
  const settled = useSettled(search.trim());
  const pages = usePageState(`${settled}|${ownerId ?? ''}|${bucket ?? ''}|${overdueOnly}|${showInactive}`);
  const page = useReceivablesPage({
    page: pages.page,
    limit: pages.pageSize,
    search: settled,
    ownerId,
    bucket: bucket ? [bucket] : undefined,
    overdue: overdueOnly || undefined,
    includeInactive: showInactive || undefined,
  });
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
      void invalidateLive(qc, ...CUSTOMER_OWNER_SCOPES);
    },
  });

  // The age and overdue drill-downs are the service's own filters: every row shown matches them
  const shown = rows;
  const pageFiltered = !!(bucket || overdueOnly);

  // Totals by owner, as GET /owners sums them: this page of owners, and Unassigned after the last page (the sister company's ledger
  // has no owner and is left out)
  const unassigned = ownerPanel.data?.unassigned;
  const lastOwnerPage = ownerPages.page * ownerPages.pageSize >= ownersTotal;
  const ownerTotals = useMemo(() => {
    const lines = panelRows.map((o) => ownerTotalsLine(o.id, ownerHistoryLabel(o), o.customerCount, o.totals));
    return lastOwnerPage && unassigned ? [...lines, ownerTotalsLine(null, ownerLabel(null), unassigned.customerCount, unassigned.totals)] : lines;
  }, [panelRows, unassigned, lastOwnerPage]);
  // The ageing: the whole book's (the service's summary), or the chosen owner's (its GET /owners buckets), or Unassigned's
  const ownerTotalsChosen = ownerId === UNASSIGNED ? unassigned?.totals : ownerId ? chosenOwner?.totals : undefined;
  const ownerBuckets = ownerTotalsChosen?.buckets && ownerTotalsChosen.buckets.length === AGE_BUCKETS.length ? ownerTotalsChosen.buckets : null;
  const totals = AGE_BUCKETS.map((b, i) => ({ ...b, amount: round2(ownerBuckets ? ownerBuckets[i] : (summary?.buckets.find((x) => x.key === b.key)?.amount ?? 0)) }));
  const grand = round2(totals.reduce((s, t) => s + t.amount, 0));
  const ageingOf = ownerId && ownerBuckets ? (owner === MINE ? 'my customers' : ownerLabel(ownerId === UNASSIGNED ? null : chosenOwner)) : 'the whole book';

  // Built by the server from every owner (0.2.0 9c), not from the pages this screen loaded
  const exportOwners = async () => {
    try {
      const name = csvFileName('Receivables by collection owner');
      downloadCsv(name, await exportOwnersCsv());
      toast.success(`${name} downloaded.`);
    } catch (e) {
      toast.error(e as Error);
    }
  };

  const setOwner = (v: string) => {
    if (v === owner) return; // the same owner picked again keeps the ticked customers
    f.set('owner', v);
    setSelected(new Set());
  };
  const setInactive = (on: boolean) => {
    f.set('inactive', on);
    setSelected(new Set());
  };
  // Every filter off at once (one write to the address), and no customer left ticked
  const clearAll = () => {
    f.clear();
    setSelected(new Set());
  };
  // The owner filter (the server's answer for what is typed), and the bulk assign's owners in use (each with the Tally group the
  // customers move to)
  const ownerFilterOptions: SelectOption[] = [
    ...(myOwner ? [{ value: MINE, label: 'My customers' }] : []),
    ...(ownerSearch.data?.rows ?? NO_OWNERS).map((o) => ({ value: o.id, label: ownerHistoryLabel(o) })),
    { value: UNASSIGNED, label: 'Unassigned' },
  ];
  const ownerFilterName = owner === MINE ? 'My customers' : owner === UNASSIGNED ? 'Unassigned' : chosenOwner ? ownerHistoryLabel(chosenOwner) : owner ? 'One owner' : null;
  const assigning = supervisor && hasOwners && selected.size > 0;
  const assignSearch = useOwnerSearch(assignText, assigning, 'active');
  const assignOptions: SelectOption[] = [
    ...(assignSearch.data?.rows ?? NO_OWNERS).map((o) => ({ value: o.id, label: ownerLabel(o), hint: o.tallyGroup })),
    { value: UNASSIGNED, label: 'Unassigned', hint: UNASSIGNED_GROUP },
  ];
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
                <UserPlus className="h-4 w-4" /> New customer <ButtonKey>{keyHint('create')}</ButtonKey>
              </Button>
            </>
          )
        }
      />
      <TallyFreshness className="mb-3" />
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
              // The age picked (again: cleared) in place of the overdue drill-down; the owner, the search and Show inactive stay
              onClick={() => setParams((p) => withParam(withParam(p, 'overdue', ''), 'bucket', bucket === t.key ? '' : t.key), { replace: true })}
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

      {hasOwners && (
        <section className="card mb-5 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3">
            <span className="text-sm font-semibold text-slate-900">Totals by collection owner</span>
            <Button size="sm" variant="secondary" onClick={() => void exportOwners()}>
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
          {/* The owners page on the server; the list's own keys ([ ] PageUp PageDown) stay with the customers below */}
          {ownersTotal > ownerPages.pageSize && (
            <Pagination
              className="border-t border-slate-100 px-5 py-2"
              page={ownerPages.page}
              pageSize={ownerPages.pageSize}
              total={ownersTotal}
              onPageChange={ownerPages.setPage}
              onPageSizeChange={ownerPages.setPageSize}
              noun="owners"
              keyboard={false}
              loading={ownerPanel.isFetching && !ownerPanel.isLoading}
            />
          )}
        </section>
      )}

      {/* One filter bar (27 Nov 2026): the owner, the age, overdue and Show inactive beside the search, each a pill once set,
          with the count and Clear filters; "My customers" stays one press away */}
      <SearchFilterBar
        onClear={f.clear}
        className="mb-3"
        search={{ value: search, onChange: (v) => f.set('q', v), placeholder: 'Customer name or code…', label: 'Search customers' }}
        filters={[
          ...(hasOwners
            ? [
                {
                  id: 'owner',
                  label: 'Collection owner',
                  value: owner,
                  onChange: setOwner,
                  allLabel: 'All owners',
                  options: ownerFilterOptions,
                  search: { placeholder: 'Owner name or Tally group', onSearch: setOwnerText, loading: ownerSearch.isFetching, total: ownerSearch.data?.total, capped: ownerSearch.data?.capped, selectedName: ownerFilterName },
                },
              ]
            : []),
          {
            id: 'bucket',
            label: 'Age',
            value: bucket ?? '',
            onChange: (v) => f.set('bucket', v as AgeBucket | ''),
            allLabel: 'Any age',
            options: AGE_BUCKETS.map((b) => ({ value: b.key, label: b.key === 'CURRENT' ? b.label : `${b.label} past due` })),
          },
        ]}
        toggles={[
          { id: 'overdue', label: 'Overdue only', value: overdueOnly, onChange: (v) => f.set('overdue', v) },
          // M3: Space ticks it; a ticked customer is let go when the list changes
          { id: 'inactive', label: 'Show inactive', value: showInactive, onChange: setInactive },
        ]}
        count={{ total: page.isLoading || unsupported ? null : page.data?.total, capped: page.data?.capped, noun: ['customer', 'customers'] }}
        actions={
          myOwner &&
          owner !== MINE && (
            <Button size="sm" variant="secondary" onClick={() => setOwner(MINE)}>
              <UserCheck className="h-3.5 w-3.5" /> My customers
            </Button>
          )
        }
        keysName="Customers"
      />

      {assigning && (
        <section className="card mb-3 flex flex-wrap items-end gap-3 p-4 ring-1 ring-brand-200">
          <div className="text-sm font-semibold text-slate-900">
            Assign {countOf(selected.size, 'customer')} to
          </div>
          <SearchSelect
            ariaLabel="New owner"
            placeholder="Choose an owner…"
            className="h-9 w-auto py-1 text-sm"
            value={assignTo}
            onChange={setAssignTo}
            options={assignOptions}
            search
            searchPlaceholder="Owner name or Tally group"
            onSearch={setAssignText}
            loading={assignSearch.isFetching}
            more={moreMatches(assignOptions.length - 1, assignSearch.data?.total, assignSearch.data?.capped)}
          />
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
        <FilteredEmpty
          filtered={pageFiltered || !!settled || !!owner}
          noun="customers"
          onClear={clearAll}
          hint={pageFiltered ? 'No customer has bills in this age. Try another age, or clear the filters to see every account.' : 'Clear the filters to see every account.'}
          empty={{ icon: <BookUser className="h-7 w-7" />, title: 'No customers match', hint: 'Clear the search or the filter to see every account.' }}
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
                  {supervisor && hasOwners && (
                    <label className={TOUCH_BOX}>
                      <input
                        type="checkbox"
                        aria-label="Select all shown"
                        className="h-4 w-4 rounded border-slate-300"
                        checked={allSelected}
                        onChange={() => setSelected(allSelected ? new Set() : new Set(selectable.map((r) => r.customer.id)))}
                      />
                    </label>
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
                      {supervisor && hasOwners && (
                        // On a touch screen the box's own label reaches 44 px around it (13 Dec 2026, UI audit: 16 px boxes on a
                        // phone), with the same place in the row: the padding is taken back by a negative margin
                        <span onClick={(e) => e.stopPropagation()} className="pt-0.5">
                          {!r.customer.sisterCompany ? (
                            <label className={TOUCH_BOX}>
                              <input type="checkbox" aria-label={`Select ${r.customer.name}`} className="h-4 w-4 rounded border-slate-300" checked={selected.has(r.customer.id)} onChange={() => toggle(r.customer.id)} />
                            </label>
                          ) : (
                            <span className="inline-block h-4 w-4" />
                          )}
                        </span>
                      )}
                      <CustomerCell row={r} />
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
                    {r.lastReceiptAt ? formatBusinessDate(r.lastReceiptAt) : '—'}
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
      {page.data && !unsupported && <Pagination page={pages.page} pageSize={pages.pageSize} total={page.data.total} more={page.data.capped} stepOnly={stepsOnly(page.data.total)} onPageChange={pages.setPage} onPageSizeChange={pages.setPageSize} noun="customers" loading={page.isFetching && !page.isLoading} />}
      </ResultsRegion>
    </div>
  );
}
