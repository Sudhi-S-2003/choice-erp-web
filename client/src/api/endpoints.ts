// Every API path the web app calls, in one place. No other file types a path: the API modules (auth.ts, staff.ts,
// masters.ts) and the client's decision table (decision.ts) read them from here.
//
// Paths are written as the backend's controllers write them (`/staff/users/:id`), so each one is the route's own key in
// src/auth/routes.generated.ts without its method; endpoints.test.ts checks that every path here is a real route, so a
// backend route that is renamed or removed fails the tests instead of failing on screen. That generated file is the whole
// backend catalogue with each route's permissions; this one is what the app actually calls.
//
// Fill a path's `:name` parts with `pathOf(ENDPOINTS.staff.user, { id })`: each value is URL-encoded.

export const ENDPOINTS = {
  /** auth-staff-service: sign-in, the session, the person's own account. */
  auth: {
    login: '/auth/login',
    me: '/auth/me',
    refresh: '/auth/refresh',
    rememberMe: '/auth/reauthenticate-remember-me',
    logout: '/auth/logout',
    actingRole: '/auth/acting-role',
    changeTemporaryPassword: '/auth/change-temporary-password',
    forgotPassword: '/auth/forgot-password',
    resetPassword: '/auth/reset-password',
    changePassword: '/auth/change-password',
    sessions: '/auth/sessions',
    session: '/auth/sessions/:id',
    revokeOtherSessions: '/auth/sessions/revoke-others',
    /** P9e: the person's own display time zone (PATCH, { displayTimeZone }: an IANA name, or null for the company's zone). */
    mePreferences: '/auth/me/preferences',
  },
  /** auth-staff-service: staff accounts. */
  staff: {
    users: '/staff/users',
    user: '/staff/users/:id',
    userDisable: '/staff/users/:id/disable',
    userEnable: '/staff/users/:id/enable',
    userResetPassword: '/staff/users/:id/reset-password',
    userRoles: '/staff/users/:id/roles',
    userCompanies: '/staff/users/:id/companies',
    // 0.2.0 part 8 (staff records): employment periods, and the two managed lists (admin:users:manage)
    userLeavingCheck: '/staff/users/:id/leaving-check',
    userLeave: '/staff/users/:id/leave',
    userRejoin: '/staff/users/:id/rejoin',
    userEmployment: '/staff/users/:id/employment',
    userEmploymentPeriod: '/staff/users/:id/employment/:periodId',
    designations: '/staff/designations',
    designation: '/staff/designations/:id',
    designationDeactivate: '/staff/designations/:id/deactivate',
    designationReactivate: '/staff/designations/:id/reactivate',
    leavingReasons: '/staff/leaving-reasons',
    leavingReason: '/staff/leaving-reasons/:id',
    leavingReasonDeactivate: '/staff/leaving-reasons/:id/deactivate',
    leavingReasonReactivate: '/staff/leaving-reasons/:id/reactivate',
    // 0.2.0 part 3 (staff groups): managed with staff:group_manage; the list and one group also open to staff:crew_view (pickers)
    staffGroups: '/staff/groups',
    staffGroup: '/staff/groups/:id',
    staffGroupDeactivate: '/staff/groups/:id/deactivate',
    staffGroupReactivate: '/staff/groups/:id/reactivate',
    staffGroupMembers: '/staff/groups/:id/members',
    staffGroupMembersRemove: '/staff/groups/:id/members/remove',
    // Duties, handovers and the crew board (Stage 9)
    crewBoard: '/staff/crew-board',
    /** 0.2.0 A5: one board order's lines, read when the order is opened (staff:crew_view). */
    crewBoardOrderLines: '/staff/crew-board/orders/:id/lines',
    dutyClaim: '/staff/duty/claim',
    handovers: '/staff/handovers',
    myHandovers: '/staff/handovers/my',
    handoverAccept: '/staff/handovers/:id/accept',
    handoverDecline: '/staff/handovers/:id/decline',
    handoverForce: '/staff/handovers/:id/force',
  },
  /** auth-staff-service: roles and the permission catalogue. */
  admin: {
    roles: '/admin/roles',
    role: '/admin/roles/:id',
    /** 0.1.0 (M5): the name (PUT, with a reason); left out of pickers and back again, each with a reason. */
    roleName: '/admin/roles/:id/name',
    roleDeactivate: '/admin/roles/:id/deactivate',
    roleReactivate: '/admin/roles/:id/reactivate',
    permissions: '/admin/permissions',
  },
  /** customer-receivables-service (port 4002): the customer master, a customer's ledger, credit and own prices. */
  customers: {
    list: '/customers',
    detail: '/customers/:id',
    ledger: '/customers/:id/ledger',
    /** 0.2.0 A3: a customer's open bills, paged by cursor (customer:ledger_view): the allocation picker and "see all". */
    openBills: '/customers/:id/open-bills',
    creditCheck: '/customers/:id/credit-check',
    prices: '/customers/:id/prices',
    products: '/customers/:id/products',
    pricesCsv: '/customers/:id/prices.csv',
    pricesImport: '/customers/:id/prices/import',
    pricesImportPreview: '/customers/:id/prices/import/preview',
    priceHistory: '/customers/:id/price-history',
    priceRefreshes: '/customers/:id/price-refreshes',
    priceRules: '/customers/:id/price-rules',
    priceRule: '/customers/:id/price-rules/:ruleId',
    priceRuleDeactivate: '/customers/:id/price-rules/:ruleId/deactivate',
    priceRuleReactivate: '/customers/:id/price-rules/:ruleId/reactivate',
    bookRefreshes: '/customer-price-jobs/refreshes',
    refreshResume: '/customer-price-jobs/refreshes/:id/resume',
    channel: '/customers/:id/channel',
    /** 0.1.0 (S2): credit days, cycle and limit with a reason (customer:credit_terms_manage). */
    creditTerms: '/customers/:id/credit-terms',
    /** 0.1.0 (A7): the minimum shelf life a batch must have left for the customer, with a reason (customer:shelf_life_manage). */
    shelfLife: '/customers/:id/shelf-life',
    /** 0.1.0 (M3): left out of lists, pickers and new orders, and back again, each with a reason (customer:manage). */
    deactivate: '/customers/:id/deactivate',
    reactivate: '/customers/:id/reactivate',
    /** 0.1.0 (M3): the sister company this ledger stands for, or none, with a reason (admin:settings:manage). */
    sisterCompany: '/customers/:id/sister-company',
    owner: '/customers/owner',
    /** The customer master by CSV (customer:manage): this book's customers, a sample, an import previewed first. */
    exportCsv: '/customers/export.csv',
    sampleCsv: '/customers/sample.csv',
    importPreview: '/customers/import/preview',
    import: '/customers/import',
    openingSample: '/customers/opening/sample.csv',
    openingPreview: '/customers/opening/preview',
    openingPost: '/customers/opening/post',
    openingCashBankSample: '/customers/opening/cash-bank/sample.csv',
    openingCashBankPreview: '/customers/opening/cash-bank/preview',
    openingCashBankPost: '/customers/opening/cash-bank/post',
    /**
     * 0.2.0 step 5-11: customer groups, named sets of this book's customers a notice or a statement goes to. The list and one
     * group: customer:group_manage or customer:read; the members and every write: customer:group_manage (api/customerGroups.ts).
     */
    groups: '/customers/groups',
    group: '/customers/groups/:id',
    groupDeactivate: '/customers/groups/:id/deactivate',
    groupReactivate: '/customers/groups/:id/reactivate',
    groupMembers: '/customers/groups/:id/members',
    groupMembersRemove: '/customers/groups/:id/members/remove',
    groupMembersFromFilters: '/customers/groups/:id/members/from-filters',
    /** 0.2.0 step 5-16: the customer's trail, newest first by cursor (customer:ledger_view or customer:manage); components/HistoryPanel.tsx. */
    history: '/customers/:id/history',
  },
  /** order-sales-service (port 4003): the billing desk's orders. */
  orders: {
    list: '/orders',
    overview: '/orders/overview',
    detail: '/orders/:id',
    audit: '/orders/:id/audit',
    adjust: '/orders/:id/adjust',
    cancel: '/orders/:id/cancel',
    recheck: '/orders/:id/recheck',
    revoke: '/orders/:id/revoke',
    pricePreview: '/orders/price-preview',
    counterSale: '/orders/counter-sale',
    counterComplete: '/orders/:id/counter-complete',
    priceSettings: '/orders/price-settings',
    /** 0.1.0 (S2): the supervisor's credit allowances, page by page (order:credit_override or order:credit_allowance_view). */
    creditAllowances: '/orders/credit-allowances',
    /** 0.1.0 (S2): what the customer's allowance has left today, for order entry and the order (order:create). */
    creditAllowanceLeft: '/orders/credit-allowances/left',
    /** 0.1.0 (S2): PUT changes the amount a day or a standing allowance's last day, with a reason (order:credit_override). */
    creditAllowance: '/orders/credit-allowances/:id',
    /** 0.1.0 (S2): ends it now, with a reason (order:credit_override). */
    creditAllowanceRevoke: '/orders/credit-allowances/:id/revoke',
    /** 0.1.0 (A7): a WRONG_BATCH line takes the batch the godown picked, or is picked again (order:update). */
    usePickedBatch: '/orders/:id/lines/:lineId/use-picked-batch',
    pickAgain: '/orders/:id/lines/:lineId/pick-again',
    /** 0.1.0 (A10): POST tags, DELETE untags the whole sale or one line for a claim; the line's supplier prefill (order:claim_tag). */
    claim: '/orders/:id/claim',
    lineClaim: '/orders/:id/lines/:lineId/claim',
    claimSuggestion: '/orders/:id/lines/:lineId/claim-suggestion',
    /** 0.1.0 (A10): the whole sale's supplier and brand prefill, in one call (order:claim_tag). */
    orderClaimSuggestion: '/orders/:id/claim-suggestion',
  },
  /** customer-receivables-service (port 4002): collections, receipts and credit notes. */
  receivables: {
    outstanding: '/receivables',
    collections: '/receivables/collections',
    receipts: '/receivables/receipts',
    /** One receipt: the ledger's, a report's and the activity log's receipt links. */
    receipt: '/receivables/receipts/:id',
    creditNotes: '/receivables/credit-notes',
    creditNote: '/receivables/credit-notes/:id',
    creditNoteInvoices: '/receivables/credit-notes/invoices',
    /** 0.2.0 A8: one creditable invoice with its lines (customer:credit_note_view); the list's rows carry `lineCount` only. */
    creditNoteInvoice: '/receivables/credit-notes/invoices/:orderId',
    creditNotePreview: '/receivables/credit-notes/preview',
    creditNoteSetOff: '/receivables/credit-notes/:id/set-off',
  },
  /** customer-receivables-service (port 4002): the billing counter's cash day. */
  counter: {
    day: '/counter/day',
    open: '/counter/open',
    close: '/counter/close',
    handover: '/counter/handover',
    receiveCollector: '/counter/receive-collector',
    myCash: '/counter/my-cash',
  },
  /** customer-receivables-service (port 4002): office cash, petty cash and contra. */
  officeCash: {
    summary: '/office-cash',
    entries: '/office-cash/entries',
    lists: '/office-cash/lists',
    banks: '/office-cash/banks',
    heads: '/office-cash/heads',
    contra: '/office-cash/contra',
    petty: '/office-cash/petty',
    /** 0.2.0 badges: how many petty-cash vouchers wait for a decision, { count, capped } (office_cash:view). */
    pettyWaitingCount: '/office-cash/petty/waiting-count',
    cashToMd: '/office-cash/cash-to-md',
  },
  /** inventory-godown-service (port 4004): the item master and godowns. */
  inventory: {
    items: '/inventory/items',
    item: '/inventory/items/:id',
    itemShortcode: '/inventory/items/:id/shortcode',
    itemSuggestShortcode: '/inventory/items/:id/suggest-shortcode',
    itemDormant: '/inventory/items/:id/dormant',
    itemMovements: '/inventory/items/:id/movements',
    /** The item master (product:master_manage): the whole master as a CSV, a sample, and an import previewed first. */
    itemsCsv: '/inventory/items.csv',
    itemsSampleCsv: '/inventory/items/sample.csv',
    itemsImportPreview: '/inventory/items/import/preview',
    itemsImport: '/inventory/items/import',
    worldMarket: '/inventory/items/world-market',
    worldMarketConfirm: '/inventory/items/:id/world-market/confirm',
    worldMarketLink: '/inventory/items/:id/world-market/link',
    worldMarketUnlink: '/inventory/items/:id/world-market/unlink',
    openingStatus: '/inventory/opening/status',
    openingSample: '/inventory/opening/sample.csv',
    openingImport: '/inventory/opening/import',
    openingConfirm: '/inventory/opening/confirm',
    openingGoLive: '/inventory/opening/go-live',
    godowns: '/inventory/godowns',
    /** 0.1.0 (M2): a godown's bins by code (GET), a new one (POST); a bin's code, zone and label; deactivated and back with a reason. */
    godownBins: '/inventory/godowns/:id/bins',
    bin: '/inventory/bins/:id',
    binDeactivate: '/inventory/bins/:id/deactivate',
    binReactivate: '/inventory/bins/:id/reactivate',
    batches: '/inventory/batches',
    alerts: '/inventory/alerts',
    /** 0.2.0 badges: low-stock and near-expiry alerts counted, { count, capped } (inventory:stock_read). */
    alertsCount: '/inventory/alerts/count',
    damageLog: '/inventory/damage-log',
    queue: '/inventory/queue',
    /** Picked, not yet released (inventory:pick_view): verified cards still waiting for their invoice, paged (review P5). */
    picked: '/inventory/picked',
    pickCard: '/inventory/orders/:id',
    verify: '/inventory/orders/:id/verify',
    countsDue: '/inventory/stocktake/counts-due',
    count: '/inventory/stocktake/counts/:id',
    /** A part of a count's sheet, as it was counted (PUT, at most 200 lines). */
    countLines: '/inventory/stocktake/counts/:id/lines',
    countSubmit: '/inventory/stocktake/counts/:id/submit',
    countStart: '/inventory/stocktake/schedules/:id/start',
    returns: '/inventory/returns',
    returnDetail: '/inventory/returns/:id',
    returnInspect: '/inventory/returns/:id/inspect',
    transfers: '/inventory/transfers',
    transfer: '/inventory/transfers/:id',
    transferReceive: '/inventory/transfers/:id/receive',
    /** 0.1.0 (A7): the batches billing may choose for an order line, without cost (order:create or inventory:stock_read). */
    orderBatches: '/inventory/order-batches',
    /** 0.1.0 (A8): batches near expiry, on their last day or expired, keyset paged, without cost (billing's near-expiry list). */
    nearExpiry: '/inventory/near-expiry',
    /** 0.1.0 (A9): Supervisor > Rate changes: the log (keyset, no total), marking entries seen, and the menu's unseen count. */
    rateChanges: '/inventory/rate-changes',
    rateChangesSeen: '/inventory/rate-changes/seen',
    rateChangesUnseen: '/inventory/rate-changes/unseen-count',
    /** 0.1.0 (M6): brands, categories and product groups, one kind a call (`kind`), by name. */
    taxa: '/inventory/taxa',
    taxon: '/inventory/taxa/:id',
    taxonMerge: '/inventory/taxa/:id/merge',
    taxonDeactivate: '/inventory/taxa/:id/deactivate',
    taxonReactivate: '/inventory/taxa/:id/reactivate',
    /** 0.1.0 (M7): the units items are measured in, and the GST unit quantity codes (UQC) they report under. */
    units: '/inventory/units',
    unit: '/inventory/units/:id',
    unitDeactivate: '/inventory/units/:id/deactivate',
    unitReactivate: '/inventory/units/:id/reactivate',
    unitUqc: '/inventory/units/uqc',
    /** 0.1.0 (M10): this book's own Tally names for an item (admin:settings:manage). */
    itemTallyNames: '/inventory/items/:id/tally-names',
    /** 0.1.0 (A8): the service's background jobs (admin:settings:manage or :view) and the resume of parked work (manage only). */
    jobs: '/inventory/jobs',
    jobCursorResume: '/inventory/jobs/:runId/cursors/:partition/resume',
    jobChunkResume: '/inventory/jobs/:runId/chunks/:startKey/resume',
  },
  /** inventory-godown-service (port 4004): stock documents (adjustments, write-offs, releases), under their own path. */
  stockDocs: {
    list: '/stock-docs',
  },
  /** logistics-dispatch-service: yards, vehicles and the fleet board. */
  fleet: {
    yards: '/fleet/yards',
    yard: '/fleet/yards/:id',
    /** 0.1.0 (M15): removed with a reason (replaces DELETE), and back in use with one. */
    yardDeactivate: '/fleet/yards/:id/deactivate',
    yardReinstate: '/fleet/yards/:id/reinstate',
    vehicles: '/fleet/vehicles',
    /** The G2G transfer form's vehicle picker (inventory:transfer): read only, the form's fields only. */
    transferVehicles: '/fleet/transfer-vehicles',
    dispatchFleet: '/dispatch/fleet',
    board: '/fleet/board',
    vehicleLocations: '/fleet/vehicles/:id/locations',
    vehicleLocation: '/fleet/vehicles/:id/location',
    /** The vehicle master (logistics:vehicle_manage writes; reads as the fleet). */
    vehicle: '/fleet/vehicles/:id',
    vehicleRetire: '/fleet/vehicles/:id/retire',
    vehicleReinstate: '/fleet/vehicles/:id/reinstate',
    vehicleMaintenance: '/fleet/vehicles/:id/maintenance',
    vehicleMaintenanceEnd: '/fleet/vehicles/:id/maintenance/end',
    /** An open stay: PUT corrects the work, workshop and expected return; POST .../cancel (a reason) frees the vehicle. */
    vehicleMaintenanceStay: '/fleet/vehicles/:id/maintenance/:stayId',
    vehicleMaintenanceCancel: '/fleet/vehicles/:id/maintenance/:stayId/cancel',
    vehicleDocuments: '/fleet/vehicles/:id/documents',
    vehicleDocument: '/fleet/vehicles/:id/documents/:documentId',
    vehicleDocumentRemove: '/fleet/vehicles/:id/documents/:documentId/remove',
    expiringDocuments: '/fleet/documents/expiring',
  },
  /** logistics-dispatch-service: staging, trips and their release (billing). */
  dispatch: {
    staging: '/dispatch/staging',
    /** 0.2.0 A6: the open trips with their first live stops in one read (no request per trip); `closed` adds the latest closed ones. */
    board: '/dispatch/board',
    counterPickups: '/dispatch/counter-pickups',
    trips: '/dispatch/trips',
    trip: '/dispatch/trips/:id',
    release: '/dispatch/trips/:id/release',
    overrideOptions: '/dispatch/override-options',
    addStop: '/dispatch/trips/:id/add-stop',
    moveStop: '/dispatch/orders/:id/move-stop',
    removeStop: '/dispatch/orders/:id/remove-stop',
    /** 0.2.0 step 5-15: one trip's dispatch trail, and the book's or one order's (`?orderId=`), newest first by cursor. */
    tripHistory: '/dispatch/trips/:id/history',
    history: '/dispatch/history',
    /** A trip's proof-of-delivery or cheque photo, read with the session (api/photos.ts). */
    photo: '/logistics/photos/:tripId/:file',
  },
  /** logistics-dispatch-service: the security gate's load check. */
  security: {
    loadingTrips: '/security/loading-trips',
    /** 0.2.0 A6: the trips at the gate with their stops in one read (dispatch:gate_check). */
    loadingBoard: '/security/loading-board',
    /** 0.2.0 badges: the trips waiting at the gate, counted, { count, capped } (dispatch:gate_check). */
    loadingTripsCount: '/security/loading-trips/count',
    load: '/security/orders/:id/load',
    flag: '/security/orders/:id/flag',
    signoff: '/security/trips/:id/signoff',
  },
  /** logistics-dispatch-service: the driver's run sheet. */
  driver: {
    trips: '/driver/trips',
    trip: '/driver/trips/:id',
    start: '/driver/trips/:id/start',
    deliver: '/driver/orders/:id/deliver',
    complete: '/driver/trips/:id/complete',
  },
  /** compliance-einvoice-service (port 4007): the company profiles, document numbering and the company's rules. */
  compliance: {
    companies: '/compliance/companies',
    /** The open book's seller block as documents print it: anyone signed in to the book. */
    currentCompany: '/compliance/companies/current',
    company: '/compliance/companies/:id',
    numbering: '/compliance/numbering',
    settings: '/compliance/settings',
    /** 0.3.0 E11: the connection to the government portals: today's calls and limit, the last problem, what waits (admin:settings:view). */
    gstStatus: '/compliance/gst-status',
    /** 0.2.0 step 5-15: the book's statutory trail (documents, the GSTR-2B import, numbering, settings), newest first (admin:settings:view). */
    history: '/compliance/history',
  },
  /** inventory-godown-service: low stock to reorder, and a reorder preview for chosen items. */
  reorder: {
    list: '/inventory/reorder-list',
    preview: '/inventory/reorder-preview',
  },
  /** procurement-payables-service: suppliers, purchase orders, receiving and the sister company's invoices. */
  purchase: {
    orders: '/purchase/orders',
    order: '/purchase/orders/:id',
    orderSubmit: '/purchase/orders/:id/submit',
    orderApprove: '/purchase/orders/:id/approve',
    orderReject: '/purchase/orders/:id/reject',
    orderSend: '/purchase/orders/:id/send',
    orderCancel: '/purchase/orders/:id/cancel',
    orderShortClose: '/purchase/orders/:id/short-close',
    receiving: '/purchase/receiving',
    receivingNote: '/purchase/receiving/:id',
    inspectionQueue: '/purchase/receiving/inspection-queue',
    arrival: '/purchase/receiving/arrival',
    inspect: '/purchase/receiving/:id/inspect',
    reassign: '/purchase/receiving/:id/reassign',
    incoming: '/purchase/incoming',
    incomingReceive: '/purchase/incoming/:id/receive',
    incomingBill: '/purchase/incoming/:id/bill',
    suppliers: '/purchase/suppliers',
    supplier: '/purchase/suppliers/:id',
    /** 0.1.0 (M4): left out of pickers and new purchase orders and back again, each with a reason; the master by CSV. */
    supplierDeactivate: '/purchase/suppliers/:id/deactivate',
    supplierReactivate: '/purchase/suppliers/:id/reactivate',
    supplierExportCsv: '/purchase/suppliers/export.csv',
    supplierSampleCsv: '/purchase/suppliers/sample.csv',
    supplierImportPreview: '/purchase/suppliers/import/preview',
    supplierImport: '/purchase/suppliers/import',
    supplierLedger: '/purchase/suppliers/:id/ledger',
    unbilledGrns: '/purchase/suppliers/:id/unbilled-grns',
    openingSample: '/purchase/suppliers/opening/sample.csv',
    openingPreview: '/purchase/suppliers/opening/preview',
    openingPost: '/purchase/suppliers/opening/post',
    /** 0.2.0 step 5-16: a PO's and a receiving note's trail, newest first by cursor; amounts read "[amount hidden]" without the rates. */
    orderHistory: '/purchase/orders/:id/history',
    receivingHistory: '/purchase/receiving/:id/history',
  },
  /** procurement-payables-service: supplier bills (the 3-way check) and supplier payments. */
  payables: {
    bills: '/payables/bills',
    bill: '/payables/bills/:id',
    billAcceptDifference: '/payables/bills/:id/accept-difference',
    billCancel: '/payables/bills/:id/cancel',
    expectedLines: '/payables/bills/expected-lines',
    preview: '/payables/bills/preview',
    payments: '/payables/payments',
    /** One payment: the payments screen's ?pay= link. */
    payment: '/payables/payments/:id',
    /** 0.2.0 step 5-16: a bill's trail, newest first by cursor; amounts read "[amount hidden]" without the bill's rates. */
    billHistory: '/payables/bills/:id/history',
  },
  /** The supervisor's approvals across the services (Stage 6). */
  approvals: {
    creditOverrides: '/orders/credit-overrides',
    creditApprove: '/orders/:id/credit/approve',
    creditReject: '/orders/:id/credit/reject',
    priceReview: '/orders/:id/price-review',
    priceApprove: '/orders/:id/price-approve',
    priceReject: '/orders/:id/price-reject',
    creditNoteApprove: '/receivables/credit-notes/:id/approve',
    creditNoteReject: '/receivables/credit-notes/:id/reject',
    pettyApprove: '/office-cash/petty/:id/approve',
    pettyReject: '/office-cash/petty/:id/reject',
    returnAcknowledge: '/inventory/returns/:id/acknowledge',
    stockDocApprove: '/stock-docs/:id/approve',
    stockDocReject: '/stock-docs/:id/reject',
    stocktakeOverview: '/inventory/stocktake/overview',
    counts: '/inventory/stocktake/counts',
    countApprove: '/inventory/stocktake/counts/:id/approve',
    countReject: '/inventory/stocktake/counts/:id/reject',
    schedules: '/inventory/stocktake/schedules',
    /** PUT: the whole editable schedule (refused while a count from it runs). */
    schedule: '/inventory/stocktake/schedules/:id',
    scheduleActive: '/inventory/stocktake/schedules/:id/active',
  },
  /** The supervisor's settings: godowns, price lists, customer prices and collection owners (Stage 6). */
  settings: {
    godown: '/inventory/godowns/:id',
    godownMove: '/inventory/godowns/:id/move',
    priceLists: '/inventory/price-lists',
    priceListsCsv: '/inventory/price-lists.csv',
    priceSampleCsv: '/inventory/price-lists/sample.csv',
    priceHistory: '/inventory/price-lists/:itemId/history',
    priceLevels: '/inventory/price-levels',
    priceLevel: '/inventory/price-levels/:id',
    priceLevelDeactivate: '/inventory/price-levels/:id/deactivate',
    priceLevelReactivate: '/inventory/price-levels/:id/reactivate',
    priceSet: '/inventory/price-lists/:itemId',
    priceScheduled: '/inventory/price-lists/:itemId/scheduled',
    priceImportPreview: '/inventory/price-lists/import/preview',
    priceImport: '/inventory/price-lists/import',
    owners: '/owners',
    /** 0.2.0 9c: "Receivables by collection owner", every owner with the list's totals, built by the server. */
    ownersCsv: '/owners/export.csv',
    /** 0.1.0 (M1): PUT name, title and Tally group; deactivated and back with a reason. */
    owner: '/owners/:id',
    ownerDeactivate: '/owners/:id/deactivate',
    ownerReactivate: '/owners/:id/reactivate',
    ownerStaff: '/owners/:id/staff',
  },
  /**
   * notification-email-service (port 4009), the e-mail template engine (P8, release 0.1.0): the outbox of frozen messages,
   * templates with their drafts and versions, layouts, the settings, suppressed addresses, notice opt-outs and notices. A
   * customer's own address is on customer-receivables-service. (The services' send API, POST /email/messages with its dry
   * run, and a version's JSON Schema were removed in 0.2.0 step 5-14: no service called them.)
   */
  email: {
    messages: '/email/messages',
    message: '/email/messages/:id',
    messageResend: '/email/messages/:id/resend',
    messageCancel: '/email/messages/:id/cancel',
    requeue: '/email/messages/requeue',
    runScheduled: '/email/messages/run-scheduled',
    withoutEmail: '/email/customers-without-email',
    settings: '/email/settings',
    settingsPause: '/email/settings/pause',
    settingsResume: '/email/settings/resume',
    /** 0.2.0 step 5-12: CC and BCC copies per message type (email:settings_manage), listed by cursor; delete takes ?version= */
    copies: '/email/copies',
    copy: '/email/copies/:id',
    templates: '/email/templates',
    /** 0.1.0: the services a custom template may name as its senders, for the form. */
    templateCallers: '/email/template-callers',
    template: '/email/templates/:key',
    templateDraft: '/email/templates/:key/draft',
    templateDraftReset: '/email/templates/:key/draft/reset',
    templateValidate: '/email/templates/:key/validate',
    templatePreview: '/email/templates/:key/preview',
    templatePublish: '/email/templates/:key/publish',
    templateTest: '/email/templates/:key/test',
    templateVersions: '/email/templates/:key/versions',
    templateVersion: '/email/templates/:key/versions/:n',
    templateRestore: '/email/templates/:key/versions/:n/restore',
    variables: '/email/variables',
    /** Public: an e-mail's HTML for the sandboxed frame, by the token an answer gives (frameUrl), for 5 minutes. */
    frame: '/email/frame/:token',
    layouts: '/email/layouts',
    layout: '/email/layouts/:key',
    layoutPreview: '/email/layouts/:key/preview',
    suppressions: '/email/suppressions',
    suppression: '/email/suppressions/:id',
    optOuts: '/email/opt-outs',
    optOut: '/email/opt-outs/:customerId',
    notices: '/notices',
    noticePreview: '/notices/preview',
    noticeResume: '/notices/:id/resume',
    /** 0.2.0 step 5-11: each customer of a customer group gets its statement of a finished month (email:notice_send). */
    noticeStatements: '/notices/statements',
    customerEmail: '/customers/:id/email',
  },
  /**
   * notification-email-service: staff notifications. `/notifications/me…` is anyone's own inbox (the person comes from the
   * token); announcements need notification:broadcast, the delivery audit notification:view_all.
   */
  notifications: {
    mine: '/notifications/me',
    unreadCount: '/notifications/me/unread-count',
    markRead: '/notifications/me/:id/read',
    markAllRead: '/notifications/me/read-all',
    preferences: '/notifications/me/preferences',
    all: '/notifications',
    one: '/notifications/:id',
    recipients: '/notifications/:id/recipients',
    /** 0.1.0: the fan-outs' job status (admin:settings:manage or :view) and the resume of a parked broadcast (a notice's is email.noticeResume). */
    jobs: '/notifications/jobs',
    resume: '/notifications/:id/resume',
  },
  /** analytics-reporting-service: the MD dashboard, the report registry and its CSVs, the activity log (Stage 7). */
  analytics: {
    dashboard: '/analytics/dashboard',
    refresh: '/analytics/refresh',
    reports: '/reports',
    report: '/reports/:reportId',
    reportCsv: '/reports/:reportId/export.csv',
    activity: '/activity',
    activityCsv: '/activity/export.csv',
    /** 0.1.0 (A10): Possible claims, its own controller (reports:claims_view): keyset pages and the streamed CSV. */
    claims: '/reports/CLAIMS',
    claimsCsv: '/reports/CLAIMS/export.csv',
    /** 0.1.0: the sale-facts sweep's job status (admin:settings:manage or :view) and the resume of parked work (manage only). */
    jobs: '/analytics/jobs',
    jobCursorResume: '/analytics/jobs/:runId/cursors/:partition/resume',
    jobChunkResume: '/analytics/jobs/:runId/chunks/:startKey/resume',
  },
  /** document-scan-service (port 4008): scanned customer orders and supplier bills, and new-product requests (Stage 7). */
  scan: {
    documents: '/documents',
    document: '/documents/:id',
    file: '/documents/:id/file',
    analyse: '/documents/:id/analyse',
    process: '/documents/:id/process',
    reject: '/documents/:id/reject',
    convertOrder: '/documents/:id/convert-order',
    convertBill: '/documents/:id/convert-bill',
    productGroups: '/products/groups',
    productUnits: '/products/units',
    productRequests: '/products/requests',
    productApprove: '/products/requests/:id/approve',
    productReject: '/products/requests/:id/reject',
    /** The requester's own waiting request: PUT corrects it, POST .../withdraw takes it back (document_scan:upload). */
    productRequest: '/products/requests/:id',
    productWithdraw: '/products/requests/:id/withdraw',
  },
  /** tally-sync-service (port 4011): the sync console and the supervisor's actions on it (Stage 7). */
  tally: {
    chips: '/tally/chips',
    notYet: '/tally/not-yet',
    freshness: '/tally/freshness',
    jobs: '/tally/jobs',
    differences: '/tally/differences',
    pull: '/tally/pull',
    pullResume: '/tally/pull/:id/resume',
    series: '/tally/series',
    seriesExpected: '/tally/series-expected',
    voucherTypes: '/tally/voucher-types',
    mapping: '/tally/mapping',
    nameFixes: '/tally/name-fixes',
    nameFix: '/tally/name-fixes/:id',
    /** 0.3.0: the customers and suppliers Tally has no ledger for (?kind=), settled with Tally's name or with a new ledger. */
    missingLedgers: '/tally/missing-ledgers',
    missingLedgerName: '/tally/missing-ledgers/:kind/:id/name',
    missingLedgerMake: '/tally/missing-ledgers/:kind/:id/make',
    connections: '/tally/connections',
    connectionResume: '/tally/connections/:id/resume',
    connectionRelease: '/tally/connections/:id/release',
    connectionDisable: '/tally/connections/:id/disable',
    connectionMode: '/tally/connections/:id/mode',
    /** 0.2.0 step 3-4: the guided setup of a Tally PC (?clientId= before pairing), and reading Tally's lists again for its checks. */
    setup: '/tally/setup',
    setupCheck: '/tally/setup/check',
    /** 0.2.0 part 5-8c: your connector's version, the latest, the required minimum and the connector's releases, searched and paged (tally:manage). */
    connectorVersions: '/tally/connector/versions',
    console: '/tally/console',
    sister: '/tally/sister',
    search: '/tally/search',
    job: '/tally/jobs/:id',
    xml: '/tally/xml',
    pause: '/tally/pause',
    sendNext: '/tally/send-next',
    retry: '/tally/jobs/:id/retry',
    fix: '/tally/jobs/:id/fix',
    resolveJob: '/tally/jobs/:id/resolve',
    resend: '/tally/differences/:id/resend',
    accept: '/tally/differences/:id/accept',
    resolveDifference: '/tally/differences/:id/resolve',
    removed: '/tally/differences/:id/removed',
    bringIn: '/tally/differences/:id/bring-in',
    nightly: '/tally/nightly',
    syncStart: '/tally/sync-start',
    syncStartPreview: '/tally/sync-start/preview',
    tenderBank: '/tally/tender-banks/:mode',
    /** 0.2.0 step 4-4: the opening-bills read at cut-over, and "look again" at a number gap the nightly check found. */
    openingBills: '/tally/opening-bills',
    openingBillsRead: '/tally/opening-bills/read',
    numberGaps: '/tally/number-gaps',
    numberGapLookAgain: '/tally/number-gaps/:id/look-again',
    /** 0.2.0 step 5-4: each kind of read sent to Tally (cost class, times, suspect), and turning a suspect one back on. */
    readTemplates: '/tally/read-templates',
    readTemplateRelease: '/tally/read-templates/:kind/release',
  },
  /** auth-staff-service: the external apps (P6b), the Tally connector of each Tally PC. */
  externalClients: {
    list: '/auth/external-clients',
    one: '/auth/external-clients/:id',
    disable: '/auth/external-clients/:id/disable',
    enable: '/auth/external-clients/:id/enable',
    revokeTokens: '/auth/external-clients/:id/revoke-tokens',
    retireKey: '/auth/external-clients/:id/keys/:kid/retire',
  },
  /**
   * compliance-einvoice-service: an order's e-Invoice and e-Way Bill, the document PDFs and the GST returns (Stage 7). 0.2.0 9c
   * (D2-48): every printed document's one PDF, from the service that owns it (drawn by document-render-service). The web
   * shows, prints and saves these files and draws no document of its own (lib/documentRefs.ts). Each takes ?download=true.
   * 0.3.0 part C: einvoicePdf and ewayPdf open the government provider's PDF, paid for once and kept by compliance; X-Own-Print
   * says why it is our own print, and ?fetch=false never makes the paid call.
   */
  documents: {
    einvoices: '/compliance/einvoices',
    einvoice: '/compliance/einvoices/:id',
    einvoicePdf: '/compliance/einvoices/:id/pdf',
    einvoiceRetry: '/compliance/einvoices/:id/retry',
    einvoiceJson: '/compliance/orders/:orderId/einvoice.json',
    invoicePdf: '/compliance/invoices/:id/pdf',
    ewayBills: '/compliance/eway-bills',
    ewayPdf: '/compliance/eway-bills/:id/pdf',
    ewayRetry: '/compliance/eway-bills/:id/retry',
    gstr1: '/compliance/gst/gstr-1/summary',
    gstr2bMatch: '/compliance/gst/gstr-2b/match',
    // customer-receivables-service: a receipt (counter, delivery, collection), a customer's statement (?kind=ACCOUNT&from&to,
    // or kind=OPEN_BILLS) and an office cash voucher (:kind is petty, cash-to-md, contra or refund)
    receiptPdf: '/receivables/receipts/:id/pdf',
    statementPdf: '/customers/:id/statement/pdf',
    officeCashVoucherPdf: '/office-cash/vouchers/:kind/:id/pdf',
    // procurement-payables-service: the purchase order (its prices need pricing:cost_view) and the supplier payment voucher
    purchaseOrderPdf: '/purchase/orders/:id/pdf',
    supplierPaymentPdf: '/payables/payments/:id/pdf',
    // inventory-godown-service: a stock transfer's delivery challan (?copy=ORIGINAL|DUPLICATE|TRIPLICATE|ALL)
    transferChallanPdf: '/inventory/transfers/:id/challan/pdf',
    // logistics-dispatch-service: the trip manifest (the loading list before release); the trip bundle went with pdfkit
    tripManifestPdf: '/logistics/trips/:id/manifest/pdf',
  },
  /**
   * compliance-einvoice-service, web 0.1.0 (26 Nov 2026): the statutory documents' registers and actions (billing >
   * e-Invoices & e-Way Bills) and the rest of the GST returns (GSTR-3B, the CSV exports, the GSTR-2B import).
   */
  statutory: {
    einvoiceQueue: '/compliance/einvoices/queue',
    einvoiceCancel: '/compliance/einvoices/:id/cancel',
    ewayBill: '/compliance/eway-bills/:id',
    ewayQueue: '/compliance/eway-bills/queue',
    ewayVehicle: '/compliance/eway-bills/:id/vehicle',
    ewayExtend: '/compliance/eway-bills/:id/extend',
    ewayCancel: '/compliance/eway-bills/:id/cancel',
    gstr3b: '/compliance/gst/gstr-3b/summary',
    gstr1Export: '/compliance/gst/gstr-1/export',
    gstr3bExport: '/compliance/gst/gstr-3b/export',
    gstr2bExport: '/compliance/gst/gstr-2b/export',
    gstr2bImport: '/compliance/gst/gstr-2b/import',
    /** 0.2.0 step 5-15 (Q13): the stored match worked out again against the purchase bills as they are now; the portal rows stay. */
    gstr2bRematch: '/compliance/gst/gstr-2b/rematch',
    /** 0.2.0 step 5-15: one e-Invoice's and one e-Way Bill's trail, newest first by cursor (no actor name: the panel names them). */
    einvoiceHistory: '/compliance/einvoices/:id/history',
    ewayHistory: '/compliance/eway-bills/:id/history',
  },
  /**
   * Web 0.1.0 (26 Nov 2026, the remaining screens): auth's staff audit log and account security; analytics' area catalogue
   * and day-end figures; office cash reversal and the price jobs (customer-receivables); the licence job's resume and a real
   * recipient's system values (notification); scan review's verify and link; the pick discrepancy log and the code lookup
   * (inventory); a vehicle's history and the stop order (logistics; the manifest PDF is under `documents`).
   */
  screens010: {
    staffAudit: '/staff/audit',
    revokeAllSessions: '/auth/sessions/revoke-all',
    forgetRememberedDevices: '/auth/remember-me/revoke-all',
    activityAreas: '/activity/areas',
    snapshots: '/analytics/snapshots',
    officeCashReverse: '/office-cash/:id/reverse',
    priceJobs: '/customer-price-jobs',
    priceJobCursorResume: '/customer-price-jobs/:runId/cursors/:partition/resume',
    notificationJobCursorResume: '/notifications/jobs/:runId/cursors/:partition/resume',
    emailResolveVariables: '/email/variables/resolve',
    scanVerify: '/documents/:id/verify',
    scanLink: '/documents/:id/link',
    pickDiscrepancies: '/inventory/discrepancies',
    itemLookup: '/inventory/items/lookup',
    vehicleHistory: '/fleet/vehicles/:id/history',
    tripSequence: '/dispatch/trips/:id/sequence',
  },
  /**
   * support-service (port 4012, web 0.1.0, 26 Nov 2026; plans/0.1.0/SUPPORT-SERVICE-CONTRACT.md): the guides (blogs). Readers:
   * the published guides (signed in: every visibility the person may read; `public`: published PUBLIC guides, no session).
   * Managers (blog:post_manage): every article, drafts, publish and unpublish, the revisions, and the audience of a guide for
   * chosen readers (people and auth's staff groups, 0.2.0: staff.staffGroups).
   */
  blogs: {
    list: '/blogs',
    one: '/blogs/:slug',
    publicList: '/blogs/public',
    publicOne: '/blogs/public/:slug',
    manage: '/blogs/manage',
    manageOne: '/blogs/manage/:id',
    publish: '/blogs/manage/:id/publish',
    unpublish: '/blogs/manage/:id/unpublish',
    revisions: '/blogs/manage/:id/revisions',
    audience: '/blogs/manage/:id/audience',
    // Contract section 11: screenshots, helpful-or-not, and one earlier version to restore
    image: '/blogs/images/:id',
    publicImage: '/blogs/public/images/:id',
    imageUpload: '/blogs/manage/images',
    feedback: '/blogs/:slug/feedback',
    feedbackList: '/blogs/manage/:id/feedback',
    revision: '/blogs/manage/:id/revisions/:version',
    // Contract section 12: tags (readers' search and filter; the manage page)
    tags: '/blogs/tags',
    publicTags: '/blogs/public/tags',
    manageTags: '/blogs/manage/tags',
    manageTag: '/blogs/manage/tags/:id',
    tagDeactivate: '/blogs/manage/tags/:id/deactivate',
    tagReactivate: '/blogs/manage/tags/:id/reactivate',
    tagMerge: '/blogs/manage/tags/:id/merge',
    // Contract section 14: a guide in sections (readers page through bodies and search inside one guide; writers edit one section)
    sections: '/blogs/:slug/sections',
    publicSections: '/blogs/public/:slug/sections',
    find: '/blogs/:slug/find',
    publicFind: '/blogs/public/:slug/find',
    draftSections: '/blogs/manage/:id/sections',
    draftSection: '/blogs/manage/:id/sections/:sectionId',
    sectionMove: '/blogs/manage/:id/sections/:sectionId/move',
    sectionRemove: '/blogs/manage/:id/sections/:sectionId/remove',
    sectionImport: '/blogs/manage/:id/sections/import',
    revisionRestore: '/blogs/manage/:id/revisions/:version/restore',
    // Contract section 16.6: a guide's audience changed in steps (add or remove), not sent back whole
    audienceAdd: '/blogs/manage/:id/audience/add',
    audienceRemove: '/blogs/manage/:id/audience/remove',
    // 0.2.0 part 5-8e (D2-59): related guides by shared tags, a guide's old addresses, the posts linking to it, the audit trail,
    // and one published version's words
    related: '/blogs/:slug/related',
    publicRelated: '/blogs/public/:slug/related',
    oldSlug: '/blogs/manage/:id/old-slugs/:slug',
    linkedFrom: '/blogs/manage/:id/linked-from',
    history: '/blogs/manage/history',
    revisionSections: '/blogs/manage/:id/revisions/:version/sections',
    // 0.2.0 step 5-17 (D2-59 B12): a reader's search followed to a guide (fire and forget), and the managers' searches that found nothing
    searchClick: '/blogs/searches/:id/click',
    searchMisses: '/blogs/manage/search-misses',
  },
  /**
   * 0.2.0 piece 9d (M1, N1's screen): each Kafka-consuming service's parked messages, the same shared controller under its own
   * prefix (infrastructure/messaging/parked-events.controller.ts): the list, one message, replay and dismiss (with a reason).
   * Read with admin:settings:view or :manage, replayed and dismissed with :manage. api/parkedMessages.ts maps a service to its four.
   */
  failedEvents: {
    analytics: '/analytics/failed-events',
    analyticsOne: '/analytics/failed-events/:id',
    analyticsReplay: '/analytics/failed-events/:id/replay',
    analyticsDismiss: '/analytics/failed-events/:id/dismiss',
    auth: '/auth/failed-events',
    authOne: '/auth/failed-events/:id',
    authReplay: '/auth/failed-events/:id/replay',
    authDismiss: '/auth/failed-events/:id/dismiss',
    compliance: '/compliance/failed-events',
    complianceOne: '/compliance/failed-events/:id',
    complianceReplay: '/compliance/failed-events/:id/replay',
    complianceDismiss: '/compliance/failed-events/:id/dismiss',
    documents: '/documents/failed-events',
    documentsOne: '/documents/failed-events/:id',
    documentsReplay: '/documents/failed-events/:id/replay',
    documentsDismiss: '/documents/failed-events/:id/dismiss',
    inventory: '/inventory/failed-events',
    inventoryOne: '/inventory/failed-events/:id',
    inventoryReplay: '/inventory/failed-events/:id/replay',
    inventoryDismiss: '/inventory/failed-events/:id/dismiss',
    logistics: '/logistics/failed-events',
    logisticsOne: '/logistics/failed-events/:id',
    logisticsReplay: '/logistics/failed-events/:id/replay',
    logisticsDismiss: '/logistics/failed-events/:id/dismiss',
    notifications: '/notifications/failed-events',
    notificationsOne: '/notifications/failed-events/:id',
    notificationsReplay: '/notifications/failed-events/:id/replay',
    notificationsDismiss: '/notifications/failed-events/:id/dismiss',
    orders: '/orders/failed-events',
    ordersOne: '/orders/failed-events/:id',
    ordersReplay: '/orders/failed-events/:id/replay',
    ordersDismiss: '/orders/failed-events/:id/dismiss',
    payables: '/payables/failed-events',
    payablesOne: '/payables/failed-events/:id',
    payablesReplay: '/payables/failed-events/:id/replay',
    payablesDismiss: '/payables/failed-events/:id/dismiss',
    receivables: '/receivables/failed-events',
    receivablesOne: '/receivables/failed-events/:id',
    receivablesReplay: '/receivables/failed-events/:id/replay',
    receivablesDismiss: '/receivables/failed-events/:id/dismiss',
    tally: '/tally/failed-events',
    tallyOne: '/tally/failed-events/:id',
    tallyReplay: '/tally/failed-events/:id/replay',
    tallyDismiss: '/tally/failed-events/:id/dismiss',
  },
  /**
   * 0.2.0 piece 13a (D2-49 amended): a cancel or change of a document that may be in Tally is recorded as requested and applied
   * only on Tally's confirmed outcome. The receipt and supplier payment undo (customer-receivables, procurement-payables), and
   * the withdraw of a request not yet handed to Tally, one per document kind.
   */
  tallyRequests: {
    receiptReverse: '/receivables/receipts/:id/reverse',
    receiptWithdraw: '/receivables/receipts/:id/tally-request/withdraw',
    officeCashWithdraw: '/office-cash/:id/tally-request/withdraw',
    creditNoteWithdraw: '/receivables/credit-notes/:id/tally-request/withdraw',
    paymentReverse: '/payables/payments/:id/reverse',
    paymentWithdraw: '/payables/payments/:id/tally-request/withdraw',
    billWithdraw: '/payables/bills/:id/tally-request/withdraw',
  },
  /** document-render-service (0.3.0 part D): is this PDF, or the code printed on it, one of ours? Public, no session. */
  documentCheck: {
    file: '/document-check/file/:sha256',
    code: '/document-check/code/:code',
  },
} as const;

type Groups = typeof ENDPOINTS;
/** Any path in ENDPOINTS. */
export type Endpoint = { [G in keyof Groups]: Groups[G][keyof Groups[G]] }[keyof Groups];

/** Every path in ENDPOINTS, for the tests. */
export const allEndpoints = (): Endpoint[] => Object.values(ENDPOINTS).flatMap((group) => Object.values(group) as Endpoint[]);

/** A path with its `:name` parts filled in, each URL-encoded. A part left without a value is an error, never a broken URL. */
export function pathOf(template: Endpoint, params: Readonly<Record<string, string>> = {}): string {
  return template.replace(/:([A-Za-z][A-Za-z0-9]*)/g, (_, name: string) => {
    const value = params[name];
    if (value === undefined) throw new Error(`pathOf: no value for :${name} in ${template}`);
    return encodeURIComponent(value);
  });
}
