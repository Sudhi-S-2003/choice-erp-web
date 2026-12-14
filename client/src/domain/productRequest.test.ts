// The requester's correction checks what the service checks first, and sends a group by id or by name, never both.
import { describe, expect, it } from 'vitest';
import { requestBody, requestFormProblem, type RequestForm } from './productRequest';

const form: RequestForm = { name: 'Paneer Block 1kg', unitId: 'unit-kg', gstRate: '5', hsnCode: '0406', shortCode: '', groupId: 'g-dairy', newGroup: '', groupIsNew: false };

describe('requestFormProblem', () => {
  it('passes a complete form', () => {
    expect(requestFormProblem(form)).toBeNull();
  });
  it('names the first problem', () => {
    expect(requestFormProblem({ ...form, name: 'Pa' })).toMatch(/name/);
    expect(requestFormProblem({ ...form, unitId: '' })).toMatch(/unit/);
    expect(requestFormProblem({ ...form, gstRate: '' })).toMatch(/GST/);
    expect(requestFormProblem({ ...form, hsnCode: '04061' })).toMatch(/HSN/);
    expect(requestFormProblem({ ...form, groupIsNew: true, newGroup: ' ' })).toMatch(/group/);
    expect(requestFormProblem({ ...form, shortCode: 'PB' })).toMatch(/3 letters/);
  });
});

describe('requestBody', () => {
  it('sends a group by id, or a new one by name, and the code in capitals', () => {
    const prices = { purchaseRate: null, sellingPrice: 300, mrp: null };
    expect(requestBody({ ...form, shortCode: 'pnr' }, prices)).toEqual({ name: 'Paneer Block 1kg', unitId: 'unit-kg', gstRate: 5, hsnCode: '0406', shortCode: 'PNR', groupId: 'g-dairy', purchaseRate: null, sellingPrice: 300, mrp: null });
    const asNew = requestBody({ ...form, groupIsNew: true, newGroup: ' Frozen momos ' }, prices);
    expect(asNew).toMatchObject({ newGroup: 'Frozen momos' });
    expect(asNew).not.toHaveProperty('groupId');
  });
});
