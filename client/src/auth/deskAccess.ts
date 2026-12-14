// Every permission set the desk screens' checks ask for, in one place: no desk screen types a permission itself
// (rule.md, section 1). Each entry is a set; a check passes when the person holds any one of it (`*` holds them all).
//
// Where the backend has a route for the same action, the set is that route's own (`route(...)`, read from
// src/auth/routes.generated.ts), so a screen asks what the API would. Where the route's permission would let in other
// roles than the screen does today, the entry keeps the screen's answer instead and its comment names the route: the
// owner decides those (the Stage 2 plan lists them).
//
// The main frame's screens, menus and keys use src/auth/access.ts.
import type { Permission } from './permissions.generated';
import { ROUTES, type RouteKey } from './routes.generated';

/** The permissions of one backend route, or of several together. */
function route(...keys: RouteKey[]): readonly Permission[] {
  return [...new Set(keys.flatMap((k) => ROUTES[k].anyOf as readonly Permission[]))];
}

export const DESK_ACCESS = {
  // --- Desks (layouts/Layouts.tsx). The supervisor and the MD view every desk (PRD §1): the MD through the dashboard's
  // permission wherever the desk's own route leaves them out.
  /**
   * Sales desk: new order (POST /orders) and customers & dues (GET /customers, which the MD may read). 0.1.0 (A10): also GET
   * /reports/CLAIMS, so a role holding only reports:claims_view reaches Possible claims on the reports page (its menu shows
   * Reports alone; every other page checks its own reads).
   */
  billingDesk: route('POST /orders', 'GET /customers', 'GET /reports/CLAIMS'),
  /** Purchase desk: GET /purchase/suppliers (not GET /purchase/orders, which the godown also holds). */
  purchaseDesk: route('GET /purchase/suppliers'),
  /** Godown app: GET /inventory/queue; the MD views (not a stock read, which billing also holds). */
  inventoryDesk: route('GET /inventory/queue', 'GET /analytics/dashboard'),
  /** Security app: GET /security/loading-trips; the MD views. */
  securityDesk: route('GET /security/loading-trips', 'GET /analytics/dashboard'),
  /** Driver app: GET /driver/trips; the MD views. */
  driverDesk: route('GET /driver/trips', 'GET /analytics/dashboard'),
  /**
   * Supervisor screens, home on credit approvals: GET /orders/credit-overrides; the MD views. 0.1.0 (S2): also GET
   * /orders/credit-allowances, so a role holding only order:credit_allowance_view reaches Credit allowances. 0.1.0 (step 3):
   * also GET /inventory/jobs (admin:settings:manage or admin:settings:view, the same as the analytics and notification job
   * routes), so a role holding only one of those reaches Jobs; the menu then shows Jobs alone. Web 0.1.0 (support-service): also GET
   * /blogs/manage (blog:post_manage), so a role given only the guides reaches the guides' manage pages under /admin. 16 Dec
   * 2026: also GET /tally/console, so the Accountant reaches Tally sync.
   */
  supervisorDesk: route('GET /orders/credit-overrides', 'GET /analytics/dashboard', 'GET /orders/credit-allowances', 'GET /inventory/jobs', 'GET /blogs/manage', 'GET /tally/console'),
  /** MD dashboard: GET /analytics/dashboard. The desks also let the MD in through it, to view them (each page then checks its own reads). */
  managementDesk: route('GET /analytics/dashboard'),
  /** The supervisor's own menu (approvals, settings, Tally, e-mail; Staff & roles follows ACCESS.staffScreen) and the MD's menu after it: PUT /orders/price-settings. */
  supervisorMenu: route('PUT /orders/price-settings'),

  // --- Rules & settings
  /** Credit, compliance and price rules: PUT /orders/price-settings, PUT /compliance/settings. */
  rulesSettings: route('PUT /orders/price-settings', 'PUT /compliance/settings'),
  /**
   * The settings tabs the MD may view (company master, godowns, owners, price lists, banks): GET /compliance/companies.
   * Their own lists are read more widely (GET /inventory/godowns, /owners, /inventory/price-lists, /office-cash/lists).
   */
  settingsView: route('GET /compliance/companies'),
  /** World Market items tab: GET /inventory/items/world-market. */
  worldMarketView: route('GET /inventory/items/world-market'),
  /** Edit the company master: PUT /compliance/companies/:id. */
  companyMaster: route('PUT /compliance/companies/:id'),
  /** Add, edit and move godowns: POST /inventory/godowns, PUT /inventory/godowns/:id, POST /inventory/godowns/:id/move. */
  godownsEdit: route('POST /inventory/godowns', 'PUT /inventory/godowns/:id', 'POST /inventory/godowns/:id/move'),
  /** A godown's bins (0.1.0, M2): the list, and adding, changing, deactivating and bringing one back. */
  binsView: route('GET /inventory/godowns/:id/bins'),
  binsEdit: route('POST /inventory/godowns/:id/bins', 'PUT /inventory/bins/:id', 'POST /inventory/bins/:id/deactivate', 'POST /inventory/bins/:id/reactivate'),
  /** Link World Market items: POST /inventory/items/:id/world-market/link, /confirm, /unlink. */
  worldMarketEdit: route('POST /inventory/items/:id/world-market/link', 'POST /inventory/items/:id/world-market/confirm', 'POST /inventory/items/:id/world-market/unlink'),
  /** Mark an item dormant or active: PUT /inventory/items/:id/dormant. */
  itemDormant: route('PUT /inventory/items/:id/dormant'),
  /** Opening balances: POST /customers/opening/post, POST /inventory/opening/import, POST /purchase/suppliers/opening/post. */
  openingBalances: route('POST /customers/opening/post', 'POST /inventory/opening/import', 'POST /purchase/suppliers/opening/post'),
  /** Document numbering: PUT /compliance/numbering. */
  numbering: route('PUT /compliance/numbering'),
  /** Banks and expense heads: PUT /office-cash/banks, PUT /office-cash/heads. */
  cashLists: route('PUT /office-cash/banks', 'PUT /office-cash/heads'),
  /** Tally sync: the settings tab, the console and the "not yet in Tally" count: GET /tally/console, GET /tally/not-yet. */
  tallyView: route('GET /tally/console', 'GET /tally/not-yet'),
  /** Run the Tally sync: POST /tally/send-next and the console's other actions. */
  tallyRun: route('POST /tally/send-next', 'POST /tally/pause', 'PUT /tally/mapping'),
  /** External apps (0.1.0, P6b): the Tally connector of each Tally PC, GET and POST /auth/external-clients. */
  externalApps: route('GET /auth/external-clients', 'POST /auth/external-clients'),
  /** Link a collection owner to a person: PUT /owners/:id/staff. */
  ownerStaffLink: route('PUT /owners/:id/staff'),
  /** The owner master (0.1.0, M1): POST /owners, PUT /owners/:id, POST /owners/:id/deactivate and /reactivate. */
  ownerManage: route('POST /owners', 'PUT /owners/:id', 'POST /owners/:id/deactivate', 'POST /owners/:id/reactivate'),
  /** Mark a customer as the sister company's ledger (0.1.0, M3): PUT /customers/:id/sister-company. */
  customerSister: route('PUT /customers/:id/sister-company'),
  /** Assign customers to a collection owner: PUT /customers/owner. */
  ownerAssign: route('PUT /customers/owner'),
  /** Force a waiting handover: POST /staff/handovers/:id/force. */
  handoverForce: route('POST /staff/handovers/:id/force'),
  /** Hand a duty over or take one over; the MD's role holds no handover: POST /staff/handovers. */
  handoverDuties: route('POST /staff/handovers'),
  /** Anyone but the MD, where the screens keep the MD out (editing a customer's e-mail, collecting driver cash). No route asks
   *  this: POST /staff/handovers' permission is the one every role but the MD's holds. */
  notTheMd: route('POST /staff/handovers'),

  // --- Approvals
  /** Approve or reject a credit note: POST /receivables/credit-notes/:id/approve, /reject. Also, on the supervisor's queue,
   *  acknowledge goods credited but not received (POST /inventory/returns/:id/acknowledge asks customer:return_flag_ack,
   *  which billing holds too). */
  creditNoteDecide: route('POST /receivables/credit-notes/:id/approve', 'POST /receivables/credit-notes/:id/reject'),
  /** Set credit against bills: POST /receivables/credit-notes/:id/set-off. */
  creditNoteSetOff: route('POST /receivables/credit-notes/:id/set-off'),
  /** Acknowledge goods credited but not received, from the credit note: POST /inventory/returns/:id/acknowledge. */
  returnFlagAck: route('POST /inventory/returns/:id/acknowledge'),
  /** Approve or reject a stock document: POST /stock-docs/:id/approve, /reject. */
  stockDocDecide: route('POST /stock-docs/:id/approve', 'POST /stock-docs/:id/reject'),
  /** Approve or reject petty cash above the limit: POST /office-cash/petty/:id/approve, /reject. */
  pettyDecide: route('POST /office-cash/petty/:id/approve', 'POST /office-cash/petty/:id/reject'),
  /** Approve or reject prices: POST /orders/:id/price-approve, /price-reject. */
  priceDecide: route('POST /orders/:id/price-approve', 'POST /orders/:id/price-reject'),
  /** Stock-take schedules and adjustments: GET /inventory/stocktake/overview, POST /inventory/stocktake/schedules,
   *  PUT /inventory/stocktake/schedules/:id/active, POST /inventory/stocktake/counts/:id/approve, /reject. */
  stocktakeManage: route('GET /inventory/stocktake/overview', 'POST /inventory/stocktake/schedules', 'PUT /inventory/stocktake/schedules/:id', 'PUT /inventory/stocktake/schedules/:id/active', 'POST /inventory/stocktake/counts/:id/approve', 'POST /inventory/stocktake/counts/:id/reject'),
  /** Approve or reject a purchase order above the limit: POST /purchase/orders/:id/approve, /reject. */
  poDecide: route('POST /purchase/orders/:id/approve', 'POST /purchase/orders/:id/reject'),
  /** Accept a supplier bill's differences: POST /payables/bills/:id/accept-difference. */
  billAcceptDifference: route('POST /payables/bills/:id/accept-difference'),
  /** Change a trip on the road: POST /dispatch/trips/:id/add-stop, POST /dispatch/orders/:id/remove-stop, /move-stop. */
  tripOverride: route('POST /dispatch/trips/:id/add-stop', 'POST /dispatch/orders/:id/remove-stop', 'POST /dispatch/orders/:id/move-stop'),
  /** Yards, and correcting a vehicle's yard: POST /fleet/yards, PUT /fleet/yards/:id, POST /fleet/yards/:id/deactivate and /reinstate, POST /fleet/vehicles/:id/location. */
  yardManage: route('POST /fleet/yards', 'PUT /fleet/yards/:id', 'POST /fleet/yards/:id/deactivate', 'POST /fleet/yards/:id/reinstate', 'POST /fleet/vehicles/:id/location'),
  /** The vehicle master: add, edit, retire, the workshop and the papers (logistics:vehicle_manage, the supervisor's). */
  vehicleManage: route('POST /fleet/vehicles', 'PUT /fleet/vehicles/:id', 'POST /fleet/vehicles/:id/retire', 'POST /fleet/vehicles/:id/maintenance', 'POST /fleet/vehicles/:id/documents'),
  // The item master: edit an item, import the CSV (product:master_manage; purchase and the supervisor)
  itemMasterManage: route('PUT /inventory/items/:id', 'POST /inventory/items/import'),
  /** 0.1.0 (M10): an item's Tally names in the open book: PUT /inventory/items/:id/tally-names (admin:settings:manage). */
  itemTallyNames: route('PUT /inventory/items/:id/tally-names'),
  /** 0.1.0 (M6, M7): brands, categories, product groups and units, the same for both books (product:master_manage). */
  itemListsManage: route('POST /inventory/taxa', 'PUT /inventory/taxa/:id', 'POST /inventory/taxa/:id/merge', 'POST /inventory/taxa/:id/deactivate', 'POST /inventory/taxa/:id/reactivate', 'POST /inventory/units', 'PUT /inventory/units/:id', 'POST /inventory/units/:id/deactivate', 'POST /inventory/units/:id/reactivate'),
  /** Read brands, categories and groups, for a picker or a filter: GET /inventory/taxa. */
  taxaRead: route('GET /inventory/taxa'),

  // --- Customers and cash
  /** A customer's channel and e-mail address: PUT /customers/:id/channel, PUT /customers/:id/email. */
  customerManage: route('PUT /customers/:id/channel', 'PUT /customers/:id/email'),
  /** The customer master: add, edit, export and import (customer:manage). */
  customerMasterManage: route('POST /customers', 'PATCH /customers/:id', 'POST /customers/import'),
  /**
   * 0.1.0 (S2, D-C2): a customer's credit days, cycle and limit, through PUT /customers/:id/credit-terms
   * (customer:credit_terms_manage). The same permission lets the customer forms and the import send the credit fields.
   */
  creditTermsManage: route('PUT /customers/:id/credit-terms'),
  /** 0.1.0 (A7, D-B7): a customer's minimum shelf life, with a reason: PUT /customers/:id/shelf-life (customer:shelf_life_manage). */
  shelfLifeManage: route('PUT /customers/:id/shelf-life'),
  /** 0.1.0 (M3): deactivate and reactivate a customer, with a reason: POST /customers/:id/deactivate and /reactivate. */
  customerStatus: route('POST /customers/:id/deactivate', 'POST /customers/:id/reactivate'),
  /** Read customers, for a customer picker (the price lists' Customer prices tab): GET /customers. */
  customerRead: route('GET /customers'),
  /**
   * 0.2.0 step 5-11: customer groups. The list and one group (GET /customers/groups, /:id) are open to customer:read too, for a
   * notice's group picker and the screen's read-only view; the members (GET /customers/groups/:id/members) and every write are
   * customer:group_manage.
   */
  customerGroupsView: route('GET /customers/groups'),
  customerGroupMembers: route('GET /customers/groups/:id/members'),
  customerGroupsManage: route(
    'POST /customers/groups', 'PATCH /customers/groups/:id', 'POST /customers/groups/:id/deactivate', 'POST /customers/groups/:id/reactivate',
    'POST /customers/groups/:id/members', 'POST /customers/groups/:id/members/remove', 'POST /customers/groups/:id/members/from-filters',
  ),
  /** A customer group's statements of a finished month: POST /notices/statements (email:notice_send). */
  statementsSend: route('POST /notices/statements'),
  /** Record cash to the MD: POST /office-cash/cash-to-md. */
  cashToMd: route('POST /office-cash/cash-to-md'),
  /** Close the cash counter: POST /counter/close (its guard). The service also asks cash_desk:reconcile BY NAME (DESK_BY_NAME.cashDesk). */
  counterClose: route('POST /counter/close'),
  /** Record a Contra: POST /office-cash/contra. */
  contra: route('POST /office-cash/contra'),
  /** Product shorthands: PUT /inventory/items/:id/shortcode. */
  shortcodes: route('PUT /inventory/items/:id/shortcode'),

  // --- Customer and staff e-mail (P8, the template engine; modules/email)
  /** E-mail settings: the sender, the reply-to, the link allow-list, the reminders, pause and resume (email:settings_manage). */
  emailSettings: route('GET /email/settings', 'PUT /email/settings', 'POST /email/settings/pause', 'POST /email/settings/resume'),
  /** 0.2.0 step 5-12: CC and BCC copies per message type, every route behind email:settings_manage. */
  emailCopies: route('GET /email/copies', 'GET /email/copies/:id', 'POST /email/copies', 'PUT /email/copies/:id', 'DELETE /email/copies/:id'),
  /** Templates and layouts: list, drafts, previews, versions, restore, test sends, details (email:template_manage). */
  emailTemplates: route('GET /email/templates', 'PUT /email/templates/:key/draft', 'PATCH /email/templates/:key', 'GET /email/layouts', 'PATCH /email/layouts/:key'),
  /** Publish a draft as the live version, and archive or delete a custom template: the checker's permission (email:template_publish). */
  emailPublish: route('POST /email/templates/:key/publish', 'DELETE /email/templates/:key'),
  /** Queue an e-mail again, resend one, cancel one still queued, check reminders now (email:outbox_manage). */
  emailQueue: route('POST /email/messages/requeue', 'POST /email/messages/run-scheduled', 'POST /email/messages/:id/resend', 'POST /email/messages/:id/cancel'),
  /** The live notice send: POST /notices asks email:notice_send (billing and the supervisor). */
  noticeSend: route('POST /notices'),
  /** Read the outbox and one frozen message: GET /email/messages, GET /email/messages/:id (email:outbox_view). */
  emailOutbox: route('GET /email/messages', 'GET /email/messages/:id'),
  /** Addresses that bounced: GET /email/suppressions (email:outbox_view or email:outbox_manage). */
  emailSuppressionsView: route('GET /email/suppressions'),
  /** Let a suppressed address get e-mail again, with a reason: DELETE /email/suppressions/:id (email:outbox_manage). */
  emailSuppressionRemove: route('DELETE /email/suppressions/:id'),
  /** Customers' notice opt-outs, read and changed with a reason: GET /email/opt-outs, PUT /email/opt-outs/:customerId (customer:manage or email:outbox_manage). */
  emailOptOuts: route('GET /email/opt-outs', 'PUT /email/opt-outs/:customerId'),

  // --- Prices and cost
  /** Edit price lists: PUT /inventory/price-lists/:itemId, POST /inventory/price-lists/import, DELETE .../scheduled. */
  priceListEdit: route('PUT /inventory/price-lists/:itemId', 'POST /inventory/price-lists/import', 'DELETE /inventory/price-lists/:itemId/scheduled'),
  /** Customer prices: PUT /customers/:id/prices, one or many rows set or taken off (the one-item routes went in 0.2.0 step 5-13). */
  customerPrices: route('PUT /customers/:id/prices'),
  /** Price levels (0.1.0, P6e): POST and PUT /inventory/price-levels, deactivate and reactivate. */
  priceLevelManage: route('POST /inventory/price-levels', 'PUT /inventory/price-levels/:id'),
  /** Resume a stopped price update (0.1.0, P6e): POST /customer-price-jobs/refreshes/:id/resume. */
  priceRefreshResume: route('POST /customer-price-jobs/refreshes/:id/resume'),
  /** See cost and margin: GET /orders/:id/price-review. */
  seeCost: route('GET /orders/:id/price-review'),

  // --- Purchase
  /** Add and edit suppliers: POST /purchase/suppliers, PUT /purchase/suppliers/:id. */
  supplierManage: route('POST /purchase/suppliers', 'PUT /purchase/suppliers/:id'),
  /** 0.1.0 (M4): deactivate and bring back a supplier; the suppliers' CSV (export, sample, import). */
  supplierRetire: route('POST /purchase/suppliers/:id/deactivate', 'POST /purchase/suppliers/:id/reactivate'),
  supplierCsv: route('GET /purchase/suppliers/export.csv', 'POST /purchase/suppliers/import/preview', 'POST /purchase/suppliers/import'),
  /** Raise, submit, send, cancel and short-close purchase orders: POST /purchase/orders and its actions. */
  poWork: route('POST /purchase/orders', 'POST /purchase/orders/:id/submit', 'POST /purchase/orders/:id/send', 'POST /purchase/orders/:id/cancel', 'POST /purchase/orders/:id/short-close'),
  /** Reassign a receiving inspection: POST /purchase/receiving/:id/reassign. */
  grnReassign: route('POST /purchase/receiving/:id/reassign'),
  /** Receive the sister company's invoice: POST /purchase/incoming/:id/receive. */
  incomingReceive: route('POST /purchase/incoming/:id/receive'),
  /** Record goods arrived: POST /purchase/receiving/arrival. */
  grnArrival: route('POST /purchase/receiving/arrival'),
  /** Enter or cancel a supplier bill: POST /payables/bills, POST /payables/bills/:id/cancel. */
  billWork: route('POST /payables/bills', 'POST /payables/bills/:id/cancel'),
  /** Pay a supplier: POST /payables/payments. */
  supplierPay: route('POST /payables/payments'),
  /** Approve or reject a new product: POST /products/requests/:id/approve, /reject. */
  productDecide: route('POST /products/requests/:id/approve', 'POST /products/requests/:id/reject'),
  /** The requester corrects or withdraws their own waiting request (0.2.0 piece 9d): PUT /products/requests/:id, .../withdraw. */
  productRequestOwn: route('PUT /products/requests/:id', 'POST /products/requests/:id/withdraw'),

  // --- Scan desks. Each kind's whole desk (scan, convert, discard, ask for products) follows its conversion route; the
  // upload, discard and product-request routes ask other permissions (the Stage 2 plan lists them).
  /** Scanned customer orders: POST /documents/:id/convert-order. */
  scanCustomerOrders: route('POST /documents/:id/convert-order'),
  /** Scanned supplier bills: POST /documents/:id/convert-bill. */
  scanSupplierBills: route('POST /documents/:id/convert-bill'),
  /** Stock adjustments & write-offs: the supervisor and the MD. The backend's registry asks pricing:cost_view, which purchase holds too. */
  reportStockDocs: ['reports:executive_dashboard'],
  /** PO ledger, purchase register, payables ageing, supplier payments. */
  reportPurchase: ['reports:purchase_view'],
  /** Margin by item, brand or customer. */
  reportMargin: ['reports:margin_view'],
  /** Credit notes register. */
  reportCreditNotes: ['customer:credit_note_view'],
  /** Office cash book, petty cash by head. */
  reportOfficeCash: ['office_cash:view'],

  // --- Purchase, management and staff screens (review 19 Nov 2026: U1, U2, U3, U11, U15). A link or a click opens a page
  // only for a person who may read the route that fills it, so each "...View" entry is the read route of the page behind it.
  /** Enter the sister company's invoice as the supplier bill: POST /purchase/incoming/:id/bill. */
  incomingBill: route('POST /purchase/incoming/:id/bill'),
  /** The item catalogue (a PO's items, an incoming invoice's products, the stock ledger, product codes): GET /inventory/items. */
  itemsView: route('GET /inventory/items'),
  /** The godowns (where a PO or an incoming invoice is received): GET /inventory/godowns. */
  godownsView: route('GET /inventory/godowns'),
  /** The orders register and one order (billing's Orders, the order detail): GET /orders, GET /orders/:id. */
  ordersView: route('GET /orders', 'GET /orders/:id'),
  /** Billing's counter closing: GET /counter/day. */
  counterView: route('GET /counter/day'),
  /** Billing's dispatch board and a trip's manifest: GET /dispatch/trips, GET /dispatch/trips/:id. */
  tripsView: route('GET /dispatch/trips', 'GET /dispatch/trips/:id'),
  /** Receipts, the register and one receipt: GET /receivables/receipts. */
  receiptsView: route('GET /receivables/receipts'),
  /** Customers & dues: GET /receivables. */
  receivablesView: route('GET /receivables'),
  /** A customer's ledger: GET /customers/:id/ledger. */
  customerLedgerView: route('GET /customers/:id/ledger'),
  /** A supplier's ledger: GET /purchase/suppliers/:id/ledger. */
  supplierLedgerView: route('GET /purchase/suppliers/:id/ledger'),
  /** The fleet board: GET /fleet/board. */
  fleetBoardView: route('GET /fleet/board'),
  /** The activity log: GET /activity. */
  activityView: route('GET /activity'),
  /** One purchase order: GET /purchase/orders/:id. */
  poView: route('GET /purchase/orders/:id'),
  /** Receiving notes, the list and one note: GET /purchase/receiving, GET /purchase/receiving/:id. */
  grnView: route('GET /purchase/receiving', 'GET /purchase/receiving/:id'),
  /** Supplier bills, the list and one bill: GET /payables/bills, GET /payables/bills/:id. */
  billsView: route('GET /payables/bills', 'GET /payables/bills/:id'),
  /** Supplier payments: GET /payables/payments. */
  paymentsView: route('GET /payables/payments'),
  /** A scanned document: GET /documents/:id. */
  scanView: route('GET /documents/:id'),
  /** New product requests: GET /products/requests. */
  productRequestsView: route('GET /products/requests'),
  /** Notices to customers: GET /notices. */
  noticesView: route('GET /notices'),
  /** Credit notes, the register and one note: GET /receivables/credit-notes, GET /receivables/credit-notes/:id. */
  creditNotesView: route('GET /receivables/credit-notes', 'GET /receivables/credit-notes/:id'),
  /** Stock documents: GET /stock-docs. */
  stockDocsView: route('GET /stock-docs'),
  /** The office cash book: GET /office-cash. */
  officeCashView: route('GET /office-cash'),
  /** The GST returns tab on the reports: GET /compliance/gst/gstr-1/summary. */
  gstReturns: route('GET /compliance/gst/gstr-1/summary'),
  /** Claim a pick or a load check: POST /staff/duty/claim (the duty's own permission is also checked by name: DESK_BY_NAME). */
  dutyClaim: route('POST /staff/duty/claim'),
  /** Accept or decline a handover asked of you: POST /staff/handovers/:id/accept, POST /staff/handovers/:id/decline. */
  handoverAnswer: route('POST /staff/handovers/:id/accept', 'POST /staff/handovers/:id/decline'),

  // --- Godown, gate, driver and scan writes (review 19 Nov 2026: P4, P12). Each is the route the form or button calls.
  /** Quarantine damaged or expired stock (the damage logger, an alert's Quarantine): POST /inventory/damage-log. */
  damageLog: route('POST /inventory/damage-log'),
  /** Dispatch a godown transfer and confirm it received: POST /inventory/transfers, POST /inventory/transfers/:id/receive. */
  transferWork: route('POST /inventory/transfers', 'POST /inventory/transfers/:id/receive'),
  /** Verify a pick: POST /inventory/orders/:id/verify. */
  pickVerify: route('POST /inventory/orders/:id/verify'),
  /** Picked, not yet released (the picking queue's own permission, so the godown needs no order:read): GET /inventory/picked. */
  pickedView: route('GET /inventory/picked'),
  /** Send a picked order back to the godown for a recheck: POST /orders/:id/recheck. */
  orderRecheck: route('POST /orders/:id/recheck'),
  /** Start and close a trip with the odometer: POST /driver/trips/:id/start, POST /driver/trips/:id/complete. */
  tripOdometer: route('POST /driver/trips/:id/start', 'POST /driver/trips/:id/complete'),
  /** Submit a proof of delivery: POST /driver/orders/:id/deliver. */
  deliverOrder: route('POST /driver/orders/:id/deliver'),
  /** Upload a scan: POST /documents (the kind's own permission is checked as well: domain/scan.ts SCAN_DESK). */
  scanUpload: route('POST /documents'),
  /** Take cash or UPI at a delivery. No route asks it alone: driver.service.ts assertCollectionPermissions (POST /driver/orders/:id/deliver). */
  deliveryCash: ['delivery:cash_collect'],
  /** Take a cheque at a delivery. No route asks it alone: driver.service.ts assertCollectionPermissions (POST /driver/orders/:id/deliver). */
  deliveryCheque: ['delivery:cheque_photo_upload'],

  // --- Billing and documents writes and reads (review 19 Nov 2026: B1, B3, B5, B10, B16). Each is the route the control calls.
  /** The supervisor's credit approvals page (billing's attention chip links there only for those who may read it): GET /orders/credit-overrides. */
  creditOverridesView: route('GET /orders/credit-overrides'),
  /**
   * 0.1.0 (S2): the supervisor's credit allowances, to read: GET /orders/credit-allowances (order:credit_override, or the MD's
   * order:credit_allowance_view).
   */
  creditAllowancesView: route('GET /orders/credit-allowances'),
  /** 0.1.0 (S2): change or revoke an allowance, with a reason: PUT /orders/credit-allowances/:id, POST /orders/credit-allowances/:id/revoke. */
  creditAllowanceManage: route('PUT /orders/credit-allowances/:id', 'POST /orders/credit-allowances/:id/revoke'),
  /** 0.1.0 (S2): what a customer's allowance has left today, on order entry and the order: GET /orders/credit-allowances/left. */
  creditAllowanceLeft: route('GET /orders/credit-allowances/left'),
  /** 0.1.0 (A7): order entry's batch picker on a line: GET /inventory/order-batches (order:create or inventory:stock_read). */
  orderBatches: route('GET /inventory/order-batches'),
  /** 0.1.0 (A7): on a WRONG_BATCH line, take the picked batch or pick again: POST /orders/:id/lines/:lineId/use-picked-batch, /pick-again. */
  wrongBatchResolve: route('POST /orders/:id/lines/:lineId/use-picked-batch', 'POST /orders/:id/lines/:lineId/pick-again'),
  /** 0.1.0 (A8): billing's near-expiry list: GET /inventory/near-expiry (inventory:stock_read, order:create or inventory:pick_verify). */
  nearExpiryView: route('GET /inventory/near-expiry'),
  /**
   * 0.1.0 (A10): tag and untag an invoiced sale or a line for a claim, with the line's supplier prefill: POST and DELETE
   * /orders/:id/claim and /orders/:id/lines/:lineId/claim, GET .../claim-suggestion (order:claim_tag).
   */
  claimTag: route('POST /orders/:id/claim', 'DELETE /orders/:id/claim', 'POST /orders/:id/lines/:lineId/claim', 'DELETE /orders/:id/lines/:lineId/claim', 'GET /orders/:id/lines/:lineId/claim-suggestion'),
  /** Collect a payment against old bills: POST /receivables/collections. */
  receivablesCollect: route('POST /receivables/collections'),
  /** Save a draft order, or open one in order entry to save it again: POST /orders. */
  orderDraftSave: route('POST /orders'),
  /** Edit a submitted order, or re-submit a flagged one: PUT /orders/:id/adjust. */
  orderAdjust: route('PUT /orders/:id/adjust'),
  /** Cancel an order: POST /orders/:id/cancel. */
  orderCancel: route('POST /orders/:id/cancel'),
  /** Revoke an order from a loading truck: POST /orders/:id/revoke. */
  orderRevoke: route('POST /orders/:id/revoke'),
  /** The instant counter sale: POST /orders/counter-sale. */
  counterSale: route('POST /orders/counter-sale'),
  /** Assign staged orders to a vehicle: POST /dispatch/trips. */
  tripAssign: route('POST /dispatch/trips'),
  /** Release a load-checked trip: POST /dispatch/trips/:id/release. */
  tripRelease: route('POST /dispatch/trips/:id/release'),
  /** The server's tax invoice PDF: GET /compliance/invoices/:id/pdf. */
  taxInvoicePdf: route('GET /compliance/invoices/:id/pdf'),
  /** Find an order's e-Invoice: GET /compliance/einvoices. */
  einvoiceView: route('GET /compliance/einvoices'),
  /** The server's e-Invoice PDF: GET /compliance/einvoices/:id/pdf. */
  einvoicePdf: route('GET /compliance/einvoices/:id/pdf'),
  /** Find an order's e-Way Bill: GET /compliance/eway-bills. */
  ewayView: route('GET /compliance/eway-bills'),
  /** The server's e-Way Bill PDF: GET /compliance/eway-bills/:id/pdf. */
  ewayPdf: route('GET /compliance/eway-bills/:id/pdf'),
  // 0.2.0 9c (D2-48): each printed document is its owner's one PDF; a button shows only to those its route lets through
  /** A receipt (counter, delivery or collection): GET /receivables/receipts/:id/pdf. */
  receiptPdf: route('GET /receivables/receipts/:id/pdf'),
  /** A customer's statement, of account for a period or of open bills: GET /customers/:id/statement/pdf. */
  customerStatementPdf: route('GET /customers/:id/statement/pdf'),
  /** An office cash voucher (petty cash, cash to MD, Contra, cash refund): GET /office-cash/vouchers/:kind/:id/pdf. */
  officeCashVoucherPdf: route('GET /office-cash/vouchers/:kind/:id/pdf'),
  /** A purchase order: GET /purchase/orders/:id/pdf; it also needs `purchaseOrderCost`. */
  purchaseOrderPdf: route('GET /purchase/orders/:id/pdf'),
  /** The PO's prices are cost: the route refuses its PDF without pricing:cost_view (procurement's canSeeCost). */
  purchaseOrderCost: ['pricing:cost_view'],
  /** A supplier payment voucher: GET /payables/payments/:id/pdf. */
  supplierPaymentPdf: route('GET /payables/payments/:id/pdf'),
  /** A stock transfer's delivery challan: GET /inventory/transfers/:id/challan/pdf. */
  transferChallanPdf: route('GET /inventory/transfers/:id/challan/pdf'),
  /** A customer's own prices (order entry prices the lines with them): GET /customers/:id/prices. */
  customerPricesView: route('GET /customers/:id/prices'),
  /** Send a staff notification: POST /notifications. */
  notificationSend: route('POST /notifications'),
  /** Read every staff notification sent (the audit list): GET /notifications. */
  notificationAudit: route('GET /notifications'),

  // --- Release 0.1.0, step 3 (A6 to A10): the godown, purchase, supervisor and report screens of builder W2
  /** An item's batches at a godown, for the pick's "wrong batch" choice: GET /inventory/batches. */
  batchesView: route('GET /inventory/batches'),
  // The near-expiry list's read is nearExpiryView (above, with the billing desk's entries)
  /**
   * The neutral /near-expiry link's billing side: billing's own work, POST /orders (order:create), which the NEAR_EXPIRY and
   * LAST_DAY notes are sent to. The godown side is the godown desk's gate with a read of its alerts page (desks/nearExpiryRoute.ts).
   */
  nearExpiryBilling: route('POST /orders'),
  /** The godown side's own work: POST /inventory/orders/:id/verify (inventory:pick_verify), which LAST_DAY and EXPIRED notes reach. */
  nearExpiryGodown: route('POST /inventory/orders/:id/verify'),
  /** Supervisor > Rate changes (A9), the list and the menu's unseen count: GET /inventory/rate-changes. */
  rateChangesView: route('GET /inventory/rate-changes', 'GET /inventory/rate-changes/unseen-count'),
  /** Mark rate changes seen: POST /inventory/rate-changes/seen (pricing:rate_changes_ack). */
  rateChangesAck: route('POST /inventory/rate-changes/seen'),
  /** Supervisor > Jobs, each service's status: GET /inventory/jobs, /analytics/jobs, /notifications/jobs, /customer-price-jobs (web 0.1.0). */
  jobsView: route('GET /inventory/jobs', 'GET /analytics/jobs', 'GET /notifications/jobs', 'GET /customer-price-jobs'),
  /** Resume a parked cursor or chunk (admin:settings:manage): inventory's and analytics' routes, notification's licence cursor and the price jobs' cursor. */
  jobsResume: route('POST /inventory/jobs/:runId/cursors/:partition/resume', 'POST /inventory/jobs/:runId/chunks/:startKey/resume', 'POST /analytics/jobs/:runId/cursors/:partition/resume', 'POST /analytics/jobs/:runId/chunks/:startKey/resume', 'POST /notifications/jobs/:runId/cursors/:partition/resume', 'POST /customer-price-jobs/:runId/cursors/:partition/resume'),
  /**
   * Supervisor > Parked messages (0.2.0 piece 9d, M1): each Kafka-consuming service's list and message, GET /<prefix>/failed-events
   * and /:id (admin:settings:view or :manage; the same in all 11, as the screen's test checks).
   */
  parkedMessagesView: route(
    'GET /analytics/failed-events', 'GET /auth/failed-events', 'GET /compliance/failed-events', 'GET /documents/failed-events', 'GET /inventory/failed-events', 'GET /logistics/failed-events',
    'GET /notifications/failed-events', 'GET /orders/failed-events', 'GET /payables/failed-events', 'GET /receivables/failed-events', 'GET /tally/failed-events',
  ),
  /** Replay or dismiss a parked message: POST /<prefix>/failed-events/:id/replay and /dismiss (admin:settings:manage, in all 11). */
  parkedMessagesManage: route(
    'POST /analytics/failed-events/:id/replay', 'POST /auth/failed-events/:id/replay', 'POST /compliance/failed-events/:id/replay', 'POST /documents/failed-events/:id/replay',
    'POST /inventory/failed-events/:id/replay', 'POST /logistics/failed-events/:id/replay', 'POST /notifications/failed-events/:id/replay', 'POST /orders/failed-events/:id/replay',
    'POST /payables/failed-events/:id/replay', 'POST /receivables/failed-events/:id/replay', 'POST /tally/failed-events/:id/replay',
    'POST /analytics/failed-events/:id/dismiss', 'POST /auth/failed-events/:id/dismiss', 'POST /compliance/failed-events/:id/dismiss', 'POST /documents/failed-events/:id/dismiss',
    'POST /inventory/failed-events/:id/dismiss', 'POST /logistics/failed-events/:id/dismiss', 'POST /notifications/failed-events/:id/dismiss', 'POST /orders/failed-events/:id/dismiss',
    'POST /payables/failed-events/:id/dismiss', 'POST /receivables/failed-events/:id/dismiss', 'POST /tally/failed-events/:id/dismiss',
  ),
  /** Resume a parked broadcast: POST /notifications/:id/resume (notification:broadcast). */
  broadcastResume: route('POST /notifications/:id/resume'),
  /** Resume a parked customer notice: POST /notices/:id/resume (email:notice_send). */
  noticeResume: route('POST /notices/:id/resume'),
  /** The Possible claims report (A10): GET /reports/CLAIMS and its CSV (reports:claims_view). */
  claimsView: route('GET /reports/CLAIMS', 'GET /reports/CLAIMS/export.csv'),

  // --- Web 0.1.0 (26 Nov 2026): the screens for the routes the web had none for. Each is the route the screen calls.
  /** The staff audit log: GET /staff/audit (audit:trail_view). */
  staffAuditView: route('GET /staff/audit'),
  /** Day-end figures: GET /analytics/snapshots (reports:executive_dashboard). */
  snapshotsView: route('GET /analytics/snapshots'),
  /** The cost types of day-end figures (margin, stock value): snapshot.service.ts canSeeMargin. */
  snapshotCost: ['pricing:cost_view', 'reports:margin_view'],
  /** Reverse an office cash voucher with a reason: POST /office-cash/:id/reverse (office_cash:reverse). */
  officeCashReverse: route('POST /office-cash/:id/reverse'),
  // 0.2.0 piece 13a (D2-49 amended): the receipt and supplier payment undo, and each withdraw of a request that waits for Tally
  // (each behind its action's own permission, as the route asks)
  /** Reverse a collection receipt with a reason: POST /receivables/receipts/:id/reverse (receivables:receipt_reverse). */
  receiptReverse: route('POST /receivables/receipts/:id/reverse'),
  /** Withdraw a receipt's reversal not yet handed to Tally: POST /receivables/receipts/:id/tally-request/withdraw. */
  receiptRequestWithdraw: route('POST /receivables/receipts/:id/tally-request/withdraw'),
  /** Reverse a supplier payment with a reason: POST /payables/payments/:id/reverse (purchase:voucher_reverse). */
  supplierPaymentReverse: route('POST /payables/payments/:id/reverse'),
  /** Withdraw a payment's reversal not yet handed to Tally: POST /payables/payments/:id/tally-request/withdraw. */
  supplierPaymentRequestWithdraw: route('POST /payables/payments/:id/tally-request/withdraw'),
  /** Withdraw a bill's cancel not yet handed to Tally: POST /payables/bills/:id/tally-request/withdraw (the cancel's permission). */
  billRequestWithdraw: route('POST /payables/bills/:id/tally-request/withdraw'),
  /** Withdraw a voucher's reversal not yet handed to Tally: POST /office-cash/:id/tally-request/withdraw (office_cash:reverse). */
  officeCashRequestWithdraw: route('POST /office-cash/:id/tally-request/withdraw'),
  /** A credit note's reversal (customer:credit_note_reverse); its button stays hidden until the Credit Note is proven in T0. */
  creditNoteReverse: route('POST /receivables/credit-notes/:id/reverse'),
  /** Scan review: approve what was read and link it to an entry made already (document:ocr_approve). */
  scanVerifyLink: route('POST /documents/:id/verify', 'POST /documents/:id/link'),
  /** The pick discrepancy log: GET /inventory/discrepancies (inventory:pick_view or inventory:discrepancy_flag). */
  pickDiscrepancyLog: route('GET /inventory/discrepancies'),
  /** Look an item up by its barcode, SKU or short code: GET /inventory/items/lookup. */
  itemLookup: route('GET /inventory/items/lookup'),
  /** A vehicle's history: GET /fleet/vehicles/:id/history. */
  vehicleHistory: route('GET /fleet/vehicles/:id/history'),
  /** Put a trip's stops in another order: PUT /dispatch/trips/:id/sequence. */
  tripSequence: route('PUT /dispatch/trips/:id/sequence'),
  /** …once the trip is out for delivery: the service also asks dispatch:trip_override (dispatch.service.ts resequence). */
  tripSequenceOnRoad: ['dispatch:trip_override'],
  /** The server's trip manifest PDF: GET /logistics/trips/:id/manifest/pdf. */
  tripManifestPdf: route('GET /logistics/trips/:id/manifest/pdf'),
  /** A real recipient's system values in the template editor: POST /email/variables/resolve (email:outbox_view). */
  emailResolveValues: route('POST /email/variables/resolve'),

  // --- Web 0.1.0 (support-service, 26 Nov 2026): the guides. Reading needs no permission (GET /blogs is anyone signed in).
  /** Write, publish and unpublish guides, their books and chosen readers: every /blogs/manage route (blog:post_manage). */
  guidesManage: route('GET /blogs/manage', 'POST /blogs/manage', 'PATCH /blogs/manage/:id', 'POST /blogs/manage/:id/publish', 'POST /blogs/manage/:id/unpublish'),
} as const satisfies Record<string, readonly Permission[]>;

/**
 * Work that is one desk's own, checked BY NAME: the role must list the permission itself, and the supervisor's wildcard does
 * not count. This is the backend's rule for separation of duties (the files named below), and it keeps the supervisor out
 * of that work. A check passes when a role lists any one of the set (hooks/useActor.ts `canByName`).
 */
export const DESK_BY_NAME = {
  /** Drives trips: offered and named as a trip's driver, keeps a driving licence (0.2.0 D2-31b). auth licence.ts (DRIVER_PERMISSION,
   *  isDriver), logistics dispatch.service.ts (isDriver). The staff dialogs show the licence fields for roles holding it. */
  drives: ['trip:drive'],
  /** Billing's counter: open it, take a trip's cash, receive from a collector, close it. counter.service.ts:707-711 (assertBilling). */
  cashDesk: ['cash_desk:reconcile'],
  /** Raise a credit note. credit-notes.service.ts:223-227. */
  creditNoteRaise: ['customer:credit_note_raise'],
  /** Raise a petty cash voucher. office-cash.service.ts:352-355. */
  pettyRaise: ['petty_cash:raise'],
  /** Billing's work: its Reports link, the billing staff table, a billing duty's receiver. duty.constants.ts:4-9 (ORDER_BILLING),
   *  analytics business.constants.ts:51-55 (CREW_PERMISSION.BILLING). */
  billingWork: ['order:create'],
  /** The accountant's work: the Reports link on the sales desk's menu. No by-name check in the backend: the Tally console's actions' permission. */
  accountsWork: ['tally:manage'],
  /** Purchase's own menu, its Reports link and its PO-approval count. No by-name check in the backend: POST /purchase/orders' permission. */
  purchaseWork: ['purchase:po_create'],
  /** Inspect returned goods. returns.service.ts:117-120. */
  returnInspect: ['inventory:return_inspect'],
  /** Inspect received goods, and who may be given an inspection. receiving.service.ts:131-138 and incoming.service.ts:111-112
   *  (INSPECTOR_PERMISSION, business.constants.ts:85-89). */
  goodsInspector: ['purchase:grn_inward'],
  /** Count stock, and who may be given a count. stocktake.service.ts:204-205 (holdsByName). */
  stockCounter: ['inventory:stocktake'],
  /** Raise a stock document: the backend checks it by name (stock-docs.service.ts raise: GODOWN_ONLY), so one person raises and another approves. */
  stockDocRaise: ['stock_doc:raise'],
  /** The godown's picks: claim one, the checker staff table, a pick's receiver. picking.service.ts:619-620, duty.constants.ts:4-9 (PICK),
   *  analytics CREW_PERMISSION.CHECKER. */
  pickWork: ['inventory:pick_verify'],
  /** Security's load check: check, sign off, claim, a load check's receiver. security.service.ts:15-23, duty.constants.ts:4-9 (LOAD_CHECK). */
  gateCheck: ['dispatch:gate_check'],
  /** Purchase and the godown record goods arriving, held by name; the supervisor through the acting role (see PoPage). */
  arrivalStaff: ['purchase:grn_arrival'],
  /** The MD's own: their menu first, their supervisor items, the greeting, the role nobody may grant. No by-name check in the
   *  backend; only the MD's role lists the executive dashboard (the supervisor holds only `*`). */
  mdOwn: ['reports:executive_dashboard'],
} as const satisfies Record<string, readonly Permission[]>;
