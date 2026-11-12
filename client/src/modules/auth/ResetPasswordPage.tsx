// The 8-digit code from the e-mail, and a new password. Each wrong code counts against the code and the address.
import { Loader2 } from 'lucide-react';
import { useCallback, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { authApi } from '../../api/auth';
import { isApiError, type ApiError } from '../../api/errors';
import { Button } from '../../components/ui';
import { AuthShell } from './AuthShell';
import { ErrorBox, onFormEnter, PASSWORD_HINT, passwordProblem, PasswordField, TextField, waitWords } from './fields';

export function ResetPasswordPage() {
  const navigate = useNavigate();
  const given = ((useLocation().state ?? {}) as { identifier?: string }).identifier ?? '';
  const [identifier, setIdentifier] = useState(given);
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const back = useCallback(() => navigate('/forgot-password'), [navigate]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const local = !identifier.trim()
      ? 'Enter your username or e-mail.'
      : !/^\d{8}$/.test(code)
        ? 'The code is the 8 digits from the e-mail.'
        : passwordProblem(newPassword, confirm) ?? (!confirm ? 'Type the new password again.' : null);
    setProblem(local);
    if (local) return;
    setBusy(true);
    setError(null);
    try {
      await authApi.resetPassword({ identifier: identifier.trim(), code, newPassword });
      navigate('/sign-in', { replace: true, state: { notice: 'Your password is reset. Sign in with the new one.', username: identifier.trim() } });
    } catch (err) {
      if (!isApiError(err)) throw err;
      setCode('');
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      title="Enter the code"
      intro="Type the 8-digit code from the e-mail, then choose a new password."
      onEscape={back}
      footer={<Link to="/forgot-password" className="font-medium text-brand-700 hover:underline">Send a new code</Link>}
    >
      <form onSubmit={submit} onKeyDown={onFormEnter} noValidate className="space-y-4">
        <TextField label="Username or e-mail" value={identifier} onChange={setIdentifier} autoComplete="username" autoFocus={!given} maxLength={254} />
        <TextField label="Code" value={code} onChange={(v) => setCode(v.replace(/\D/g, '').slice(0, 8))} inputMode="numeric" autoComplete="one-time-code" autoFocus={!!given} maxLength={8} />
        <PasswordField label="New password" value={newPassword} onChange={setNewPassword} autoComplete="new-password" hint={PASSWORD_HINT} />
        <PasswordField label="New password again" value={confirm} onChange={setConfirm} autoComplete="new-password" />
        {problem && <ErrorBox>{problem}</ErrorBox>}
        {error && (error.status === 429 ? <ErrorBox error={error}>Too many tries. Try again in {waitWords(error.retryAfterSeconds)}.</ErrorBox> : <ErrorBox error={error} />)}
        <Button type="submit" size="lg" className="w-full" disabled={busy} offline="ok">
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          Set new password
        </Button>
      </form>
    </AuthShell>
  );
}
