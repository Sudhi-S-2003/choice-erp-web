// Floating demo persona switcher (frontend-ui-spec.md §2). Persona names come from the seeded users.
import { RotateCcw } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useLoadingTrips, useOrders, usePickingQueue, useUsers } from '../hooks/useApi';
import { resetDb } from '../services/db';
import { useDraftOrder } from '../store/draftOrder';
import { ROLE_HOME, useSession } from '../store/session';
import { toast } from '../store/toast';
import type { UserRole } from '../types';
import { cx } from './ui';

const PERSONAS: { role: UserRole; emoji: string; desk: string }[] = [
  { role: 'BILLING', emoji: '👩‍💼', desk: 'Billing' },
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
  const { role, driverId, setRole, setDriver } = useSession();
  const navigate = useNavigate();
  const { data: users = [] } = useUsers();
  const { data: discrepancies = [] } = useOrders(['DISCREPANCY_FLAGGED']);
  const { data: holds = [] } = useOrders(['CREDIT_HOLD']);
  const { data: queue = [] } = usePickingQueue();
  const { data: loading = [] } = useLoadingTrips();
  const drivers = users.filter((u) => u.role === 'DRIVER');

  const counts: Partial<Record<UserRole, number>> = {
    BILLING: discrepancies.length,
    INVENTORY: queue.length,
    ADMIN: holds.length,
    SECURITY: loading.filter((t) => t.status === 'LOADING').length,
  };

  const personaName = (r: UserRole) => {
    const u = r === 'DRIVER' ? users.find((x) => x.id === driverId) : users.find((x) => x.role === r);
    return u ? shortName(u.fullName) : '';
  };

  const switchTo = (r: UserRole) => {
    setRole(r);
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
            <div className="text-[10px] text-slate-400">Phase 1 demo</div>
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
              <span>{personaName(p.role)}</span>
              <span className={cx('hidden sm:inline', role === p.role ? 'text-slate-400' : 'text-slate-500')}>· {p.desk}</span>
              {!!counts[p.role] && <span className="ml-0.5 rounded-full bg-rose-500 px-1.5 text-[10px] font-bold leading-4 text-white">{counts[p.role]}</span>}
            </button>
          ))}
        </div>
        {role === 'DRIVER' && drivers.length > 1 && (
          <select
            value={driverId}
            onChange={(e) => setDriver(e.target.value)}
            className="shrink-0 rounded-full border-0 bg-white/10 py-1 pl-3 pr-8 text-xs font-medium text-slate-100 ring-1 ring-white/10 focus:ring-brand-400"
            aria-label="Driver"
          >
            {drivers.map((d) => (
              <option key={d.id} value={d.id} className="text-slate-900">
                {shortName(d.fullName)}
              </option>
            ))}
          </select>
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
