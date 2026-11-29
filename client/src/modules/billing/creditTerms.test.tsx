// Release 0.1.0 on the billing screens: the credit terms block only for someone allowed to manage credit terms, the customer
// forms sending no credit fields without that permission, and the Inactive mark on Customers & dues. Rendered on the server
// (no DOM), with the signed-in person's permissions set here.
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { ReceivableRowView } from '../../api/billingViews';
import type { CustomerView } from '../../domain/views';
import { CreditTermsBlock } from './CreditTerms';
import { customerEditBody, customerFormValues, newCustomerBody } from './CustomerMaster';
import { CustomerCell } from './Customers';

// The person's permissions as the hooks read them. A server render reads a zustand store's initial state (signed out), so the
// session is answered here instead
const session = vi.hoisted(() => ({ state: { me: null, permissions: new Set<string>() as ReadonlySet<string> } }));
vi.mock('../../auth/session', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../auth/session')>();
  const useSession = Object.assign(<T,>(select: (s: typeof session.state) => T) => select(session.state), { getState: () => session.state });
  return { ...real, useSession };
});
// The router's layout effects warn on a server render, as in components/Pagination.test.tsx
const realError = console.error;
const quiet = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
  if (!String(args[0]).includes('useLayoutEffect does nothing on the server')) realError(...args);
});
afterAll(() => quiet.mockRestore());

const holding = (...permissions: string[]) => {
  session.state = { ...session.state, permissions: new Set(permissions) };
};

const customer: CustomerView = {
  id: 'cust-002',
  code: 'CUST-002',
  name: 'ABC Food Services',
  customerType: 'HORECA',
  gstin: null,
  address: 'MG Road',
  area: 'Pattom',
  pincode: '695004',
  distanceKm: 4,
  phone: '0471 2555555',
  stateCode: '32',
  creditLimit: 50000,
  currentOutstanding: 12000,
  creditDays: 30,
  creditCycle: { kind: 'MONTHLY', payDay: 5 },
  active: true,
  priceLevelId: null, priceLevelCode: null,
  email: null,
  sisterCompany: null,
  channel: 'INSTITUTIONAL',
  seriesPrefix: 'CW',
  owner: null,
  availableCredit: 38000,
  isOverdue: false,
  standing: { stage: 'GOOD', reasons: [], applies: true, limit: 50000, outstanding: 12000, overdueAmount: 0, oldestOverdueDays: 0, available: 38000, orderAmount: 0, projected: 12000, availableAfter: 38000, utilisationPct: 24, bills: [] },
};

describe('the credit terms block on the customer page', () => {
  it('is not there for someone who may not manage credit terms, customer:manage included', () => {
    holding('customer:read', 'customer:manage', 'customer:ledger_view');
    expect(renderToStaticMarkup(<CreditTermsBlock customer={customer} />)).toBe('');
  });

  it('shows the terms in words, the limit and the credit days, with Change terms, to someone who may', () => {
    holding('customer:credit_terms_manage');
    const html = renderToStaticMarkup(<CreditTermsBlock customer={customer} />);
    expect(html).toContain('Credit terms');
    expect(html).toContain('Monthly, due 5th');
    expect(html).toContain('₹50,000.00');
    expect(html).toContain('30 days');
    expect(html).toContain('Not used while the bills follow the cycle');
    expect(html).toContain('Change terms');
  });

  it('the supervisor’s * passes; the sister company’s ledger shows its terms with no change offered', () => {
    holding('*');
    expect(renderToStaticMarkup(<CreditTermsBlock customer={customer} />)).toContain('Change terms');
    const sister = renderToStaticMarkup(<CreditTermsBlock customer={{ ...customer, sisterCompany: 'FS', creditCycle: null, creditLimit: 0 }} />);
    expect(sister).toContain('Cash only');
    expect(sister).toContain('own ledger keeps its own credit terms');
    expect(sister).not.toContain('Change terms');
  });
});

describe('the customer forms and the credit fields', () => {
  const values = { ...customerFormValues(customer), code: 'NEW-01', limit: '75000', days: '21' };

  it('without the permission, an edit sends no credit field and a new customer is a cash customer (none sent)', () => {
    const edit = customerEditBody(values, false);
    expect(edit).not.toHaveProperty('creditLimit');
    expect(edit).not.toHaveProperty('creditDays');
    expect(edit).toMatchObject({ name: 'ABC Food Services' });
    const added = newCustomerBody(values, false);
    expect(added).not.toHaveProperty('creditLimit');
    expect(added).not.toHaveProperty('creditDays');
    expect(added).toMatchObject({ code: 'NEW-01', name: 'ABC Food Services' });
    // Empty optional fields are left out of a new customer, as before
    expect(added).not.toHaveProperty('gstin');
    expect(added).not.toHaveProperty('email');
  });

  it('with the permission, both forms send the credit limit and days typed', () => {
    expect(customerEditBody(values, true)).toMatchObject({ creditLimit: 75000, creditDays: 21 });
    expect(newCustomerBody(values, true)).toMatchObject({ code: 'NEW-01', creditLimit: 75000, creditDays: 21 });
    // An edit still clears with null
    expect(customerEditBody(values, true)).toMatchObject({ gstin: null, email: null });
  });
});

describe('Customers & dues: the inactive mark', () => {
  const row = (patch: Partial<ReceivableRowView>): ReceivableRowView => ({ customer, active: true, buckets: [], overdueAmount: 0, openBills: 1, lastReceiptAt: null, ...patch });
  const cell = (r: ReceivableRowView) =>
    renderToStaticMarkup(
      <MemoryRouter>
        <CustomerCell row={r} />
      </MemoryRouter>,
    );

  it('marks a deactivated customer still owing money as Inactive, and says why it is listed', () => {
    const html = cell(row({ active: false, customer: { ...customer, active: false } }));
    expect(html).toContain('Inactive');
    expect(html).toContain('Deactivated: no new orders; listed while it still owes money.');
  });

  it('shows the terms in words, and no mark for an active customer', () => {
    const html = cell(row({}));
    expect(html).toContain('Monthly, due 5th');
    expect(html).not.toContain('Inactive');
    expect(cell(row({ customer: { ...customer, creditCycle: null, creditDays: 1 } }))).toContain('1 day');
  });

  it('one that owes nothing (with Show inactive) is marked without the money note', () => {
    const html = cell(row({ active: false, customer: { ...customer, active: false, currentOutstanding: 0 } }));
    expect(html).toContain('Inactive');
    expect(html).toContain('Deactivated: no new orders.');
  });
});
