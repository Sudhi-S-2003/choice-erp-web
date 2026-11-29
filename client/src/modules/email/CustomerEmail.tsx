// A customer's e-mail address, edited from the customer's ledger and the outbox's "Customers without e-mail" (PUT
// /customers/:id/email, customer:manage). Blank clears it; every change is in the activity log. The outbox reads the
// address fresh, so the next e-mail (or a skipped one queued again) goes to it. Enter saves, as in every one-line form.
import { AtSign, PencilLine } from 'lucide-react';
import { useState } from 'react';
import { Button, Modal } from '../../components/ui';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useAction } from '../../hooks/useApi';
import { useEmailActions } from '../../hooks/useEmailActions';
import { toast } from '../../store/toast';

export function CustomerEmailButton({ customerId, name, email }: { customerId: string; name: string; email: string | null }) {
  const actor = useActor();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(email ?? '');
  const actions = useEmailActions();
  const save = useAction(() => actions.updateCustomerEmail(customerId, value));
  // The button and Enter save the same way, with the same message
  const submit = () =>
    save.mutate(undefined, {
      onSuccess: (c) => {
        toast.success(c.email ? `${name}: e-mail set to ${c.email}.` : `${name}: e-mail removed.`);
        setOpen(false);
      },
    });
  // Whoever holds a role that manages customers, unless they are acting as the MD, who only views.
  if (!actor.heldCan(DESK_ACCESS.customerManage) || !actor.can(DESK_ACCESS.notTheMd)) return null;
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        offline="pause"
        onClick={() => {
          setValue(email ?? '');
          setOpen(true);
        }}
      >
        {email ? <PencilLine className="h-3.5 w-3.5" /> : <AtSign className="h-3.5 w-3.5" />} {email ? 'Change e-mail' : 'Add e-mail'}
        <span className="sr-only"> for {name}</span>
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        size="sm"
        title={`${name}: e-mail address`}
        subtitle="Invoice copies, receipts, reminders and statements go here. Leave it blank to remove it."
        footer={
          <>
            <Button variant="secondary" offline="ok" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button busy={save.isPending} onClick={submit}>
              Save
            </Button>
          </>
        }
      >
        <label className="block">
          <span className="label">E-mail address</span>
          <input
            type="email"
            className="input"
            value={value}
            autoFocus
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && !save.isPending && submit()}
            placeholder="accounts@customer.example"
          />
        </label>
      </Modal>
    </>
  );
}
