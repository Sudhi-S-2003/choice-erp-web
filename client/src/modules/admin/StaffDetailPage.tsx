// One person's account (GET /staff/users/:id): the details, roles and books, and the supervisor's actions, each confirmed
// in words that name the person and the consequence. Every action is in the "Actions" menu (keyboard: Tab to it, Enter) and
// as a button where it is most used.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, MoreHorizontal } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { rolesApi, staffApi, type Account, type ResetResult } from '../../api/staff';
import { ACCESS } from '../../auth/access';
import { useAllows } from '../../auth/useAccess';
import { Menu, type MenuItem } from '../../components/Menu';
import { Badge, Button, ErrorBox, PageHeader, SkeletonRows } from '../../components/ui';
import { formatDateTime } from '../../lib/format';
import { companyName } from '../../real/companies';
import { confirm } from '../../store/confirm';
import { askNote } from '../../store/noteDialog';
import { toast } from '../../store/toast';
import { EditDetailsDialog } from './EditDetailsDialog';
import { RolesBooksDialog } from './RolesBooksDialog';
import { TemporaryPasswordDialog } from './TemporaryPasswordDialog';
import { withStaffWords } from './words';

export function StaffDetailPage() {
  const { id = '' } = useParams();
  const queryClient = useQueryClient();
  const account = useQuery({ queryKey: ['staff', 'one', id], queryFn: ({ signal }) => staffApi.get(id, signal) });
  const roles = useQuery({ queryKey: ['roles', 'all'], queryFn: ({ signal }) => rolesApi.all(signal), staleTime: 5 * 60_000 });
  const [editing, setEditing] = useState<null | 'details' | 'access'>(null);
  const [reset, setReset] = useState<ResetResult | null>(null);
  // Each action shows only for a person its backend route lets through (auth/access.ts)
  const may = useAllows();

  const saved = (next: Account) => {
    queryClient.setQueryData(['staff', 'one', id], next);
    void queryClient.invalidateQueries({ queryKey: ['staff'], exact: false, refetchType: 'none' });
  };
  const failed = (err: unknown) => toast.error(withStaffWords(err));

  const disable = useMutation({ mutationFn: (reason: string) => staffApi.disable(id, reason), onSuccess: (a) => (saved(a), toast.success(`${a.fullName}'s account is disabled.${a.sessionsEnded ? ` Signed out of ${a.sessionsEnded} ${a.sessionsEnded === 1 ? 'device' : 'devices'}.` : ''}`)), onError: failed });
  const enable = useMutation({ mutationFn: () => staffApi.enable(id), onSuccess: (a) => (saved(a), toast.success(`${a.fullName} can sign in again.`)), onError: failed });
  const resetPassword = useMutation({
    mutationFn: (method: 'TEMPORARY_PASSWORD' | 'EMAIL_CODE') => staffApi.resetPassword(id, method),
    onSuccess: (r) => {
      void queryClient.invalidateQueries({ queryKey: ['staff', 'one', id] });
      if (r.method === 'TEMPORARY_PASSWORD') setReset(r);
      else if (r.codeSent) toast.success(`A code was e-mailed${r.expiresAt ? `; it works until ${formatDateTime(r.expiresAt)}` : ''}.`);
      else toast.warning(`The e-mail could not be sent (${r.mailStatus ?? 'unknown'}). Use a temporary password instead.`);
    },
    onError: failed,
  });

  if (account.isLoading)
    return (
      <div className="card">
        <SkeletonRows rows={6} columns={2} />
      </div>
    );
  if (account.error || !account.data) return <ErrorBox error={account.error ? withStaffWords(account.error) : null}>{!account.error && 'This account was not found.'}</ErrorBox>;

  const a = account.data;
  const busy = disable.isPending || enable.isPending || resetPassword.isPending;

  const askDisable = async () => {
    const reason = await askNote({
      title: `Disable ${a.fullName}'s account?`,
      message: 'This signs the account out on every device at once. They cannot sign in until it is enabled again.',
      label: 'Reason, for the record (at least 3 letters)',
      confirmLabel: 'Disable account',
      tone: 'danger',
    });
    if (reason === null) return;
    if (reason.length < 3) return toast.warning('Give a reason of at least 3 letters.');
    disable.mutate(reason.slice(0, 500));
  };
  const askEnable = async () => {
    if (await confirm({ title: `Enable ${a.fullName}'s account?`, message: 'They can sign in again with their password.', confirmLabel: 'Enable account' })) enable.mutate();
  };
  const askResetTemporary = async () => {
    const ok = await confirm({
      title: `Reset ${a.fullName}'s password?`,
      message: 'They get a temporary password, shown to you once, and are signed out on every device. They choose a new password when they next sign in.',
      confirmLabel: 'Reset password',
      tone: 'danger',
    });
    if (ok) resetPassword.mutate('TEMPORARY_PASSWORD');
  };
  const askResetEmail = async () => {
    const ok = await confirm({
      title: `E-mail ${a.fullName} a code to reset the password?`,
      message: `An 8-digit code goes to ${a.email}. It works for 15 minutes. They stay signed in until they use it.`,
      confirmLabel: 'Send code',
    });
    if (ok) resetPassword.mutate('EMAIL_CODE');
  };

  const canAccess = may(ACCESS.staffRoles) || may(ACCESS.staffBooks);
  const canReset = may(ACCESS.staffResetPassword);
  const actions: MenuItem[] = [
    ...(may(ACCESS.staffEdit) ? [{ key: 'details', label: 'Edit details', text: 'Edit details', hint: 'Name, e-mail, phone', onSelect: () => setEditing('details') }] : []),
    ...(canAccess ? [{ key: 'access', label: 'Roles and books', text: 'Roles and books', onSelect: () => setEditing('access') }] : []),
    ...(canReset
      ? [
          { key: 'sep1', kind: 'separator' as const, label: '' },
          { key: 'temp', label: 'Reset with a temporary password', text: 'Reset with a temporary password', disabled: !a.isActive, reason: 'Enable the account first', onSelect: () => void askResetTemporary() },
          { key: 'code', label: 'E-mail a reset code', text: 'E-mail a reset code', disabled: !a.isActive, reason: 'Enable the account first', onSelect: () => void askResetEmail() },
        ]
      : []),
    ...(a.isActive && may(ACCESS.staffDisable)
      ? [{ key: 'sep2', kind: 'separator' as const, label: '' }, { key: 'disable', label: 'Disable account', text: 'Disable account', tone: 'danger' as const, onSelect: () => void askDisable() }]
      : []),
    ...(!a.isActive && may(ACCESS.staffEnable)
      ? [{ key: 'sep2', kind: 'separator' as const, label: '' }, { key: 'enable', label: 'Enable account', text: 'Enable account', onSelect: () => void askEnable() }]
      : []),
  ];

  return (
    <>
      <Link to="/admin/staff" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="h-4 w-4" /> Staff
      </Link>
      <PageHeader
        title={a.fullName}
        subtitle={
          <span className="inline-flex flex-wrap items-center gap-2">
            <span className="font-mono">{a.username}</span>
            {a.isActive ? <Badge tone="emerald" dot>Active</Badge> : <Badge tone="slate">Disabled</Badge>}
            {a.mustChangePassword && <Badge tone="amber">Must set a password</Badge>}
          </span>
        }
        actions={
          <>
            {canAccess && (
              <Button variant="secondary" onClick={() => setEditing('access')} disabled={busy} offline="ok">
                Roles and books
              </Button>
            )}
            {actions.length > 0 && <Menu
              label={
                <span className="inline-flex items-center gap-1.5">
                  <MoreHorizontal className="h-4 w-4" /> Actions
                </span>
              }
              buttonClassName="inline-flex h-9 items-center rounded-xl bg-white px-3.5 text-sm font-semibold text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50"
              items={actions}
            />}
          </>
        }
      />

      <section className="card divide-y divide-slate-100">
        <Row label="E-mail">{a.email}</Row>
        <Row label="Phone">{a.phone ?? '—'}</Row>
        <Row label="Roles">
          {a.roles.map((r, i) => (
            <span key={r.id}>
              {i > 0 && ', '}
              {r.name}
              {r.id === a.role.id && a.roles.length > 1 && <span className="text-slate-500"> (main)</span>}
            </span>
          ))}
        </Row>
        <Row label="Books">{a.companies.map((c) => `${companyName(c)} (${c})`).join(', ')}</Row>
        <Row label="Signed in on">{a.activeSessions === 0 ? 'No device now' : `${a.activeSessions} ${a.activeSessions === 1 ? 'device' : 'devices'}`}</Row>
        <Row label="Last sign-in">{a.lastLoginAt ? formatDateTime(a.lastLoginAt) : 'Never'}</Row>
        <Row label="Password">
          {a.mustChangePassword
            ? `Temporary${a.temporaryPasswordExpiresAt ? `, works until ${formatDateTime(a.temporaryPasswordExpiresAt)}` : ''}`
            : a.passwordChangedAt
              ? `Set ${formatDateTime(a.passwordChangedAt)}`
              : 'Set'}
        </Row>
        <Row label="Added">
          {formatDateTime(a.createdAt)}
          {a.createdBy && <span className="text-slate-500"> by {a.createdBy.name}</span>}
        </Row>
        {!a.isActive && (
          <Row label="Disabled">
            {a.disabledAt ? formatDateTime(a.disabledAt) : ''}
            {a.disabledBy && <span className="text-slate-500"> by {a.disabledBy.name}</span>}
            {a.disabledReason && <span className="block text-slate-600">"{a.disabledReason}"</span>}
          </Row>
        )}
      </section>

      <EditDetailsDialog open={editing === 'details'} account={a} onClose={() => setEditing(null)} onSaved={saved} />
      <RolesBooksDialog open={editing === 'access'} account={a} roles={roles.data ?? []} onClose={() => setEditing(null)} onSaved={() => void account.refetch()} />
      {reset && (
        <TemporaryPasswordDialog
          title={`New temporary password for ${a.fullName}`}
          username={a.username}
          temporaryPassword={reset.temporaryPassword}
          expiresAt={reset.temporaryPasswordExpiresAt}
          onClose={() => setReset(null)}
        />
      )}
    </>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 px-5 py-3 sm:grid-cols-[180px_1fr] sm:gap-4">
      <div className="text-label-sm font-semibold uppercase tracking-wider text-slate-500">{label}</div>
      <div className="text-sm text-slate-900">{children}</div>
    </div>
  );
}
