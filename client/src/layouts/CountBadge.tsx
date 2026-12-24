import { listCount } from '../lib/format';

/**
 * A menu or tab badge: past 99 it shows "99+", with the figure on hover and for a screen reader ("1,000+" from the services'
 * count cap on; plans/0.2.0/LISTS-AND-QUERIES.md sections 2 and 6b).
 */
export function CountBadge({ count, className }: { count: number; className: string }) {
  if (count <= 99) return <span className={className}>{count}</span>;
  const full = listCount(count);
  return (
    <span className={className} title={full}>
      <span aria-hidden="true">99+</span>
      <span className="sr-only">{full}</span>
    </span>
  );
}
