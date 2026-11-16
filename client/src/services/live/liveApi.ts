// Live mode: the methods of `api` that run on the real backend. Each keeps the signature and the answer
// shape of the in-browser method it replaces, so hooks and screens do not change. `actorId` arguments are
// ignored: the server takes the person from the token. Methods not listed here still run in this browser.
import type { MockApi } from '../api';
import type { CounterPaymentInput } from '../schemas';
import type { OrderStatus } from '../../types';
import { toAuditView, toCustomerPrice, toCustomerView, toGodown, toItemView, toOrderView, toReceiptView, withApiLevel, withUsers } from './adapters';
import { http, listAll } from './http';

// API records are read field by field; their full types live in the API docs.
type Json = Record<string, any>;
type R<K extends keyof MockApi> = Awaited<ReturnType<MockApi[K]>>;

const id = (v: string) => encodeURIComponent(v);

/** Runs `fn` over `rows`, `limit` at a time (detail reads for a work queue). */
async function mapLimit<T, U>(rows: T[], limit: number, fn: (row: T) => Promise<U>): Promise<U[]> {
  const out: U[] = new Array(rows.length);
  let next = 0;
  const worker = async () => {
    while (next < rows.length) {
      const i = next++;
      out[i] = await fn(rows[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, rows.length) }, worker));
  return out;
}

/** Work queues (a status filter) are short and their screens read every line, so each order is read in full. */
const HYDRATE_UP_TO = 60;

export const liveApi = {
  // Lookups.
  customers: async (search: string) => (await listAll<Json>('/customers', { search }, 5)).map(toCustomerView) as R<'customers'>,
  items: async (search: string) => (await listAll<Json>('/inventory/items', { search }, 10)).map(toItemView) as R<'items'>,
  godowns: async () => (await listAll<Json>('/inventory/godowns')).map(toGodown) as R<'godowns'>,

  // Orders.
  orders: async (statuses?: OrderStatus[]) => {
    const rows = await listAll<Json>('/orders', { status: statuses, sortBy: 'updatedAt', sortOrder: 'desc' });
    const full = statuses?.length && rows.length <= HYDRATE_UP_TO ? await mapLimit(rows, 6, (o) => http.get<Json>(`/orders/${id(o.id)}`)) : rows;
    return full.map(toOrderView) as R<'orders'>;
  },
  order: async (orderId: string) => toOrderView(await http.get<Json>(`/orders/${id(orderId)}`)) as R<'order'>,
  orderAudit: async (orderId: string) => (await listAll<Json>(`/orders/${id(orderId)}/audit`)).map((e) => toAuditView(orderId, e)) as R<'orderAudit'>,
  createOrder: async (body: unknown) => {
    const o = await http.post<Json>('/orders', withApiLevel(body));
    return { ...toOrderView(o), creditCheck: o.creditCheck ?? null } as R<'createOrder'>;
  },
  counterSale: async (body: unknown, payment: CounterPaymentInput) => {
    const o = await http.post<Json>('/orders/counter-sale', { order: withApiLevel(body), payment });
    return { ...toOrderView(o), paymentStatus: o.paymentStatus, changeDue: o.changeDue ?? 0 } as R<'counterSale'>;
  },
  counterComplete: async (orderId: string, payment: CounterPaymentInput) => (await http.post<Json>(`/orders/${id(orderId)}/counter-complete`, payment)) as R<'counterComplete'>,
  adjustOrder: async (orderId: string, body: unknown) => (await http.put<Json>(`/orders/${id(orderId)}/adjust`, withApiLevel(body))) as R<'adjustOrder'>,
  requestRecheck: async (orderId: string, reason: string) => toOrderView(await http.post<Json>(`/orders/${id(orderId)}/recheck`, { reason })) as R<'requestRecheck'>,
  revokeFromTrip: async (orderId: string, reason: string) => toOrderView(await http.post<Json>(`/orders/${id(orderId)}/revoke`, { reason })) as R<'revokeFromTrip'>,
  cancelOrder: async (orderId: string, reason: string) => toOrderView(await http.post<Json>(`/orders/${id(orderId)}/cancel`, { reason })) as R<'cancelOrder'>,
  approveCredit: async (orderId: string, note: string) => toOrderView(await http.post<Json>(`/orders/${id(orderId)}/credit/approve`, { note })) as R<'approveCredit'>,
  rejectCredit: async (orderId: string, note: string) => toOrderView(await http.post<Json>(`/orders/${id(orderId)}/credit/reject`, { note })) as R<'rejectCredit'>,
  receipts: async () => (await listAll<Json>('/orders/receipts')).map(toReceiptView) as R<'receipts'>,
  overview: async () => withUsers(await http.get<Json>('/orders/overview')) as R<'overview'>,

  // Prices on order entry and the supervisor's price review.
  pricePreview: async (input: unknown) => (await http.post<Json>('/orders/price-preview', withApiLevel(input))) as R<'pricePreview'>,
  priceReview: async (orderId: string) => (await http.get<Json>(`/orders/${id(orderId)}/price-review`)) as R<'priceReview'>,
  approvePrice: async (orderId: string, note: string) => toOrderView(await http.post<Json>(`/orders/${id(orderId)}/price-approve`, { note })) as R<'approvePrice'>,
  rejectPrice: async (orderId: string, note: string) => toOrderView(await http.post<Json>(`/orders/${id(orderId)}/price-reject`, { note })) as R<'rejectPrice'>,

  // Customers: their own prices and the ledger.
  customerPrices: async (customerId: string) => (await listAll<Json>(`/customers/${id(customerId)}/prices`)).map(toCustomerPrice) as R<'customerPrices'>,
  customerLedger: async (customerId: string) => {
    const ledger = await http.get<Json>(`/customers/${id(customerId)}/ledger`, { limit: 100 });
    return { ...ledger, customer: ledger.customer ? toCustomerView(ledger.customer) : ledger.customer } as R<'customerLedger'>;
  },
} satisfies Partial<{ [K in keyof MockApi]: (...args: never[]) => Promise<unknown> }>;

/** The methods now served by the API (shown on the sign-in screen and in the dev console). */
export const LIVE_METHODS = Object.keys(liveApi) as (keyof MockApi)[];
