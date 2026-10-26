// Floating demo persona switcher (frontend-ui-spec.md §2). Persona names come from the seeded users.
// C2: each desk button acts as a person; the select beside it picks who (anyone holding that role),
// and someone with several roles (Biju: Godown + Security) gets an "acting as" switch.
import { RotateCcw } from 'lucide-react';
import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useGodownCounts, useInspectionQueue, useLoadingTrips, useOrders, usePickingQueue, usePurchaseOrders, useStockTake, useSupplierBills, useUsers } from '../hooks/useApi';
import { resetDb } from '../services/db';
import { ROLE_LABEL, holds } from '../services/roles';
import { useDraftOrder } from '../store/draftOrder';
import { DESK_DEFAULT, ROLE_HOME, useSession } from '../store/session';
import { toast } from '../store/toast';
import type { UserRole } from '../types';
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

export function BrandMark({ className }: { className?: string }) {
  return (
    <span className={cx('inline-flex h-7 w-7 items-center justify-center rounded-lg bg-brand-gradient text-[13px] font-black text-white shadow-sm', className)}>C</span>
  );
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

  const reset = () => {
    if (!window.confirm("Reset all demo data to the original seed? Today's orders, trips, receipts, collections and closings will be cleared; the 30-day demo history is rebuilt.")) return;
    resetDb();
    useDraftOrder.getState().reset();
    toast.info('Demo data reset to seed.');
  };

  return (
    <div className="sticky top-0 z-40 border-b border-white/5 bg-slate-950 text-slate-100 no-print">
      <div className="flex h-12 items-center gap-3 overflow-x-auto px-3 scrollbar-none">
        <div className="hidden shrink-0 items-center gap-2 pr-2 md:flex">
          <BrandMark />
          <div className="leading-tight">
            <div className="text-[13px] font-semibold">Choice ERP</div>
            <div className="text-[11px] text-slate-400">Phase 1 demo</div>
          </div>
        </div>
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
          <span className="hidden items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 font-medium text-emerald-300 ring-1 ring-emerald-400/20 md:inline-flex">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" /> Seed data · offline
          </span>
          <button type="button" onClick={reset} className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 hover:bg-white/10 hover:text-white">
            <RotateCcw className="h-3.5 w-3.5" /> Reset demo
          </button>
        </div>
      </div>
    </div>
  );
}
