// Release 0.1.0, step 3 web round (builder W2): what each new call sends and how its real answer adapts, with the shapes read
// from the services' DTOs and view mappers on 23 Nov 2026:
// - A7: the discrepancy reasons renamed (WRONG_BRAND, WRONG_BATCH) and WRONG_BATCH's picked batch (inventory picking.dto.ts);
// - A6: the lot on every batch ("B-123 (lot 2)"), the bill's cost-rule question (procurement cost-rule.ts, bill.dto.ts);
// - A8: the near-expiry page (stock.service.ts nearExpiryList), the dashboard's "Push these" (dashboard.service.ts);
// - A9: the rate-change log (rate-changes.service.ts toView), with and without pricing:cost_view;
// - jobs: the three status shapes (job-runner.ts status(), fanout-jobs.service.ts) and their resume routes;
// - A10: Possible claims' query (claims.dto.ts) and its LOSS / tagged-between rule.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { configureClient } from './client';
import { toCounts, toJobsView, toRateChange, toRateChangePage } from './adminViews';
import { toBillRowLine } from './procurementViews';
import { claimsQuery, getClaimsPage } from './analyticsClaims';
import { toPushThese } from './analyticsViews';
import type { ApiDashboard } from './analytics';
import { getJobs, resumeParked, resumeTargetOf, type ApiJobs } from './jobs';
import { resumeRefusal } from '../modules/admin/Jobs';
import { listItemBatches, type ApiBatchRow } from './inventory';
import { verifyBody } from './inventoryLive';
import { listRateChanges, markRateChangesSeen, rateChangeQuery, type ApiRateChange } from './inventoryRates';
import { toLineBatch, toNearExpiryPage } from './inventoryViews';
import { NOTIFICATION_CATEGORIES, toCategory } from './notifications';
import { batchLabel, DISCREPANCY_LABELS } from '../domain/inventory';
import { choiceOf, convertWithCostRules, costQuestionsOf, costRuleProblem, costRuleRefusal, costRulesReady, savedRuleWords, withCostRules } from '../domain/costRule';
import { previewBill } from './procurement';
import { convertToBill } from './scan';
import { billBody } from '../hooks/usePurchaseActions';
import { ApiError } from './errors';
import { flagReady, lineResult, PICK_REASONS } from '../modules/inventory/PickVerify';

const answer = (data: unknown) => new Response(JSON.stringify({ success: true, data }), { status: 200, headers: { 'Content-Type': 'application/json' } });
const fetchMock = vi.fn();
const sent = () => {
  const [url, init] = fetchMock.mock.calls[fetchMock.mock.calls.length - 1] as [string, RequestInit];
  const u = new URL(url, 'http://test');
  return { path: u.pathname.replace(/^\/api/, ''), query: Object.fromEntries(u.searchParams), method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined };
};
beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  configureClient({ activeCompany: () => 'CTL' });
});
afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});
const stub = (data: unknown) => {
  fetchMock.mockResolvedValueOnce(answer(data));
  vi.stubGlobal('fetch', fetchMock);
};

describe('A7: the discrepancy reasons, as inventory takes them', () => {
  it('names WRONG_BRAND and WRONG_BATCH, never the old WRONG_BRAND_BATCH', () => {
    expect(Object.keys(DISCREPANCY_LABELS).sort()).toEqual(['DAMAGED', 'EXPIRED', 'SHORTAGE', 'WRONG_BATCH', 'WRONG_BRAND']);
    expect(PICK_REASONS.map((r) => r.value)).toEqual(['SHORTAGE', 'DAMAGED', 'EXPIRED', 'WRONG_BRAND', 'WRONG_BATCH']);
    expect(DISCREPANCY_LABELS.WRONG_BATCH).toBe('Wrong Batch Picked');
  });

  it('a wrong batch is ready only with the batch really picked', () => {
    const flag = { mode: 'flag' as const, qty: '0', reason: 'WRONG_BATCH' as const, notes: '' };
    expect(flagReady(5, flag)).toBe(false);
    expect(flagReady(5, { ...flag, pickedBatchId: 'b-2' })).toBe(true);
    expect(flagReady(5, { ...flag, reason: 'WRONG_BRAND' })).toBe(true);
    expect(flagReady(5, { ...flag, qty: '6', pickedBatchId: 'b-2' })).toBe(false);
  });

  it('sends pickedBatchId with WRONG_BATCH only (the service refuses it with any other reason)', () => {
    const wrong = lineResult({ id: 'pl-1', requestedQty: 5 }, { mode: 'flag', qty: '0', reason: 'WRONG_BATCH', notes: ' ', pickedBatchId: 'b-2' });
    const brand = lineResult({ id: 'pl-2', requestedQty: 3 }, { mode: 'flag', qty: '0', reason: 'WRONG_BRAND', notes: '', pickedBatchId: 'b-9' });
    const ok = lineResult({ id: 'pl-3', requestedQty: 2 }, undefined, '8901234567890');
    expect(verifyBody({ verificationResults: [wrong, brand, ok] })).toEqual({
      verificationResults: [
        { lineId: 'pl-1', verifiedQty: 0, isDiscrepancy: true, reason: 'WRONG_BATCH', pickedBatchId: 'b-2' },
        { lineId: 'pl-2', verifiedQty: 0, isDiscrepancy: true, reason: 'WRONG_BRAND' },
        { lineId: 'pl-3', verifiedQty: 2, isDiscrepancy: false, scannedBarcode: '8901234567890' },
      ],
    });
  });

  it('lists one item\'s batches at one godown for the choice (GET /inventory/batches, first page of 100)', async () => {
    const row: ApiBatchRow = { id: 'b-2', batchNumber: 'B-123', lot: 2, expiryDate: '2026-11-20', daysToExpiry: -3, item: { id: 'itm-1' }, godown: { id: 'gd-1' }, physical: 40, reserved: 10, quarantined: 0, available: 30 };
    stub({ items: [row], pagination: { totalItems: 1, totalPages: 1, currentPage: 1, limit: 100, hasNextPage: false, hasPrevPage: false } });
    const r = await listItemBatches({ itemId: 'itm-1', godownId: 'gd-1' });
    expect(sent()).toMatchObject({ path: '/inventory/batches', query: { itemId: 'itm-1', godownId: 'gd-1', page: '1', limit: '100' } });
    expect(toLineBatch(r.items[0])).toEqual({ id: 'b-2', batchNumber: 'B-123', lot: 2, expiryDate: '2026-11-20', daysLeft: -3, physical: 40 });
  });
});

describe('A6: lots', () => {
  it('names a batch with its lot only when the lot is more than 1', () => {
    expect(batchLabel({ batchNumber: 'B-123', lot: 2 })).toBe('B-123 (lot 2)');
    expect(batchLabel({ batchNumber: 'B-123', lot: 1 })).toBe('B-123');
    expect(batchLabel({ batchNumber: 'B-123' })).toBe('B-123');
    expect(batchLabel({ batchNumber: 'B-123', lot: null })).toBe('B-123');
  });
});

describe('A6: the bill line cost rule (procurement cost-rule.ts)', () => {
  // POST /payables/bills/preview: each line with needsCostRule and the lots that ask it; cost only for pricing:cost_view
  const withCost = [
    { poLineId: 'pol-1', needsCostRule: true, costRuleLots: [{ batchId: 'b-1', batchNumber: 'B-77', lot: 2, costRate: 104.5, qtyFree: 12 }] },
    { poLineId: 'pol-2', needsCostRule: false, costRuleLots: [] },
  ];
  const noCost = [{ poLineId: 'pol-1', needsCostRule: true, costRuleLots: [{ batchId: 'b-1', batchNumber: 'B-77', lot: 1 }] }];

  it('asks only the lines the preview marks, with the lots named and their cost only when sent', () => {
    expect(costQuestionsOf(withCost)).toEqual([{ poLineId: 'pol-1', lots: [{ batchId: 'b-1', label: 'B-77 (lot 2)', costRate: 104.5, qtyFree: 12 }] }]);
    expect(costQuestionsOf(noCost)).toEqual([{ poLineId: 'pol-1', lots: [{ batchId: 'b-1', label: 'B-77', costRate: null, qtyFree: null }] }]);
    expect(costQuestionsOf([{ poLineId: 'x' }])).toEqual([]);
  });

  it('AVERAGE is pre-selected; another rule needs a reason of at least 3 characters', () => {
    const qs = costQuestionsOf(withCost);
    expect(choiceOf({}, 'pol-1')).toEqual({ rule: 'AVERAGE', reason: '' });
    expect(costRulesReady(qs, {})).toBe(true);
    expect(costRuleProblem({ rule: 'WHOLE_LOT', reason: ' ab ' })).toMatch(/at least 3/);
    expect(costRulesReady(qs, { 'pol-1': { rule: 'SEPARATE_LOT', reason: 'no' } })).toBe(false);
    expect(costRulesReady(qs, { 'pol-1': { rule: 'SEPARATE_LOT', reason: 'Supplier fixed the rate' } })).toBe(true);
  });

  it('sends costRule on asked lines only, and the reason only beside another rule', () => {
    const lines = [
      { poLineId: 'pol-1', qty: 10, rate: 110, gstRate: 5 },
      { poLineId: 'pol-2', qty: 4, rate: 50, gstRate: 12 },
    ];
    const qs = costQuestionsOf(withCost);
    expect(withCostRules(lines, qs, {})).toEqual([{ ...lines[0], costRule: 'AVERAGE' }, lines[1]]);
    const chosen = withCostRules(lines, qs, { 'pol-1': { rule: 'WHOLE_LOT', reason: '  Old cost was wrong ' } });
    expect(billBody({ supplierId: 's', supplierBillNo: 'B-1', billDate: '2026-11-22', grnIds: ['g1'], lines: chosen }).lines).toEqual([
      { poLineId: 'pol-1', qty: 10, rate: 110, gstRate: 5, costRule: 'WHOLE_LOT', costRuleReason: 'Old cost was wrong' },
      { poLineId: 'pol-2', qty: 4, rate: 50, gstRate: 12 },
    ]);
  });

  it('says the fail-closed 503 in words, and passes the service\'s own cost-rule sentences', () => {
    expect(costRuleRefusal(new ApiError({ status: 503, code: 'DOWNSTREAM_UNAVAILABLE', message: 'Receipt lots is temporarily unavailable' }))).toMatch(/lot records cannot be read just now.*Nothing was saved/);
    expect(costRuleRefusal(new ApiError({ status: 400, code: 'COST_RULE_REQUIRED', message: 'Milk 1 L: lot B-77 (lot 2) also holds stock' }))).toBe('Milk 1 L: lot B-77 (lot 2) also holds stock');
    expect(costRuleRefusal(new ApiError({ status: 409, code: 'DUPLICATE_BILL', message: 'x' }))).toBeNull();
  });
});

describe('A8: the near-expiry page (stock.service.ts nearExpiryList)', () => {
  it('adapts the keyset page: lot, stage, free quantity; an unknown stage reads as none', () => {
    const page = toNearExpiryPage({
      businessDate: '2026-11-23',
      nearExpiryDays: 30,
      items: [
        { batchId: 'b-1', batchNumber: 'B-1', lot: 1, itemId: 'i-1', sku: 'MLK1', itemName: 'Milk 1 L', uom: 'PCS', uomPrecision: 0, godownId: 'g-1', godownName: 'Main', binCode: 'CHK-01', expiryDate: '2026-11-23', daysLeft: 0, stage: 'EXPIRED', qtyFree: 4 },
        { batchId: 'b-2', batchNumber: 'B-2', lot: 3, itemId: 'i-1', sku: 'MLK1', itemName: 'Milk 1 L', uom: 'PCS', uomPrecision: 0, godownId: 'g-1', godownName: 'Main', binCode: null, expiryDate: '2026-12-01', daysLeft: 8, stage: 'SOMETHING_NEW', qtyFree: 12 },
      ],
      pagination: { limit: 10, totalItems: null },
      nextCursor: 'abc_123',
    });
    expect(page.nextCursor).toBe('abc_123');
    expect(page.rows.map((r) => [r.stage, r.lot, r.qtyFree, r.precision])).toEqual([
      ['EXPIRED', 1, 4, 0],
      [null, 3, 12, 0],
    ]);
  });
});

describe('A8: the dashboard\'s "Push these" (dashboard.service.ts pushTheseCard)', () => {
  const batch = { batchId: 'b-1', item: { id: 'i-1', sku: 'MLK1', name: 'Milk 1 L' }, godown: { id: 'g-1', name: 'Main' }, batchNumber: 'B-1', lot: null, expiryDate: '2026-11-30', daysLeft: 7, qtyFree: 20, uom: 'PCS', precision: 0 };
  it('without pricing:cost_view the service leaves the value out: null, never ₹0.00', () => {
    const p = toPushThese({ nearExpiryDays: 30, total: 41, more: 21, batches: [batch] } as NonNullable<ApiDashboard['pushThese']>);
    expect(p).toMatchObject({ total: 41, more: 21, value: null });
    expect(p.rows[0]).toMatchObject({ itemName: 'Milk 1 L', lot: null, costRate: null, value: null });
  });
  it('with pricing:cost_view the card and each row carry their value at batch cost', () => {
    const p = toPushThese({ nearExpiryDays: 30, total: 1, more: 0, value: 1240, batches: [{ ...batch, costRate: 62, value: 1240 }] });
    expect(p.value).toBe(1240);
    expect(p.rows[0]).toMatchObject({ costRate: 62, value: 1240 });
  });
});

describe('A9: the rate-change log (rate-changes.service.ts toView)', () => {
  const base: ApiRateChange = {
    id: 'rc-1',
    kind: 'LIST',
    itemId: 'i-1',
    itemName: 'Milk 1 L',
    priceLevel: 'CASH_AND_CARRY',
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
    by: 'usr-1',
    byName: 'Ravi Kumar',
    at: '2026-11-23T05:30:00.000Z',
    seenBy: null,
    seenByName: null,
    seenAt: null,
  };

  it('sends only the filters given, the kinds comma-separated, booleans as the route reads them', async () => {
    expect(rateChangeQuery({ limit: 500 })).toEqual({ limit: 100 });
    stub({ items: [base], pagination: { limit: 25, totalItems: null }, nextCursor: null });
    await listRateChanges({ kinds: ['LIST', 'CSV'], itemId: 'i-1', big: true, seen: false, from: '2026-11-01', to: '2026-11-23', cursor: 'c1', limit: 25 });
    expect(sent()).toMatchObject({ path: '/inventory/rate-changes', query: { kind: 'LIST,CSV', itemId: 'i-1', big: 'true', seen: 'false', from: '2026-11-01', to: '2026-11-23', cursor: 'c1', limit: '25' } });
  });

  it('a price list change names its list; a purchase cost read without cost says its rates are hidden', () => {
    expect(toRateChange(base)).toMatchObject({ kind: 'LIST', priceLevel: 'CASH_AND_CARRY', oldRate: 50, newRate: 56, margins: null, byName: 'Ravi Kumar', seenByName: null });
    // A service or an unknown id comes back as given, and shows as it is
    expect(toRateChange({ ...base, by: 'svc-tally', byName: 'svc-tally', seenBy: 'usr-9', seenByName: 'Meera', seenAt: '2026-11-23T06:00:00.000Z' })).toMatchObject({ byName: 'svc-tally', seenByName: 'Meera' });
    const hidden = toRateChange({ ...base, kind: 'PURCHASE_COST', priceLevel: null, oldRate: null, newRate: null, ratesHidden: true });
    expect(hidden).toMatchObject({ kind: 'PURCHASE_COST', ratesHidden: true, oldRate: null, newRate: null, margins: null });
  });

  it('with pricing:cost_view a purchase cost carries its rates and each list\'s margin at the new cost', () => {
    const shown = toRateChangePage({
      items: [{ ...base, kind: 'PURCHASE_COST', priceLevel: null, oldRate: 40, newRate: 44, margins: [{ level: 'RETAIL', price: 60, marginPct: 26.67 }, { level: 'LULU', price: null, marginPct: null }] }],
      pagination: { limit: 25, totalItems: null },
      nextCursor: 'next_1',
    });
    expect(shown.nextCursor).toBe('next_1');
    expect(shown.rows[0].margins).toEqual([
      { level: 'RETAIL', price: 60, marginPct: 26.67 },
      { level: 'LULU', price: null, marginPct: null },
    ]);
  });

  it('a kind the app does not know shows as the service\'s own word', () => {
    expect(toRateChange({ ...base, kind: 'NEW_KIND' })).toMatchObject({ kind: null, kindRaw: 'NEW_KIND' });
  });

  it('marks seen by ids or up to an instant (POST /inventory/rate-changes/seen)', async () => {
    stub({ marked: 2 });
    expect(await markRateChangesSeen({ ids: ['rc-1', 'rc-2'] })).toEqual({ marked: 2 });
    expect(sent()).toMatchObject({ path: '/inventory/rate-changes/seen', method: 'POST', body: { ids: ['rc-1', 'rc-2'] } });
    stub({ marked: 40 });
    await markRateChangesSeen({ upTo: '2026-11-23T10:00:00.000Z' });
    expect(sent().body).toEqual({ upTo: '2026-11-23T10:00:00.000Z' });
  });
});

describe('jobs: the three status shapes and their resume routes', () => {
  const cursorRun = {
    id: 'run-1',
    job: 'expiry-reminders',
    runKey: '2026-11-23',
    status: 'RUNNING',
    startedAt: '2026-11-23T02:45:00.000Z',
    finishedAt: null,
    rows: 120,
    cursors: [{ partition: 0, cursor: {}, rows: 120, done: false, attempts: 5, lastErrorCode: 'P2034', parkedAt: '2026-11-23T03:00:00.000Z', alertedAt: '2026-11-23T03:00:01.000Z', lagSeconds: 1500 }],
    chunks: {},
    frontier: null,
    parked: [{ kind: 'cursor', key: 0, attempts: 5, lastErrorCode: 'P2034', parkedAt: '2026-11-23T03:00:00.000Z', alertedAt: '2026-11-23T03:00:01.000Z' }],
  };

  it('inventory answers { jobs }; its parked cursor resumes on the cursor route', async () => {
    stub({ jobs: [{ job: 'expiry-reminders', runs: [cursorRun] }, { job: 'expiry-reminders-prune', runs: [] }] });
    const v = toJobsView('inventory-godown-service', await getJobs('inventory-godown-service'));
    expect(sent().path).toBe('/inventory/jobs');
    expect(v.parkedCount).toBe(1);
    expect(v.jobs[0].runs[0]).toMatchObject({ rows: 120, cursors: 1, cursorsDone: 0, lagSeconds: 1500 });
    expect(v.jobs[0].runs[0].parked[0]).toMatchObject({ kind: 'cursor', key: '0', errorCode: 'P2034', resume: { kind: 'cursor', service: 'inventory-godown-service', runId: 'run-1', key: '0' } });
    stub({ runId: 'run-1', partition: 0, resumed: true });
    await expect(resumeParked(v.jobs[0].runs[0].parked[0].resume!)).resolves.toBeUndefined();
    expect(sent()).toMatchObject({ path: '/inventory/jobs/run-1/cursors/0/resume', method: 'POST' });
  });

  it('analytics answers { jobs } like the others; a chunk resumes on the chunk route; work no longer parked is a 409', async () => {
    const chunkRun = { ...cursorRun, id: 'run-9', job: 'sale_line_facts', runKey: 'backlog', cursors: [], chunks: { DONE: 40, PARKED: 1 }, parked: [{ kind: 'chunk', key: 'ord-0100', attempts: 5, lastErrorCode: 'TIMEOUT', parkedAt: null, alertedAt: null }] };
    stub({ jobs: [{ job: 'sale_line_facts', runs: [chunkRun] }] });
    const v = toJobsView('analytics-reporting-service', await getJobs('analytics-reporting-service'));
    expect(sent().path).toBe('/analytics/jobs');
    expect(v.jobs.map((j) => j.job)).toEqual(['sale_line_facts']);
    expect(v.jobs[0].runs[0].chunks).toEqual([{ status: 'DONE', count: 40 }, { status: 'PARKED', count: 1 }]);
    stub({ runId: 'run-9', startKey: 'ord-0100', resumed: true });
    await resumeParked(v.jobs[0].runs[0].parked[0].resume!);
    expect(sent().path).toBe('/analytics/jobs/run-9/chunks/ord-0100/resume');
    // Every service refuses work that is not parked with 409 NOT_PARKED, and work that is gone with 404
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: false, error: 'NOT_PARKED', message: 'Chunk ord-0100 of run run-9 is not parked' }), { status: 409, headers: { 'Content-Type': 'application/json' } }));
    const refused = await resumeParked(v.jobs[0].runs[0].parked[0].resume!).catch((e: Error) => e);
    expect(refused).toBeInstanceOf(ApiError);
    expect(resumeRefusal(refused as Error)).toMatch(/no longer parked/);
    expect(resumeRefusal(new ApiError({ status: 404, code: 'JOB_RUN_NOT_FOUND', message: 'x' }))).toMatch(/no longer there/);
    expect(resumeRefusal(new ApiError({ status: 500, code: 'X', message: 'x' }))).toBeNull();
  });

  it('notification\'s rows are null (nothing shown, not 0); each park resumes on its own broadcast or notice route', async () => {
    const answerOf: ApiJobs = {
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
              chunks: { PENDING: 2, IN_PROGRESS: 1 },
              lagSeconds: 75,
              parked: [
                { kind: 'cursor', key: 'ntf-1', companyId: 'CTL', attempts: 5, lastErrorCode: 'SMTP', parkedAt: '2026-11-23T04:00:00.000Z', alertedAt: '2026-11-23T04:00:00.000Z', resume: 'POST /notifications/ntf-1/resume' },
                { kind: 'cursor', key: 'ntc-7', companyId: 'FS', attempts: 5, lastErrorCode: 'SMTP', parkedAt: null, alertedAt: null, resume: 'POST /notices/ntc-7/resume' },
                { kind: 'cursor', key: 'odd', companyId: 'FS', attempts: 5, lastErrorCode: null, parkedAt: null, alertedAt: null, resume: 'DELETE /somewhere' },
              ],
              parkedMore: true,
            },
          ],
        },
      ],
    };
    const v = toJobsView('notification-email-service', answerOf);
    const run = v.jobs[0].runs[0];
    expect(run.rows).toBeNull();
    expect(run.lagSeconds).toBe(75);
    expect(run.parkedMore).toBe(true);
    expect(run.parked.map((p) => p.resume)).toEqual([{ kind: 'broadcast', id: 'ntf-1' }, { kind: 'notice', id: 'ntc-7' }, null]);
    stub({ id: 'ntf-1', job: 'notification_fanout', status: 'PENDING', resumed: true });
    await resumeParked(run.parked[0].resume!);
    expect(sent().path).toBe('/notifications/ntf-1/resume');
    stub({ id: 'ntc-7', job: 'notice_fanout', status: 'PENDING', resumed: true });
    await resumeParked(run.parked[1].resume!);
    expect(sent().path).toBe('/notices/ntc-7/resume');
  });

  it('a cursor or chunk park of another service never becomes a notification route', () => {
    expect(resumeTargetOf('inventory-godown-service', 'r', { kind: 'other', key: 'x', resume: null })).toBeNull();
  });
});

describe('A10: Possible claims (claims.dto.ts)', () => {
  it('never sends kind LOSS with tagged between (the service refuses the pair); the brand by its id', () => {
    expect(claimsQuery({ kind: 'LOSS', taggedFrom: '2026-11-01' })).toEqual({ taggedFrom: '2026-11-01' });
    expect(claimsQuery({ kind: 'TAGGED', brandId: 'brd-1', supplierId: 'sup-1', from: '2026-01-01', to: '2026-11-23' })).toEqual({ kind: 'TAGGED', brandId: 'brd-1', supplierId: 'sup-1', from: '2026-01-01', to: '2026-11-23' });
  });

  it('pages by the service\'s cursor, never by page', async () => {
    stub({
      id: 'CLAIMS',
      title: 'Possible claims',
      description: 'd',
      from: '2026-11-01',
      to: '2026-11-23',
      taggedFrom: null,
      taggedTo: null,
      asOf: '2026-11-23T05:00:00.000Z',
      columns: [{ key: 'date', label: 'Invoice date', kind: 'date' }],
      items: [],
      pagination: { limit: 50, totalItems: null },
      nextCursor: null,
      totals: null,
      summary: null,
      notes: [],
    });
    await getClaimsPage({ kind: 'LOSS' }, 'cur_1', 50);
    const s = sent();
    expect(s.path).toBe('/reports/CLAIMS');
    expect(s.query).toEqual({ kind: 'LOSS', limit: '50', cursor: 'cur_1' });
  });
});

describe('notifications: the stock and pricing categories', () => {
  it('knows STOCK and PRICING; an unknown category still reads as SYSTEM', () => {
    expect(NOTIFICATION_CATEGORIES).toEqual(expect.arrayContaining(['STOCK', 'PRICING', 'SYSTEM']));
    expect(toCategory('STOCK')).toBe('STOCK');
    expect(toCategory('PRICING')).toBe('PRICING');
    expect(toCategory('SOMETHING_NEW')).toBe('SYSTEM');
  });
});

describe('A6: a saved bill shows its rule; the admin screens\' batches show their lot', () => {
  const line = { poLineId: 'pol-1', itemId: 'i-1', itemName: 'Milk 1 L', uom: 'PCS', uomPrecision: 0, qty: 10, gstRate: 5, expectedQty: 10, expectedGstRate: 5 };

  it('carries each line\'s rule and reason from GET /payables/bills/:id (no cost in either); null before 0.1.0', () => {
    expect(toBillRowLine({ ...line, costRule: 'WHOLE_LOT', costRuleReason: 'Old cost was wrong' })).toMatchObject({ costRule: 'WHOLE_LOT', costRuleReason: 'Old cost was wrong', rate: null });
    expect(toBillRowLine(line)).toMatchObject({ costRule: null, costRuleReason: null });
  });

  it('says the rule in words, and the reason only when it is not AVERAGE', () => {
    expect(savedRuleWords('AVERAGE', 'ignored')).toBe('Lot cost: averaged into the lot.');
    expect(savedRuleWords('WHOLE_LOT', ' Old cost was wrong ')).toBe("Lot cost: the bill's rate for the whole lot. Why: Old cost was wrong");
    expect(savedRuleWords('SEPARATE_LOT', null)).toBe("Lot cost: a separate lot at the bill's rate.");
    expect(savedRuleWords(null, null)).toBeNull();
  });

  it('a stock-take count line keeps its lot (Supervisor > Stock-take)', () => {
    const [count] = toCounts([
      {
        id: 'cnt-1',
        countNo: 'SC-1',
        scheduleId: 'sch-1',
        name: 'Dairy',
        scopeText: 'Dairy',
        godown: { id: 'g-1', code: 'MAIN', name: 'Main' },
        dueDate: '2026-11-23',
        status: 'AWAITING_APPROVAL',
        assignedTo: 'usr-1',
        assigneeName: 'Anil',
        startedAt: '2026-11-23T04:00:00.000Z',
        lines: [{ id: 'l-1', batchId: 'b-1', batchNumber: 'B-77', lot: 2, expiryDate: '2026-12-01', itemId: 'i-1', itemName: 'Milk 1 L', uom: 'PCS', uomPrecision: 0, countedQty: 9, systemQty: 10, variance: -1 }],
      } as unknown as Parameters<typeof toCounts>[0][number],
    ]);
    expect(batchLabel(count.lines[0])).toBe('B-77 (lot 2)');
  });
});

describe('A6: the scan desk\'s convert-bill answers the cost rule, from procurement\'s preview just before converting', () => {
  const bill = {
    supplierId: 'sup-1',
    supplierBillNo: 'KCC-918',
    billDate: '2026-11-22',
    grnIds: ['grn-1'],
    lines: [
      { poLineId: 'pol-1', qty: 10, rate: 110, gstRate: 5 },
      { poLineId: 'pol-2', qty: 4, rate: 50, gstRate: 12 },
    ],
  };
  const previewLine = (poLineId: string, needsCostRule: boolean) => ({
    poLineId,
    itemId: `i-${poLineId}`,
    itemName: 'Milk 1 L',
    qty: 10,
    rate: 110,
    gstRate: 5,
    taxableAmount: 1100,
    cgstAmount: 27.5,
    sgstAmount: 27.5,
    igstAmount: 0,
    lineTotal: 1155,
    expectedQty: 10,
    expectedRate: 104,
    expectedGstRate: 5,
    needsCostRule,
    costRuleLots: needsCostRule ? [{ batchId: 'b-1', batchNumber: 'B-77', lot: 2 }] : [],
  });
  const preview = { isInterState: false, subtotal: 1300, cgstAmount: 0, sgstAmount: 0, igstAmount: 0, roundOff: 0, total: 1300, expectedTotal: 1240, flags: [], flagTexts: [], lines: [previewLine('pol-1', true), previewLine('pol-2', false)] };
  const run = (shown: Parameters<typeof convertWithCostRules>[1], choices: Parameters<typeof convertWithCostRules>[2]) =>
    convertWithCostRules(bill.lines, shown, choices, async () => costQuestionsOf((await previewBill(bill)).lines), (lines) => convertToBill('doc-1', { bill: { ...bill, lines }, lineMap: [{ lineNo: 1, poLineId: 'pol-1' }, { lineNo: 2, poLineId: 'pol-2' }], skipped: [] }));

  it('previews the same bill, then converts with the asked line\'s rule; the line with no question sends nothing', async () => {
    const asked = costQuestionsOf(preview.lines);
    stub(preview);
    fetchMock.mockResolvedValueOnce(answer({ createdBillId: 'pb-1', billRef: 'PB-00007/26-27', billStatus: 'MATCHED' }));
    const round = await run(asked, { 'pol-1': { rule: 'SEPARATE_LOT', reason: ' Supplier corrected the rate ' } });
    expect(round).toEqual({ kind: 'done', result: { billId: 'pb-1', billRef: 'PB-00007/26-27', billStatus: 'MATCHED' } });
    const [previewCall, convertCall] = fetchMock.mock.calls.map(([url, init]) => ({ path: new URL(url as string, 'http://test').pathname.replace(/^\/api/, ''), body: JSON.parse(String((init as RequestInit).body)) }));
    expect(previewCall.path).toBe('/payables/bills/preview');
    expect(previewCall.body).toMatchObject({ supplierId: 'sup-1', supplierBillNo: 'KCC-918', grnIds: ['grn-1'] });
    expect(convertCall.path).toBe('/documents/doc-1/convert-bill');
    expect(convertCall.body.bill.lines).toEqual([
      { poLineId: 'pol-1', qty: 10, rate: 110, gstRate: 5, costRule: 'SEPARATE_LOT', costRuleReason: 'Supplier corrected the rate' },
      { poLineId: 'pol-2', qty: 4, rate: 50, gstRate: 12 },
    ]);
  });

  it('AVERAGE, pre-selected, is sent alone, with no reason', async () => {
    stub(preview);
    fetchMock.mockResolvedValueOnce(answer({ createdBillId: 'pb-2', billRef: 'PB-00008/26-27', billStatus: 'MATCHED' }));
    await run(costQuestionsOf(preview.lines), {});
    expect(JSON.parse(String((fetchMock.mock.calls[1][1] as RequestInit).body)).bill.lines[0]).toEqual({ poLineId: 'pol-1', qty: 10, rate: 110, gstRate: 5, costRule: 'AVERAGE' });
  });

  it('a line the preview asks that was not shown yet, or a rule without its reason, stops before converting', async () => {
    stub(preview);
    expect(await run([], {})).toEqual({ kind: 'ask', questions: costQuestionsOf(preview.lines) });
    stub(preview);
    expect((await run(costQuestionsOf(preview.lines), { 'pol-1': { rule: 'WHOLE_LOT', reason: 'no' } })).kind).toBe('ask');
    // Only the two previews went out: nothing was converted
    expect(fetchMock.mock.calls.map(([url]) => new URL(url as string, 'http://test').pathname)).toEqual(['/api/payables/bills/preview', '/api/payables/bills/preview']);
  });

  it('the lots that cannot be read (503) stop it in words, and nothing is converted', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: false, error: 'DOWNSTREAM_UNAVAILABLE', message: 'Receipt lots is temporarily unavailable' }), { status: 503, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    const e = await run([], {}).catch((x: Error) => x);
    expect(costRuleRefusal(e as Error)).toMatch(/lot records cannot be read just now/);
    expect(fetchMock.mock.calls.every(([url]) => !String(url).includes('convert-bill'))).toBe(true);
  });
});
