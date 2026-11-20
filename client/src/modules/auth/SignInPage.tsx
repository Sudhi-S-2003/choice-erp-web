import { Loader2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { isApiError, type ApiError } from '../../api/errors';
import { returnPathIn, withReturnTo } from '../../auth/returnTo';
import { useSession } from '../../auth/session';
import { Button } from '../../components/ui';
import { focusMainWhenReady } from '../../components/focusMain';
import { AuthShell, handOver } from './AuthShell';
import { Checkbox, ErrorBox, Notice, onFormEnter, PasswordField, TextField, waitWords } from './fields';

export interface AuthLocationState {
  /** A line to show at the top: "Your password is set…". */
  notice?: string;
  username?: string;
}

export function SignInPage() {
  const signIn = useSession((s) => s.signIn);
  const endReason = useSession((s) => s.endReason);
  const navigate = useNavigate();
  const location = useLocation();
  const state = (location.state ?? {}) as AuthLocationState;
  // The page asked for before signing in (?redirect-to=, checked), carried through the first-login password step too
  const back = returnPathIn(location.search);

  const [username, setUsername] = useState(state.username ?? '');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [missing, setMissing] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!username.trim() || !password) {
      setMissing(!username.trim() ? 'Enter your username or e-mail.' : 'Enter your password.');
      return;
    }
    setBusy(true);
    setError(null);
    setMissing(null);
    try {
      await signIn({ username, password, rememberMe });
      // Signed in, the app leaves this page by itself (real/RealApp.tsx): to the page asked for (?redirect-to=) if the
      // person may open it, else their home desk (the first their permissions open, rule.md section 1). The address
      // carries a page only when one was opened without a session or the session ran out on it; never after someone
      // signed out on purpose, so the next person does not inherit their page. Focus goes to the desk's content once it
      // is there (for a person in both books, the book choice does it after they pick).
      focusMainWhenReady();
    } catch (err) {
      if (!isApiError(err)) throw err;
      if (err.code === 'AUTH_PASSWORD_CHANGE_REQUIRED') {
        handOver({ username: username.trim(), temporaryPassword: password, rememberMe });
        navigate(withReturnTo('/set-password', back));
        return;
      }
      setPassword('');
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const tooMany = error?.status === 429;

  return (
    <AuthShell title="Sign in" footer={<Link to="/forgot-password" className="font-medium text-brand-700 hover:underline">Forgot your password?</Link>}>
      <form onSubmit={submit} onKeyDown={onFormEnter} noValidate className="space-y-4">
        {state.notice ? (
          <Notice tone="success">{state.notice}</Notice>
        ) : endReason === 'ended' ? (
          <Notice>Your session has ended. Sign in again to carry on.</Notice>
        ) : endReason === 'signed-out' ? (
          <Notice>You have signed out.</Notice>
        ) : null}
        <TextField label="Username or e-mail" value={username} onChange={setUsername} autoComplete="username" autoFocus={!state.username} maxLength={254} invalid={missing?.startsWith('Enter your username') } />
        <PasswordField label="Password" value={password} onChange={setPassword} autoFocus={!!state.username} invalid={missing === 'Enter your password.'} />
        <Checkbox label="Keep me signed in on this computer" hint="For up to 15 days. Leave this off on a shared computer." checked={rememberMe} onChange={setRememberMe} />
        {missing && <ErrorBox>{missing}</ErrorBox>}
        {error && (tooMany ? <ErrorBox error={error}>Too many tries. Try again in {waitWords(error.retryAfterSeconds)}.</ErrorBox> : <ErrorBox error={error} />)}
        <Button type="submit" size="lg" className="w-full" disabled={busy} offline="ok">
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          Sign in
        </Button>
      </form>
    </AuthShell>
  );
}
