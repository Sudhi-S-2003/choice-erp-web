// Everyone's notifications page (real app, /notifications): the whole inbox with read and category filters and pages, the
// person's own preferences, and, by permission, announcements to staff (notification:broadcast) and the delivery audit of
// every announcement and alert (notification:view_all). Live on notification-email-service.
import { useQuery } from '@tanstack/react-query';
import { BellOff, CheckCheck, Megaphone, Send } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { FANOUT_STATUSES, IN_APP_PATH, NOTIFICATION_CATEGORIES, recipientsOutsideBook, type FanoutStatus, type NotificationCategory } from '../../api/notifications';
import { staffApi } from '../../api/staff';
import { CATEGORY, NotificationRow, useOpenNotification } from '../../components/NotificationBell';
import { Badge, Button, EmptyState, ErrorBox, PageHeader, Pagination, ResultsRegion, Segmented, Select, cx, type Tone } from '../../components/ui';
import { useMyNotifications, useNotificationActions, useNotificationPreferences, useNotificationScope, useSentNotifications, useUnreadCount } from '../../hooks/useNotifications';
import { useSession } from '../../auth/session';
import { formatDateTime } from '../../lib/format';
import { toast } from '../../store/toast';


type ReadFilter = 'any' | 'unread' | 'read';

/** "Every kind" first, then each kind by its name. */
const KIND_OPTIONS = [{ value: '', label: 'Every kind' }, ...NOTIFICATION_CATEGORIES.map((c) => ({ value: c, label: CATEGORY[c].label }))];

export default function NotificationsPage() {
  const scope = useNotificationScope();
  const [read, setRead] = useState<ReadFilter>('any');
  const [category, setCategory] = useState<NotificationCategory | ''>('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const query = { isRead: read === 'any' ? undefined : read === 'read', category: category ? [category] : undefined, page, limit: pageSize };
  const list = useMyNotifications(query);
  const { data: unread = 0 } = useUnreadCount();
  const { markAllRead } = useNotificationActions();
  const { open, pendingId } = useOpenNotification();
  const rows = list.data?.items ?? [];
  const meta = list.data?.pagination;
  const filtered = read !== 'any' || !!category;
  const kindId = useId();

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="You"
        title="Notifications"
        subtitle="Alerts for work waiting on you (approvals, credit holds, dispatch) and announcements to staff, in this book."
        actions={
          unread > 0 ? (
            <Button variant="secondary" busy={markAllRead.isPending} busyLabel="Marking…" onClick={() => markAllRead.mutate()}>
              <CheckCheck className="h-4 w-4" /> Mark all read ({unread})
            </Button>
          ) : undefined
        }
      />
      {/* Each column is as tall as its own content (no empty card under a short page); on a wide screen the side column
          stays in view under the top bar while the inbox scrolls, and scrolls by itself when it is taller than the window */}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,360px)] lg:items-start">
        {/* The inbox and its filters keep their place while the filters change: a shorter page never pulls the page up
            (the card stays as tall as its rows; the room below it is the page's). Below 1024 px the side sections follow
            the inbox and hold the page's height themselves, so no empty screen opens between the inbox and them. */}
        <ResultsRegion className="max-lg:min-h-0">
          <section className="card overflow-hidden">
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
              <Segmented
                value={read}
                onChange={(v) => {
                  setRead(v);
                  setPage(1);
                }}
                options={[
                  { value: 'any', label: 'All' },
                  { value: 'unread', label: `Unread${unread ? ` (${unread})` : ''}` },
                  { value: 'read', label: 'Read' },
                ]}
              />
              {/* The label beside the field, not round it; the field's width fits the longest kind, so choosing one never
                  moves the bar */}
              <div className="ml-auto flex items-center gap-2 text-sm">
                <label htmlFor={kindId} className="sr-only sm:not-sr-only sm:text-slate-600">
                  Kind
                </label>
                <Select
                  id={kindId}
                  ariaLabel="Kind of notification"
                  className="min-h-[40px] w-40 py-1.5 [@media(pointer:coarse)]:min-h-[48px]"
                  value={category}
                  onChange={(v) => {
                    setCategory(v as NotificationCategory | '');
                    setPage(1);
                  }}
                  options={KIND_OPTIONS}
                />
              </div>
            </div>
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
                </div>
              ) : rows.length === 0 ? (
                <EmptyState
                  compact
                  icon={BellOff}
                  title={filtered ? 'Nothing matches these filters' : 'No notifications yet'}
                  description={filtered ? 'Try All, or every kind.' : 'When something needs you (an order on credit hold, a purchase order to approve, a trip released) it shows here and on the bell.'}
                  actionLabel={filtered ? 'Show all notifications' : undefined}
                  onAction={
                    filtered
                      ? () => {
                          setRead('any');
                          setCategory('');
                          setPage(1);
                        }
                      : undefined
                  }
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

        <div className="scroll-thin space-y-5 lg:sticky lg:top-[4.5rem] lg:-m-1 lg:max-h-[calc(100dvh-5.5rem)] lg:overflow-y-auto lg:overscroll-contain lg:p-1">
          <Preferences />
          {scope.canBroadcast && <Announce canPickStaff={scope.canPickStaff} />}
          {scope.canAudit && <SentList />}
        </div>
      </div>
    </div>
  );
}

function Preferences() {
  const { data, isPending } = useNotificationPreferences();
  const { setPreferences } = useNotificationActions();
  const row = (key: 'inAppEnabled' | 'emailEnabled', title: string, hint: string) => {
    const on = data?.[key] ?? true;
    return (
      <label className="flex min-h-[48px] cursor-pointer items-start gap-3 py-2">
        <input
          type="checkbox"
          className="mt-1 h-4 w-4 cursor-pointer rounded"
          checked={on}
          disabled={isPending || setPreferences.isPending}
          onChange={(e) => setPreferences.mutate({ [key]: e.target.checked })}
        />
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-slate-900">{title}</span>
          <span className="block text-xs text-slate-600">{hint}</span>
        </span>
        <Badge tone={on ? 'emerald' : 'slate'} className="ml-auto shrink-0">
          {on ? 'On' : 'Off'}
        </Badge>
      </label>
    );
  };
  return (
    <section className="card p-5">
      <h2 className="text-title-sm font-semibold text-slate-900">My preferences</h2>
      <div className="mt-2 divide-y divide-slate-100">
        {row('inAppEnabled', 'In the app', 'New notifications show on the bell and here. Off: new ones are kept out of your inbox.')}
        {row('emailEnabled', 'By e-mail', 'Announcements sent by e-mail too reach your staff address. Mail goes only to allow-listed addresses where an allow-list is set.')}
      </div>
    </section>
  );
}

const newRequestId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

function Announce({ canPickStaff }: { canPickStaff: boolean }) {
  const { broadcast } = useNotificationActions();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [link, setLink] = useState('');
  const [byEmail, setByEmail] = useState(false);
  const [who, setWho] = useState<'all' | 'selected'>('all');
  const [picked, setPicked] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  // One id per draft: a double click or a retried call is the same announcement
  const [requestId, setRequestId] = useState(newRequestId);
  // An announcement belongs to the open book: someone without this book is skipped by the service (it reached nobody,
  // 17 Nov 2026), so they show greyed out with the reason instead of being choosable
  const book = useSession((s) => s.activeCompany);
  const staff = useQuery({
    queryKey: ['staff-notifications', 'staff-picker', search.trim()],
    queryFn: ({ signal }) => staffApi.list({ isActive: true, limit: 100, sortBy: 'name', sortOrder: 'asc', ...(search.trim() && { search: search.trim() }) }, signal),
    enabled: canPickStaff && who === 'selected',
    staleTime: 60_000,
  });

  // 400 RECIPIENT_NOT_IN_BOOK: chosen people without this book, each listed; shown in the form and marked
  const refused = who === 'selected' ? recipientsOutsideBook(broadcast.error) : null;
  const refusedNow = refused?.filter((id) => picked.includes(id)) ?? [];
  const takeOffRefused = () => {
    setPicked((x) => x.filter((id) => !refused?.includes(id)));
    broadcast.reset();
  };

  const titleOk = title.trim().length >= 3 && !/[\r\n]/.test(title);
  const linkOk = !link.trim() || IN_APP_PATH.test(link.trim());
  const ready = titleOk && body.trim().length > 0 && linkOk && (who === 'all' || picked.length > 0);
  const problem = !title.trim()
    ? null
    : !titleOk
      ? 'The title needs at least 3 characters.'
      : !linkOk
        ? 'The link must be a path in this app, such as /billing/dispatch.'
        : who === 'selected' && picked.length === 0
          ? 'Choose at least one person.'
          : null;

  const send = () =>
    broadcast.mutate(
      { title, body, actionUrl: link, channels: byEmail ? ['IN_APP', 'EMAIL'] : ['IN_APP'], audience: who === 'all' ? { kind: 'all' } : { kind: 'selected', userIds: picked }, clientRequestId: requestId },
      {
        onSuccess: (r) => {
          // Written out in the background (202): how many it reached shows under "Sent and raised" within seconds
          toast.success(
            r.duplicate
              ? 'That announcement was already sent.'
              : `Announcement queued for ${who === 'all' ? `all staff in ${book ?? 'this book'}` : `${picked.length} ${picked.length === 1 ? 'person' : 'people'}`}. "Sent and raised" shows how many it reached.`,
          );
          setTitle('');
          setBody('');
          setLink('');
          setPicked([]);
          setRequestId(newRequestId());
        },
      },
    );

  return (
    <section className="card space-y-3 p-5">
      <h2 className="flex items-center gap-2 text-title-sm font-semibold text-slate-900">
        <Megaphone className="h-4 w-4 text-slate-500" aria-hidden="true" /> Announce to staff
      </h2>
      <label className="block">
        <span className="label">Title</span>
        <input className="input" value={title} maxLength={150} onChange={(e) => setTitle(e.target.value.replace(/[\r\n]/g, ' '))} placeholder="Godown closed on Sunday" aria-invalid={!!title && !titleOk} />
      </label>
      <label className="block">
        <span className="label">Message</span>
        <textarea className="input" rows={4} value={body} maxLength={3000} onChange={(e) => setBody(e.target.value)} />
      </label>
      <label className="block">
        <span className="label">Link (optional)</span>
        <input className="input font-mono text-sm" value={link} maxLength={300} onChange={(e) => setLink(e.target.value)} placeholder="/billing/dispatch" aria-invalid={!linkOk} />
      </label>
      <div>
        <span className="label">Send to</span>
        <Segmented
          value={who}
          onChange={setWho}
          options={[
            { value: 'all', label: 'All staff' },
            ...(canPickStaff ? [{ value: 'selected' as const, label: 'Chosen people' }] : []),
          ]}
        />
        {who === 'selected' && (
          <div className="mt-2 space-y-2">
            <input className="input" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search staff by name" aria-label="Search staff" />
            <div className="max-h-48 space-y-0.5 overflow-y-auto overscroll-contain rounded-xl border border-slate-200 p-1.5">
              {staff.isPending ? (
                <p className="p-2 text-xs text-slate-600">Loading staff…</p>
              ) : staff.isError ? (
                <p className="p-2 text-xs text-rose-700" role="alert">
                  {staff.error.message}
                </p>
              ) : (
                [...(staff.data?.items ?? [])]
                  // People who work in this book first
                  .sort((a, b) => Number(!!book && !a.companies.includes(book)) - Number(!!book && !b.companies.includes(book)))
                  .map((s) => {
                    const inBook = !book || s.companies.includes(book);
                    const turnedAway = refusedNow.includes(s.id);
                    return (
                      <label
                        key={s.id}
                        className={cx(
                          'flex min-h-[44px] items-center gap-2 rounded-lg px-2 text-sm',
                          inBook ? 'cursor-pointer hover:bg-slate-50' : 'cursor-not-allowed text-slate-400',
                          turnedAway && 'bg-rose-50 ring-1 ring-inset ring-rose-200',
                        )}
                      >
                        <input
                          type="checkbox"
                          className={inBook ? 'cursor-pointer' : 'cursor-not-allowed'}
                          disabled={!inBook}
                          checked={inBook && picked.includes(s.id)}
                          onChange={(e) => setPicked((x) => (e.target.checked ? [...x, s.id] : x.filter((y) => y !== s.id)))}
                        />
                        <span className="min-w-0 flex-1 break-words">
                          {s.fullName}
                          {!inBook && <span className="block text-xs text-slate-500">Does not work in {book}: cannot receive it here</span>}
                          {inBook && turnedAway && <span className="block text-xs font-medium text-rose-700">No access to {book ?? 'this book'}: take them off to send</span>}
                        </span>
                        <span className="shrink-0 text-xs text-slate-500">{s.role.name}</span>
                      </label>
                    );
                  })
              )}
            </div>
            {picked.length > 0 && <p className="text-xs text-slate-600">{picked.length} chosen</p>}
            {refusedNow.length > 0 && (
              <ErrorBox error={broadcast.error}>
                <span className="block">
                  {broadcast.error?.message}: {refusedNow.length === 1 ? 'the person marked above' : `the ${refusedNow.length} people marked above`}
                  {refusedNow.length > (staff.data?.items ?? []).filter((s) => refusedNow.includes(s.id)).length ? ' (clear the search to see them all)' : ''}.
                </span>
                <button type="button" className="mt-1 text-xs font-semibold text-rose-800 underline" onClick={takeOffRefused}>
                  Take {refusedNow.length === 1 ? 'them' : `all ${refusedNow.length}`} off the list
                </button>
              </ErrorBox>
            )}
          </div>
        )}
      </div>
      <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm">
        <input type="checkbox" className="cursor-pointer" checked={byEmail} onChange={(e) => setByEmail(e.target.checked)} />
        Also by e-mail to their staff address
      </label>
      {problem && (
        <p className="text-xs text-rose-700" role="alert">
          {problem}
        </p>
      )}
      <div className="flex justify-end">
        <Button offline="pause" disabled={!ready} busy={broadcast.isPending} busyLabel="Sending…" onClick={send}>
          <Send className="h-4 w-4" /> Send announcement
        </Button>
      </div>
    </section>
  );
}

const STATUS: Record<FanoutStatus, { label: string; tone: Tone }> = {
  PENDING: { label: 'Waiting', tone: 'blue' },
  DELIVERING: { label: 'Going out', tone: 'blue' },
  COMPLETED: { label: 'Delivered', tone: 'emerald' },
  FAILED: { label: 'Stopped', tone: 'rose' },
};

function SentList() {
  const [page, setPage] = useState(1);
  const { data, isPending, isError, error, isFetching } = useSentNotifications({ page, limit: 10 });
  const rows = useMemo(() => data?.items ?? [], [data]);
  return (
    <section className="card overflow-hidden">
      <h2 className="px-5 pt-5 text-title-sm font-semibold text-slate-900">Sent and raised</h2>
      <p className="px-5 text-xs text-slate-600">Every announcement and alert in this book, and how many it reached.</p>
      <div className="p-3" aria-busy={isFetching || undefined}>
        {isPending ? (
          <p className="p-2 text-sm text-slate-600">Loading…</p>
        ) : isError ? (
          <p className="p-2 text-sm text-rose-700" role="alert">
            {error.message}
          </p>
        ) : rows.length === 0 ? (
          <p className="p-2 text-sm text-slate-600">Nothing sent yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100 text-sm">
            {rows.map((n) => {
              // Finished but nobody received it (chosen people outside this book, or no longer active): not "Delivered"
              const nobody = n.status === 'COMPLETED' && n.recipientCount === 0;
              return (
              <li key={n.id} className="px-2 py-2.5">
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0 break-words font-medium text-slate-900">{n.title}</span>
                  <Badge tone={nobody ? 'rose' : (FANOUT_STATUSES as readonly string[]).includes(n.status) ? STATUS[n.status].tone : 'slate'} className="shrink-0">
                    {nobody ? 'Reached nobody' : (STATUS[n.status]?.label ?? n.status)}
                  </Badge>
                </div>
                {nobody && (
                  <div className="mt-0.5 text-xs text-rose-700">
                    Nobody received it: the people chosen do not work in this book or are no longer active. Send it again from the book they work in.
                  </div>
                )}
                <div className={cx('mt-0.5 text-xs text-slate-600')}>
                  {CATEGORY[n.category].label} · {n.inAppCount} in app{n.emailCount ? ` · ${n.emailCount} by e-mail` : ''}
                  {n.suppressedCount ? ` · ${n.suppressedCount} turned off` : ''} · {formatDateTime(n.createdAt)}
                </div>
                {n.lastErrorCode && <div className="mt-0.5 text-xs text-rose-700">Last problem: {n.lastErrorCode}</div>}
              </li>
              );
            })}
          </ul>
        )}
      </div>
      {/* The inbox pager answers [ ] and PageUp PageDown; this one is clicked */}
      {data && data.pagination.totalItems > 0 && (
        <Pagination className="border-t border-slate-100 px-4 py-3" page={data.pagination.currentPage} pageSize={data.pagination.limit} total={data.pagination.totalItems} onPageChange={setPage} loading={isFetching} noun="notices" keyboard={false} />
      )}
    </section>
  );
}
