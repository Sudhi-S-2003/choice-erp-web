// Forgot password: an 8-digit code goes to the e-mail address on the account. The answer is the same whether or not the name
// matches anyone, so the screen never says which.
import { Loader2 } from 'lucide-react';
import { useCallback, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { authApi } from '../../api/auth';
import { isApiError, type ApiError } from '../../api/errors';
import { Button } from '../../components/ui';
import { AuthShell } from './AuthShell';
import { ErrorBox, Notice, TextField, waitWords } from './fields';

const SENT = 'If this matches an active account, a code is on its way to the e-mail address on that account. It is valid for 15 minutes.';

export function ForgotPasswordPage() {
  const navigate = useNavigate();
  const [identifier, setIdentifier] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [missing, setMissing] = useState(false);
  const back = useCallback(() => navigate('/sign-in'), [navigate]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!identifier.trim()) {
      setMissing(true);
      return;
    }
    setBusy(true);
    setError(null);
    setMissing(false);
    try {
      const answer = await authApi.forgotPassword(identifier.trim());
      setSent(answer.message ?? SENT);
    } catch (err) {
      if (!isApiError(err)) throw err;
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const toCode = () => navigate('/reset-password', { state: { identifier: identifier.trim() } });

  return (
    <AuthShell
      title="Reset your password"
      intro={sent ? undefined : 'Enter your username or e-mail. If it matches an account, an 8-digit code goes to the e-mail address on that account.'}
      onEscape={back}
      footer={<Link to="/sign-in" className="font-medium text-brand-700 hover:underline">Back to sign in</Link>}
    >
      {sent ? (
        <div className="space-y-4">
          <Notice tone="success">{sent}</Notice>
          <Button size="lg" className="w-full" onClick={toCode} autoFocus offline="ok">
            I have the code
          </Button>
          <p className="text-xs text-slate-500">No e-mail? Check the spam folder, wait a minute, or ask your supervisor for a temporary password instead.</p>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="space-y-4">
          <TextField label="Username or e-mail" value={identifier} onChange={setIdentifier} autoComplete="username" autoFocus maxLength={254} invalid={missing} />
          {missing && <ErrorBox>Enter your username or e-mail.</ErrorBox>}
          {error && (error.status === 429 ? <ErrorBox error={error}>Too many requests. Try again in {waitWords(error.retryAfterSeconds)}.</ErrorBox> : <ErrorBox error={error} />)}
          <Button type="submit" size="lg" className="w-full" disabled={busy} offline="ok">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            Send code
          </Button>
          {/* 44 px to a finger (13 Dec 2026, UI audit: 20 px on a phone) */}
          <button type="button" onClick={toCode} className="w-full text-center text-sm font-medium text-brand-700 hover:underline [@media(pointer:coarse)]:min-h-[44px]">
            I already have a code
          </button>
        </form>
      )}
    </AuthShell>
  );
}
