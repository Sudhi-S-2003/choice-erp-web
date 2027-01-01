// Add a person (POST /staff/users). Roles and books are limited to what the supervisor may give: a role holding access the
// supervisor lacks is listed but cannot be chosen, with the reason, and only the supervisor's own books are offered (the API
// refuses anything else with CANNOT_GRANT anyway). Roles are searched on the server as you type (RolePicker.tsx), never read
// whole. The temporary password is shown once, here, and kept nowhere.
// 0.2.0 part 8 (staff records): e-mail and phone are optional (unique when set; an e-mailed code needs an e-mail), the phone is
// any spelling of a 10-digit mobile, and the record gains the staff number, the designation (a job title, never a grant), the
// joining date (it may be years back) and "contact via", a colleague whose phone reaches someone with none. The licence
// fields show only when a chosen role drives trips (holds trip:drive by name; STAFF-RECORDS.md section 6). A refusal that
// belongs to a field (INVALID_PHONE, PHONE_TAKEN, EMAIL_TAKEN, ...) shows on that field.
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useMemo, useState, type FormEvent } from 'react';
import type { ApiError } from '../../api/errors';
import { staffApi, type Created } from '../../api/staff';
import { DESK_BY_NAME } from '../../auth/deskAccess';
import { PICKS } from '../../auth/godown';
import { useSession } from '../../auth/session';
import { Dialog } from '../../components/Dialog';
import { DateField } from '../../components/DateField';
import { StaffPicker } from '../../components/StaffPicker';
import { Button, ButtonKey, Field, ErrorBox, Select } from '../../components/ui';
import { cleanLicenceNo, LICENCE_HELP, licenceChip, licenceNoOk } from '../../domain/licence';
import { cleanEmployeeCode, EMPLOYEE_CODE_HELP, EMPLOYEE_CODE_RULE, PHONE_HELP, PHONE_HINT, readPhone, USERNAME_HELP, USERNAME_RULE } from '../../domain/staffRecord';
import { useKeys } from '../../keyboard/useKeys';
import { companyName } from '../../real/companies';
import { toast } from '../../store/toast';
import { onFormEnter } from '../auth/fields';
import { GodownAccessFields, godownsBody, type GodownChoice } from './GodownAccessFields';
import { RolesField, useRoleChoice } from './RolePicker';
import { StaffListPicker } from './StaffListPicker';
import { refreshStaff } from './staffCache';
import { TemporaryPasswordDialog } from './TemporaryPasswordDialog';
import { fieldProblem, formProblem, withStaffWords } from './words';

const EMAIL_RULE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface Props {
  open: boolean;
  onClose: () => void;
  onCreated: (id: string) => void;
}

export function CreateStaffDialog({ open, ...props }: Props) {
  if (!open) return null;
  return <CreateForm {...props} />;
}

function CreateForm({ onClose, onCreated }: Omit<Props, 'open'>) {
  const myBooks = useSession((s) => s.me?.companies);
  const activeCompany = useSession((s) => s.activeCompany);
  const queryClient = useQueryClient();

  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [employeeCode, setEmployeeCode] = useState('');
  const [designationId, setDesignationId] = useState('');
  const [joinedOn, setJoinedOn] = useState('');
  const [contactViaUserId, setContactViaUserId] = useState('');
  const [licenceNo, setLicenceNo] = useState('');
  const [licenceExpiry, setLicenceExpiry] = useState('');
  const { chosen, names: roleNames, add: addRole, remove: removeRole, holds } = useRoleChoice();
  const [primary, setPrimary] = useState('');
  const [books, setBooks] = useState<string[]>(activeCompany ? [activeCompany] : []);
  const [godowns, setGodowns] = useState<GodownChoice>({});
  const [sendInvite, setSendInvite] = useState(false);
  const [tried, setTried] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);
  const fieldId = useId();
  // A driver keeps a licence on record (trip:drive by name); a helper does not
  const drives = holds(DESK_BY_NAME.drives);
  const inGodowns = holds([PICKS]);

  const dirty = !!(fullName || username || email || phone || employeeCode || designationId || joinedOn || contactViaUserId || licenceNo || licenceExpiry || chosen.length);

  const problems = useMemo(() => {
    const p: Record<string, string> = {};
    if (!fullName.trim()) p.fullName = 'Enter the full name.';
    if (!USERNAME_RULE.test(username.trim().toLowerCase())) p.username = USERNAME_HELP;
    if (email.trim() && !EMAIL_RULE.test(email.trim())) p.email = 'Enter a valid e-mail address, or leave it empty.';
    if (sendInvite && !email.trim()) p.email = 'An e-mailed code needs an e-mail address.';
    if (readPhone(phone) === null) p.phone = PHONE_HELP;
    if (employeeCode.trim() && !EMPLOYEE_CODE_RULE.test(cleanEmployeeCode(employeeCode))) p.employeeCode = EMPLOYEE_CODE_HELP;
    if (drives && !licenceNoOk(licenceNo)) p.licenceNo = LICENCE_HELP;
    if (!chosen.length) p.roles = 'Choose at least one role.';
    if (!books.length) p.books = 'Choose at least one book.';
    return p;
  }, [fullName, username, email, sendInvite, phone, employeeCode, drives, licenceNo, chosen, books]);

  // The answer carries the temporary password: the mutation keeps no copy once it is done with (gcTime 0, reset on close)
  const create = useMutation({
    gcTime: 0,
    mutationFn: async () => {
      const result = await staffApi.create({
        fullName: fullName.trim(),
        username: username.trim().toLowerCase(),
        email: email.trim().toLowerCase() || undefined,
        phone: phone.trim() || undefined,
        joinedOn: joinedOn || undefined,
        employeeCode: cleanEmployeeCode(employeeCode) || undefined,
        designationId: designationId || undefined,
        contactViaUserId: contactViaUserId || undefined,
        roles: chosen,
        primaryRole: primary && chosen.includes(primary) ? primary : chosen[0],
        companies: books,
        // Only for a driver: a helper's form never sends a licence
        licenceNo: drives ? cleanLicenceNo(licenceNo) || undefined : undefined,
        licenceExpiry: drives ? licenceExpiry || undefined : undefined,
        sendInvite: (sendInvite && !!email.trim()) || undefined,
      });
      // The person exists now, whatever happens next: a refusal here is said, and their page has Godowns to set it again
      const given = Object.fromEntries(books.flatMap((c) => (godowns[c]?.length ? [[c, godowns[c]]] : [])));
      if (Object.keys(given).length)
        await staffApi.setGodowns(result.user.id, godownsBody(given)).catch((e: Error) => toast.error(`${result.user.fullName} is added, but their godowns were not saved. ${withStaffWords(e).message}`));
      return result;
    },
    onSuccess: (result) => {
      // The Staff list, the roles' people counts and the desks' staff pickers all gain the person
      refreshStaff(queryClient, { roles: true });
      setCreated(result);
    },
  });

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    setTried(true);
    if (Object.keys(problems).length || create.isPending) return;
    create.mutate();
  };

  useKeys('Add a person', [{ id: 'save', run: () => submit() }], !created);

  const toggleBook = (code: string) => setBooks((list) => (list.includes(code) ? list.filter((c) => c !== code) : [...list, code]));

  if (created) {
    return (
      <TemporaryPasswordDialog
        title={`${created.user.fullName} can sign in now`}
        username={created.user.username}
        temporaryPassword={created.temporaryPassword}
        expiresAt={created.temporaryPasswordExpiresAt}
        invite={created.invite}
        onClose={() => {
          const id = created.user.id;
          // The password leaves this form's state and the mutation's before the dialog goes
          setCreated(null);
          create.reset();
          onClose();
          onCreated(id);
        }}
      />
    );
  }

  // A refusal that belongs to a field shows there; anything else in the box under the form
  const failed = create.error ? withStaffWords(create.error as ApiError) : null;
  const onField = (field: Parameters<typeof fieldProblem>[1]) => fieldProblem(failed, field);
  const show = (field: string) => (tried ? problems[field] : undefined);
  const formError = formProblem(failed);

  return (
    <Dialog
      open
      size="lg"
      title="Add a person"
      subtitle="They sign in with a temporary password and choose their own the first time."
      dirty={dirty}
      dismissible={!create.isPending}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={create.isPending} offline="ok">
            Cancel
          </Button>
          <Button type="submit" form="create-staff" busy={create.isPending} busyLabel="Adding…" data-primary>
            Add person <ButtonKey>Ctrl+A</ButtonKey>
          </Button>
        </>
      }
    >
      <form id="create-staff" noValidate onSubmit={submit} onKeyDown={onFormEnter} className="grid gap-4 sm:grid-cols-2">
        <Field label="Full name" problem={show('fullName')}>
          <input className="input" value={fullName} maxLength={100} onChange={(e) => setFullName(e.target.value)} data-autofocus autoComplete="off" />
        </Field>
        <Field label="Username" problem={show('username') ?? onField('username')} hint="They sign in with this. It can't be changed later.">
          <input className="input font-mono" value={username} maxLength={50} onChange={(e) => setUsername(e.target.value.toLowerCase())} autoComplete="off" spellCheck={false} />
        </Field>
        <Field label="E-mail (optional)" problem={show('email') ?? onField('email')}>
          <input className="input" type="email" value={email} maxLength={254} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
        </Field>
        <Field label="Phone (optional)" problem={show('phone') ?? onField('phone')} hint={PHONE_HINT}>
          <input className="input" inputMode="tel" value={phone} maxLength={25} onChange={(e) => setPhone(e.target.value)} autoComplete="off" />
        </Field>
        <Field label="Staff no. (optional)" problem={show('employeeCode') ?? onField('employeeCode')} hint="The company's own staff number.">
          <input className="input font-mono uppercase" value={employeeCode} maxLength={30} onChange={(e) => setEmployeeCode(e.target.value)} autoComplete="off" spellCheck={false} />
        </Field>
        <Field label="Designation (optional)" htmlFor={`${fieldId}-designation`} problem={onField('designation')} hint="The job title. It never changes what they may do.">
          <StaffListPicker id={`${fieldId}-designation`} kind="designations" value={designationId} onChange={setDesignationId} none="No designation" placeholder="Choose a designation" />
        </Field>
        <Field label="Joined the company on (optional)" htmlFor={`${fieldId}-joined`} problem={onField('joinedOn')} hint="May be years before this account.">
          <DateField id={`${fieldId}-joined`} value={joinedOn} onChange={setJoinedOn} clearable />
        </Field>
        <Field label="Contact via (optional)" htmlFor={`${fieldId}-contact`} problem={onField('contactVia')} hint="For someone with no phone: the colleague whose phone reaches them.">
          <StaffPicker id={`${fieldId}-contact`} value={contactViaUserId} onChange={setContactViaUserId} none="Nobody" placeholder="Choose a colleague" />
        </Field>

        <div className="sm:col-span-2">
          <label htmlFor={`${fieldId}-roles`} className="label">
            Roles
          </label>
          <RolesField
            id={`${fieldId}-roles`}
            chosen={chosen}
            names={roleNames}
            onAdd={addRole}
            onRemove={removeRole}
            invalid={!!show('roles')}
            describedBy={show('roles') ? `${fieldId}-roles-problem` : undefined}
          />
          {show('roles') && (
            <p id={`${fieldId}-roles-problem`} className="mt-1 text-xs text-rose-700">
              {show('roles')}
            </p>
          )}
        </div>

        {chosen.length > 1 && (
          <Field label="Main role" hint="The role they act as when they sign in. They can switch to the others." htmlFor={`${fieldId}-main-role`}>
            <Select
              id={`${fieldId}-main-role`}
              value={primary && chosen.includes(primary) ? primary : chosen[0]}
              onChange={setPrimary}
              options={chosen.map((code) => ({ value: code, label: roleNames.get(code) ?? code }))}
            />
          </Field>
        )}

        <fieldset className={chosen.length > 1 ? '' : 'sm:col-span-2'}>
          <legend className="label">Books</legend>
          <div className="flex gap-4">
            {(myBooks ?? []).map((code) => (
              <label key={code} className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-brand-600" checked={books.includes(code)} onChange={() => toggleBook(code)} />
                {companyName(code)} <span className="font-mono text-xs text-slate-500">{code}</span>
              </label>
            ))}
          </div>
          {show('books') && <p className="mt-1 text-xs text-rose-700">{show('books')}</p>}
        </fieldset>

        {/* Only for a role that works on the Godown desk: anyone else needs none */}
        {inGodowns && books.length > 0 && (
          <div className="sm:col-span-2">
            <span className="label">Godowns they work in</span>
            <GodownAccessFields companies={books} value={godowns} onChange={(company, held) => setGodowns((g) => ({ ...g, [company]: held }))} />
          </div>
        )}

        {/* A driver's licence: only when a chosen role drives trips (a helper has none) */}
        {drives && (
          <>
            <Field label="Driving licence number" problem={show('licenceNo')}>
              <input className="input font-mono uppercase" value={licenceNo} maxLength={25} onChange={(e) => setLicenceNo(e.target.value)} autoComplete="off" spellCheck={false} />
            </Field>
            <Field label="Licence good until (its last day)" hint={licenceChip(licenceExpiry)?.text} htmlFor={`${fieldId}-licence`}>
              <DateField id={`${fieldId}-licence`} value={licenceExpiry} onChange={setLicenceExpiry} clearable />
            </Field>
          </>
        )}

        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600" checked={sendInvite} onChange={(e) => setSendInvite(e.target.checked)} />
          <span>
            E-mail them a code to set their own password, instead of a temporary password
            <span className="block text-xs text-slate-500">Needs an e-mail address. The code works for 72 hours. If the e-mail can't be sent, the account is still created.</span>
          </span>
        </label>

        {formError && (
          <div className="sm:col-span-2">
            <ErrorBox error={formError} />
          </div>
        )}
      </form>
    </Dialog>
  );
}
