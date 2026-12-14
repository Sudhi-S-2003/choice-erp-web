import { describe, expect, it } from 'vitest';
import type { ApiTallyMapping } from '../api/tallyAdmin';
import { mappingEdit, mappingForm, mappingProblem } from './tallyMapping';

const read: ApiTallyMapping = {
  tallyCompany: 'CHOICE',
  voucherTypes: { salesRetail: 'Retail', receipt: 'Receipt' },
  ledgers: { sales: 'Sales' },
  batch: 'Primary Batch',
  godown: 'Main Location',
  wmPrefix: 'WM-',
  wmStockGroup: 'World Market',
  priceUdf: { tag: 'CUSTPRICE', index: 1 },
  debtorsGroup: 'Sundry Debtors',
  creditorsGroup: 'Sundry Creditors',
  units: [
    { name: 'KGS', decimals: 3, auto: true },
    { name: 'Nos', decimals: 0, erp: 'PCS' },
  ],
  backupWindows: [],
  sendSalesCancel: false,
  typeCheck: 'WARN',
};

describe('the names in Tally as a form', () => {
  it('sends the changed fields alone, a name trimmed, and the person’s units without those read from Tally', () => {
    const f = mappingForm(read);
    expect(mappingEdit(f, read)).toEqual({});
    f.voucherTypes.receipt = ' Receipts ';
    f.priceIndex = '2';
    f.units = [...f.units, { name: 'BOX', decimals: '0', erp: '' }];
    expect(mappingEdit(f, read)).toEqual({
      voucherTypes: { receipt: 'Receipts' },
      priceUdf: { tag: 'CUSTPRICE', index: 2 },
      units: [
        { name: 'Nos', decimals: 0, erp: 'PCS' },
        { name: 'BOX', decimals: 0, erp: null },
      ],
    });
  });

  it('says what is wrong in words', () => {
    const f = mappingForm(read);
    expect(mappingProblem(f)).toBeNull();
    expect(mappingProblem({ ...f, priceTag: 'CUST-PRICE' })).toBe('The price field’s tag takes letters, digits and underscores only, at most 60.');
    expect(mappingProblem({ ...f, units: [{ name: 'Nos', decimals: '5', erp: '' }] })).toBe('Nos: a unit has 0 to 4 decimals.');
  });
});

describe('the credit note without reference ledger (0.2.0 D2-52)', () => {
  it('may stay empty; a name given is sent, and an empty one never is', () => {
    const f = mappingForm(read);
    expect(mappingProblem({ ...f, ledgers: { ...f.ledgers, creditNoteWithoutRef: '' } })).toBeNull();
    expect(mappingEdit({ ...f, ledgers: { ...f.ledgers, creditNoteWithoutRef: '' } }, read)).toEqual({});
    expect(mappingEdit({ ...f, ledgers: { ...f.ledgers, creditNoteWithoutRef: ' Rebate Allowed ' } }, read)).toEqual({ ledgers: { creditNoteWithoutRef: 'Rebate Allowed' } });
    expect(mappingProblem({ ...f, ledgers: { ...f.ledgers, creditNoteWithoutRef: 'x'.repeat(101) } })).toMatch(/every ledger/);
    // A required ledger still needs its name
    expect(mappingProblem({ ...f, ledgers: { ...f.ledgers, sales: ' ' } })).toMatch(/every ledger/);
  });
});
