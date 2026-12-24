// Employment on a person's staff page (0.2.0 part 8; choice-doc plans/0.2.0/STAFF-RECORDS.md section 3), apart from ERP access
// but tied to it one way: leaving ends access. Four dialogs, each behind admin:users:manage (auth/access.ts):
// - Record leaving: asks GET .../leaving-check first. A trip on the road or cash not handed over refuses it (listed, no save);
//   what will need moving (open trips, picks, waiting handovers) is shown before and after. The last working day (today or
//   earlier), a reason from the active leaving reasons, a note, and the joining date when none is recorded. Afterwards: how
//   many sessions ended, and the list to move.
// - Record rejoining: a new period after the last one; the roles are chosen again (the old ones do not come back) and the
//   account stays disabled until a supervisor enables it.
// - Record joining date: the first joining date of someone with none (they joined before the ERP).
// - Correct a period: its joining date and note; the leaving date, reason and note only on an ended period.
import { useMutation, useQuery } from '@tanstack/react-query';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { blockersOf, staffApi, type Account, type EmploymentPeriod, type LeavingBlocker, type LeftAccount, type PeriodChanges, type ToMove } from '../../api/staff';
import { isApiError } from '../../api/errors';
import { Dialog } from '../../components/Dialog';
import { Button, ButtonKey, DateField, ErrorBox, Field, humanCode, Notice, Select, SkeletonRows, TextArea } from '../../components/ui';
import { addDays, businessToday, formatDay } from '../../lib/time';
import { useKeys } from '../../keyboard/useKeys';
import { toast } from '../../store/toast';
import { RolesField, useRoleChoice } from './RolePicker';
import { StaffListPicker } from './StaffListPicker';
import { withStaffWords } from './words';

const NOTE_MAX = 500;
const DUTY_WORDS: Record<string, string> = { ORDER_BILLING: 'Billing', PICK: 'Pick', LOAD_CHECK: 'Load check', TRIP: 'Trip' };
const AS_WORDS: Record<string, string> = { DRIVER: 'driver', SECURITY: 'security', COLLECTOR: 'collector' };

/** One blocker in words: what refuses the leaving. */
export function blockerText(b: LeavingBlocker): string {
  const trip = b.tripNumber ? `trip ${b.tripNumber}` : null;
  if (b.kind === 'TRIP_ON_ROAD') return `Drives ${trip ?? 'a trip'} (${b.companyId}), on the road now.`;
  return `Holds cash not handed over${b.context ? `: ${b.context}` : ''}${trip ? ` (${trip})` : ''} (${b.companyId}).`;
}

/** What the supervisor moves to someone else, in words: open trips, picks claimed and waiting handovers. */
export function toMoveLines(m: ToMove): string[] {
  return [
    ...m.trips.map((t) => `Trip ${t.tripNumber} (${t.companyId}), ${humanCode(t.status).toLowerCase()}, as ${t.as.map((a) => AS_WORDS[a] ?? a).join(' and ')}`),
    ...m.picks.map((p) => `Pick on order ${p.orderNo ?? p.orderId}, ${humanCode(p.status).toLowerCase()}`),
    ...m.handovers.map((h) => `${DUTY_WORDS[h.kind] ?? humanCode(h.kind)} ${h.docNo} (${h.companyId}): ${h.direction === 'FROM' ? `waiting for ${h.otherPerson} to accept` : `offered by ${h.otherPerson}`}`),
  ];
}

function MoveList({ toMove, title }: { toMove: ToMove; title: string }) {
  const lines = toMoveLines(toMove);
  if (lines.length === 0) return <p className="text-sm text-slate-600">Nothing of theirs is waiting to be moved.</p>;
  return (
    <div>
      <p className="label">{title}</p>
      <ul className="list-disc space-y-1 pl-5 text-sm text-slate-800">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      {toMove.cut && <p className="mt-1 text-xs text-slate-500">More are not listed here: check the crew board and the handovers.</p>}
    </div>
  );
}

function NoteField({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  return (
    <Field label={label} htmlFor={id}>
      <TextArea id={id} value={value} maxLength={NOTE_MAX} minRows={2} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

const footer = (onClose: () => void, busy: boolean, form: string, label: string, busyLabel: string, disabled = false): ReactNode => (
  <>
    <Button variant="secondary" onClick={onClose} disabled={busy} offline="ok">
      Cancel
    </Button>
    <Button type="submit" form={form} busy={busy} busyLabel={busyLabel} disabled={disabled} data-primary>
      {label} <ButtonKey>Ctrl+A</ButtonKey>
    </Button>
  </>
);

interface DialogProps {
  account: Account;
  onClose: () => void;
  onSaved: (a: Account) => void;
}

// ---------------------------------------------------------------- record leaving

export function LeavingDialog({ account, onClose, onSaved }: DialogProps) {
  const ids = useId();
  const today = businessToday();
  // Read fresh each time the dialog opens: a trip may have left the gate a minute ago
  const check = useQuery({ queryKey: ['staff', 'leaving-check', account.id], queryFn: ({ signal }) => staffApi.leavingCheck(account.id, signal), gcTime: 0, staleTime: 0, retry: false });
  const [leftOn, setLeftOn] = useState(today);
  const [reasonId, setReasonId] = useState('');
  const [note, setNote] = useState('');
  const [joinedOn, setJoinedOn] = useState('');
  const [tried, setTried] = useState(false);
  const [done, setDone] = useState<LeftAccount | null>(null);
  const c = check.data;
  const needsJoined = !!c?.joinedOnRequired;

  const leave = useMutation({
    mutationFn: () => staffApi.leave(account.id, { leftOn, reasonId, note: note.trim() || undefined, joinedOn: needsJoined ? joinedOn : undefined }),
    onSuccess: (a) => {
      onSaved(a);
      setDone(a);
    },
  });

  const problems: Record<string, string> = {};
  if (!leftOn) problems.leftOn = 'Choose the last working day.';
  else if (leftOn > today) problems.leftOn = 'The last working day cannot be after today.';
  if (!reasonId) problems.reason = 'Choose the reason.';
  if (needsJoined && !joinedOn) problems.joinedOn = 'No joining date is recorded: give it, so the period has its start.';
  else if (needsJoined && leftOn && joinedOn > leftOn) problems.joinedOn = 'The joining date cannot be after the last working day.';
  const blocked = !!c && (c.ownAccount || c.blockers.length > 0 || !c.canLeave);
  const show = (k: string) => (tried ? problems[k] : undefined);

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    setTried(true);
    if (done || !c || blocked || leave.isPending || Object.keys(problems).length) return;
    leave.mutate();
  };
  useKeys('Record leaving', [{ id: 'save', run: () => submit() }], !done);

  const failed = leave.error ? withStaffWords(leave.error) : null;
  const refusedBlockers = isApiError(leave.error) && leave.error.code === 'LEAVING_BLOCKED' ? blockersOf(leave.error.details) : [];

  if (done) {
    const ended = done.sessionsEnded ?? 0;
    return (
      <Dialog
        open
        size="md"
        title={`${done.fullName} has left`}
        onClose={onClose}
        footer={
          <Button onClick={onClose} offline="ok" data-primary data-autofocus>
            Close
          </Button>
        }
      >
        <div className="space-y-4">
          <Notice tone="success">
            Leaving recorded for {formatDay(leftOn)}. Their account is disabled{ended ? ` and they were signed out of ${ended} ${ended === 1 ? 'device' : 'devices'}` : ''}.
          </Notice>
          {done.toMove && <MoveList toMove={done.toMove} title="Move these to someone else" />}
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog
      open
      size="md"
      title={`Record ${account.fullName}'s leaving`}
      subtitle="Leaving ends their access at once: the account is disabled and every session ends."
      dirty={!!(reasonId || note || joinedOn || leftOn !== today)}
      dismissible={!leave.isPending}
      onClose={onClose}
      footer={footer(onClose, leave.isPending, 'record-leaving', 'Record leaving', 'Recording…', !c || blocked)}
    >
      {check.isLoading ? (
        <SkeletonRows rows={4} columns={1} />
      ) : check.error ? (
        <ErrorBox error={withStaffWords(check.error)} />
      ) : c && c.ownAccount ? (
        <ErrorBox>You can't record your own leaving. Ask another supervisor.</ErrorBox>
      ) : c && c.blockers.length > 0 ? (
        <div className="space-y-3">
          <ErrorBox>
            <p className="font-semibold">The leaving can't be recorded yet. Finish or hand these over first:</p>
            <ul className="mt-1 list-disc pl-5">
              {c.blockers.map((b, n) => (
                <li key={n}>{blockerText(b)}</li>
              ))}
            </ul>
          </ErrorBox>
          <MoveList toMove={c.toMove} title="Also waiting to be moved" />
        </div>
      ) : c && c.employment === 'LEFT' ? (
        <ErrorBox>{account.fullName} has already left.</ErrorBox>
      ) : (
        <form id="record-leaving" noValidate onSubmit={submit} className="grid gap-4">
          <Field label="Last working day" htmlFor={`${ids}-left`} problem={show('leftOn')}>
            <DateField id={`${ids}-left`} value={leftOn} onChange={setLeftOn} max={today} autoFocus />
          </Field>
          <Field label="Reason" htmlFor={`${ids}-reason`} problem={show('reason')}>
            <StaffListPicker id={`${ids}-reason`} kind="leavingReasons" value={reasonId} onChange={setReasonId} placeholder="Choose the reason" invalid={!!show('reason')} />
          </Field>
          {needsJoined && (
            <Field label="Joined the company on" htmlFor={`${ids}-joined`} problem={show('joinedOn')} hint="No joining date is recorded for them yet.">
              <DateField id={`${ids}-joined`} value={joinedOn} onChange={setJoinedOn} max={leftOn || today} />
            </Field>
          )}
          <NoteField id={`${ids}-note`} label="Note (optional)" value={note} onChange={setNote} />
          {c && <MoveList toMove={c.toMove} title="After the leaving, move these to someone else" />}
          {refusedBlockers.length > 0 ? (
            <ErrorBox error={leave.error}>
              <p className="font-semibold">{failed?.message}</p>
              <ul className="mt-1 list-disc pl-5">
                {refusedBlockers.map((b, n) => (
                  <li key={n}>{blockerText(b)}</li>
                ))}
              </ul>
            </ErrorBox>
          ) : (
            failed && <ErrorBox error={failed} />
          )}
        </form>
      )}
    </Dialog>
  );
}

// ---------------------------------------------------------------- record rejoining

export function RejoinDialog({ account, onClose, onSaved }: DialogProps) {
  const ids = useId();
  const lastLeft = account.employment?.leftOn ?? null;
  const earliest = lastLeft ? addDays(lastLeft, 1) : undefined;
  const [joinedOn, setJoinedOn] = useState('');
  const [note, setNote] = useState('');
  const { chosen, names, add, remove } = useRoleChoice();
  const [primary, setPrimary] = useState('');
  const [tried, setTried] = useState(false);
  const mainRole = primary && chosen.includes(primary) ? primary : chosen[0];

  const problems: Record<string, string> = {};
  if (!joinedOn) problems.joinedOn = 'Choose the rejoining date.';
  else if (earliest && joinedOn < earliest) problems.joinedOn = `Choose a day after the last working day (${formatDay(lastLeft)}).`;
  if (!chosen.length) problems.roles = 'Choose at least one role.';
  const show = (k: string) => (tried ? problems[k] : undefined);

  const rejoin = useMutation({
    mutationFn: () => staffApi.rejoin(account.id, { joinedOn, roles: chosen, primaryRole: mainRole, note: note.trim() || undefined }),
    onSuccess: (a) => {
      onSaved(a);
      toast.success(`${a.fullName} rejoined on ${formatDay(joinedOn)}. Enable the account when they should sign in.`, { key: 'staff-saved' });
      onClose();
    },
  });
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    setTried(true);
    if (rejoin.isPending || Object.keys(problems).length) return;
    rejoin.mutate();
  };
  useKeys('Record rejoining', [{ id: 'save', run: () => submit() }]);

  return (
    <Dialog
      open
      size="md"
      title={`Record ${account.fullName}'s rejoining`}
      subtitle={lastLeft ? `They left on ${formatDay(lastLeft)}.` : undefined}
      dirty={!!(joinedOn || note || chosen.length)}
      dismissible={!rejoin.isPending}
      onClose={onClose}
      footer={footer(onClose, rejoin.isPending, 'record-rejoining', 'Record rejoining', 'Recording…')}
    >
      <form id="record-rejoining" noValidate onSubmit={submit} className="grid gap-4">
        <Notice>Their roles are chosen again: the old ones do not come back. The account stays disabled until you enable it.</Notice>
        <Field label="Rejoined on" htmlFor={`${ids}-joined`} problem={show('joinedOn')}>
          <DateField id={`${ids}-joined`} value={joinedOn} onChange={setJoinedOn} min={earliest} autoFocus />
        </Field>
        <div>
          <label htmlFor={`${ids}-roles`} className="label">
            Roles
          </label>
          <RolesField id={`${ids}-roles`} chosen={chosen} names={names} onAdd={add} onRemove={remove} invalid={!!show('roles')} describedBy={show('roles') ? `${ids}-roles-problem` : undefined} />
          {show('roles') && (
            <p id={`${ids}-roles-problem`} className="mt-1 text-xs text-rose-700">
              {show('roles')}
            </p>
          )}
        </div>
        {chosen.length > 1 && (
          <Field label="Main role" htmlFor={`${ids}-main`} hint="The role they act as when they sign in.">
            <Select id={`${ids}-main`} value={mainRole} onChange={setPrimary} options={chosen.map((code) => ({ value: code, label: names.get(code) ?? code }))} />
          </Field>
        )}
        <NoteField id={`${ids}-note`} label="Note (optional)" value={note} onChange={setNote} />
        {rejoin.error && <ErrorBox error={withStaffWords(rejoin.error)} />}
      </form>
    </Dialog>
  );
}

// ---------------------------------------------------------------- record the first joining date

export function RecordJoiningDialog({ account, onClose, onSaved }: DialogProps) {
  const ids = useId();
  const [joinedOn, setJoinedOn] = useState('');
  const [note, setNote] = useState('');
  const [tried, setTried] = useState(false);
  const save = useMutation({
    mutationFn: () => staffApi.recordJoining(account.id, { joinedOn, note: note.trim() || undefined }),
    onSuccess: (a) => {
      onSaved(a);
      toast.success(`Joining date recorded: ${formatDay(joinedOn)}.`, { key: 'staff-saved' });
      onClose();
    },
  });
  const problem = tried && !joinedOn ? 'Choose the day they joined the company.' : undefined;
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    setTried(true);
    if (save.isPending || !joinedOn) return;
    save.mutate();
  };
  useKeys('Record joining date', [{ id: 'save', run: () => submit() }]);
  return (
    <Dialog
      open
      size="sm"
      title={`When did ${account.fullName} join?`}
      subtitle="The company joining date, which may be years before this account."
      dirty={!!(joinedOn || note)}
      dismissible={!save.isPending}
      onClose={onClose}
      footer={footer(onClose, save.isPending, 'record-joining', 'Save', 'Saving…')}
    >
      <form id="record-joining" noValidate onSubmit={submit} className="grid gap-4">
        <Field label="Joined the company on" htmlFor={`${ids}-joined`} problem={problem}>
          <DateField id={`${ids}-joined`} value={joinedOn} onChange={setJoinedOn} autoFocus />
        </Field>
        <NoteField id={`${ids}-note`} label="Note (optional)" value={note} onChange={setNote} />
        {save.error && <ErrorBox error={withStaffWords(save.error)} />}
      </form>
    </Dialog>
  );
}

// ---------------------------------------------------------------- correct a period

export function CorrectPeriodDialog({ account, period, onClose, onSaved }: DialogProps & { period: EmploymentPeriod }) {
  const ids = useId();
  const today = businessToday();
  const ended = !!period.leftOn;
  const [joinedOn, setJoinedOn] = useState(period.joinedOn);
  const [joinNote, setJoinNote] = useState(period.joinNote ?? '');
  const [leftOn, setLeftOn] = useState(period.leftOn ?? '');
  const [leftReasonId, setLeftReasonId] = useState(period.leftReason?.id ?? '');
  const [leftNote, setLeftNote] = useState(period.leftNote ?? '');
  const [problem, setProblem] = useState<string | null>(null);

  const changes: PeriodChanges = {
    ...(joinedOn !== period.joinedOn ? { joinedOn } : {}),
    ...(joinNote.trim() !== (period.joinNote ?? '') ? { joinNote: joinNote.trim() || null } : {}),
    ...(ended && leftOn !== (period.leftOn ?? '') ? { leftOn } : {}),
    ...(ended && leftReasonId !== (period.leftReason?.id ?? '') ? { leftReasonId } : {}),
    ...(ended && leftNote.trim() !== (period.leftNote ?? '') ? { leftNote: leftNote.trim() || null } : {}),
  };
  const dirty = Object.keys(changes).length > 0;
  const save = useMutation({
    mutationFn: () => staffApi.correctPeriod(account.id, period.id, changes),
    onSuccess: (a) => {
      onSaved(a);
      toast.success('Employment period corrected.', { key: 'staff-saved' });
      onClose();
    },
  });
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (save.isPending) return;
    if (!dirty) return onClose();
    if (!joinedOn) return setProblem('Choose the joining date.');
    if (ended && !leftOn) return setProblem('Choose the last working day.');
    if (ended && leftOn > today) return setProblem('The last working day cannot be after today.');
    if (ended && leftOn < joinedOn) return setProblem('The last working day cannot be before the joining date.');
    setProblem(null);
    save.mutate();
  };
  useKeys('Correct employment period', [{ id: 'save', run: () => submit() }]);

  return (
    <Dialog
      open
      size="md"
      title="Correct an employment period"
      subtitle={`${account.fullName}: joined ${formatDay(period.joinedOn)}${period.leftOn ? `, left ${formatDay(period.leftOn)}` : ', still working'}. Ending a period is a leaving, never a correction.`}
      dirty={dirty}
      dismissible={!save.isPending}
      onClose={onClose}
      footer={footer(onClose, save.isPending, 'correct-period', 'Save', 'Saving…')}
    >
      <form id="correct-period" noValidate onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Joined on" htmlFor={`${ids}-joined`}>
          <DateField id={`${ids}-joined`} value={joinedOn} onChange={setJoinedOn} autoFocus />
        </Field>
        <div className="sm:col-span-2">
          <NoteField id={`${ids}-jnote`} label="Joining note" value={joinNote} onChange={setJoinNote} />
        </div>
        {ended && (
          <>
            <Field label="Last working day" htmlFor={`${ids}-left`}>
              <DateField id={`${ids}-left`} value={leftOn} onChange={setLeftOn} max={today} />
            </Field>
            <Field label="Reason" htmlFor={`${ids}-reason`}>
              <StaffListPicker id={`${ids}-reason`} kind="leavingReasons" value={leftReasonId} onChange={setLeftReasonId} name={leftReasonId === period.leftReason?.id ? period.leftReason.name : undefined} placeholder="Choose the reason" />
            </Field>
            <div className="sm:col-span-2">
              <NoteField id={`${ids}-lnote`} label="Leaving note" value={leftNote} onChange={setLeftNote} />
            </div>
          </>
        )}
        {problem && (
          <div className="sm:col-span-2">
            <ErrorBox>{problem}</ErrorBox>
          </div>
        )}
        {save.error && (
          <div className="sm:col-span-2">
            <ErrorBox error={withStaffWords(save.error)} />
          </div>
        )}
      </form>
    </Dialog>
  );
}
