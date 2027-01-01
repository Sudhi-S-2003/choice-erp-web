// One person's account (GET /staff/users/:id): the details, roles and books, and the supervisor's actions, each confirmed
// in words that name the person and the consequence. Every action is in the "Actions" menu (keyboard: Tab to it, Enter) and
// as a button where it is most used.
// 0.2.0 part 8 (staff records): the phone line in its four cases (StaffRecordParts.tsx), the staff number, designation,
// joining date and "Service: 20 years 8 months 20 days" with the service badge, the employment history, and Record leaving /
// Record rejoining / Record joining date / Correct (EmploymentDialogs.tsx). Employment is apart from access: a person who
// left cannot be enabled until their rejoining is recorded (409 STAFF_LEFT), so Enable is replaced by the reason.
// 0.2.0 D2-14: Reset password is one dialog (ResetPasswordDialog.tsx): a one-time code by e-mail, 30 minutes, or the temporary
// password shown once; with no address on file only the temporary password.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Loader2, MoreHorizontal } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { recordedByName, staffApi, type Account, type EmploymentPeriod, type ResetResult } from '../../api/staff';
import { ACCESS } from '../../auth/access';
import { useSession } from '../../auth/session';
import { useAllows } from '../../auth/useAccess';
import { Menu, MENU_BUTTON, type MenuItem } from '../../components/Menu';
import { Badge, Button, DetailRow, ErrorBox, PageHeader, SkeletonRows } from '../../components/ui';
import { licenceChip } from '../../domain/licence';
import { serviceLength, serviceText, startText } from '../../domain/service';
import { businessToday, formatDay, formatInstant } from '../../lib/time';
import { companyName } from '../../real/companies';
import { confirm } from '../../store/confirm';
import { askNote } from '../../store/noteDialog';
import { toast } from '../../store/toast';
import { EditDetailsDialog } from './EditDetailsDialog';
import { CorrectPeriodDialog, LeavingDialog, RecordJoiningDialog, RejoinDialog } from './EmploymentDialogs';
import { GodownAccessDialog } from './GodownAccessDialog';
import { GodownsLine } from './GodownsLine';
import { RolesBooksDialog } from './RolesBooksDialog';
import { ServiceBadge } from './ServiceBadge';
import { EmploymentHistory, PhoneLine } from './StaffRecordParts';
import { ResetPasswordDialog, type ResetMethod } from './ResetPasswordDialog';
import { refreshStaff } from './staffCache';
import { TemporaryPasswordDialog } from './TemporaryPasswordDialog';
import { withStaffWords } from './words';

export function StaffDetailPage() {
  const { id = '' } = useParams();
  const queryClient = useQueryClient();
  // Each action shows only for a person its backend route lets through (auth/access.ts)
  const may = useAllows();
  const myId = useSession((s) => s.me?.id);
  const account = useQuery({ queryKey: ['staff', 'one', id], queryFn: ({ signal }) => staffApi.get(id, signal) });
  // The roles dialog searches GET /admin/roles itself (RolePicker.tsx), so only those who may read it change roles
  const canReadRoles = may(ACCESS.rolesScreen);
  const [editing, setEditing] = useState<null | 'details' | 'contact' | 'access' | 'godowns' | 'leave' | 'rejoin' | 'joining'>(null);
  const [correcting, setCorrecting] = useState<EmploymentPeriod | null>(null);
  const [reset, setReset] = useState<ResetResult | null>(null);
  const [resetting, setResetting] = useState(false);

  // The answer is the account as saved; every list that names staff is refreshed (the Staff screen, the desks' pickers)
  const saved = (next: Account) => {
    queryClient.setQueryData(['staff', 'one', id], next);
    refreshStaff(queryClient, { except: id });
  };
  const failed = (err: unknown) => toast.error(withStaffWords(err));

  const disable = useMutation({ mutationFn: (reason: string) => staffApi.disable(id, reason), onSuccess: (a) => (saved(a), toast.success(`${a.fullName}'s account is disabled.${a.sessionsEnded ? ` Signed out of ${a.sessionsEnded} ${a.sessionsEnded === 1 ? 'device' : 'devices'}.` : ''}`)), onError: failed });
  const enable = useMutation({ mutationFn: () => staffApi.enable(id), onSuccess: (a) => (saved(a), toast.success(`${a.fullName} can sign in again.`)), onError: failed });
  // The answer may carry a temporary password: the mutation keeps no copy once it is done with (gcTime 0, reset on close)
  const resetPassword = useMutation({
    gcTime: 0,
    mutationFn: (method: ResetMethod) => staffApi.resetPassword(id, method),
    onSuccess: (r) => {
      void queryClient.invalidateQueries({ queryKey: ['staff', 'one', id] });
      if (r.method === 'TEMPORARY_PASSWORD') setReset(r);
      else if (r.codeSent) toast.success(`A code was e-mailed${r.expiresAt ? `; it works until ${formatInstant(r.expiresAt)}` : ''}.`);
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
  // One dialog, one choice (0.2.0 D2-14): a code by e-mail (30 minutes, once) or a temporary password shown once
  const chooseReset = (method: ResetMethod) => {
    setResetting(false);
    resetPassword.mutate(method);
  };

  // Roles can be changed only by someone who may also read the role list; books need no list
  const editsRoles = may(ACCESS.staffRoles) && canReadRoles;
  const editsBooks = may(ACCESS.staffBooks);
  const canAccess = editsRoles || editsBooks;
  const editsGodowns = may(ACCESS.staffGodowns);
  // The API refuses a reset or a disable of your own account (OWN_ACCOUNT): your own password changes under My account
  const own = !!myId && a.id === myId;
  const canReset = may(ACCESS.staffResetPassword) && !own;
  const licence = licenceChip(a.licenceExpiry);
  const accessLabel = editsRoles && editsBooks ? 'Roles and books' : editsRoles ? 'Roles' : 'Books';
  // Employment (0.2.0 part 8): working or left, the current period's joining day, every period
  const employment = a.employment ?? null;
  const left = employment?.status === 'LEFT';
  const joinedOn = employment?.joinedOn ?? null;
  const periods = employment?.periods ?? [];
  const today = businessToday();
  const length = serviceLength(joinedOn, today);
  const canEdit = may(ACCESS.staffEdit);
  // Rejoining chooses the roles again, from the searched role list
  const canRejoin = left && may(ACCESS.staffRejoin) && canReadRoles;
  const canLeave = !left && may(ACCESS.staffLeave) && !own;
  const canRecordJoining = periods.length === 0 && !joinedOn && may(ACCESS.staffRecordJoining);
  const canCorrect = may(ACCESS.staffCorrectPeriod);
  const actions: MenuItem[] = [
    ...(canEdit ? [{ key: 'details', label: 'Edit details', text: 'Edit details', hint: 'Name, e-mail, phone, staff no., designation, contact', onSelect: () => setEditing('details') }] : []),
    ...(canAccess ? [{ key: 'access', label: accessLabel, text: accessLabel, onSelect: () => setEditing('access') }] : []),
    ...(editsGodowns ? [{ key: 'godowns', label: 'Godowns', text: 'Godowns', hint: 'Where they work on the Godown desk', onSelect: () => setEditing('godowns') }] : []),
    ...(canLeave || canRejoin || canRecordJoining ? [{ key: 'sepE', kind: 'separator' as const, label: '' }] : []),
    ...(canRecordJoining ? [{ key: 'joining', label: 'Record joining date', text: 'Record joining date', onSelect: () => setEditing('joining') }] : []),
    ...(canLeave ? [{ key: 'leave', label: 'Record leaving', text: 'Record leaving', hint: 'Ends their access', tone: 'danger' as const, onSelect: () => setEditing('leave') }] : []),
    ...(canRejoin ? [{ key: 'rejoin', label: 'Record rejoining', text: 'Record rejoining', onSelect: () => setEditing('rejoin') }] : []),
    ...(canReset
      ? [
          { key: 'sep1', kind: 'separator' as const, label: '' },
          { key: 'reset', label: 'Reset password', text: 'Reset password', hint: a.email ? 'A code by e-mail, or a temporary password' : 'A temporary password', disabled: !a.isActive, reason: 'Enable the account first', onSelect: () => setResetting(true) },
        ]
      : []),
    ...(a.isActive && may(ACCESS.staffDisable) && !own
      ? [{ key: 'sep2', kind: 'separator' as const, label: '' }, { key: 'disable', label: 'Disable account', text: 'Disable account', tone: 'danger' as const, onSelect: () => void askDisable() }]
      : []),
    // A person who left is enabled only after their rejoining is recorded (the API refuses with STAFF_LEFT)
    ...(!a.isActive && may(ACCESS.staffEnable)
      ? [
          { key: 'sep2', kind: 'separator' as const, label: '' },
          { key: 'enable', label: 'Enable account', text: 'Enable account', disabled: left, reason: 'They left: record their rejoining first', onSelect: () => void askEnable() },
        ]
      : []),
  ];

  return (
    <>
      <Link to="/admin/staff" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800 [@media(pointer:coarse)]:min-h-[44px]">
        <ArrowLeft className="h-4 w-4" /> Staff
      </Link>
      <PageHeader
        title={a.fullName}
        subtitle={
          <span className="inline-flex flex-wrap items-center gap-2">
            <span className="font-mono">{a.username}</span>
            {left && <Badge tone="rose">Left{employment?.leftOn ? ` ${formatDay(employment.leftOn)}` : ''}</Badge>}
            {a.isActive ? <Badge tone="emerald" dot>Active</Badge> : <Badge tone="slate">Disabled</Badge>}
            <ServiceBadge joinedOn={joinedOn} employment={employment?.status} />
            {a.mustChangePassword && <Badge tone="amber">Must set a password</Badge>}
            {licence && <Badge tone={licence.tone}>{licence.text}</Badge>}
          </span>
        }
        actions={
          <>
            {busy && (
              <span className="inline-flex h-9 items-center gap-1.5 px-1 text-sm font-semibold text-slate-600" role="status">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                {disable.isPending ? 'Disabling…' : enable.isPending ? 'Enabling…' : resetPassword.variables === 'EMAIL_CODE' ? 'Sending the code…' : 'Resetting…'}
              </span>
            )}
            {canAccess && (
              <Button variant="secondary" onClick={() => setEditing('access')} disabled={busy} offline="ok">
                {accessLabel}
              </Button>
            )}
            {actions.length > 0 && <Menu
              label={
                <span className="inline-flex items-center gap-1.5">
                  <MoreHorizontal className="h-4 w-4" /> Actions
                </span>
              }
              buttonClassName={MENU_BUTTON}
              items={actions}
            />}
          </>
        }
      />

      <section className="card divide-y divide-slate-100">
        <DetailRow label="Phone">
          <PhoneLine account={a} onChooseContact={canEdit ? () => setEditing('contact') : undefined} />
        </DetailRow>
        <DetailRow label="E-mail">{a.email ?? <span className="text-slate-600">None</span>}</DetailRow>
        <DetailRow label="Staff no.">{a.employeeCode ? <span className="font-mono">{a.employeeCode}</span> : <span className="text-slate-600">None</span>}</DetailRow>
        <DetailRow label="Designation">
          {a.designation ? (
            <>
              {a.designation.name}
              {!a.designation.active && <span className="text-slate-500"> (no longer offered)</span>}
            </>
          ) : (
            <span className="text-slate-600">None</span>
          )}
        </DetailRow>
        <DetailRow label="Joined the company">
          {joinedOn ? (
            formatDay(joinedOn)
          ) : (
            <span className="inline-flex flex-wrap items-center gap-2">
              <span className="text-slate-600">Not recorded</span>
              {canRecordJoining && (
                <Button size="sm" variant="secondary" offline="ok" onClick={() => setEditing('joining')}>
                  Record joining date
                </Button>
              )}
            </span>
          )}
        </DetailRow>
        <DetailRow label="Service">
          {left ? (
            <span className="text-slate-700">Left{employment?.leftOn ? ` on ${formatDay(employment.leftOn)}` : ''}</span>
          ) : length ? (
            <span className="inline-flex flex-wrap items-center gap-2">
              {serviceText(length)}
              <ServiceBadge joinedOn={joinedOn} employment={employment?.status} />
            </span>
          ) : joinedOn ? (
            `Starts ${startText(joinedOn, today)}`
          ) : (
            <span className="text-slate-600">No joining date</span>
          )}
        </DetailRow>
        {(a.isDriver || a.licenceNo || a.licenceExpiry) && (
          <DetailRow label="Driving licence">
            {a.licenceNo ? <span className="font-mono">{a.licenceNo}</span> : <span className="text-slate-500">No number recorded</span>}
            <span className="block text-slate-600">{a.licenceExpiry ? `Good until ${formatDay(a.licenceExpiry)}` : 'No expiry date recorded'}</span>
          </DetailRow>
        )}
        <DetailRow label="Roles">
          {a.roles.map((r, i) => (
            <span key={r.id}>
              {i > 0 && ', '}
              {r.name}
              {r.id === a.role.id && a.roles.length > 1 && <span className="text-slate-500"> (main)</span>}
            </span>
          ))}
        </DetailRow>
        <DetailRow label="Books">{a.companies.map((c) => `${companyName(c)} (${c})`).join(', ')}</DetailRow>
        <DetailRow label="Godowns">
          <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>
              <GodownsLine companies={a.companies} godowns={a.godowns} />
            </span>
            {editsGodowns && (
              <Button size="sm" variant="secondary" offline="ok" onClick={() => setEditing('godowns')}>
                Change
              </Button>
            )}
          </span>
        </DetailRow>
        <DetailRow label="Signed in on">{a.activeSessions === 0 ? 'No device now' : `${a.activeSessions} ${a.activeSessions === 1 ? 'device' : 'devices'}`}</DetailRow>
        <DetailRow label="Last sign-in">{a.lastLoginAt ? formatInstant(a.lastLoginAt) : 'Never'}</DetailRow>
        <DetailRow label="Password">
          {a.mustChangePassword
            ? `Temporary${a.temporaryPasswordExpiresAt ? `, works until ${formatInstant(a.temporaryPasswordExpiresAt)}` : ''}`
            : a.passwordChangedAt
              ? `Set ${formatInstant(a.passwordChangedAt)}`
              : 'Set'}
        </DetailRow>
        <DetailRow label="Added">
          {formatInstant(a.createdAt)}
          {recordedByName(a.createdBy) && <span className="text-slate-500"> by {recordedByName(a.createdBy)}</span>}
        </DetailRow>
        {!a.isActive && (
          <DetailRow label="Disabled">
            {a.disabledAt ? formatInstant(a.disabledAt) : ''}
            {recordedByName(a.disabledBy) && <span className="text-slate-500"> by {recordedByName(a.disabledBy)}</span>}
            {a.disabledReason && <span className="block text-slate-600">"{a.disabledReason}"</span>}
            {left && may(ACCESS.staffEnable) && <span className="block text-slate-600">They left the company: record their rejoining before enabling the account.</span>}
          </DetailRow>
        )}
      </section>

      <section className="card mt-4" aria-labelledby="employment-history">
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-4">
          <h2 id="employment-history" className="text-base font-semibold text-slate-900">
            Employment history
          </h2>
          <span className="inline-flex flex-wrap gap-2">
            {canLeave && (
              <Button size="sm" variant="secondary" offline="ok" onClick={() => setEditing('leave')}>
                Record leaving
              </Button>
            )}
            {canRejoin && (
              <Button size="sm" variant="secondary" offline="ok" onClick={() => setEditing('rejoin')}>
                Record rejoining
              </Button>
            )}
          </span>
        </div>
        <div className="mt-3">
          <EmploymentHistory periods={periods} onCorrect={canCorrect ? setCorrecting : undefined} />
        </div>
      </section>

      <EditDetailsDialog open={editing === 'details' || editing === 'contact'} focus={editing === 'contact' ? 'contactVia' : undefined} account={a} onClose={() => setEditing(null)} onSaved={saved} />
      {editing === 'godowns' && <GodownAccessDialog account={a} onClose={() => setEditing(null)} onSaved={saved} />}
      {editing === 'leave' && <LeavingDialog account={a} onClose={() => setEditing(null)} onSaved={saved} />}
      {editing === 'rejoin' && <RejoinDialog account={a} onClose={() => setEditing(null)} onSaved={(next) => (saved(next), refreshStaff(queryClient, { roles: true, except: id }))} />}
      {editing === 'joining' && <RecordJoiningDialog account={a} onClose={() => setEditing(null)} onSaved={saved} />}
      {correcting && <CorrectPeriodDialog account={a} period={correcting} onClose={() => setCorrecting(null)} onSaved={saved} />}
      <RolesBooksDialog
        open={editing === 'access'}
        account={a}
        editRoles={editsRoles}
        editBooks={editsBooks}
        onClose={() => setEditing(null)}
        onSaved={() => void account.refetch()}
      />
      {resetting && <ResetPasswordDialog fullName={a.fullName} email={a.email} onClose={() => setResetting(false)} onChoose={chooseReset} />}
      {reset && (
        <TemporaryPasswordDialog
          title={`New temporary password for ${a.fullName}`}
          username={a.username}
          temporaryPassword={reset.temporaryPassword}
          expiresAt={reset.temporaryPasswordExpiresAt}
          onClose={() => {
            setReset(null);
            // The password leaves the mutation's state too, not only this dialog
            resetPassword.reset();
          }}
        />
      )}
    </>
  );
}
