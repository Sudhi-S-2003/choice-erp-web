// Where the person is signed in (GET /auth/sessions?status=ACTIVE), and every way to end it: one device (each row's own button), all
// the others (POST /auth/sessions/revoke-others), and for a lost phone or a shared computer, forgetting the remembered devices
// (POST /auth/remember-me/revoke-all) and signing out everywhere, this device too (POST /auth/sessions/revoke-all). Each asks first
// and says what follows. Signing out of this device alone is the button beside the person's name (AccountPage).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, History, LogOut, Monitor, MonitorSmartphone, Smartphone, Tablet, type LucideIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { accountApi, revokedOthersMessage, type SessionRow } from '../../api/staff';
import { useSession } from '../../auth/session';
import { LoadFailed, SkeletonRows } from '../../components/messages';
import { Badge, Button, EmptyState } from '../../components/ui';
import { countOf } from '../../lib/format';
import { formatInstant } from '../../lib/time';
import { confirm } from '../../store/confirm';
import { toast } from '../../store/toast';
import { deviceLabel, devicesShown, inOrder, lastUsed, rememberedForgottenMessage } from './deviceList';
import { SettingsCard, SettingsRow } from './SettingsCard';

const KEY = ['account', 'sessions'];
const ICONS: Record<string, LucideIcon> = { MOBILE: Smartphone, TABLET: Tablet, DESKTOP: Monitor };

export function Devices() {
  const queryClient = useQueryClient();
  const sessions = useQuery({ queryKey: KEY, queryFn: ({ signal }) => accountApi.activeSessions(signal) });
  const [all, setAll] = useState(false);
  const rows = useMemo(() => inOrder(sessions.data?.items ?? []), [sessions.data]);
  const total = sessions.data?.total ?? 0;
  const others = Math.max(0, total - (rows.some((s) => s.isCurrentSession) ? 1 : 0));
  const shown = devicesShown(rows.length, all);
  const reload = () => void queryClient.invalidateQueries({ queryKey: KEY });

  const revokeOne = useMutation({
    mutationFn: (s: SessionRow) => accountApi.revokeSession(s.id),
    onSuccess: (_, s) => {
      toast.success(`${deviceLabel(s)} is signed out.`);
      reload();
    },
    onError: (e) => toast.error(e),
  });
  const revokeOthers = useMutation({
    mutationFn: () => accountApi.revokeOthers(),
    onSuccess: (r) => {
      // The server's own sentence: "Signed out 2 other devices." or "No other device was signed in."
      toast.success(revokedOthersMessage(r));
      reload();
    },
    onError: (e) => toast.error(e),
  });
  const askOne = async (s: SessionRow) => {
    const ok = await confirm({
      title: `Sign out ${deviceLabel(s)}?`,
      message: `Signed in ${formatInstant(s.loginAt)}${s.ipAddress ? ` from ${s.ipAddress}` : ''}. Whoever uses it will need your password again.`,
      confirmLabel: 'Sign out that device',
      tone: 'danger',
    });
    if (ok) revokeOne.mutate(s);
  };
  const askOthers = async () => {
    const ok = await confirm({
      title: `Sign out your ${countOf(others, 'other device')}?`,
      message: 'This device stays signed in. The others need your password again.',
      confirmLabel: 'Sign out the others',
      tone: 'danger',
    });
    if (ok) revokeOthers.mutate();
  };

  return (
    <SettingsCard
      title="Where you are signed in"
      hint={sessions.data ? countOf(total, 'device') : undefined}
      action={
        others > 0 && (
          <Button variant="secondary" size="sm" onClick={() => void askOthers()} busy={revokeOthers.isPending} busyLabel="Signing out…" offline="ok">
            Sign out all others
          </Button>
        )
      }
    >
      {sessions.error && !sessions.data ? (
        <div className="p-5">
          <LoadFailed error={sessions.error} onRetry={sessions.refetch} what="your devices" />
        </div>
      ) : !sessions.data ? (
        <SkeletonRows rows={4} columns={2} />
      ) : rows.length === 0 ? (
        <EmptyState icon={MonitorSmartphone} title="No device is signed in." compact />
      ) : (
        <ul id="signed-in-devices" className="divide-y divide-slate-100" aria-label="Devices you are signed in on">
          {rows.slice(0, shown).map((s) => (
            <li key={s.id}>
              <SettingsRow
                icon={ICONS[s.deviceType ?? ''] ?? MonitorSmartphone}
                title={
                  <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
                    {deviceLabel(s)}
                    {s.isCurrentSession && (
                      <Badge tone="emerald" dot>
                        This device
                      </Badge>
                    )}
                  </span>
                }
                action={
                  !s.isCurrentSession && (
                    <Button variant="ghost" size="sm" offline="ok" busy={revokeOne.isPending && revokeOne.variables?.id === s.id} busyLabel="Signing out…" onClick={() => void askOne(s)}>
                      Sign out<span className="sr-only"> {deviceLabel(s)}, last used {formatInstant(lastUsed(s))}</span>
                    </Button>
                  )
                }
              >
                Last used {formatInstant(lastUsed(s))}
                <span className="block text-slate-500">
                  Signed in {formatInstant(s.loginAt)}
                  {s.refreshTokenExpiresAt && ` · until ${formatInstant(s.refreshTokenExpiresAt)}`}
                  {s.ipAddress && (
                    <>
                      {' · '}
                      <span className="font-mono [overflow-wrap:anywhere]">{s.ipAddress}</span>
                    </>
                  )}
                </span>
              </SettingsRow>
            </li>
          ))}
        </ul>
      )}
      {(all || shown < rows.length) && (
        <button
          type="button"
          aria-expanded={all}
          aria-controls="signed-in-devices"
          onClick={() => setAll((a) => !a)}
          className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-b-2xl text-sm font-semibold text-brand-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500"
        >
          {all ? 'Show fewer' : `Show ${(rows.length - shown).toLocaleString('en-IN')} more`}
          <ChevronDown className={all ? 'h-4 w-4 rotate-180' : 'h-4 w-4'} aria-hidden="true" />
        </button>
      )}
    </SettingsCard>
  );
}

/** The two account-wide actions, for when it is not one device that worries you. */
export function LostDevice() {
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
    <SettingsCard title="Lost a phone or shared a computer?">
      <SettingsRow
        icon={History}
        title="Forget remembered devices"
        action={
          <Button variant="secondary" size="sm" offline="pause" busy={forget.isPending} busyLabel="Forgetting…" onClick={() => void askForget()}>
            Forget devices
          </Button>
        }
      >
        Computers where you ticked “Keep me signed in on this computer” stop signing you in by themselves. Nobody is signed out now.
      </SettingsRow>
      <SettingsRow
        icon={LogOut}
        title="Sign out everywhere"
        action={
          <Button variant="danger" size="sm" offline="pause" busy={everywhere.isPending} busyLabel="Signing out…" onClick={() => void askEverywhere()}>
            Sign out everywhere
          </Button>
        }
      >
        Ends every session at once, this device too.
      </SettingsRow>
    </SettingsCard>
  );
}
