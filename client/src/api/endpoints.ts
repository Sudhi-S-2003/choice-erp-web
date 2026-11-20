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
    // Duties, handovers and the crew board (Stage 9)
    crewBoard: '/staff/crew-board',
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
    permissions: '/admin/permissions',
  },
  /** customer-receivables-service (port 4002): the customer master, a customer's ledger, credit and own prices. */
  customers: {
    list: '/customers',
    detail: '/customers/:id',
    ledger: '/customers/:id/ledger',
    creditCheck: '/customers/:id/credit-check',
    prices: '/customers/:id/prices',
    channel: '/customers/:id/channel',
    owner: '/customers/owner',
    /** The customer master by CSV (customer:manage): this book's customers, a sample, an import previewed first. */
    exportCsv: '/customers/export.csv',
    sampleCsv: '/customers/sample.csv',
    importPreview: '/customers/import/preview',
    import: '/customers/import',
    openingStatus: '/customers/opening/status',
    openingSample: '/customers/opening/sample.csv',
    openingPreview: '/customers/opening/preview',
    openingPost: '/customers/opening/post',
    openingCashBankSample: '/customers/opening/cash-bank/sample.csv',
    openingCashBankPreview: '/customers/opening/cash-bank/preview',
    openingCashBankPost: '/customers/opening/cash-bank/post',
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
    receipts: '/orders/receipts',
    priceSettings: '/orders/price-settings',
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
    stock: '/inventory/stock',
    openingStatus: '/inventory/opening/status',
    openingSample: '/inventory/opening/sample.csv',
    openingImport: '/inventory/opening/import',
    openingConfirm: '/inventory/opening/confirm',
    openingGoLive: '/inventory/opening/go-live',
    godowns: '/inventory/godowns',
    batches: '/inventory/batches',
    alerts: '/inventory/alerts',
    damageLog: '/inventory/damage-log',
    queue: '/inventory/queue',
    /** Picked, not yet released (inventory:pick_view): verified cards still waiting for their invoice, paged (review P5). */
    picked: '/inventory/picked',
    pickCard: '/inventory/orders/:id',
    verify: '/inventory/orders/:id/verify',
    countsDue: '/inventory/stocktake/counts-due',
    count: '/inventory/stocktake/counts/:id',
    countSubmit: '/inventory/stocktake/counts/:id/submit',
    countStart: '/inventory/stocktake/schedules/:id/start',
    returns: '/inventory/returns',
    returnDetail: '/inventory/returns/:id',
    returnInspect: '/inventory/returns/:id/inspect',
    transfers: '/inventory/transfers',
    transfer: '/inventory/transfers/:id',
    transferReceive: '/inventory/transfers/:id/receive',
  },
  /** inventory-godown-service (port 4004): stock documents (adjustments, write-offs, releases), under their own path. */
  stockDocs: {
    list: '/stock-docs',
  },
  /** logistics-dispatch-service: yards, vehicles and the fleet board. */
  fleet: {
    yards: '/fleet/yards',
    yard: '/fleet/yards/:id',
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
    vehicleDocuments: '/fleet/vehicles/:id/documents',
    vehicleDocument: '/fleet/vehicles/:id/documents/:documentId',
    vehicleDocumentRemove: '/fleet/vehicles/:id/documents/:documentId/remove',
    expiringDocuments: '/fleet/documents/expiring',
  },
  /** logistics-dispatch-service: staging, trips and their release (billing). */
  dispatch: {
    staging: '/dispatch/staging',
    counterPickups: '/dispatch/counter-pickups',
    trips: '/dispatch/trips',
    trip: '/dispatch/trips/:id',
    release: '/dispatch/trips/:id/release',
    overrideOptions: '/dispatch/override-options',
    addStop: '/dispatch/trips/:id/add-stop',
    moveStop: '/dispatch/orders/:id/move-stop',
    removeStop: '/dispatch/orders/:id/remove-stop',
  },
  /** logistics-dispatch-service: the security gate's load check. */
  security: {
    loadingTrips: '/security/loading-trips',
    claim: '/security/trips/:id/claim',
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
    supplierLedger: '/purchase/suppliers/:id/ledger',
    unbilledGrns: '/purchase/suppliers/:id/unbilled-grns',
    openingStatus: '/purchase/suppliers/opening/status',
    openingSample: '/purchase/suppliers/opening/sample.csv',
    openingPreview: '/purchase/suppliers/opening/preview',
    openingPost: '/purchase/suppliers/opening/post',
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
    priceSet: '/inventory/price-lists/:itemId',
    priceScheduled: '/inventory/price-lists/:itemId/scheduled',
    priceImportPreview: '/inventory/price-lists/import/preview',
    priceImport: '/inventory/price-lists/import',
    customerPrice: '/customers/:id/prices/:itemId',
    owners: '/owners',
    ownerStaff: '/owners/:id/staff',
  },
  /**
   * notification-email-service (port 4009): the outbox, the sender and switches, templates and notices (Stage 7). A
   * customer's address is on customer-receivables-service.
   */
  email: {
    outbox: '/email/outbox',
    message: '/email/outbox/:id',
    requeue: '/email/outbox/requeue',
    runScheduled: '/email/outbox/run-scheduled',
    withoutEmail: '/email/customers-without-email',
    settings: '/email/settings',
    templates: '/email/templates',
    template: '/email/templates/:event',
    templatePreview: '/email/templates/:event/preview',
    templateReset: '/email/templates/:event/reset',
    notices: '/notices',
    noticePreview: '/notices/preview',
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
    productRequests: '/products/requests',
    productApprove: '/products/requests/:id/approve',
    productReject: '/products/requests/:id/reject',
  },
  /** tally-sync-service (port 4011): the sync console and the supervisor's actions on it (Stage 7). */
  tally: {
    chips: '/tally/chips',
    notYet: '/tally/not-yet',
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
    tenderBank: '/tally/tender-banks/:mode',
  },
  /** compliance-einvoice-service: an order's e-Invoice and e-Way Bill, the document PDFs and the GST returns (Stage 7). */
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
  },
} as const;

type Groups = typeof ENDPOINTS;
/** Any path in ENDPOINTS. */
export type Endpoint = { [G in keyof Groups]: Groups[G][keyof Groups[G]] }[keyof Groups];

/** Every path in ENDPOINTS, for the tests. */
export const allEndpoints = (): Endpoint[] => Object.values(ENDPOINTS).flatMap((group) => Object.values(group) as Endpoint[]);

/** A path with its `:name` parts filled in, each URL-encoded. A part left without a value is an error, never a broken URL. */
export function pathOf(template: Endpoint, params: Readonly<Record<string, string>> = {}): string {
  return template.replace(/:([A-Za-z]+)/g, (_, name: string) => {
    const value = params[name];
    if (value === undefined) throw new Error(`pathOf: no value for :${name} in ${template}`);
    return encodeURIComponent(value);
  });
}
