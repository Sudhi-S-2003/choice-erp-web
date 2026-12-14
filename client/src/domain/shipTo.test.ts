import { describe, expect, it } from 'vitest';
import { emptyShipTo, placeOfSupplyFor, shipToBody, shipToDraftOf, shipToLine, shipToProblem } from './shipTo';

const ship = { name: 'Lake View Kitchen', address: '4 Ring Road', city: 'Bengaluru', pincode: '560001', stateCode: '29', gstin: '' };

describe('Ship to (0.2.0 D2-52, D8)', () => {
  it('the place of supply: the Ship to state, the customer state with third party delivery or without one', () => {
    expect(placeOfSupplyFor('32', null, false)).toBe('32');
    expect(placeOfSupplyFor('32', ship, false)).toBe('29');
    expect(placeOfSupplyFor('32', ship, true)).toBe('32');
    expect(placeOfSupplyFor('32', { stateCode: '' }, false)).toBe('32');
    expect(placeOfSupplyFor(null, null, false)).toBeNull();
  });

  it('says what stops a Ship to: missing fields, a pincode not 6 digits, no state, a GSTIN of another state; a tick without one', () => {
    expect(shipToProblem(ship, false)).toBeNull();
    expect(shipToProblem(null, false)).toBeNull();
    expect(shipToProblem(null, true)).toMatch(/needs a Ship to/);
    expect(shipToProblem({ ...ship, name: ' ' }, false)).toMatch(/name/);
    expect(shipToProblem({ ...ship, pincode: '56001' }, false)).toMatch(/6 digits/);
    expect(shipToProblem({ ...ship, pincode: '056001' }, false)).toMatch(/6 digits/);
    expect(shipToProblem({ ...ship, stateCode: '' }, false)).toMatch(/state/);
    expect(shipToProblem({ ...ship, gstin: '32BBBBB1111B1ZJ' }, false)).toMatch(/state 32, not 29/);
    expect(shipToProblem({ ...ship, gstin: '29bbbbb1111b1zj' }, false)).toBeNull();
    expect(shipToProblem(emptyShipTo(), false)).toMatch(/name/);
  });

  it('the body the API takes, the draft from an order, and one line for the screens', () => {
    expect(shipToBody({ ...ship, name: ' Lake View Kitchen ', gstin: '29bbbbb1111b1zj' })).toEqual({ name: 'Lake View Kitchen', address: '4 Ring Road', city: 'Bengaluru', pincode: '560001', stateCode: '29', gstin: '29BBBBB1111B1ZJ' });
    expect(shipToBody(ship)?.gstin).toBeNull();
    expect(shipToBody(null)).toBeNull();
    expect(shipToDraftOf({ ...ship, gstin: null })).toEqual(ship);
    expect(shipToDraftOf(null)).toBeNull();
    expect(shipToLine(ship)).toBe('Lake View Kitchen, 4 Ring Road, Bengaluru 560001 (29-Karnataka)');
  });
});
