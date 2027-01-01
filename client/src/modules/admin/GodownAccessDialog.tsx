// The godowns one person works in (PUT /staff/users/:id/godowns, 0.5.0). Saving signs them out everywhere: they sign in again with
// the new godowns, and every service refuses the others from that moment.
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { staffApi, type Account } from '../../api/staff';
import { ALL_GODOWNS, type HeldGodowns } from '../../auth/godown';
import { Dialog } from '../../components/Dialog';
import { Button, ButtonKey, ErrorBox } from '../../components/ui';
import { useKeys } from '../../keyboard/useKeys';
import { toast } from '../../store/toast';
import { GodownAccessFields, godownsBody, type GodownChoice } from './GodownAccessFields';
import { refreshStaff } from './staffCache';
import { withStaffWords } from './words';

const same = (a: HeldGodowns = [], b: HeldGodowns = []) => a === b || (a !== ALL_GODOWNS && b !== ALL_GODOWNS && a.length === b.length && a.every((x) => b.includes(x)));

export function GodownAccessDialog({ account, onClose, onSaved }: { account: Account; onClose: () => void; onSaved: (next: Account) => void }) {
  const queryClient = useQueryClient();
  const [choice, setChoice] = useState<GodownChoice>(account.godowns);
  const changed = account.companies.some((c) => !same(choice[c], account.godowns[c]));

  const save = useMutation({
    mutationFn: () => staffApi.setGodowns(account.id, godownsBody(choice)),
    onSuccess: ({ godowns }) => {
      onSaved({ ...account, godowns });
      refreshStaff(queryClient, { except: account.id });
      toast.success(`${account.fullName}'s godowns are saved. They sign in again to work in them.`, { key: 'staff-saved' });
      onClose();
    },
  });
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (save.isPending) return;
    if (!changed) return onClose();
    save.mutate();
  };
  useKeys('Godowns', [{ id: 'save', run: () => submit() }]);

  return (
    <Dialog
      open
      size="lg"
      title={`${account.fullName}: godowns`}
      subtitle="On the Godown desk they see and work only in these. Saving signs them out, and they sign in again."
      dirty={changed}
      dismissible={!save.isPending}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending} offline="ok">
            Cancel
          </Button>
          <Button type="submit" form="godown-access" busy={save.isPending} busyLabel="Saving…" data-primary>
            Save <ButtonKey>Ctrl+A</ButtonKey>
          </Button>
        </>
      }
    >
      <form id="godown-access" noValidate onSubmit={submit} className="grid gap-4">
        <GodownAccessFields companies={account.companies} value={choice} had={account.godowns} onChange={(company, held) => setChoice((c) => ({ ...c, [company]: held }))} />
        {save.error && <ErrorBox error={withStaffWords(save.error)} />}
      </form>
    </Dialog>
  );
}
