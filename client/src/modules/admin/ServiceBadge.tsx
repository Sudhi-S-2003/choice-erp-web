// The service badge (0.2.0 part 8, STAFF-RECORDS.md section 7): "New joiner", "5+ years", "Starts 5 Dec", worked out from the
// current period's joining date and today's Indian business date. The words are always on screen; the tooltip (mouse, touch and
// keyboard, components/Tooltip.tsx) adds only the length of service, and "Starts" has none. Used on the staff list, the staff
// profile and the crew board.
import { Badge, Tooltip } from '../../components/ui';
import { serviceBadge } from '../../domain/service';
import { businessToday } from '../../lib/time';

export function ServiceBadge({ joinedOn, employment, className }: { joinedOn: string | null | undefined; employment?: 'WORKING' | 'LEFT' | null; className?: string }) {
  const b = serviceBadge({ joinedOn, employment }, businessToday());
  if (!b) return null;
  const badge = (
    <Badge tone={b.tone} className={className}>
      {b.text}
    </Badge>
  );
  return b.tooltip ? (
    <Tooltip content={`Service: ${b.tooltip}`} focusable>
      {badge}
    </Tooltip>
  ) : (
    badge
  );
}
