// Targeted refresh after a write: a write marks stale only the live queries that show what it changed, named by the
// third part of their key ([LIVE, book, name, ...]), instead of every live query. A marked query on screen refetches at
// once; one off screen refetches when next shown. Reads stay cached for their staleTime (30 s) in between.
// 0.2.0 step 5-20a (CACHING.md C3): every write names its scopes, the documents' too (orders, receipts, trips, purchases, scans and
// the rest, below); no write marks every live query stale. hooks/noBroadInvalidation.test.ts fails on a broad invalidation outside its
// allow list; hooks/liveScopes.test.tsx holds what each write facade refreshes and what it leaves alone.
// 0.2.0 part 5-20b: the records' trails (components/HistoryPanel.tsx HISTORY_KEY, '<kind>-history') sit in the scopes of the writes
// that change the record (customers, purchases, supplier bills and payments, statutory, settings, trips, guides), and a guide's
// "linked from" list in `guides`; components/historyPanel.test.tsx holds that every trail has a scope.
import type { QueryClient } from '@tanstack/react-query';
import { LIVE } from './useApi';

/** What each master's writes change: every live query that shows it. Add a query's name here when it shows the master. */
export const LIVE_SCOPES = {
  vehicles: ['vehicles-page', 'vehicle', 'vehicle-papers', 'vehicle-maintenance', 'expiring-papers', 'vehicle-history', 'fleet', 'fleet-board', 'transfer-vehicles', 'yards'],
  // 0.1.0 (M15): a yard or staging bay added, changed, removed or brought back
  yards: ['yards', 'yards-page', 'staging-bays', 'fleet-board', 'fleet', 'vehicles-page', 'vehicle', 'transfer-vehicles'],
  // 0.1.0 (M1): a collection owner added, changed, deactivated or brought back
  owners: ['owners-page', 'owner-search'],
  // 0.1.0 (M2): a godown's bin added, changed, deactivated or brought back (a bin's code shows on cards, counts and batches)
  bins: ['godown-bins', 'manage-godowns', 'picking-queue', 'pick-order', 'order-batches', 'near-expiry'],
  items: [
    'item-master',
    'item-name',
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
    'badge-stock-alerts',
    'world-market-links',
    'product-groups',
    'product-requests',
  ],
  // 0.1.0 (M6): a brand, category or group added, renamed, merged or retired: its own lists and pickers (the scan desks' too), and
  // every list of items that names it or filters by it
  taxa: ['taxa', 'item-master', 'item-name', 'items', 'item-search', 'item-picker', 'item', 'item-stock-page', 'alerts-page', 'inventory-alerts', 'price-lists', 'product-groups', 'count-schedules', 'claim-suggestion', 'order-claim-suggestion'],
  // 0.1.0 (M7): a unit added, changed or retired: its own list and pickers (the scan desks' too), and the items measured in it
  units: ['units', 'item-master', 'item-name', 'items', 'item-search', 'item-picker', 'item', 'item-stock-page', 'alerts-page', 'inventory-alerts', 'price-lists', 'product-units', 'order-batches'],
  customers: ['customers', 'customer-name', 'customer', 'customer-search', 'customer-picker', 'customers-without-email', 'customer-prices', 'ledger', 'receivables', 'credit-check', 'owners-page', 'owner-search', 'overview', 'customer-history'],
  // 0.1.0 (M4): a supplier deactivated, brought back or changed by a CSV (pickers, the reorder list, a payment's voucher)
  suppliers: ['suppliers-page', 'supplier-search', 'supplier-record', 'supplier-ledger-page', 'supplier-payment', 'reorder-list', 'reorder-for'],
  // A staff account's name, roles or books: the staff pickers and every name read by id beside a document (hooks/useNames.ts)
  staff: ['staff-directory', 'users', 'staff-name', 'staff-picker'],
  // 0.2.0 part 3: a staff group made, changed, (de)activated, or members added or taken off: the groups, one group and its
  // members (hooks/useStaffGroups.ts); since part 5-8 also a guide's chosen readers and the readers' lists (a guide names staff
  // groups, so who may read one for chosen readers changed)
  staffGroups: ['staff-groups', 'staff-group', 'staff-group-members', 'guide-audience', 'guides', 'guide'],
  // 0.2.0 step 5-11: a customer group made, changed, (de)activated, or customers added or taken off: the groups, one group and
  // its members (hooks/useCustomerGroups.ts), and a notice's preview for a group (who it reaches)
  customerGroups: ['customer-groups', 'customer-group', 'customer-group-members', 'notice-preview', 'customer-history'],
  // 0.1.0 (S2): a change or revoke of the supervisor's credit allowance: the list and what order entry shows as left today
  allowances: ['credit-allowances', 'credit-allowance-left'],
  // 0.1.0 (A9): rate changes marked seen: the log and the menu's unseen count
  rateChanges: ['rate-changes', 'rate-changes-unseen'],
  // 0.1.0: a parked job resumed: the jobs page's status reads (every service)
  jobs: ['jobs'],
  // 0.2.0 piece 9d (M1): a parked message replayed or dismissed: the parked-messages list and the message read on its own
  parkedMessages: ['parked-messages', 'parked-message'],
  // 0.1.0 (A7): a customer's minimum shelf life: the customer as shown, and what order entry reads with it (the batch list
  // marks short batches by it, the price preview holds by it)
  shelfLife: ['customers', 'customer-name', 'customer', 'customer-search', 'customer-picker', 'order-batches', 'price-preview', 'customer-history'],
  // 0.1.0 (A10): a claim tag or untag shows on the order and in its trail, and in the claims report (0.2.0 step 5-20a: the report too,
  // which the broad refresh used to catch)
  claims: ['order', 'audit', 'claims'],
  // 0.1.0 (P8 phase 3, hooks/useEmailActions.ts): the e-mail screens. The editor's own checks and previews (email-validate,
  // email-preview) are keyed by the content they drew, so no write needs to refresh them
  emailMessages: ['email-messages', 'email-message', 'email-message-counts', 'email-message-preview', 'customers-without-email'],
  emailTemplates: ['email-templates', 'email-template', 'email-draft', 'email-versions', 'email-version', 'email-version-preview', 'email-message-preview'],
  emailLayouts: ['email-layouts', 'email-layout', 'email-layout-preview'],
  emailSettings: ['email-settings'],
  // 0.2.0 step 5-12: the copies settings (CC, BCC per message type); a frozen message keeps its own, so nothing else changes
  emailCopies: ['email-copies', 'email-copy'],
  emailBlocked: ['email-suppressions', 'email-opt-outs'],
  notices: ['notices', 'notice-preview'],
  // 0.1.0 (P6e): a price level added, renamed or retired: its pickers, the price lists' columns and what customers' prices say of it
  priceLevels: ['price-levels', 'price-lists', 'price-history', 'customer-products', 'customer-price-rules', 'customer-price-history', 'price-check', 'price-preview'],
  // 0.1.0 (P6e): a customer's prices or rules changed: that customer's screens, order entry's check, and the counts on the lists
  customerPrices: ['customer-prices', 'customer-products', 'customer-price-history', 'customer-price-rules', 'price-refreshes', 'price-lists', 'price-history', 'price-check', 'price-preview', 'customer-history'],
  // 0.1.0 (P6b): anything done on the Tally console: its own lists, the chips on documents and the counts
  tally: ['tally-chip', 'tally-count', 'tally-console', 'tally-sister', 'tally-job', 'tally-jobs', 'tally-differences', 'tally-nightly', 'tally-freshness', 'tally-pull', 'tally-series', 'tally-types', 'tally-connections', 'tally-setup', 'tally-mapping', 'tally-name-fixes', 'tally-missing-ledgers', 'tally-opening-bills', 'tally-number-gaps', 'tally-read-templates', 'tally-connector-versions'],
  // 0.1.0 (P6b): an external app made, disabled, enabled or a key retired
  externalApps: ['external-apps', 'external-app'],
  // Web 0.1.0 (26 Nov 2026): an e-Invoice or e-Way Bill cancelled, retried, extended or moved to another vehicle: the registers,
  // the queues, the document read by id and the order's statutory panel
  statutory: ['statutory-list', 'einvoice', 'eway-bill', 'statutory-docs', 'einvoice-history', 'eway-bill-history', 'statutory-history'],
  // Web 0.1.0: a GSTR-2B imported: the match and the 3B's ITC as per 2B
  gstReturns: ['gstr2b', 'gstr3b', 'statutory-history'],
  // Web 0.1.0 (support-service): a guide made, saved, published or unpublished: the readers' list and page, the manage list,
  // the article, its revisions and its chosen readers (hooks/useGuides.ts)
  guides: ['guides', 'guide', 'guides-manage', 'guide-manage', 'guide-revisions', 'guide-audience', 'guide-feedback', 'guide-sections', 'guide-sections-from', 'guide-find', 'guide-draft-outline', 'guide-draft-section', 'guide-history', 'guide-linked-from', 'guide-revision-sections'],
  // Section 12: a tag made, renamed, (de)activated or merged: the pickers, the manage page, and every list or guide that shows tags
  guideTags: ['guide-tags', 'guide-tags-manage', 'guide-tags-list', 'guides', 'guide', 'guides-manage', 'guide-manage'],
  // 0.2.0 part 5-20b (D2-59 B12): a reader's search followed to a guide (POST /blogs/searches/:id/click) takes it off the managers'
  // "found guides, none opened" list
  guideSearches: ['guide-search-misses'],
  // 0.2.0 piece 13a (hooks/useTallyRequestActions.ts): a receipt reversed (at once, or requested until Tally confirms) or its request
  // withdrawn: the receipt and its list, the bills it reopens (ledger, dues, credit, the customer's outstanding), the cash it gives
  // back (the counter's day, office cash, a collector's cash) and its Tally chip
  // (0.2.0 step 5-20a: a collection recorded too, and the orders whose payment it settles)
  receipts: ['receipts-page', 'receipt', 'ledger', 'receivables', 'credit-check', 'customer', 'customers', 'overview', 'counter-day', 'my-cash', 'handovers', 'my-handovers', 'office-cash', 'office-cash-entries', 'tally-chip', 'order', 'orders-page', 'customer-history'],
  // A supplier payment reversed or its request withdrawn: the payment, the bills it reopens, the supplier's ledger, the counter's
  // expected cash (a cash payment from the counter) and its Tally chip
  supplierPayments: ['supplier-payments-page', 'supplier-payment', 'supplier-bills-page', 'supplier-bill', 'supplier-bills-count', 'supplier-ledger-page', 'suppliers-page', 'counter-day', 'tally-chip', 'bill-history'],
  // A supplier bill entered, accepted, cancelled or its cancel request withdrawn (0.2.0 step 5-20a: the bill writes too), and the
  // suppliers' list, which shows each supplier's payable (as a supplier payment does), never the supplier pickers
  supplierBills: ['supplier-bills-page', 'supplier-bill', 'supplier-bills-count', 'supplier-ledger-page', 'suppliers-page', 'tally-chip', 'bill-history'],
  // An office cash voucher's reversal requested or withdrawn: the summary, the book, the petty badge and the voucher's Tally chip
  officeCash: ['office-cash', 'office-cash-entries', 'badge-petty-waiting', 'tally-chip'],
  // A credit note's reversal or set-off request withdrawn: the notes, the return-flag badge, the customer's ledger and dues, and its Tally chip
  // (0.2.0 step 5-20a: a note raised, set off, approved or rejected too: the invoices it may still credit and their statutory papers)
  creditNotes: ['credit-notes', 'credit-notes-page', 'credit-note', 'badge-credit-note-flags', 'ledger', 'receivables', 'customer', 'tally-chip', 'creditable-invoices', 'invoice-for-credit', 'statutory-list', 'statutory-docs'],

  // ---- 0.2.0 step 5-20a (CACHING.md C3): the documents. Every write names the scopes of what it changed; none refreshes every
  // live query any more (hooks/liveScopes.test.ts holds it). A directory (customers, items, staff, suppliers, godowns, units and the
  // like) and the names read by id refetch only with their own master's scope above, never after a document's write.
  // An order made, changed, priced, approved or refused, picked, checked, sent back or cancelled: the register and its counts, the
  // order and its trail, the queues it moves through (price and credit holds, picking, the discrepancies, dispatch staging, the
  // counter pickups, the crew board), the batches it holds and what credit it leaves the customer
  orders: [
    'orders-page',
    'orders-count',
    'order',
    'audit',
    'overview',
    'price-review',
    'credit-overrides',
    'credit-check',
    'credit-allowance-left',
    'link-order-search',
    'order-claim-suggestion',
    'claim-suggestion',
    'picking-queue',
    'pick-order',
    'picked-page',
    'pick-discrepancies',
    'order-batches',
    'line-batches',
    'dispatch-staging',
    'counter-pickups',
    'crew-board',
    'statutory-docs',
    'tally-chip',
    'tally-count',
  ],
  // An order invoiced or its invoice taken back (a counter sale, a trip released, a stop added on the road, a revoke): what the
  // customer owes, the invoices a credit note may take, the statutory registers, the counter's cash, the Tally chip and the
  // dashboard's figures
  invoices: ['receivables', 'ledger', 'customer', 'credit-check', 'creditable-invoices', 'invoice-for-credit', 'statutory-list', 'einvoice', 'eway-bill', 'statutory-docs', 'counter-day', 'my-cash', 'tally-chip', 'tally-count', 'dashboard'],
  // Stock moved (a sale, a pick, an approved count or stock document, a return, damage, a transfer, goods accepted in): the stock
  // pages, the batches order entry picks from, near expiry, the alerts, an item's movements, the reorder list and the counts due
  stock: ['item-stock-page', 'line-batches', 'order-batches', 'near-expiry', 'alerts-page', 'badge-stock-alerts', 'item-movements', 'reorder-list', 'reorder-for', 'godown-counts', 'stock-take'],
  // The counter opened or closed, or cash handed over: the counter's day, a person's cash, the handovers and office cash
  counter: ['counter-day', 'my-cash', 'handovers', 'my-handovers', 'office-cash', 'office-cash-entries', 'tally-chip'],
  // Cash received from a trip's driver or collector: the trip's own cash as the board, the trip and the driver's run sheet show it
  tripCash: ['trip', 'trips', 'driver-trips', 'trip-history'],
  // A trip made, released, sequenced, loaded, checked, started, delivered or closed, or a stop added, moved, removed or revoked:
  // the boards (dispatch, gate, driver, fleet), the trip, the orders on it and the people on duty
  trips: [
    'trips',
    'trip',
    'driver-trips',
    'loading-trips',
    'badge-loading-trips',
    'dispatch-staging',
    'counter-pickups',
    'override-options',
    'fleet',
    'fleet-board',
    'transfer-vehicles',
    'vehicles-page',
    'vehicle',
    'vehicle-history',
    'staging-bays',
    'crew-board',
    'handovers',
    'my-handovers',
    'order',
    'orders-page',
    'orders-count',
    'overview',
    'audit',
    // 0.2.0 part 5-20b: the trip's and an order's dispatch trails (components/HistoryPanel.tsx)
    'trip-history',
    'order-dispatch-history',
  ],
  // A duty claimed or handed over (a pick, a load check, a trip, an order's billing): the crew board, the handovers and the queues
  // and documents that show who holds the duty
  crew: ['crew-board', 'handovers', 'my-handovers', 'picking-queue', 'pick-order', 'loading-trips', 'badge-loading-trips', 'trip', 'trips', 'driver-trips', 'order', 'orders-page', 'audit', 'trip-history', 'order-dispatch-history'],
  // A purchase order, a receiving note or an incoming sister-company sale moved: their registers and counts, the inspection queue,
  // what a supplier may still bill (unbilled notes, expected lines) and the reorder list
  purchases: [
    'purchase-orders-page',
    'purchase-orders-count',
    'purchase-order',
    'receiving-page',
    'receiving-count',
    'receiving-note',
    'inspection-queue',
    'incoming-page',
    'incoming-count',
    'unbilled-grns',
    'expected-lines',
    'link-bill-search',
    'reorder-list',
    'reorder-for',
    'tally-chip',
    // 0.2.0 part 5-20b: the PO's and the note's trails (components/HistoryPanel.tsx)
    'purchase-order-history',
    'receiving-history',
  ],
  // A scanned document uploaded, read, discarded, converted or linked, or a product request made, changed or decided
  scans: ['scans', 'scans-open', 'scan', 'product-requests-page'],
  // A stock document raised, approved or rejected
  stockDocs: ['stock-docs-page', 'stock-docs-count', 'stock-docs-latest', 'tally-chip'],
  // A count started, saved, submitted, approved or rejected, or a count schedule made or changed
  counts: ['count-schedules', 'count-sheet', 'godown-counts', 'stock-take', 'stock-take-counts'],
  // A return inspected or its flag seen: the returns, the return-flag badge and the credit notes waiting on it
  returns: ['returns-page', 'return', 'badge-credit-note-flags', 'credit-notes', 'credit-notes-page', 'creditable-invoices', 'invoice-for-credit'],
  // Damage logged
  damage: ['damage-page'],
  // A godown transfer made or received: the transfers, the vehicle it travels on and the fleet's boards
  transfers: ['transfers-page', 'transfer', 'transfer-vehicles', 'fleet-board', 'fleet', 'vehicles-page', 'vehicle', 'vehicle-history', 'tally-chip'],
  // The company profile, the invoice numbering or the business rules changed: the settings and what is worked out from them (the
  // credit check, the price preview, near expiry and the batches marked by it)
  settings: ['settings', 'company-rules', 'numbering', 'companies', 'credit-check', 'price-preview', 'near-expiry', 'order-batches', 'statutory-history'],
  // A godown added, changed, (de)activated or moved to the other book
  godowns: ['godowns', 'manage-godowns', 'godown-bins'],
  // A list price set or cancelled, or a price CSV imported: the price lists and history, the item as shown, and the rate log
  listPrices: ['price-lists', 'price-history', 'price-preview', 'customer-products', 'customer-price-history', 'item-master', 'item', 'rate-changes', 'rate-changes-unseen'],
  // A bank or an expense head saved
  cashLists: ['cash-lists'],
  // Opening balances posted, or the book marked live
  opening: ['opening'],
} as const satisfies Record<string, readonly string[]>;

export type LiveScope = keyof typeof LIVE_SCOPES;

/** Marks stale the live queries of the given scopes, in every book (a master such as the item list is shared). */
export function invalidateLive(qc: QueryClient, ...scopes: LiveScope[]) {
  const names = new Set<string>(scopes.flatMap((s) => LIVE_SCOPES[s]));
  return qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === LIVE && names.has(String(q.queryKey[2])) });
}

/**
 * A customer's channel or owner changed, one (billing/CustomerMasterPanel.tsx) or many at once (billing/Customers.tsx): the customer
 * reads (the directory, the ledger, the series it is billed in) and the owners' totals.
 */
export const CUSTOMER_OWNER_SCOPES: readonly LiveScope[] = ['customers', 'owners'];

/** A scan linked to a record entered already (scan/LinkExisting.tsx): the scans, and the order or supplier bill it now sits with. */
export const scanLinkScopes = (to: 'ORDER' | 'PURCHASE_BILL'): readonly LiveScope[] => (to === 'ORDER' ? ['scans', 'orders'] : ['scans', 'supplierBills']);

/** A write facade's refresh: marks stale, once, the live queries of the scopes a write names. */
export type LiveRefresh = (scopes: readonly LiveScope[]) => void;
export const liveRefresh =
  (qc: QueryClient): LiveRefresh =>
  (scopes) =>
    void invalidateLive(qc, ...scopes);
