// Supervisor > Staff announcements (/admin/announcements; web 0.1.0, 26 Nov 2026): the book-wide log of every announcement
// and alert with how many it reached (GET /notifications, notification:view_all), and New announcement (POST
// /notifications, notification:broadcast) in the app's Dialog. Moved off the notifications page, where it squeezed into a
// side column that scrolled on its own; the page shows to a person who may call either route (layouts/deskNav.tsx).
// The list pages on the server, newest first, with its filters in the address (?q=&kind=&status=&from=&to=): the title's
// words (the service's growing search, from 3 characters, sent once typing pauses), the kind, the delivery status and the
// days it was sent. ?compose=1 opens the composer (the notifications page's "Announce to staff" links here so).
// Renders: a filter change re-renders the page and the new page's rows; the composer is mounted only while open.
import { Megaphone, Plus } from 'lucide-react';
import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FANOUT_STATUSES, NOTIFICATION_CATEGORIES, type ApiSentNotification, type FanoutStatus } from '../../api/notifications';
import { CATEGORY } from '../../components/NotificationBell';
import { KeyTable, type Column } from '../../components/KeyTable';
import { LoadFailed, Notice } from '../../components/messages';
import { SearchFilterBar, type DateFacet, type FilterFacet } from '../../components/SearchFilterBar';
import { Badge, Button, EmptyState, PageHeader, Pagination, ResultsRegion, type Tone } from '../../components/ui';
import { type DateRange } from '../../components/DateRangeField';
import { oneOf, rangeParam, withParam, withRange } from '../../domain/listParams';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { useNotificationScope, useSentNotifications } from '../../hooks/useNotifications';
import { usePageState } from '../../hooks/usePager';
import { searchTooShort, SEARCH_SHORT_WORDS } from '../../lib/search';
import { businessToday, formatInstant } from '../../lib/time';
import { AnnounceDialog } from './AnnounceDialog';

export const STATUS: Record<FanoutStatus, { label: string; tone: Tone }> = {
  PENDING: { label: 'Waiting', tone: 'blue' },
  DELIVERING: { label: 'Going out', tone: 'blue' },
  COMPLETED: { label: 'Delivered', tone: 'emerald' },
  FAILED: { label: 'Stopped', tone: 'rose' },
};

const KIND_OPTIONS = NOTIFICATION_CATEGORIES.map((c) => ({ value: c, label: CATEGORY[c].label }));
const STATUS_OPTIONS = FANOUT_STATUSES.map((s) => ({ value: s, label: STATUS[s].label }));

/** Finished but nobody received it (chosen people outside this book, or no longer active): not "Delivered". */
export const reachedNobody = (n: Pick<ApiSentNotification, 'status' | 'recipientCount'>) => n.status === 'COMPLETED' && n.recipientCount === 0;

const sentKey = (n: ApiSentNotification) => n.id;

export default function StaffAnnouncements() {
  const scope = useNotificationScope();
  const [params, setParams] = useSearchParams();
  const typed = params.get('q') ?? '';
  const search = useDebouncedValue(typed.trim());
  const kind = oneOf(params, 'kind', NOTIFICATION_CATEGORIES);
  const status = oneOf(params, 'status', FANOUT_STATUSES);
  const { from, to } = rangeParam(params);
  const composing = params.get('compose') === '1' && scope.canBroadcast;
  const set = useCallback((key: string, value: string) => setParams((p) => withParam(p, key, value), { replace: true }), [setParams]);
  const pages = usePageState(`${search}|${kind}|${status}|${from}~${to}`, 25);
  const list = useSentNotifications({ page: pages.page, limit: pages.pageSize, search, category: kind || undefined, status: status || undefined, from, to });
  const rows = list.data?.items;
  const meta = list.data?.pagination;
  const filtered = !!(search || kind || status || from || to);

  const filters = useMemo<FilterFacet[]>(
    () => [
      { id: 'kind', label: 'Kind', value: kind, options: KIND_OPTIONS, onChange: (v) => set('kind', v), allLabel: 'Every kind' },
      { id: 'status', label: 'Status', value: status, options: STATUS_OPTIONS, onChange: (v) => set('status', v), allLabel: 'Every status' },
    ],
    [kind, status, set],
  );
  const dates = useMemo<DateFacet[]>(
    () => [{ id: 'sent', label: 'Sent', placeholder: 'Sent any day', value: { from, to }, max: businessToday(), onChange: (r: DateRange) => setParams((p) => withRange(p, r), { replace: true }) }],
    [from, to, setParams],
  );

  const columns = useMemo<Column<ApiSentNotification>[]>(
    () => [
      {
        key: 'title',
        header: 'Announcement or alert',
        mobile: 'title',
        cell: (n) => (
          <span className="block break-words md:min-w-[14rem]">
            <span className="font-medium text-slate-900">{n.title}</span>
            {reachedNobody(n) && <span className="block text-xs text-rose-700">Nobody received it: the people chosen do not work in this book or are no longer active. Send it again from the book they work in.</span>}
            {n.lastErrorCode && <span className="block text-xs text-rose-700">Last problem: {n.lastErrorCode}</span>}
          </span>
        ),
      },
      { key: 'kind', header: 'Kind', width: '9rem', cell: (n) => CATEGORY[n.category].label },
      { key: 'sent', header: 'Sent', width: '10rem', className: 'whitespace-nowrap', cell: (n) => formatInstant(n.createdAt) },
      {
        key: 'reach',
        header: 'Reached',
        width: '12rem',
        cell: (n) => (
          <span className="text-xs text-slate-600">
            {n.inAppCount} in app{n.emailCount ? ` · ${n.emailCount} by e-mail` : ''}
            {n.suppressedCount ? ` · ${n.suppressedCount} turned off` : ''}
          </span>
        ),
      },
      {
        key: 'status',
        header: 'Status',
        width: '9rem',
        cell: (n) => {
          const nobody = reachedNobody(n);
          const look = STATUS[n.status as FanoutStatus];
          return <Badge tone={nobody ? 'rose' : (look?.tone ?? 'slate')}>{nobody ? 'Reached nobody' : (look?.label ?? n.status)}</Badge>;
        },
      },
    ],
    [],
  );

  const openComposer = () => setParams((p) => withParam(p, 'compose', '1'), { replace: false });
  const closeComposer = () => {
    setParams((p) => withParam(p, 'compose', ''), { replace: true });
  };

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Supervisor"
        title="Staff announcements"
        subtitle="Announcements to staff and the app's alerts in this book, with how many each reached."
        actions={
          scope.canBroadcast && (
            <Button onClick={openComposer}>
              <Plus className="h-4 w-4" /> New announcement
            </Button>
          )
        }
      />
      {!scope.canAudit ? (
        <Notice>You may send announcements. The list of what was sent is for those who may read every notification of the book.</Notice>
      ) : (
        <>
          <SearchFilterBar onClear={() => setParams({}, { replace: true })} search={{ value: typed, onChange: (v) => set('q', v), placeholder: 'Words in the title', label: 'Search announcements' }} filters={filters} dates={dates} count={{ total: meta ? meta.totalItems : null, capped: meta?.totalCapped, noun: ['notice', 'notices'] }} keysName="Staff announcements" />
          {searchTooShort(typed) && <p className="text-xs text-slate-600">{SEARCH_SHORT_WORDS}</p>}
          <ResultsRegion aria-busy={list.isFetching || undefined}>
            {list.error && !list.data ? (
              <LoadFailed error={list.error} onRetry={list.refetch} what="the announcements" />
            ) : (
              <>
                <KeyTable
                  label="Announcements and alerts"
                  rows={rows}
                  columns={columns}
                  rowKey={sentKey}
                  loading={list.isFetching}
                  empty={
                    !list.isPending && (
                      <EmptyState
                        icon={<Megaphone className="h-6 w-6" />}
                        title={filtered ? 'Nothing matches these filters' : 'Nothing sent yet'}
                        description={filtered ? 'Clear a filter to see more.' : 'Announcements you send and the alerts the app raises show here.'}
                        {...(filtered ? { actionLabel: 'Clear the filters', onAction: () => setParams({}, { replace: true }) } : {})}
                      />
                    )
                  }
                />
                {meta && meta.totalItems > 0 && (
                  <Pagination page={meta.currentPage} pageSize={meta.limit} total={meta.totalItems} more={meta.totalCapped} onPageChange={pages.setPage} onPageSizeChange={pages.setPageSize} loading={list.isFetching} noun="notices" />
                )}
              </>
            )}
          </ResultsRegion>
        </>
      )}
      <AnnounceDialog open={composing} onClose={closeComposer} canPickStaff={scope.canPickStaff} />
    </div>
  );
}
