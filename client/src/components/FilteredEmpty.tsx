// An empty list says why, and offers the way out (27 Nov 2026, the audit: Orders filtered to a date with nothing said "No orders
// here yet" with no button, as if the book were empty). Filtered: "No orders match these filters" with Clear filters. Not
// filtered: the screen's own empty state (its title, words and first action), unchanged.
import { SearchX } from 'lucide-react';
import type { ReactNode } from 'react';
import { EmptyState, type EmptyStateProps } from './EmptyState';

export interface FilteredEmptyProps {
  /** Whether any filter or search narrows the list now (useListFilters' `active`, or the screen's own count). */
  filtered: boolean;
  /** The plural noun: "orders", "bills". */
  noun: string;
  /** Clears every filter (useListFilters' `clear`, or the screen's own). */
  onClear: () => void;
  /** The screen's own empty state, for a list that is empty without any filter. */
  empty: EmptyStateProps;
  /** Inside a card or a table. */
  compact?: boolean;
  /** A line under the title when filtered (default: try fewer filters). */
  hint?: ReactNode;
}

export function FilteredEmpty({ filtered, noun, onClear, empty, compact, hint }: FilteredEmptyProps) {
  if (!filtered) return <EmptyState compact={compact} {...empty} />;
  return (
    <EmptyState
      icon={SearchX}
      compact={compact}
      title={`No ${noun} match these filters`}
      description={hint ?? 'Try fewer filters or another date, or clear them to see every one.'}
      actionLabel="Clear filters"
      onAction={onClear}
    />
  );
}
