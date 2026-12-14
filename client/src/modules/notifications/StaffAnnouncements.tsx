// Supervisor > Staff announcements (/admin/announcements; web 0.1.0, 26 Nov 2026): the book-wide log of every announcement
// and alert with how many it reached (GET /notifications, notification:view_all), and New announcement (POST
// /notifications, notification:broadcast) in the app's Dialog. Moved off the notifications page, where it squeezed into a
// side column that scrolled on its own; the page shows to a person who may call either route (layouts/deskNav.tsx).
// The list pages on the server by cursor (0.2.0 step 2a-2), newest first, with its filters, cursor and size in the address
// (?q=&kind=&status=&from=&to=): the title's
// words (the service's growing search, from 3 characters, sent once typing pauses), the kind, the delivery status and the
// days it was sent. ?compose=1 opens the composer (the notifications page's "Announce to staff" links here so).
// Renders: a filter change re-renders the page and the new page's rows; the composer is mounted only while open.
import { Megaphone, Plus } from 'lucide-react';
import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FANOUT_STATUSES, NOTIFICATION_CATEGORIES, type ApiSentNotification, type FanoutStatus } from '../../api/notifications';
import { CATEGORY } from '../../components/NotificationBell';
import { KeyTable, type Column } from '../../components/KeyTable';
import { LoadFailed, Notice } from '../../components/messages';
import { SearchFilterBar, type DateFacet, type FilterFacet } from '../../components/SearchFilterBar';
import { Badge, Button, EmptyState, PageHeader, Pagination, ResultsRegion, type Tone } from '../../components/ui';
import { type DateRange } from '../../components/DateRangeField';
import { withParam } from '../../domain/listParams';
import { oneOf, range, text } from '../../hooks/useListFilters';
import { cursorPageOf, useServerList } from '../../hooks/useServerList';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { useNotificationScope, useSentNotifications } from '../../hooks/useNotifications';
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
/** The log's filters in the address (?q=&kind=&status=&from=&to=). */
const SENT_FILTERS = { q: text('q'), kind: oneOf(NOTIFICATION_CATEGORIES, 'kind'), status: oneOf(FANOUT_STATUSES, 'status'), dates: range('from', 'to') };
/** GET /notifications sorts by the time sent only (newest first). */
const SENT_SORTS = ['createdAt'] as const;

export default function StaffAnnouncements() {
  const scope = useNotificationScope();
  const [params, setParams] = useSearchParams();
  // 0.2.0 step 2a-2: the filters, the cursor and the size in the address (useServerList); newest first (GET /notifications sorts
  // by the time sent only)
  const list = useServerList({ filters: SENT_FILTERS, sorts: SENT_SORTS, sort: { by: 'createdAt', order: 'desc' }, defaultSize: 25 });
  const typed = list.values.q;
  const search = useDebouncedValue(typed.trim());
  const kind = list.values.kind;
  const status = list.values.status;
  const { from, to } = list.values.dates;
  const composing = params.get('compose') === '1' && scope.canBroadcast;
  const set = list.set;
  const sent = useSentNotifications({ ...list.query, search, category: kind || undefined, status: status || undefined, from, to });
  const rows = sent.data?.items;
  const page = useMemo(() => (sent.data ? cursorPageOf(sent.data, (n) => n) : undefined), [sent.data]);
  const counted = list.count(page);
  const filtered = !!(search || kind || status || from || to);

  const filters = useMemo<FilterFacet[]>(
    () => [
      { id: 'kind', label: 'Kind', value: kind, options: KIND_OPTIONS, onChange: (v) => set('kind', v as typeof kind), allLabel: 'Every kind' },
      { id: 'status', label: 'Status', value: status, options: STATUS_OPTIONS, onChange: (v) => set('status', v as typeof status), allLabel: 'Every status' },
    ],
    [kind, status, set],
  );
  const dates = useMemo<DateFacet[]>(
    () => [{ id: 'sent', label: 'Sent', placeholder: 'Sent any day', value: { from, to }, max: businessToday(), onChange: (r: DateRange) => set('dates', r) }],
    [from, to, set],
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
          <SearchFilterBar onClear={list.clear} search={{ value: typed, onChange: (v) => set('q', v), placeholder: 'Words in the title', label: 'Search announcements' }} filters={filters} dates={dates} count={{ total: counted.total, capped: counted.capped, noun: ['notice', 'notices'] }} keysName="Staff announcements" />
          {searchTooShort(typed) && <p className="text-xs text-slate-600">{SEARCH_SHORT_WORDS}</p>}
          <ResultsRegion aria-busy={sent.isFetching || undefined}>
            {sent.error && !sent.data ? (
              <LoadFailed error={sent.error} onRetry={sent.refetch} what="the announcements" />
            ) : (
              <>
                <KeyTable
                  label="Announcements and alerts"
                  rows={rows}
                  columns={columns}
                  rowKey={sentKey}
                  loading={sent.isFetching}
                  empty={
                    !sent.isPending && (
                      <EmptyState
                        icon={<Megaphone className="h-6 w-6" />}
                        title={filtered ? 'Nothing matches these filters' : 'Nothing sent yet'}
                        description={filtered ? 'Clear a filter to see more.' : 'Announcements you send and the alerts the app raises show here.'}
                        {...(filtered ? { actionLabel: 'Clear the filters', onAction: list.clear } : {})}
                      />
                    )
                  }
                />
                {page && (page.rows.length > 0 || list.page > 1) && <Pagination {...list.bar(page, sent.isFetching)} noun="notices" />}
              </>
            )}
          </ResultsRegion>
        </>
      )}
      <AnnounceDialog open={composing} onClose={closeComposer} canPickStaff={scope.canPickStaff} />
    </div>
  );
}
