import { describe, expect, it } from 'vitest';
import { ApiError } from '../api/errors';
import {
  einvoiceCancelWindow,
  ewayCancelWindow,
  ewayExtendWindow,
  ewayVehicleState,
  readGstr2bFile,
  remarkProblem,
  statutoryViewOf,
  statutoryWords,
  hasSampleTimes,
  placeProblem,
  vehicleProblem,
  withStatutoryParam,
} from './statutory';

const H = 60 * 60 * 1000;
const t0 = new Date('2026-11-26T06:00:00.000Z');
const ago = (h: number) => new Date(t0.getTime() - h * H).toISOString();

describe('windows', () => {
  it('an IRN cancels within 24 hours of its acknowledgement, and not over a live e-Way Bill', () => {
    const e = { status: 'GENERATED', irn: 'x', ackDate: ago(23) };
    expect(einvoiceCancelWindow(e, t0).open).toBe(true);
    expect(einvoiceCancelWindow({ ...e, ackDate: ago(25) }, t0)).toMatchObject({ open: false });
    expect(einvoiceCancelWindow({ ...e, ewayBillLive: true, ewbNo: '321' }, t0).why).toContain('321');
    expect(einvoiceCancelWindow({ ...e, status: 'PENDING_RETRY' }, t0).open).toBe(false);
  });

  it('an e-Way Bill cancels within 24 hours of generation, extends 8 hours either side of expiry', () => {
    const w = { status: 'ACTIVE', ewbNo: '321', generatedAt: ago(2), validUpto: new Date(t0.getTime() + 9 * H).toISOString() };
    expect(ewayCancelWindow(w, t0).open).toBe(true);
    expect(ewayCancelWindow({ ...w, generatedAt: ago(30) }, t0).open).toBe(false);
    expect(ewayExtendWindow(w, t0)).toMatchObject({ open: false });
    expect(ewayExtendWindow({ ...w, validUpto: new Date(t0.getTime() + 7 * H).toISOString() }, t0).open).toBe(true);
    expect(ewayExtendWindow({ ...w, status: 'EXPIRED', validUpto: ago(7) }, t0).open).toBe(true);
    expect(ewayExtendWindow({ ...w, status: 'EXPIRED', validUpto: ago(9) }, t0).open).toBe(false);
  });

  it('Part B: local while the number is pending, refused once expired or cancelled', () => {
    expect(ewayVehicleState({ status: 'PENDING_RETRY' }, t0)).toMatchObject({ open: true, local: true });
    expect(ewayVehicleState({ status: 'ACTIVE', ewbNo: '1', validUpto: ago(1) }, t0).open).toBe(false);
    expect(ewayVehicleState({ status: 'PART_A', ewbNo: '1', validUpto: null }, t0)).toMatchObject({ open: true, local: false });
    expect(ewayVehicleState({ status: 'CANCELLED', ewbNo: '1' }, t0).open).toBe(false);
  });

  it('checks remarks and vehicle numbers as the service does', () => {
    expect(remarkProblem('  ', true)).not.toBeNull();
    expect(remarkProblem('', false)).toBeNull();
    expect(remarkProblem('x'.repeat(101), false)).toContain('100');
    expect(vehicleProblem('KL 07 AB-1234')).toBeNull();
    expect(vehicleProblem('---')).not.toBeNull();
    expect(vehicleProblem('KL07/AB')).not.toBeNull();
  });

  it('holds a change the portal hears of to what the portal takes: 7 to 15 letters and figures, 50 of the remark and the place', () => {
    expect(vehicleProblem('KL 1 A')).toBeNull();
    expect(vehicleProblem('KL 1 A', true)).toContain('7 to 15');
    expect(vehicleProblem('KL-07-AB-1234', true)).toBeNull();
    expect(vehicleProblem('KL07AB1234567890', true)).toContain('now 16');
    expect(remarkProblem('x'.repeat(50), false, 50)).toBeNull();
    expect(remarkProblem('x'.repeat(51), false, 50)).toContain('50');
    expect(placeProblem(' Kollam ')).toBeNull();
    expect(placeProblem('  ')).not.toBeNull();
    expect(placeProblem('x'.repeat(51))).toContain('50');
  });

  it('knows a test document by the test portal\'s times, from before the invoice was made', () => {
    const d = { isSandbox: true, invoicedAt: ago(1) };
    expect(hasSampleTimes(d, ago(500))).toBe(true);
    expect(hasSampleTimes(d, ago(0))).toBe(false);
    expect(hasSampleTimes({ ...d, isSandbox: false }, ago(500))).toBe(false);
    expect(hasSampleTimes(d, null)).toBe(false);
  });
});

describe('refusals in words', () => {
  it('names the e-Way Bill in the way, and leaves other codes to the server', () => {
    expect(statutoryWords(new ApiError({ status: 409, code: 'EINVOICE_HAS_ACTIVE_EWAY_BILL', message: 'x', details: { ewbNo: '321' } }))).toContain('(321)');
    expect(statutoryWords(new ApiError({ status: 422, code: 'EINVOICE_CANCEL_WINDOW_EXPIRED', message: 'x' }))).toContain('credit note');
    expect(statutoryWords(new ApiError({ status: 409, code: 'INVOICE_BILLED', message: 'x' }))).toBeNull();
    expect(statutoryWords(new Error('plain'))).toBeNull();
  });
});

describe('the GSTR-2B file', () => {
  const portal = {
    data: {
      gstin: '32AAACC1234D1Z5',
      rtnprd: '102026',
      docdata: {
        b2b: [
          {
            ctin: '33abcde1234f1z5',
            trdnm: 'Supplier A',
            inv: [
              { inum: 'S-1', dt: '05-10-2026', val: 2360, itcavl: 'Y', items: [{ rt: 18, txval: 1000, igst: 180, cgst: 0, sgst: 0, cess: 0 }, { rt: 18, txval: 1000, igst: 180, cgst: 0, sgst: 0, cess: 0 }] },
              { inum: 'S-2', dt: '06-10-2026', val: 118, itcavl: 'N', items: [{ rt: 18, txval: 100, igst: 0, cgst: 9, sgst: 9 }] },
              { inum: 'S-3', dt: 'not a date', val: 1, items: [] },
            ],
          },
        ],
        cdnr: [{ ctin: 'X', nt: [{}, {}] }],
      },
    },
  };

  it('reads the portal JSON: rate lines added per invoice, its month, what is left out and why', () => {
    const r = readGstr2bFile(JSON.stringify(portal));
    expect(r.period).toBe('2026-10');
    expect(r.rows).toHaveLength(2);
    expect(r.rows[0]).toMatchObject({ supplierGstin: '33ABCDE1234F1Z5', invoiceDate: '2026-10-05', taxableValue: 2000, igst: 360, invoiceValue: 2360, itcAvailable: true });
    expect(r.rows[1].itcAvailable).toBe(false);
    expect(r.totals).toMatchObject({ taxable: 2100, tax: 378, itcBlocked: 18 });
    expect(r.skipped).toEqual({ cdnr: 2 });
    expect(r.refused[0]).toContain('S-3');
  });

  it('reads a flat list of rows, and says plainly what is not a 2B file', () => {
    const r = readGstr2bFile(JSON.stringify({ period: '2026-11', rows: [{ supplierGstin: '33ABCDE1234F1Z5', invoiceNo: 'A', invoiceDate: '2026-11-02', taxableValue: 1, igst: 0, cgst: 0, sgst: 0, invoiceValue: 1 }] }));
    expect([r.period, r.rows.length]).toEqual(['2026-11', 1]);
    expect(() => readGstr2bFile('a,b,c')).toThrow(/JSON/);
    expect(() => readGstr2bFile('{"hello":1}')).toThrow(/not a GSTR-2B/);
  });
});

describe('the register in the address bar', () => {
  it('drops what the tab does not know, and a new tab drops the old filters', () => {
    const v = statutoryViewOf(new URLSearchParams('tab=eway&status=ACTIVE&vfrom=2026-11-26&from=bad&channel=NOPE'));
    expect(v).toMatchObject({ tab: 'eway', status: 'ACTIVE', validFrom: '2026-11-26', from: '', channel: '' });
    expect(statutoryViewOf(new URLSearchParams('tab=einvoices&status=ACTIVE')).status).toBe('');
    const next = withStatutoryParam(new URLSearchParams('tab=eway&status=ACTIVE&vfrom=2026-11-26&from=2026-11-01'), 'tab', 'queue');
    expect([next.get('tab'), next.get('status'), next.get('vfrom'), next.get('from')]).toEqual(['queue', null, null, '2026-11-01']);
  });
});
