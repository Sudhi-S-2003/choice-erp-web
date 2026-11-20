// The person's own account: who they are, the devices they are signed in on (GET /auth/sessions, sign one out, sign out
// all the others), and changing their own password (POST /auth/change-password, which ends every session, this one too).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MonitorSmartphone } from 'lucide-react';
import { useCallback, useMemo, useState, type FormEvent } from 'react';
import { accountApi, revokedOthersMessage, type SessionRow } from '../../api/staff';
import { useSession } from '../../auth/session';
import { KeyTable, type Column } from '../../components/KeyTable';
import { Button, EmptyState, ErrorBox, Notice, PageHeader, SectionTitle } from '../../components/ui';
import { useAction } from '../../hooks/useAction';
import { useUnsavedGuard } from '../../hooks/useUnsavedGuard';
import { useKeys } from '../../keyboard/useKeys';
import { formatDateTime } from '../../lib/format';
import { companyName } from '../../real/companies';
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
        message: `Signed in ${formatDateTime(s.loginAt)}${s.ipAddress ? ` from ${s.ipAddress}` : ''}. Whoever uses it will need your password again.`,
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
      { key: 'since', header: 'Signed in', className: 'whitespace-nowrap', cell: (s) => formatDateTime(s.loginAt) },
      { key: 'ip', header: 'Address', cell: (s) => <span className="font-mono text-xs [overflow-wrap:anywhere]">{s.ipAddress ?? '—'}</span> },
      { key: 'until', header: 'Stays signed in until', className: 'whitespace-nowrap', cell: (s) => (s.refreshTokenExpiresAt ? formatDateTime(s.refreshTokenExpiresAt) : '—') },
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

      <ChangePassword />
    </>
  );
}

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
            Change password <kbd className="kbd ml-1 bg-white/15 text-white ring-white/30">Ctrl+A</kbd>
          </Button>
        </div>
      </form>
    </section>
  );
}
