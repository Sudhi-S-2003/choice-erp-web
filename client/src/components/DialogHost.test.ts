// A box opened on one page is cancelled when the page changes under it (web walk, 14 Dec 2026: "Rename Accountant" stayed
// open over Vehicles after the browser's Back)
import { describe, expect, it } from 'vitest';
import { staleBoxes } from './DialogHost';

describe('staleBoxes', () => {
  it('keeps a box on the page that opened it and cancels it once the page changes', () => {
    const openedOn = new WeakMap<object, string>();
    const rename = { title: 'Rename Accountant' };
    expect(staleBoxes([rename, null], openedOn, '/admin/designations')).toEqual([]);
    expect(staleBoxes([rename, null], openedOn, '/admin/designations')).toEqual([]);
    expect(staleBoxes([rename, null], openedOn, '/admin/vehicles')).toEqual([rename]);
  });

  it('keeps a box the new page opened itself', () => {
    const openedOn = new WeakMap<object, string>();
    const old = { title: 'Rename Accountant' };
    staleBoxes([old], openedOn, '/admin/designations');
    const fresh = { title: 'Leave without saving?' };
    expect(staleBoxes([fresh], openedOn, '/admin/vehicles')).toEqual([]);
    expect(staleBoxes([fresh], openedOn, '/admin/vehicles')).toEqual([]);
  });
});
