// Every GST rate the business uses (the owner, 18 Nov 2026; 3% added 2 Dec 2026, D2-52): 0, 3, 5, 12, 18, 28 and 40%. The
// pickers offer each, a PO line and a bill line take each, and nothing else passes. The same list as the services' GST_RATES.
import { describe, expect, it } from 'vitest';
import { GST_RATES, poSchema, purchaseBillSchema } from './schemas';

const po = (gstRate: number) => ({ supplierId: 's1', godownId: 'g1', expectedDate: '2026-11-20', lines: [{ itemId: 'i1', qty: 2, rate: 10.1, gstRate }] });
const bill = (gstRate: number) => ({ supplierId: 's1', supplierBillNo: 'B-1', billDate: '2026-11-18', grnIds: ['g1'], lines: [{ poLineId: 'l1', qty: 2, rate: 10.1, gstRate }] });

describe('GST rates', () => {
  it('are 0, 3, 5, 12, 18, 28 and 40%', () => {
    expect([...GST_RATES]).toEqual([0, 3, 5, 12, 18, 28, 40]);
  });

  it.each([0, 3, 5, 12, 18, 28, 40])('%i%% passes on a PO line and a bill line', (rate) => {
    expect(poSchema.safeParse(po(rate)).success).toBe(true);
    expect(purchaseBillSchema.safeParse(bill(rate)).success).toBe(true);
  });

  it.each([7, 15, 50])('%i%% is refused, with the rates named', (rate) => {
    const result = purchaseBillSchema.safeParse(bill(rate));
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.error?.issues)).toContain('GST rate is 0, 3, 5, 12, 18, 28 or 40%');
    expect(poSchema.safeParse(po(rate)).success).toBe(false);
  });
});
