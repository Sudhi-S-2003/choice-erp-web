// The person's own notification preferences (GET and PUT /notifications/me/preferences, anyone signed in): in the app, by
// e-mail. They apply to every book, so they sit on My account with the person's other settings (web 0.1.0, 26 Nov 2026);
// the notifications page links here. Each switch saves as it is turned.
import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { LoadFailed, SkeletonRows } from '../../components/messages';
import { SwitchRow } from '../../components/Switch';
import { useNotificationActions, useNotificationPreferences } from '../../hooks/useNotifications';
import { SettingsCard } from '../account/SettingsCard';

/** The section's id, for the notifications page's "Preferences" link (/account#notification-preferences). */
export const PREFERENCES_ANCHOR = 'notification-preferences';

export function NotificationPreferences() {
  const { data, error, refetch } = useNotificationPreferences();
  const { setPreferences } = useNotificationActions();
  const { hash } = useLocation();
  // Opened from the notifications page's Preferences link: bring the section into view (the router does not scroll to a hash)
  useEffect(() => {
    if (hash === `#${PREFERENCES_ANCHOR}`) document.getElementById(PREFERENCES_ANCHOR)?.scrollIntoView({ block: 'start' });
  }, [hash]);
  return (
    <SettingsCard id={PREFERENCES_ANCHOR} title="Notifications" hint="For every book you work in.">
      {/* Never a switch that says On before the answer is in */}
      {!data ? (
        error ? (
          <div className="p-5">
            <LoadFailed error={error} onRetry={refetch} what="your notification settings" />
          </div>
        ) : (
          <SkeletonRows rows={2} columns={2} />
        )
      ) : (
        <>
          <SwitchRow
            label="In the app"
            hint="On the bell and the notifications page. Off: new ones are kept out of your inbox."
            checked={data.inAppEnabled}
            disabled={setPreferences.isPending}
            onChange={(on) => setPreferences.mutate({ inAppEnabled: on })}
          />
          <SwitchRow
            label="By e-mail"
            hint="Announcements sent by e-mail also reach your staff address."
            checked={data.emailEnabled}
            disabled={setPreferences.isPending}
            onChange={(on) => setPreferences.mutate({ emailEnabled: on })}
          />
        </>
      )}
    </SettingsCard>
  );
}
