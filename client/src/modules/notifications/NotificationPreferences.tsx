// The person's own notification preferences (GET and PUT /notifications/me/preferences, anyone signed in): in the app, by
// e-mail. They apply to every book, so they sit on My account with the person's other settings (web 0.1.0, 26 Nov 2026);
// the notifications page links here.
import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { Badge } from '../../components/ui';
import { useNotificationActions, useNotificationPreferences } from '../../hooks/useNotifications';

/** The section's id, for the notifications page's "Preferences" link (/account#notification-preferences). */
export const PREFERENCES_ANCHOR = 'notification-preferences';

export function NotificationPreferences() {
  const { data, isPending } = useNotificationPreferences();
  const { setPreferences } = useNotificationActions();
  const section = useRef<HTMLElement>(null);
  const { hash } = useLocation();
  // Opened from the notifications page's Preferences link: bring the section into view (the router does not scroll to a hash)
  useEffect(() => {
    if (hash === `#${PREFERENCES_ANCHOR}`) section.current?.scrollIntoView({ block: 'start' });
  }, [hash]);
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
    <section ref={section} id={PREFERENCES_ANCHOR} className="mb-8 scroll-mt-24" aria-labelledby={`${PREFERENCES_ANCHOR}-title`}>
      <h2 id={`${PREFERENCES_ANCHOR}-title`} className="mb-1 text-base font-semibold text-slate-900">
        Notifications
      </h2>
      <p className="text-xs text-slate-600">For every book you work in.</p>
      <div className="mt-2 max-w-2xl divide-y divide-slate-100">
        {row('inAppEnabled', 'In the app', 'New notifications show on the bell and on the notifications page. Off: new ones are kept out of your inbox.')}
        {row('emailEnabled', 'By e-mail', 'Announcements sent by e-mail too reach your staff address. Mail goes only to allow-listed addresses where an allow-list is set.')}
      </div>
    </section>
  );
}
