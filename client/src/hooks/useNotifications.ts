// Staff notifications: the bell's badge, the inbox, preferences, announcements and the delivery audit, all live on
// notification-email-service (api/notifications.ts). Each person reads only their own rows in the open book, so the keys
// carry the book and the person.
import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import {
  broadcastNotification,
  getNotificationPreferences,
  getUnreadCount,
  listMyNotifications,
  listSentNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  setNotificationPreferences,
  type ApiInboxPage,
  type ApiSentPage,
  type BroadcastInput,
  type InboxQuery,
  type NotificationPreferences,
  type SentQuery,
} from '../api/notifications';
import { allows } from '../auth/can';
import { ACCESS } from '../auth/access';
import { DESK_ACCESS } from '../auth/deskAccess';
import { useSession } from '../auth/session';
import { toast } from '../store/toast';
import { nowIso } from '../lib/time';
import { pollWhile, retryRead } from './readPolicy';
import { useReadMeta } from './readScope';

/** How often an open screen asks for the badge. The server keeps it in a short cache, so this is cheap. */
export const UNREAD_POLL_MS = 45_000;

const ROOT = 'staff-notifications';

/** The book and the person every key carries, and whether the real app is signed in with a book open. */
export function useNotificationScope() {
  const status = useSession((s) => s.status);
  const userId = useSession((s) => s.me?.id ?? null);
  const company = useSession((s) => s.activeCompany);
  const permissions = useSession((s) => s.permissions);
  const ready = status === 'signed-in' && !!userId && !!company;
  return {
    ready,
    root: [ROOT, company, userId] as const,
    canBroadcast: ready && allows(permissions, DESK_ACCESS.notificationSend),
    canAudit: ready && allows(permissions, DESK_ACCESS.notificationAudit),
    canPickStaff: ready && allows(permissions, ACCESS.staffPicker),
  };
}

/** GET /notifications/me/unread-count: the bell's number, asked every 45 s while the tab is visible and on focus. */
export function useUnreadCount() {
  const { ready, root } = useNotificationScope();
  const meta = useReadMeta();
  return useQuery({
    queryKey: [...root, 'unread'],
    queryFn: ({ signal }) => getUnreadCount(signal),
    meta,
    enabled: ready,
    staleTime: 15_000,
    refetchInterval: UNREAD_POLL_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    retry: retryRead,
    networkMode: 'online',
  });
}

/** GET /notifications/me: one page of my inbox. The last page stays on screen while the next loads. */
export function useMyNotifications(query: InboxQuery, enabled = true) {
  const { ready, root } = useNotificationScope();
  return useQuery({
    queryKey: [...root, 'inbox', query.isRead ?? 'any', query.category?.join(',') ?? '', query.from ?? '', query.to ?? '', query.page ?? 1, query.limit ?? 25],
    queryFn: ({ signal }) => listMyNotifications(query, signal),
    enabled: ready && enabled,
    staleTime: 15_000,
    placeholderData: keepPreviousData,
    retry: retryRead,
    networkMode: 'online',
  });
}

/** GET /notifications/me/preferences. */
export function useNotificationPreferences() {
  const { ready, root } = useNotificationScope();
  return useQuery({ queryKey: [...root, 'preferences'], queryFn: ({ signal }) => getNotificationPreferences(signal), enabled: ready, retry: retryRead, networkMode: 'online' });
}

/**
 * GET /notifications (notification:view_all): announcements and alerts with their delivery counts, one page by cursor (0.2.0 step
 * 2a-2: page 1 neither a page nor a cursor, a later page its cursor only); asked again while one goes out.
 */
export function useSentNotifications(q: SentQuery) {
  const { root, canAudit } = useNotificationScope();
  return useQuery({
    queryKey: [...root, 'sent', q.search?.trim() ?? '', q.category ?? '', q.status ?? '', q.from ?? '', q.to ?? '', q.sortOrder ?? 'desc', q.cursor ?? '', q.limit ?? 25],
    queryFn: ({ signal }) => listSentNotifications(q, signal),
    enabled: canAudit,
    placeholderData: keepPreviousData,
    refetchInterval: pollWhile<ApiSentPage>({ ms: 3000, while: (p) => p.items.some((n) => n.status === 'PENDING' || n.status === 'DELIVERING') }),
    retry: retryRead,
    networkMode: 'online',
  });
}

/** Marks rows read in every cached inbox page at once, so the bell and the page agree before the server answers. */
function markCached(qc: ReturnType<typeof useQueryClient>, root: QueryKey, ids: ReadonlySet<string> | 'all') {
  const now = nowIso();
  qc.setQueriesData<ApiInboxPage>({ queryKey: [...root, 'inbox'] }, (page) =>
    page ? { ...page, items: page.items.map((r) => (!r.isRead && (ids === 'all' || ids.has(r.id)) ? { ...r, isRead: true, readAt: now } : r)) } : page,
  );
}

/** The writes. Each refreshes this person's notification queries; failures show the service's sentence and Ref. */
export function useNotificationActions() {
  const qc = useQueryClient();
  const { root } = useNotificationScope();
  const refresh = () => qc.invalidateQueries({ queryKey: root });

  const markRead = useMutation({
    mutationFn: (id: string) => markNotificationRead(id),
    onMutate: (id) => {
      markCached(qc, root, new Set([id]));
      qc.setQueryData<number>([...root, 'unread'], (n) => (n ? n - 1 : n));
    },
    onError: (err) => {
      toast.error(err);
      void refresh();
    },
    onSettled: refresh,
  });

  const markAllRead = useMutation({
    mutationFn: markAllNotificationsRead,
    onMutate: () => {
      markCached(qc, root, 'all');
      qc.setQueryData<number>([...root, 'unread'], 0);
    },
    onSuccess: (updated) => toast.success(updated ? `${updated} notification${updated === 1 ? '' : 's'} marked read.` : 'Nothing was unread.', { key: 'notifications-read' }),
    onError: (err) => toast.error(err),
    onSettled: refresh,
  });

  const setPreferences = useMutation({
    mutationFn: (change: Partial<NotificationPreferences>) => setNotificationPreferences(change),
    onSuccess: (p) => {
      qc.setQueryData([...root, 'preferences'], p);
      toast.success('Notification preferences saved.', { key: 'notification-preferences' });
    },
    onError: (err) => toast.error(err),
  });

  const broadcast = useMutation({
    mutationFn: (input: BroadcastInput) => broadcastNotification(input),
    onError: (err) => toast.error(err),
    onSettled: refresh,
  });

  return { markRead, markAllRead, setPreferences, broadcast };
}
