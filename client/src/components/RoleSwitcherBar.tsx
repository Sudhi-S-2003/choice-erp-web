// Floating demo persona switcher (frontend-ui-spec.md §2). Persona names come from the seeded users.
// C2: each desk button acts as a person; the select beside it picks who (anyone holding that role),
// and someone with several roles (Biju: Godown + Security) gets an "acting as" switch.
// A demo-only tool: it picks personas by role, which is its job. What a persona may then open or do comes from the
// permissions of the role they act as, never from here.
import { Building2, RotateCcw, ShieldAlert } from 'lucide-react';
import { useCallback, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useGodownCounts, useInspectionQueue, useLoadingTrips, useOrders, usePickingQueue, usePurchaseOrders, useStockTake, useSupplierBills, useUsers } from '../hooks/useApi';
import { loadRealBook } from '../data/realBook';
import { resetDb } from '../services/db';
import { ROLE_LABEL, holds } from '../services/roles';
import { useDraftOrder } from '../store/draftOrder';
import { COMPANY_LABEL, canUseReal, useBook } from '../store/book';
import { DESK_DEFAULT, DESK_PERSONA, ROLE_HOME, useSession, type DeskKey } from '../store/session';
import { confirm } from '../store/confirm';
import { toast } from '../store/toast';
import type { CompanyCode, DataMode, UserRole } from '../types';
import { BrandMark } from './BrandMark';
import { cx } from './ui';

const PERSONAS: { role: UserRole; emoji: string; desk: string }[] = [
  { role: 'BILLING', emoji: '👩‍💼', desk: 'Billing' },
  { role: 'PURCHASE', emoji: '🧾', desk: 'Purchase' },
  { role: 'INVENTORY', emoji: '📦', desk: 'Godown' },
  { role: 'SECURITY', emoji: '🔐', desk: 'Security' },
  { role: 'DRIVER', emoji: '🚚', desk: 'Driver' },
  { role: 'ADMIN', emoji: '🛡️', desk: 'Supervisor' },
  { role: 'MANAGEMENT', emoji: '📊', desk: 'MD' },
];

export const shortName = (fullName: string) => fullName.split(' (')[0];

export { BrandMark };

/**
 * The persona bar's part in a desk's gate (layouts/Layouts.tsx). The gate lets a person in by the permissions of the role
 * they act as. When those do not open the desk, this says whether the person holds the desk's own persona, so the gate
 * can switch them to it (Biju opening a load check acts as Security), and who else could act there.
 */
export function useDeskPersona(desk: DeskKey) {
  const userId = useSession((s) => s.userId);
  const setRole = useSession((s) => s.setRole);
  const actAs = useSession((s) => s.actAs);
  const { data: users = [] } = useUsers();
  const role = DESK_PERSONA[desk];
  const me = users.find((u) => u.id === userId);
  const someone = users.find((u) => u.id === DESK_DEFAULT[role] && holds(u, role)) ?? users.find((u) => holds(u, role));
  const actHere = useCallback(() => setRole(role), [setRole, role]);
  return {
    role,
    /** The person holds the desk's persona. */
    mine: holds(me, role),
    actHere,
    someone,
    switchToSomeone: () => someone && actAs(someone.id, role),
  };
}

export function RoleSwitcherBar() {
  const { role, userId, deskPerson, actAs, setRole } = useSession();
  const navigate = useNavigate();
  const { data: users = [] } = useUsers();
  const { data: discrepancies = [] } = useOrders(['DISCREPANCY_FLAGGED']);
  const { data: creditHolds = [] } = useOrders(['CREDIT_HOLD']);
  const { data: queue = [] } = usePickingQueue();
  const { data: loading = [] } = useLoadingTrips();
  const { data: inspections = [] } = useInspectionQueue();
  const { data: countsDue } = useGodownCounts();
  const { data: poApprovals = [] } = usePurchaseOrders(['AWAITING_APPROVAL']);
  const { data: bills = [] } = useSupplierBills();
  const { data: stockTake } = useStockTake();
  const me = users.find((u) => u.id === userId);
  const deskPeople = users.filter((u) => holds(u, role));

  const counts: Partial<Record<UserRole, number>> = {
    BILLING: discrepancies.length,
    INVENTORY: queue.length + inspections.length + (countsDue?.count ?? 0),
    ADMIN: creditHolds.length + poApprovals.length + bills.filter((b) => b.status === 'AWAITING_ACCEPTANCE').length + (stockTake?.counts.filter((c) => c.status === 'AWAITING_APPROVAL').length ?? 0),
    SECURITY: loading.filter((t) => t.status === 'LOADING').length,
  };

  /** The person a desk button opens as: the one last picked for it, else the seeded persona, else anyone holding the role. */
  const deskUser = (r: UserRole) => {
    const pick = [deskPerson[r], DESK_DEFAULT[r]].map((id) => users.find((u) => u.id === id)).find((u) => holds(u, r));
    return pick ?? users.find((u) => holds(u, r));
  };

  // A supervisor may have taken the acting role away (Staff & roles): fall back to one the person still holds.
  useEffect(() => {
    if (me && !holds(me, role)) setRole(me.roles[0]);
  }, [me, role, setRole]);

  const switchTo = (r: UserRole) => {
    const u = deskUser(r);
    if (!u) return;
    actAs(u.id, r);
    navigate(ROLE_HOME[r]);
  };

  // A1: Reset demo resets the open company only; in real mode the book is rebuilt from the local dataset.
  const { company, mode } = useBook();
  const companyName = company ? COMPANY_LABEL[company].name : '';
  const reset = async () => {
    if (!company) return;
    if (mode === 'real') {
      const rebuild = await confirm({
        title: `Rebuild ${companyName}'s real book from the local dataset?`,
        message: 'Everything entered in it on this PC (orders, receipts, opening balances…) is cleared.',
        confirmLabel: 'Rebuild the book',
        tone: 'danger',
      });
      if (!rebuild) return;
      resetDb(await loadRealBook(company));
      useDraftOrder.getState().clearForBook();
      toast.info(`${companyName}: real book rebuilt from the dataset.`);
      return;
    }
    const resetIt = await confirm({
      title: `Reset ${companyName}'s demo data to the original seed?`,
      message: `Its orders, trips, receipts, collections and closings will be cleared${company === 'CTL' ? '; the 30-day demo history is rebuilt' : ''}. The other company is not touched.`,
      confirmLabel: 'Reset demo data',
      tone: 'danger',
    });
    if (!resetIt) return;
    resetDb();
    useDraftOrder.getState().clearForBook();
    toast.info(`${companyName}: demo data reset to seed.`);
  };

  return (
    <div className="sticky top-0 z-40 border-b border-white/5 bg-slate-950 text-slate-100 no-print">
      <div className="flex h-12 items-center gap-3 overflow-x-auto px-3 scrollbar-none">
        <div className="hidden shrink-0 items-center gap-2 pr-1 lg:flex">
          <BrandMark />
          <div className="leading-tight">
            <div className="text-[13px] font-semibold">Choice ERP</div>
            <div className="text-[11px] text-slate-400">Phase 1 demo</div>
          </div>
        </div>
        <CompanySwitcher />
        {mode === 'real' && <RealDataBadge />}
        <div className="flex shrink-0 gap-1 rounded-full bg-white/5 p-1 ring-1 ring-white/10">
          {PERSONAS.map((p) => (
            <button
              key={p.role}
              type="button"
              onClick={() => switchTo(p.role)}
              className={cx(
                'relative flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold transition-colors',
                role === p.role ? 'bg-white text-slate-900 shadow' : 'text-slate-300 hover:bg-white/10 hover:text-white',
              )}
            >
              <span aria-hidden>{p.emoji}</span>
              <span>{shortName((role === p.role && me ? me : deskUser(p.role))?.fullName ?? '')}</span>
              <span className={cx('hidden sm:inline', role === p.role ? 'text-slate-400' : 'text-slate-500')}>· {p.desk}</span>
              {!!counts[p.role] && <span className="ml-0.5 rounded-full bg-rose-500 px-1.5 text-[11px] font-bold leading-4 text-white">{counts[p.role]}</span>}
            </button>
          ))}
        </div>
        {deskPeople.length > 1 && (
          <select
            value={userId}
            onChange={(e) => actAs(e.target.value, role)}
            className="shrink-0 rounded-full border-0 bg-white/10 py-1 pl-3 pr-8 text-xs font-medium text-slate-100 ring-1 ring-white/10 focus:ring-brand-400"
            aria-label="Person"
          >
            {deskPeople.map((d) => (
              <option key={d.id} value={d.id} className="text-slate-900">
                {shortName(d.fullName)}
              </option>
            ))}
          </select>
        )}
        {me && me.roles.length > 1 && (
          <div className="flex shrink-0 items-center gap-1 rounded-full bg-amber-400/10 p-1 text-xs ring-1 ring-amber-300/30" role="group" aria-label="Acting as">
            <span className="pl-2 pr-1 font-medium text-amber-200">Acting as</span>
            {me.roles.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => {
                  actAs(me.id, r);
                  navigate(ROLE_HOME[r]);
                }}
                aria-pressed={role === r}
                className={cx('rounded-full px-2.5 py-0.5 font-semibold', role === r ? 'bg-amber-300 text-slate-900' : 'text-amber-100 hover:bg-white/10')}
              >
                {ROLE_LABEL[r]}
              </button>
            ))}
          </div>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-2 text-xs text-slate-400">
          {mode === 'demo' && (
            <span className="hidden items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 font-medium text-emerald-300 ring-1 ring-emerald-400/20 md:inline-flex">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" /> Seed data · offline
            </span>
          )}
          <button type="button" onClick={() => void reset()} className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 hover:bg-white/10 hover:text-white" title={`Applies to ${companyName} only`}>
            <RotateCcw className="h-3.5 w-3.5" /> {mode === 'real' ? 'Rebuild' : 'Reset demo'}
            <span className="hidden text-slate-500 sm:inline">· {company}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

/** A1: the persistent marker that this tab works on the client's real data, kept on this PC only. */
export function RealDataBadge() {
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 rounded-full bg-rose-500 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-white ring-1 ring-rose-300/40"
      title="Built from the Tally exports on this PC: kept out of git and never deployed"
    >
      <ShieldAlert className="h-3.5 w-3.5" /> Real data · local only
    </span>
  );
}

/** A1: the company switcher — the other company's book (demo, or real where this PC has the dataset), or the sign-in tiles. */
function CompanySwitcher() {
  const { company, mode, open, signOut, loading } = useBook();
  const navigate = useNavigate();
  const home = useSession((s) => s.home);
  if (!company) return null;
  const options: { value: string; label: string }[] = [];
  for (const c of ['CTL', 'FS'] as CompanyCode[]) {
    options.push({ value: `${c}:demo`, label: `${COMPANY_LABEL[c].short} · ${COMPANY_LABEL[c].name}${canUseReal(c) ? ' · demo' : ''}` });
    if (canUseReal(c)) options.push({ value: `${c}:real`, label: `${COMPANY_LABEL[c].short} · ${COMPANY_LABEL[c].name} · REAL (local)` });
  }
  const change = async (value: string) => {
    if (value === 'signout') {
      signOut();
      return;
    }
    const [c, m] = value.split(':') as [CompanyCode, DataMode];
    if (await open(c, m)) {
      navigate(home);
      toast.info(`Now working in ${COMPANY_LABEL[c].name}${m === 'real' ? ' (real data, local only)' : ''}.`);
    }
  };
  return (
    <label className="relative flex shrink-0 items-center gap-1.5 rounded-full bg-white/10 py-1 pl-2.5 text-xs font-semibold text-white ring-1 ring-white/15">
      <Building2 className="h-3.5 w-3.5 text-brand-300" aria-hidden />
      <span className="sr-only">Company</span>
      <select
        value={`${company}:${mode}`}
        disabled={loading}
        onChange={(e) => void change(e.target.value)}
        className="border-0 bg-transparent py-0 pl-0 pr-7 text-xs font-semibold text-white focus:ring-0"
        aria-label="Company"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value} className="text-slate-900">
            {o.label}
          </option>
        ))}
        <option value="signout" className="text-slate-900">
          Sign out (company tiles)…
        </option>
      </select>
    </label>
  );
}
