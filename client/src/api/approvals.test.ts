// The supervisor desk's live layer without a server: decision bodies (a note, an idempotency key where the service takes
// one), the settings bodies split between the services, numbering keys per company, and answers read as the screens' views.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { companyBody, numberingBody, scheduleBody, settingsBodies } from '../hooks/useAdminActions';
import type { Company } from '../types';
import { grossMargin, toCounts, toPriceLists } from './adminViews';
import { approveCreditNote, approvePrice, decisionKey, rejectCount } from './approvals';
import { configureClient } from './client';
import type { ApiPriceLists } from './settings';

let fetchMock: ReturnType<typeof vi.fn>;
const JSON_TYPE = { 'Content-Type': 'application/json' };
const sent = (call = 0) => JSON.parse((fetchMock.mock.calls[call][1] as RequestInit).body as string);
const urlOf = (call = 0) => new URL(fetchMock.mock.calls[call][0] as string, 'http://localhost');
const answer = (data: unknown) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data, timestamp: '' }), { status: 200, headers: JSON_TYPE }));

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'CTL' });
});
afterEach(() => vi.unstubAllGlobals());

describe('decisions', () => {
  it('a price approval sends only the note', async () => {
    answer({ id: 'o1', orderNo: 'ORD-1', status: 'CREDIT_HOLD' });
    const r = await approvePrice('o1', '  Agreed with the MD ');
    expect(urlOf().pathname).toBe('/api/orders/o1/price-approve');
    expect(sent()).toEqual({ note: 'Agreed with the MD' });
    expect(r.status).toBe('CREDIT_HOLD');
  });

  it('a credit note approval carries its key; a blank note is left out', async () => {
    answer({ id: 'cn1', cnNo: 'CTL/CN-61/26-27', status: 'ISSUED' });
    await approveCreditNote('cn1', ' ', 'cn-ok-cn1-abc');
    expect(urlOf().pathname).toBe('/api/receivables/credit-notes/cn1/approve');
    expect(sent()).toEqual({ sourceRequestId: 'cn-ok-cn1-abc' });
  });

  it('a count rejection needs its note', async () => {
    answer({ id: 'c1', countNo: 'SC-00004/26-27', status: 'REJECTED' });
    await rejectCount('c1', 'Recount the oils');
    expect(sent()).toEqual({ note: 'Recount the oils' });
  });

  it('a decision key keeps to the characters the services accept, within 64', () => {
    const k = decisionKey('pcv-ok', 'id with spaces/and slashes'.repeat(4));
    expect(k).toMatch(/^[A-Za-z0-9._:-]{1,64}$/);
  });
});

describe('settings bodies', () => {
  it('numbering names the invoice series by company', () => {
    expect(numberingBody({ INST: 10190, RET: 3012, LULU: 578, PO: 14 }, 'CTL')).toEqual({ CW: 10190, CR: 3012, CLU: 578, PO: 14 });
    expect(numberingBody({ INST: 5700 }, 'FS')).toEqual({ FW: 5700 });
  });

  it('a company edit sends only what changed', () => {
    const current = { id: 'comp-fs', code: 'FS', name: 'Choice Food Solutions', gstin: '32AACCF7766M1Z8', pan: 'AACCF7766M', stateCode: '32', address: 'Pettah', city: 'Thiruvananthapuram', phone: '1', email: 'a@b.in', fssai: '11318007000456', bankName: 'HDFC Bank', bankBranch: 'Pettah', bankAccount: '50200087654321', bankIfsc: 'HDFC0000043' } satisfies Company;
    expect(companyBody({ ...current, bankBranch: ' Statue ' }, current)).toEqual({ bankBranch: 'Statue' });
  });

  it('the rules form goes to the two services that keep it', () => {
    const { compliance, prices } = settingsBodies({ creditWarnPct: 85, poApprovalLimit: 60000, rateCutHoldPct: 6, discountLedger: 'Trade Discount', freightLedger: '' });
    expect(compliance).toEqual({ creditWarnPct: 85, poApprovalLimit: 60000 });
    expect(prices).toEqual({ rateCutHoldPct: 6, discountLedger: 'Trade Discount' });
  });

  it('a schedule names items only for an ITEMS count and a group only for a GROUP count', () => {
    expect(scheduleBody({ name: ' Oils ', godownId: 'g', scope: 'GROUP', groupId: 'grp-oils', itemIds: ['x'], frequency: 'WEEKLY', startDate: '2026-11-20', assignedTo: 'usr-manoj' })).toEqual({
      name: 'Oils',
      godownId: 'g',
      scope: 'GROUP',
      groupId: 'grp-oils',
      frequency: 'WEEKLY',
      startDate: '2026-11-20',
      assignedTo: 'usr-manoj',
    });
  });
});

describe('answers read as the screens views', () => {
  it('price lists are keyed by the screens level names', () => {
    const cell = { price: 245, effectiveFrom: '2026-04-01', source: 'SEED', sampledAt: null, scheduled: { price: 250, effectiveFrom: '2026-12-01' } };
    const p: ApiPriceLists = {
      date: '2026-11-17',
      total: 1,
      levels: [{ id: 'l1', code: 'INSTITUTIONAL', name: 'Institutional' }],
      blank: { INSTITUTIONAL: 0, CASH_AND_CARRY: 1, RETAIL: 0, LULU: 0 },
      rows: [
        {
          item: { id: 'i1', sku: '2M-WHITE', name: '2M White', brand: '2 M', category: null, primaryUom: 'Kg', gstRate: 18, mrp: 290, dormant: false, shortCode: 'WCC', tallyName: null },
          levels: { INSTITUTIONAL: cell, CASH_AND_CARRY: { ...cell, price: null, scheduled: null }, RETAIL: cell, LULU: cell },
          customerPrices: null,
        },
      ],
    };
    const v = toPriceLists(p);
    expect(v.blank?.CASH_AND_CARRY).toBe(1);
    expect(v.rows[0].levels.INSTITUTIONAL).toMatchObject({ price: 245, source: 'SEED', scheduled: { price: 250 } });
    expect(v.rows[0].levels.CASH_AND_CARRY.price).toBeNull();
    expect(v.rows[0].customerPrices).toBe(0);
  });

  it('gross margin counts the lines whose cost is known', () => {
    expect(grossMargin([{ rate: 108, cost: 117.5, qty: 2 }, { rate: 50, cost: 0, qty: 1 }])).toEqual({ revenue: 216, cost: 235, margin: -19, pct: -8.8 });
    expect(grossMargin([{ rate: 50, qty: 1 }])).toBeNull();
  });

  it('a count waiting for approval keeps its variance lines; the value only when it came back', () => {
    const [v] = toCounts([
      {
        id: 'c1', countNo: 'SC-00004/26-27', scheduleId: 's1', name: 'Oils', scopeText: 'Oils at Main', godown: { id: 'gdn-chk', code: 'MAIN', name: 'Main' }, dueDate: '2026-11-12', status: 'AWAITING_APPROVAL',
        assignedTo: 'usr-manoj', startedAt: '2026-11-12T06:00:00Z', submittedBy: 'usr-manoj', submittedAt: '2026-11-12T07:00:00Z', assigneeName: 'Manoj K', blind: false, lineCount: 3, countedLines: 3, varianceLines: 1, postedLines: 0, heldLines: 0,
        lines: [{ id: 'l1', lineNo: 1, sku: 'S1', batchId: 'b1', batchNumber: 'MC-881', expiryDate: '2027-10-31', itemId: 'i1', itemName: 'Fries', uom: 'Kg', uomPrecision: 3, countedQty: 102, systemQty: 101, variance: 1 }],
      },
    ]);
    expect(v).toMatchObject({ godown: 'Main', scope: 'Oils at Main', assigneeName: 'Manoj K', varianceValue: null, varianceLines: 1, progress: null, adjustments: [] });
    expect(v.lines[0]).toMatchObject({ variance: 1, precision: 3, value: 0, heldReason: null });
  });
});
