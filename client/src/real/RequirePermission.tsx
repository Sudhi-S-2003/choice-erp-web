// A screen only for people its rule lets through (a rule from auth/access.ts: the backend route's permissions). Anyone else
// goes to their own home, with a line saying why. (The API refuses them anyway: this is for clarity, never the security.)
import { useEffect, type ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import type { Rule } from '../auth/access';
import { allows } from '../auth/can';
import { homeEntry } from '../layouts/deskNav';
import { useSession } from '../auth/session';
import { toast } from '../store/toast';

export function RequirePermission({ rule, what, children }: { rule: Rule; what: string; children: ReactNode }) {
  const held = useSession((s) => s.permissions);
  const allowed = allows(held, rule);
  useEffect(() => {
    // The key keeps it to one message, even when React runs this twice in development
    if (!allowed) toast.warning(`You don't have access to ${what}.`, { key: 'no-access' });
  }, [allowed, what]);
  if (!allowed) return <Navigate to={homeEntry(held)} replace />;
  return <>{children}</>;
}
