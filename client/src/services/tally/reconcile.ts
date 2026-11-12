// A5: reading from the simulated Tally and comparing. Two things a real connector would do (sync design §9, §10):
// - the regular read: only what changed since the last one (by Tally's alteration id), classified as ours and identical
//   (ignore), ours and different (edited there: DRIFT), or with no ERP reference (entered there);
// - the nightly check: voucher count and total per type and date, each customer and supplier balance, each item's quantity
//   (World Market as WM- items), with the likely cause of every difference. Each run's result is saved.
// Nothing is ever overwritten here: differences go to a person (console.ts).
import { round2, round3 } from '../../lib/calc';
import type { Database, NightlyItemRow, NightlyPartyRow, NightlyRun, NightlyVoucherRow, ParsedVoucher, SimVoucher, TallyDifference, TallyJob } from '../../types';
import { customerLedger, stockItemAt, supplierLedger } from './mapping';
import { isPending, parsedOf } from './outbox';
import { parseVoucher, parseXml, voucherKey, voucherTotal } from './xml';

let counter = 0;
const diffId = () => `td-${Date.now().toString(36)}${(counter++).toString(36)}`;

/** Which job a Tally voucher belongs to: by the ids written back, else its ERP reference. */
function jobIndex(db: Readonly<Database>) {
  const byMaster = new Map<number, TallyJob>();
  const byRemote = new Map<string, TallyJob>();
  for (const j of [...db.tally.jobs].sort((a, b) => a.seq - b.seq)) {
    if (j.lane !== 'VOUCHER') continue;
    if (j.tallyIds) byMaster.set(j.tallyIds.masterId, j);
    if (j.payload.xml.startsWith('<VOUCHER')) {
      const id = /REMOTEID="([^"]*)"/.exec(j.payload.xml.slice(0, 300))?.[1];
      if (id) byRemote.set(id, j);
    }
  }
  return { byMaster, byRemote };
}

const openDiff = (db: Readonly<Database>, voucherId: string, kind: TallyDifference['kind']) => db.tally.differences.find((d) => d.voucherId === voucherId && d.kind === kind && d.state === 'OPEN');

function raiseDifference(db: Database, v: SimVoucher, kind: TallyDifference['kind'], job: TallyJob | null, foundBy: TallyDifference['foundBy'], now: Date) {
  if (openDiff(db, v.id, kind)) return false;
  // An entry already settled stays settled, unless the voucher changed again since.
  const settled = db.tally.differences.find((d) => d.voucherId === v.id && d.kind === kind && d.state !== 'OPEN' && d.state !== 'RESENT');
  if (settled && (kind !== 'EDITED' || voucherKey(settled.tally) === voucherKey(v.parsed))) return false;
  db.tally.differences.push({
    id: diffId(), kind, state: 'OPEN', voucherId: v.id, jobRef: job?.ref ?? null, docNo: job?.docNo ?? null, voucherType: v.parsed.voucherType, number: v.parsed.number, date: v.parsed.date, party: v.parsed.party,
    foundAt: now.toISOString(), foundBy, tally: v.parsed, refusedReason: null, note: null, appEffect: null, settledBy: null, settledAt: null,
  });
  return true;
}

/** Ours, and does Tally's copy still match what this job says it should? */
function checkOurs(db: Database, v: SimVoucher, job: TallyJob, foundBy: TallyDifference['foundBy'], now: Date) {
  const expected = parsedOf(job);
  if (!expected || voucherKey(expected) === voucherKey(v.parsed)) {
    if (job.state === 'DRIFT' && !openDiff(db, v.id, 'EDITED')) job.state = 'SYNCED';
    return false;
  }
  // A job not yet told it reached Tally is the connector's business, not a difference.
  if (job.state !== 'SYNCED' && job.state !== 'VERIFIED' && job.state !== 'DRIFT') return false;
  job.state = 'DRIFT';
  return raiseDifference(db, v, 'EDITED', job, foundBy, now);
}

/** The regular read: what changed in Tally since the last one. */
export function readFromTally(db: Database, now: Date = new Date()) {
  const t = db.tally;
  const idx = jobIndex(db);
  let found = 0;
  for (const v of t.sim.vouchers) {
    if (v.alterId <= t.readWatermark || v.deleted) continue;
    const job = idx.byMaster.get(v.masterId) ?? (v.remoteId ? idx.byRemote.get(v.remoteId) : undefined) ?? null;
    if (job) {
      if (checkOurs(db, v, job, 'READ', now)) found += 1;
    } else if (v.origin === 'DIRECT' && raiseDifference(db, v, 'DIRECT', null, 'READ', now)) found += 1;
  }
  t.readWatermark = Math.max(t.readWatermark, t.sim.nextAlterId - 1);
  t.lastReadAt = now.toISOString();
  return found;
}

export const hasUnreadChanges = (db: Readonly<Database>) => db.tally.sim.nextAlterId - 1 > db.tally.readWatermark;

// ---------------------------------------------------------------------------
// The nightly check
// ---------------------------------------------------------------------------

/** The latest job per document. With `resolved`, a job a person closed with a note counts: the app still holds that document. */
function latestJobs(db: Readonly<Database>, resolved: boolean) {
  const latest = new Map<string, TallyJob>();
  for (const j of db.tally.jobs) {
    if (j.lane !== 'VOUCHER' || j.state === 'SUPERSEDED' || (j.state === 'RESOLVED' && !resolved)) continue;
    const cur = latest.get(j.ref);
    if (!cur || j.seq > cur.seq) latest.set(j.ref, j);
  }
  return [...latest.values()];
}

const asVouchers = (jobs: TallyJob[]) => jobs.filter((j) => j.action !== 'CANCEL' && j.payload.xml.startsWith('<VOUCHER'));

/** What has gone to Tally, for checking each voucher still matches. */
const sentVouchers = (db: Readonly<Database>) => asVouchers(latestJobs(db, false));

/** What each document should amount to in Tally, including one a person decided not to send. */
const appVouchers = (db: Readonly<Database>) => asVouchers(latestJobs(db, true));

/** Documents the app holds that will never reach Tally, because a person closed the job with a note. */
const notSent = (db: Readonly<Database>) => latestJobs(db, true).filter((j) => j.state === 'RESOLVED');

const resolveNote = (j: TallyJob) => {
  const entry = [...j.history].reverse().find((h) => h.text.startsWith('Resolved with a note: '));
  return entry ? entry.text.slice('Resolved with a note: '.length) : '';
};

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Debit-positive effect of a voucher on each ledger, and stock in − out per item. */
function effects(vouchers: ParsedVoucher[], name: (n: string) => string) {
  const ledgers = new Map<string, number>();
  const stock = new Map<string, number>();
  for (const p of vouchers) {
    for (const l of p.ledgers) ledgers.set(name(l.ledger), round2((ledgers.get(name(l.ledger)) ?? 0) - l.amount));
    for (const s of p.stock) stock.set(name(s.item), round3((stock.get(name(s.item)) ?? 0) + s.qty));
  }
  return { ledgers, stock };
}

/** A name as Tally holds it now: renames a person confirmed apply to older vouchers too. */
const currentName = (db: Readonly<Database>) => (n: string) => db.tally.sim.renameHistory?.[n] ?? n;

/** Why an amount might differ, in plain words (sync design §10). */
function causeFor(db: Readonly<Database>, inv: { type?: string; date?: string; ledger?: string; item?: string }) {
  const name = currentName(db);
  const touches = (p: ParsedVoucher | null) => {
    if (!p) return false;
    if (inv.ledger) return p.ledgers.some((l) => name(l.ledger) === inv.ledger);
    if (inv.item) return p.stock.some((s) => name(s.item) === inv.item);
    return p.voucherType === inv.type && p.date === inv.date;
  };
  const pending = db.tally.jobs.filter((j) => j.lane === 'VOUCHER' && isPending(j) && touches(parsedOf(j)));
  const open = db.tally.differences.filter((d) => d.state === 'OPEN' && touches(d.tally));
  const accepted = db.tally.differences.filter((d) => d.state === 'ACCEPTED' && touches(d.tally));
  const leftOut = db.tally.differences.filter((d) => d.state === 'RESOLVED' && d.kind !== 'EDITED' && touches(d.tally) && !db.tally.sim.vouchers.find((v) => v.id === d.voucherId)?.deleted);
  const unsent = notSent(db).filter((j) => touches(parsedOf(j)));
  const causes: string[] = [];
  if (pending.length) causes.push(`${pending.length} still on the way to Tally (${pending.slice(0, 3).map((j) => j.docNo).join(', ')})`);
  const edited = open.filter((d) => d.kind === 'EDITED');
  const direct = open.filter((d) => d.kind === 'DIRECT');
  const deleted = open.filter((d) => d.kind === 'DELETED');
  if (edited.length) causes.push(`${edited.length} edited in Tally`);
  if (direct.length) causes.push(`${direct.length} entered only in Tally`);
  if (deleted.length) causes.push(`${deleted.length} missing from Tally: deleted there, or restored from an older backup`);
  if (accepted.length) causes.push(`${count(accepted.length, 'difference', 'differences')} accepted with a note`);
  if (leftOut.length) causes.push(`${count(leftOut.length, 'Tally entry', 'Tally entries')} left out with a note`);
  if (unsent.length) causes.push(`${unsent.length} not sent, closed with a note (${unsent.slice(0, 3).map((j) => j.docNo).join(', ')})`);
  return causes.join('; ') || 'Every voucher matches: an opening balance or a change to the master in Tally. Accounts corrects it through the app.';
}

/** POST …/nightly: compares the app with the simulated Tally and saves the result. */
export function runNightly(db: Database, actorId: string, now: Date = new Date()): NightlyRun {
  const t = db.tally;
  const sim = t.sim;
  const before = t.differences.length;
  readFromTally(db, now);
  const idx = jobIndex(db);

  // Vouchers that went missing from Tally, and those that still match (these become VERIFIED).
  const liveByMaster = new Map(sim.vouchers.filter((v) => !v.deleted).map((v) => [v.masterId, v]));
  let verified = 0;
  for (const j of sentVouchers(db)) {
    if (j.state !== 'SYNCED' && j.state !== 'VERIFIED' && j.state !== 'DRIFT') continue;
    const v = j.tallyIds ? liveByMaster.get(j.tallyIds.masterId) : undefined;
    if (!v) {
      const gone = sim.vouchers.find((x) => x.masterId === j.tallyIds?.masterId);
      if (gone && j.state !== 'DRIFT') {
        j.state = 'DRIFT';
        raiseDifference(db, gone, 'DELETED', j, 'NIGHTLY', now);
      }
      continue;
    }
    checkOurs(db, v, j, 'NIGHTLY', now);
    if (j.state === 'SYNCED') {
      j.state = 'VERIFIED';
      j.verifiedAt = now.toISOString();
      verified += 1;
    }
  }
  // Direct entries the regular read has not picked up.
  for (const v of sim.vouchers) {
    if (!v.deleted && v.origin === 'DIRECT' && !idx.byMaster.has(v.masterId)) raiseDifference(db, v, 'DIRECT', null, 'NIGHTLY', now);
  }

  // An accepted difference still counts as what the app's document says, so it stays visible; a brought-in one is Tally's own.
  const app = appVouchers(db).map((j) => (j.origin === 'BROUGHT_IN' ? parsedOf(j) : parseVoucher(j.payload.xml))).filter((p): p is ParsedVoucher => !!p);
  const tally = sim.vouchers.filter((v) => !v.deleted && !v.cancelled).map((v) => v.parsed);

  // 1. Count and total per type and date.
  const bucket = (rows: ParsedVoucher[]) => {
    const m = new Map<string, { type: string; date: string; count: number; total: number }>();
    for (const p of rows) {
      const k = `${p.voucherType}|${p.date}`;
      const cur = m.get(k) ?? { type: p.voucherType, date: p.date, count: 0, total: 0 };
      m.set(k, { ...cur, count: cur.count + 1, total: round2(cur.total + voucherTotal(p)) });
    }
    return m;
  };
  const a = bucket(app);
  const b = bucket(tally);
  const vouchers: NightlyVoucherRow[] = [];
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    const x = a.get(k);
    const y = b.get(k);
    if (x?.count === y?.count && round2(x?.total ?? 0) === round2(y?.total ?? 0)) continue;
    const type = (x ?? y)!.type;
    const date = (x ?? y)!.date;
    vouchers.push({ voucherType: type, date, appCount: x?.count ?? 0, appTotal: x?.total ?? 0, tallyCount: y?.count ?? 0, tallyTotal: y?.total ?? 0, cause: causeFor(db, { type, date }) });
  }
  vouchers.sort((p, q) => p.date.localeCompare(q.date) || p.voucherType.localeCompare(q.voucherType));

  // 2. Balances and 3. quantities: what Tally holds = the app now, less what the documents moved, plus what Tally accepted.
  // That works whatever the sync start is. Anything else changed in Tally (an opening balance) adds on top.
  const ea = effects(app, currentName(db));
  const eb = effects(tally, currentName(db));
  const delta = (name: string, type: 'LEDGER' | 'STOCKITEM') => sim.openingDelta.filter((o) => o.name === name && o.type === type).reduce((s, o) => s + o.delta, 0);
  const parties: NightlyPartyRow[] = [];
  for (const c of db.customers) {
    if (c.sisterCompany) continue; // one ledger for both sales and purchases in Tally: not comparable to either side here
    const ledger = customerLedger(c);
    if (!ledger) continue;
    const diff = round2((eb.ledgers.get(ledger) ?? 0) - (ea.ledgers.get(ledger) ?? 0) + delta(ledger, 'LEDGER'));
    if (diff) parties.push({ kind: 'CUSTOMER', name: c.name, ledger, app: c.currentOutstanding, tally: round2(c.currentOutstanding + diff), cause: causeFor(db, { ledger }) });
  }
  for (const s of db.suppliers) {
    if (s.sisterCompany) continue;
    const ledger = supplierLedger(s);
    if (!ledger) continue;
    const diff = round2((ea.ledgers.get(ledger) ?? 0) - (eb.ledgers.get(ledger) ?? 0) - delta(ledger, 'LEDGER'));
    if (diff) {
      const appBalance = round2(db.purchaseBills.filter((x) => x.supplierId === s.id && x.status !== 'CANCELLED').reduce((sum, x) => sum + x.pending, 0));
      parties.push({ kind: 'SUPPLIER', name: s.name, ledger, app: appBalance, tally: round2(appBalance + diff), cause: causeFor(db, { ledger }) });
    }
  }

  const appQty = new Map<string, { name: string; unit: string; qty: number }>();
  const godowns = new Map(db.godowns.map((g) => [g.id, g]));
  const items = new Map(db.items.map((i) => [i.id, i]));
  for (const batch of db.batches) {
    const it = items.get(batch.itemId);
    if (!it) continue;
    const name = stockItemAt(db, it, godowns.get(batch.godownId));
    if (!name) continue;
    const row = appQty.get(name) ?? { name: it.name, unit: it.primaryUom, qty: 0 };
    appQty.set(name, { ...row, qty: round3(row.qty + batch.qtyPhysical) });
  }
  const itemRows: NightlyItemRow[] = [];
  for (const name of new Set([...ea.stock.keys(), ...eb.stock.keys(), ...sim.openingDelta.filter((o) => o.type === 'STOCKITEM').map((o) => o.name)])) {
    const diff = round3((eb.stock.get(name) ?? 0) - (ea.stock.get(name) ?? 0) + delta(name, 'STOCKITEM'));
    if (!diff) continue;
    const row = appQty.get(name) ?? { name, unit: '', qty: 0 };
    itemRows.push({ name: row.name, stockItem: name, app: row.qty, tally: round3(row.qty + diff), unit: row.unit, cause: causeFor(db, { item: name }) });
  }
  itemRows.sort((x, y) => x.stockItem.localeCompare(y.stockItem));

  const run: NightlyRun = {
    id: `nr-${now.getTime().toString(36)}${(counter++).toString(36)}`,
    at: now.toISOString(),
    by: actorId,
    compared: { voucherBuckets: new Set([...a.keys(), ...b.keys()]).size, customers: db.customers.length, suppliers: db.suppliers.length, items: appQty.size },
    vouchers,
    parties,
    items: itemRows,
    verified,
    newDifferences: t.differences.length - before,
    unsent: notSent(db).map((j) => ({ docNo: j.docNo, note: resolveNote(j) })),
    clean: [...vouchers, ...parties, ...itemRows].every((r) => /with a note/.test(r.cause) && !/on the way|edited|entered only|missing|Every voucher/.test(r.cause)) && !t.differences.some((d) => d.state === 'OPEN'),
  };
  t.nightly = [run, ...t.nightly].slice(0, 30);
  return run;
}

/** `<VOUCHER>` attributes without a full parse, for the job list (exported for tests). */
export const remoteIdOf = (xml: string) => parseXml(xml).attrs.REMOTEID ?? null;
