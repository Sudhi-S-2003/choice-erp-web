// Where the person is signed in (GET /auth/sessions?status=ACTIVE), and every way to end it: one device (each row's own button), all
// the others (POST /auth/sessions/revoke-others), and for a lost phone or a shared computer, forgetting the remembered devices
// (POST /auth/remember-me/revoke-all) and signing out everywhere, this device too (POST /auth/sessions/revoke-all). Each asks first
// and says what follows. Signing out of this device alone is the button beside the person's name (AccountPage).
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { History, LogOut, Monitor, MonitorSmartphone, Smartphone, Tablet, type LucideIcon } from 'lucide-react';
import { accountApi, revokedOthersMessage, type SessionRow } from '../../api/staff';
import { cursorPageOf } from '../../api/paging';
import { useSession } from '../../auth/session';
import { LoadFailed, SkeletonRows } from '../../components/messages';
import { Pagination } from '../../components/Pagination';
import { Badge, Button, EmptyState } from '../../components/ui';
import { useKeysetPages, useLearnNext } from '../../hooks/useKeysetPages';
import { countOf } from '../../lib/format';
import { formatInstant } from '../../lib/time';
import { confirm } from '../../store/confirm';
import { toast } from '../../store/toast';
import { deviceLabel, lastUsed, rememberedForgottenMessage } from './deviceList';
import { SettingsCard, SettingsRow } from './SettingsCard';

const KEY = ['account', 'sessions'];
const A_PAGE = 5;
const ICONS: Record<string, LucideIcon> = { MOBILE: Smartphone, TABLET: Tablet, DESKTOP: Monitor };

export function Devices() {
  const queryClient = useQueryClient();
  const pages = useKeysetPages('devices', A_PAGE);
  const sessions = useQuery({
    queryKey: [...KEY, pages.cursor ?? ''],
    queryFn: async ({ signal }) => cursorPageOf(await accountApi.activeSessions({ cursor: pages.cursor, limit: A_PAGE }, signal), (s) => s),
    placeholderData: keepPreviousData,
  });
  const { data } = sessions;
  useLearnNext(pages, data, !sessions.isPlaceholderData);
  const rows = data?.rows ?? [];
  const { total } = pages.count(data);
  // This device is one of them
  const others = Math.max(0, (total ?? 1) - 1);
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
      hint={total === null ? undefined : countOf(total, 'device')}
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
          {rows.map((s) => (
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
      {data && (pages.page > 1 || !!data.nextCursor) && (
        <Pagination {...pages.bar(data, sessions.isFetching)} inCard onPageSizeChange={undefined} keyboard={false} noun="devices" />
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
