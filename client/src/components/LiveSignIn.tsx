// Live mode: sign in with a real account, then open a company the account may work in. Replaces the demo's
// company tiles; the persona bar becomes the signed-in person and the roles they hold.
import { Building2, KeyRound, Loader2, LogIn } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { ApiError } from '../services/errors';
import { changeTemporaryPassword, login } from '../services/live/auth';
import { LIVE_METHODS } from '../services/live/liveApi';
import { COMPANY_LABEL, useBook } from '../store/book';
import { useSession } from '../store/session';
import type { CompanyCode } from '../types';
import { BrandMark } from './RoleSwitcherBar';
import { cx } from './ui';

const COMPANIES: CompanyCode[] = ['CTL', 'FS'];

const input =
  'block w-full rounded-xl border-0 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm ring-1 ring-inset ring-slate-300 placeholder:text-slate-400 focus:ring-2 focus:ring-inset focus:ring-brand-500';

const MESSAGES: Record<string, string> = {
  AUTH_INVALID_CREDENTIALS: 'The username or password is wrong.',
  NETWORK: 'Cannot reach the server. Is the dev server running with the API proxy?',
};

function messageFor(e: unknown) {
  if (e instanceof ApiError) return MESSAGES[e.code] ?? e.message;
  return e instanceof Error ? e.message : String(e);
}

export function LiveSignIn() {
  const { open, loading } = useBook();
  const actAs = useSession((s) => s.actAs);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [company, setCompany] = useState<CompanyCode>(() => useBook.getState().company ?? 'CTL');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A temporary password must be replaced before the API lets the person in.
  const [mustChange, setMustChange] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');

  const signIn = async (pw: string) => {
    const user = await login(username.trim(), pw, rememberMe);
    const allowed = user.companies.length ? user.companies : COMPANIES;
    const target = allowed.includes(company) ? company : allowed[0];
    actAs(user.id, user.actingRole);
    // The demo book stays loaded for the desks that are not on the API yet.
    await open(target, 'demo');
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mustChange) {
        if (newPassword.length < 6) throw new Error("Choose a new password of at least 6 characters.");
        if (newPassword !== confirm) throw new Error('The two new passwords differ.');
        await changeTemporaryPassword(username.trim(), password, newPassword);
        setPassword(newPassword);
        setMustChange(false);
        await signIn(newPassword);
      } else {
        await signIn(password);
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'AUTH_PASSWORD_CHANGE_REQUIRED') {
        setMustChange(true);
        setError('This is a temporary password. Choose your own to continue.');
      } else setError(messageFor(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-8 flex items-center gap-3">
          <BrandMark className="h-10 w-10 text-lg" />
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900">Choice ERP</h1>
            <p className="text-sm text-slate-500">Sign in with your staff account.</p>
          </div>
        </div>
        <form onSubmit={(e) => void submit(e)} className="card space-y-4 p-6" aria-label="Sign in">
          <label className="block">
            <span className="mb-1 block text-sm font-medium text-slate-700">Username</span>
            <input className={input} autoComplete="username" autoFocus required value={username} onChange={(e) => setUsername(e.target.value)} disabled={mustChange} />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-medium text-slate-700">{mustChange ? 'Temporary password' : 'Password'}</span>
            <input className={input} type="password" autoComplete="current-password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} disabled={mustChange} />
          </label>
          {mustChange && (
            <>
              <label className="block">
                <span className="mb-1 block text-sm font-medium text-slate-700">New password</span>
                <input className={input} type="password" autoComplete="new-password" required minLength={6} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
              </label>
              <label className="block">
                <span className="mb-1 block text-sm font-medium text-slate-700">New password again</span>
                <input className={input} type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
              </label>
            </>
          )}
          <fieldset>
            <legend className="mb-1 text-sm font-medium text-slate-700">Company</legend>
            <div className="grid grid-cols-2 gap-2">
              {COMPANIES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCompany(c)}
                  aria-pressed={company === c}
                  className={cx(
                    'flex min-h-[48px] items-center gap-2 rounded-xl px-3 text-left text-sm ring-1 ring-inset',
                    company === c ? 'bg-brand-50 font-semibold text-brand-800 ring-brand-400' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50',
                  )}
                >
                  <Building2 className="h-4 w-4 shrink-0" />
                  <span className="min-w-0 truncate">{COMPANY_LABEL[c].name}</span>
                </button>
              ))}
            </div>
          </fieldset>
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" className="rounded border-slate-300 text-brand-600 focus:ring-brand-500" checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)} />
            Keep me signed in on this device (15 days)
          </label>
          {error && <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700 ring-1 ring-inset ring-rose-200" role="alert">{error}</p>}
          <button
            type="submit"
            disabled={busy || loading}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white shadow-sm hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:opacity-60"
          >
            {busy || loading ? <Loader2 className="h-4 w-4 animate-spin" /> : mustChange ? <KeyRound className="h-4 w-4" /> : <LogIn className="h-4 w-4" />}
            {mustChange ? 'Set password and sign in' : 'Sign in'}
          </button>
        </form>
        <p className="mt-4 text-xs text-slate-500">
          Live mode: {LIVE_METHODS.length} Billing calls go to the server. Other desks still run on this browser's demo data until they move over.
        </p>
      </div>
    </main>
  );
}
