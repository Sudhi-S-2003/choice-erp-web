// The way back from an inner phone page to its list, in the coloured header: the same on the Godown, driver and gate desks. The
// header gives it a finger-sized target (MobileHeader).
import { ArrowLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

export function BackLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="inline-flex items-center gap-1 normal-case tracking-normal text-white/80 hover:text-white">
      <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden /> {children}
    </Link>
  );
}
