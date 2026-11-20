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
  /** Sales desk: new order (POST /orders) and customers & dues (GET /customers, which the MD may read). */
  billingDesk: route('POST /orders', 'GET /customers'),
  /** Purchase desk: GET /purchase/suppliers (not GET /purchase/orders, which the godown also holds). */
  purchaseDesk: route('GET /purchase/suppliers'),
  /** Godown app: GET /inventory/queue; the MD views (not GET /inventory/stock, which billing also holds). */
  inventoryDesk: route('GET /inventory/queue', 'GET /analytics/dashboard'),
  /** Security app: GET /security/loading-trips; the MD views. */
  securityDesk: route('GET /security/loading-trips', 'GET /analytics/dashboard'),
  /** Driver app: GET /driver/trips; the MD views. */
  driverDesk: route('GET /driver/trips', 'GET /analytics/dashboard'),
  /** Supervisor screens, home on credit approvals: GET /orders/credit-overrides; the MD views. */
  supervisorDesk: route('GET /orders/credit-overrides', 'GET /analytics/dashboard'),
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
  /** Link a collection owner to a person: PUT /owners/:id/staff. */
  ownerStaffLink: route('PUT /owners/:id/staff'),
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
  stocktakeManage: route('GET /inventory/stocktake/overview', 'POST /inventory/stocktake/schedules', 'PUT /inventory/stocktake/schedules/:id/active', 'POST /inventory/stocktake/counts/:id/approve', 'POST /inventory/stocktake/counts/:id/reject'),
  /** Approve or reject a purchase order above the limit: POST /purchase/orders/:id/approve, /reject. */
  poDecide: route('POST /purchase/orders/:id/approve', 'POST /purchase/orders/:id/reject'),
  /** Accept a supplier bill's differences: POST /payables/bills/:id/accept-difference. */
  billAcceptDifference: route('POST /payables/bills/:id/accept-difference'),
  /** Change a trip on the road: POST /dispatch/trips/:id/add-stop, POST /dispatch/orders/:id/remove-stop, /move-stop. */
  tripOverride: route('POST /dispatch/trips/:id/add-stop', 'POST /dispatch/orders/:id/remove-stop', 'POST /dispatch/orders/:id/move-stop'),
  /** Yards, and correcting a vehicle's yard: POST /fleet/yards, PUT and DELETE /fleet/yards/:id, POST /fleet/vehicles/:id/location. */
  yardManage: route('POST /fleet/yards', 'PUT /fleet/yards/:id', 'DELETE /fleet/yards/:id', 'POST /fleet/vehicles/:id/location'),
  /** The vehicle master: add, edit, retire, the workshop and the papers (logistics:vehicle_manage, the supervisor's). */
  vehicleManage: route('POST /fleet/vehicles', 'PUT /fleet/vehicles/:id', 'POST /fleet/vehicles/:id/retire', 'POST /fleet/vehicles/:id/maintenance', 'POST /fleet/vehicles/:id/documents'),
  // The item master: edit an item, import the CSV (product:master_manage; purchase and the supervisor)
  itemMasterManage: route('PUT /inventory/items/:id', 'POST /inventory/items/import'),

  // --- Customers and cash
  /** A customer's channel and e-mail address: PUT /customers/:id/channel, PUT /customers/:id/email. */
  customerManage: route('PUT /customers/:id/channel', 'PUT /customers/:id/email'),
  /** The customer master: add, edit, export and import (customer:manage). */
  customerMasterManage: route('POST /customers', 'PATCH /customers/:id', 'POST /customers/import'),
  /** Read customers, for a customer picker (the price lists' Customer prices tab): GET /customers. */
  customerRead: route('GET /customers'),
  /** Record cash to the MD: POST /office-cash/cash-to-md. */
  cashToMd: route('POST /office-cash/cash-to-md'),
  /** Close the cash counter: POST /counter/close (its guard). The service also asks cash_desk:reconcile BY NAME (DESK_BY_NAME.cashDesk). */
  counterClose: route('POST /counter/close'),
  /** Record a Contra: POST /office-cash/contra. */
  contra: route('POST /office-cash/contra'),
  /** Product shorthands: PUT /inventory/items/:id/shortcode. */
  shortcodes: route('PUT /inventory/items/:id/shortcode'),

  // --- Customer e-mail
  /** E-mail settings and templates, and the screen they are on: GET and PUT /email/settings, PUT /email/templates/:event. */
  emailSettings: route('GET /email/settings', 'PUT /email/settings', 'PUT /email/templates/:event'),
  /** Queue an e-mail again, check reminders now: POST /email/outbox/requeue, POST /email/outbox/run-scheduled. */
  emailQueue: route('POST /email/outbox/requeue', 'POST /email/outbox/run-scheduled'),
  /** The live notice send: POST /notices asks email:notice_send (billing and the supervisor). */
  noticeSend: route('POST /notices'),
  /** Read the outbox (a sent notice's link to its e-mails): GET /email/outbox. */
  emailOutbox: route('GET /email/outbox'),

  // --- Prices and cost
  /** Edit price lists: PUT /inventory/price-lists/:itemId, POST /inventory/price-lists/import, DELETE .../scheduled. */
  priceListEdit: route('PUT /inventory/price-lists/:itemId', 'POST /inventory/price-lists/import', 'DELETE /inventory/price-lists/:itemId/scheduled'),
  /** Customer prices: PUT and DELETE /customers/:id/prices/:itemId. */
  customerPrices: route('PUT /customers/:id/prices/:itemId', 'DELETE /customers/:id/prices/:itemId'),
  /** See cost and margin: GET /orders/:id/price-review. */
  seeCost: route('GET /orders/:id/price-review'),

  // --- Purchase
  /** Add and edit suppliers: POST /purchase/suppliers, PUT /purchase/suppliers/:id. */
  supplierManage: route('POST /purchase/suppliers', 'PUT /purchase/suppliers/:id'),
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
  /** A customer's own prices (order entry prices the lines with them): GET /customers/:id/prices. */
  customerPricesView: route('GET /customers/:id/prices'),
  /** Send a staff notification: POST /notifications. */
  notificationSend: route('POST /notifications'),
  /** Read every staff notification sent (the audit list): GET /notifications. */
  notificationAudit: route('GET /notifications'),
} as const satisfies Record<string, readonly Permission[]>;

/**
 * Work that is one desk's own, checked BY NAME: the role must list the permission itself, and the supervisor's wildcard does
 * not count. This is the backend's rule for separation of duties (the files named below), and it keeps the supervisor out
 * of that work. A check passes when a role lists any one of the set (hooks/useActor.ts `canByName`).
 */
export const DESK_BY_NAME = {
  /** Billing's counter: open it, take a trip's cash, receive from a collector, close it. counter.service.ts:707-711 (assertBilling). */
  cashDesk: ['cash_desk:reconcile'],
  /** Raise a credit note. credit-notes.service.ts:223-227. */
  creditNoteRaise: ['customer:credit_note_raise'],
  /** Raise a petty cash voucher. office-cash.service.ts:352-355. */
  pettyRaise: ['petty_cash:raise'],
  /** Billing's work: its Reports link, the billing staff table, a billing duty's receiver. duty.constants.ts:4-9 (ORDER_BILLING),
   *  analytics business.constants.ts:51-55 (CREW_PERMISSION.BILLING). */
  billingWork: ['order:create'],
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
