// Release 0.1.0, step 3 on the billing screens (choice-doc plans/0.1.0/S3-BUILD-CONTRACT.md sections 6.2 and 7.7), rendered on
// the server (no DOM) with the signed-in person's permissions set here: the customer's minimum shelf life block, the batch
// picker and its shelf note, the wrong-batch actions, the claim tags on order detail, the near-expiry list's rows and stage
// buttons, the item search's badge, and the menu entry. Each control is a real button or a combobox field, so it is reached
// with Tab and pressed with Enter or Space; what a person may not do is not shown.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiNearExpiryRow, ApiOrderBatchPage } from '../../api/billingStock';
import { customerEditBody, customerFormValues } from './CustomerMaster';
import { checksFor, deskNav, NO_COUNTS, pageReads } from '../../layouts/deskNav';
import { SEEDED_ROLE_PERMISSIONS } from '../../test/seededRoles.generated';
import type { CustomerView, OrderLineView, OrderView } from '../../domain/views';
import { LIVE } from '../../hooks/useApi';
import { BatchChoice, ExpiryBadgeView } from './BatchChoice';
import NearExpiry, { NearExpiryRow, severalStagesText, STAGE_CHIPS, stageChipValue } from './NearExpiry';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import type { ExpiryStage } from '../../domain/nearExpiry';
import { ClaimActions, OrderClaimPanel } from './OrderClaims';
import { ShelfLifeBlock } from './ShelfLife';
import { WrongBatchActions } from './WrongBatch';
import { ShortShelfPanel } from '../admin/PriceApprovals';
import { expiryBadge } from '../../domain/batchChoice';

// The person's permissions and book as the hooks read them. A server render reads a zustand store's initial state (signed
// out), so the session is answered here instead
const session = vi.hoisted(() => ({ state: { me: null, activeCompany: 'CTL' as string | null, permissions: new Set<string>() as ReadonlySet<string> } }));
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

let qc: QueryClient;
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
const render = (node: ReactNode) =>
  renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  );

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
  creditCycle: null,
  minShelfLifeDays: 45,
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

describe('the minimum shelf life on the customer page (A7)', () => {
  it('reads the minimum to anyone who opens the page, with Change only for customer:shelf_life_manage', () => {
    holding('customer:read', 'customer:manage');
    const read = render(<ShelfLifeBlock customer={customer} />);
    expect(read).toContain('Minimum shelf life');
    expect(read).toContain('At least 45 days left');
    expect(read).not.toContain('Change minimum');
    holding('customer:shelf_life_manage');
    expect(render(<ShelfLifeBlock customer={customer} />)).toContain('Change minimum');
    holding('*');
    expect(render(<ShelfLifeBlock customer={customer} />)).toContain('Change minimum');
  });

  it('the sister company’s own ledger takes none: said in words, no change offered', () => {
    holding('customer:shelf_life_manage');
    const html = render(<ShelfLifeBlock customer={{ ...customer, sisterCompany: 'FS', minShelfLifeDays: 0 }} />);
    expect(html).toContain('No minimum');
    expect(html).toContain('takes no minimum shelf life');
    expect(html).not.toContain('Change minimum');
  });

  it('says nothing when the service does not send the minimum (an older release)', () => {
    holding('*');
    const old: CustomerView = { ...customer };
    delete old.minShelfLifeDays;
    expect(render(<ShelfLifeBlock customer={old} />)).toBe('');
  });

  it('the customer edit form never sends the minimum: its own route is the only way to change it', () => {
    const body = customerEditBody(customerFormValues(customer), true);
    expect(body).not.toHaveProperty('minShelfLifeDays');
  });
});

const BATCHES: ApiOrderBatchPage = {
  items: [
    { batchId: 'bat-123', batchNumber: 'B-123', lot: 2, expiryDate: '2026-12-05', daysLeft: 12, qtyFree: 20, short: true, preselected: false },
    { batchId: 'bat-130', batchNumber: 'B-130', lot: 1, expiryDate: '2027-02-01', daysLeft: 70, qtyFree: 40, short: false, preselected: true },
  ],
  pagination: { totalItems: 2, totalPages: 1, currentPage: 1, limit: 100, hasNextPage: false, hasPrevPage: false },
  preselectedBatchId: 'bat-130',
};

describe('the batch picker on an order line (A7)', () => {
  const seed = () => qc.setQueryData([LIVE, 'CTL', 'order-batches', 'item-rice', 'gdn-chk', 45], BATCHES);
  const picker = (value: string | null, shelfNote = '') => (
    <BatchChoice lineNo={1} itemId="item-rice" godownId="gdn-chk" uom="BAG" precision={0} minShelfLifeDays={45} customerName="ABC Food Services" value={value} shelfNote={shelfNote} onChange={() => {}} onShelfNote={() => {}} />
  );

  it('is not shown to someone who may not read the batch list', () => {
    holding('customer:read');
    seed();
    expect(render(picker(null))).toBe('');
  });

  it('is a keyboard field (a combobox named for its line), on earliest expiry first by default, with no shelf note', () => {
    holding('order:create');
    seed();
    const html = render(picker(null));
    expect(html).toContain('role="combobox"');
    expect(html).toContain('aria-label="Batch, line 1"');
    expect(html).toContain('Auto: B-130, exp. 01 Feb 2027');
    expect(html).not.toContain('Short shelf life');
  });

  it('a chosen batch short of the customer’s minimum asks for the shelf note, marked missing until it has 3 characters', () => {
    holding('inventory:stock_read');
    seed();
    const empty = render(picker('bat-123'));
    expect(empty).toContain('B-123 (lot 2)');
    expect(empty).toContain('Short shelf life');
    expect(empty).toContain('12 days');
    expect(empty).toContain('Shelf note, line 1');
    expect(empty).toMatch(/placeholder="Why it is sold anyway[^>]*aria-invalid="true"/);
    const given = render(picker('bat-123', 'customer agreed'));
    expect(given).toContain('Why it is sold anyway');
    expect(given).not.toMatch(/placeholder="Why it is sold anyway[^>]*aria-invalid="true"/);
    // A batch with enough days left asks for nothing
    expect(render(picker('bat-130'))).not.toContain('Short shelf life');
  });
});

/** A line of an order as the order adapter gives it. */
const lineOf = (patch: Partial<OrderLineView> = {}): OrderLineView =>
  ({
    id: 'oi-1',
    orderId: 'ord-9',
    itemId: 'item-rice',
    batchId: null,
    godownId: 'gdn-chk',
    requestedQty: 4,
    verifiedQty: 0,
    unitPrice: 2100,
    gstRate: 5,
    taxableAmount: 8400,
    cgstAmount: 210,
    sgstAmount: 210,
    igstAmount: 0,
    lineTotal: 8820,
    isDiscrepancy: true,
    discrepancyReason: 'WRONG_BATCH',
    discrepancyNotes: null,
    reservedQty: 0,
    loaded: false,
    chosenBatchId: 'bat-123',
    shelfNote: null,
    pickedBatch: { batchId: 'bat-125', batchNumber: 'B-125', lot: 2, label: 'B-125 (lot 2)' },
    claim: null,
    item: { id: 'item-rice', sku: 'RICE-25', name: 'Basmati Rice 25 kg', primaryUom: 'BAG', uomPrecision: 0, hsnCode: '1006', gstRate: 5, mrp: 2400, reorderLevel: 10, shortCode: 'BSM', group: 'Rice' },
    godown: { id: 'gdn-chk', companyId: 'CTL', name: 'Main, Chackai', code: 'CHK', address: '', pincode: '', active: true, tallyPosting: 'MAIN_LOCATION', movedTo: null },
    batch: null,
    ...patch,
  }) as OrderLineView;

const orderOf = (patch: Partial<OrderView> = {}): OrderView =>
  ({
    id: 'ord-9',
    orderNo: 'ORD-2026-0061',
    invoiceNo: null,
    invoiceDate: null,
    status: 'DISCREPANCY_FLAGGED',
    customer,
    claim: null,
    items: [lineOf()],
    ...patch,
  }) as OrderView;

describe('the wrong-batch actions in the discrepancy queue (A7)', () => {
  it('offer "Use the picked batch" (naming it) and "Pick again" to someone with order:update', () => {
    holding('order:update');
    const html = render(<WrongBatchActions order={orderOf()} line={lineOf()} />);
    expect(html).toContain('The godown picked');
    expect(html).toContain('Use the picked batch (B-125 (lot 2))');
    expect(html).toContain('Pick again');
    expect(html.match(/<button type="button"/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it('are not shown without order:update, nor on a line flagged for anything but a wrong batch', () => {
    holding('order:create', 'order:read');
    expect(render(<WrongBatchActions order={orderOf()} line={lineOf()} />)).toBe('');
    holding('order:update');
    expect(render(<WrongBatchActions order={orderOf()} line={lineOf({ discrepancyReason: 'WRONG_BRAND', pickedBatch: null })} />)).toBe('');
  });
});

describe('claim tags on order detail (A10)', () => {
  const invoiced = (patch: Partial<OrderView> = {}) => orderOf({ status: 'DELIVERED', invoiceNo: 'CW-00412/26-27', invoiceDate: '2026-11-20', items: [lineOf({ isDiscrepancy: false, discrepancyReason: null, pickedBatch: null })], ...patch });
  const TAG = { brandId: 'brd-daawat', brand: 'Daawat', supplierId: 'sup-7', supplierName: 'Fresh Farms Traders', expectedAmount: 1250.5, note: 'Bags torn', by: 'usr-1', at: '2026-11-23T05:30:00.000Z', byUser: { id: 'usr-1', username: 'anjali', fullName: 'Anjali Nair', roles: [], phone: '' } };

  it('an invoiced sale offers tagging the whole sale and a line, to someone with order:claim_tag', () => {
    holding('order:claim_tag');
    const o = invoiced();
    expect(render(<OrderClaimPanel order={o} />)).toContain('Tag the whole sale for claim');
    expect(render(<ClaimActions order={o} line={o.items[0]} />)).toContain('Tag line for claim');
  });

  it('a sale not invoiced, or cancelled, offers no tagging', () => {
    holding('*');
    expect(render(<OrderClaimPanel order={orderOf()} />)).toBe('');
    expect(render(<ClaimActions order={orderOf()} line={lineOf()} />)).toBe('');
    expect(render(<ClaimActions order={invoiced({ status: 'CANCELLED' })} line={lineOf()} />)).toBe('');
  });

  it('the current tag shows to anyone who reads the order; Change claim and Remove tag only with order:claim_tag', () => {
    holding('order:read');
    const tagged = invoiced({ claim: TAG });
    const read = render(<OrderClaimPanel order={tagged} />);
    expect(read).toContain('₹1,250.50 expected from Fresh Farms Traders / Daawat');
    expect(read).toContain('Anjali Nair');
    expect(read).not.toContain('Remove tag');
    holding('order:claim_tag');
    const manage = render(<OrderClaimPanel order={tagged} />);
    expect(manage).toContain('Change claim');
    expect(manage).toContain('Remove tag');
  });
});

describe('the near-expiry list (A8)', () => {
  const ROW: ApiNearExpiryRow = {
    batchId: 'bat-1', batchNumber: 'B-77', lot: 2, itemId: 'item-rice', sku: 'RICE-25', itemName: 'Basmati Rice 25 kg', uom: 'BAG', uomPrecision: 0,
    godownId: 'gdn-chk', godownName: 'Main, Chackai', binCode: 'A-3', expiryDate: '2026-11-24', daysLeft: 1, stage: 'LAST_DAY', qtyFree: 6,
  };
  const row = (r: ApiNearExpiryRow) => render(<table><tbody><NearExpiryRow row={r} /></tbody></table>);

  it('a row names the batch with its lot, the godown and bin, the expiry, the stage with the days left and the free stock; never a cost', () => {
    const html = row(ROW);
    expect(html).toContain('B-77 (lot 2)');
    expect(html).toContain('Bin A-3');
    expect(html).toContain('24 Nov 2026');
    expect(html).toContain('Last day');
    expect(html).toContain('Last day to sell (expires tomorrow)');
    expect(html).toContain('6 BAG');
    expect(html).not.toMatch(/₹|cost/i);
    expect(row({ ...ROW, lot: 1, daysLeft: -2, stage: 'EXPIRED' })).toContain('Expired');
  });

  it('the stage filter is the bar’s single-choice chips; several stages from a link press none and show as a pill', () => {
    const bar = (stages: ExpiryStage[] | undefined) => {
      const pill = severalStagesText(stages);
      return render(<SearchFilterBar chips={{ id: 'stage', label: 'Stage', value: stageChipValue(stages), options: STAGE_CHIPS, onChange: () => {} }} pills={pill ? [{ id: 'stages', text: pill, onRemove: () => {} }] : undefined} />);
    };
    const none = bar(undefined);
    expect(none).toMatch(/aria-pressed="true"[^>]*>All</);
    expect(none).not.toContain('Clear filters');
    const one = bar(['LAST_DAY']);
    expect(one).toMatch(/aria-pressed="true"[^>]*>Last day</);
    expect(one).toMatch(/aria-pressed="false"[^>]*>All</);
    const some = bar(['LAST_DAY', 'EXPIRED']);
    expect(some).not.toContain('aria-pressed="true"');
    expect(some).toContain('Stages: Last day or Expired');
    expect(some).toContain('Clear filters');
    expect(severalStagesText(['EXPIRED'])).toBeNull();
  });

  it('the item is one of the bar’s filters (29 Nov 2026: a picker on the right with a pill of its own before)', () => {
    holding(...SEEDED_ROLE_PERMISSIONS.BILLING);
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/billing/near-expiry?item=item-7']}>
          <NearExpiry />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(html).toContain('aria-label="Remove Item: one item"');
    expect(html).toContain('All godowns');
    expect(html).not.toContain('id="near-expiry-item"');
    expect(html).toContain('Clear filters');
  });

  it('is on the sales desk’s menu for billing, read from the route’s own permission', () => {
    const billing = new Set<string>(SEEDED_ROLE_PERMISSIONS.BILLING);
    const links = deskNav('billing', checksFor(billing), NO_COUNTS).flatMap((g) => g.items.map((i) => i.to));
    expect(links).toContain('/billing/near-expiry');
    expect(pageReads('/billing/near-expiry')).toEqual(['GET /inventory/near-expiry']);
    // A role on the desk without any of the route's permissions is not offered it
    const viewer = new Set<string>(['customer:read']);
    expect(deskNav('billing', checksFor(viewer), NO_COUNTS).flatMap((g) => g.items.map((i) => i.to))).not.toContain('/billing/near-expiry');
  });
});

describe('Supervisor > Price approvals: a short-shelf hold (A7)', () => {
  const LINES = [
    { lineId: 'oi-1', itemName: 'Basmati Rice 25 kg', batch: 'B-123 (lot 2)', expiryDate: '2026-12-05', daysLeft: 12, minShelfLifeDays: 30, shelfNote: 'hotel takes it this week' },
    { lineId: 'oi-3', itemName: 'Ghee 500 g', batch: 'G-4', expiryDate: '2026-11-30', daysLeft: 7, minShelfLifeDays: 30, shelfNote: null },
  ];

  it('lists what the approval accepts: item, batch with its lot, expiry, days left against the minimum, billing’s reason; never a cost', () => {
    const html = render(<ShortShelfPanel lines={LINES} />);
    expect(html).toContain('Short shelf life');
    expect(html).toContain('Basmati Rice 25 kg');
    expect(html).toContain('B-123 (lot 2)');
    expect(html).toContain('expires 05 Dec 2026');
    expect(html).toContain('12 days left; the customer takes at least 30 days');
    expect(html).toContain('hotel takes it this week');
    // A short line without a note says so, in the warning colour
    expect(html).toMatch(/text-rose-700">Billing.{1,10}s reason: none given/);
    expect(html).toContain('another batch on the line would be held again');
    expect(html).not.toMatch(/₹|cost price|margin/i);
  });

  it('from the order alone it names the item and the reason, and says where the batch and days are', () => {
    const html = render(<ShortShelfPanel lines={[{ lineId: 'oi-1', itemName: 'Basmati Rice 25 kg', batch: null, expiryDate: null, daysLeft: null, minShelfLifeDays: 30, shelfNote: 'hotel' }]} fromOrderOnly />);
    expect(html).toContain('named in the reasons above');
    expect(html).toContain('The customer takes at least 30 days');
    expect(html).toContain('needs the cost permission');
  });

  it('shows nothing on a hold with no short-shelf line', () => {
    expect(render(<ShortShelfPanel lines={[]} />)).toBe('');
  });
});

describe('the item search’s near-expiry badge (A8)', () => {
  it('reads "Expires in N days", and on the last day the stronger style', () => {
    const near = render(<ExpiryBadgeView badge={expiryBadge(5, 30)} expiry="2026-11-28" />);
    expect(near).toContain('Expires in 5 days');
    expect(near).toContain('bg-amber-50');
    const last = render(<ExpiryBadgeView badge={expiryBadge(1, 30)} expiry="2026-11-24" />);
    expect(last).toContain('Last day: expires tomorrow');
    expect(last).toContain('bg-rose-600');
    expect(last).toContain('24 Nov 2026');
    expect(render(<ExpiryBadgeView badge={expiryBadge(40, 30)} expiry="2027-01-02" />)).toBe('');
  });
});
