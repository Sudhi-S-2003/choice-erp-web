// Release 0.1.0, step 2 round 3b on the screens: the credit approval's dialog (its choices, the first focused, this bill only
// for a customer without a credit facility), Supervisor > Credit allowances (read for order:credit_allowance_view, change
// and revoke only with order:credit_override or `*`, the filters read from the address bar), what is left today shown only
// with an allowance, an order passed under one, the dashboard's figure, the menu and the desk gate. Rendered on the server
// (no DOM), with the signed-in person's permissions set here; the list's answer is put in the query cache, as the live read
// would leave it.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiAllowanceLeft, ApiCreditAllowance, CreditAllowanceView } from '../../api/creditAllowances';
import { allows, heldByName } from '../../auth/can';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { DESKS, desksFor } from '../../auth/desks';
import type { OrderAllowanceView } from '../../domain/views';
import { ROUTES } from '../../auth/routes.generated';
import { LIVE } from '../../hooks/useApi';
import { deskEntry, deskNav, NO_COUNTS, pageReads, type NavChecks } from '../../layouts/deskNav';
import { SEEDED_ROLE_PERMISSIONS } from '../../test/seededRoles.generated';
import { AllowanceLeftNote, OrderAllowanceNote } from '../billing/shared';
import { AllowancePassedBlock } from '../management/Dashboard';
import { ApproveCreditDialog } from './ApproveCreditDialog';
import CreditAllowances, { AllowanceRows } from './CreditAllowances';

// The person's book and permissions as the hooks read them. A server render reads a zustand store's initial state (signed
// out), so the session is answered here instead
const session = vi.hoisted(() => ({ state: { me: null, activeCompany: 'CTL' as string | null, permissions: new Set<string>() as ReadonlySet<string> } }));
vi.mock('../../auth/session', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../auth/session')>();
  // `subscribe`: the phone outbox (store/outbox.ts, reached through the shared components) listens for a book change
  const useSession = Object.assign(<T,>(select: (s: typeof session.state) => T) => select(session.state), { getState: () => session.state, subscribe: () => () => undefined });
  return { ...real, useSession };
});
// Layout effects warn on a server render, as in components/Pagination.test.tsx
const realError = console.error;
const quiet = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
  if (!String(args[0]).includes('useLayoutEffect does nothing on the server')) realError(...args);
});
afterAll(() => quiet.mockRestore());

const holding = (...permissions: string[]) => {
  session.state = { ...session.state, permissions: new Set(permissions) };
};

let qc: QueryClient;
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
const render = (el: ReactNode, url = '/admin/credit-allowances') =>
  renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>{el}</MemoryRouter>
    </QueryClientProvider>,
  );

const ALLOWANCE: ApiCreditAllowance = {
  id: 'alw-1',
  companyId: 'CTL',
  customerId: 'cust-002',
  customerName: 'ABC Food Services',
  kind: 'STANDING',
  label: '₹3,000.00 a day until 30 Nov 2026',
  amountPerDay: 3000,
  startDate: '2026-11-22',
  endDate: '2026-11-30',
  status: 'ACTIVE',
  usedToday: 1200,
  leftToday: 1800,
  sourceOrderId: 'ord-1',
  sourceOrderNo: 'ORD-2026-0042',
  grantedBy: 'usr-ravi',
  reason: 'Pays every Friday',
  changedBy: null,
  changedAt: null,
  changeReason: null,
  revokedBy: null,
  revokedAt: null,
  revokeReason: null,
  endedAt: null,
  replacedById: null,
  createdAt: '2026-11-22T05:00:00.000Z',
};
const REVOKED: ApiCreditAllowance = { ...ALLOWANCE, id: 'alw-0', status: 'REVOKED', leftToday: 0, usedToday: 0, revokedBy: 'usr-ravi', revokedAt: '2026-11-21T09:00:00.000Z', revokeReason: 'cheque bounced' };
/** Rows as the list sends them: the service names the people (null where the staff directory has none). */
const row = (a: ApiCreditAllowance, names: Partial<Pick<CreditAllowanceView, 'grantedByName' | 'changedByName' | 'revokedByName'>> = {}): CreditAllowanceView => ({ ...a, grantedByName: 'Ravi K (Supervisor)', changedByName: null, revokedByName: null, ...names });
const views: CreditAllowanceView[] = [row(ALLOWANCE), row(REVOKED, { revokedByName: 'Ravi K (Supervisor)' })];

// ---------------------------------------------------------------- the approve dialog

describe('the credit approval’s dialog', () => {
  const dialog = (creditFacility: boolean) => (
    <ApproveCreditDialog
      orderId="ord-7"
      orderNo="ORD-2026-0050"
      customerId="cust-002"
      customerName="ABC Food Services"
      orderAmount={8400}
      creditFacility={creditFacility}
      note="Long-standing account"
      onClose={() => undefined}
      onApproved={() => undefined}
    />
  );

  it('offers the three choices as one group of radio buttons, the first chosen and focused (arrows move between them)', () => {
    holding('order:credit_override');
    const html = render(dialog(true));
    const radios = html.match(/<input[^>]*type="radio"[^>]*>/g) ?? [];
    expect(radios).toHaveLength(3);
    // One name: the browser's arrows move between them
    expect(new Set(radios.map((r) => r.match(/name="([^"]+)"/)?.[1])).size).toBe(1);
    expect(radios.map((r) => r.match(/value="([^"]+)"/)?.[1])).toEqual(['BILL_ONLY', 'TODAY', 'STANDING']);
    expect(radios[0]).toContain('checked=""');
    expect(radios[0]).toContain('data-autofocus=""');
    expect(radios[1]).not.toContain('data-autofocus');
    for (const words of ['Approve this bill only', 'Allow for today', 'Standing allowance', 'Approve credit for ORD-2026-0050', '₹8,400.00', 'Long-standing account']) expect(html).toContain(words);
    // The amount and the last day show under the choice once it is chosen; this bill only has none
    expect(html).not.toContain('Amount a day');
  });

  it('offers a customer without a credit facility this bill only, and says why', () => {
    holding('*');
    const html = render(dialog(false));
    expect(html.match(/type="radio"/g)).toHaveLength(1);
    expect(html).not.toContain('Allow for today');
    expect(html).toContain('ABC Food Services has no credit facility (credit limit ₹0.00), so no allowance can be given: this bill only.');
  });
});

// ---------------------------------------------------------------- Supervisor > Credit allowances

/** The rows' Change and Revoke buttons (each names its customer for screen readers). */
const buttons = (html: string, label: 'Change' | 'Revoke') => (html.match(new RegExp(`${label}<span class="sr-only"> ABC Food Services’s allowance</span>`, 'g')) ?? []).length;

describe('the allowances’ rows by permission', () => {
  const rows = () => render(<AllowanceRows rows={views} onChange={() => undefined} onRevoke={() => undefined} />);

  it('the MD’s order:credit_allowance_view reads every column and changes nothing', () => {
    holding('order:credit_allowance_view');
    const html = rows();
    expect(buttons(html, 'Change')).toBe(0);
    expect(buttons(html, 'Revoke')).toBe(0);
    expect(html).not.toContain('Change or revoke');
    for (const words of ['ABC Food Services', 'ORD-2026-0042', 'Standing', '₹3,000.00', '₹1,800.00', '₹1,200.00 used', '30 Nov 2026', 'Pays every Friday', 'Active', 'Revoked', 'cheque bounced']) expect(html).toContain(words);
  });

  it('names who gave and revoked from the row (the service’s names), and leaves a name out where it has none', () => {
    holding('order:credit_allowance_view');
    const html = rows();
    expect(html).toContain('Ravi K');
    expect(html).toContain('Revoked by Ravi K');
    const unnamed = render(<AllowanceRows rows={[row(REVOKED, { grantedByName: null })]} onChange={() => undefined} onRevoke={() => undefined} />);
    expect(unnamed).not.toContain('Ravi K');
    expect(unnamed).toContain('Revoked, ');
    expect(unnamed).not.toContain('usr-ravi');
  });

  it('order:credit_override changes and revokes an active allowance only', () => {
    holding('order:credit_override');
    const html = rows();
    expect(buttons(html, 'Change')).toBe(1);
    expect(buttons(html, 'Revoke')).toBe(1);
    expect(html).toContain('Change or revoke');
  });

  it('the supervisor’s * passes', () => {
    holding('*');
    expect(buttons(rows(), 'Revoke')).toBe(1);
  });

  it('the rules come from the routes: reading takes either permission, changing and revoking order:credit_override', () => {
    expect([...DESK_ACCESS.creditAllowancesView].sort()).toEqual(['order:credit_allowance_view', 'order:credit_override']);
    expect(DESK_ACCESS.creditAllowanceManage).toEqual(['order:credit_override']);
  });
});

describe('the page reads its filters from the address bar', () => {
  const pageKey = (customer: string, status: string, kind = '', from = '', to = '') => [LIVE, 'CTL', 'credit-allowances', customer, status, kind, from, to, 1, 25];
  const page = (items: CreditAllowanceView[]) => ({ items, pagination: { totalItems: items.length, totalPages: 1, currentPage: 1, limit: 25, hasNextPage: false, hasPrevPage: false }, nextCursor: null });

  it('one customer and one status from ?customer=&status=, asked of the server as they are', () => {
    holding('order:credit_allowance_view');
    qc.setQueryData(pageKey('cust-002', 'REVOKED'), page([views[1]]));
    const html = render(<CreditAllowances />, '/admin/credit-allowances?customer=cust-002&status=REVOKED');
    expect(html).toContain('cheque bounced');
    // The status chip in force, the customer on its field, and a way to clear them
    expect(html).toMatch(/aria-pressed="true"[^>]*>Revoked</);
    expect(html).toMatch(/aria-pressed="false"[^>]*>All</);
    expect(html).toContain('ABC Food Services');
    expect(html).toContain('Clear filters');
    // 29 Nov 2026: the customer is one of the bar's filters (a picker of its own leading the strip before), so it shows as a pill
    expect(html).toContain('aria-label="Remove Customer: ABC Food Services"');
    expect(html).not.toContain('id="allowance-customer"');
    // Read only for the MD
    expect(html).toContain('Read only: the supervisor changes and revokes allowances.');
    expect(html).not.toContain('Credit approvals');
  });

  it('an address without filters asks for every allowance; an unknown status is not sent', () => {
    holding('*');
    qc.setQueryData(pageKey('', ''), page([views[0]]));
    const html = render(<CreditAllowances />, '/admin/credit-allowances?status=PAUSED');
    expect(html).toContain('Pays every Friday');
    expect(html).toMatch(/aria-pressed="true"[^>]*>All</);
    expect(html).not.toContain('Clear filters');
    expect(buttons(html, 'Change')).toBe(1);
    expect(html).toContain('Credit approvals');
  });

  it('the kind and the days it was given on from ?kind=&from=&to=, on their dropdown and date field', () => {
    holding('order:credit_allowance_view');
    qc.setQueryData(pageKey('', '', 'STANDING', '2026-11-01', '2026-11-22'), page([views[0]]));
    const html = render(<CreditAllowances />, '/admin/credit-allowances?kind=STANDING&from=2026-11-01&to=2026-11-22');
    expect(html).toContain('Pays every Friday');
    // 29 Nov 2026: the kind is one dropdown in the shared filter bar (two values), shown as a pill when chosen; the status
    // stays the chips
    expect(html).toContain('aria-label="Remove Kind: Standing"');
    expect(html).not.toMatch(/aria-pressed="(true|false)"[^>]*>Standing</);
    expect(html).toMatch(/aria-pressed="true"[^>]*>All</);
    // One range field (26 Nov 2026) for the two days
    expect(html).toContain('1 Nov – 22 Nov 2026');
    expect(html).toContain('Clear filters');
  });

  it('a last day before the first is not sent: the first stays, the list asks without the last', () => {
    holding('*');
    qc.setQueryData(pageKey('', '', '', '2026-11-20', ''), page([views[0]]));
    const html = render(<CreditAllowances />, '/admin/credit-allowances?from=2026-11-20&to=2026-11-10&kind=WEEKLY');
    expect(html).toContain('Pays every Friday');
    expect(html).toContain('20 Nov 2026');
    expect(html).not.toContain('10 Nov 2026');
  });

  it('says so when nothing matches, with the way back to every allowance', () => {
    holding('*');
    qc.setQueryData(pageKey('', 'ENDED'), page([]));
    const html = render(<CreditAllowances />, '/admin/credit-allowances?status=ENDED');
    expect(html).toContain('No allowances match these filters');
    expect(html).toContain('Clear filters');
  });
});

// ---------------------------------------------------------------- what is left today

describe('what is left today, on order entry and the order', () => {
  const left = (allowance: ApiCreditAllowance | null): ApiAllowanceLeft => ({ customerId: 'cust-002', creditFacility: true, leftToday: allowance?.leftToday ?? 0, allowance });

  it('shows nothing without an allowance, or before the answer comes', () => {
    expect(renderToStaticMarkup(<AllowanceLeftNote left={undefined} />)).toBe('');
    expect(renderToStaticMarkup(<AllowanceLeftNote left={left(null)} />)).toBe('');
    expect(renderToStaticMarkup(<AllowanceLeftNote left={{ customerId: 'cust-009', creditFacility: false, leftToday: 0, allowance: null }} />)).toBe('');
  });

  it('shows what is left today, the allowance and what it used, when there is one', () => {
    const html = renderToStaticMarkup(<AllowanceLeftNote left={left(ALLOWANCE)} />);
    expect(html).toContain('Supervisor’s allowance');
    expect(html).toContain('₹1,800.00');
    expect(html).toContain('left today');
    expect(html).toContain('₹3,000.00 a day until 30 Nov 2026');
    expect(html).toContain('₹1,200.00 used today');
  });

  it('says when nothing is left today', () => {
    const html = renderToStaticMarkup(<AllowanceLeftNote left={left({ ...ALLOWANCE, leftToday: 0, usedToday: 3000 })} />);
    expect(html).toContain('Nothing left today');
  });
});

describe('“Passed under the supervisor’s allowance” on the order (S2-CREDIT.md 3.8)', () => {
  const passed = (allowance: OrderAllowanceView['allowance'], coveredUpTo = 2625): OrderAllowanceView => ({ allowanceId: 'alw-1', coveredUpTo, allowance });
  const running = { kind: 'STANDING' as const, label: '₹3,000.00 a day until 30 Nov 2026', status: 'ACTIVE' as const, counted: 2625, leftToday: 375 };

  it('says nothing for an order that did not pass under one', () => {
    expect(renderToStaticMarkup(<OrderAllowanceNote passed={null} />)).toBe('');
    expect(renderToStaticMarkup(<OrderAllowanceNote passed={undefined} />)).toBe('');
  });

  it('one plain line with the amount it counted, the allowance and what it has left today', () => {
    const html = renderToStaticMarkup(<OrderAllowanceNote passed={passed(running)} />);
    expect(html).toContain('Passed under the supervisor’s allowance');
    expect(html).toContain('₹2,625.00 of this bill’s credit counted against it.');
    expect(html).toContain('₹3,000.00 a day until 30 Nov 2026, running today, ₹375.00 left today.');
    expect(html).not.toContain('covered up to');
  });

  it('the credit covered when it reaches further than this use (an edit that raised an approved bill), and an allowance no longer running', () => {
    const html = renderToStaticMarkup(<OrderAllowanceNote passed={passed({ ...running, counted: 625, status: 'REVOKED' }, 2625)} />);
    expect(html).toContain('₹625.00 of this bill’s credit counted against it (credit covered up to ₹2,625.00).');
    expect(html).toContain('revoked.');
    expect(html).not.toContain('left today');
  });

  it('a use given back the same day, and an allowance the service could not read', () => {
    expect(renderToStaticMarkup(<OrderAllowanceNote passed={passed({ ...running, counted: 0 })} />)).toContain('what it counted was given back');
    expect(renderToStaticMarkup(<OrderAllowanceNote passed={passed(null, 1200)} />)).toContain(': credit covered up to ₹1,200.00.');
  });
});

// ---------------------------------------------------------------- the dashboard

describe('the dashboard’s figure', () => {
  it('shows the bills passed under an allowance, and the credit they took, with the list for those who may read it', () => {
    const html = renderToStaticMarkup(<AllowancePassedBlock figure={{ count: 3, value: 12500 }} onOpen={() => undefined} />);
    expect(html).toContain('Bills passed under an allowance');
    expect(html).toContain('>3<');
    expect(html).toContain('₹12,500.00 of credit passed without a new approval');
    expect(html).toContain('List');
    expect(renderToStaticMarkup(<AllowancePassedBlock figure={{ count: 0, value: 0 }} />)).not.toContain('List');
  });
});

// ---------------------------------------------------------------- the menu

describe('Supervisor > Credit allowances in the menu', () => {
  const checksFor = (held: ReadonlySet<string>): NavChecks => ({
    allows: (rule) => allows(held, rule),
    byName: (rule) => rule.some((p) => heldByName(held, p)),
    reads: (route) => allows(held, ROUTES[route].anyOf),
  });
  const links = (held: ReadonlySet<string>) => deskNav('admin', checksFor(held), NO_COUNTS).flatMap((g) => g.items.map((i) => i.to));
  const role = (code: keyof typeof SEEDED_ROLE_PERMISSIONS) => new Set<string>(SEEDED_ROLE_PERMISSIONS[code]);

  it('is offered to the supervisor and the MD, not to billing', () => {
    expect(links(role('ADMIN'))).toContain('/admin/credit-allowances');
    expect(links(role('MANAGEMENT'))).toContain('/admin/credit-allowances');
    expect(links(role('BILLING'))).not.toContain('/admin/credit-allowances');
    expect(pageReads('/admin/credit-allowances')).toEqual(['GET /orders/credit-allowances']);
  });

  it('the supervisor desk’s gate takes GET /orders/credit-allowances too, built from the routes', () => {
    expect([...DESK_ACCESS.supervisorDesk].sort()).toEqual(
      // 0.1.0 step 3 also opens the desk on GET /inventory/jobs (Supervisor > Jobs; step3Screens.test.tsx tests that gate); web 0.1.0 on
      // GET /blogs/manage (Help > Manage guides, for a role given only the guides); 16 Dec 2026 on GET /tally/console (the Accountant)
      [...new Set([...ROUTES['GET /orders/credit-overrides'].anyOf, ...ROUTES['GET /analytics/dashboard'].anyOf, ...ROUTES['GET /orders/credit-allowances'].anyOf, ...ROUTES['GET /inventory/jobs'].anyOf, ...ROUTES['GET /blogs/manage'].anyOf, ...ROUTES['GET /tally/console'].anyOf])].sort(),
    );
    expect(DESK_ACCESS.supervisorDesk).toContain('order:credit_allowance_view');
  });

  it('a custom role holding only order:credit_allowance_view reaches the desk and opens on Credit allowances, read only', () => {
    const held = new Set<string>(['order:credit_allowance_view']);
    expect(desksFor(held).map((d) => d.key)).toEqual(['admin']);
    // and the person's own pages and the Blog, on every menu for everyone signed in
    expect(links(held)).toEqual(['/admin/credit-allowances', '/', '/notifications', '/account', '/help/shortcuts', '/blogs']);
    expect(deskEntry(DESKS.find((d) => d.key === 'admin')!, checksFor(held))).toBe('/admin/credit-allowances');
    // Not the credit approvals' own work: the desk is not their home
    expect(allows(held, ROUTES['GET /orders/credit-overrides'].anyOf)).toBe(false);
  });
});
