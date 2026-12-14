// Edit a person's details (PATCH /staff/users/:id): name, e-mail, phone, staff number, designation, "contact via" and, for a
// driver, the driving licence. Only what changed is sent; an empty e-mail, phone, staff number, licence number or licence day
// clears it, and "No designation" / "Nobody" clear the links. The username cannot change. Changing the e-mail tells the old
// address, as the API does. 0.2.0 part 8: e-mail and phone are optional and unique when set; a refusal that belongs to a field
// (INVALID_PHONE, PHONE_TAKEN, EMAIL_TAKEN, EMPLOYEE_CODE_TAKEN, CONTACT_HAS_LEFT, ...) shows on that field. The licence fields
// show for a driver (trip:drive, the account's isDriver) or while a licence is still on record, so it can be cleared.
import { useMutation } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { staffApi, type Account, type StaffChanges } from '../../api/staff';
import { DateField } from '../../components/DateField';
import { Dialog } from '../../components/Dialog';
import { StaffPicker } from '../../components/StaffPicker';
import { Button, ButtonKey, Field, ErrorBox } from '../../components/ui';
import { cleanLicenceNo, LICENCE_HELP, licenceChip, licenceNoOk } from '../../domain/licence';
import { cleanEmployeeCode, EMPLOYEE_CODE_HELP, EMPLOYEE_CODE_RULE, PHONE_HELP, PHONE_HINT, readPhone } from '../../domain/staffRecord';
import { useKeys } from '../../keyboard/useKeys';
import { toast } from '../../store/toast';
import { onFormEnter } from '../auth/fields';
import { StaffListPicker } from './StaffListPicker';
import { fieldProblem, formProblem, withStaffWords } from './words';

const EMAIL_RULE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface Props {
  open: boolean;
  account: Account;
  /** Opened from "choose another contact": the contact field takes the first focus. */
  focus?: 'contactVia';
  onClose: () => void;
  onSaved: (a: Account) => void;
}

export function EditDetailsDialog({ open, ...props }: Props) {
  if (!open) return null;
  return <EditForm {...props} />;
}

function EditForm({ account, focus, onClose, onSaved }: Omit<Props, 'open'>) {
  const [fullName, setFullName] = useState(account.fullName);
  const [email, setEmail] = useState(account.email ?? '');
  const [phone, setPhone] = useState(account.phone ?? '');
  const [employeeCode, setEmployeeCode] = useState(account.employeeCode ?? '');
  const [designationId, setDesignationId] = useState(account.designation?.id ?? '');
  const [contactViaUserId, setContactViaUserId] = useState(account.contactVia?.id ?? '');
  const [licenceNo, setLicenceNo] = useState(account.licenceNo ?? '');
  const [licenceExpiry, setLicenceExpiry] = useState(account.licenceExpiry ?? '');
  const fieldId = useId();
  const [problem, setProblem] = useState<{ field: string; text: string } | null>(null);
  const showLicence = !!(account.isDriver || account.licenceNo || account.licenceExpiry);

  const typedEmail = email.trim().toLowerCase();
  const changes: StaffChanges = {
    ...(fullName.trim() !== account.fullName ? { fullName: fullName.trim() } : {}),
    ...(typedEmail !== (account.email ?? '') ? { email: typedEmail } : {}),
    ...(phone.trim() !== (account.phone ?? '') ? { phone: phone.trim() } : {}),
    ...(cleanEmployeeCode(employeeCode) !== (account.employeeCode ?? '') ? { employeeCode: cleanEmployeeCode(employeeCode) } : {}),
    ...(designationId !== (account.designation?.id ?? '') ? { designationId: designationId || null } : {}),
    ...(contactViaUserId !== (account.contactVia?.id ?? '') ? { contactViaUserId: contactViaUserId || null } : {}),
    ...(showLicence && cleanLicenceNo(licenceNo) !== (account.licenceNo ?? '') ? { licenceNo: cleanLicenceNo(licenceNo) } : {}),
    ...(showLicence && licenceExpiry !== (account.licenceExpiry ?? '') ? { licenceExpiry } : {}),
  };
  const dirty = Object.keys(changes).length > 0;

  const save = useMutation({
    mutationFn: () => staffApi.update(account.id, changes),
    onSuccess: (a) => {
      onSaved(a);
      toast.success('Details saved.', { key: 'staff-saved' });
      onClose();
    },
  });

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (save.isPending) return;
    if (!dirty) return onClose();
    if (!fullName.trim()) return setProblem({ field: 'fullName', text: 'Enter the full name.' });
    if (typedEmail && !EMAIL_RULE.test(typedEmail)) return setProblem({ field: 'email', text: 'Enter a valid e-mail address, or leave it empty.' });
    if (readPhone(phone) === null) return setProblem({ field: 'phone', text: PHONE_HELP });
    if (employeeCode.trim() && !EMPLOYEE_CODE_RULE.test(cleanEmployeeCode(employeeCode))) return setProblem({ field: 'employeeCode', text: EMPLOYEE_CODE_HELP });
    if (showLicence && !licenceNoOk(licenceNo)) return setProblem({ field: 'licenceNo', text: LICENCE_HELP });
    setProblem(null);
    save.mutate();
  };
  useKeys('Edit details', [{ id: 'save', run: () => submit() }]);

  const failed = save.error ? withStaffWords(save.error) : null;
  const on = (field: string) => (problem?.field === field ? problem.text : undefined);
  const onServer = (field: Parameters<typeof fieldProblem>[1]) => on(field) ?? fieldProblem(failed, field);
  const formError = formProblem(failed);

  return (
    <Dialog
      open
      size="lg"
      title={`Edit ${account.fullName}`}
      subtitle={`Username ${account.username} cannot be changed.`}
      dirty={dirty}
      dismissible={!save.isPending}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending} offline="ok">
            Cancel
          </Button>
          <Button type="submit" form="edit-details" busy={save.isPending} busyLabel="Saving…" data-primary>
            Save <ButtonKey>Ctrl+A</ButtonKey>
          </Button>
        </>
      }
    >
      <form id="edit-details" noValidate onSubmit={submit} onKeyDown={onFormEnter} className="grid gap-4 sm:grid-cols-2">
        <Field label="Full name" problem={on('fullName')}>
          <input className="input" value={fullName} maxLength={100} onChange={(e) => setFullName(e.target.value)} data-autofocus={focus ? undefined : true} />
        </Field>
        <Field
          label="E-mail (optional)"
          problem={onServer('email')}
          hint={typedEmail !== (account.email ?? '') ? (account.email ? (typedEmail ? 'The old address is told about the change.' : 'Leave empty to remove it. Reset codes then need a temporary password.') : undefined) : 'Leave empty for none.'}
        >
          <input className="input" type="email" value={email} maxLength={254} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Phone (optional)" problem={onServer('phone')} hint={`${PHONE_HINT} Leave empty to remove it.`}>
          <input className="input" inputMode="tel" value={phone} maxLength={25} onChange={(e) => setPhone(e.target.value)} />
        </Field>
        <Field label="Staff no. (optional)" problem={onServer('employeeCode')} hint="Leave empty to remove it.">
          <input className="input font-mono uppercase" value={employeeCode} maxLength={30} onChange={(e) => setEmployeeCode(e.target.value)} autoComplete="off" spellCheck={false} />
        </Field>
        <Field label="Designation" htmlFor={`${fieldId}-designation`} problem={onServer('designation')} hint="The job title. It never changes what they may do.">
          <StaffListPicker
            id={`${fieldId}-designation`}
            kind="designations"
            value={designationId}
            onChange={setDesignationId}
            name={designationId === account.designation?.id ? account.designation.name : undefined}
            none="No designation"
            placeholder="Choose a designation"
          />
        </Field>
        <Field label="Contact via" htmlFor={`${fieldId}-contact`} problem={onServer('contactVia')} hint="For someone with no phone: the colleague whose phone reaches them.">
          <StaffPicker
            id={`${fieldId}-contact`}
            value={contactViaUserId}
            onChange={setContactViaUserId}
            name={contactViaUserId === account.contactVia?.id ? account.contactVia.name : undefined}
            except={account.id}
            none="Nobody"
            placeholder="Choose a colleague"
            autoFocus={focus === 'contactVia'}
          />
        </Field>
        {showLicence && (
          <>
            <Field label="Driving licence number" problem={on('licenceNo')} hint="Leave empty to remove it.">
              <input className="input font-mono uppercase" value={licenceNo} maxLength={25} onChange={(e) => setLicenceNo(e.target.value)} autoComplete="off" spellCheck={false} />
            </Field>
            <Field label="Licence good until (its last day)" hint={licenceChip(licenceExpiry)?.text} htmlFor={`${fieldId}-licence`}>
              <DateField id={`${fieldId}-licence`} value={licenceExpiry} onChange={setLicenceExpiry} clearable />
            </Field>
          </>
        )}
        {formError && (
          <div className="sm:col-span-2">
            <ErrorBox error={formError} />
          </div>
        )}
      </form>
    </Dialog>
  );
}
