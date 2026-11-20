// Add a person (POST /staff/users). Roles and books are limited to what the supervisor may give: a role holding access the
// supervisor lacks is shown but cannot be ticked, with the reason, and only the supervisor's own books are offered (the API
// refuses anything else with CANNOT_GRANT anyway). The temporary password is shown once, here, and kept nowhere.
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import type { ApiError } from '../../api/errors';
import { staffApi, type Created, type Role } from '../../api/staff';
import { useSession } from '../../auth/session';
import { Dialog } from '../../components/Dialog';
import { Button, ErrorBox, Select } from '../../components/ui';
import { useKeys } from '../../keyboard/useKeys';
import { companyName } from '../../real/companies';
import { onFormEnter } from '../auth/fields';
import { refreshStaff } from './staffCache';
import { TemporaryPasswordDialog } from './TemporaryPasswordDialog';
import { withStaffWords } from './words';

export const USERNAME_RULE = /^[a-z0-9][a-z0-9._-]{2,49}$/;
export const PHONE_RULE = /^[0-9+\- ]{6,20}$/;
const EMAIL_RULE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Whether the signed-in person may give this role: they hold everything it holds (or hold `*`). */
export function canGive(role: Pick<Role, 'permissions'>, held: ReadonlySet<string>): boolean {
  if (held.has('*') || held.has('*.*')) return true;
  return role.permissions.every((p) => held.has(p));
}

interface Props {
  open: boolean;
  onClose: () => void;
  roles: readonly Role[];
  onCreated: (id: string) => void;
}

export function CreateStaffDialog({ open, ...props }: Props) {
  if (!open) return null;
  return <CreateForm {...props} />;
}

function CreateForm({ onClose, roles, onCreated }: Omit<Props, 'open'>) {
  const held = useSession((s) => s.permissions);
  const myBooks = useSession((s) => s.me?.companies);
  const activeCompany = useSession((s) => s.activeCompany);
  const queryClient = useQueryClient();

  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const [primary, setPrimary] = useState('');
  const [books, setBooks] = useState<string[]>(activeCompany ? [activeCompany] : []);
  const [sendInvite, setSendInvite] = useState(false);
  const [tried, setTried] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);
  const fieldId = useId();

  const givable = useMemo(() => new Set(roles.filter((r) => canGive(r, held)).map((r) => r.code)), [roles, held]);
  const dirty = !!(fullName || username || email || phone || chosen.length);

  const problems = useMemo(() => {
    const p: Record<string, string> = {};
    if (!fullName.trim()) p.fullName = 'Enter the full name.';
    if (!USERNAME_RULE.test(username.trim().toLowerCase())) p.username = '3 to 50 letters, digits, dots, dashes or underscores, starting with a letter or digit.';
    if (!EMAIL_RULE.test(email.trim())) p.email = 'Enter a valid e-mail address.';
    if (phone.trim() && !PHONE_RULE.test(phone.trim())) p.phone = '6 to 20 digits; spaces, + and - are fine.';
    if (!chosen.length) p.roles = 'Choose at least one role.';
    if (!books.length) p.books = 'Choose at least one book.';
    return p;
  }, [fullName, username, email, phone, chosen, books]);

  // The answer carries the temporary password: the mutation keeps no copy once it is done with (gcTime 0, reset on close)
  const create = useMutation({
    gcTime: 0,
    mutationFn: () =>
      staffApi.create({
        fullName: fullName.trim(),
        username: username.trim().toLowerCase(),
        email: email.trim().toLowerCase(),
        phone: phone.trim() || undefined,
        roles: chosen,
        primaryRole: primary && chosen.includes(primary) ? primary : chosen[0],
        companies: books,
        sendInvite: sendInvite || undefined,
      }),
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

  const toggleRole = (code: string) => {
    setChosen((list) => (list.includes(code) ? list.filter((c) => c !== code) : [...list, code]));
  };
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

  const show = (field: string) => (tried ? problems[field] : undefined);
  const error = create.error ? withStaffWords(create.error as ApiError) : null;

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
            Add person <kbd className="kbd ml-1 bg-white/15 text-white ring-white/30">Ctrl+A</kbd>
          </Button>
        </>
      }
    >
      <form id="create-staff" noValidate onSubmit={submit} onKeyDown={onFormEnter} className="grid gap-4 sm:grid-cols-2">
        <Field label="Full name" problem={show('fullName')}>
          <input className="input" value={fullName} maxLength={100} onChange={(e) => setFullName(e.target.value)} data-autofocus autoComplete="off" />
        </Field>
        <Field label="Username" problem={show('username')} hint="They sign in with this. It can't be changed later.">
          <input className="input font-mono" value={username} maxLength={50} onChange={(e) => setUsername(e.target.value.toLowerCase())} autoComplete="off" spellCheck={false} />
        </Field>
        <Field label="E-mail" problem={show('email')}>
          <input className="input" type="email" value={email} maxLength={254} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
        </Field>
        <Field label="Phone (optional)" problem={show('phone')}>
          <input className="input" inputMode="tel" value={phone} maxLength={20} onChange={(e) => setPhone(e.target.value)} autoComplete="off" />
        </Field>

        <fieldset className="sm:col-span-2">
          <legend className="label">Roles</legend>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {roles.map((r) => {
              const ok = givable.has(r.code);
              return (
                <label key={r.id} className={`flex items-start gap-2 rounded-lg px-2 py-1.5 text-sm ${ok ? 'hover:bg-slate-50' : 'text-slate-500'}`}>
                  <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600" checked={chosen.includes(r.code)} disabled={!ok} onChange={() => toggleRole(r.code)} />
                  <span>
                    {r.name}
                    {!ok && <span className="block text-xs">Holds access you don't have</span>}
                  </span>
                </label>
              );
            })}
          </div>
          {show('roles') && <p className="mt-1 text-xs text-rose-700">{show('roles')}</p>}
        </fieldset>

        {chosen.length > 1 && (
          <Field label="Main role" hint="The role they act as when they sign in. They can switch to the others." htmlFor={`${fieldId}-main-role`}>
            <Select
              id={`${fieldId}-main-role`}
              value={primary && chosen.includes(primary) ? primary : chosen[0]}
              onChange={setPrimary}
              options={chosen.map((code) => ({ value: code, label: roles.find((r) => r.code === code)?.name ?? code }))}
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

        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600" checked={sendInvite} onChange={(e) => setSendInvite(e.target.checked)} />
          <span>
            E-mail them a code to set their own password, instead of a temporary password
            <span className="block text-xs text-slate-500">The code works for 72 hours. If the e-mail can't be sent, the account is still created.</span>
          </span>
        </label>

        {error && (
          <div className="sm:col-span-2">
            <ErrorBox error={error} />
          </div>
        )}
      </form>
    </Dialog>
  );
}

/**
 * A field with its label and its message. `htmlFor` (the field's id): the label sits beside the field instead of round it,
 * for a list (Select), so a click in the open list never reaches the field again.
 */
export function Field({ label, hint, problem, children, htmlFor }: { label: string; hint?: string; problem?: string; children: ReactNode; htmlFor?: string }) {
  const note = problem ? <span className="mt-1 block text-xs text-rose-700">{problem}</span> : hint ? <span className="mt-1 block text-xs text-slate-500">{hint}</span> : null;
  if (htmlFor)
    return (
      <div className="block">
        <label htmlFor={htmlFor} className="label">
          {label}
        </label>
        {children}
        {note}
      </div>
    );
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {note}
    </label>
  );
}
