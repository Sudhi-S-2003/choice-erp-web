// The overview: who is signed in, as what, in which book, the screens they can open, and their desks (each in its own
// layout, on practice data until Phase 2 connects it). A person whose first desk is live starts on that desk instead.
import { useMemo, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useSession } from '../auth/session';
import { practiceDesksFor } from './practiceDesks';
import { PageHeader } from '../components/ui';
import { formatDateTime } from '../lib/format';
import { companyName } from './companies';
import { screensFor } from './screens';

export function RealHome() {
  const me = useSession((s) => s.me);
  const permissions = useSession((s) => s.permissions);
  const activeCompany = useSession((s) => s.activeCompany);
  const accessExpiresAt = useSession((s) => s.accessExpiresAt);
  const desks = useMemo(() => practiceDesksFor(permissions), [permissions]);
  const screens = useMemo(() => screensFor(permissions).filter((s) => s.key !== 'home'), [permissions]);
  if (!me) return null;
  const acting = me.roles.find((r) => r.code === me.actingRole)?.name ?? me.actingRole;
  const otherRoles = me.roles.filter((r) => r.code !== me.actingRole);

  return (
    <>
      <PageHeader title={me.fullName} subtitle={`${me.username} · ${acting}`} />
      <section className="card divide-y divide-slate-100">
        <Row label="Book">{activeCompany ? `${companyName(activeCompany)} (${activeCompany})` : 'None chosen'}</Row>
        <Row label="Acting as">
          {acting}
          {otherRoles.length > 0 && <span className="text-slate-500"> · also holds {otherRoles.map((r) => r.name).join(', ')}; switch from the top bar</span>}
        </Row>
        <Row label="Open now">
          <span className="flex flex-wrap gap-x-4 gap-y-1">
            {screens.map((s) => (
              <Link key={s.key} to={s.route} className="font-medium text-brand-700 hover:underline">
                {s.label}
              </Link>
            ))}
          </span>
        </Row>
        {desks.length > 0 && (
          <Row label="Your desks">
            <span className="flex flex-wrap gap-x-4 gap-y-1">
              {desks.map((d) => (
                <Link key={d.key} to={d.entry} className="font-medium text-brand-700 hover:underline">
                  {d.label}
                </Link>
              ))}
            </span>
            <span className="mt-1 block text-xs text-slate-500">Each opens in its own layout, on practice data until it is connected to the company's books (Phase 2).</span>
          </Row>
        )}
        <Row label="Access renews">{accessExpiresAt ? `Before ${formatDateTime(accessExpiresAt)}, on its own` : 'When needed, on its own'}</Row>
      </section>
      <p className="mt-4 text-sm text-slate-500">
        <kbd className="kbd">Alt+G</kbd> finds any screen or command. <kbd className="kbd">F1</kbd> shows the keys for the screen you are on.
      </p>
    </>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 px-5 py-3 sm:grid-cols-[180px_1fr] sm:gap-4">
      <div className="text-label-sm font-semibold uppercase tracking-wider text-slate-500">{label}</div>
      <div className="text-sm text-slate-900">{children}</div>
    </div>
  );
}
