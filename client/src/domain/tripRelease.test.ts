import { describe, expect, it } from 'vitest';
import { ApiError } from '../api/errors';
import { toStopDocuments } from '../api/logisticsViews';
import { expiredOnStops, extendWords, keptInvoices, keptInvoiceWords, releasedWords, releaseHeldWords, revokeRefusalWords, revokeWords, tripReleaseWords } from './tripRelease';
import type { StopDocuments } from './views';

// 0.2.0 step 5-11b (D2-60): the loading bay's words for an expired e-Way Bill, an order invoiced by an earlier release attempt, and
// the revoke of an invoiced order
const NOW = new Date('2026-12-09T06:00:00Z');
const doc = (over: Partial<StopDocuments> = {}): StopDocuments => ({ invoiceNo: 'CW-00001/26-27', irn: null, ewbNo: '331000000001', ewayBillNeeded: true, ewayStatus: 'ACTIVE', ...over });
const orders = [
  { id: 'o1', orderNo: 'SO-1', invoiceNo: 'CW-00001/26-27' },
  { id: 'o2', orderNo: 'SO-2', invoiceNo: 'CW-00002/26-27' },
  { id: 'o3', orderNo: 'SO-3', invoiceNo: null },
];

describe('expired e-Way Bills on the loading bay', () => {
  it('names only the stops the board marks expired, and whether the extend window is still open now', () => {
    const docs = {
      o1: doc({ ewayExpired: true, ewayBillId: 'w1', ewayValidUpto: '2026-12-09T02:00:00Z', ewayExtendableUntil: '2026-12-09T10:00:00Z' }),
      o2: doc({ ewayExpired: true, ewayBillId: 'w2', ewbNo: '331000000002', ewayValidUpto: '2026-12-08T18:00:00Z', ewayExtendableUntil: '2026-12-09T02:00:00Z' }),
      o3: doc({ ewayExpired: false }),
    };
    const expired = expiredOnStops(orders, docs, NOW);
    expect(expired.map((x) => [x.orderId, x.ewayBillId, x.canExtend])).toEqual([
      ['o1', 'w1', true],
      ['o2', 'w2', false],
    ]);
    expect(extendWords(expired[0])).toMatch(/^Extend by 09 Dec/);
    expect(extendWords(expired[1])).toBe('Past the 8-hour window: revoke it from this trip');
    const held = releaseHeldWords(expired)!;
    expect(held).toMatch(/^Release held\. SO-1: its e-Way Bill 3310 0000 0001 expired on 09 Dec[^;]*; extend it by 09 Dec[^;]*, or revoke the order\. SO-2: /);
    expect(held).toMatch(/SO-2: .* it can no longer be extended, so revoke the order: it goes back to the depot with its invoice \(a new e-Way Bill cannot be made for the same invoice\)\.$/);
  });

  it('holds nothing when no stop is expired, or the service is older and says nothing', () => {
    expect(releaseHeldWords(expiredOnStops(orders, { o1: doc() }, NOW))).toBeNull();
    expect(expiredOnStops(orders, {}, NOW)).toEqual([]);
  });

  it('reads the new board fields, and leaves them empty from an older service', () => {
    const base = { invoiceNo: 'CW-1', invoicedAt: null, irn: null, ewbNo: '1', ewayBillNeeded: true, ewayStatus: 'ACTIVE' };
    expect(toStopDocuments({ ...base, ewayBillId: 'w1', ewayValidUpto: 'a', ewayExtendableUntil: 'b', ewayExpired: true, invoicedByEarlierAttempt: true })).toMatchObject({ ewayBillId: 'w1', ewayExpired: true, invoicedByEarlierAttempt: true });
    expect(toStopDocuments(base)).toMatchObject({ ewayBillId: null, ewayExpired: null, invoicedByEarlierAttempt: false });
  });
});

describe('invoices a trip keeps', () => {
  const invoiced = (o: { invoiceNo?: string | null }) => !!o.invoiceNo;
  it('counts an order an earlier release attempt invoiced apart from the returned orders', () => {
    const kept = keptInvoices(orders, { o1: doc({ invoicedByEarlierAttempt: true }), o2: doc() }, invoiced);
    expect(kept).toEqual({ returned: 1, earlier: 1 });
    expect(keptInvoiceWords(kept)).toBe('1 returned order keep their invoice; their e-Way Bill Part B moves to this vehicle. 1 order invoiced by an earlier release attempt keeps its invoice and e-Way Bill; no new invoice.');
    expect(keptInvoiceWords({ returned: 0, earlier: 0 })).toBe('');
  });

  it('the one release toast counts new invoices, returned orders and earlier attempts apart', () => {
    const words = releasedWords({
      tripNumber: 'TRIP-1',
      vehicleReg: 'KL-01-AB-1234',
      generatedInvoices: [
        { orderId: 'o1', invoiceNo: 'CW-1', irn: 'IRN', ewbNo: '1' },
        { orderId: 'o2', invoiceNo: 'CW-2', irn: null, ewbNo: '2', reused: true },
        { orderId: 'o3', invoiceNo: 'CW-3', irn: 'IRN3', ewbNo: '3', earlierAttempt: true },
      ],
    });
    expect(words).toBe('TRIP-1 released on KL-01-AB-1234: 1 invoice, 1 e-Invoice, 1 e-Way Bill; 1 returned order keep their invoice, e-Way Bill Part B updated; 1 order invoiced by an earlier release attempt went out on that invoice. The driver can start.');
  });
});

describe('refusals in words', () => {
  const refused = (code: string, details: unknown = null, message = 'The service said so.') => new ApiError({ status: 409, code, message, details });

  it('an expired e-Way Bill on release: each stop and its way out, and that nothing new was invoiced', () => {
    const e = refused('EWAY_BILL_EXPIRED_ON_STOP', {
      stops: [{ stopId: 's1', orderId: 'o1', orderNo: 'SO-1', invoiceNo: 'CW-1', ewayBillId: 'w1', ewbNo: '331000000001', validUpto: '2026-12-08T18:00:00Z', extendableUntil: '2026-12-09T02:00:00Z', canExtend: false }],
    });
    const w = tripReleaseWords(e)!;
    expect(w).toMatch(/^Not released; nothing new was invoiced\. SO-1: its e-Way Bill 3310 0000 0001 expired on .* it can no longer be extended, so revoke the order/);
    expect(w).not.toMatch(/started/);
    expect(tripReleaseWords(refused('EWAY_BILL_EXPIRED_ON_STOP', {}))).toBe('The service said so.');
  });

  it('a release already on its way, and a trip changed meanwhile, never say the trip started', () => {
    expect(tripReleaseWords(refused('TRIP_RELEASING'))).toMatch(/being released already/);
    expect(tripReleaseWords(refused('TRIP_INVALID_STATE', null, 'TRIP-1 was released or changed meanwhile; reload it and try again.'))).toBe('TRIP-1 was released or changed meanwhile; reload it and try again. Nothing was released by this click.');
    expect(tripReleaseWords(refused('SOMETHING_ELSE'))).toBeNull();
    expect(tripReleaseWords(new Error('x'))).toBeNull();
  });

  it('the revoke: an invoiced order goes back to the depot with its invoice, an uninvoiced one to staging', () => {
    const o = { id: 'o1', orderNo: 'SO-1', invoiceNo: 'CW-1', customerName: 'A shop' };
    expect(revokeWords(o, true).message).toBe('A shop. It is invoiced as CW-1: it goes back to the depot with that invoice, never deleted or used again. Send it out again later, or settle it with a credit note.');
    expect(revokeWords(o, true).done).toBe('SO-1 revoked from the truck; back at the depot, still invoiced as CW-1.');
    expect(revokeWords({ ...o, invoiceNo: null }, false).done).toBe('SO-1 revoked from the truck; back in dispatch staging.');
    expect(revokeRefusalWords(refused('TRIP_RELEASING'))).toMatch(/being released/);
    expect(revokeRefusalWords(refused('ORDER_ALREADY_INVOICED'))).toBeNull();
  });
});

// One order, one invoice per godown
describe('an order on the bay with two invoices', () => {
  const invoice = (partNo: number, invoiceNo: string | null) => ({ docId: `d${partNo}`, partNo, partCount: 2, godownId: null, godownName: null, invoiceNo, value: 1, irn: null, ewbNo: null });
  const o = { id: 'o1', orderNo: 'SO-1', invoiceNo: 'CW-1', customerName: 'A shop' };

  it('the revoke names both, and both go back with it', () => {
    const words = revokeWords({ ...o, invoices: [invoice(1, 'CW-1'), invoice(2, 'CW-2')] }, true);
    expect(words.message).toContain('It is invoiced as CW-1, CW-2: it goes back to the depot with those invoices');
    expect(words.done).toBe('SO-1 revoked from the truck; back at the depot, still invoiced as CW-1, CW-2.');
    expect(revokeWords({ ...o, invoiceNo: null, invoices: [invoice(1, null), invoice(2, null)] }, true).done).toContain('still invoiced as 2 invoices (numbers pending from Tally).');
  });

  it('a release counts every new invoice, and a returned order once', () => {
    const said = releasedWords({
      tripNumber: 'TRIP-1',
      vehicleReg: 'KL-01',
      generatedInvoices: [
        { orderId: 'o1', invoiceNo: 'CW-1', irn: 'I1', ewbNo: '1' },
        { orderId: 'o1', invoiceNo: 'CW-2', irn: 'I2', ewbNo: '2' },
        { orderId: 'o2', invoiceNo: 'CW-3', irn: null, ewbNo: '3', reused: true },
        { orderId: 'o2', invoiceNo: 'CW-4', irn: null, ewbNo: '4', reused: true },
      ],
    });
    expect(said).toContain('2 invoices, 2 e-Invoices, 2 e-Way Bills; 1 returned order keep their invoice');
  });
});
