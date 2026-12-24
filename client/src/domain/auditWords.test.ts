import { describe, expect, it } from 'vitest';
import { orderActionWords } from '../components/HistoryPanel';
import { ORDER_STATUS } from '../components/ui';
import { postsWords } from '../modules/admin/guides/GuideTags';
import { pricedCount } from '../modules/admin/PriceLists';
import { dueHint } from '../modules/billing/CustomerLedger';
import { auditDetail, systemActor } from './auditWords';
import { batchOptionHint } from './batchChoice';
import { jobLabel } from './jobs';

describe('the page check of 28 Dec 2026: no technical name or made-up figure on a screen', () => {
  it('a service is named as staff know it, a person is left to their own name', () => {
    expect(['svc:compliance-einvoice-service', 'tally-sync-service', 'svc:order-sales-service', 'system'].map(systemActor)).toEqual(['e-Invoice and e-Way Bill', 'Tally sync', 'System', 'System']);
    expect([systemActor('019b1c6e-0000-7000-8000-000000000001'), systemActor('Arun Varma'), systemActor(null)]).toEqual([null, null, null]);
  });

  it('a status code in a line reads as words, anything else stays', () => {
    expect(auditDetail('Document CW-1/26-27: e-Invoice PENDING_RETRY, e-Way Bill NOT_APPLICABLE')).toBe('Document CW-1/26-27: e-Invoice waiting to be made, e-Way Bill not needed');
    expect(auditDetail('e-Invoice SOMETHING_NEW for ABC TRADERS')).toBe('e-Invoice SOMETHING_NEW for ABC TRADERS');
  });

  it("an order's step takes its status's own label", () => {
    expect(orderActionWords('ASSIGNED_TO_VEHICLE')).toBe(ORDER_STATUS.ASSIGNED_TO_VEHICLE.label);
    expect(orderActionWords('ORDER_UPDATED')).toBe('Order updated');
  });

  it('counts, dues and jobs say what is known', () => {
    expect([pricedCount(1000, 0), pricedCount(240, 3)]).toEqual(['1,000+', '237']);
    expect(postsWords({ published: 2, other: 0 })).toBe('2 published · 0 not published');
    expect(dueHint(-7192)).toBe('Nothing to collect: the customer is ₹7,192.00 in credit.');
    expect(dueHint(0)).toBe('Nothing is due.');
    expect(jobLabel('stock-level-expiry')).not.toContain('stock-level');
  });

  it('a batch without an expiry date is offered without one', () => {
    const b = { batchId: 'b', batchNumber: 'OPENING', lot: 1, expiryDate: '2099-12-31', daysLeft: 26666, qtyFree: 5, short: false };
    expect(batchOptionHint(b, 'Nos', null, String)).toBe('No expiry date · 5 Nos free');
  });
});
