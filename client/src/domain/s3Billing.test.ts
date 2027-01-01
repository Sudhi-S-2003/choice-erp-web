// Release 0.1.0, step 3 on the billing desk: the domain rules, pure (choice-doc plans/0.1.0/S3-BUILD-CONTRACT.md sections 2, 6
// to 6.2 and 7.7). The lot label, the short-shelf rule and the shelf note's need, the batch picker's options, the item
// search's near-expiry badge, the counter's and the discrepancy queue's refusals in words, the near-expiry list's filters in
// the address bar, the claim form and its refusals, and the customer's minimum shelf life form.
import { describe, expect, it } from 'vitest';
import { ApiError } from '../api/errors';
import {
  AUTOMATIC_BATCH,
  batchPickerOptions,
  daysLeftWords,
  discrepancyLabel,
  expiryBadge,
  isShortShelf,
  minShelfLifeWords,
  needsShelfNote,
  shelfLifeShortWords,
  shelfNoteAsked,
  shelfNoteMissing,
  shortShelfFromCheck,
  shortShelfFromOrder,
  shortShelfHold,
  wrongBatchRefusal,
} from './batchChoice';
import { claimable, claimBody, claimFormOf, claimProblems, claimRefusal, claimWords } from './claims';
import { batchLabel } from './inventory';
import { nearExpiryFiltered, nearExpiryFiltersOf, toggleStage, withNearExpiryFilter } from './nearExpiry';
import { shelfLifeBody, shelfLifeFormOf, shelfLifeProblems } from './shelfLife';

const refusal = (status: number, code: string, details?: unknown) => new ApiError({ status, code, message: `${code} from the service`, details });

describe('the lot label on every batch billing shows (A6)', () => {
  it('names a later lot, and lot 1 or an answer without a lot by the batch number alone', () => {
    expect(batchLabel({ batchNumber: 'B-123', lot: 2 })).toBe('B-123 (lot 2)');
    expect(batchLabel({ batchNumber: 'B-123', lot: 1 })).toBe('B-123');
    expect(batchLabel({ batchNumber: 'B-123' })).toBe('B-123');
    expect(batchLabel({ batchNumber: 'B-123', lot: null })).toBe('B-123');
  });
});

describe('short shelf life and the shelf note (A7)', () => {
  it('a batch is short with fewer days left than the minimum, not when it has the minimum, none is set, or it expired', () => {
    expect(isShortShelf(12, 30)).toBe(true);
    expect(isShortShelf(29, 30)).toBe(true);
    expect(isShortShelf(30, 30)).toBe(false);
    expect(isShortShelf(5, 0)).toBe(false);
    expect(isShortShelf(5, undefined)).toBe(false);
    // Expired is refused outright, never "short" (price-check.ts shortShelf)
    expect(isShortShelf(0, 30)).toBe(false);
    expect(isShortShelf(null, 30)).toBe(false);
  });

  it('a short batch needs a note of at least 3 characters, spaces not counted', () => {
    expect(shelfNoteMissing('ok')).toBe(true);
    expect(shelfNoteMissing('   ab  ')).toBe(true);
    expect(shelfNoteMissing('yes')).toBe(false);
    expect(needsShelfNote(12, 30, '')).toBe(true);
    expect(needsShelfNote(12, 30, 'customer agreed')).toBe(false);
    expect(needsShelfNote(40, 30, '')).toBe(false);
  });

  it('says the minimum and the days left in words', () => {
    expect(minShelfLifeWords(0)).toBe('No minimum');
    expect(minShelfLifeWords(undefined)).toBe('No minimum');
    expect(minShelfLifeWords(1)).toBe('At least 1 day left');
    expect(minShelfLifeWords(45)).toBe('At least 45 days left');
    expect(daysLeftWords(12)).toBe('12 days left');
    expect(daysLeftWords(1)).toBe('Last day: expires tomorrow');
    expect(daysLeftWords(0)).toBe('Expired today');
    expect(daysLeftWords(-3)).toBe('Expired 3 days ago');
  });

  it('an order held for a short shelf life is told apart from other price holds', () => {
    expect(shortShelfHold({ status: 'PRICE_HOLD', priceHoldReasons: ['Rice: short shelf life — batch B-1 has 3 days left, the customer takes at least 30 days'] })).toBe(true);
    expect(shortShelfHold({ status: 'PRICE_HOLD', priceHoldReasons: ['Rice: ₹90.00 is below cost'] })).toBe(false);
    expect(shortShelfHold({ status: 'PENDING_INVENTORY', priceHoldReasons: ['short shelf life'] })).toBe(false);
  });
});

describe('the supervisor’s view of a short-shelf hold (A7)', () => {
  const check = {
    lines: [
      { lineId: 'oi-1', name: 'Basmati Rice 25 kg', shortShelf: true, chosenBatch: { label: 'B-123 (lot 2)', expiryDate: '2026-12-05', daysLeft: 12 }, shelfNote: ' hotel takes it this week ' },
      { lineId: 'oi-2', name: 'Sunflower Oil 1 L', shortShelf: false, chosenBatch: { label: 'B-9', expiryDate: '2027-06-01', daysLeft: 190 }, shelfNote: null },
      { lineId: 'oi-3', name: 'Ghee 500 g', shortShelf: true, chosenBatch: { label: 'G-4', expiryDate: '2026-11-30', daysLeft: 7 }, shelfNote: null },
    ],
  };
  const order = {
    minShelfLifeDays: 30,
    items: [
      { id: 'oi-1', chosenBatchId: 'bat-123', shelfNote: 'hotel takes it this week', item: { name: 'Basmati Rice 25 kg' } },
      { id: 'oi-2', chosenBatchId: null, shelfNote: null, item: { name: 'Sunflower Oil 1 L' } },
      { id: 'oi-3', chosenBatchId: 'bat-g4', shelfNote: 'agreed by phone', item: { name: 'Ghee 500 g' } },
    ],
  };

  it('from the price review: each short line’s item, batch with its lot, expiry, days left against the minimum and billing’s note', () => {
    expect(shortShelfFromCheck(check, order)).toEqual([
      { lineId: 'oi-1', itemName: 'Basmati Rice 25 kg', batch: 'B-123 (lot 2)', expiryDate: '2026-12-05', daysLeft: 12, minShelfLifeDays: 30, shelfNote: 'hotel takes it this week' },
      // The note from the order's line when the check carries none
      { lineId: 'oi-3', itemName: 'Ghee 500 g', batch: 'G-4', expiryDate: '2026-11-30', daysLeft: 7, minShelfLifeDays: 30, shelfNote: 'agreed by phone' },
    ]);
  });

  it('from the order alone (no cost permission): the lines with a chosen batch and a shelf note, the batch named in the reasons', () => {
    expect(shortShelfFromOrder(order).map((l) => [l.itemName, l.shelfNote, l.batch, l.daysLeft])).toEqual([
      ['Basmati Rice 25 kg', 'hotel takes it this week', null, null],
      ['Ghee 500 g', 'agreed by phone', null, null],
    ]);
  });
});

describe('the batch picker’s options (A7)', () => {
  const batches = [
    { batchId: 'bat-1', batchNumber: 'B-123', lot: 2, expiryDate: '2026-12-05', daysLeft: 12, qtyFree: 20, short: true },
    { batchId: 'bat-2', batchNumber: 'B-130', lot: 1, expiryDate: '2027-02-01', daysLeft: 70, qtyFree: 40.5, short: false },
  ];
  const qty = (n: number) => n.toLocaleString('en-IN');

  it('earliest expiry first is the default, naming the batch allocation takes now; each batch with its lot, expiry, days left and free stock', () => {
    const o = batchPickerOptions(batches, { uom: 'BAG', minShelfLifeDays: 30, preselectedBatchId: 'bat-2', formatQty: qty });
    expect(o[0]).toMatchObject({ value: AUTOMATIC_BATCH, label: 'Auto: B-130, exp. 01 Feb 2027' });
    expect(o[1]).toMatchObject({ value: 'bat-1', label: 'B-123 (lot 2)' });
    expect(o[1].hint).toBe("Expires 05 Dec 2026 · 12 days left · 20 BAG free · short of the customer's 30 days: needs a reason and approval");
    expect(o[2]).toMatchObject({ value: 'bat-2', label: 'B-130', hint: 'Expires 01 Feb 2027 · 70 days left · 40.5 BAG free' });
    // Never a cost
    expect(JSON.stringify(o)).not.toMatch(/cost|rate|₹/i);
  });

  it('keeps a chosen batch the list no longer holds, named from the price check, so an edit never loses it silently', () => {
    const o = batchPickerOptions(batches, { uom: 'BAG', chosen: { batchId: 'bat-9', label: 'B-099 (lot 3)', daysLeft: 8 }, formatQty: qty });
    expect(o[o.length - 1]).toMatchObject({ value: 'bat-9', label: 'B-099 (lot 3)', hint: '8 days left · chosen before; not free now' });
    expect(batchPickerOptions(batches, { uom: 'BAG', chosen: { batchId: 'bat-1', label: 'x', daysLeft: 12 }, formatQty: qty })).toHaveLength(3);
  });

  it('with no batch listed, the default alone, without a batch named', () => {
    expect(batchPickerOptions([], { uom: 'BAG', formatQty: qty })).toEqual([{ value: '', label: 'Auto: earliest expiry first', hint: 'Earliest expiry first; tops up from the next batches when one runs out' }]);
  });
});

describe('the item search’s near-expiry badge (A8)', () => {
  it('"Expires in N days" within the window, the stronger style on the last day, nothing outside it or with no batch', () => {
    expect(expiryBadge(5, 30)).toEqual({ text: 'Expires in 5 days', tone: 'amber', lastDay: false });
    expect(expiryBadge(30, 30)).toEqual({ text: 'Expires in 30 days', tone: 'amber', lastDay: false });
    expect(expiryBadge(31, 30)).toBeNull();
    expect(expiryBadge(1, 30)).toEqual({ text: 'Last day: expires tomorrow', tone: 'rose', lastDay: true });
    // The last day shows even before the window is known
    expect(expiryBadge(1, undefined)?.lastDay).toBe(true);
    expect(expiryBadge(5, undefined)).toBeNull();
    expect(expiryBadge(null, 30)).toBeNull();
    expect(expiryBadge(0, 30)).toBeNull();
  });
});

describe('the counter’s SHELF_LIFE_SHORT in words (A7)', () => {
  const lineAt = (i: number) => [{ lineNo: 1, name: 'Basmati Rice 25 kg', uom: 'BAG' }, { lineNo: 3, name: 'Sunflower Oil 1 L', uom: 'PCS' }][i] ?? null;

  it('names each line, the chosen batch’s days left against the minimum, and the quantity only short stock covers', () => {
    const e = refusal(409, 'SHELF_LIFE_SHORT', {
      minShelfLifeDays: 30,
      shortBatches: [{ index: 0, itemId: 'item-rice', batchId: 'bat-1', daysLeft: 12 }],
      shortQty: [{ index: 1, itemId: 'item-oil', qty: 5 }],
    });
    const w = shelfLifeShortWords(e, lineAt)!;
    expect(w.lead).toBe('This customer takes stock with at least 30 days of shelf life left, so the instant counter sale was not made.');
    expect(w.lines).toEqual([
      "Line 1, Basmati Rice 25 kg: the chosen batch has 12 days left, under the customer's minimum of 30 days.",
      'Line 3, Sunflower Oil 1 L: 5 PCS is short of stock with at least 30 days left.',
    ]);
    expect(w.next).toContain('counter pickup');
  });

  it('falls back to the service’s sentence without details, and is null for any other refusal', () => {
    expect(shelfLifeShortWords(refusal(409, 'SHELF_LIFE_SHORT', null), lineAt)!.lines).toEqual(['SHELF_LIFE_SHORT from the service']);
    expect(shelfLifeShortWords(refusal(409, 'CREDIT_BLOCKED'), lineAt)).toBeNull();
    expect(shelfLifeShortWords(new Error('offline'), lineAt)).toBeNull();
  });
});

describe('the wrong-batch actions’ refusals in words (A7)', () => {
  it('says each code in plain words, with the batch, its expiry and the days against the minimum', () => {
    expect(wrongBatchRefusal(refusal(422, 'BATCH_EXPIRED', { expiryDate: '2026-11-20' }), 'B-125 (lot 2)')).toBe(
      'Batch B-125 (lot 2) expired on 20 Nov 2026, and expired stock cannot be sold. Use Pick again, so the godown picks the right batch.',
    );
    expect(wrongBatchRefusal(refusal(400, 'SHELF_NOTE_REQUIRED', { daysLeft: 12, minShelfLifeDays: 30 }), 'B-125')).toBe(
      "Batch B-125 has 12 days left, under the customer's minimum of 30 days. Give the reason to sell it anyway (at least 3 characters); the order then waits for the supervisor's approval.",
    );
    expect(wrongBatchRefusal(refusal(409, 'CHOSEN_BATCH_GONE'), null)).toBe('The batch the godown picked is no longer stock of this item at this godown. Use Pick again instead.');
    expect(wrongBatchRefusal(refusal(409, 'NOT_WRONG_BATCH'), 'B-125')).toContain('no longer flagged as a wrong batch');
    expect(wrongBatchRefusal(refusal(409, 'SOMETHING_ELSE'), 'B-125')).toBeNull();
  });

  it('the shelf note dialog opens on SHELF_NOTE_REQUIRED with its days and minimum, and on nothing else', () => {
    expect(shelfNoteAsked(refusal(400, 'SHELF_NOTE_REQUIRED', { daysLeft: 12, minShelfLifeDays: 30 }))).toEqual({ daysLeft: 12, minShelfLifeDays: 30 });
    expect(shelfNoteAsked(refusal(422, 'BATCH_EXPIRED'))).toBeNull();
  });

  it('shows the godown’s WRONG_BATCH and WRONG_BRAND reasons in its words, and an unknown one as its own words', () => {
    expect(discrepancyLabel('WRONG_BATCH')).toBe('Wrong Batch Picked');
    expect(discrepancyLabel('WRONG_BRAND')).toBe('Wrong Brand Stored in Location');
    expect(discrepancyLabel('WRONG_BRAND_BATCH')).toBe('Wrong brand batch');
    expect(discrepancyLabel(null)).toBe('—');
  });
});

describe('the near-expiry list’s filters in the address bar (A8)', () => {
  it('reads the stage (a list, or the neutral link’s one stage), the godown and the item; drops what it does not know', () => {
    expect(nearExpiryFiltersOf(new URLSearchParams('stage=LAST_DAY'))).toEqual({ stages: ['LAST_DAY'] });
    expect(nearExpiryFiltersOf(new URLSearchParams('stage=expired,NEAR_EXPIRY,SOON&godown=gdn-chk&item=item-rice'))).toEqual({ stages: ['NEAR_EXPIRY', 'EXPIRED'], godownId: 'gdn-chk', itemId: 'item-rice' });
    // Every stage is no filter at all
    expect(nearExpiryFiltersOf(new URLSearchParams('stage=NEAR_EXPIRY,LAST_DAY,EXPIRED'))).toEqual({});
    expect(nearExpiryFiltered({})).toBe(false);
    expect(nearExpiryFiltered({ godownId: 'gdn-chk' })).toBe(true);
  });

  it('a press on a stage adds or takes it off; all three or none is no filter; All clears it', () => {
    expect(toggleStage(undefined, 'LAST_DAY')).toBe('LAST_DAY');
    expect(toggleStage(['LAST_DAY'], 'EXPIRED')).toBe('LAST_DAY,EXPIRED');
    expect(toggleStage(['LAST_DAY', 'EXPIRED'], 'NEAR_EXPIRY')).toBeNull();
    expect(toggleStage(['LAST_DAY'], 'LAST_DAY')).toBeNull();
    expect(toggleStage(['LAST_DAY'], null)).toBeNull();
  });

  it('a change of one filter keeps the others and drops an emptied one', () => {
    const p = withNearExpiryFilter(new URLSearchParams('stage=LAST_DAY&godown=gdn-chk'), 'item', 'item-rice');
    expect(p.toString()).toBe('stage=LAST_DAY&godown=gdn-chk&item=item-rice');
    expect(withNearExpiryFilter(p, 'godown', null).toString()).toBe('stage=LAST_DAY&item=item-rice');
  });
});

describe('claim tags (A10)', () => {
  const TAG = { brandId: 'brd-daawat', brand: 'Daawat', supplierId: 'sup-7', supplierName: 'Fresh Farms Traders', expectedAmount: 1250.5, note: 'Bags torn', by: 'usr-1', at: '2026-11-23T05:30:00.000Z' };

  it('only an invoiced sale that is not cancelled offers tagging', () => {
    expect(claimable({ invoiceNo: 'CW-00412/26-27', invoiceDate: '2026-11-20', status: 'DELIVERED' })).toBe(true);
    expect(claimable({ invoiceNo: 'CW-00412/26-27', invoiceDate: '2026-11-20', status: 'COMPLETED_COUNTER' })).toBe(true);
    expect(claimable({ invoiceNo: null, invoiceDate: null, status: 'VERIFIED' })).toBe(false);
    expect(claimable({ invoiceNo: 'CW-00412/26-27', invoiceDate: '2026-11-20', status: 'CANCELLED' })).toBe(false);
  });

  it('says the tag in words', () => {
    expect(claimWords(TAG)).toBe('₹1,250.50 expected from Fresh Farms Traders / Daawat');
    expect(claimWords({ ...TAG, supplierName: null, brand: null })).toBe('₹1,250.50 expected');
  });

  it('opens on the tag as it is, else on the prefill (brand, and the supplier when it is the only one)', () => {
    expect(claimFormOf(TAG)).toEqual({ brandId: 'brd-daawat', supplierId: 'sup-7', expectedAmount: '1250.5', note: 'Bags torn' });
    expect(claimFormOf(null, { brandId: 'brd-daawat', supplier: { supplierId: 'sup-9' } })).toEqual({ brandId: 'brd-daawat', supplierId: 'sup-9', expectedAmount: '', note: '' });
    expect(claimFormOf(null, { brandId: null, supplier: null })).toEqual({ brandId: '', supplierId: '', expectedAmount: '', note: '' });
  });

  it('asks for an amount above ₹0.00 with paise at most, and keeps the note within its length', () => {
    const ok = { brandId: '', supplierId: '', expectedAmount: '₹1,250.50', note: '' };
    expect(claimProblems(ok)).toEqual({});
    expect(claimProblems({ ...ok, expectedAmount: '' }).expectedAmount).toBeDefined();
    expect(claimProblems({ ...ok, expectedAmount: '0' }).expectedAmount).toBeDefined();
    expect(claimProblems({ ...ok, expectedAmount: '10.005' }).expectedAmount).toBeDefined();
    expect(claimProblems({ ...ok, note: 'x'.repeat(501) }).note).toBeDefined();
  });

  it('sends only what has a value, the amount as a number', () => {
    expect(claimBody({ brandId: 'brd-daawat', supplierId: 'sup-7', expectedAmount: '1,250.50', note: ' torn ' })).toEqual({ brandId: 'brd-daawat', supplierId: 'sup-7', expectedAmount: 1250.5, note: 'torn' });
    expect(claimBody({ brandId: '', supplierId: '', expectedAmount: '300', note: '  ' })).toEqual({ expectedAmount: 300 });
  });

  it('says the four refusals in words, and leaves any other to the service', () => {
    for (const code of ['ORDER_NOT_INVOICED', 'LINE_NOT_FOUND', 'SUPPLIER_NOT_FOUND', 'CLAIM_NOT_FOUND']) expect(claimRefusal(refusal(409, code))).toMatch(/\w/);
    expect(claimRefusal(refusal(409, 'ORDER_NOT_INVOICED'))).toContain('Only an invoiced sale');
    expect(claimRefusal(refusal(500, 'INTERNAL'))).toBeNull();
  });
});

describe('the customer’s minimum shelf life form (A7)', () => {
  it('opens on the minimum now, asks 0 to 365 whole days and a reason of at least 3 characters', () => {
    expect(shelfLifeFormOf(45)).toEqual({ days: '45', reason: '' });
    expect(shelfLifeFormOf(undefined)).toEqual({ days: '0', reason: '' });
    expect(shelfLifeProblems({ days: '30', reason: 'hotel chain policy' })).toEqual({});
    expect(shelfLifeProblems({ days: '366', reason: 'policy' }).days).toBeDefined();
    expect(shelfLifeProblems({ days: '', reason: 'policy' }).days).toBeDefined();
    expect(shelfLifeProblems({ days: '30', reason: 'no' }).reason).toBeDefined();
  });

  it('sends the minimum and the reason trimmed, and nothing when the minimum is unchanged', () => {
    expect(shelfLifeBody({ days: '30', reason: '  hotel chain policy ' }, 0)).toEqual({ minShelfLifeDays: 30, reason: 'hotel chain policy' });
    expect(shelfLifeBody({ days: '0', reason: 'back to none' }, 30)).toEqual({ minShelfLifeDays: 0, reason: 'back to none' });
    expect(shelfLifeBody({ days: '30', reason: 'same again' }, 30)).toBeNull();
  });
});
