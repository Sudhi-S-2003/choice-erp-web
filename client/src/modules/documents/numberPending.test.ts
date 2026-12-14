// 0.2.0 step 4-5: the screens' words while a document waits for its number from Tally: the e-Way Bill that waits, a retry named
// without a number, the series a document came from, a claim on an invoiced sale, and the numbering screen's Tally series.
import { describe, expect, it } from 'vitest';
import { claimable } from '../../domain/claims';
import { seriesChannelText } from '../../domain/channels';
import { lastInTallyText, seriesOwnerText } from '../admin/DocumentNumbering';
import { ewayWaitsText, statutoryRetryReview } from './StatutoryDialogs';

describe('the statutory documents while the number is pending', () => {
  it('an e-Way Bill says what it waits for', () => {
    expect(ewayWaitsText('NUMBER')).toBe('Waits for the invoice number from Tally, then is generated.');
    expect(ewayWaitsText('IRN')).toBe('Waits for the invoice IRN from the portal, then is generated.');
  });

  it('a retry review names the invoice in words when it has no number, never "null"', () => {
    const r = statutoryRetryReview('einvoice', null, null);
    expect(r.document).toBe('e-Invoice for the invoice (number pending from Tally)');
    expect(JSON.stringify(r)).not.toContain('null)');
  });

  it("names the series an invoice was numbered in (RETAIL vs TAX INVOICE comes from the series)", () => {
    expect(seriesChannelText('RETAIL')).toBe('Retail series');
    expect(seriesChannelText('INSTITUTIONAL')).toMatch(/series$/);
    expect(seriesChannelText(null)).toBeNull();
    expect(seriesChannelText('OTHER')).toBeNull();
  });
});

describe('a claim on an invoiced sale', () => {
  it('may be raised once the sale is invoiced, before its number comes (as the server decides)', () => {
    expect(claimable({ invoiceNo: null, invoicedAt: '2026-12-08T05:00:00Z', invoiceDate: '2026-12-08', status: 'DELIVERED' })).toBe(true);
    expect(claimable({ invoiceNo: null, invoicedAt: null, invoiceDate: null, status: 'VERIFIED' })).toBe(false);
    expect(claimable({ invoiceNo: null, invoicedAt: '2026-12-08T05:00:00Z', invoiceDate: '2026-12-08', status: 'CANCELLED' })).toBe(false);
  });
});

describe("the numbering screen's Tally series", () => {
  it('says who numbers a read-only series', () => {
    expect(seriesOwnerText({ numberedBy: 'TALLY', tallyVoucherType: 'Retail Sales' })).toMatchObject({ badge: 'Numbered by Tally' });
    expect(seriesOwnerText({ numberedBy: 'TALLY', tallyVoucherType: 'Retail Sales' }).note).toContain('voucher type Retail Sales');
    expect(seriesOwnerText({ numberedBy: 'UNKNOWN', tallyVoucherType: null })).toMatchObject({ badge: 'Read only' });
    expect(seriesOwnerText({ numberedBy: 'UNKNOWN', tallyVoucherType: null }).note).toContain('not known yet');
  });

  it('shows the last number in Tally with its date, or that there is none yet', () => {
    expect(lastInTallyText({ lastInTally: 'CR-00412/26-27', lastInTallyDate: '2026-12-07' })).toBe('CR-00412/26-27 on 07 Dec 2026');
    expect(lastInTallyText({ lastInTally: 'CR-00412/26-27', lastInTallyDate: null })).toBe('CR-00412/26-27');
    expect(lastInTallyText({ lastInTally: null, lastInTallyDate: null })).toBe('none yet');
  });
});
