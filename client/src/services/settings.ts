// Blueprint Module M: rules the supervisor can change without a developer.
import type { Database } from '../types';
import { requireAdmin } from './company';
import { getDb, transact } from './db';
import { conflict } from './errors';
import { audit, fiscalYear } from './orders';
import { EDITABLE_SERIES, type EditableSeries, numberingSchema, parse, settingsSchema } from './schemas';

export const getSettings = () => getDb().settings;

export function updateSettings(input: unknown, actorId: string) {
  const body = parse(settingsSchema, input);
  return transact((db) => {
    const before = { ...db.settings };
    Object.assign(db.settings, body);
    const changed = (Object.keys(body) as (keyof typeof body)[]).filter((k) => before[k] !== body[k]);
    if (changed.length) audit(db, actorId, null, 'SETTINGS_CHANGED', changed.map((k) => `${k}: ${before[k]} → ${body[k]}`).join(', '));
    return db.settings;
  });
}

// ---------------------------------------------------------------------------
// Document numbering. Tally keeps billing until cut-over, so the go-live numbers move up
// with it. A series may only be set above every number it has already used this financial
// year — invoices, bill-wise refs (opening balances included), receipts and challans, and (E) purchase
// orders, receiving notes, supplier bill refs and payment vouchers.
// ---------------------------------------------------------------------------

const SERIES_LABEL: Record<EditableSeries, string> = {
  FW: 'Institutional invoices (Sales I)',
  FR: 'Retail invoices (Sales R)',
  RCT: 'Receipts',
  DC: 'Delivery challans (G2G)',
  PO: 'Purchase orders',
  GRN: 'Receiving notes (GRN)',
  PB: 'Supplier bills (internal ref)',
  PAY: 'Supplier payment vouchers',
};

export const formatDocNo = (series: EditableSeries, n: number, fy = fiscalYear()) => `${series}-${String(n).padStart(5, '0')}/${fy}`;

/** Highest number used in a series for the given financial year (0 when none). */
export function highestUsed(db: Readonly<Database>, series: EditableSeries, fy = fiscalYear()) {
  const pattern = new RegExp(`^${series}-(\\d+)/${fy}$`);
  const refs = [
    ...db.orders.map((o) => o.invoiceNo),
    ...db.bills.map((b) => b.ref),
    ...db.receipts.map((r) => r.receiptNo),
    ...db.transfers.map((t) => t.challanNo),
    ...db.purchaseOrders.map((p) => p.poNo),
    ...db.goodsReceipts.map((g) => g.grnNo),
    ...db.purchaseBills.map((b) => b.billRef),
    ...db.supplierPayments.map((p) => p.voucherNo),
  ];
  return refs.reduce((max, ref) => {
    const m = ref ? pattern.exec(ref) : null;
    return m ? Math.max(max, Number(m[1])) : max;
  }, 0);
}

/** GET /api/settings/numbering */
export function numbering() {
  const db = getDb();
  const fy = fiscalYear();
  return EDITABLE_SERIES.map((key) => {
    const used = highestUsed(db, key, fy);
    return { key, label: SERIES_LABEL[key], next: db.series[key], preview: formatDocNo(key, db.series[key], fy), highestUsed: used, lastUsed: used ? formatDocNo(key, used, fy) : null };
  });
}

/** PUT /api/settings/numbering — sets the next number for one or more series. */
export function updateNumbering(input: unknown, actorId: string) {
  const body = parse(numberingSchema, input);
  return transact((db) => {
    requireAdmin(db, actorId, 'document numbering');
    const fy = fiscalYear();
    const changes: string[] = [];
    for (const key of EDITABLE_SERIES) {
      const next = body[key];
      if (next === undefined || next === db.series[key]) continue;
      const used = highestUsed(db, key, fy);
      if (next <= used)
        throw conflict('NUMBER_USED', `${key} must start above ${formatDocNo(key, used, fy)}, which is already used — the lowest allowed next number is ${used + 1}`);
      changes.push(`${key} next ${db.series[key]} → ${next}`);
      db.series[key] = next;
    }
    if (changes.length) audit(db, actorId, null, 'NUMBERING_CHANGED', changes.join(', '));
    return db.series;
  });
}
