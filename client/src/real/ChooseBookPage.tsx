// For a person who works in both books and has not chosen one on this computer yet.
import { Building2 } from 'lucide-react';
import { useSession } from '../auth/session';
import { okToSignOutWithUnsynced } from '../store/outbox';
import { focusMainWhenReady } from '../components/focusMain';
import { AuthShell } from '../modules/auth/AuthShell';
import { COMPANIES } from './companies';

export function ChooseBookPage() {
  const me = useSession((s) => s.me);
  const setCompany = useSession((s) => s.setCompany);
  const signOut = useSession((s) => s.signOut);
  if (!me) return null;
  return (
    <AuthShell
      title="Choose a book"
      intro="You work in both companies. You can switch from the top bar at any time."
      footer={
        <button type="button" onClick={() => void okToSignOutWithUnsynced().then((ok) => (ok ? signOut() : undefined))} className="font-medium text-brand-700 hover:underline">
          Sign out
        </button>
      }
    >
      <div className="space-y-3">
        {me.companies.map((code, i) => (
          <button
            key={code}
            type="button"
            autoFocus={i === 0}
            onClick={() => {
              focusMainWhenReady();
              setCompany(code);
            }}
            className="card tint-order flex w-full items-center gap-3 p-4 text-left hover:border-order-200 hover:bg-order-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-brand-700 ring-1 ring-inset ring-order-200">
              <Building2 className="h-5 w-5" />
            </span>
            <span className="min-w-0">
              <span className="block font-semibold text-slate-900">{COMPANIES[code]?.name ?? code}</span>
              <span className="block font-mono text-xs text-slate-500">{code}</span>
            </span>
          </button>
        ))}
      </div>
    </AuthShell>
  );
}
