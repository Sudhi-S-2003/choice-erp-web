// C2: Staff & roles (supervisor). Tick the roles each person holds — at least one; the MD's Management
// role is fixed. Below, every responsibility handover: the supervisor can force one that is waiting.
import { ArrowRightLeft, Lock, Users } from 'lucide-react';
import { canAny } from '../../auth/can';
import { shortName } from '../../components/RoleSwitcherBar';
import { Button, HandoverBadge, PageHeader, SectionTitle } from '../../components/ui';
import { DEMO_ACCESS, DEMO_BY_NAME } from '../../data/demoAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useHandovers, useUsers } from '../../hooks/useApi';
import { formatDateTime } from '../../lib/format';
import { api } from '../../services/api';
import type { HandoverView } from '../../services/duties';
import { listsByName, ROLE_LABEL, ROLE_ORDER, rolePermissions } from '../../services/roles';
import { toast } from '../../store/toast';
import type { User, UserRole } from '../../types';

function RoleRow({ user }: { user: User }) {
  const actor = useActor();
  const save = useAction((roles: UserRole[]) => api.setUserRoles(user.id, roles, actor.id));
  const toggle = (r: UserRole) => {
    const roles = user.roles.includes(r) ? user.roles.filter((x) => x !== r) : [...user.roles, r];
    save.mutate(roles, { onSuccess: (u) => toast.success(`${shortName(u.fullName)}: ${u.roles.map((x) => ROLE_LABEL[x]).join(', ')}.`) });
  };
  return (
    <tr className="border-t border-slate-100">
      <td className="px-3 py-2">
        <div className="font-semibold text-slate-900">{shortName(user.fullName)}</div>
        <div className="text-xs text-slate-500">
          {user.username} · {user.phone}
        </div>
      </td>
      {ROLE_ORDER.map((r) => {
        const held = user.roles.includes(r);
        // You keep your own role that manages staff, so the screen can never lock everyone out. The MD's role, the one that
        // names the MD's own permission itself (the supervisor's wildcard does not count), is fixed.
        const managesStaff = canAny(rolePermissions(r), DEMO_ACCESS.staffRoles);
        const mdRole = listsByName(rolePermissions(r), DEMO_BY_NAME.mdOwn);
        const fixed = mdRole || (held && user.roles.length === 1) || (managesStaff && user.id === actor.id);
        return (
          <td key={r} className="px-3 py-2 text-center">
            <label className="inline-flex items-center gap-1" title={mdRole ? "The MD's role is fixed" : held && user.roles.length === 1 ? 'Everyone needs at least one role' : undefined}>
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-slate-300 text-brand-600 disabled:opacity-40"
                checked={held}
                disabled={fixed || save.isPending}
                onChange={() => toggle(r)}
                aria-label={`${shortName(user.fullName)}: ${ROLE_LABEL[r]}`}
              />
              {mdRole && <Lock className="h-3 w-3 text-slate-400" />}
            </label>
          </td>
        );
      })}
    </tr>
  );
}

function HandoverRowAdmin({ r }: { r: HandoverView }) {
  const actor = useActor();
  const force = useAction(() => api.forceHandover(r.id, '', actor.id));
  return (
    <li className="flex flex-wrap items-center gap-2 py-2.5 text-sm">
      <ArrowRightLeft className="h-4 w-4 shrink-0 text-slate-400" />
      <span className="min-w-0 flex-1">
        <b>{r.label}</b> of <span className="font-mono text-xs font-semibold">{r.doc}</span>: {r.from} → {r.to}
        <span className="block text-xs text-slate-500">
          “{r.reason}” · {formatDateTime(r.requestedAt)}
          {r.decisionNote && ` · ${r.decisionNote}`}
        </span>
      </span>
      <HandoverBadge status={r.status} />
      {r.status === 'PENDING' && actor.heldCan(DEMO_ACCESS.handoverForce) && (
        <Button size="sm" variant="warning" disabled={force.isPending} onClick={() => force.mutate(undefined, { onSuccess: () => toast.success(`${r.doc}: ${r.to} is now responsible.`) })}>
          Force handover
        </Button>
      )}
    </li>
  );
}

export default function StaffRoles() {
  const { data: users = [] } = useUsers();
  const { data: handovers = [] } = useHandovers();
  const pending = handovers.filter((r) => r.status === 'PENDING');
  const decided = handovers.filter((r) => r.status !== 'PENDING').slice(0, 15);
  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Supervisor"
        title="Staff & roles"
        subtitle="One person can hold several roles; the persona bar then lets them choose which one they act as. Every change is logged."
      />
      <section className="card overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="table-head">
            <tr>
              <th className="px-3 py-2">
                <span className="inline-flex items-center gap-1.5">
                  <Users className="h-4 w-4" /> Person
                </span>
              </th>
              {ROLE_ORDER.map((r) => (
                <th key={r} className="px-3 py-2 text-center">
                  {ROLE_LABEL[r]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <RoleRow key={u.id} user={u} />
            ))}
          </tbody>
        </table>
      </section>
      <section id="handovers" className="card p-5">
        <SectionTitle action={<span className="text-xs text-slate-500">The receiver accepts on their screen; you can force one that is waiting.</span>}>Responsibility handovers</SectionTitle>
        {handovers.length === 0 && <p className="text-sm text-slate-500">No handovers yet.</p>}
        {pending.length > 0 && (
          <ul className="divide-y divide-slate-100">
            {pending.map((r) => (
              <HandoverRowAdmin key={r.id} r={r} />
            ))}
          </ul>
        )}
        {decided.length > 0 && (
          <>
            <div className="mt-4 text-xs font-semibold uppercase tracking-wider text-slate-400">Recent</div>
            <ul className="divide-y divide-slate-100">
              {decided.map((r) => (
                <HandoverRowAdmin key={r.id} r={r} />
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}
