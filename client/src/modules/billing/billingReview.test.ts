// Billing review fixes of 19 Nov 2026 on paper and in forms: the invoice's seller foot prints only what the book's profile
// holds (B18), and the customer form asks before closing when any field changed (B19).
import { describe, expect, it } from 'vitest';
import type { Customer } from '../../types';
import { customerFormChanged, customerFormValues } from './CustomerMaster';
import { sellerFootParts } from './shared';

describe('the invoice foot (seller PAN and bank)', () => {
  it('prints every part the profile holds', () => {
    const parts = sellerFootParts({ pan: 'AACCC9988L', bankName: 'HDFC Bank', bankBranch: 'Chackai', bankAccount: '50200012345678', bankIfsc: 'HDFC0000043' });
    expect(parts.map((p) => `${p.label} ${p.value}`)).toEqual(['PAN AACCC9988L', 'Bank: HDFC Bank, Chackai', 'A/c 50200012345678', 'IFSC HDFC0000043']);
  });

  it('prints nothing until the profile loads, never "Bank: ," with blanks', () => {
    expect(sellerFootParts({ pan: '', bankName: '', bankBranch: '', bankAccount: '', bankIfsc: '' })).toEqual([]);
    expect(sellerFootParts({ pan: '', bankName: 'HDFC Bank', bankBranch: '', bankAccount: '', bankIfsc: '' })).toEqual([{ label: 'Bank:', value: 'HDFC Bank' }]);
  });
});

describe('the customer form’s unsaved-changes check', () => {
  const customer = {
    id: 'cust-002',
    code: 'C002',
    name: 'ABC Food Services',
    tallyName: 'ABC FOOD',
    customerType: 'HORECA',
    gstin: null,
    address: 'MG Road',
    area: 'Pattom',
    pincode: '695004',
    stateCode: '32',
    distanceKm: 4,
    phone: '0471 2555555',
    email: null,
    creditLimit: 50000,
    creditDays: 30,
    priceLevelId: null, priceLevelCode: null,
  } as unknown as Customer;

  it('opens unchanged', () => {
    expect(customerFormChanged(customerFormValues(customer), customerFormValues(customer))).toBe(false);
    expect(customerFormChanged(customerFormValues(), customerFormValues())).toBe(false);
  });

  it('counts every field, the Tally name, type, state, distance, e-mail and price level too', () => {
    const start = customerFormValues(customer);
    for (const change of [{ tallyName: 'ABC FOODS' }, { type: 'RETAIL' as const }, { stateCode: '33' }, { distance: '5' }, { email: 'a@b.in' }, { level: 'RETAIL' as const }, { name: 'ABC' }]) {
      expect(customerFormChanged(start, { ...start, ...change })).toBe(true);
    }
  });

  it('starts a new customer at the defaults (Kerala, 0 km, cash only)', () => {
    const blank = customerFormValues();
    expect(blank.stateCode).toBe('32');
    expect(blank.distance).toBe('0');
    expect(blank.limit).toBe('0');
    expect(customerFormChanged(blank, { ...blank, distance: '3' })).toBe(true);
  });
});
