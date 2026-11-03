// F (point 13): the matching engine — products by code, SKU or name; units; customers and suppliers.
import { describe, expect, it } from 'vitest';
import { buildSeed } from '../data/seed';
import { AUTO_ACCEPT, canonUnit, docKey, matchItem, matchParty, nameScore, normaliseQty, packSize, phoneKey, wordSimilarity, words } from './matching';

const db = buildSeed();
const items = db.items;
const item = (sku: string) => items.find((i) => i.sku === sku)!;
const customers = db.customers.map((c) => ({ id: c.id, name: c.name, phone: c.phone, gstin: c.gstin, place: c.area }));
const suppliers = db.suppliers.map((s) => ({ id: s.id, name: s.name, phone: s.phone, gstin: s.gstin, place: s.city }));
const match = (description: string, extra: { code?: string; legibility?: number } = {}) => matchItem(items, { description, ...extra });

describe('words and word similarity', () => {
  it('keeps product words and drops sizes, units, filler and punctuation', () => {
    expect(words('Fortune sunflower oil 1L - 24 nos')).toEqual(['fortune', 'sunflower', 'oil']);
    expect(words("FRUITOMAN'S 8X8 SAUCE-200 GM")).toEqual(['fruitomans', 'sauce']);
    expect(words('2M white chips 2.5 kg')).toEqual(['white', 'chips']);
    expect(words('Pls send the mayonnaise')).toEqual(['mayo']);
    expect(words('Chkn br..')).toEqual(['chicken', 'br']);
  });

  it('scores equal words, prefixes, shorthand and small slips', () => {
    expect(wordSimilarity('mayo', 'mayo')).toBe(1);
    expect(wordSimilarity('sun', 'sunflower')).toBe(0.9);
    expect(wordSimilarity('br', 'breast')).toBe(0.6);
    expect(wordSimilarity('ckn', 'chicken')).toBe(0.8); // shorthand: letters in order
    expect(wordSimilarity('nuggts', 'nuggets')).toBeGreaterThan(0.7); // a dropped letter
    expect(wordSimilarity('oil', 'milk')).toBe(0);
    expect(wordSimilarity('a', 'apple')).toBe(0);
  });

  it('name score weighs what was written over what was left out', () => {
    expect(nameScore(['chicken', 'nuggets'], ['chicken', 'nuggets'])).toBe(1);
    expect(nameScore(['mayo'], ['cuisinary', 'value', 'mayo', 'regular'])).toBeGreaterThan(0.85);
    expect(nameScore([], ['x'])).toBe(0);
  });
});

describe('matching a line to a product', () => {
  it('a written 3-letter code wins, upper case surest', () => {
    expect(match('MFF', { code: 'MFF' })).toMatchObject({ itemId: item('MCC-9MM').id, how: 'CODE', needsChoice: false });
    expect(match('MFF').confidence).toBe(0.97);
    const lower = match('mff');
    expect(lower).toMatchObject({ itemId: item('MCC-9MM').id, how: 'CODE' });
    expect(lower.confidence).toBeLessThan(0.97);
    expect(lower.reason).toMatch(/Code MFF is MCCAIN FRENCH FRIES/);
  });

  it('a lower-case word in a longer description is not taken as a code', () => {
    // "mff" alone is a code; inside a sentence it is just a word (and matches nothing)
    expect(match('please mff the fries now').how).not.toBe('CODE');
  });

  it('matches the SKU', () => {
    expect(match('CTL1002 x 4')).toMatchObject({ itemId: item('CTL1002').id, how: 'SKU', confidence: 0.97 });
  });

  it('matches names written loosely, with group words as a weaker hint', () => {
    const oil = match('Fortune sunflower oil 1L', { legibility: 0.95 });
    expect(oil).toMatchObject({ itemId: item('FORT-SUN').id, how: 'NAME', needsChoice: false });
    expect(match('Milky Mist cream 1 ltr')).toMatchObject({ itemId: item('MILK-UHT').id, needsChoice: false });
    expect(match('Chicken nuggets')).toMatchObject({ itemId: item('CTL1002').id, needsChoice: false });
    expect(match('2M white chips')).toMatchObject({ itemId: item('2M-WHITE').id, needsChoice: false });
    // "mayo" is also in the sauces group's name, but only the mayo product carries it in its own name
    const mayo = match('Mayo');
    expect(mayo).toMatchObject({ itemId: item('CUIS-MAYO').id, needsChoice: false });
    expect(mayo.candidates[1]?.itemId).toBe(item('FRUIT-88').id);
  });

  it('unclear writing lowers confidence and leaves the choice to a person, best guess first', () => {
    const m = match('Chkn br', { legibility: 0.4 });
    expect(m.itemId).toBe(item('CTL1001').id); // chicken breast
    expect(m.confidence).toBeLessThan(AUTO_ACCEPT);
    expect(m.needsChoice).toBe(true);
    expect(m.reason).toMatch(/writing unclear \(40% legible\)/);
    expect(m.candidates.map((c) => c.itemId)).toContain(item('CTL1002').id);
  });

  it('two products equally close are ambiguous', () => {
    const m = match('chicken');
    expect(m.needsChoice).toBe(true);
    expect(m.reason).toMatch(/also close/);
  });

  it('a product we do not stock has no match', () => {
    expect(match('Amul butter 500g')).toMatchObject({ itemId: null, needsChoice: true, candidates: [] });
    expect(match('Chicken Drumstick (Skin-on) 1kg').confidence).toBeLessThan(AUTO_ACCEPT);
    expect(match('')).toMatchObject({ itemId: null, reason: 'No product name could be read' });
  });

  it('flags a code that disagrees with a clearly written name', () => {
    const m = match('MFF Chicken nuggets', { code: 'MFF' });
    expect(m.itemId).toBe(item('MCC-9MM').id);
    expect(m.needsChoice).toBe(true);
    expect(m.reason).toMatch(/name reads like Chicken Nuggets/);
  });
});

describe('units and quantities', () => {
  const fries = item('MCC-9MM'); // Kg, 3 decimals
  const sauce = item('FRUIT-88'); // Nos, "SAUCE-200 GM"
  const oil = item('FORT-SUN'); // Nos, "1 LTR"
  const mayo = item('CUIS-MAYO'); // Kg, "1KG"
  const breast = item('CTL1001'); // Pack, "2kg"

  it('recognises written units', () => {
    expect(canonUnit('Kgs')).toBe('KG');
    expect(canonUnit('pkt.')).toBe('PACK');
    expect(canonUnit('doz')).toBe('DOZEN');
    expect(canonUnit('ctn')).toBe('CASE');
    expect(canonUnit('bags')).toBe('UNKNOWN');
    expect(canonUnit('')).toBeNull();
  });

  it('reads pack sizes from item names', () => {
    expect(packSize(sauce.name)).toEqual({ dim: 'mass', size: 0.2 });
    expect(packSize(oil.name)).toEqual({ dim: 'volume', size: 1 });
    expect(packSize(breast.name)).toEqual({ dim: 'mass', size: 2 });
    expect(packSize(fries.name)).toBeNull(); // "9 MM-KG" is a cut, not a pack
  });

  it('converts into the item unit', () => {
    expect(normaliseQty(fries, 25, 'kg')).toEqual({ qty: 25, note: null, problem: null });
    expect(normaliseQty(fries, 500, 'g')).toMatchObject({ qty: 0.5, note: '500 g = 0.5 Kg' });
    expect(normaliseQty(sauce, 2, 'dozen')).toMatchObject({ qty: 24, note: '2 dozen = 24 Nos' });
    expect(normaliseQty(oil, 24, 'ltr')).toMatchObject({ qty: 24, problem: null });
    expect(normaliseQty(sauce, 2, 'kg')).toMatchObject({ qty: 10, problem: null }); // 2 kg ÷ 200 g
    expect(normaliseQty(mayo, 6, 'nos')).toMatchObject({ qty: 6, note: '6 × 1 kg packs = 6 Kg' });
    expect(normaliseQty(breast, 5, 'pkt')).toEqual({ qty: 5, note: null, problem: null });
    expect(normaliseQty(breast, 3, 'nos')).toMatchObject({ qty: 3, note: '3 nos read as Pack' });
    expect(normaliseQty(breast, 4, null)).toMatchObject({ qty: 4, note: 'No unit written: taken as Pack' });
  });

  it('asks a person when it cannot be sure', () => {
    expect(normaliseQty(breast, 3, 'kg').problem).toMatch(/not a whole Pack/); // 1.5 packs
    expect(normaliseQty(fries, 2, 'box').problem).toMatch(/box size is not on the item master/);
    expect(normaliseQty(fries, 2, 'bags').problem).toMatch(/not a unit we know/);
    expect(normaliseQty(fries, null, 'kg').problem).toBe('No quantity could be read');
    expect(normaliseQty(fries, 0, 'kg').problem).toMatch(/above zero/);
    expect(normaliseQty(fries, 1.2345, 'kg').problem).toMatch(/more than 3 decimals/);
    expect(normaliseQty(sauce, 3, 'ltr').problem).toMatch(/Can’t turn ltr into Nos/);
  });
});

describe('matching the customer or supplier', () => {
  it('GSTIN first, then phone (any format), then name', () => {
    expect(matchParty(suppliers, { name: 'something else', phone: null, gstin: '32AAKFK7701Q1ZY' })).toMatchObject({ partyId: 'sup-001', confidence: 1 });
    expect(phoneKey('+91 94471 02938')).toBe('9447102938');
    expect(matchParty(customers, { name: 'Seabreeze Cafe UD', phone: '+91 94471 02938', gstin: null })).toMatchObject({ partyId: 'cust-001', confidence: 0.98, needsChoice: false });
    const byName = matchParty(customers, { name: 'Hotel Sea Pearl, Kovalam', phone: null, gstin: null });
    expect(byName).toMatchObject({ partyId: 'cust-005', needsChoice: false });
    expect(byName.reason).toMatch(/Hotel Sea Pearl/);
  });

  it('ignores the bracketed notes on master names and asks when nothing fits', () => {
    expect(matchParty(suppliers, { name: 'Kerala Cold Chain Poultry', phone: null, gstin: null }).partyId).toBe('sup-001');
    expect(matchParty(customers, { name: 'Taj Vivanta', phone: '9000011111', gstin: null })).toMatchObject({ partyId: null, needsChoice: true });
    expect(matchParty(customers, { name: null, phone: null, gstin: null }).reason).toMatch(/No name, phone or GSTIN/);
  });

  it('compares document numbers without separators', () => {
    expect(docKey('KCC/26-27/0457')).toBe(docKey('kcc 26 27 0457'));
  });
});
