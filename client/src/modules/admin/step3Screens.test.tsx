// Release 0.1.0, step 3 web round (builder W2) on the screens, rendered on the server (no DOM) with the signed-in person's
// permissions set here and the answers put in the query cache as the live reads would leave them:
// - Supervisor > Rate changes: purchase-cost rates hidden without pricing:cost_view, margins with it, Mark seen only with
//   pricing:rate_changes_ack;
// - Supervisor > Jobs: notification's rows shown as nothing (never 0), Resume only for the permission of the park's own route;
// - the dashboard's "Push these": the value only when the answer carries it, the link only for someone with a near-expiry list;
// - Possible claims: kind LOSS never offered with tagged between, the loss columns only as the service sends them;
// - the menus: Rate changes (with its unseen badge) and Jobs by permission, the godown alerts' page check reading near expiry.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { toJobsView, type RateChangeRowView } from '../../api/adminViews';
import type { ApiClaimsPage } from '../../api/analyticsClaims';
import type { PushTheseView } from '../../api/analyticsViews';
import { allows, heldByName } from '../../auth/can';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { DESKS, desksFor } from '../../auth/desks';
import { nearExpiryTarget } from '../../desks/nearExpiryRoute';
import { ROUTES } from '../../auth/routes.generated';
import { LIVE } from '../../hooks/useApi';
import { deskEntry, deskNav, NO_COUNTS, pageReads, type NavChecks } from '../../layouts/deskNav';
import { SEEDED_ROLE_PERMISSIONS } from '../../test/seededRoles.generated';
import ClaimsReport, { claimsKindHint } from '../management/ClaimsReport';
import { PushTheseCard } from '../management/Dashboard';
import { ServiceJobsBody } from './Jobs';
import { RateChangeRows } from './RateChanges';

const session = vi.hoisted(() => ({ state: { me: null, activeCompany: 'CTL' as string | null, permissions: new Set<string>() as ReadonlySet<string> } }));
vi.mock('../../auth/session', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../auth/session')>();
  const useSession = Object.assign(<T,>(select: (s: typeof session.state) => T) => select(session.state), { getState: () => session.state, subscribe: () => () => undefined });
  return { ...real, useSession };
});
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
const render = (el: ReactNode, url = '/') =>
  renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>{el}</MemoryRouter>
    </QueryClientProvider>,
  );
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

const ROW: RateChangeRowView = {
  id: 'rc-1',
  kind: 'LIST',
  kindRaw: 'LIST',
  itemId: 'i-1',
  itemName: 'Milk 1 L',
  priceLevel: 'Retail',
  customerId: null,
  customerName: null,
  oldRate: 50,
  newRate: 56,
  ratesHidden: false,
  pct: 12,
  reason: 'Supplier rise',
  effectiveFrom: '2026-11-23',
  documentRef: null,
  big: true,
  at: '2026-11-23T05:30:00.000Z',
  byName: 'Ravi Kumar',
  seenAt: null,
  seenByName: null,
  margins: null,
};

describe('Supervisor > Rate changes', () => {
  it('a purchase cost read without pricing:cost_view says its rates are hidden; with it, the margins follow', () => {
    holding('pricing:rate_changes_view');
    const hidden = text(render(<RateChangeRows rows={[{ ...ROW, kind: 'PURCHASE_COST', kindRaw: 'PURCHASE_COST', oldRate: null, newRate: null, ratesHidden: true }]} mayAck={false} onMark={() => undefined} />));
    expect(hidden).toContain('Rates hidden');
    expect(hidden).not.toContain('₹');
    const shown = text(
      render(<RateChangeRows rows={[{ ...ROW, kind: 'PURCHASE_COST', kindRaw: 'PURCHASE_COST', oldRate: 40, newRate: 44, margins: [{ level: 'Retail', price: 60, marginPct: 26.67 }] }]} mayAck={false} onMark={() => undefined} />),
    );
    expect(shown).toContain('₹44.00');
    expect(shown).toContain('26.67% margin');
    expect(shown).not.toContain('Rates hidden');
  });

  it('offers Mark seen on an unseen row only to someone who may mark (pricing:rate_changes_ack)', () => {
    holding('pricing:rate_changes_view', 'pricing:rate_changes_ack');
    expect(text(render(<RateChangeRows rows={[ROW]} mayAck onMark={() => undefined} />))).toContain('Mark seen');
    expect(text(render(<RateChangeRows rows={[ROW]} mayAck={false} onMark={() => undefined} />))).toContain('Not seen yet');
    expect(text(render(<RateChangeRows rows={[{ ...ROW, seenAt: '2026-11-23T06:00:00.000Z' }]} mayAck onMark={() => undefined} />))).not.toContain('Mark seen');
    // Who made each change, and who saw it
    const seen = text(render(<RateChangeRows rows={[{ ...ROW, seenAt: '2026-11-23T06:00:00.000Z', seenByName: 'Meera' }]} mayAck onMark={() => undefined} />));
    expect(seen).toContain('by Ravi Kumar');
    expect(seen).toContain('Seen by Meera');
  });
});

describe('Supervisor > Jobs', () => {
  const notification = toJobsView('notification-email-service', {
    jobs: [
      {
        job: 'notification_fanout',
        runs: [
          {
            id: 'notification_fanout',
            job: 'notification_fanout',
            runKey: 'queue',
            status: 'RUNNING',
            startedAt: null,
            finishedAt: null,
            rows: null,
            cursors: [],
            chunks: { PENDING: 0, IN_PROGRESS: 0 },
            lagSeconds: 0,
            parked: [{ kind: 'cursor', key: 'ntf-1', companyId: 'CTL', attempts: 5, lastErrorCode: 'SMTP_DOWN', parkedAt: '2026-11-23T04:00:00.000Z', alertedAt: null, resume: 'POST /notifications/ntf-1/resume' }],
          },
        ],
      },
    ],
  });
  const inventory = toJobsView('inventory-godown-service', {
    jobs: [
      {
        job: 'expiry-reminders',
        runs: [
          {
            id: 'run-1',
            job: 'expiry-reminders',
            runKey: '2026-11-23',
            status: 'RUNNING',
            startedAt: '2026-11-23T02:45:00.000Z',
            finishedAt: null,
            rows: 0,
            cursors: [{ partition: 0, rows: 0, done: false, attempts: 5, lastErrorCode: 'P2034', parkedAt: '2026-11-23T03:00:00.000Z', alertedAt: '2026-11-23T03:00:01.000Z', lagSeconds: 2000 }],
            chunks: {},
            parked: [{ kind: 'cursor', key: 0, attempts: 5, lastErrorCode: 'P2034', parkedAt: '2026-11-23T03:00:00.000Z', alertedAt: '2026-11-23T03:00:01.000Z' }],
          },
        ],
      },
    ],
  });

  it('shows notification\'s rows as nothing (it keeps no total), never 0; a counted 0 is shown', () => {
    holding('admin:settings:view');
    const html = render(<ServiceJobsBody view={notification} />);
    const cells = [...html.matchAll(/<td[^>]*>(.*?)<\/td>/g)].map((m) => m[1]);
    // Run, status, started, rows: the rows cell is empty
    expect(cells[3]).toBe('');
    const inv = render(<ServiceJobsBody view={inventory} />);
    expect([...inv.matchAll(/<td[^>]*>(.*?)<\/td>/g)].map((m) => m[1])[3]).toBe('0');
    expect(text(inv)).toContain('33 min');
  });

  it('Resume shows only for the permission of the park\'s own route', () => {
    holding('admin:settings:view');
    expect(text(render(<ServiceJobsBody view={inventory} />))).not.toContain('Resume');
    holding('admin:settings:manage');
    expect(text(render(<ServiceJobsBody view={inventory} />))).toContain('Resume');
    // A parked broadcast resumes with notification:broadcast, not with the settings permission
    expect(text(render(<ServiceJobsBody view={notification} />))).not.toContain('Resume');
    holding('admin:settings:view', 'notification:broadcast');
    expect(text(render(<ServiceJobsBody view={notification} />))).toContain('Resume');
  });
});

describe('the dashboard\'s "Push these"', () => {
  const push: PushTheseView = {
    nearExpiryDays: 30,
    total: 12,
    more: 11,
    value: null,
    rows: [{ batchId: 'b-1', itemId: 'i-1', sku: 'MLK1', itemName: 'Milk 1 L', godownId: 'g-1', godownName: 'Main', batchNumber: 'B-1', lot: 2, expiryDate: '2026-11-30', daysLeft: 7, qtyFree: 20, uom: 'PCS', precision: 0, costRate: null, value: null }],
  };

  it('shows the first rows and the total; the value only when the answer carries it', () => {
    holding(...SEEDED_ROLE_PERMISSIONS.MANAGEMENT);
    const plain = text(render(<PushTheseCard push={push} />));
    expect(plain).toContain('12 batches within 30 days');
    expect(plain).toContain('B-1 (lot 2)');
    expect(plain).toContain('11 more batches');
    expect(plain).not.toContain('at batch cost');
    const costed = text(render(<PushTheseCard push={{ ...push, value: 2480, rows: [{ ...push.rows[0], costRate: 124, value: 2480 }] }} />));
    expect(costed).toContain('₹2,480.00');
    expect(costed).toContain('at batch cost');
  });

  it('links to the near-expiry list only for someone with one (the neutral link resolves per person)', () => {
    holding(...SEEDED_ROLE_PERMISSIONS.MANAGEMENT);
    expect(text(render(<PushTheseCard push={push} />))).toContain('Near-expiry list');
    holding('reports:executive_dashboard');
    expect(text(render(<PushTheseCard push={push} />))).not.toContain('Near-expiry list');
  });
});

describe('Possible claims', () => {
  const page = (withMargin: boolean, f: { tagged?: boolean } = {}): ApiClaimsPage => ({
    id: 'CLAIMS',
    title: 'Possible claims',
    description: 'd',
    from: f.tagged ? null : '2026-11-01',
    to: f.tagged ? null : '2026-11-23',
    taggedFrom: f.tagged ? '2026-11-01' : null,
    taggedTo: f.tagged ? '2026-11-23' : null,
    asOf: '2026-11-23T05:00:00.000Z',
    columns: [
      { key: 'date', label: 'Invoice date', kind: 'date' },
      { key: 'kind', label: 'Kind' },
      { key: 'item', label: 'Item' },
      { key: 'value', label: 'Net selling value', kind: 'money', total: true },
      ...(withMargin
        ? [
            { key: 'cost', label: 'Cost (frozen at billing)', kind: 'money' as const, total: true },
            { key: 'loss', label: 'Loss', kind: 'money' as const, total: true },
          ]
        : []),
      { key: 'expected', label: 'Expected claim', kind: 'money', total: true },
      { key: 'note', label: 'Note', csvOnly: true },
    ],
    items: [
      { id: 'L:line-1', kindCode: 'LOSS', kind: 'Loss line', date: '2026-11-20', invoiceNo: 'INV-1', orderId: 'ord-1', item: 'Milk 1 L', value: 900, ...(withMargin ? { cost: 1000, loss: 100 } : {}), expected: null },
    ],
    pagination: { limit: 50, totalItems: 1 },
    nextCursor: null,
    totals: { value: 900, ...(withMargin ? { cost: 1000, loss: 100 } : {}), expected: 0 },
    summary: [{ label: 'Loss lines', value: 1, kind: 'int' }],
    notes: withMargin ? [] : ['Costs and loss amounts show only to those who may see cost.'],
  });
  const keyOf = (f: { kind?: string; taggedFrom?: string; taggedTo?: string } = {}) => [LIVE, 'CTL', 'claims', f.kind ?? '', '', '', '', '', f.taggedFrom ?? '', f.taggedTo ?? '', '', 50];

  it('shows loss amounts only as the service sends them (pricing:cost_view or reports:margin_view decides there)', () => {
    holding('reports:claims_view');
    qc.setQueryData(keyOf(), page(false));
    const without = text(render(<ClaimsReport />, '/reports?report=CLAIMS'));
    expect(without).not.toContain('Cost (frozen at billing)');
    expect(without).toContain('Costs and loss amounts show only');
    holding('reports:claims_view', 'reports:margin_view');
    qc.setQueryData(keyOf(), page(true));
    const withCost = text(render(<ClaimsReport />, '/reports?report=CLAIMS'));
    expect(withCost).toContain('Cost (frozen at billing)');
    expect(withCost).toContain('₹100.00');
  });

  it('keeps kind LOSS and tagged between both offered, and says that choosing one takes the other off', () => {
    holding('reports:claims_view');
    qc.setQueryData(keyOf({ taggedFrom: '2026-11-01', taggedTo: '2026-11-23' }), page(false, { tagged: true }));
    const tagged = render(<ClaimsReport />, '/reports?report=CLAIMS&taggedFrom=2026-11-01&taggedTo=2026-11-23');
    // 29 Nov 2026: the Loss chip no longer vanishes without a word while tagged between is set
    expect(tagged).toMatch(/aria-pressed="false"[^>]*>Loss lines</);
    expect(tagged).toMatch(/aria-pressed="true"[^>]*>Both</);
    expect(text(tagged)).toContain('Choosing Loss lines takes Tagged between off');
    qc.setQueryData(keyOf({ kind: 'LOSS' }), page(false));
    const loss = render(<ClaimsReport />, '/reports?report=CLAIMS&kind=LOSS');
    expect(loss).toMatch(/aria-pressed="true"[^>]*>Loss lines</);
    expect(text(loss)).toContain('Tagged between is for tagged sales: setting it shows the tagged sales instead');
    // One filter strip: the CSV on its right, the dates in it (no card of its own)
    expect(text(loss)).toContain('Download CSV');
    expect(loss).not.toContain('aria-label="Possible claims filters"');
  });

  it('has the supplier and the brand as filters of the bar; the brand a pill only for someone without the brand list', () => {
    // reports:claims_view reads the brand list too (GET /inventory/taxa)
    expect(allows(new Set(['reports:claims_view']), DESK_ACCESS.taxaRead)).toBe(true);
    holding('reports:claims_view');
    const picks = render(<ClaimsReport />, '/reports?report=CLAIMS&supplier=sup-1&brandId=brand-1');
    expect(picks).toContain('aria-label="Remove Supplier: The chosen supplier"');
    expect(picks).toContain('aria-label="Remove Brand: The chosen brand"');
    // Supplier, brand and the two date ranges: four, so the brand and Tagged between fold under More filters
    expect(picks).toContain('More filters');
    expect(picks).not.toContain('id="claims-supplier"');
    // Without the brand list (a permission set the route may give one day): the brand from the address only as a pill
    holding('reports:margin_view');
    const pillOnly = render(<ClaimsReport />, '/reports?report=CLAIMS&supplier=sup-1&brandId=brand-1');
    expect(pillOnly).toContain('aria-label="Remove Brand: The chosen brand"');
    expect(pillOnly).not.toContain('More filters');
  });

  it('the line under the strip says what Tagged between does, with Loss lines, with tagged days, and with neither', () => {
    expect(claimsKindHint({ kind: 'LOSS' })).toContain('Loss lines only');
    expect(claimsKindHint({ taggedFrom: '2026-11-01' })).toContain('loss lines are left out');
    expect(claimsKindHint({})).toBe('Tagged between lists the tags added on those days, for the claim to send next.');
  });
});

describe('the menus and page checks', () => {
  const checks = (held: ReadonlySet<string>): NavChecks => ({ allows: (r) => allows(held, r), byName: (r) => r.some((p) => heldByName(held, p)), reads: (route) => allows(held, ROUTES[route].anyOf) });
  const supervisorItems = (held: ReadonlySet<string>, counts = NO_COUNTS) => deskNav('admin', checks(held), counts).find((g) => g.desk === 'admin')?.items ?? [];

  it('Rate changes and Jobs show by permission, with the unseen count as the badge', () => {
    const md = new Set<string>(SEEDED_ROLE_PERMISSIONS.MANAGEMENT);
    const items = supervisorItems(md, { ...NO_COUNTS, rateChangesUnseen: 7 });
    expect(items.find((i) => i.to === '/admin/rate-changes')?.count).toBe(7);
    expect(items.some((i) => i.to === '/admin/jobs')).toBe(true);
    const star = supervisorItems(new Set(['*']));
    expect(star.map((i) => i.to)).toEqual(expect.arrayContaining(['/admin/rate-changes', '/admin/jobs']));
    // Billing passes no supervisor gate
    expect(deskNav('billing', checks(new Set(SEEDED_ROLE_PERMISSIONS.BILLING)), NO_COUNTS).some((g) => g.items.some((i) => i.to === '/admin/rate-changes'))).toBe(false);
  });

  it('the godown alerts\' page check also reads the near-expiry list', () => {
    expect(pageReads('/inventory/alerts')).toEqual(['GET /inventory/alerts', 'GET /inventory/near-expiry']);
    expect(pageReads('/admin/jobs')).toEqual(['GET /inventory/jobs', 'GET /analytics/jobs', 'GET /notifications/jobs', 'GET /customer-price-jobs']);
  });
});

describe('desk gates: a role holding only the jobs or the claims permission reaches its page, without a role check', () => {
  const checks = (held: ReadonlySet<string>): NavChecks => ({ allows: (r) => allows(held, r), byName: (r) => r.some((p) => heldByName(held, p)), reads: (route) => allows(held, ROUTES[route].anyOf) });
  const desk = (key: string) => DESKS.find((d) => d.key === key)!;
  /** The desks' own pages in the menu: everyone also has the "You" group (Home, Notifications, My account, Keyboard shortcuts). */
  const deskPages = (home: 'admin' | 'billing', held: ReadonlySet<string>) => deskNav(home, checks(held), NO_COUNTS).filter((g) => g.desk !== 'you').flatMap((g) => g.items.map((i) => i.to));

  it.each([['admin:settings:view'], ['admin:settings:manage']])('only %s: the supervisor desk opens on Jobs, and Jobs is all its menu shows', (code) => {
    const held = new Set([code]);
    expect(allows(held, DESK_ACCESS.supervisorDesk)).toBe(true);
    expect(desksFor(held).map((d) => d.key)).toContain('admin');
    // Web 0.1.0: Help > Guides is on every desk menu for everyone signed in; 0.2.0 9d (M1): Parked messages asks the same permissions
    expect(deskPages('admin', held)).toEqual(['/admin/jobs', '/admin/parked-messages', '/blogs']);
    expect(deskEntry(desk('admin'), checks(held))).toBe('/admin/jobs');
  });

  it('only reports:claims_view: the sales desk opens on Reports (Possible claims), and Reports is all its menu shows', () => {
    const held = new Set(['reports:claims_view']);
    expect(allows(held, DESK_ACCESS.billingDesk)).toBe(true);
    expect(desksFor(held).map((d) => d.key)).toContain('billing');
    expect(deskPages('billing', held)).toEqual(['/reports', '/blogs']);
    expect(deskEntry(desk('billing'), checks(held))).toBe('/reports');
    // It is no billing clerk: the near-expiry link does not send it to billing's list
    expect(nearExpiryTarget(held, 'NEAR_EXPIRY')).toBeNull();
  });

  it('the seeded roles keep their desks (the new gate routes are held only by those who already passed)', () => {
    expect(desksFor(new Set(SEEDED_ROLE_PERMISSIONS.BILLING)).map((d) => d.key)).not.toContain('admin');
    expect(desksFor(new Set(SEEDED_ROLE_PERMISSIONS.INVENTORY)).map((d) => d.key)).not.toContain('billing');
    expect(desksFor(new Set(SEEDED_ROLE_PERMISSIONS.PURCHASE)).map((d) => d.key)).not.toContain('admin');
  });
});
