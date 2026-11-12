// F (point 13): the matching engine behind Scan & identify. Pure functions over master data, so it can
// be tested line by line and reused by any reader (today's simulated one, a real OCR / vision provider
// later). For each line it says WHICH product, HOW SURE (0–1) and WHY; it turns the quantity as written
// (kg, g, ltr, pkt, dozen…) into the item's own unit; and it matches the customer or supplier by GSTIN,
// phone or name. Anything below AUTO_ACCEPT is left for a person to choose.

/** At or above this a match is taken as read; below it a person chooses (the screen pre-selects the best guess). */
export const AUTO_ACCEPT = 0.8;
/** Candidates below this are not worth offering. */
export const MIN_CANDIDATE = 0.35;
/** A name match this weak (before handwriting is taken into account) is offered, never pre-selected. */
const MIN_GUESS = 0.5;
/** Two candidates closer than this are ambiguous: a person decides. */
const AMBIGUOUS_GAP = 0.06;

// ---------------------------------------------------------------------------
// Words and tokens
// ---------------------------------------------------------------------------

const UNIT_WORDS = new Set([
  'kg', 'kgs', 'kilo', 'kilos', 'g', 'gm', 'gms', 'gram', 'grams', 'gr', 'l', 'lt', 'ltr', 'ltrs', 'litre', 'litres', 'liter', 'liters', 'ml',
  'nos', 'no', 'pcs', 'pc', 'piece', 'pieces', 'pkt', 'pkts', 'pack', 'packs', 'packet', 'packets', 'pk', 'doz', 'dozen', 'dzn',
  'box', 'boxes', 'case', 'cases', 'carton', 'cartons', 'ctn', 'btl', 'btls', 'bottle', 'bottles', 'tin', 'tins', 'unit', 'units', 'mm', 'x',
]);
const FILLER = new Set(['pls', 'please', 'plz', 'send', 'need', 'needed', 'and', 'the', 'of', 'for', 'with', 'same', 'rate', 'as', 'last', 'time', 'order', 'qty', 'rs', 'inr', 'to', 'on', 'a', 'an', 'in', 'at', 'from', 'ph', 'mob', 'demo']);
/** Shorthand people write, mapped to the word on the item master. */
const SYNONYMS: Record<string, string> = { mayonnaise: 'mayo', nugget: 'nuggets', fry: 'fries', ckn: 'chicken', chkn: 'chicken', choc: 'chocolate' };

/** "500g", "1kg", "2.5", "9mm", "1l", "8x8", "2m": sizes, counts and pack marks, not product words. */
const SIZE_TOKEN = /^\d+(\.\d+)?([a-z]{0,6})?$|^\d+x\d+$/;

/** Product words of a text: lower case, no punctuation, sizes, units and filler dropped, shorthand expanded. */
export function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/'s\b/g, 's')
    .replace(/[^a-z0-9.]+/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^\.+|\.+$/g, ''))
    .filter((w) => w && !SIZE_TOKEN.test(w) && !UNIT_WORDS.has(w) && !FILLER.has(w))
    .map((w) => SYNONYMS[w] ?? w);
}

function levenshtein(a: string, b: string) {
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const up = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = up;
    }
  }
  return prev[b.length];
}

/** `short` is written as a shorthand of `long`: same first letter, its letters appear in order ("chkn" → "chicken"). */
const isShorthand = (short: string, long: string) => {
  if (short.length < 3 || short[0] !== long[0]) return false;
  let i = 0;
  for (const ch of long) if (ch === short[i]) i++;
  return i === short.length;
};

/** How alike two words are, 0–1: equal, one starts the other, a shorthand, or a small spelling slip. */
export function wordSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  if (l.startsWith(s)) return s.length >= 3 ? 0.9 : s.length === 2 ? 0.6 : 0;
  if (isShorthand(s, l)) return 0.8;
  if (s.length < 4) return 0;
  const r = 1 - levenshtein(a, b) / l.length;
  return r >= 0.6 ? r * 0.9 : 0;
}

/**
 * How well `query` (what was written) names a target: precision = how much of what was written the target
 * explains (each word's best match; words from the target's group or area count at 85%), coverage = how
 * much of the target's own name was mentioned. Written text names products partially, so precision leads.
 */
export function nameScore(query: string[], name: string[], extra: string[] = []): number {
  if (!query.length || !name.length) return 0;
  const best = (q: string) => Math.max(0, ...name.map((n) => wordSimilarity(q, n)), ...extra.map((n) => wordSimilarity(q, n) * 0.85));
  const precision = query.reduce((s, q) => s + best(q), 0) / query.length;
  const coverage = name.filter((n) => query.some((q) => wordSimilarity(q, n) >= 0.75)).length / name.length;
  return round(0.85 * precision + 0.15 * coverage);
}

const round = (n: number) => Math.round(n * 1000) / 1000;

// ---------------------------------------------------------------------------
// Products
// ---------------------------------------------------------------------------

export interface MatchableItem {
  id: string;
  sku: string;
  name: string;
  shortCode: string | null;
  group: string;
}

export interface Candidate {
  itemId: string;
  score: number;
  reason: string;
}

export interface ItemMatch {
  itemId: string | null;
  /** 0–1, already reduced for unclear handwriting. */
  confidence: number;
  how: 'CODE' | 'SKU' | 'NAME' | null;
  reason: string;
  /** Best first, for the person choosing. */
  candidates: Candidate[];
  /** True when a person must choose: low confidence, ambiguous, or nothing found. */
  needsChoice: boolean;
}

/** Unclear writing lowers confidence: a line read at 40% legibility keeps 70% of its score. */
const legibilityFactor = (legibility: number) => 0.5 + 0.5 * Math.max(0, Math.min(1, legibility));

/** Matches one written line to a product by its 3-letter code, its SKU, or its name. */
export function matchItem(items: MatchableItem[], line: { description: string; code?: string | null; legibility?: number }): ItemMatch {
  const factor = legibilityFactor(line.legibility ?? 1);
  const unclear = (line.legibility ?? 1) < 0.7 ? ` · writing unclear (${Math.round((line.legibility ?? 1) * 100)}% legible)` : '';
  const q = words(line.description);
  const byName: Candidate[] = items
    .map((i) => ({ itemId: i.id, score: nameScore(q, words(i.name), words(i.group)), reason: `Name “${line.description.trim()}” ≈ ${i.name}` }))
    .filter((c) => c.score >= MIN_CANDIDATE)
    .sort((a, b) => b.score - a.score);

  // A written 3-letter code (or the SKU) is the strongest signal: the shorthand billing types every day.
  // A lower-case three-letter word counts as a code only when it is the reader's code or the whole line
  // is that short ("mff 20 kg"), so an ordinary word in a long description never reads as a code.
  const shortLine = line.description.trim().split(/\s+/).length <= 2;
  const rawTokens = `${line.code ?? ''} ${line.description}`.split(/[^A-Za-z0-9-]+/).filter(Boolean);
  for (const t of rawTokens) {
    const upper = t.toUpperCase();
    const codeLike = /^[A-Za-z]{3}$/.test(t) && !UNIT_WORDS.has(t.toLowerCase()) && (t === upper || shortLine || t.toUpperCase() === line.code?.toUpperCase());
    const byCode = codeLike ? items.find((i) => i.shortCode === upper) : undefined;
    const bySku = items.find((i) => i.sku.toUpperCase() === upper);
    const hit = byCode ?? bySku;
    if (!hit) continue;
    const how = byCode ? 'CODE' : 'SKU';
    // Upper case as on a code list reads surer than a lower-case word that happens to spell a code.
    const base = how === 'SKU' ? 0.97 : t === upper ? 0.97 : 0.92;
    // The rest of the line (without the code) clearly naming another product makes the code doubtful.
    const rest = q.filter((w) => w !== t.toLowerCase());
    const rivalItem = rest.length ? items.find((i) => i.id !== hit.id && nameScore(rest, words(i.name), words(i.group)) >= AUTO_ACCEPT) : undefined;
    const rival = rivalItem && { itemId: rivalItem.id };
    const confidence = round(base * factor * (rival ? 0.8 : 1));
    const candidates = [{ itemId: hit.id, score: confidence, reason: `${how === 'CODE' ? 'Code' : 'SKU'} ${upper}` }, ...byName.filter((c) => c.itemId !== hit.id)].slice(0, 5);
    return {
      itemId: hit.id,
      confidence,
      how,
      reason: `${how === 'CODE' ? 'Code' : 'SKU'} ${upper} is ${hit.name}${rival ? ` — but the name reads like ${items.find((i) => i.id === rival.itemId)!.name}` : ''}${unclear}`,
      candidates,
      needsChoice: confidence < AUTO_ACCEPT,
    };
  }

  const scored = byName.map((c) => ({ ...c, score: round(c.score * factor) }));
  const [top, second] = scored;
  if (!top || byName[0].score < MIN_GUESS)
    return {
      itemId: null,
      confidence: 0,
      how: null,
      reason: !q.length ? 'No product name could be read' : top ? 'Nothing on the item master is close enough' : 'No product on the item master matches this line',
      candidates: scored.slice(0, 5),
      needsChoice: true,
    };
  const ambiguous = !!second && top.score - second.score < AMBIGUOUS_GAP;
  const confidence = round(ambiguous ? top.score * 0.85 : top.score);
  const name = items.find((i) => i.id === top.itemId)!.name;
  return {
    itemId: top.itemId,
    confidence,
    how: 'NAME',
    reason: `Name ≈ ${name} (${Math.round(top.score * 100)}%)${ambiguous ? `; also close: ${items.find((i) => i.id === second.itemId)!.name}` : ''}${unclear}`,
    candidates: scored.slice(0, 5),
    needsChoice: confidence < AUTO_ACCEPT,
  };
}

// ---------------------------------------------------------------------------
// Units and quantities
// ---------------------------------------------------------------------------

type Canon = 'KG' | 'G' | 'L' | 'ML' | 'NOS' | 'PACK' | 'DOZEN' | 'CASE';

const UNIT_ALIASES: Record<string, Canon> = {
  kg: 'KG', kgs: 'KG', kilo: 'KG', kilos: 'KG', kilogram: 'KG', kilograms: 'KG',
  g: 'G', gm: 'G', gms: 'G', gr: 'G', gram: 'G', grams: 'G',
  l: 'L', lt: 'L', ltr: 'L', ltrs: 'L', litre: 'L', litres: 'L', liter: 'L', liters: 'L',
  ml: 'ML',
  nos: 'NOS', no: 'NOS', pcs: 'NOS', pc: 'NOS', piece: 'NOS', pieces: 'NOS', btl: 'NOS', btls: 'NOS', bottle: 'NOS', bottles: 'NOS', tin: 'NOS', tins: 'NOS', unit: 'NOS', units: 'NOS', each: 'NOS',
  pkt: 'PACK', pkts: 'PACK', pack: 'PACK', packs: 'PACK', packet: 'PACK', packets: 'PACK', pk: 'PACK',
  doz: 'DOZEN', dozen: 'DOZEN', dozens: 'DOZEN', dzn: 'DOZEN',
  box: 'CASE', boxes: 'CASE', case: 'CASE', cases: 'CASE', carton: 'CASE', cartons: 'CASE', ctn: 'CASE',
};

/** The written unit in canonical form; null when nothing was written; 'UNKNOWN' for a word we don't know. */
export function canonUnit(unit: string | null | undefined): Canon | 'UNKNOWN' | null {
  if (!unit || !unit.trim()) return null;
  return UNIT_ALIASES[unit.trim().toLowerCase().replace(/\.$/, '')] ?? 'UNKNOWN';
}

const MEASURE: Partial<Record<Canon, { dim: 'mass' | 'volume'; base: number }>> = {
  KG: { dim: 'mass', base: 1 },
  G: { dim: 'mass', base: 0.001 },
  L: { dim: 'volume', base: 1 },
  ML: { dim: 'volume', base: 0.001 },
};

/** The pack size printed in an item name ("… 1KG", "SAUCE-200 GM", "1 LTR"), in kg or litres. */
export function packSize(name: string): { dim: 'mass' | 'volume'; size: number } | null {
  const m = /(\d+(?:\.\d+)?)\s*(KG|KGS|GM|GMS|G|GRAM|GRAMS|LTR|LITRE|L|ML)\b/i.exec(name);
  if (!m) return null;
  const u = canonUnit(m[2]);
  const meas = u && u !== 'UNKNOWN' ? MEASURE[u] : undefined;
  return meas ? { dim: meas.dim, size: Number(m[1]) * meas.base } : null;
}

export interface QtyResult {
  /** In the item's own unit; null when it can't be worked out. */
  qty: number | null;
  /** How the written quantity was read, when it was converted or assumed. */
  note: string | null;
  /** Why a person must enter the quantity. */
  problem: string | null;
}

const fmt = (n: number) => String(Math.round(n * 1000) / 1000);

/** Turns a written quantity and unit into the item's unit (Kg, Ltr, Nos or Pack), within its decimals. */
export function normaliseQty(item: { name: string; primaryUom: string; uomPrecision: number }, qty: number | null, unit: string | null): QtyResult {
  const uom = item.primaryUom;
  if (qty == null || !Number.isFinite(qty)) return { qty: null, note: null, problem: 'No quantity could be read' };
  if (qty <= 0) return { qty: null, note: null, problem: 'The quantity must be above zero' };
  const target = canonUnit(uom);
  const u = canonUnit(unit);
  const pack = packSize(item.name);
  const countable = (c: unknown) => c === 'NOS' || c === 'PACK';
  let out: number | null = null;
  let note: string | null = null;
  if (u === null) {
    out = qty;
    note = `No unit written: taken as ${uom}`;
  } else if (u === 'UNKNOWN') {
    return { qty: null, note: null, problem: `“${unit}” is not a unit we know: enter the quantity in ${uom}` };
  } else if (u === target || (countable(u) && countable(target))) {
    out = qty;
    if (u !== target) note = `${fmt(qty)} ${unit} read as ${uom}`;
  } else if (u === 'DOZEN') {
    const count = qty * 12;
    if (countable(target)) {
      out = count;
      note = `${fmt(qty)} dozen = ${fmt(count)} ${uom}`;
    } else if (target && target !== 'UNKNOWN' && MEASURE[target] && pack?.dim === MEASURE[target]!.dim) {
      out = count * pack.size;
      note = `${fmt(qty)} dozen × ${fmt(pack.size)} = ${fmt(out)} ${uom}`;
    }
  } else if (u === 'CASE') {
    return { qty: null, note: null, problem: `The ${unit} size is not on the item master: enter the quantity in ${uom}` };
  } else if (MEASURE[u]) {
    const amount = qty * MEASURE[u]!.base;
    const t = target && target !== 'UNKNOWN' ? MEASURE[target] : undefined;
    if (t && t.dim === MEASURE[u]!.dim) {
      out = amount / t.base;
      note = `${fmt(qty)} ${unit} = ${fmt(out)} ${uom}`;
    } else if (countable(target) && pack && pack.dim === MEASURE[u]!.dim) {
      out = amount / pack.size;
      note = `${fmt(qty)} ${unit} ÷ ${fmt(pack.size)} ${pack.dim === 'mass' ? 'kg' : 'ltr'} per ${uom.toLowerCase()} = ${fmt(out)} ${uom}`;
    }
  } else if (countable(u) && target && target !== 'UNKNOWN' && MEASURE[target] && pack?.dim === MEASURE[target]!.dim) {
    out = qty * pack.size;
    note = `${fmt(qty)} × ${fmt(pack.size)} ${pack.dim === 'mass' ? 'kg' : 'ltr'} packs = ${fmt(out)} ${uom}`;
  }
  if (out == null) return { qty: null, note: null, problem: `Can’t turn ${unit} into ${uom} for this item: enter the quantity in ${uom}` };
  const step = 10 ** -item.uomPrecision;
  const rounded = Math.round(out / step) * step;
  if (Math.abs(rounded - out) > 1e-9) {
    return { qty: null, note, problem: item.uomPrecision === 0 ? `${fmt(out)} is not a whole ${uom}: enter the quantity` : `${fmt(out)} has more than ${item.uomPrecision} decimals` };
  }
  return { qty: Number(rounded.toFixed(item.uomPrecision)), note, problem: null };
}

// ---------------------------------------------------------------------------
// Customers and suppliers
// ---------------------------------------------------------------------------

export interface MatchableParty {
  id: string;
  name: string;
  phone: string;
  gstin: string | null;
  /** Area or city: a weaker hint than the name. */
  place: string;
}

export interface PartyMatch {
  partyId: string | null;
  confidence: number;
  reason: string;
  candidates: { partyId: string; score: number; reason: string }[];
  needsChoice: boolean;
}

/** The last 10 digits of an Indian phone number ("+91 94471 02938" → 9447102938). */
export const phoneKey = (p: string | null | undefined) => {
  const d = (p ?? '').replace(/\D/g, '');
  return d.length >= 10 ? d.slice(-10) : null;
};

/** Words of a party name without the bracketed notes our masters carry ("(DEMO)", "(Counter)"). */
const partyWords = (name: string) => words(name.replace(/\([^)]*\)/g, ' '));

/** Matches the customer or supplier on a document: GSTIN, then phone, then name. */
export function matchParty(parties: MatchableParty[], read: { name: string | null; phone: string | null; gstin: string | null }): PartyMatch {
  const gstin = read.gstin?.replace(/\s/g, '').toUpperCase();
  const phone = phoneKey(read.phone);
  const q = partyWords(read.name ?? '');
  const scored = parties
    .map((p) => {
      if (gstin && p.gstin && p.gstin.toUpperCase() === gstin) return { partyId: p.id, score: 1, reason: `GSTIN ${gstin} matches` };
      const pk = phoneKey(p.phone);
      if (phone && pk && phone === pk) return { partyId: p.id, score: 0.98, reason: `Phone ${read.phone} matches` };
      const s = nameScore(q, partyWords(p.name), words(p.place));
      return { partyId: p.id, score: s, reason: `Name “${read.name}” ≈ ${p.name}` };
    })
    .filter((c) => c.score >= MIN_CANDIDATE)
    .sort((a, b) => b.score - a.score);
  const [top, second] = scored;
  if (!top) return { partyId: null, confidence: 0, reason: read.name || read.phone || read.gstin ? 'No customer or supplier on the master matches' : 'No name, phone or GSTIN could be read', candidates: [], needsChoice: true };
  const ambiguous = !!second && top.score < 0.98 && top.score - second.score < 0.1;
  const confidence = round(ambiguous ? top.score * 0.85 : top.score);
  return { partyId: top.partyId, confidence, reason: top.reason + (ambiguous ? ` (also close: ${parties.find((p) => p.id === second.partyId)!.name})` : ''), candidates: scored.slice(0, 5), needsChoice: confidence < AUTO_ACCEPT };
}

/** Bill and delivery-note numbers compared without spaces, case or separators ("KCC/26-27/0457" = "kcc 26 27 0457"). */
export const docKey = (s: string | null | undefined) => (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
