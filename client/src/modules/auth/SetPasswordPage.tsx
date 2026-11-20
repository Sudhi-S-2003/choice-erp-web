// First sign-in, or after a supervisor's reset: the person proves the temporary password and chooses their own, then is
// signed in with it. POST /auth/change-temporary-password issues nothing itself, so the sign-in follows.
import { Loader2 } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { authApi } from '../../api/auth';
import { isApiError, type ApiError } from '../../api/errors';
import { returnPathIn, withReturnTo } from '../../auth/returnTo';
import { useSession } from '../../auth/session';
import { Button } from '../../components/ui';
import { AuthShell, clearHandoff, peekHandoff } from './AuthShell';
import { ErrorBox, onFormEnter, PASSWORD_HINT, passwordProblem, PasswordField, TextField, waitWords } from './fields';

export function SetPasswordPage() {
  const navigate = useNavigate();
  const signIn = useSession((s) => s.signIn);
  // The temporary password typed on the sign-in screen, if that is how the person got here; forgotten once read
  const [given] = useState(peekHandoff);
  useEffect(clearHandoff, []);
  const [username, setUsername] = useState(given?.username ?? '');
  const [temporaryPassword, setTemporaryPassword] = useState(given?.temporaryPassword ?? '');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // The page asked for before signing in (?redirect-to=, checked) stays with the person through this step
  const returnTo = returnPathIn(useLocation().search);
  const back = useCallback(() => navigate(withReturnTo('/sign-in', returnTo)), [navigate, returnTo]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const local = !username.trim() ? 'Enter your username or e-mail.' : !temporaryPassword ? 'Enter the temporary password your supervisor gave you.' : passwordProblem(newPassword, confirm) ?? (!confirm ? 'Type the new password again.' : null);
    setProblem(local);
    if (local) return;
    setBusy(true);
    setError(null);
    try {
      await authApi.changeTemporaryPassword({ username: username.trim(), temporaryPassword, newPassword });
      try {
        await signIn({ username, password: newPassword, rememberMe: given?.rememberMe ?? false });
        // Signed in, the app leaves this page by itself (real/RealApp.tsx): to the page asked for if the person may open
        // it, else their own desk, as sign-in gives them, not the overview
      } catch {
        navigate(withReturnTo('/sign-in', returnTo), { replace: true, state: { notice: 'Your password is set. Sign in with it.', username: username.trim() } });
      }
    } catch (err) {
      if (!isApiError(err)) throw err;
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      title="Set your own password"
      intro="Your supervisor gave you a temporary password. Choose your own to finish signing in."
      onEscape={back}
      footer={<Link to={withReturnTo('/sign-in', returnTo)} className="font-medium text-brand-700 hover:underline">Back to sign in</Link>}
    >
      <form onSubmit={submit} onKeyDown={onFormEnter} noValidate className="space-y-4">
        <TextField label="Username or e-mail" value={username} onChange={setUsername} autoComplete="username" autoFocus={!given} maxLength={254} />
        <PasswordField label="Temporary password" value={temporaryPassword} onChange={setTemporaryPassword} autoComplete="current-password" />
        <PasswordField label="New password" value={newPassword} onChange={setNewPassword} autoComplete="new-password" autoFocus={!!given} hint={PASSWORD_HINT} />
        <PasswordField label="New password again" value={confirm} onChange={setConfirm} autoComplete="new-password" />
        {problem && <ErrorBox>{problem}</ErrorBox>}
        {error &&
          (error.status === 429 ? (
            <ErrorBox error={error}>Too many tries. Try again in {waitWords(error.retryAfterSeconds)}.</ErrorBox>
          ) : error.code === 'AUTH_PASSWORD_CHANGE_NOT_REQUIRED' ? (
            <ErrorBox error={error}>
              This password is already your own.{' '}
              <Link to={withReturnTo('/sign-in', returnTo)} className="font-medium underline">
                Sign in
              </Link>{' '}
              with it instead.
            </ErrorBox>
          ) : (
            <ErrorBox error={error} />
          ))}
        <Button type="submit" size="lg" className="w-full" disabled={busy} offline="ok">
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          Set password and sign in
        </Button>
      </form>
    </AuthShell>
  );
}
