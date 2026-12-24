// Everyone's notifications page (real app, /notifications): the person's inbox in the open book, full width, with one filter
// row (All / Unread / Read, the days they came, the kind: the shared SearchFilterBar, which folds the kind and the days into
// its Filters sheet on a phone), pages, and Mark all read. Live on notification-email-service (GET /notifications/me).
// Web 0.1.0 (26 Nov 2026): the supervisor's work moved to its own page, Supervisor > Staff announcements
// (./StaffAnnouncements.tsx: the book-wide log and the composer), which a person who may announce reaches from the header
// here; the person's own preferences moved to My account (./NotificationPreferences.tsx), linked from the header.
// 27 Nov 2026: the filters live in the address (?status=unread|read, ?kind=, ?from=&to=), so a refresh or Back from what a
// notification opened keeps the view; All / Unread / Read are the bar's status chips (the unread count on Unread), with the
// count and Clear filters; an empty filtered inbox offers Clear filters.
import { BellOff, CheckCheck, Megaphone, SlidersHorizontal } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { NOTIFICATION_CATEGORIES, type NotificationCategory } from '../../api/notifications';
import { CATEGORY, NotificationRow, useOpenNotification } from '../../components/NotificationBell';
import { isRangeSet } from '../../components/DateRangeField';
import { SearchFilterBar, type DateFacet, type FilterFacet } from '../../components/SearchFilterBar';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { oneOf, range, useListFilters } from '../../hooks/useListFilters';
import { Button, PageHeader, Pagination, ResultsRegion } from '../../components/ui';
import { ErrorRef } from '../../components/messages';
import { useMyNotifications, useNotificationActions, useNotificationScope, useUnreadCount } from '../../hooks/useNotifications';
import { listCount } from '../../lib/format';
import { businessToday } from '../../lib/time';
import { PREFERENCES_ANCHOR } from './NotificationPreferences';

type ReadFilter = 'any' | 'unread' | 'read';

const KIND_OPTIONS = NOTIFICATION_CATEGORIES.map((c) => ({ value: c, label: CATEGORY[c].label }));

/** Where "Announce to staff" leads: the supervisor's page with the composer open. */
export const ANNOUNCE_PATH = '/admin/announcements?compose=1';

export default function NotificationsPage() {
  const navigate = useNavigate();
  const scope = useNotificationScope();
  const f = useListFilters({ read: oneOf(['unread', 'read'] as const, 'status'), category: oneOf(NOTIFICATION_CATEGORIES, 'kind'), came: range('from', 'to') });
  const read: ReadFilter = f.values.read || 'any';
  const category: NotificationCategory | '' = f.values.category;
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  // The days they came, asked of the server; a new filter opens on page 1
  const came = f.values.came;
  const setF = f.set;
  const clearAll = () => {
    f.clear();
    setPage(1);
  };
  const query = { isRead: read === 'any' ? undefined : read === 'read', category: category ? [category] : undefined, from: came.from, to: came.to, page, limit: pageSize };
  const list = useMyNotifications(query);
  const { data: unread = 0 } = useUnreadCount();
  const { markAllRead } = useNotificationActions();
  const { open, pendingId } = useOpenNotification();
  const rows = list.data?.items ?? [];
  const meta = list.data?.pagination;
  const filtered = read !== 'any' || !!category || isRangeSet(came);

  const filters = useMemo<FilterFacet[]>(
    () => [
      {
        id: 'kind',
        label: 'Kind',
        value: category,
        options: KIND_OPTIONS,
        allLabel: 'Every kind',
        onChange: (v) => {
          setF('category', v as NotificationCategory | '');
          setPage(1);
        },
      },
    ],
    [category, setF],
  );
  const dates = useMemo<DateFacet[]>(
    () => [
      {
        id: 'came',
        label: 'Received',
        placeholder: 'Received any day',
        value: came,
        max: businessToday(),
        onChange: (r) => {
          setF('came', r);
          setPage(1);
        },
      },
    ],
    [came, setF],
  );

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="You"
        title="Notifications"
        subtitle="Alerts for work waiting on you (approvals, credit holds, dispatch) and announcements to staff, in this book."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link to={`/account#${PREFERENCES_ANCHOR}`} className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-brand-700 hover:underline [@media(pointer:coarse)]:min-h-[44px]">
              <SlidersHorizontal className="h-4 w-4" aria-hidden /> Preferences
            </Link>
            {scope.canBroadcast && (
              <Button variant="secondary" offline="ok" onClick={() => navigate(ANNOUNCE_PATH)}>
                <Megaphone className="h-4 w-4" aria-hidden /> Announce to staff
              </Button>
            )}
            {unread > 0 && (
              <Button variant="secondary" busy={markAllRead.isPending} busyLabel="Marking…" onClick={() => markAllRead.mutate()}>
                <CheckCheck className="h-4 w-4" /> Mark all read ({listCount(unread)})
              </Button>
            )}
          </div>
        }
      />
      <SearchFilterBar
        onClear={f.clear}
        filters={filters}
        dates={dates}
        chips={{
          id: 'read',
          label: 'Read or unread',
          value: read,
          allValue: 'any',
          onChange: (v) => {
            f.set('read', v === 'any' ? '' : (v as 'unread' | 'read'));
            setPage(1);
          },
          // The unread count on Unread when there is one (a 0 would fold the chip under More); Read has no count of its own
          options: [
            { value: 'unread', label: 'Unread', count: unread || null },
            { value: 'read', label: 'Read' },
          ],
        }}
        count={{ total: meta ? meta.totalItems : null, capped: meta?.totalCapped, noun: ['notification', 'notifications'] }}
        keysName="Notifications"
      />
      {/* The inbox keeps its place while the filters change: a shorter page never pulls the page up */}
      <ResultsRegion>
        <section className="card overflow-hidden">
          <div className="p-2" aria-busy={list.isFetching || undefined}>
            {list.isPending ? (
              <div className="space-y-2 p-2" aria-label="Loading notifications">
                {Array.from({ length: 5 }, (_, i) => (
                  <div key={i} className="flex animate-pulse gap-3 rounded-xl px-2 py-2">
                    <div className="h-8 w-8 rounded-lg bg-slate-100" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3 w-1/2 rounded bg-slate-100" />
                      <div className="h-3 w-5/6 rounded bg-slate-100" />
                    </div>
                  </div>
                ))}
              </div>
            ) : list.isError ? (
              <div className="p-4 text-sm text-slate-700" role="alert">
                Notifications could not be loaded: {list.error.message}{' '}
                <button type="button" onClick={() => void list.refetch()} className="font-semibold text-brand-700 hover:underline">
                  Try again
                </button>
                <ErrorRef error={list.error} />
              </div>
            ) : rows.length === 0 ? (
              <FilteredEmpty
                compact
                filtered={filtered}
                noun="notifications"
                onClear={clearAll}
                hint="Try All, every kind, or other days, or clear the filters."
                empty={{
                  icon: BellOff,
                  title: 'No notifications yet',
                  description: 'When something needs you (an order on credit hold, a purchase order to approve, a trip released) it shows here and on the bell.',
                }}
              />
            ) : (
              <ul className="space-y-0.5">
                {rows.map((r) => (
                  <li key={r.id}>
                    <NotificationRow row={r} onOpen={open} busy={pendingId === r.id} />
                  </li>
                ))}
              </ul>
            )}
          </div>
          {meta && meta.totalItems > 0 && (
            <Pagination
              className="border-t border-slate-100 px-4 py-3"
              page={meta.currentPage}
              pageSize={meta.limit}
              total={meta.totalItems}
              more={meta.totalCapped}
              onPageChange={setPage}
              onPageSizeChange={(n) => {
                setPageSize(n);
                setPage(1);
              }}
              loading={list.isFetching}
              noun="notifications"
            />
          )}
        </section>
      </ResultsRegion>
    </div>
  );
}
