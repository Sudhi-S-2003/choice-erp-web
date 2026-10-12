// Async facade over the in-memory services, shaped like the REST client the app will use
// once the Express backend lands. Swap these bodies for fetch() calls; hooks stay unchanged.
import type { OrderStatus } from '../types';
import * as dispatch from './dispatch';
import * as inventory from './inventory';
import * as lookups from './lookups';
import * as orders from './orders';
import * as overviewSvc from './overview';
import type { CounterPaymentInput, DeliverInput } from './schemas';
import * as settings from './settings';

const call = <T>(fn: () => T): Promise<T> => Promise.resolve().then(fn);

export const api = {
  customers: (search: string) => call(() => lookups.searchCustomers(search)),
  items: (search: string) => call(() => lookups.searchItems(search)),
  godowns: () => call(lookups.listGodowns),
  companies: () => call(lookups.listCompanies),
  users: () => call(lookups.listUsers),

  orders: (statuses?: OrderStatus[]) => call(() => orders.listOrders(statuses)),
  order: (id: string) => call(() => orders.getOrder(id)),
  orderAudit: (id: string) => call(() => orders.orderAudit(id)),
  createOrder: (body: unknown, actorId: string) => call(() => orders.createOrder(body, actorId)),
  counterSale: (body: unknown, payment: CounterPaymentInput, actorId: string) =>
    call(() => orders.createCounterSale(body, payment, actorId)),
  counterComplete: (id: string, payment: CounterPaymentInput, actorId: string) =>
    call(() => orders.counterComplete(id, payment, actorId)),
  adjustOrder: (id: string, body: unknown, actorId: string) => call(() => orders.adjustOrder(id, body, actorId)),
  cancelOrder: (id: string, reason: string, actorId: string) => call(() => orders.cancelOrder(id, reason, actorId)),
  approveCredit: (id: string, note: string, actorId: string) => call(() => orders.approveCreditOverride(id, { note }, actorId)),
  rejectCredit: (id: string, note: string, actorId: string) => call(() => orders.rejectCreditOverride(id, { note }, actorId)),
  receipts: () => call(orders.listReceipts),
  overview: () => call(overviewSvc.overview),
  settings: () => call(settings.getSettings),
  updateSettings: (body: unknown, actorId: string) => call(() => settings.updateSettings(body, actorId)),

  pickingQueue: () => call(inventory.pickingQueue),
  verifyOrder: (id: string, body: unknown, actorId: string) => call(() => inventory.verifyOrder(id, body, actorId)),
  logDamage: (body: unknown, actorId: string) => call(() => inventory.logDamage(body, actorId)),
  damageLogs: () => call(inventory.listDamageLogs),
  stock: () => call(inventory.stockOverview),

  dispatchStaging: () => call(dispatch.dispatchStaging),
  counterPickups: () => call(dispatch.counterPickups),
  fleet: () => call(dispatch.fleet),
  createManifest: (body: unknown, actorId: string) => call(() => dispatch.createManifest(body, actorId)),
  trips: () => call(dispatch.listTrips),
  trip: (id: string) => call(() => dispatch.getTrip(id)),
  driverTrips: (driverId: string) => call(() => dispatch.driverTrips(driverId)),
  startTrip: (id: string, startOdometer: number, driverId: string) => call(() => dispatch.startTrip(id, { startOdometer }, driverId)),
  deliverOrder: (id: string, body: DeliverInput, driverId: string) => call(() => dispatch.deliverOrder(id, body, driverId)),
  completeTrip: (id: string, endOdometer: number, driverId: string) => call(() => dispatch.completeTrip(id, { endOdometer }, driverId)),
};
