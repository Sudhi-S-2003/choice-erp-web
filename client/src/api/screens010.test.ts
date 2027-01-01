// Web 0.1.0 (26 Nov 2026): the calls and the logic of the screens added for routes the web had none for. What each call sends
// and how its answer reads, with the shapes taken from the services' controllers and DTOs that day: auth's staff audit and
// account security, analytics' area catalogue and day-end figures, office cash reversal and the price jobs, the licence
// job's resume and a real recipient's values (notification), scan verify and link, the pick discrepancy log and the code
// lookup (inventory), a vehicle's history, the stop order and the manifest PDF (logistics).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { configureClient } from './client';
import { ApiError } from './errors';
import { getStaffAuditPage, staffAuditQuery, STAFF_AUDIT_ACTIONS, staffAuditActionLabel } from './staffAudit';
import { accountApi } from './staff';
import { getJobs, resumeParked, resumeTargetOf } from './jobs';
import { actionsOf, getActivityAreas, listSnapshots, snapshotFigures, snapshotQuery } from './snapshots';
import { getActivityPage } from './analytics';
import { reverseOfficeVoucher } from './receivables';
import { linkToExisting } from './scan';
import { discrepancyQuery, listDiscrepancies, lookupCode, lookupItem } from './godownLookups';
import { listVehicleHistory } from './vehicles';
import { resequenceTrip } from './logistics';
import { resolveVariables, resolvedRows } from './email';
import { byStopOrder, moveEntry, orderChanged, sequenceStops } from '../domain/stopOrder';
import { idParam, oneOf, rangeParam, withParam, withRange } from '../domain/listParams';
import { jobLabel, jobServiceOf, JOB_SERVICE_LABEL } from '../domain/jobs';
import { reverseRefusal } from '../modules/billing/OfficeCash';
import { linkRefusal } from '../modules/scan/LinkExisting';
import { canReorder } from '../modules/billing/StopOrder';
import { rememberedForgottenMessage } from '../modules/account/deviceList';

const JSON_TYPE = { 'Content-Type': 'application/json' };
const answer = (data: unknown) => new Response(JSON.stringify({ success: true, data }), { status: 200, headers: JSON_TYPE });
const refusal = (status: number, code: string, details: unknown = null) => new Response(JSON.stringify({ success: false, error: { code, message: 'Refused.', details } }), { status, headers: JSON_TYPE });
const fetchMock = vi.fn();
const calls = () =>
  (fetchMock.mock.calls as [string, RequestInit][]).map(([url, init]) => {
    const u = new URL(url, 'http://test');
    return { path: u.pathname.replace(/^\/api/, ''), query: Object.fromEntries(u.searchParams), method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined };
  });
const sent = () => calls()[calls().length - 1];
const stub = (...responses: Response[]) => {
  for (const r of responses) fetchMock.mockResolvedValueOnce(r);
  vi.stubGlobal('fetch', fetchMock);
};
const page = (items: unknown[], totalItems = items.length) => ({ items, pagination: { totalItems, totalPages: 1, currentPage: 1, limit: 25, hasNextPage: false, hasPrevPage: false }, nextCursor: null });

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  configureClient({ activeCompany: () => 'CTL' });
});
afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

describe('auth: the staff audit log and account security', () => {
  it('sends only the filters set, a known action, newest first', async () => {
    expect(staffAuditQuery({ action: 'NOT_AN_ACTION', actorId: '', from: '2026-11-01' }, { limit: 500, sortOrder: 'desc' })).toEqual({ limit: 100, actorId: undefined, action: undefined, from: '2026-11-01', to: undefined, sortOrder: 'desc' });
    // auth-staff-service's page 1 says `page`, not `currentPage` (its PaginationMeta; as staging answered on 13 Dec 2026)
    const row = { id: 'a1', companyId: null, action: 'ROLE_RENAMED', actorId: 'u1', actorRole: 'ADMIN', actorRoleName: 'Supervisor', orderId: null, tripId: null, detail: 'Billing to Counter', createdAt: '2026-11-26T05:00:00.000Z' };
    stub(answer({ items: [row], pagination: { page: 1, limit: 50, totalItems: 1, totalPages: 1, hasNextPage: false, hasPrevPage: false, totalCapped: false }, nextCursor: null }));
    const r = await getStaffAuditPage({ actorId: 'u1', action: 'ROLE_RENAMED', from: '2026-11-01', to: '2026-11-26' }, { limit: 50, sortOrder: 'desc' });
    // Page 1: neither a page nor a cursor (0.2.0 step 2a-2)
    expect(sent()).toMatchObject({ path: '/staff/audit', query: { actorId: 'u1', action: 'ROLE_RENAMED', from: '2026-11-01', to: '2026-11-26', limit: '50', sortOrder: 'desc' } });
    expect(sent().query).not.toHaveProperty('page');
    expect(sent().query).not.toHaveProperty('cursor');
    expect(r.pagination).toMatchObject({ totalItems: 1 });
    expect(r.items[0].actorRoleName).toBe('Supervisor');
  });

  it('a later page sends its cursor only, with the order asked', async () => {
    stub(answer({ items: [], pagination: { limit: 25, totalItems: null }, nextCursor: null }));
    const r = await getStaffAuditPage({}, { cursor: 'c2', limit: 25, sortOrder: 'asc' });
    expect(sent().query).toMatchObject({ cursor: 'c2', limit: '25', sortOrder: 'asc' });
    expect(sent().query).not.toHaveProperty('page');
    expect(r.nextCursor).toBeNull();
  });

  it('names all 43 actions of the service (36, the six of the staff groups since 0.2.0 part 3, and the godowns of a person since 0.5.0), and an unknown one as it came', () => {
    expect(STAFF_AUDIT_ACTIONS).toHaveLength(43);
    expect(staffAuditActionLabel('STAFF_GROUP_MEMBERS_ADDED')).toBe('People added to a staff group');
    expect(staffAuditActionLabel('STAFF_LEFT')).toBe('Left the company');
    expect(staffAuditActionLabel('HANDOVER_FORCED')).toBe('Handover forced');
    expect(staffAuditActionLabel('SOMETHING_NEW')).toBe('SOMETHING_NEW');
  });

  it('signs out everywhere and forgets remembered devices on their own routes', async () => {
    stub(answer({ success: true, revokedCount: 3, message: 'All sessions revoked. Please log in again.' }), answer({ success: true, revokedCount: 2, message: 'x', revokedAt: '2026-11-26T05:00:00.000Z' }));
    await accountApi.revokeAll();
    expect(sent()).toMatchObject({ path: '/auth/sessions/revoke-all', method: 'POST' });
    const r = await accountApi.forgetRememberedDevices();
    expect(sent()).toMatchObject({ path: '/auth/remember-me/revoke-all', method: 'POST', body: {} });
    expect(rememberedForgottenMessage(r.revokedCount)).toBe('Forgot 2 remembered devices.');
    expect(rememberedForgottenMessage(0)).toBe('No device was remembered.');
    expect(rememberedForgottenMessage(1)).toBe('Forgot 1 remembered device.');
  });
});

describe('jobs: the price jobs card and the licence reminders resume', () => {
  const run = (parked: unknown[]) => ({ id: 'run-7', job: 'customer-price-daily', runKey: '2026-11-26', status: 'RUNNING', startedAt: null, finishedAt: null, rows: 4, cursors: [], chunks: {}, parked });

  it('reads customer-receivables on GET /customer-price-jobs; its parked cursor resumes on its cursor route', async () => {
    stub(answer({ jobs: [{ job: 'customer-price-daily', runs: [run([{ kind: 'cursor', key: 0, attempts: 5 }])] }] }), answer({ runId: 'run-7', partition: '0', resumed: true }));
    await getJobs('customer-receivables-service');
    expect(sent().path).toBe('/customer-price-jobs');
    const t = resumeTargetOf('customer-receivables-service', 'run-7', { kind: 'cursor', key: 0, resume: null });
    expect(t).toEqual({ kind: 'cursor', service: 'customer-receivables-service', runId: 'run-7', key: '0' });
    await resumeParked(t!);
    expect(sent()).toMatchObject({ path: '/customer-price-jobs/run-7/cursors/0/resume', method: 'POST' });
    // No chunk route on this service
    expect(resumeTargetOf('customer-receivables-service', 'run-7', { kind: 'chunk', key: 'x', resume: null })).toBeNull();
  });

  it('reads a licence reminder park’s own route as a cursor of that run', async () => {
    const t = resumeTargetOf('notification-email-service', 'ignored', { kind: 'cursor', key: 0, resume: 'POST /notifications/jobs/run-lic/cursors/0/resume' });
    expect(t).toEqual({ kind: 'cursor', service: 'notification-email-service', runId: 'run-lic', key: '0' });
    stub(answer({ runId: 'run-lic', partition: 0, resumed: true }));
    await resumeParked(t!);
    expect(sent().path).toBe('/notifications/jobs/run-lic/cursors/0/resume');
    // The broadcast and notice parks still read as before
    expect(resumeTargetOf('notification-email-service', 'q', { kind: 'cursor', key: 'ntf-1', resume: 'POST /notifications/ntf-1/resume' })).toEqual({ kind: 'broadcast', id: 'ntf-1' });
  });

  it('names the service and its jobs; ?service=customer picks it', () => {
    expect(jobServiceOf('customer')).toBe('customer-receivables-service');
    expect(JOB_SERVICE_LABEL['customer-receivables-service']).toBe('Customer prices');
    expect(jobLabel('licence_reminders')).toMatch(/Licence/);
  });
});

describe('analytics: the activity catalogue and day-end figures', () => {
  const catalogue = { areas: [{ key: 'ORDERS', label: 'Orders' }, { key: 'CASH', label: 'Cash & counter' }], actions: [{ action: 'SUBMITTED', label: 'Submitted to godown', area: 'ORDERS' }, { action: 'DRAFT_SAVED', label: 'Draft saved', area: 'ORDERS' }, { action: 'COUNTER_CLOSED', label: 'Counter closed', area: 'CASH' }] };

  it('reads the catalogue and offers an area’s actions by label; the log sends the action', async () => {
    stub(answer(catalogue));
    const c = await getActivityAreas();
    expect(sent().path).toBe('/activity/areas');
    expect(actionsOf(c, 'ORDERS').map((a) => a.action)).toEqual(['DRAFT_SAVED', 'SUBMITTED']);
    expect(actionsOf(c, undefined)).toHaveLength(3);
    expect(actionsOf(undefined, 'ORDERS')).toEqual([]);
    stub(answer({ ...page([]), total: 0, totalCapped: false, byArea: null }));
    await getActivityPage({ area: 'ORDERS', action: 'SUBMITTED' }, { limit: 50, sortBy: 'at', sortOrder: 'desc' });
    expect(sent().query).toMatchObject({ area: 'ORDERS', action: 'SUBMITTED', limit: '50', sortOrder: 'desc' });
    // The route has one order (by time): only its direction is sent
    expect(sent().query).not.toHaveProperty('sortBy');
    expect(sent().query).not.toHaveProperty('page');
    expect(sent().query).not.toHaveProperty('cursor');
    stub(answer({ items: [], pagination: { limit: 50, totalItems: null }, nextCursor: null, total: null, totalCapped: false, byArea: null }));
    await getActivityPage({ area: 'ORDERS' }, { cursor: 'c2', limit: 50, sortBy: 'at', sortOrder: 'asc' });
    expect(sent().query).toMatchObject({ cursor: 'c2', sortOrder: 'asc' });
    expect(sent().query).not.toHaveProperty('page');
  });

  it('asks day-end figures with only the filters set', async () => {
    expect(snapshotQuery({ reportType: '', from: '', to: '2026-11-25' }, { limit: 10 })).toEqual({ limit: 10, reportType: undefined, from: undefined, to: '2026-11-25' });
    stub(answer(page([{ id: 's1', snapshotDate: '2026-11-25', reportType: 'KPIS', salesBasis: 'NET', payload: {}, asOf: '2026-11-25T18:00:00.000Z' }])));
    const r = await listSnapshots({ reportType: 'KPIS' }, { limit: 10 });
    expect(sent()).toMatchObject({ path: '/analytics/snapshots', query: { reportType: 'KPIS' } });
    expect(r.items[0].salesBasis).toBe('NET');
  });

  it('shows a day’s figures by type; a figure the row lacks is left out, never zero', () => {
    const kpis = snapshotFigures('KPIS', { kpis: { salesToday: 125000, invoicesToday: 12 }, cash: { officeBalance: 40000 } });
    expect(kpis).toEqual([
      { label: 'Sales', value: 125000, kind: 'amount' },
      { label: 'Invoices', value: 12, kind: 'count' },
      { label: 'Office cash', value: 40000, kind: 'amount' },
    ]);
    expect(snapshotFigures('AGEING', { ageing: [{ key: 'CURRENT', label: 'Not yet due', amount: 1000, bills: 2 }, { label: 'Bad row' }] })).toEqual([{ label: 'Not yet due', value: 1000, kind: 'amount' }]);
    expect(snapshotFigures('STOCK_VALUE', { godowns: [{ godown: { id: 'g1', name: 'Main' }, stockValue: 500 }] })).toEqual([{ label: 'Main', value: 500, kind: 'amount' }]);
    expect(snapshotFigures('MARGIN', { marginToday: { revenue: 100, cost: 80, margin: 20, pct: 20 } }).map((f) => f.label)).toEqual(['Sales', 'Cost', 'Margin', 'Margin %']);
    expect(snapshotFigures('UNKNOWN', {})).toEqual([]);
    expect(snapshotFigures('KPIS', null)).toEqual([]);
  });
});

describe('customer-receivables: reversing an office cash voucher', () => {
  it('sends the reason with a request id, and says the refusals in words', async () => {
    stub(answer({ voucherType: 'MD', id: 'cmd-1', voucherNo: 'CMD-0007', amount: 5000, reversedAt: '2026-11-26T06:00:00.000Z', reversedBy: 'u1', reversalReason: 'Typed twice' }));
    const r = await reverseOfficeVoucher('cmd-1', '  Typed twice ', 'rev-form-1');
    expect(sent()).toMatchObject({ path: '/office-cash/cmd-1/reverse', method: 'POST', body: { reason: 'Typed twice' } });
    expect(sent().body.sourceRequestId).toBe('rev-form-1'); // the form's own key (0.2.0 F6)
    expect(r.voucherNo).toBe('CMD-0007');
    expect(reverseRefusal(new ApiError({ status: 409, code: 'ALREADY_REVERSED', message: 'x' }))).toMatch(/reversed already/);
    expect(reverseRefusal(new ApiError({ status: 409, code: 'OFFICE_CASH_SHORT', message: 'x' }))).toMatch(/below zero/);
    expect(reverseRefusal(new ApiError({ status: 500, code: 'X', message: 'x' }))).toBeNull();
  });
});

describe('document-scan: linking a scan to an entry made already', () => {
  const doc = { id: 'doc-1', docNo: 'SCN-1', documentType: 'CUSTOMER_ORDER', status: 'LINKED_TO_TRANSACTION', fileName: 'a.jpg', mimeType: 'image/jpeg', readerSimulated: false, ocrAttempts: 1, workingData: { lineItems: [] }, uploadedBy: 'u1', createdAt: '2026-11-26T05:00:00.000Z', references: [{ referenceType: 'ORDER', referenceId: 'ord-9' }] };

  it('verifies first, then links to the chosen record', async () => {
    stub(answer({ ...doc, status: 'VERIFIED' }), answer(doc));
    await linkToExisting('doc-1', false, { referenceType: 'ORDER', referenceId: 'ord-9' });
    expect(calls().map((c) => `${c.method} ${c.path}`)).toEqual(['POST /documents/doc-1/verify', 'POST /documents/doc-1/link']);
    expect(sent().body).toEqual({ references: [{ referenceType: 'ORDER', referenceId: 'ord-9' }] });
  });

  it('links straight away when it was verified already; a refusal is said in words', async () => {
    stub(answer(doc));
    await linkToExisting('doc-1', true, { referenceType: 'PURCHASE_BILL', referenceId: 'bill-2' });
    expect(calls().map((c) => c.path)).toEqual(['/documents/doc-1/link']);
    expect(linkRefusal(new ApiError({ status: 422, code: 'VERIFICATION_INCOMPLETE', message: 'x', details: { missing: ['invoiceNumber', 'vendorGstin'] } }))).toMatch(/invoiceNumber, vendorGstin/);
    expect(linkRefusal(new ApiError({ status: 409, code: 'DUPLICATE_INVOICE', message: 'x' }))).toMatch(/another scan/);
  });
});

describe('inventory: the discrepancy log and the code lookup', () => {
  it('sends the log’s filters, newest checked first', async () => {
    expect(discrepancyQuery({ reason: '', search: '  ', godownId: 'g1' }, { cursor: 'c2', limit: 25 })).toMatchObject({ cursor: 'c2', reason: undefined, search: undefined, godownId: 'g1', sortBy: 'verifiedAt', sortOrder: 'desc' });
    stub(answer(page([{ id: 'd1', orderId: 'o1', orderNo: 'ORD-1', customerName: 'Hotel', itemId: 'i1', sku: 'S1', itemName: 'Rice', godownId: 'g1', batchNumber: 'B1', lot: 1, pickedBatchNumber: null, pickedLot: null, requestedQty: 10, verifiedQty: 8, discrepancyQty: 2, reason: 'SHORTAGE', reasonLabel: 'Insufficient Physical Stock', notes: null, verifiedBy: 'u2', verifiedAt: '2026-11-26T05:00:00.000Z' }])));
    const r = await listDiscrepancies({ reason: 'SHORTAGE', search: 'ORD-1', from: '2026-11-01', to: '2026-11-26' }, { limit: 25, sortOrder: 'asc' });
    expect(sent()).toMatchObject({ path: '/inventory/discrepancies', query: { reason: 'SHORTAGE', search: 'ORD-1', from: '2026-11-01', to: '2026-11-26', sortBy: 'verifiedAt', sortOrder: 'asc' } });
    // Page 1 (0.2.0 step 2a-2): neither a page nor a cursor
    expect(sent().query).not.toHaveProperty('page');
    expect(sent().query).not.toHaveProperty('cursor');
    expect(r).toMatchObject({ total: 1, capped: false, nextCursor: null });
    expect(r.rows[0].discrepancyQty).toBe(2);
  });

  it('looks a code up once, cleaned; no match is null, not an error', async () => {
    expect(lookupCode(' 8901234567890\n')).toBe('8901234567890');
    stub(answer({ id: 'i1', sku: 'RICE-25', barcode: '8901234567890', name: 'Rice 25 kg', batches: [] }), refusal(404, 'ITEM_NOT_FOUND'));
    const hit = await lookupItem('8901234567890');
    expect(sent()).toMatchObject({ path: '/inventory/items/lookup', query: { code: '8901234567890' } });
    expect(hit?.sku).toBe('RICE-25');
    await expect(lookupItem('ZZZ')).resolves.toBeNull();
  });
});

describe('logistics: a vehicle’s history and the stop order', () => {
  it('asks the history with its kind and dates', async () => {
    stub(answer(page([{ id: 'h1', eventType: 'RELOCATED', tripId: null, tripNumber: null, fromYard: 'North', toYard: 'South', odometer: 120400, reason: 'Parking', byUserId: 'u1', at: '2026-11-26T05:00:00.000Z' }])));
    await listVehicleHistory('veh-1', { eventType: 'RELOCATED', from: '2026-11-01' }, { limit: 10 });
    expect(sent()).toMatchObject({ path: '/fleet/vehicles/veh-1/history', query: { eventType: 'RELOCATED', from: '2026-11-01', sortOrder: 'desc' } });
  });

  it('puts the stops in the new order, numbered from 1, with the reason only when given', async () => {
    stub(answer({ tripId: 't1' }), answer({ tripId: 't1' }));
    await resequenceTrip('t1', sequenceStops(['o3', 'o1', 'o2']), ' Customer asked ');
    expect(sent()).toMatchObject({ path: '/dispatch/trips/t1/sequence', method: 'PUT', body: { stops: [{ orderId: 'o3', priority: 1 }, { orderId: 'o1', priority: 2 }, { orderId: 'o2', priority: 3 }], reason: 'Customer asked' } });
    await resequenceTrip('t1', sequenceStops(['o1']), '  ');
    expect(sent().body).toEqual({ stops: [{ orderId: 'o1', priority: 1 }] });
  });

  it('moves a stop, keeps the list when nothing moves, and orders by the trip’s places', () => {
    const list = ['a', 'b', 'c', 'd'];
    expect(moveEntry(list, 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveEntry(list, 3, -5)).toEqual(['d', 'a', 'b', 'c']);
    expect(moveEntry(list, 1, 1)).toBe(list);
    expect(orderChanged(list, ['a', 'b', 'c', 'd'])).toBe(false);
    expect(orderChanged(list, moveEntry(list, 0, 1))).toBe(true);
    expect(byStopOrder([{ id: 'x', tripStopPriority: 2 }, { id: 'y', tripStopPriority: null }, { id: 'z', tripStopPriority: 1 }])).toEqual(['z', 'x', 'y']);
  });

  it('lets billing reorder before the road, and only the supervisor on it', () => {
    expect(canReorder('LOADING', { sequence: true, onRoad: false })).toBe(true);
    expect(canReorder('OUT_FOR_DELIVERY', { sequence: true, onRoad: false })).toBe(false);
    expect(canReorder('OUT_FOR_DELIVERY', { sequence: true, onRoad: true })).toBe(true);
    expect(canReorder('TRIP_CLOSED', { sequence: true, onRoad: true })).toBe(false);
    expect(canReorder('LOADING', { sequence: false, onRoad: true })).toBe(false);
  });
});

describe('notification: a real recipient’s values', () => {
  it('sends the audience with the right recipient field, and lists the values', async () => {
    stub(answer({ values: { customer: { name: 'Hotel Sea View', gstin: '' }, company: { name: 'Choice' } }, warnings: [{ path: 'customer.gstin', rule: 'EMPTY', message: 'No GSTIN' }] }));
    const r = await resolveVariables('CUSTOMER', 'cust-1');
    expect(sent()).toMatchObject({ path: '/email/variables/resolve', method: 'POST', body: { audience: 'CUSTOMER', to: { customerId: 'cust-1' } } });
    expect(resolvedRows(r)).toEqual([
      { path: 'customer.name', value: 'Hotel Sea View' },
      { path: 'customer.gstin', value: '' },
      { path: 'company.name', value: 'Choice' },
    ]);
    stub(answer({ values: {}, warnings: [] }));
    await resolveVariables('STAFF', 'u1');
    expect(sent().body).toEqual({ audience: 'STAFF', to: { userId: 'u1' } });
  });
});

describe('the address-bar filters', () => {
  it('sets and clears a value, a range, and refuses what is not a day, an id or a choice', () => {
    const p = withRange(withParam(new URLSearchParams('view=log'), 'reason', 'SHORTAGE'), { from: '2026-11-01', to: '' });
    expect(p.toString()).toBe('view=log&reason=SHORTAGE&from=2026-11-01');
    expect(withParam(p, 'reason', '').has('reason')).toBe(false);
    expect(rangeParam(new URLSearchParams('from=2026-11-01&to=yesterday'))).toEqual({ from: '2026-11-01', to: '' });
    expect(idParam(new URLSearchParams('actor=u 1'), 'actor')).toBe('');
    expect(idParam(new URLSearchParams('actor=usr_1'), 'actor')).toBe('usr_1');
    expect(oneOf(new URLSearchParams('type=MARGIN'), 'type', ['KPIS', 'AGEING'] as const)).toBe('');
  });
});
