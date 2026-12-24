// Change your own password (POST /auth/change-password). It ends every session, this one too, so the dialog says so before anything
// is typed, and the new password is asked for twice: a slip would lock the person out until a supervisor resets it. The rules
// tick as they are met; the server also refuses common passwords and the person's own name, and its words are shown as they come.
import { Check, Circle } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { isApiError, type ApiError } from '../../api/errors';
import { accountApi } from '../../api/staff';
import { useSession } from '../../auth/session';
import { Dialog } from '../../components/Dialog';
import { Button, ButtonKey, ErrorBox, Notice, cx } from '../../components/ui';
import { useAction } from '../../hooks/useAction';
import { useKeys } from '../../keyboard/useKeys';
import { toast } from '../../store/toast';
import { staffWords, withStaffWords } from '../admin/words';
import { PasswordField, passwordProblem } from '../auth/fields';

/** The rules this screen can check itself, each met or not yet. */
export const passwordRules = (next: string, again: string) => [
  { text: 'At least 10 characters', met: next.length >= 10 },
  { text: 'Typed the same twice', met: next.length > 0 && next === again },
];

export function PasswordDialog({ username, onClose }: { username: string; onClose: () => void }) {
  const form = useId();
  const forgetEnded = useSession((s) => s.forgetEnded);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  const { run, busy } = useAction(async () => {
    setError(null);
    const p = !current ? 'Enter your current password.' : (passwordProblem(next, again) ?? (next !== again ? "The two new passwords don't match." : null));
    setProblem(p);
    if (p) return;
    try {
      await accountApi.changePassword(current, next);
    } catch (e) {
      if (isApiError(e)) {
        setError(withStaffWords(e));
        if (e.code === 'AUTH_TOO_MANY_ATTEMPTS') setProblem(staffWords(e));
      } else toast.error(e);
      return;
    }
    // Every session ended on the server, this one too: forget it here and sign in with the new password
    toast.success('Password changed. Sign in with the new one.');
    forgetEnded();
  });
  useKeys('Change password', [{ id: 'save', run: () => void run() }]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run();
  };

  return (
    <Dialog
      open
      size="sm"
      title="Change password"
      dirty={!!(current || next || again)}
      dismissible={!busy}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form={form} busy={busy} busyLabel="Changing…">
            Change password <ButtonKey>Ctrl+A</ButtonKey>
          </Button>
        </>
      }
    >
      <form id={form} onSubmit={submit} noValidate className="grid gap-4">
        <Notice>This signs you out everywhere, this device too. You then sign in with the new password.</Notice>
        {/* Not shown: a password manager needs the username to know whose password it is saving */}
        <input type="text" name="username" autoComplete="username" value={username} readOnly hidden />
        <PasswordField label="Current password" value={current} onChange={setCurrent} autoComplete="current-password" autoFocus />
        <PasswordField label="New password" value={next} onChange={setNext} autoComplete="new-password" hint="Not a common password, and not your name or username." />
        <PasswordField label="New password again" value={again} onChange={setAgain} autoComplete="new-password" />
        <ul className="space-y-1.5 text-xs" aria-label="What the new password needs">
          {passwordRules(next, again).map((r) => (
            <li key={r.text} className={cx('flex items-center gap-2', r.met ? 'font-medium text-emerald-700' : 'text-slate-600')}>
              {r.met ? <Check className="h-4 w-4" aria-hidden="true" /> : <Circle className="h-4 w-4 text-slate-300" aria-hidden="true" />}
              {r.text}
              <span className="sr-only">{r.met ? ': done' : ': not yet'}</span>
            </li>
          ))}
        </ul>
        {(problem || error) && <ErrorBox error={problem ? null : error}>{problem ?? undefined}</ErrorBox>}
      </form>
    </Dialog>
  );
}
