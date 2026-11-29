// Edit a person's name, e-mail, phone and driving licence (PATCH /staff/users/:id). Only what changed is sent; an empty
// phone, licence number or licence day clears it. The username cannot change. Changing the e-mail tells the old address, as the API does.
import { useMutation } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { staffApi, type Account } from '../../api/staff';
import { DateField } from '../../components/DateField';
import { Dialog } from '../../components/Dialog';
import { Button, ButtonKey, Field, ErrorBox } from '../../components/ui';
import { cleanLicenceNo, LICENCE_HELP, licenceChip, licenceNoOk } from '../../domain/licence';
import { useKeys } from '../../keyboard/useKeys';
import { toast } from '../../store/toast';
import { onFormEnter } from '../auth/fields';
import { PHONE_RULE } from './CreateStaffDialog';
import { withStaffWords } from './words';

interface Props {
  open: boolean;
  account: Account;
  onClose: () => void;
  onSaved: (a: Account) => void;
}

export function EditDetailsDialog({ open, ...props }: Props) {
  if (!open) return null;
  return <EditForm {...props} />;
}

function EditForm({ account, onClose, onSaved }: Omit<Props, 'open'>) {
  const [fullName, setFullName] = useState(account.fullName);
  const [email, setEmail] = useState(account.email);
  const [phone, setPhone] = useState(account.phone ?? '');
  const [licenceNo, setLicenceNo] = useState(account.licenceNo ?? '');
  const [licenceExpiry, setLicenceExpiry] = useState(account.licenceExpiry ?? '');
  const licenceId = useId();
  const [problem, setProblem] = useState<string | null>(null);

  const changes = {
    ...(fullName.trim() !== account.fullName ? { fullName: fullName.trim() } : {}),
    ...(email.trim().toLowerCase() !== account.email ? { email: email.trim().toLowerCase() } : {}),
    ...(phone.trim() !== (account.phone ?? '') ? { phone: phone.trim() } : {}),
    ...(cleanLicenceNo(licenceNo) !== (account.licenceNo ?? '') ? { licenceNo: cleanLicenceNo(licenceNo) } : {}),
    ...(licenceExpiry !== (account.licenceExpiry ?? '') ? { licenceExpiry } : {}),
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
    if (!fullName.trim()) return setProblem('Enter the full name.');
    if (phone.trim() && !PHONE_RULE.test(phone.trim())) return setProblem('Phone: 6 to 20 digits; spaces, + and - are fine.');
    if (!licenceNoOk(licenceNo)) return setProblem(`Driving licence number: ${LICENCE_HELP}`);
    setProblem(null);
    save.mutate();
  };
  useKeys('Edit details', [{ id: 'save', run: () => submit() }]);

  return (
    <Dialog
      open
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
      <form id="edit-details" noValidate onSubmit={submit} onKeyDown={onFormEnter} className="grid gap-4">
        <Field label="Full name">
          <input className="input" value={fullName} maxLength={100} onChange={(e) => setFullName(e.target.value)} data-autofocus />
        </Field>
        <Field label="E-mail" hint={email.trim().toLowerCase() !== account.email ? 'The old address is told about the change.' : undefined}>
          <input className="input" type="email" value={email} maxLength={254} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Phone" hint="Leave empty to remove it.">
          <input className="input" inputMode="tel" value={phone} maxLength={20} onChange={(e) => setPhone(e.target.value)} />
        </Field>
        <Field label="Driving licence number" hint="Leave empty to remove it.">
          <input className="input font-mono uppercase" value={licenceNo} maxLength={25} onChange={(e) => setLicenceNo(e.target.value)} autoComplete="off" spellCheck={false} />
        </Field>
        <Field label="Licence good until (its last day)" hint={licenceChip(licenceExpiry)?.text} htmlFor={licenceId}>
          <DateField id={licenceId} value={licenceExpiry} onChange={setLicenceExpiry} clearable />
        </Field>
        {problem && <ErrorBox>{problem}</ErrorBox>}
        {save.error && <ErrorBox error={withStaffWords(save.error)} />}
      </form>
    </Dialog>
  );
}
