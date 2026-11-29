// `/licence?staff=<id>`: the neutral link of the driving licence reminders (notification-email-service
// licence-reminders.service.ts, 0.1.0 M13), which go to whoever manages staff and to the driver. Someone who manages staff
// goes on to the person's page; anyone else (the driver) reads what to do. Replaces the address, so Back does not return here.
import { IdCard } from 'lucide-react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { ACCESS } from '../auth/access';
import { allows } from '../auth/can';
import { useSession } from '../auth/session';
import { EmptyState } from '../components/ui';
import { homeEntry } from '../layouts/deskNav';

/** Where the link sends this person, or null when staff accounts are not theirs to open. */
export function licenceTarget(held: ReadonlySet<string>, staffId: string | null): string | null {
  if (!allows(held, ACCESS.staffScreen)) return null;
  const id = staffId?.trim();
  return id ? `/admin/staff/${encodeURIComponent(id)}` : '/admin/staff';
}

export default function LicenceRedirect() {
  const held = useSession((s) => s.permissions);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const to = licenceTarget(held, params.get('staff'));
  if (to) return <Navigate to={to} replace />;
  return (
    <main id="main" tabIndex={-1} className="mx-auto mt-10 max-w-lg px-4 focus:outline-none">
      <EmptyState
        icon={IdCard}
        title="Your driving licence"
        description="Renew it, then give the new number and date to the supervisor, who puts them on your staff record. The reminders stop once the new date is there."
        actionLabel="Back to your desk"
        onAction={() => navigate(homeEntry(held), { replace: true })}
      />
    </main>
  );
}
