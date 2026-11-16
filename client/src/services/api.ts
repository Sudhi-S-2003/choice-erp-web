// Async facade over the in-memory services, shaped like the REST client. In live mode (VITE_API_MODE=live) the
// methods in live/liveApi.ts call the real backend instead; the rest keep running here. Hooks stay unchanged.
import type { CompanyCode, Database, EmailEvent, OpeningKind, OrderStatus, PoStatus, SalesOrder, ScanKind } from '../types';
import * as activity from './activity';
import * as alerts from './alerts';
import * as channels from './channels';
import * as collections from './collections';
import * as company from './company';
import * as compliance from './compliance';
import { getDb } from './db';
import * as counter from './counter';
import * as creditNotes from './creditNotes';
import * as officeCash from './officeCash';
import * as stockDocs from './stockDocs';
import * as crew from './crew';
import * as dashboard from './dashboard';
import * as dispatch from './dispatch';
import * as duties from './duties';
import * as email from './email';
import * as godowns from './godowns';
import * as intercompany from './intercompany';
import * as inventory from './inventory';
import * as itemMaster from './itemMaster';
import * as lookups from './lookups';
import * as movements from './movements';
import * as opening from './opening';
import * as orders from './orders';
import * as overrides from './overrides';
import * as owners from './owners';
import * as overviewSvc from './overview';
import * as payables from './payables';
import * as pricing from './pricing';
import * as purchase from './purchase';
import * as reorder from './reorder';
import * as reports from './reports';
import * as scan from './scan';
import * as security from './security';
import type { ActivityQuery, CounterPaymentInput, DeliverInput, ReportQuery } from './schemas';
import * as settings from './settings';
import * as shortcodes from './shortcodes';
import * as staff from './staff';
import * as stocktake from './stocktake';
import * as transfers from './transfers';
import * as worldMarket from './worldMarket';
import * as yards from './yards';
import * as tally from './tally/console';
import { LIVE } from './live/config';
import { liveApi } from './live/liveApi';
import type { TallyDirectKind } from '../types';

const call = <T>(fn: () => T): Promise<T> => Promise.resolve().then(fn);

const mockApi = {
  customers: (search: string) => call(() => lookups.searchCustomers(search)),
  items: (search: string) => call(() => lookups.searchItems(search)),
  godowns: () => call(lookups.listGodowns),
  companies: () => call(company.listCompanies),
  updateCompany: (id: string, body: unknown, actorId: string) => call(() => company.updateCompany(id, body, actorId)),
  users: () => call(lookups.listUsers),
  setUserRoles: (userId: string, roles: string[], actorId: string) => call(() => staff.setUserRoles(userId, { roles }, actorId)),
  setShortCode: (itemId: string, shortCode: string | null, actorId: string) => call(() => shortcodes.setShortCode(itemId, { shortCode }, actorId)),
  suggestShortCode: (itemId: string) => call(() => shortcodes.suggestFor(itemId)),

  orders: (statuses?: OrderStatus[]) => call(() => orders.listOrders(statuses)),
  order: (id: string) => call(() => orders.getOrder(id)),
  orderAudit: (id: string) => call(() => orders.orderAudit(id)),
  createOrder: (body: unknown, actorId: string) => call(() => orders.createOrder(body, actorId)),
  counterSale: (body: unknown, payment: CounterPaymentInput, actorId: string) =>
    call(() => orders.createCounterSale(body, payment, actorId)),
  counterComplete: (id: string, payment: CounterPaymentInput, actorId: string) =>
    call(() => orders.counterComplete(id, payment, actorId)),
  adjustOrder: (id: string, body: unknown, actorId: string) => call(() => orders.adjustOrder(id, body, actorId)),
  requestRecheck: (id: string, reason: string, actorId: string) => call(() => orders.requestRecheck(id, { reason }, actorId)),
  revokeFromTrip: (id: string, reason: string, actorId: string) => call(() => orders.revokeFromTrip(id, { reason }, actorId)),
  cancelOrder: (id: string, reason: string, actorId: string) => call(() => orders.cancelOrder(id, reason, actorId)),
  approveCredit: (id: string, note: string, actorId: string) => call(() => orders.approveCreditOverride(id, { note }, actorId)),
  rejectCredit: (id: string, note: string, actorId: string) => call(() => orders.rejectCreditOverride(id, { note }, actorId)),
  receipts: () => call(orders.listReceipts),
  overview: () => call(overviewSvc.overview),
  settings: () => call(settings.getSettings),
  updateSettings: (body: unknown, actorId: string) => call(() => settings.updateSettings(body, actorId)),
  numbering: () => call(settings.numbering),
  updateNumbering: (body: unknown, actorId: string) => call(() => settings.updateNumbering(body, actorId)),

  pickingQueue: () => call(inventory.pickingQueue),
  verifyOrder: (id: string, body: unknown, actorId: string) => call(() => inventory.verifyOrder(id, body, actorId)),
  logDamage: (body: unknown, actorId: string) => call(() => inventory.logDamage(body, actorId)),
  damageLogs: () => call(inventory.listDamageLogs),
  stock: () => call(inventory.stockOverview),
  inventoryAlerts: () => call(alerts.listInventoryAlerts),
  transfers: () => call(transfers.listTransfers),
  createTransfer: (body: unknown, actorId: string) => call(() => transfers.createTransfer(body, actorId)),
  receiveTransfer: (id: string, parkedAtYardId: string, actorId: string) => call(() => transfers.receiveTransfer(id, { parkedAtYardId }, actorId)),

  dispatchStaging: () => call(dispatch.dispatchStaging),
  counterPickups: () => call(dispatch.counterPickups),
  fleet: () => call(dispatch.fleet),
  assignTrip: (body: unknown, actorId: string) => call(() => dispatch.assignTrip(body, actorId)),
  releaseTrip: (id: string, actorId: string) => call(() => dispatch.releaseTrip(id, actorId)),
  loadingTrips: () => call(security.loadingTrips),
  markLoaded: (orderId: string, lineIds: string[], loaded: boolean, actorId: string) => call(() => security.markLoaded(orderId, { lineIds, loaded }, actorId)),
  flagLoadLine: (orderId: string, body: unknown, actorId: string) => call(() => security.flagLoadLine(orderId, body, actorId)),
  signOffLoad: (tripId: string, actorId: string) => call(() => security.signOffLoad(tripId, actorId)),
  trips: () => call(dispatch.listTrips),
  trip: (id: string) => call(() => dispatch.getTrip(id)),
  driverTrips: (driverId: string) => call(() => dispatch.driverTrips(driverId)),
  startTrip: (id: string, startOdometer: number, takenFromYardId: string, driverId: string) => call(() => dispatch.startTrip(id, { startOdometer, takenFromYardId }, driverId)),
  deliverOrder: (id: string, body: DeliverInput, driverId: string) => call(() => dispatch.deliverOrder(id, body, driverId)),
  completeTrip: (id: string, endOdometer: number, parkedAtYardId: string, driverId: string) => call(() => dispatch.completeTrip(id, { endOdometer, parkedAtYardId }, driverId)),

  // D: supervisor overrides on trips on the road; yards, the fleet board and vehicle location history.
  addStop: (tripId: string, body: unknown, actorId: string) => call(() => overrides.addStop(tripId, body, actorId)),
  removeStop: (orderId: string, reason: string, actorId: string) => call(() => overrides.removeStop(orderId, { reason }, actorId)),
  moveStop: (orderId: string, toTripId: string, reason: string, actorId: string) => call(() => overrides.moveStop(orderId, { toTripId, reason }, actorId)),
  overrideOptions: () => call(overrides.overrideOptions),
  yards: () => call(yards.listYards),
  createYard: (name: string, actorId: string) => call(() => yards.createYard({ name }, actorId)),
  renameYard: (id: string, name: string, actorId: string) => call(() => yards.renameYard(id, { name }, actorId)),
  removeYard: (id: string, actorId: string) => call(() => yards.removeYard(id, actorId)),
  setVehicleYard: (vehicleId: string, yardId: string, reason: string, actorId: string) => call(() => yards.setVehicleYard(vehicleId, { yardId, reason }, actorId)),
  fleetBoard: () => call(yards.fleetBoard),
  vehicleHistory: (vehicleId: string) => call(() => yards.vehicleHistory(vehicleId)),

  receivables: () => call(collections.listReceivables),
  customerLedger: (customerId: string) => call(() => collections.customerLedger(customerId)),
  recordCollection: (body: unknown, actorId: string) => call(() => collections.recordCollection(body, actorId)),
  counterDay: (date?: string) => call(() => counter.counterDay(date)),
  openCounter: (body: unknown, actorId: string) => call(() => counter.openCounter(body, actorId)),
  receiveHandover: (body: unknown, actorId: string) => call(() => counter.receiveHandover(body, actorId)),
  receiveFromCollector: (body: unknown, actorId: string) => call(() => counter.receiveFromCollector(body, actorId)),
  myCash: (userId: string) => call(() => counter.myCash(userId)),
  closeCounter: (body: unknown, actorId: string) => call(() => counter.closeCounter(body, actorId)),
  crewBoard: () => call(() => crew.crewBoard()),
  claimDuty: (kind: 'PICK' | 'LOAD_CHECK', id: string, actorId: string) => call(() => duties.claimDuty(kind, id, actorId)),
  handovers: () => call(duties.listHandovers),
  myHandovers: (userId: string) => call(() => duties.myHandovers(userId)),
  requestHandover: (body: unknown, actorId: string) => call(() => duties.requestHandover(body, actorId)),
  acceptHandover: (id: string, actorId: string) => call(() => duties.acceptHandover(id, actorId)),
  declineHandover: (id: string, note: string, actorId: string) => call(() => duties.declineHandover(id, { note }, actorId)),
  forceHandover: (id: string, note: string, actorId: string) => call(() => duties.forceHandover(id, { note }, actorId)),
  dashboard: (period: dashboard.DashboardPeriod) => call(() => dashboard.managementDashboard(period)),
  report: (query: ReportQuery) => call(() => reports.runReport(query)),
  activity: (query: ActivityQuery) => call(() => activity.activityLog(query)),

  // E: purchase — suppliers, POs, two-step receiving, supplier bills, payments.
  suppliers: () => call(payables.listSupplierViews),
  createSupplier: (body: unknown, actorId: string) => call(() => purchase.createSupplier(body, actorId)),
  updateSupplier: (id: string, body: unknown, actorId: string) => call(() => purchase.updateSupplier(id, body, actorId)),
  supplierLedger: (id: string) => call(() => payables.supplierLedger(id)),
  purchaseOrders: (statuses?: PoStatus[]) => call(() => purchase.listPos(statuses)),
  purchaseOrder: (id: string) => call(() => purchase.getPo(id)),
  savePo: (body: unknown, actorId: string) => call(() => purchase.savePo(body, actorId)),
  submitPo: (id: string, actorId: string) => call(() => purchase.submitPoForApproval(id, actorId)),
  approvePo: (id: string, note: string, actorId: string) => call(() => purchase.approvePo(id, { note }, actorId)),
  rejectPo: (id: string, note: string, actorId: string) => call(() => purchase.rejectPo(id, { note }, actorId)),
  sendPo: (id: string, actorId: string) => call(() => purchase.sendPo(id, actorId)),
  cancelPo: (id: string, note: string, actorId: string) => call(() => purchase.cancelPo(id, { note }, actorId)),
  shortClosePo: (id: string, note: string, actorId: string) => call(() => purchase.shortClosePo(id, { note }, actorId)),
  itemMovements: (itemId: string, godownId: string | null) => call(() => movements.itemMovements(itemId, godownId)),
  reorderList: () => call(() => reorder.reorderList()),
  reorderFor: (itemIds: string[]) => call(() => reorder.reorderFor(itemIds)),
  receivingNotes: () => call(purchase.listGrns),
  receivingNote: (id: string) => call(() => purchase.getGrn(id)),
  inspectionQueue: () => call(purchase.inspectionQueue),
  recordArrival: (body: unknown, actorId: string) => call(() => purchase.recordArrival(body, actorId)),
  reassignGrn: (id: string, assignedTo: string, actorId: string) => call(() => purchase.reassignGrn(id, { assignedTo }, actorId)),
  inspectGrn: (id: string, body: unknown, actorId: string) => call(() => purchase.inspectGrn(id, body, actorId)),
  supplierBills: () => call(payables.listBills),
  supplierBill: (id: string) => call(() => payables.getBill(id)),
  unbilledGrns: (supplierId: string) => call(() => payables.unbilledGrns(supplierId)),
  expectedBillLines: (supplierId: string, grnIds: string[]) => call(() => payables.expectedLines(supplierId, grnIds)),
  previewBill: (body: unknown) => call(() => payables.previewBill(body)),
  enterBill: (body: unknown, actorId: string) => call(() => payables.enterBill(body, actorId)),
  acceptBill: (id: string, note: string, actorId: string) => call(() => payables.acceptBillDifference(id, { note }, actorId)),
  cancelBill: (id: string, note: string, actorId: string) => call(() => payables.cancelBill(id, { note }, actorId)),
  supplierPayments: () => call(payables.listPayments),
  paySupplier: (body: unknown, actorId: string) => call(() => payables.recordSupplierPayment(body, actorId)),

  // E: stock-take reminders and blind counts.
  stockTake: () => call(stocktake.stockTakeOverview),
  godownCounts: () => call(stocktake.listGodownCounts),
  countSheet: (id: string) => call(() => stocktake.countSheet(id)),
  createCountSchedule: (body: unknown, actorId: string) => call(() => stocktake.createSchedule(body, actorId)),
  setCountScheduleActive: (id: string, active: boolean, actorId: string) => call(() => stocktake.setScheduleActive(id, active, actorId)),
  startCount: (scheduleId: string, actorId: string) => call(() => stocktake.startCount(scheduleId, actorId)),
  submitCount: (id: string, body: unknown, actorId: string) => call(() => stocktake.submitCount(id, body, actorId)),
  approveCount: (id: string, note: string, actorId: string) => call(() => stocktake.approveCount(id, { note }, actorId)),
  rejectCount: (id: string, note: string, actorId: string) => call(() => stocktake.rejectCount(id, { note }, actorId)),

  // F: scan & identify — scanned documents, conversions, new-product requests.
  scans: (kind: ScanKind) => call(() => scan.listScans(kind)),
  scan: (id: string, overrides: scan.ScanOverrides = {}) => call(() => scan.getScan(id, overrides)),
  registerScan: (body: unknown, actorId: string) => call(() => scan.registerScan(body, actorId)),
  scanToOrder: (id: string, body: unknown, actorId: string) => call(() => scan.convertToOrder(id, body, actorId)),
  scanToBill: (id: string, body: unknown, actorId: string) => call(() => scan.convertToBill(id, body, actorId)),
  discardScan: (id: string, note: string, actorId: string) => call(() => scan.discardScan(id, { note }, actorId)),
  productRequests: () => call(scan.listProductRequests),
  productGroups: () => call(scan.productGroups),
  requestProduct: (body: unknown, actorId: string) => call(() => scan.requestProduct(body, actorId)),
  approveProduct: (id: string, body: unknown, actorId: string) => call(() => scan.approveProduct(id, body, actorId)),
  rejectProduct: (id: string, note: string, actorId: string) => call(() => scan.rejectProduct(id, { note }, actorId)),

  // F: customer e-mail — addresses, settings, templates, notices, the outbox.
  updateCustomerEmail: (customerId: string, email_: string | null, actorId: string) => call(() => email.updateCustomerEmail(customerId, { email: email_ }, actorId)),
  emailSettings: () => call(email.getEmailSettings),
  updateEmailSettings: (body: unknown, actorId: string) => call(() => email.updateEmailSettings(body, actorId)),
  emailTemplates: () => call(email.listTemplates),
  saveEmailTemplate: (event: EmailEvent, body: unknown, actorId: string) => call(() => email.saveTemplate(event, body, actorId)),
  resetEmailTemplate: (event: EmailEvent, actorId: string) => call(() => email.resetTemplate(event, actorId)),
  previewEmailTemplate: (event: EmailEvent, draft: { subject: string; body: string }) => call(() => email.previewTemplate(event, draft)),
  emailOutbox: (query: email.OutboxQuery) => call(() => email.emailOutbox(query)),
  emailMessage: (id: string) => call(() => email.emailMessage(id)),
  customersWithoutEmail: () => call(email.customersWithoutEmail),
  requeueEmails: (ids: string[], actorId: string) => call(() => email.requeueEmails({ ids }, actorId)),
  runScheduledEmails: () => call(() => email.runScheduledEmails()),
  notices: () => call(email.listNotices),
  previewNotice: (body: unknown) => call(() => email.previewNotice(body)),
  sendNotice: (body: unknown, actorId: string) => call(() => email.sendNotice(body, actorId)),

  // A1: godowns per company, sister-company invoices (Incoming), opening balances.
  manageGodowns: () => call(godowns.manageGodowns),
  createGodown: (body: unknown, actorId: string) => call(() => godowns.createGodown(body, actorId)),
  updateGodown: (id: string, body: unknown, actorId: string) => call(() => godowns.updateGodown(id, body, actorId)),
  setGodownActive: (id: string, active: boolean, actorId: string) => call(() => godowns.setGodownActive(id, active, actorId)),
  moveGodown: (id: string, to: CompanyCode, actorId: string) => call(() => godowns.moveGodown(id, { to }, actorId)),
  incoming: () => call(intercompany.listIncoming),
  receiveIncoming: (id: string, body: intercompany.ReceiveIncomingInput, actorId: string) => call(() => intercompany.receiveIncoming(id, body, actorId)),
  billIncoming: (id: string, note: string | undefined, actorId: string) => call(() => intercompany.billIncoming(id, { note }, actorId)),
  openingStatus: () => call(opening.openingStatus),
  openingSample: (kind: OpeningKind) => call(() => opening.openingSample(kind)),
  previewOpening: (kind: OpeningKind, text: string) => call(() => opening.previewOpening(kind, text)),
  postOpening: (kind: OpeningKind, text: string, replace: boolean, actorId: string) => call(() => opening.postOpening(kind, text, { replace }, actorId)),
  markGoLive: (actorId: string) => call(() => opening.markGoLive(actorId)),

  // A2: channels (invoice series), collection owners, World Market items, dormant items.
  setCustomerChannel: (customerId: string, channel: string, reason: string, actorId: string) => call(() => channels.setCustomerChannel(customerId, { channel, reason }, actorId)),
  owners: () => call(owners.listOwners),
  setOwnerStaff: (ownerId: string, staffUserId: string | null, actorId: string) => call(() => owners.setOwnerStaff(ownerId, { staffUserId }, actorId)),
  assignOwner: (customerIds: string[], ownerId: string | null, reason: string, actorId: string) => call(() => owners.assignOwner({ customerIds, ownerId, reason }, actorId)),
  worldMarketLinks: () => call(worldMarket.worldMarketLinks),
  confirmWmLink: (itemId: string, actorId: string) => call(() => worldMarket.confirmWmLink(itemId, actorId)),
  unlinkWm: (itemId: string, reason: string, actorId: string) => call(() => worldMarket.unlinkWm(itemId, { reason }, actorId)),
  linkWm: (wmItemId: string, targetItemId: string, actorId: string) => call(() => worldMarket.linkWm(wmItemId, { targetItemId }, actorId)),
  setItemDormant: (itemId: string, dormant: boolean, reason: string | undefined, actorId: string) => call(() => itemMaster.setItemDormant(itemId, { dormant, reason }, actorId)),

  // A3: price lists, customer prices, the price check and hold, margin.
  priceLists: (q: pricing.PriceListQuery) => call(() => pricing.priceLists(q)),
  setListPrice: (body: unknown, actorId: string) => call(() => pricing.setListPrice(body, actorId)),
  cancelScheduledPrice: (body: unknown, actorId: string) => call(() => pricing.cancelScheduledPrice(body, actorId)),
  priceHistory: (itemId: string) => call(() => pricing.priceHistory(itemId)),
  exportPriceCsv: () => call(pricing.exportPriceCsv),
  priceSampleCsv: () => call(pricing.priceSampleCsv),
  previewPriceCsv: (text: string) => call(() => pricing.previewPriceCsv(text)),
  importPriceCsv: (text: string, reason: string, actorId: string) => call(() => pricing.importPriceCsv(text, { reason }, actorId)),
  customerPrices: (customerId: string) => call(() => pricing.customerPrices(customerId)),
  setCustomerPrice: (body: unknown, actorId: string) => call(() => pricing.setCustomerPrice(body, actorId)),
  removeCustomerPrice: (body: unknown, actorId: string) => call(() => pricing.removeCustomerPrice(body, actorId)),
  pricePreview: (input: pricing.PriceCheckInput, actorId: string) => call(() => pricing.pricePreview(input, actorId)),
  priceReview: (orderId: string, actorId: string) => call(() => pricing.priceReview(orderId, actorId)),
  approvePrice: (id: string, note: string, actorId: string) => call(() => orders.approvePriceHold(id, { note }, actorId)),
  rejectPrice: (id: string, note: string, actorId: string) => call(() => orders.rejectPriceHold(id, { note }, actorId)),
  // A4: credit notes and returned goods.
  creditNotes: () => call(creditNotes.creditNotes),
  creditNote: (id: string) => call(() => creditNotes.getCreditNote(id)),
  creditableInvoices: (search: string) => call(() => creditNotes.creditableInvoices(search)),
  invoiceForCredit: (orderId: string) => call(() => creditNotes.invoiceFor(orderId)),
  previewCreditNote: (body: unknown) => call(() => creditNotes.previewCreditNote(body)),
  raiseCreditNote: (body: unknown, actorId: string) => call(() => creditNotes.raiseCreditNote(body, actorId)),
  approveCreditNote: (id: string, note: string, actorId: string) => call(() => creditNotes.approveCreditNote(id, { note }, actorId)),
  rejectCreditNote: (id: string, note: string, actorId: string) => call(() => creditNotes.rejectCreditNote(id, { note }, actorId)),
  setOffCredit: (id: string, body: unknown, actorId: string) => call(() => creditNotes.setOffCredit(id, body, actorId)),
  returns: () => call(creditNotes.listReturns),
  returnInspection: (id: string) => call(() => creditNotes.getReturn(id)),
  inspectReturn: (id: string, body: unknown, actorId: string) => call(() => creditNotes.inspectReturn(id, body, actorId)),
  acknowledgeReturnFlag: (id: string, note: string, actorId: string) => call(() => creditNotes.acknowledgeReturnFlag(id, { note }, actorId)),

  // A4: stock adjustments, write-offs and releases.
  stockDocs: (actorId: string) => call(() => stockDocs.listStockDocs(actorId)),
  raiseStockDoc: (body: unknown, actorId: string) => call(() => stockDocs.raiseStockDoc(body, actorId)),
  approveStockDoc: (id: string, note: string, actorId: string) => call(() => stockDocs.approveStockDoc(id, { note }, actorId)),
  rejectStockDoc: (id: string, note: string, actorId: string) => call(() => stockDocs.rejectStockDoc(id, { note }, actorId)),

  // A4: the office cash book, cash to the MD, Contra, petty cash, banks and expense heads.
  officeCash: () => call(officeCash.listOfficeCash),
  cashLists: () => call(officeCash.listCashLists),
  cashToMd: (body: unknown, actorId: string) => call(() => officeCash.cashToMd(body, actorId)),
  recordContra: (body: unknown, actorId: string) => call(() => officeCash.recordContra(body, actorId)),
  raisePetty: (body: unknown, actorId: string) => call(() => officeCash.raisePetty(body, actorId)),
  approvePetty: (id: string, note: string, actorId: string) => call(() => officeCash.approvePetty(id, { note }, actorId)),
  rejectPetty: (id: string, note: string, actorId: string) => call(() => officeCash.rejectPetty(id, { note }, actorId)),
  saveBank: (body: unknown, actorId: string) => call(() => officeCash.saveBank(body, actorId)),
  saveExpenseHead: (body: unknown, actorId: string) => call(() => officeCash.saveExpenseHead(body, actorId)),

  // A5: the Tally sync, simulated: nothing is sent to Tally. Chips for everyone; the console for the supervisor and the MD.
  tallyChips: () => call(tally.tallyChips),
  notYetInTally: (actorId: string) => call(() => tally.notYetInTally(actorId)),
  tallyConsole: (actorId: string) => call(() => tally.tallyConsole(actorId)),
  tallySister: (actorId: string) => tally.tallySister(actorId),
  tallySearch: (q: string, actorId: string) => call(() => tally.tallySearch(q, actorId)),
  tallyJob: (id: string, actorId: string) => call(() => tally.tallyJob(id, actorId)),
  tallyXml: (input: { jobId?: string; from?: string; to?: string }, actorId: string) => call(() => tally.tallyXml(input, actorId)),
  tallyPause: (paused: boolean, actorId: string) => call(() => tally.setPaused(paused, actorId)),
  tallySendNext: (actorId: string) => call(() => tally.sendNext(actorId)),
  tallyFault: (fault: tally.TallyFault, on: boolean, actorId: string) => call(() => tally.setFault(fault, on, actorId)),
  tallyEnterDirect: (kind: TallyDirectKind, actorId: string) => call(() => tally.enterDirect(kind, actorId)),
  tallyEditVoucher: (voucherId: string | null, actorId: string) => call(() => tally.editInTally(voucherId, actorId)),
  tallyDeleteVoucher: (voucherId: string | null, actorId: string) => call(() => tally.deleteInTally(voucherId, actorId)),
  tallyRetry: (id: string, actorId: string) => call(() => tally.retryJob(id, actorId)),
  tallyFix: (id: string, name: string, actorId: string) => call(() => tally.fixMappingAndRetry(id, { name }, actorId)),
  tallyResolveJob: (id: string, note: string, actorId: string) => call(() => tally.resolveJob(id, { note }, actorId)),
  tallyResend: (id: string, actorId: string) => call(() => tally.resendAppVersion(id, actorId)),
  tallyAccept: (id: string, note: string, actorId: string) => call(() => tally.acceptTally(id, { note }, actorId)),
  tallyBringIn: (id: string, actorId: string) => call(() => tally.bringIntoApp(id, actorId)),
  tallyResolveDifference: (id: string, note: string, actorId: string) => call(() => tally.resolveDifference(id, { note }, actorId)),
  tallyRemoveDirect: (id: string, note: string, actorId: string) => call(() => tally.removeFromTally(id, { note }, actorId)),
  tallyNightly: (actorId: string) => call(() => tally.nightlyCheck(actorId)),
  tallySetSyncStart: (date: string, actorId: string) => call(() => tally.setSyncStart(date, actorId)),
  tallySetTenderBank: (mode: 'UPI' | 'BANK' | 'CARD' | 'CHEQUE', bankId: string | null, actorId: string) => call(() => tally.setTenderBank(mode, bankId, actorId)),

  einvoiceJson: (orderId: string) => call(() => compliance.einvoiceJson(getDb() as Database, getDb().orders.find((o) => o.id === orderId)! as SalesOrder)),
};

export type MockApi = typeof mockApi;

/** The app's API: the in-browser services, with the live methods swapped in when live mode is on. */
export const api: MockApi = LIVE ? { ...mockApi, ...liveApi } : mockApi;
