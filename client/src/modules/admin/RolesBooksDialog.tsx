// A person's roles, main role and books (PUT /staff/users/:id/roles and /companies; only what changed is sent). A role
// holding access the supervisor lacks can be kept if the person has it, but not newly given (the API checks only roles
// being added). The person's open sessions pick up the change at their next renewal, without signing in again.
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useMemo, useState, type FormEvent } from 'react';
import { staffApi, type Account, type Role } from '../../api/staff';
import { useSession } from '../../auth/session';
import { Dialog } from '../../components/Dialog';
import { Button, ErrorBox, Select } from '../../components/ui';
import { useKeys } from '../../keyboard/useKeys';
import { companyName } from '../../real/companies';
import { toast } from '../../store/toast';
import { canGive, Field } from './CreateStaffDialog';
import { refreshStaff } from './staffCache';
import { withStaffWords } from './words';

interface Props {
  open: boolean;
  account: Account;
  roles: readonly Role[];
  /** The roles part shows only for someone who may change roles and read the role list; the books part for books. */
  editRoles?: boolean;
  editBooks?: boolean;
  onClose: () => void;
  onSaved: () => void;
}

export function RolesBooksDialog({ open, ...props }: Props) {
  if (!open) return null;
  return <RolesBooksForm {...props} />;
}

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));

function RolesBooksForm({ account, roles, editRoles = true, editBooks = true, onClose, onSaved }: Omit<Props, 'open'>) {
  const held = useSession((s) => s.permissions);
  const myBooks = useSession((s) => s.me?.companies);
  const queryClient = useQueryClient();
  const startRoles = useMemo(() => account.roles.map((r) => r.code), [account]);
  const [chosen, setChosen] = useState<string[]>(startRoles);
  const [primary, setPrimary] = useState(account.role.code);
  const [books, setBooks] = useState<string[]>(account.companies);
  const [problem, setProblem] = useState<string | null>(null);
  const fieldId = useId();

  const givable = useMemo(() => new Set(roles.filter((r) => canGive(r, held)).map((r) => r.code)), [roles, held]);
  const mainRole = chosen.includes(primary) ? primary : chosen[0];
  const rolesChanged = !same(chosen, startRoles) || mainRole !== account.role.code;
  const booksChanged = !same(books, account.companies);
  const bookChoices = useMemo(() => [...new Set([...(myBooks ?? []), ...account.companies])], [myBooks, account.companies]);

  const save = useMutation({
    mutationFn: async () => {
      if (rolesChanged) await staffApi.setRoles(account.id, chosen, mainRole);
      if (booksChanged) await staffApi.setCompanies(account.id, books);
    },
    // Even when the second call fails, the first may have saved: the lists are asked again either way
    onSettled: () => refreshStaff(queryClient, { roles: rolesChanged, except: account.id }),
    onSuccess: () => {
      toast.success(`${account.fullName}'s access is saved. Their open sessions pick it up at the next renewal.`, { key: 'staff-saved' });
      onSaved();
      onClose();
    },
  });

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (save.isPending) return;
    if (!rolesChanged && !booksChanged) return onClose();
    if (!chosen.length) return setProblem('Choose at least one role.');
    if (!books.length) return setProblem('Choose at least one book.');
    setProblem(null);
    save.mutate();
  };
  useKeys('Roles and books', [{ id: 'save', run: () => submit() }]);

  return (
    <Dialog
      open
      size="lg"
      title={`${account.fullName}: ${editRoles && editBooks ? 'roles and books' : editRoles ? 'roles' : 'books'}`}
      dirty={rolesChanged || booksChanged}
      dismissible={!save.isPending}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending} offline="ok">
            Cancel
          </Button>
          <Button type="submit" form="roles-books" busy={save.isPending} busyLabel="Saving…" data-primary>
            Save <kbd className="kbd ml-1 bg-white/15 text-white ring-white/30">Ctrl+A</kbd>
          </Button>
        </>
      }
    >
      <form id="roles-books" noValidate onSubmit={submit} className="grid gap-5">
        {editRoles && (
          <fieldset>
            <legend className="label">Roles</legend>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {roles.map((r, i) => {
                const has = startRoles.includes(r.code);
                const ok = givable.has(r.code) || has;
                return (
                  <label key={r.id} className={`flex items-start gap-2 rounded-lg px-2 py-1.5 text-sm ${ok ? 'hover:bg-slate-50' : 'text-slate-400'}`}>
                    <input
                      type="checkbox"
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600"
                      checked={chosen.includes(r.code)}
                      disabled={!ok}
                      data-autofocus={i === 0 ? true : undefined}
                      onChange={() => setChosen((list) => (list.includes(r.code) ? list.filter((c) => c !== r.code) : [...list, r.code]))}
                    />
                    <span>
                      {r.name}
                      {!ok && <span className="block text-xs">Holds access you don't have</span>}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        )}

        {editRoles && chosen.length > 1 && (
          <Field label="Main role" hint="The role they act as when they sign in." htmlFor={`${fieldId}-main-role`}>
            <Select id={`${fieldId}-main-role`} value={mainRole} onChange={setPrimary} options={chosen.map((code) => ({ value: code, label: roles.find((r) => r.code === code)?.name ?? code }))} />
          </Field>
        )}

        {editBooks && (
          <fieldset>
            <legend className="label">Books</legend>
            <div className="flex gap-4">
              {bookChoices.map((code) => {
                const mine = myBooks?.includes(code) ?? false;
                return (
                  <label key={code} className={`flex flex-wrap items-center gap-2 text-sm ${mine ? '' : 'text-slate-500'}`}>
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-slate-300 text-brand-600"
                      checked={books.includes(code)}
                      disabled={!mine && !account.companies.includes(code)}
                      onChange={() => setBooks((list) => (list.includes(code) ? list.filter((c) => c !== code) : [...list, code]))}
                    />
                    {companyName(code)} <span className="font-mono text-xs text-slate-500">{code}</span>
                    {/* Said on screen, not only on hover: touch and keyboard users see why it cannot be ticked */}
                    {!mine && <span className="text-xs text-slate-500">· you don't work in this book</span>}
                  </label>
                );
              })}
            </div>
          </fieldset>
        )}

        {problem && <ErrorBox>{problem}</ErrorBox>}
        {save.error && <ErrorBox error={withStaffWords(save.error)} />}
      </form>
    </Dialog>
  );
}
