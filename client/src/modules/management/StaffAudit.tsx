// Web 0.1.0 (26 Nov 2026): the staff audit log, GET /staff/audit on auth-staff-service (audit:trail_view). What changed about
// people and their access, and who moved whose work: roles created, renamed, changed, given and taken; staff accounts
// created, changed, disabled; passwords reset; picks and load checks claimed; handovers asked for, accepted, declined and
// forced. Each entry says who did it and the role they acted as. Read only: the service only ever adds entries.
// Filters go to the service and live in the address (?actor=&action=&from=&to=): the person (searched on the server, 0.2.0
// step 2a-2: no staff directory), one action, and a date range (the shared DateRangeField). By cursor since 0.2.0 step 2a-2
// (useServerList: the cursor, the order and the size in the address too), newest first unless the When header turns it; page 1
// counts ("1,000+" past 1,000), a later page counts nothing. The names of the people on the page are read by id.
// Renders: a filter change re-renders this page and the rows of the new page only; each row is memoized on its entry and
// the person's name, so turning a page or a refetch with the same rows leaves them as they were.
import { History, Lock, ShieldCheck } from 'lucide-react';
import { memo, useMemo, useState } from 'react';
import { staffAuditActionLabel, STAFF_AUDIT_ACTIONS, type ApiStaffAuditRow } from '../../api/staffAudit';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { LoadFailed } from '../../components/messages';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import type { SelectOption } from '../../components/SearchSelect';
import { Badge, EmptyState, PageHeader, PageLoadingIndicator, Pagination, ResultsRegion, SkeletonTable, Table, TableScroll, TBody, TD, TH, THead, TR } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { id as idFilter, oneOf, range } from '../../hooks/useListFilters';
import { useNamesById } from '../../hooks/useNames';
import { useServerList } from '../../hooks/useServerList';
import { useStaffOptions } from '../../hooks/useStaffPicker';
import { useStaffAuditPage } from '../../hooks/useScreens010';
import { countText, shortName } from '../../lib/format';
import { businessToday, formatInstant } from '../../lib/time';
import { OrderDetailModal } from '../billing/OrderDetail';

/** The actions; the bar puts "Every action" first. */
const ACTION_OPTIONS: SelectOption[] = STAFF_AUDIT_ACTIONS.map((a) => ({ value: a, label: staffAuditActionLabel(a) }));
const PAGE_SIZES = [25, 50, 100] as const;
/** The table's columns as shares of its width, for the skeleton (When, Who, Action, Detail). */
const WIDTHS = [1, 1.3, 1.3, 3];
const AUDIT_FILTERS = { actor: idFilter('actor'), action: oneOf(STAFF_AUDIT_ACTIONS, 'action'), dates: range('from', 'to') };
/** GET /staff/audit lists by the time made, newest first unless asked: one sort, its direction on the When header. */
const AUDIT_SORTS = ['createdAt'] as const;

export default function StaffAudit() {
  const list = useServerList({ filters: AUDIT_FILTERS, sorts: AUDIT_SORTS, sort: { by: 'createdAt', order: 'desc' }, pageSizes: PAGE_SIZES, defaultSize: 50 });
  const actorId = list.values.actor;
  const action = list.values.action;
  const { from, to } = list.values.dates;
  const filters = useMemo(() => ({ actorId, action, from, to }), [actorId, action, from, to]);
  const { data, error, isLoading, isFetching, refetch } = useStaffAuditPage(filters, list.query);
  const refreshing = isFetching && !isLoading;
  const counted = list.count(data);
  const actor = useActor();
  const opensOrders = actor.can(DESK_ACCESS.ordersView);
  const [orderId, setOrderId] = useState<string | null>(null);
  const pageRows = data?.rows;
  const rows = pageRows ?? [];

  // The names of the people on this page and of the one chosen, read by id (an entry carries the person's id and the role)
  const ids = useMemo(() => [...(pageRows ?? []).map((r) => r.actorId), ...(actorId ? [actorId] : [])], [pageRows, actorId]);
  const people = useNamesById('users', ids);
  const names = useMemo(() => new Map([...people].map(([id, u]) => [id, shortName(u.fullName)])), [people]);
  // The person filter: searched on the server as it is typed, those no longer active too (old entries name them)
  const [actorText, setActorText] = useState('');
  const staff = useStaffOptions(actorText, { includeInactive: true });

  const filtered = !!(actorId || action || from || to);

  return (
    <div className="space-y-4">
      <PageHeader eyebrow="Audit trail" title="Staff audit log" subtitle="Who changed roles, staff accounts and passwords, and who claimed or handed over work. Newest first." />

      <div className="flex items-start gap-2.5 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
        <span>Read-only. Entries are written by the system as the changes happen, and cannot be edited or deleted. Every desk&apos;s work is in the activity log.</span>
      </div>

      {/* The shared filter bar (27 Nov 2026; a card of its own before), with the count and "Clear filters" under it */}
      <SearchFilterBar
        filters={[
          {
            id: 'actor',
            label: 'Who',
            value: actorId,
            onChange: (v) => list.set('actor', v),
            allLabel: 'Everyone',
            options: staff.options,
            search: { onSearch: setActorText, loading: staff.loading, total: staff.total, capped: staff.capped, selectedName: actorId ? (names.get(actorId) ?? null) : null, placeholder: 'Name or sign-in code' },
          },
          { id: 'action', label: 'Action', value: action, onChange: (v) => list.set('action', v as typeof action), allLabel: 'Every action', options: ACTION_OPTIONS },
        ]}
        dates={[{ id: 'date', label: 'Date', value: list.values.dates, onChange: (r) => list.set('dates', r), max: businessToday() }]}
        count={data ? { total: counted.total, capped: counted.capped, noun: ['entry', 'entries'] } : undefined}
        onClear={list.clear}
        keysName="Staff audit log"
      />

      <ResultsRegion aria-busy={refreshing || undefined}>
        {error && !data ? (
          <LoadFailed error={error} onRetry={refetch} what="the staff audit log" />
        ) : !data ? (
          <SkeletonTable columns={4} rows={10} widths={WIDTHS} tableOnly label="Loading the staff audit log…" />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={History}
            title={filtered ? 'No entry matches these filters' : 'No entry yet'}
            description={filtered ? 'Nothing was recorded for this person, action or date range. Try a wider range, or clear the filters.' : 'Entries appear here as soon as roles, staff accounts or passwords change, or work is claimed or handed over.'}
            {...(filtered ? { actionLabel: 'Clear filters', onAction: list.clear } : {})}
          />
        ) : (
          <div className="relative">
            <PageLoadingIndicator active={refreshing} />
            {error && <LoadFailed error={error} onRetry={refetch} what="the latest entries" />}
            <div className="card">
              {counted.total !== null && (
                <div className="border-b border-slate-100 px-4 py-2.5 text-xs text-slate-600">
                  <b className="text-slate-800">{countText(counted.total, counted.capped)}</b> matching {counted.total === 1 && !counted.capped ? 'entry' : 'entries'}, {list.sort.order === 'asc' ? 'oldest first' : 'newest first'}
                </div>
              )}
              {/* Below 768 px one card per entry; from there the table, its columns fixed so a filter never moves them */}
              <ul className="divide-y divide-slate-100 md:hidden" aria-label="Staff audit log">
                {rows.map((r) => (
                  <AuditCard key={r.id} row={r} who={names.get(r.actorId)} onOrder={opensOrders ? setOrderId : undefined} />
                ))}
              </ul>
              <TableScroll label="Staff audit log" className="hidden rounded-b-2xl md:block" floatingHeader>
                <Table className="min-w-[860px]">
                  <THead>
                    <TH width="9rem" sort={list.sortOf('createdAt')} onSort={() => list.onSort('createdAt')}>
                      When
                    </TH>
                    <TH width="12rem">Who</TH>
                    <TH width="13rem">Action</TH>
                    <TH>Detail</TH>
                  </THead>
                  <TBody>
                    {rows.map((r) => (
                      <AuditRow key={r.id} row={r} who={names.get(r.actorId)} onOrder={opensOrders ? setOrderId : undefined} />
                    ))}
                  </TBody>
                </Table>
              </TableScroll>
            </div>
            <Pagination {...list.bar(data, refreshing)} noun="entries" />
          </div>
        )}
      </ResultsRegion>
      <OrderDetailModal orderId={orderId} onClose={() => setOrderId(null)} />
    </div>
  );
}

interface RowProps {
  row: ApiStaffAuditRow;
  /** The person's name from the book's directory; undefined for someone no longer in it. */
  who: string | undefined;
  /** Opens the order the entry names (only for a person who may read orders). A state setter: stable. */
  onOrder?: (id: string) => void;
}

const whoWords = (who: string | undefined) => who ?? 'A former staff member';
const roleWords = (row: ApiStaffAuditRow) => row.actorRoleName ?? row.actorRole ?? null;
const tone = (action: string) => (action.startsWith('ROLE') || action === 'ROLES_CHANGED' || action === 'COMPANIES_CHANGED' || action === 'GODOWNS_CHANGED' ? 'violet' : action.startsWith('PASSWORD') ? 'amber' : action.startsWith('HANDOVER') ? 'teal' : action.endsWith('CLAIMED') ? 'blue' : 'slate');

function OrderLink({ row, onOrder }: Pick<RowProps, 'row' | 'onOrder'>) {
  if (!row.orderId || !onOrder) return null;
  return (
    <button type="button" className="mt-1 inline-flex min-h-[28px] cursor-pointer items-center rounded-lg bg-slate-100 px-2 text-[11px] font-semibold text-slate-700 ring-1 ring-inset ring-slate-200 hover:bg-brand-50 hover:text-brand-700 [@media(pointer:coarse)]:min-h-[44px]" onClick={() => onOrder(row.orderId!)}>
      Open the order
    </button>
  );
}

const AuditRow = memo(function AuditRow({ row, who, onOrder }: RowProps) {
  const role = roleWords(row);
  return (
    <TR hover={false}>
      <TD nowrap className="text-xs text-slate-600">
        {formatInstant(row.createdAt)}
      </TD>
      <TD className="break-words">
        <span className="font-medium text-slate-900">{whoWords(who)}</span>
        {role && <span className="block text-xs text-slate-500">as {role}</span>}
      </TD>
      <TD>
        <Badge tone={tone(row.action)}>{staffAuditActionLabel(row.action)}</Badge>
      </TD>
      <TD className="break-words text-sm text-slate-700 [overflow-wrap:anywhere]">
        {row.detail}
        <OrderLink row={row} onOrder={onOrder} />
      </TD>
    </TR>
  );
});

const AuditCard = memo(function AuditCard({ row, who, onOrder }: RowProps) {
  const role = roleWords(row);
  return (
    <li className="space-y-1 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Badge tone={tone(row.action)}>{staffAuditActionLabel(row.action)}</Badge>
        <span className="text-xs text-slate-500">{formatInstant(row.createdAt)}</span>
      </div>
      <div className="text-sm">
        <ShieldCheck className="mr-1 inline h-3.5 w-3.5 text-slate-400" aria-hidden />
        <span className="font-medium text-slate-900">{whoWords(who)}</span>
        {role && <span className="text-slate-500"> as {role}</span>}
      </div>
      <p className="break-words text-sm text-slate-700 [overflow-wrap:anywhere]">{row.detail}</p>
      <OrderLink row={row} onOrder={onOrder} />
    </li>
  );
});
