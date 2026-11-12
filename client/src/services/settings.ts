// Blueprint Module M: rules the supervisor can change without a developer.
import type { Database } from '../types';
import { DEMO_ACCESS } from '../data/demoAccess';
import { requireAdmin } from './company';
import { getDb, transact } from './db';
import { conflict } from './errors';
import { FY_KEYS, fiscalYear, formatNo, prefixOf, rollFinancialYear } from './numbering';
import { audit } from './orders';
import { EDITABLE_SERIES, type EditableSeries, numberingSchema, parse, settingsSchema } from './schemas';

export const getSettings = () => getDb().settings;

export function updateSettings(input: unknown, actorId: string) {
  const body = parse(settingsSchema, input);
  return transact((db) => {
    requireAdmin(db, actorId, DEMO_ACCESS.rulesSettings, 'rules & settings'); // A3: the price guards live here too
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
// A1: per company. Each book has its own counters and prefixes (CTL CW / CR / CLU, FS FW / FR / FLU).
// A4: the credit-note series (CTL/CN-n, FS/CN-n) issues numbers now, so it can be raised like the others.
// ---------------------------------------------------------------------------

const SERIES_LABEL: Record<EditableSeries, string> = {
  INST: 'Institutional invoices (Sales I)',
  RET: 'Retail invoices (Sales R)',
  LULU: 'Lulu invoices (Sales - Lulu; the Lulu channel)',
  CN: 'Credit notes',
  RCT: 'Receipts',
  DC: 'Delivery challans (G2G)',
  PO: 'Purchase orders',
  GRN: 'Receiving notes (GRN)',
  PB: 'Supplier bills (internal ref)',
  PAY: 'Supplier payment vouchers',
};

/** The series as this company prints it (CW-10171/26-27). */
export const formatDocNo = (db: Readonly<Database>, series: EditableSeries, n: number, fy = fiscalYear()) => formatNo(db.series, series, n, fy);

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

/** Highest number used in a series for the given financial year (0 when none). */
export function highestUsed(db: Readonly<Database>, series: EditableSeries, fy = fiscalYear()) {
  const pattern = new RegExp(`^${escapeRe(prefixOf(db.series, series))}-(\\d+)/${escapeRe(fy)}$`);
  const refs = [
    ...db.orders.map((o) => o.invoiceNo),
    ...db.bills.map((b) => b.ref),
    ...db.receipts.map((r) => r.receiptNo),
    ...db.transfers.map((t) => t.challanNo),
    ...db.purchaseOrders.map((p) => p.poNo),
    ...db.goodsReceipts.map((g) => g.grnNo),
    ...db.purchaseBills.map((b) => b.billRef),
    ...db.supplierPayments.map((p) => p.voucherNo),
    ...db.creditNotes.map((n) => n.cnNo),
  ];
  return refs.reduce((max, ref) => {
    const m = ref ? pattern.exec(ref) : null;
    return m ? Math.max(max, Number(m[1])) : max;
  }, 0);
}

/** The next number a yearly series issues: 1 once the counters' year has passed (they restart). */
const nextOf = (db: Readonly<Database>, key: (typeof FY_KEYS)[number], fy: string) => (db.series.fy === fy ? db.series[key] : 1);

/** GET /api/settings/numbering — this company's series. */
export function numbering() {
  const db = getDb();
  const fy = fiscalYear();
  return EDITABLE_SERIES.map((key) => {
    const used = highestUsed(db, key, fy);
    const next = nextOf(db, key, fy);
    return {
      key,
      prefix: prefixOf(db.series, key),
      label: SERIES_LABEL[key],
      next,
      preview: formatDocNo(db, key, next, fy),
      highestUsed: used,
      lastUsed: used ? formatDocNo(db, key, used, fy) : null,
    };
  });
}

/** PUT /api/settings/numbering — sets the next number for one or more series. */
export function updateNumbering(input: unknown, actorId: string) {
  const body = parse(numberingSchema, input);
  return transact((db) => {
    requireAdmin(db, actorId, DEMO_ACCESS.numbering, 'document numbering');
    const fy = rollFinancialYear(db);
    const changes: string[] = [];
    for (const key of EDITABLE_SERIES) {
      const next = body[key];
      if (next === undefined || next === db.series[key]) continue;
      const used = highestUsed(db, key, fy);
      const prefix = prefixOf(db.series, key);
      if (next <= used) throw conflict('NUMBER_USED', `${prefix} must start above ${formatDocNo(db, key, used, fy)}, which is already used — the lowest allowed next number is ${used + 1}`);
      changes.push(`${prefix} next ${db.series[key]} → ${next}`);
      db.series[key] = next;
    }
    if (changes.length) audit(db, actorId, null, 'NUMBERING_CHANGED', changes.join(', '));
    return db.series;
  });
}
