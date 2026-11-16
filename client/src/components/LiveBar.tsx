// Live mode's header bar, in place of the demo persona switcher: you are the person you signed in as. A role
// switch asks the API for a token with that role's permissions; a company switch reopens the book and sends
// the new company on every call.
import { Building2, Loader2, LogOut } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ROLE_LABEL } from '../services/roles';
import { logout, me, switchRole } from '../services/live/auth';
import { useAuth } from '../store/auth';
import { COMPANY_LABEL, useBook } from '../store/book';
import { ROLE_HOME, useSession } from '../store/session';
import { toast } from '../store/toast';
import type { CompanyCode, UserRole } from '../types';
import { BrandMark, shortName } from './RoleSwitcherBar';
import { cx } from './ui';

export function LiveBar() {
  const user = useAuth((s) => s.user);
  const { role, actAs } = useSession();
  const { company, open, signOut, loading } = useBook();
  const navigate = useNavigate();
  const [switching, setSwitching] = useState<UserRole | null>(null);

  // Roles and companies can change on the server (Staff & roles): re-read them once per sign-in.
  useEffect(() => {
    void me().catch(() => undefined);
  }, []);

  // Keep the app's acting role on the token's.
  useEffect(() => {
    if (user && user.actingRole !== role) actAs(user.id, user.actingRole);
  }, [user, role, actAs]);

  if (!user) return null;

  const changeRole = async (r: UserRole) => {
    if (r === user.actingRole) return;
    setSwitching(r);
    try {
      const next = await switchRole(r);
      actAs(next.id, next.actingRole);
      navigate(ROLE_HOME[next.actingRole]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setSwitching(null);
    }
  };

  const changeCompany = async (c: CompanyCode) => {
    if (await open(c, 'demo')) {
      navigate(ROLE_HOME[role]);
      toast.info(`Now working in ${COMPANY_LABEL[c].name}.`);
    }
  };

  const leave = async () => {
    await logout();
    signOut();
  };

  return (
    <div className="sticky top-0 z-40 border-b border-white/5 bg-slate-950 text-slate-100 no-print">
      <div className="flex h-12 items-center gap-3 overflow-x-auto px-3 scrollbar-none">
        <div className="hidden shrink-0 items-center gap-2 pr-1 lg:flex">
          <BrandMark />
          <div className="leading-tight">
            <div className="text-[13px] font-semibold">Choice ERP</div>
            <div className="text-[11px] text-slate-400">Live</div>
          </div>
        </div>
        {company && (
          <label className="relative flex shrink-0 items-center gap-1.5 rounded-full bg-white/10 py-1 pl-2.5 text-xs font-semibold text-white ring-1 ring-white/15">
            <Building2 className="h-3.5 w-3.5 text-brand-300" aria-hidden />
            <select
              value={company}
              disabled={loading || user.companies.length < 2}
              onChange={(e) => void changeCompany(e.target.value as CompanyCode)}
              className="border-0 bg-transparent py-0 pl-0 pr-7 text-xs font-semibold text-white focus:ring-0 disabled:opacity-100"
              aria-label="Company"
            >
              {(user.companies.length ? user.companies : [company]).map((c) => (
                <option key={c} value={c} className="text-slate-900">
                  {COMPANY_LABEL[c].short} · {COMPANY_LABEL[c].name}
                </option>
              ))}
            </select>
          </label>
        )}
        <span className="shrink-0 text-xs font-semibold text-white">{shortName(user.fullName)}</span>
        <div className="flex shrink-0 gap-1 rounded-full bg-white/5 p-1 ring-1 ring-white/10" role="group" aria-label="Acting as">
          {user.roles.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => void changeRole(r)}
              aria-pressed={user.actingRole === r}
              disabled={!!switching}
              className={cx(
                'flex items-center gap-1 whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold transition-colors',
                user.actingRole === r ? 'bg-white text-slate-900 shadow' : 'text-slate-300 hover:bg-white/10 hover:text-white',
              )}
            >
              {switching === r && <Loader2 className="h-3 w-3 animate-spin" />}
              {ROLE_LABEL[r]}
            </button>
          ))}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2 text-xs text-slate-400">
          <span className="hidden items-center gap-1.5 rounded-full bg-sky-500/10 px-2.5 py-1 font-medium text-sky-300 ring-1 ring-sky-400/20 md:inline-flex">
            <span className="h-1.5 w-1.5 rounded-full bg-sky-400" /> Billing on the server · other desks demo
          </span>
          <button type="button" onClick={() => void leave()} className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 hover:bg-white/10 hover:text-white">
            <LogOut className="h-3.5 w-3.5" /> Sign out
          </button>
        </div>
      </div>
    </div>
  );
}
