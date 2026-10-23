// Async facade over the in-memory services, shaped like the REST client the app will use
// once the Express backend lands. Swap these bodies for fetch() calls; hooks stay unchanged.
import type { OrderStatus } from '../types';
import * as activity from './activity';
import * as alerts from './alerts';
import * as collections from './collections';
import * as company from './company';
import * as counter from './counter';
import * as crew from './crew';
import * as dashboard from './dashboard';
import * as dispatch from './dispatch';
import * as duties from './duties';
import * as inventory from './inventory';
import * as lookups from './lookups';
import * as orders from './orders';
import * as overviewSvc from './overview';
import * as reports from './reports';
import * as security from './security';
import type { ActivityQuery, CounterPaymentInput, DeliverInput, ReportQuery } from './schemas';
import * as settings from './settings';
import * as shortcodes from './shortcodes';
import * as staff from './staff';
import * as transfers from './transfers';

const call = <T>(fn: () => T): Promise<T> => Promise.resolve().then(fn);

export const api = {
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
  receiveTransfer: (id: string, actorId: string) => call(() => transfers.receiveTransfer(id, actorId)),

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
  startTrip: (id: string, startOdometer: number, driverId: string) => call(() => dispatch.startTrip(id, { startOdometer }, driverId)),
  deliverOrder: (id: string, body: DeliverInput, driverId: string) => call(() => dispatch.deliverOrder(id, body, driverId)),
  completeTrip: (id: string, endOdometer: number, driverId: string) => call(() => dispatch.completeTrip(id, { endOdometer }, driverId)),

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
};
