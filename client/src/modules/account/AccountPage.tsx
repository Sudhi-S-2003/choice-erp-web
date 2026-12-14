// The person's own account: who they are, the devices they are signed in on (GET /auth/sessions, sign one out, sign out
// all the others), the display time zone (PATCH /auth/me/preferences, P9e), and changing their own password (POST
// /auth/change-password, which ends every session, this one too); since web 0.1.0 sign out everywhere (POST
// /auth/sessions/revoke-all) and forget remembered devices (POST /auth/remember-me/revoke-all).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MonitorSmartphone } from 'lucide-react';
import { useCallback, useMemo, useState, type FormEvent } from 'react';
import type { TimeZonePreference } from '../../api/auth';
import { accountApi, revokedOthersMessage, type SessionRow } from '../../api/staff';
import { useSession } from '../../auth/session';
import { AboutLine } from '../../components/AboutLine';
import { KeyTable, type Column } from '../../components/KeyTable';
import { SearchSelect, type SelectOption } from '../../components/SearchSelect';
import { Button, ButtonKey, EmptyState, ErrorBox, Notice, PageHeader, SectionTitle } from '../../components/ui';
import { useAction } from '../../hooks/useAction';
import { useTimeZones } from '../../hooks/useTimeZones';
import { useUnsavedGuard } from '../../hooks/useUnsavedGuard';
import { useKeys } from '../../keyboard/useKeys';
import { formatInstant, now, nowIso, timeZoneNames, zoneLabel } from '../../lib/time';
import { companyName } from '../../real/companies';
import { NotificationPreferences } from '../notifications/NotificationPreferences';
import { confirm } from '../../store/confirm';
import { toast } from '../../store/toast';
import { PASSWORD_HINT, passwordProblem, PasswordField } from '../auth/fields';
import { staffWords, withStaffWords } from '../admin/words';
import { isApiError, type ApiError } from '../../api/errors';

const rowKey = (s: SessionRow) => s.id;
const NO_SESSIONS: SessionRow[] = [];

/** "Chrome on Windows", or what the server kept when the browser's own name was not stored. */
const deviceLabel = (s: SessionRow) => s.deviceName || s.browser || 'A device';

export function AccountPage() {
  const me = useSession((s) => s.me);
  const queryClient = useQueryClient();
  // Signed in now, from the server (the 19 Nov 2026 update: GET /auth/sessions?status=ACTIVE, a session past its sign-in period
  // reads EXPIRED and is left out, and the server counts the rest); an older service's list is narrowed in api/staff.ts
  const sessions = useQuery({ queryKey: ['account', 'sessions'], queryFn: ({ signal }) => accountApi.activeSessions(signal) });
  const active = sessions.data?.items ?? NO_SESSIONS;
  const others = Math.max(0, (sessions.data?.total ?? 0) - (active.some((s) => s.isCurrentSession) ? 1 : 0));

  const revokeOne = useMutation({
    mutationFn: (id: string) => accountApi.revokeSession(id),
    onSuccess: () => {
      toast.success('That device is signed out.');
      void queryClient.invalidateQueries({ queryKey: ['account', 'sessions'] });
    },
    onError: (e) => toast.error(e),
  });
  const revokeOthers = useMutation({
    mutationFn: () => accountApi.revokeOthers(),
    onSuccess: (r) => {
      // The server's own sentence: "Signed out 2 other devices." or "No other device was signed in."
      toast.success(revokedOthersMessage(r));
      void queryClient.invalidateQueries({ queryKey: ['account', 'sessions'] });
    },
    onError: (e) => toast.error(e),
  });

  const askRevoke = useCallback(
    async (s: SessionRow) => {
      if (s.isCurrentSession) {
        toast.info('This is the device you are using. Use Sign out in the account menu to leave it.', { key: 'this-device' });
        return;
      }
      const ok = await confirm({
        title: `Sign out ${deviceLabel(s)}?`,
        message: `Signed in ${formatInstant(s.loginAt)}${s.ipAddress ? ` from ${s.ipAddress}` : ''}. Whoever uses it will need your password again.`,
        confirmLabel: 'Sign out that device',
        tone: 'danger',
      });
      if (ok) revokeOne.mutate(s.id);
    },
    [revokeOne],
  );

  const askRevokeOthers = async () => {
    const ok = await confirm({
      title: `Sign out your ${others} other ${others === 1 ? 'device' : 'devices'}?`,
      message: 'This device stays signed in. The others need your password again.',
      confirmLabel: 'Sign out the others',
      tone: 'danger',
    });
    if (ok) revokeOthers.mutate();
  };

  const columns = useMemo<Column<SessionRow>[]>(
    () => [
      {
        key: 'device',
        header: 'Device',
        cell: (s) => (
          <span className="block break-words md:min-w-[12rem]">
            <span className="font-medium text-slate-900">{deviceLabel(s)}</span>
            {s.isCurrentSession && <span className="ml-2 whitespace-nowrap text-xs font-semibold text-emerald-700">This device</span>}
          </span>
        ),
      },
      { key: 'since', header: 'Signed in', className: 'whitespace-nowrap', cell: (s) => formatInstant(s.loginAt) },
      { key: 'ip', header: 'Address', cell: (s) => <span className="font-mono text-xs [overflow-wrap:anywhere]">{s.ipAddress ?? '—'}</span> },
      { key: 'until', header: 'Stays signed in until', className: 'whitespace-nowrap', cell: (s) => (s.refreshTokenExpiresAt ? formatInstant(s.refreshTokenExpiresAt) : '—') },
    ],
    [],
  );

  if (!me) return null;
  const acting = me.roles.find((r) => r.code === me.actingRole)?.name ?? me.actingRole;

  return (
    <>
      <PageHeader title="My account" subtitle={`${me.fullName} · ${me.username} · acting as ${acting} · ${me.companies.map(companyName).join(', ')}`} />

      <section className="mb-8">
        <SectionTitle
          action={
            others > 0 && (
              <Button variant="secondary" size="sm" onClick={() => void askRevokeOthers()} busy={revokeOthers.isPending} busyLabel="Signing out…" offline="ok">
                Sign out the other {others === 1 ? 'device' : `${others} devices`}
              </Button>
            )
          }
        >
          Signed in on
        </SectionTitle>
        {sessions.error && <ErrorBox error={sessions.error as ApiError} />}
        <KeyTable
          label="Devices you are signed in on"
          rows={active}
          columns={columns}
          rowKey={rowKey}
          onOpen={askRevoke}
          loading={sessions.isFetching}
          empty={!sessions.isLoading && <EmptyState icon={<MonitorSmartphone className="h-6 w-6" />} title="No device is signed in." />}
        />
        <p className="mt-2 text-xs text-slate-500">Select a device (or press Enter on it) to sign it out.</p>
      </section>

      <DeviceSecurity />

      <DisplayTimeZone />

      {/* Web 0.1.0: the person's notification preferences, moved here from the notifications page */}
      <NotificationPreferences />

      <ChangePassword />

      {/* The about line at the page's foot (components/AboutLine.tsx): on a phone desk this is where the version is found */}
      <AboutLine className="mt-10 border-t border-slate-200 pt-4" />
    </>
  );
}

/**
 * The display time zone's choices: "Company time zone" first (it follows the company: the value '' sends null), then every
 * IANA zone the browser knows, each with its name at `at` ("Asia/Dubai", hint "GMT+4"), so typing "dubai" or "gmt+4" finds it.
 */
export function displayZoneOptions(businessZone: string, names: readonly string[], at: Date = now()): SelectOption[] {
  return [
    { value: '', label: `Company time zone (${businessZone})`, hint: zoneLabel(businessZone, at) },
    ...names.map((zone) => ({ value: zone, label: zone.replace(/_/g, ' '), hint: zoneLabel(zone, at) })),
  ];
}

/**
 * What the setting shows as saved: "Company time zone" ('') when the person chose none (displayTimeZoneSet false), else the
 * zone they chose, even the company's own, spelt as auth stored it (Temporal's spelling: `America/New_York`).
 */
export const savedDisplayZone = (p: Pick<TimeZonePreference, 'displayTimeZone' | 'displayTimeZoneSet'>) => (p.displayTimeZoneSet ? p.displayTimeZone : '');

/**
 * P9e (D-T2): the person's display time zone. It changes only how times are shown (with the zone's name when it is not the
 * company's), never which day a record belongs to. Saved with PATCH /auth/me/preferences (null follows the company); its
 * answer, the zone as auth stored it, goes into the session, so every screen takes it at once. Keys: the list as every
 * dropdown (type to search, Enter chooses), then Tab to Save and Enter.
 */
function DisplayTimeZone() {
  const { businessZone, displayZone, followsCompany } = useTimeZones();
  const takePreference = useSession((s) => s.setTimeZonePreference);
  const saved = savedDisplayZone({ displayTimeZone: displayZone, displayTimeZoneSet: !followsCompany });
  const [choice, setChoice] = useState<string | null>(null);
  const value = choice ?? saved;
  const options = useMemo(() => displayZoneOptions(businessZone, timeZoneNames()), [businessZone]);
  const shownZone = value || businessZone;
  const save = useMutation({
    mutationFn: (zone: string) => accountApi.setDisplayTimeZone(zone || null),
    // The answer is the truth: the zone as auth stored it (`america/new_york` comes back `America/New_York`), or none
    onSuccess: (p) => {
      takePreference(p);
      setChoice(null);
      toast.success(p.displayTimeZoneSet ? `Times now show in ${p.displayTimeZone}.` : `Times now show in the company's time zone (${p.businessTimeZone}).`);
    },
    onError: (e) => toast.error(e),
  });
  return (
    <section className="mb-8">
      <SectionTitle>Display time zone</SectionTitle>
      {/* One column no wider than the card (13 Dec 2026, UI audit): an `auto` column took the dropdown's one-line label
          ("Company time zone (Asia/Kolkata)") as its least width and ran 23 px past a 320 px phone */}
      <div className="card grid max-w-xl grid-cols-[minmax(0,1fr)] gap-3 p-5">
        <div>
          <label htmlFor="display-time-zone" className="label">
            Show times in
          </label>
          {/* A saved name the list spells otherwise still shows as it was stored */}
          <SearchSelect id="display-time-zone" value={value} onChange={setChoice} options={options} search searchPlaceholder="City, region or GMT offset" selectedLabel={value ? value.replace(/_/g, ' ') : undefined} />
        </div>
        <p className="text-sm text-slate-700" role="status">
          A time now reads <b>{formatInstant(nowIso(), shownZone, 'dateTime')}</b>.
        </p>
        <p className="text-xs text-slate-600">
          Only how times are shown changes, with the zone&rsquo;s name when it is not the company&rsquo;s. Which day a bill, a receipt or a report belongs to stays the company&rsquo;s
          ({businessZone}).
        </p>
        <div>
          <Button disabled={value === saved} busy={save.isPending} busyLabel="Saving…" onClick={() => save.mutate(value)}>
            Save time zone
          </Button>
        </div>
      </div>
    </section>
  );
}

/**
 * Web 0.1.0: the two account-wide actions the sessions table cannot do one device at a time. "Sign out everywhere" (POST
 * /auth/sessions/revoke-all) ends every session, this one too, and the cookies go: the session is forgotten here and the
 * sign-in page shows. "Forget remembered devices" (POST /auth/remember-me/revoke-all) keeps everyone signed in but no device
 * signs in again by itself. Signing out this device alone is the account menu's Sign out (POST /auth/logout), so it is not
 * repeated here. Both ask first, naming what follows.
 */
function DeviceSecurity() {
  const forgetEnded = useSession((s) => s.forgetEnded);
  const everywhere = useMutation({
    mutationFn: () => accountApi.revokeAll(),
    onSuccess: () => {
      toast.success('Signed out everywhere. Sign in again to carry on.');
      forgetEnded();
    },
    onError: (e) => toast.error(e),
  });
  const forget = useMutation({
    mutationFn: () => accountApi.forgetRememberedDevices(),
    onSuccess: (r) => toast.success(rememberedForgottenMessage(r.revokedCount)),
    onError: (e) => toast.error(e),
  });
  const askEverywhere = async () => {
    const ok = await confirm({
      title: 'Sign out everywhere, this device too?',
      message: 'Every device you are signed in on, this one included, needs your password again. Anything you have not saved is lost.',
      confirmLabel: 'Sign out everywhere',
      tone: 'danger',
    });
    if (ok) everywhere.mutate();
  };
  const askForget = async () => {
    const ok = await confirm({
      title: 'Forget your remembered devices?',
      message: 'You stay signed in where you are now. Once a session ends, no device signs you in by itself: you type your password again.',
      confirmLabel: 'Forget remembered devices',
      tone: 'warning',
    });
    if (ok) forget.mutate();
  };
  return (
    <section className="mb-8" aria-labelledby="device-security">
      <h2 id="device-security" className="mb-3 text-base font-semibold text-slate-900">
        Lost a phone or shared a computer?
      </h2>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="card flex flex-col gap-3 p-4">
          <div className="text-sm text-slate-700">
            <div className="font-semibold text-slate-900">Forget remembered devices</div>
            Computers where you ticked “Keep me signed in on this computer” stop signing you in by themselves. Nobody is signed out now.
          </div>
          <div className="mt-auto">
            <Button variant="secondary" size="sm" offline="pause" busy={forget.isPending} busyLabel="Forgetting…" onClick={() => void askForget()}>
              Forget remembered devices
            </Button>
          </div>
        </div>
        <div className="card flex flex-col gap-3 p-4">
          <div className="text-sm text-slate-700">
            <div className="font-semibold text-slate-900">Sign out everywhere</div>
            Ends every session at once, this device too. Use Sign out the others above to stay signed in here.
          </div>
          <div className="mt-auto">
            <Button variant="danger" size="sm" offline="pause" busy={everywhere.isPending} busyLabel="Signing out…" onClick={() => void askEverywhere()}>
              Sign out everywhere
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}

/** "Forgot 2 remembered devices.", or that there was none to forget. */
export const rememberedForgottenMessage = (count: number | undefined) =>
  count === undefined ? 'Remembered devices forgotten.' : count === 0 ? 'No device was remembered.' : `Forgot ${count === 1 ? '1 remembered device' : `${count.toLocaleString('en-IN')} remembered devices`}.`;

function ChangePassword() {
  const forgetEnded = useSession((s) => s.forgetEnded);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  useUnsavedGuard(!!(current || next || again), 'the new password you typed');

  const { run, busy } = useAction(async () => {
    setError(null);
    const p = !current ? 'Enter your current password.' : passwordProblem(next, again) ?? (next !== again ? "The two new passwords don't match." : null);
    setProblem(p);
    if (p) return;
    try {
      await accountApi.changePassword(current, next);
    } catch (e) {
      if (isApiError(e)) {
        setError(withStaffWords(e));
        if (e.code === 'AUTH_TOO_MANY_ATTEMPTS') setProblem(staffWords(e));
      } else toast.error(e);
      return;
    }
    // Every session ended on the server, this one too: forget it here and sign in with the new password
    setCurrent('');
    setNext('');
    setAgain('');
    toast.success('Password changed. Sign in with the new one.');
    forgetEnded();
  });

  useKeys('Change password', [{ id: 'save', run: () => void run() }]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run();
  };

  return (
    <section>
      <SectionTitle>Change your password</SectionTitle>
      <form onSubmit={submit} noValidate className="card grid max-w-xl gap-4 p-5">
        <Notice>Changing it signs you out everywhere, this device too. You then sign in with the new password.</Notice>
        <PasswordField label="Current password" value={current} onChange={setCurrent} autoComplete="current-password" />
        <PasswordField label="New password" value={next} onChange={setNext} autoComplete="new-password" hint={PASSWORD_HINT} />
        <PasswordField label="New password again" value={again} onChange={setAgain} autoComplete="new-password" />
        {(problem || error) && <ErrorBox error={problem ? null : error}>{problem ?? undefined}</ErrorBox>}
        <div>
          <Button type="submit" busy={busy} busyLabel="Changing…">
            Change password <ButtonKey>Ctrl+A</ButtonKey>
          </Button>
        </div>
      </form>
    </section>
  );
}
