// `/near-expiry?stage=<STAGE>&godown=<id>`: the neutral link of the stock notes and the dashboard's "Push these" card, sent on to the
// near-expiry list of this person's desk (desks/nearExpiryRoute.ts says how, by permission). Someone whose desks have no such
// list reads that in plain words, with the way back to their own desk. Replaces the address, so Back does not return here.
import { Hourglass } from 'lucide-react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useSession } from '../auth/session';
import { EmptyState } from '../components/ui';
import { homeEntry } from '../layouts/deskNav';
import { nearExpiryTarget } from './nearExpiryRoute';

export default function NearExpiryRedirect() {
  const held = useSession((s) => s.permissions);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const to = nearExpiryTarget(held, params.get('stage'), params.get('godown'));
  if (to) return <Navigate to={to} replace />;
  return (
    <main id="main" tabIndex={-1} className="mx-auto mt-10 max-w-lg px-4 focus:outline-none">
      <EmptyState
        icon={Hourglass}
        title="The near-expiry list is not for your desk"
        description="Batches near expiry are listed for billing, to sell them first, and for the godown, to take expired stock off the shelf. Your role opens neither list. Ask the supervisor if you need it."
        actionLabel="Back to your desk"
        onAction={() => navigate(homeEntry(held), { replace: true })}
      />
    </main>
  );
}
