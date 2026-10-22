// Desk overview: live counts for the billing / supervisor home (blueprint Module K, trimmed to MVP).
import { round2 } from '../lib/calc';
import type { OrderStatus, TenderMode } from '../types';
import { ageBills } from './credit';
import { getDb } from './db';
import { localDate } from './orders';

export function overview() {
  const db = getDb();
  const today = localDate();
  const isToday = (iso: string | null) => !!iso && localDate(new Date(iso)) === today;

  const byStatus = {} as Record<OrderStatus, number>;
  for (const o of db.orders) byStatus[o.status] = (byStatus[o.status] ?? 0) + 1;

  const invoicedToday = db.orders.filter((o) => isToday(o.invoicedAt));
  const receiptsToday = db.receipts.filter((r) => isToday(r.createdAt));
  const collections = { CASH: 0, UPI: 0, CARD: 0, BANK: 0, CHEQUE: 0 } as Record<TenderMode, number>;
  for (const r of receiptsToday) for (const c of r.components) collections[c.mode] = round2(collections[c.mode] + c.amount);

  const aged = ageBills(db.bills);
  const overdue = aged.filter((b) => b.overdueDays > 0);

  return {
    byStatus,
    salesToday: round2(invoicedToday.reduce((s, o) => s + o.grandTotal, 0)),
    invoicesToday: invoicedToday.length,
    creditToday: round2(invoicedToday.reduce((s, o) => s + o.creditAmount, 0)),
    collections,
    collectedToday: round2(receiptsToday.reduce((s, r) => s + r.total, 0)),
    receivables: round2(db.customers.reduce((s, c) => s + c.currentOutstanding, 0)),
    overdueAmount: round2(overdue.reduce((s, b) => s + b.pending, 0)),
    overdueCustomers: new Set(overdue.map((b) => b.customerId)).size,
    tripsOnRoad: db.trips.filter((t) => t.status === 'OUT_FOR_DELIVERY').length,
    tripsStaged: db.trips.filter((t) => t.status === 'STAGED').length,
    tripsLoading: db.trips.filter((t) => t.status === 'LOADING' || t.status === 'LOAD_CHECKED').length,
    recent: [...db.audit]
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, 8)
      .map((e) => ({ ...e, user: db.users.find((u) => u.id === e.userId) ?? null, orderNo: db.orders.find((o) => o.id === e.orderId)?.orderNo ?? null })),
  };
}
