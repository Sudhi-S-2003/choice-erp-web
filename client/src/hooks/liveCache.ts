// Targeted refresh after a write: a write marks stale only the live queries that show what it changed, named by the
// third part of their key ([LIVE, book, name, ...]), instead of every live query. A marked query on screen refetches at
// once; one off screen refetches when next shown. Reads stay cached for their staleTime (30 s) in between.
import type { QueryClient } from '@tanstack/react-query';
import { LIVE } from './useApi';

/** What each master's writes change: every live query that shows it. Add a query's name here when it shows the master. */
export const LIVE_SCOPES = {
  vehicles: ['vehicles-page', 'vehicle', 'vehicle-papers', 'vehicle-maintenance', 'expiring-papers', 'vehicle-history', 'fleet', 'fleet-board', 'transfer-vehicles', 'yards'],
  // 0.1.0 (M15): a yard or staging bay added, changed, removed or brought back
  yards: ['yards', 'yards-page', 'staging-bays', 'fleet-board', 'fleet', 'vehicles-page', 'vehicle', 'transfer-vehicles'],
  // 0.1.0 (M1): a collection owner added, changed, deactivated or brought back
  owners: ['owners', 'owners-page', 'owner-search'],
  // 0.1.0 (M2): a godown's bin added, changed, deactivated or brought back (a bin's code shows on cards, counts and batches)
  bins: ['godown-bins', 'manage-godowns', 'picking-queue', 'pick-order', 'order-batches', 'near-expiry'],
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
  // 0.1.0 (M6): a brand, category or group added, renamed, merged or retired: its own lists and pickers (the scan desks' too), and
  // every list of items that names it or filters by it
  taxa: ['taxa', 'item-master', 'items', 'item-search', 'item-picker', 'item', 'item-stock-page', 'alerts-page', 'inventory-alerts', 'price-lists', 'product-groups', 'count-schedules', 'claim-suggestion', 'order-claim-suggestion'],
  // 0.1.0 (M7): a unit added, changed or retired: its own list and pickers (the scan desks' too), and the items measured in it
  units: ['units', 'item-master', 'items', 'item-search', 'item-picker', 'item', 'item-stock-page', 'alerts-page', 'inventory-alerts', 'price-lists', 'product-units', 'order-batches'],
  customers: ['customers', 'customer', 'customer-search', 'customer-picker', 'customers-without-email', 'customer-prices', 'ledger', 'receivables', 'credit-check', 'owners', 'owners-page', 'overview'],
  // 0.1.0 (M4): a supplier deactivated, brought back or changed by a CSV (pickers, the reorder list, a payment's voucher)
  suppliers: ['suppliers-page', 'supplier-search', 'supplier-record', 'supplier-ledger-page', 'supplier-payment', 'reorder-list', 'reorder-for'],
  // A staff account's name, roles or books: the desk pickers and every name joined to a document (useStaffDirectory, useUsers)
  staff: ['staff-directory', 'users'],
  // 0.1.0 (S2): a change or revoke of the supervisor's credit allowance: the list and what order entry shows as left today
  allowances: ['credit-allowances', 'credit-allowance-left'],
  // 0.1.0 (A9): rate changes marked seen: the log and the menu's unseen count
  rateChanges: ['rate-changes', 'rate-changes-unseen'],
  // 0.1.0: a parked job resumed: the jobs page's status reads (every service)
  jobs: ['jobs'],
  // 0.1.0 (A7): a customer's minimum shelf life: the customer as shown, and what order entry reads with it (the batch list
  // marks short batches by it, the price preview holds by it)
  shelfLife: ['customers', 'customer', 'customer-search', 'customer-picker', 'order-batches', 'price-preview'],
  // 0.1.0 (A10): a claim tag or untag shows on the order and in its trail only
  claims: ['order', 'audit'],
  // 0.1.0 (P8 phase 3, hooks/useEmailActions.ts): the e-mail screens. The editor's own checks and previews (email-validate,
  // email-preview) are keyed by the content they drew, so no write needs to refresh them
  emailMessages: ['email-messages', 'email-message', 'email-message-counts', 'email-message-preview', 'customers-without-email'],
  emailTemplates: ['email-templates', 'email-template', 'email-draft', 'email-versions', 'email-version', 'email-version-preview', 'email-message-preview'],
  emailLayouts: ['email-layouts', 'email-layout', 'email-layout-preview'],
  emailSettings: ['email-settings'],
  emailBlocked: ['email-suppressions', 'email-opt-outs'],
  notices: ['notices', 'notice-preview'],
  // 0.1.0 (P6e): a price level added, renamed or retired: its pickers, the price lists' columns and what customers' prices say of it
  priceLevels: ['price-levels', 'price-lists', 'price-history', 'customer-products', 'customer-price-rules', 'customer-price-history', 'price-check', 'price-preview'],
  // 0.1.0 (P6e): a customer's prices or rules changed: that customer's screens, order entry's check, and the counts on the lists
  customerPrices: ['customer-prices', 'customer-products', 'customer-price-history', 'customer-price-rules', 'price-refreshes', 'price-lists', 'price-history', 'price-check', 'price-preview'],
  // 0.1.0 (P6b): anything done on the Tally console: its own lists, the chips on documents and the counts
  tally: ['tally-chip', 'tally-count', 'tally-console', 'tally-sister', 'tally-job', 'tally-jobs', 'tally-differences', 'tally-nightly', 'tally-freshness', 'tally-pull', 'tally-series', 'tally-types', 'tally-connections', 'tally-mapping', 'tally-name-fixes'],
  // 0.1.0 (P6b): an external app made, disabled, enabled or a key retired
  externalApps: ['external-apps', 'external-app'],
  // Web 0.1.0 (26 Nov 2026): an e-Invoice or e-Way Bill cancelled, retried, extended or moved to another vehicle: the registers,
  // the queues, the document read by id and the order's statutory panel
  statutory: ['statutory-list', 'einvoice', 'eway-bill', 'statutory-docs'],
  // Web 0.1.0: a GSTR-2B imported: the match and the 3B's ITC as per 2B
  gstReturns: ['gstr2b', 'gstr3b'],
  // Web 0.1.0 (support-service): a guide made, saved, published or unpublished: the readers' list and page, the manage list,
  // the article, its revisions and its chosen readers (hooks/useGuides.ts)
  guides: ['guides', 'guide', 'guides-manage', 'guide-manage', 'guide-revisions', 'guide-audience', 'guide-feedback', 'guide-sections', 'guide-sections-from', 'guide-find', 'guide-draft-outline', 'guide-draft-section'],
  // A reader group made, renamed, (de)activated, or members added or removed: the groups, their members, the audience counts,
  // and the readers' lists (who may read a guide for chosen readers changed)
  // Section 12: a tag made, renamed, (de)activated or merged: the pickers, the manage page, and every list or guide that shows tags
  guideTags: ['guide-tags', 'guide-tags-manage', 'guide-tags-list', 'guides', 'guide', 'guides-manage', 'guide-manage'],
  readerGroups: ['reader-groups', 'reader-groups-list', 'reader-group', 'reader-group-members', 'guide-audience', 'guides', 'guide'],
} as const satisfies Record<string, readonly string[]>;

export type LiveScope = keyof typeof LIVE_SCOPES;

/** Marks stale the live queries of the given scopes, in every book (a master such as the item list is shared). */
export function invalidateLive(qc: QueryClient, ...scopes: LiveScope[]) {
  const names = new Set<string>(scopes.flatMap((s) => LIVE_SCOPES[s]));
  return qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === LIVE && names.has(String(q.queryKey[2])) });
}
