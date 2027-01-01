// The top bar's bell: this person's unread count, and a panel with the newest notifications (alerts the services raise
// for whoever acts on them, and announcements). Opening one marks it read and goes to its screen. Live only: the real
// app's top bar (real/shell.tsx) shows it on every screen and desk.
import { ArrowRight, Bell, BellOff, BookOpen, CheckCheck, ClipboardCheck, Hourglass, Info, Loader2, Megaphone, ShieldAlert, Tags, Truck } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { IN_APP_PATH, type ApiInboxRow, type NotificationCategory } from '../api/notifications';
import { useActor } from '../hooks/useActor';
import { useMyNotifications, useNotificationActions, useNotificationScope, useUnreadCount } from '../hooks/useNotifications';
import { useTasksForMe } from '../hooks/useTasksForMe';
import { formatInstant } from '../lib/time';
import { toast } from '../store/toast';
import { Tooltip } from './Tooltip';
import { cx } from './ui';
import { ErrorRef } from './messages';
import { listCount } from '../lib/format';

const icon = 'h-4 w-4';

export const CATEGORY: Record<NotificationCategory, { label: string; icon: ReactNode; tone: string }> = {
  APPROVAL: { label: 'Approval', icon: <ClipboardCheck className={icon} />, tone: 'bg-amber-50 text-amber-700' },
  CREDIT_ALERT: { label: 'Credit', icon: <ShieldAlert className={icon} />, tone: 'bg-rose-50 text-rose-700' },
  DISPATCH: { label: 'Dispatch', icon: <Truck className={icon} />, tone: 'bg-sky-50 text-sky-700' },
  ANNOUNCEMENT: { label: 'Announcement', icon: <Megaphone className={icon} />, tone: 'bg-brand-50 text-brand-700' },
  SYSTEM: { label: 'System', icon: <Info className={icon} />, tone: 'bg-slate-100 text-slate-700' },
  // 0.1.0 (A8, A9): stock notes (near expiry, last day, expired) and big rate changes
  STOCK: { label: 'Stock', icon: <Hourglass className={icon} />, tone: 'bg-amber-100 text-amber-800' },
  PRICING: { label: 'Prices', icon: <Tags className={icon} />, tone: 'bg-violet-50 text-violet-700' },
  // 0.2.0 part 5-10: a blog post told to its readers, a guide past its review age (to its owner)
  BLOG: { label: 'Blog', icon: <BookOpen className={icon} />, tone: 'bg-emerald-50 text-emerald-700' },
};

/** A link the service gave that is a path inside this app; anything else is not followed. */
export const safeActionUrl = (url: string | null | undefined): string | null => (url && IN_APP_PATH.test(url) ? url : null);

const PANEL_SIZE = 8;

/** One inbox row: the category, the title (bold while unread), two lines of the body and when. */
export function NotificationRow({ row, onOpen, busy }: { row: ApiInboxRow; onOpen: (row: ApiInboxRow) => void; busy?: boolean }) {
  const cat = CATEGORY[row.category];
  const target = safeActionUrl(row.actionUrl);
  return (
    <button
      type="button"
      onClick={() => onOpen(row)}
      className={cx(
        'flex min-h-[56px] w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500',
        !row.isRead && 'bg-brand-50/40',
      )}
      aria-label={`${row.isRead ? '' : 'Unread. '}${cat.label}: ${row.title}${target ? '. Opens its screen' : ''}`}
    >
      <span className={cx('mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', cat.tone)} aria-hidden="true">
        {cat.icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-start justify-between gap-2">
          <span className={cx('min-w-0 break-words text-sm', row.isRead ? 'text-slate-700' : 'font-semibold text-slate-900')}>{row.title}</span>
          {!row.isRead && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand-500" aria-hidden="true" />}
        </span>
        <span className="mt-0.5 line-clamp-2 block break-words text-xs text-slate-600">{row.body}</span>
        <span className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-500">
          {cat.label} · {formatInstant(row.createdAt)}
          {busy && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
        </span>
      </span>
    </button>
  );
}

/** Opening a row: marks it read (if it was not) and goes to its screen when it has one. */
export function useOpenNotification(after?: () => void) {
  const navigate = useNavigate();
  const { markRead } = useNotificationActions();
  return {
    pendingId: markRead.isPending ? markRead.variables : undefined,
    open: (row: ApiInboxRow) => {
      if (!row.isRead) markRead.mutate(row.id);
      const target = safeActionUrl(row.actionUrl);
      if (target) {
        after?.();
        navigate(target);
      }
    },
  };
}

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const badge = useUnreadCount();
  const unread = badge.data ?? 0;
  // Handovers to answer and cash to receive: not messages to read, so they stay counted until they are answered
  const tasks = useTasksForMe(useActor().id);
  const shown = unread + tasks.count;
  const scope = useNotificationScope().root.join(':');
  const list = useMyNotifications({ limit: PANEL_SIZE }, open);
  const { markAllRead } = useNotificationActions();
  const close = (focusBack = true) => {
    setOpen(false);
    if (focusBack) button.current?.focus();
  };
  const { open: openRow, pendingId } = useOpenNotification(() => close(false));

  // A rise in the badge while the app is open: a short note, so a new alert is not missed on a busy screen
  // (counted per book and person: switching book starts again, and the first answer is never "new")
  const seen = useRef<{ scope: string; count: number } | null>(null);
  const count = badge.data;
  useEffect(() => {
    if (count === undefined) return;
    const before = seen.current?.scope === scope ? seen.current.count : null;
    if (before !== null && count > before) {
      const fresh = count - before;
      toast.info(`${fresh} new notification${fresh === 1 ? '' : 's'}. Open the bell at the top to see ${fresh === 1 ? 'it' : 'them'}.`, { key: 'staff-notifications' });
    }
    seen.current = { scope, count };
  }, [count, scope]);

  // Outside click and Escape close it; on opening, focus starts at the panel's heading
  useEffect(() => {
    if (!open) return;
    heading.current?.focus();
    const onDown = (e: PointerEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) close(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
      }
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  const rows = list.data?.items ?? [];
  const size = 'h-8 w-8';
  const label = ['Notifications', unread > 0 && `${listCount(unread)} unread`, tasks.count > 0 && tasks.words].filter(Boolean).join(', ');

  return (
    <div ref={wrap} className="relative">
      {/* Named by its aria-label; the shared tooltip shows the same words, and steps aside while the panel is open */}
      <Tooltip content={open ? null : label} side="bottom">
        <button
          ref={button}
          type="button"
          onClick={() => (open ? close() : setOpen(true))}
          aria-label={label}
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          className={cx(
            'relative inline-flex items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [@media(pointer:coarse)]:h-12 [@media(pointer:coarse)]:w-12',
            size,
            open && 'bg-slate-100 text-slate-900',
          )}
        >
          {/* The count sits on the bell itself, not on the button's corner: on a touch screen the button grows to 48 px
              (the whole top bar) and a corner badge would drift away from the bell to the bar's top edge */}
          <span className="relative inline-flex">
            <Bell className="h-5 w-5" aria-hidden="true" />
            {shown > 0 && (
              <span className="absolute -right-2 -top-2 min-w-[18px] rounded-full bg-rose-500 px-1 text-center text-[11px] font-bold leading-[18px] text-white" aria-hidden="true">
                {shown > 99 ? '99+' : shown}
              </span>
            )}
          </span>
        </button>
      </Tooltip>

      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label="Notifications"
          className="fixed inset-x-2 top-14 z-50 flex max-h-[min(70dvh,560px)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[380px]"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <h2 ref={heading} tabIndex={-1} className="text-sm font-semibold text-slate-900 focus:outline-none">
              Notifications{unread > 0 && <span className="ml-1.5 font-normal text-slate-500">{listCount(unread)} unread</span>}
            </h2>
            {unread > 0 && (
              <button
                type="button"
                onClick={() => markAllRead.mutate()}
                disabled={markAllRead.isPending}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2 text-xs font-semibold text-brand-700 hover:bg-brand-50 disabled:opacity-60 [@media(pointer:coarse)]:min-h-[48px]"
              >
                {markAllRead.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />}
                {markAllRead.isPending ? 'Marking…' : 'Mark all read'}
              </button>
            )}
          </div>
          {tasks.count > 0 && (
            <Link to="/" onClick={() => close(false)} className="flex min-h-[48px] items-center gap-2 border-b border-slate-100 bg-amber-50 px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500">
              <span className="min-w-0 flex-1 break-words">For you: {tasks.words}</span>
              <ArrowRight className="h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />
            </Link>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2" aria-busy={list.isFetching || undefined}>
            {list.isPending ? (
              <div className="space-y-2 p-1" aria-label="Loading notifications">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="flex animate-pulse gap-3 rounded-xl px-2 py-2">
                    <div className="h-8 w-8 rounded-lg bg-slate-100" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3 w-2/3 rounded bg-slate-100" />
                      <div className="h-3 w-full rounded bg-slate-100" />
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
              <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
                <BellOff className="h-6 w-6 text-slate-400" aria-hidden="true" />
                <p className="text-sm font-medium text-slate-800">No notifications yet</p>
                <p className="text-xs text-slate-600">Approvals waiting for you, credit holds, dispatch updates and announcements show here.</p>
              </div>
            ) : (
              <ul className="space-y-0.5">
                {rows.map((r) => (
                  <li key={r.id}>
                    <NotificationRow row={r} onOpen={openRow} busy={pendingId === r.id} />
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="border-t border-slate-100 px-4 py-2.5 text-right">
            <Link to="/notifications" onClick={() => close(false)} className="inline-flex min-h-[36px] items-center text-sm font-semibold text-brand-700 hover:underline [@media(pointer:coarse)]:min-h-[48px]">
              See all notifications
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
