// The staff record's own rules in the web (0.2.0 part 8): a typed phone read as the service reads it, and how a person is
// reached (their own phone, a working colleague's, a colleague who does not reach, or nobody). Invented people and numbers.
import { describe, expect, it } from 'vitest';
import type { ContactVia } from '../api/staff';
import { cleanEmployeeCode, EMPLOYEE_CODE_RULE, formatPhone, listPhoneText, reachOf, readPhone, telOf, USERNAME_RULE } from './staffRecord';

const colleague = (over: Partial<ContactVia> = {}): ContactVia => ({
  id: 'usr-two',
  name: 'Colleague Two',
  designation: 'Store keeper',
  companies: ['CTL'],
  phone: '9000000002',
  employment: 'WORKING',
  isActive: true,
  ...over,
});

describe('readPhone', () => {
  it('takes a 10-digit mobile with +91, 0 or spaces in front, and leaves blank as blank', () => {
    expect(readPhone('9000000001')).toBe('9000000001');
    expect(readPhone('+91 90000 00001')).toBe('9000000001');
    expect(readPhone('09000000001')).toBe('9000000001');
    expect(readPhone('   ')).toBe('');
  });
  it('refuses what is no Indian mobile', () => {
    expect(readPhone('5000000001')).toBeNull();
    expect(readPhone('900000001')).toBeNull();
    expect(readPhone('90000-0000a')).toBeNull();
  });
});

describe('the record formats', () => {
  it('shows a mobile in two groups and calls it with India’s code', () => {
    expect(formatPhone('9000000001')).toBe('90000 00001');
    expect(telOf('9000000001')).toBe('tel:+919000000001');
  });
  it('keeps codes to their rules', () => {
    expect(cleanEmployeeCode('  emp/07 ')).toBe('EMP/07');
    expect(EMPLOYEE_CODE_RULE.test('EMP/07')).toBe(true);
    expect(USERNAME_RULE.test('9000000001')).toBe(false);
    expect(USERNAME_RULE.test('staff.one')).toBe(true);
  });
});

describe('reachOf: the four cases', () => {
  it('own phone first, else a working colleague, else why that does not reach, else nobody', () => {
    expect(reachOf({ phone: '9000000001', contactVia: colleague() })).toEqual({ kind: 'OWN', phone: '9000000001' });
    expect(reachOf({ phone: null, contactVia: colleague() })).toMatchObject({ kind: 'VIA', phone: '9000000002' });
    expect(reachOf({ phone: null, contactVia: colleague({ employment: 'LEFT' }) })).toMatchObject({ kind: 'VIA_BROKEN', why: 'left' });
    expect(reachOf({ phone: '', contactVia: colleague({ phone: null }) })).toMatchObject({ kind: 'VIA_BROKEN', why: 'no phone' });
    expect(reachOf({ phone: null, contactVia: null })).toEqual({ kind: 'NONE' });
  });
});

describe('listPhoneText', () => {
  it('says the phone, the colleague with theirs, or why the colleague does not reach', () => {
    const via = { name: 'Colleague Two', phone: '9000000002', left: false };
    expect(listPhoneText({ phone: '9000000001', contactVia: via })).toBe('90000 00001');
    expect(listPhoneText({ phone: null, contactVia: via })).toBe('via Colleague Two 90000 00002');
    expect(listPhoneText({ phone: null, contactVia: { ...via, left: true } })).toBe('via Colleague Two (left)');
    expect(listPhoneText({ phone: null, contactVia: { ...via, phone: '' } })).toBe('via Colleague Two (no phone)');
    expect(listPhoneText({ phone: null })).toBe('—');
  });
});
