// Billing review fixes of 19 Nov 2026 in forms: the customer form asks before closing when any field changed (B19). The
// invoice foot test (B18) went with the web invoice sheet: the invoice is compliance's PDF since 0.2.0 D2-48.
import { describe, expect, it } from 'vitest';
import type { Customer } from '../../types';
import { customerFormChanged, customerFormValues } from './CustomerMaster';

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
