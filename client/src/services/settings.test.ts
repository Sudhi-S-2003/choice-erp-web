// Rules & settings: company master (masked sensitive values, GSTIN check digit) and the
// go-live document numbering guard.
import { beforeEach, describe, expect, it } from 'vitest';
import { buildDemoSeed } from '../data/demoHistory';
import { buildSeed } from '../data/seed';
import { activityCsv, activityLog } from './activity';
import { updateCompany } from './company';
import { getDb, resetDb } from './db';
import * as orders from './orders';
import { gstCheckDigit, isValidGstin } from './schemas';
import { numbering, updateNumbering } from './settings';

const ADMIN = 'usr-arun';
const MD = 'usr-mohan';
const BILLING = 'usr-anjali';

const ctl = () => getDb().companies.find((c) => c.id === 'co-ctl')!;
// A1: each company's book holds its own master; the FS one is in the FS book.
const fs = () => buildSeed(undefined, 'FS').companies[0];
const editable = (c: ReturnType<typeof ctl>) => {
  const { id: _id, code: _code, ...rest } = c;
  return rest;
};
/** A synthetic, checksum-valid GSTIN (not a real registration). */
const SYN_GSTIN = `32ABCDE1234F1Z${gstCheckDigit('32ABCDE1234F1Z')}`;
const SYN_PAN = 'ABCDE1234F';
const SYN_ACCOUNT = '0123456789010007';

const counterSale = () =>
  orders.createCounterSale(
    {
      customerId: 'cust-006', priceLevel: 'Cash & Carry', deliveryRequired: false, paymentMode: 'CASH', submitToInventory: false,
      items: [{ itemId: 'item-fruit-88', godownId: 'gdn-wm', quantity: 1, unitPrice: 28.8 }],
    },
    { components: [{ mode: 'CASH', amount: 32 }] },
    BILLING,
  );

beforeEach(() => resetDb(buildSeed()));

describe('GSTIN check digit', () => {
  it('accepts a correct check digit and rejects a wrong one', () => {
    expect(isValidGstin('32AACCC9988L1Z1')).toBe(true);
    expect(isValidGstin('32AACCC9988L1Z3')).toBe(false);
    expect(gstCheckDigit('32AACCC9988L1Z')).toBe('1');
    expect(isValidGstin(SYN_GSTIN)).toBe(true);
    expect(isValidGstin('32AAAPX****F1Z3')).toBe(false); // masked values never pass the checksum
  });
});

describe('company master', () => {
  it('seeds the real CTL master with GSTIN, PAN and account masked', () => {
    expect(ctl()).toMatchObject({
      gstin: '32AAAPX****F1Z3', pan: 'AAAPX****F', phone: '0471-2474799, 8590947470', email: 'ctltvm@gmail.com', fssai: '11318001001900',
      bankName: 'South Indian Bank', bankBranch: 'Kumarapuram', bankAccount: '************0007', bankIfsc: 'SIBL0000773', stateCode: '32',
    });
    expect(fs().pan).toBe('AAJFF1122K');
  });

  it('saves masked values only when they are unchanged', () => {
    const saved = updateCompany('co-ctl', { ...editable(ctl()), phone: '0471-2474799' }, ADMIN);
    expect(saved).toMatchObject({ phone: '0471-2474799', gstin: '32AAAPX****F1Z3' });
    expect(() => updateCompany('co-ctl', { ...editable(ctl()), gstin: '32AAAPX****F1Z9' }, ADMIN)).toThrow(/masked GSTIN/);
    expect(() => updateCompany('co-ctl', { ...editable(ctl()), pan: 'AAAPX***2F' }, ADMIN)).toThrow(/masked PAN/);
    expect(() => updateCompany('co-ctl', { ...editable(ctl()), bankAccount: '***********10007' }, ADMIN)).toThrow(/masked account/);

    // Full values replace the masked ones; after that the old masked value is no longer "unchanged".
    updateCompany('co-ctl', { ...editable(ctl()), gstin: SYN_GSTIN.toLowerCase(), pan: SYN_PAN, bankAccount: SYN_ACCOUNT }, ADMIN);
    expect(ctl()).toMatchObject({ gstin: SYN_GSTIN, pan: SYN_PAN, bankAccount: SYN_ACCOUNT });
    expect(() => updateCompany('co-ctl', { ...editable(ctl()), gstin: '32AAAPX****F1Z3' }, ADMIN)).toThrow(/masked GSTIN/);
  });

  it('enforces GSTIN state code, check digit, PAN, IFSC and FSSAI rules', () => {
    const base = { ...editable(ctl()), gstin: SYN_GSTIN, pan: SYN_PAN };
    expect(() => updateCompany('co-ctl', { ...base, gstin: '32AACCC9988L1Z3', pan: 'AACCC9988L' }, ADMIN)).toThrow(/check digit/);
    expect(() => updateCompany('co-ctl', { ...base, stateCode: '33' }, ADMIN)).toThrow(/state code 33/);
    expect(() => updateCompany('co-ctl', { ...base, pan: 'ABCDE9999F' }, ADMIN)).toThrow(/characters 3–12/);
    expect(() => updateCompany('co-ctl', { ...base, pan: 'ABCD12345F' }, ADMIN)).toThrow(/PAN is 5 letters/);
    expect(() => updateCompany('co-ctl', { ...base, bankIfsc: 'SIBL1000773' }, ADMIN)).toThrow(/IFSC/);
    expect(() => updateCompany('co-ctl', { ...base, fssai: '1131800100190' }, ADMIN)).toThrow(/14 digits/);
    expect(() => updateCompany('co-ctl', { ...base, email: 'ctltvm' }, ADMIN)).toThrow(/e-mail/);
    expect(updateCompany('co-ctl', base, ADMIN).gstin).toBe(SYN_GSTIN);
  });

  it('lets only the supervisor edit, and saves the Food Solutions placeholders unchanged', () => {
    expect(() => updateCompany('co-ctl', { ...editable(ctl()), phone: '1' }, MD)).toThrow(/Only the supervisor/);
    expect(() => updateCompany('co-ctl', { ...editable(ctl()), phone: '1' }, BILLING)).toThrow(/Only the supervisor/);
    resetDb(buildSeed(undefined, 'FS'));
    updateCompany('co-fs', editable(fs()), ADMIN);
    expect(getDb().audit).toHaveLength(0); // nothing changed, nothing logged
    expect(getDb().companies.map((c) => c.code)).toEqual(['FS']);
  });

  it('prints the edited master on the next invoice', () => {
    updateCompany('co-ctl', { ...editable(ctl()), bankBranch: 'Pettah' }, ADMIN);
    expect(counterSale().company).toMatchObject({ bankBranch: 'Pettah', pan: 'AAAPX****F' });
  });

  it('logs changed field names only — never GSTIN, PAN or account values', () => {
    updateCompany('co-ctl', { ...editable(ctl()), gstin: SYN_GSTIN, pan: SYN_PAN, bankAccount: SYN_ACCOUNT, phone: '0471-2474800' }, ADMIN);
    const events = getDb().audit.filter((e) => e.action === 'COMPANY_UPDATED');
    expect(events).toHaveLength(1);
    expect(events[0].detail).toBe('Choice Trade Links: GSTIN, PAN, Phone, Bank account no. updated');
    const { rows } = activityLog({});
    expect(rows[0]).toMatchObject({ label: 'Company master updated', area: 'SETTINGS' });
    const csv = activityCsv(rows);
    const everything = JSON.stringify(getDb().audit) + csv;
    for (const secret of [SYN_GSTIN, SYN_PAN, SYN_ACCOUNT, '0471-2474800', '1234F', '89010007']) expect(everything).not.toContain(secret);
  });
});

describe('document numbering', () => {
  it('starts retail at CR-03009 and the counter sale takes it', () => {
    expect(numbering().find((r) => r.key === 'RET')).toMatchObject({ next: 3009, preview: 'CR-03009/26-27', highestUsed: 2961, lastUsed: 'CR-02961/26-27' });
    expect(numbering().find((r) => r.key === 'INST')).toMatchObject({ next: 5696, highestUsed: 5695 });
    expect(counterSale().invoiceNo).toBe('CR-03009/26-27');
  });

  it('refuses numbers at or below the highest used, opening bills included', () => {
    expect(() => updateNumbering({ INST: 5695 }, ADMIN)).toThrow(/CW-05695\/26-27/); // opening bill
    expect(() => updateNumbering({ RET: 2961 }, ADMIN)).toThrow(/CR-02961\/26-27/); // opening bill
    expect(() => updateNumbering({ RET: 100 }, ADMIN)).toThrow(/lowest allowed next number is 2962/);
    counterSale(); // CR-03009 + RCT-00001
    expect(() => updateNumbering({ RET: 3009 }, ADMIN)).toThrow(/CR-03009\/26-27/);
    expect(() => updateNumbering({ RCT: 1 }, ADMIN)).toThrow(/RCT-00001\/26-27/);
    expect(getDb().series).toMatchObject({ INST: 5696, RET: 3010, RCT: 2 });
  });

  it('refuses CR-03008 on the demo seed, where history already used it', () => {
    resetDb(buildDemoSeed());
    expect(() => updateNumbering({ RET: 3008 }, ADMIN)).toThrow(/CR-03008\/26-27/);
  });

  it('applies a valid raise, audits it, and the next invoice uses it', () => {
    updateNumbering({ RET: 3150, INST: 5696, DC: 12 }, ADMIN);
    expect(getDb().series).toMatchObject({ RET: 3150, INST: 5696, DC: 12 });
    const events = getDb().audit.filter((e) => e.action === 'NUMBERING_CHANGED');
    expect(events.map((e) => e.detail)).toEqual(['CR next 3009 → 3150, DC next 1 → 12']);
    expect(counterSale().invoiceNo).toBe('CR-03150/26-27');
  });

  it('validates the input and the role', () => {
    expect(() => updateNumbering({}, ADMIN)).toThrow(/at least one/);
    expect(() => updateNumbering({ RET: 3150.5 }, ADMIN)).toThrow(/whole number/);
    expect(() => updateNumbering({ RET: 100000 }, ADMIN)).toThrow(/5 digits/);
    expect(() => updateNumbering({ RET: 3150 }, MD)).toThrow(/Only the supervisor/);
    expect(getDb().series.RET).toBe(3009);
  });
});
