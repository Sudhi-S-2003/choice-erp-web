// A role's name (PUT /admin/roles/:id/name, 0.1.0 M5): the label only, with a reason. The code, the permissions and who
// holds the role stay, so nobody is signed out.
import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { rolesApi, type Role } from '../../api/staff';
import { Dialog } from '../../components/Dialog';
import { Button, ButtonKey, Field, ErrorBox } from '../../components/ui';
import { useKeys } from '../../keyboard/useKeys';
import { toast } from '../../store/toast';
import { onFormEnter } from '../auth/fields';
import { withStaffWords } from './words';

export function RoleNameDialog({ role, onClose, onSaved }: { role: Pick<Role, 'id' | 'name'>; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(role.name);
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const clean = name.trim().replace(/\s+/g, ' ');
  const dirty = clean !== role.name || !!reason.trim();
  const save = useMutation({
    mutationFn: () => rolesApi.rename(role.id, clean, reason.trim()),
    onSuccess: (r) => {
      toast.success(`The role is now called ${r.name}.`, { key: 'role-saved' });
      onSaved();
      onClose();
    },
  });
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (save.isPending) return;
    if (!clean) return setProblem('Give the role a name.');
    if (clean === role.name) return setProblem('Type the new name.');
    if (reason.trim().length < 3) return setProblem('Give a reason of at least 3 letters.');
    setProblem(null);
    save.mutate();
  };
  useKeys('Rename role', [{ id: 'save', run: () => submit() }]);
  return (
    <Dialog
      open
      title={`Rename ${role.name}`}
      subtitle="Only the name changes. What was recorded under the old name keeps it."
      dirty={dirty}
      dismissible={!save.isPending}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending} offline="ok">
            Cancel
          </Button>
          <Button type="submit" form="role-name" busy={save.isPending} busyLabel="Saving…" data-primary>
            Rename <ButtonKey>Ctrl+A</ButtonKey>
          </Button>
        </>
      }
    >
      <form id="role-name" noValidate onSubmit={submit} onKeyDown={onFormEnter} className="grid gap-4">
        <Field label="Name">
          <input className="input" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} data-autofocus autoComplete="off" />
        </Field>
        <Field label="Reason, for the record">
          <input className="input" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} autoComplete="off" />
        </Field>
        {problem && <ErrorBox>{problem}</ErrorBox>}
        {save.error && <ErrorBox error={withStaffWords(save.error)} />}
      </form>
    </Dialog>
  );
}
