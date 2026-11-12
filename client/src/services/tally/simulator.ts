// A5: the simulated Tally. A small in-browser stand-in, one per company's book, keeping its own copy of what it "accepted".
// It reads the same XML a real Tally would be sent, and answers as the sync design §7.2 says Tally answers: created or altered
// with its ids, or a rejection with a reason. NOTHING HERE SENDS ANYTHING ANYWHERE: no network, no ports, no Tally.
// Whether the real Tally accepts these imports stays unproven until the write test on a test copy.
import type { Database, ParsedVoucher, SimTally, SimVoucher, TallyErrorCode, TallyIds, TallyJob } from '../../types';
import { parseVoucher, parseXml } from './xml';

export type SimReply =
  | { kind: 'OK'; outcome: 'CREATED' | 'ALTERED' | 'CANCELLED'; ids: TallyIds }
  | { kind: 'REJECTED'; code: TallyErrorCode; text: string; name: string | null }
  /** Tally saved it but the reply never came back: the connector cannot tell which. */
  | { kind: 'NO_REPLY'; text: string };

const guidOf = (masterId: number) => `sim-${masterId.toString(16).padStart(8, '0')}`;

let counter = 0;
const simId = () => `sv-${Date.now().toString(36)}${(counter++).toString(36)}`;

export function newSimVoucher(sim: SimTally, parsed: ParsedVoucher, origin: SimVoucher['origin'], remoteId: string | null, xml: string | null, now: Date): SimVoucher {
  const masterId = sim.nextMasterId++;
  const v: SimVoucher = { id: simId(), masterId, alterId: sim.nextAlterId++, guid: guidOf(masterId), remoteId, origin, parsed, xml, cancelled: false, deleted: false, editNote: null, enteredAt: now.toISOString() };
  sim.vouchers.push(v);
  return v;
}

const live = (sim: SimTally) => sim.vouchers.filter((v) => !v.deleted);

/** Looks a voucher up the way the connector would before any re-send: by ERP reference, else type + number + date. */
export function findByReference(sim: SimTally, remoteId: string, parsed: ParsedVoucher | null): SimVoucher | null {
  const hit = live(sim).find((v) => v.remoteId === remoteId);
  if (hit) return hit;
  if (parsed?.number) return live(sim).find((v) => v.parsed.voucherType === parsed.voucherType && v.parsed.number === parsed.number && v.parsed.date === parsed.date && v.origin === 'IMPORT') ?? null;
  return null;
}

/** Every ledger and stock item a voucher names. */
function namesIn(p: ParsedVoucher) {
  return { ledgers: [...new Set([...p.ledgers.map((l) => l.ledger), ...p.stock.flatMap((s) => (s.ledger ? [s.ledger] : []))])], items: [...new Set(p.stock.map((s) => s.item))] };
}

function receiveMaster(sim: SimTally, xml: string, job: TallyJob): SimReply {
  const node = parseXml(xml);
  const type = node.tag === 'STOCKITEM' ? ('STOCKITEM' as const) : ('LEDGER' as const);
  const name = node.attrs.NAME ?? job.docNo;
  const parent = node.children.find((c) => c.tag === 'PARENT')?.text ?? null;
  const cur = sim.masters.find((m) => m.name === name && m.type === type);
  const masterId = job.tallyIds?.masterId ?? sim.nextMasterId++;
  const ids: TallyIds = { masterId, alterId: sim.nextAlterId++, guid: guidOf(masterId) };
  if (cur) {
    Object.assign(cur, { parent, altered: cur.altered + 1 });
    return { kind: 'OK', outcome: 'ALTERED', ids };
  }
  if (job.action === 'ALTER') {
    // A ledger that came with the book: Tally has always held it, the app's master list here only records what it was sent.
    sim.masters.push({ name, type, parent, altered: 1 });
    return { kind: 'OK', outcome: 'ALTERED', ids };
  }
  sim.masters.push({ name, type, parent, altered: 0 });
  return { kind: 'OK', outcome: 'CREATED', ids };
}

/** What Tally does with one request. It posts a duplicate if asked to: only the connector's check stops a double post. */
export function simReceive(db: Database, job: TallyJob, now: Date): SimReply {
  const sim = db.tally.sim;
  const xml = job.payload.xml;
  if (job.lane === 'MASTER') return receiveMaster(sim, xml, job);

  const parsed = parseVoucher(xml);
  const remoteId = parseXml(xml).attrs.REMOTEID ?? job.docId;
  const names = namesIn(parsed);

  if (sim.renameNextLedger && (names.ledgers.length || names.items.length)) {
    sim.renameNextLedger = false;
    // Whoever the voucher is really about: the party, else the expense or MD's ledger on a cash voucher, else the item.
    const cash = db.settings.officeCashLedger;
    const party = parsed.ledgers.find((l) => l.party && l.ledger !== cash)?.ledger ?? parsed.ledgers.find((l) => l.ledger !== cash)?.ledger ?? null;
    const target = party ?? names.items[0] ?? names.ledgers[0];
    sim.renamed[target] = `${target} (RENAMED)`;
  }
  const unknownLedger = names.ledgers.find((n) => sim.renamed[n]);
  if (unknownLedger) return { kind: 'REJECTED', code: 'UNKNOWN_LEDGER', text: `Tally has no ledger named "${unknownLedger}". It may have been renamed there.`, name: unknownLedger };
  const unknownItem = names.items.find((n) => sim.renamed[n]);
  if (unknownItem) return { kind: 'REJECTED', code: 'UNKNOWN_ITEM', text: `Tally has no stock item named "${unknownItem}". It may have been renamed there.`, name: unknownItem };

  if (sim.lockedUpTo && parsed.date <= sim.lockedUpTo) return { kind: 'REJECTED', code: 'DATE_LOCKED', text: `This voucher is dated ${parsed.date}, and Tally's books are locked up to ${sim.lockedUpTo}. Accounts must open the period in Tally.`, name: null };

  if (job.action === 'CREATE' && parsed.number) {
    if (sim.duplicateNext) {
      sim.duplicateNext = false;
      newSimVoucher(sim, { ...parsed, narration: 'Entered directly in Tally', stock: parsed.stock.map((s) => ({ ...s })), ledgers: parsed.ledgers.map((l) => ({ ...l, bills: l.bills.map((b) => ({ ...b })) })) }, 'DIRECT', null, null, now);
    }
    const clash = live(sim).find((v) => v.remoteId !== remoteId && v.parsed.voucherType === parsed.voucherType && v.parsed.number === parsed.number);
    if (clash && db.tally.differences.some((d) => d.voucherId === clash.id && d.state === 'RESOLVED')) {
      return { kind: 'REJECTED', code: 'DUPLICATE_LEFT_OUT', text: `Tally already has ${parsed.voucherType} number ${parsed.number}, entered there directly and left out of the app with a note.`, name: null };
    }
    if (clash) return { kind: 'REJECTED', code: 'DUPLICATE_NUMBER', text: `Tally already has ${parsed.voucherType} number ${parsed.number}, entered there directly. Settle that entry first, then retry.`, name: null };
  }

  const lose = sim.loseNextReply;
  sim.loseNextReply = false;
  let reply: SimReply;
  if (job.action === 'CREATE') {
    const v = newSimVoucher(sim, parsed, 'IMPORT', remoteId, xml, now);
    reply = { kind: 'OK', outcome: 'CREATED', ids: { masterId: v.masterId, alterId: v.alterId, guid: v.guid } };
  } else {
    const v = live(sim).find((x) => (job.tallyIds && x.masterId === job.tallyIds.masterId) || (x.remoteId && x.remoteId === remoteId));
    if (!v) return { kind: 'REJECTED', code: 'VOUCHER_MISSING', text: `Tally no longer has this voucher, so it cannot be ${job.action === 'CANCEL' ? 'cancelled' : 'altered'}. It may have been deleted there.`, name: null };
    v.alterId = sim.nextAlterId++;
    if (job.action === 'CANCEL') {
      v.cancelled = true;
      reply = { kind: 'OK', outcome: 'CANCELLED', ids: { masterId: v.masterId, alterId: v.alterId, guid: v.guid } };
    } else {
      v.parsed = parsed;
      v.xml = xml;
      v.editNote = null;
      reply = { kind: 'OK', outcome: 'ALTERED', ids: { masterId: v.masterId, alterId: v.alterId, guid: v.guid } };
    }
  }
  if (lose) return { kind: 'NO_REPLY', text: 'Tally did not answer in time. Whether it saved the voucher is unknown.' };
  return reply;
}

/** Someone edits a voucher by hand in Tally: lower by ₹10 on an invoice line (or ₹100, or half, on an accounting voucher), or one unit on a stock line. */
export function simEditVoucher(sim: SimTally, id: string, now: Date) {
  const v = sim.vouchers.find((x) => x.id === id && !x.deleted);
  if (!v) return null;
  const p: ParsedVoucher = JSON.parse(JSON.stringify(v.parsed));
  let note: string;
  const salesLine = p.stock.find((s) => s.ledger);
  const partyLine = p.ledgers.find((l) => l.party);
  if (salesLine && partyLine) {
    const cut = Math.min(10, Math.abs(salesLine.amount) / 2);
    const sign = salesLine.amount >= 0 ? -1 : 1;
    salesLine.amount = round(salesLine.amount + sign * cut);
    partyLine.amount = round(partyLine.amount - sign * cut);
    if (partyLine.bills[0]) partyLine.bills[0].amount = round(partyLine.bills[0].amount - sign * cut);
    note = `Rate cut by hand: ₹${cut.toFixed(2)} off ${salesLine.item}`;
  } else if (p.ledgers.length >= 2) {
    const total = Math.abs(p.ledgers[0].amount);
    const cut = total > 100 ? 100 : round(total / 2);
    for (const l of p.ledgers) {
      l.amount = round(l.amount - Math.sign(l.amount) * cut);
      if (l.bills[0]) l.bills[0].amount = round(l.bills[0].amount - Math.sign(l.bills[0].amount) * cut);
    }
    note = `Amount changed by hand: ₹${cut.toFixed(2)} less`;
  } else if (p.stock[0]) {
    const s = p.stock[0];
    const perUnit = s.qty ? s.amount / s.qty : 0;
    s.qty = round(s.qty - Math.sign(s.qty));
    s.amount = round(s.qty * perUnit);
    note = `Quantity changed by hand: ${s.item} one ${s.unit} less`;
  } else return null;
  v.parsed = p;
  v.alterId = sim.nextAlterId++;
  v.editNote = note;
  void now;
  return v;
}

const round = (n: number) => Math.round(n * 100) / 100;
