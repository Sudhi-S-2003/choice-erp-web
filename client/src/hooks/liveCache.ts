// Targeted refresh after a write: a write marks stale only the live queries that show what it changed, named by the
// third part of their key ([LIVE, book, name, ...]), instead of every live query. A marked query on screen refetches at
// once; one off screen refetches when next shown. Reads stay cached for their staleTime (30 s) in between.
import type { QueryClient } from '@tanstack/react-query';
import { LIVE } from './useApi';

/** What each master's writes change: every live query that shows it. Add a query's name here when it shows the master. */
export const LIVE_SCOPES = {
  vehicles: ['vehicles-page', 'vehicle', 'vehicle-papers', 'vehicle-maintenance', 'expiring-papers', 'vehicle-history', 'fleet', 'fleet-board', 'transfer-vehicles', 'yards'],
  items: [
    'item-master',
    'items',
    'item-search',
    'item-picker',
    'item',
    'item-movements',
    'price-lists',
    'price-history',
    'price-review',
    'price-preview',
    'reorder-list',
    'reorder-for',
    'inventory-alerts',
    'world-market-links',
    'product-groups',
    'product-requests',
  ],
  customers: ['customers', 'customer', 'customer-search', 'customer-picker', 'customers-without-email', 'customer-prices', 'ledger', 'receivables', 'credit-check', 'owners', 'overview'],
  // A staff account's name, roles or books: the desk pickers and every name joined to a document (useStaffDirectory, useUsers)
  staff: ['staff-directory', 'users'],
} as const satisfies Record<string, readonly string[]>;

export type LiveScope = keyof typeof LIVE_SCOPES;

/** Marks stale the live queries of the given scopes, in every book (a master such as the item list is shared). */
export function invalidateLive(qc: QueryClient, ...scopes: LiveScope[]) {
  const names = new Set<string>(scopes.flatMap((s) => LIVE_SCOPES[s]));
  return qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === LIVE && names.has(String(q.queryKey[2])) });
}
