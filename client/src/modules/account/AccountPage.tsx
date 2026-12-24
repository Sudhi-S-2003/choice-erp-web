// My account: who you are, your password and devices, and how the app works for you. One page with everything in view: on a wide
// screen the sign-in and security cards beside the preferences, on a phone one column in the same order (23 Dec 2026, owner: a
// full redesign; the devices table filled two screens before the password could be reached, and a click on its row signed out).
import { KeyRound, LogOut } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ACCESS } from '../../auth/access';
import { allows } from '../../auth/can';
import { useSession } from '../../auth/session';
import { AboutLine } from '../../components/AboutLine';
import { Avatar, Badge, Button, PageHeader } from '../../components/ui';
import { useSignOut } from '../../hooks/useSignOut';
import { shortName } from '../../lib/format';
import { companyName } from '../../real/companies';
import { NotificationPreferences } from '../notifications/NotificationPreferences';
import { Devices, LostDevice } from './Devices';
import { DisplayTimeZone } from './DisplayTimeZone';
import { PasswordDialog } from './PasswordDialog';
import { SettingsCard, SettingsRow } from './SettingsCard';

export function AccountPage() {
  const me = useSession((s) => s.me);
  const [changing, setChanging] = useState(false);
  if (!me) return null;
  return (
    <div className="max-w-6xl">
      <PageHeader title="My account" subtitle="Your sign-in, your devices and how the app works for you." />
      <Identity />
      <div className="mt-5 grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(300px,340px)]">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
          <SettingsCard title="Password">
            <SettingsRow
              icon={KeyRound}
              title={`Sign-in name: ${me.username}`}
              action={
                <Button variant="secondary" size="sm" onClick={() => setChanging(true)}>
                  Change password
                </Button>
              }
            >
              Change it if someone may know it. You are then signed out everywhere and sign in with the new one.
            </SettingsRow>
          </SettingsCard>
          <Devices />
          <LostDevice />
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
          <NotificationPreferences />
          <DisplayTimeZone />
        </div>
      </div>
      {/* The about line at the page's foot (components/AboutLine.tsx): on a phone desk this is where the version is found */}
      <AboutLine className="mt-8 border-t border-slate-200 pt-4" />
      {changing && <PasswordDialog username={me.username} onClose={() => setChanging(false)} />}
    </div>
  );
}

/** Who is signed in: name, phone, roles (the acting one marked) and books, with Sign out for this device. */
function Identity() {
  const me = useSession((s) => s.me)!;
  const permissions = useSession((s) => s.permissions);
  const signOut = useSignOut();
  return (
    <section aria-label="Who you are" className="card flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:gap-5">
      <div className="flex min-w-0 flex-1 items-center gap-4">
        <Avatar name={shortName(me.fullName)} className="!h-14 !w-14 !text-lg" />
        <div className="min-w-0">
          <p className="break-words text-title-lg font-bold text-slate-900">{me.fullName}</p>
          <p className="text-sm text-slate-600">
            {me.username}
            {me.phone && ` · ${me.phone}`}
          </p>
          <dl className="mt-2.5 flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-600">
            <div className="flex flex-wrap items-center gap-1.5">
              <dt>{me.roles.length > 1 ? 'Roles' : 'Role'}</dt>
              {me.roles.map((r) => (
                <dd key={r.code}>
                  <Badge tone={r.code === me.actingRole ? 'indigo' : 'slate'}>
                    {r.name}
                    {me.roles.length > 1 && r.code === me.actingRole && ' (in use)'}
                  </Badge>
                </dd>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <dt>{me.companies.length > 1 ? 'Books' : 'Book'}</dt>
              {me.companies.map((c) => (
                <dd key={c}>
                  <Badge>{companyName(c)}</Badge>
                </dd>
              ))}
            </div>
          </dl>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 sm:flex-col sm:items-end">
        <Button variant="secondary" onClick={() => void signOut()}>
          <LogOut className="h-4 w-4" /> Sign out
        </Button>
        {allows(permissions, ACCESS.staffScreen) ? (
          <Link to={`/admin/staff/${me.id}`} className="text-xs font-medium text-brand-700 hover:underline">
            Correct my details in Staff
          </Link>
        ) : (
          <p className="text-xs text-slate-500">Details wrong? Ask your supervisor.</p>
        )}
      </div>
    </section>
  );
}
