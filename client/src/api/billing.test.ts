// The billing desk's live layer without a server: the request bodies the order and receivables services take (they
// refuse any field they do not know), the price-level spelling, and the answers turned into the screens' shapes. Payloads
// follow the staging traces (choice-doc/api-integration/services/order-sales-service, customer-receivables-service).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { interruptedSale, orderBody, paymentBody, type OrderForm } from '../hooks/useBillingActions';
import { levelOf, levelWords } from '../domain/priceLevels';
import { invoiceSeries, summaryToOrderView, toCreditAssessment, toPriceCheck } from './billingViews';
import { configureClient } from './client';
import { createOrder, previewPrice, type ApiOrderSummary, type ApiPriceCheck } from './orders';
import { closeCounter, type ApiCustomerCreditCheck } from './receivables';


let fetchMock: ReturnType<typeof vi.fn>;
const sent = (call = 0) => JSON.parse((fetchMock.mock.calls[call][1] as RequestInit).body as string);
const urlOf = (call = 0) => new URL(fetchMock.mock.calls[call][0] as string, 'http://localhost');

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'CTL' });
});
afterEach(() => vi.unstubAllGlobals());

const form: OrderForm = {
  customerId: 'cust-002',
  priceLevel: 'INSTITUTIONAL',
  deliveryRequired: true,
  paymentMode: 'CREDIT',
  priority: 'STANDARD',
  wantedBy: '2026-11-17',
  submitToInventory: true,
  discountAmount: 0,
  items: [{ itemId: 'item-mcc9mm', godownId: 'gdn-chk', quantity: 2, unitPrice: 135 }],
};

describe('price levels', () => {
  it('spells the screens’ levels as the API does, and back', () => {
    // P6e: a level is its code; the channel's level stands in for a customer without one
    expect(levelOf({ priceLevelCode: null }, 'RETAIL')).toBe('CASH_AND_CARRY');
    expect(levelOf({ priceLevelCode: 'HOTEL_CHAIN' }, 'LULU')).toBe('HOTEL_CHAIN');
    expect(levelWords('HOTEL_CHAIN')).toBe('Hotel chain');
  });

  it('names each book’s invoice series by channel', () => {
    expect(invoiceSeries('CTL', 'RETAIL')).toBe('CR');
    expect(invoiceSeries('FS', 'LULU')).toBe('FLU');
  });
});

describe('POST /orders', () => {
  it('sends items and submitToInventory with the API’s level, and nothing the API would refuse', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 400 }));
    await createOrder(orderBody({ ...form, priceLevel: 'CASH_AND_CARRY' })).catch(() => undefined);
    const body = sent();
    expect(urlOf().pathname).toBe('/api/orders');
    expect(body.priceLevel).toBe('CASH_AND_CARRY');
    expect(body.submitToInventory).toBe(true);
    // 0.1.0 (A7): the batch choice always travels (null: earliest expiry), the shelf note only with a chosen batch
    expect(body.items).toEqual([{ itemId: 'item-mcc9mm', godownId: 'gdn-chk', quantity: 2, unitPrice: 135, rateReason: null, rateNote: null, chosenBatchId: null, shelfNote: null }]);
    const allowed = ['orderId', 'customerId', 'priceLevel', 'channel', 'channelReason', 'deliveryRequired', 'paymentMode', 'priority', 'wantedBy', 'creditRequestNote', 'submitToInventory', 'discountAmount', 'discountReason', 'discountNote', 'items'];
    expect(Object.keys(body).filter((k) => !allowed.includes(k))).toEqual([]);
    expect(body).not.toHaveProperty('lines');
    expect(body).not.toHaveProperty('isDraft');
  });

  it('a price preview line carries its godown only when it has one (0.1.0, A6: the route takes it now)', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 400 }));
    await previewPrice({ customerId: 'cust-002', priceLevel: 'INSTITUTIONAL', items: [{ itemId: 'item-mcc9mm', quantity: 1, unitPrice: 130 }] }).catch(() => undefined);
    expect(urlOf().pathname).toBe('/api/orders/price-preview');
    expect(sent().items[0]).not.toHaveProperty('godownId');
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 400 }));
    await previewPrice({ customerId: 'cust-002', priceLevel: 'INSTITUTIONAL', items: [{ itemId: 'item-mcc9mm', godownId: 'gdn-chk', quantity: 1, unitPrice: 130 }] }).catch(() => undefined);
    expect(sent(1).items[0].godownId).toBe('gdn-chk');
  });
});

describe('the counter', () => {
  it('a counter payment keeps only what the API takes', () => {
    expect(paymentBody({ components: [{ mode: 'CASH', amount: 100 }, { mode: 'CHEQUE', amount: 50, reference: '123456' }], creditAmount: 0, cashTendered: 200 })).toEqual({
      components: [
        { mode: 'CASH', amount: 100 },
        { mode: 'CHEQUE', amount: 50, reference: '123456' },
      ],
      creditAmount: 0,
      cashTendered: 200,
    });
  });

  it('a 503 on a counter sale names the order to finish, any other refusal does not', () => {
    expect(interruptedSale({ status: 503, code: 'DOWNSTREAM_UNAVAILABLE', details: { orderId: 'ord-1', orderNo: 'ORD-2026-0001' } })).toBe('ord-1');
    expect(interruptedSale({ status: 409, code: 'CREDIT_BLOCKED', details: { reasons: [] } })).toBeNull();
  });

  it('closes with two denomination maps keyed by face value', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 400 }));
    await closeCounter({ floatDenominations: { '500': 8 }, denominations: { '200': 3, '10': 4 }, notes: 'short by 10' }).catch(() => undefined);
    expect(urlOf().pathname).toBe('/api/counter/close');
    expect(sent()).toEqual({ floatDenominations: { '500': 8 }, denominations: { '200': 3, '10': 4 }, notes: 'short by 10' });
  });
});

describe('answers in the screens’ shapes', () => {
  it('a register row reads as an order with its line count', () => {
    const row: ApiOrderSummary = {
      id: 'ord-1', companyId: 'CTL', orderNo: 'ORD-2026-0075', invoiceNo: null, invoicedAt: null, invoiceDate: null, channel: 'INSTITUTIONAL', channelReason: null, seriesPrefix: 'CW',
      customerId: 'cust-002', customerName: 'ABC Food Services', status: 'CREDIT_HOLD', priority: 'STANDARD', paymentMode: 'CREDIT', deliveryRequired: true, wantedBy: '2026-11-17',
      discountAmount: 0, grandTotal: 1200, amountReceived: 0, creditAmount: 0, priceHoldReasons: [], creditStatus: 'BLOCKED', creditReasons: ['Exceeds credit limit by ₹26.00'],
      creditRequestNote: null, discrepancyNote: null, discrepancyReasons: [], recheckReason: null, deliveryTripId: null, tripNumber: null, vehicleReg: null, itemCount: 3,
      billingAgentId: 'usr-anjali', billingOwnerId: 'usr-anjali', editable: true, onLoadingTruck: false, collectable: 0, createdAt: '2026-11-16T05:00:00Z', updatedAt: '2026-11-16T05:00:00Z',
    };
    const v = summaryToOrderView(row);
    expect(v.itemCount).toBe(3);
    expect(v.items).toEqual([]);
    expect(v.customer.name).toBe('ABC Food Services');
    expect(v.status).toBe('CREDIT_HOLD');
    expect(v.creditStatus).toBe('BLOCKED');
  });

  it('the price check keeps cost only when the API sent it', () => {
    const check: ApiPriceCheck = {
      lines: [{ index: 0, lineId: 'l1', itemId: 'i1', name: 'X', rate: 120, listPrice: 135, source: 'LEVEL', customer: null, deviationPct: -11.11, needsReason: true, reasonMissing: true, rateReason: null, rateNote: null, cutHold: true, above: false, belowCost: false, belowMinMargin: false }],
      discount: { amount: 0, reason: null, note: null, gross: 252, pct: 0, limitAmount: 500, limitPct: 2, allowed: 5.04, over: false, reasonMissing: false },
      needsApproval: true,
      holdReasons: ['X: ₹120.00 is 11.1% below the list price ₹135.00'],
      warnings: [],
      missing: ['X: ₹120.00 differs from the list price ₹135.00 — choose a reason.'],
      rules: { rateCutHoldPct: 5, minMarginPct: 3 },
    };
    const c = toPriceCheck(check);
    expect(c.lines[0]).not.toHaveProperty('cost');
    expect(c.needsApproval).toBe(true);
    expect(c.missing).toHaveLength(1);
    expect(toPriceCheck({ ...check, lines: [{ ...check.lines[0], cost: 100, marginPct: 16.7 }] }).lines[0].cost).toBe(100);
  });

  it('a credit check applies only to an order on credit', () => {
    const check: ApiCustomerCreditCheck = {
      customerId: 'cust-002', customerName: 'ABC Food Services', orderAmount: 1200, creditLimit: 500000, currentOutstanding: 499000, projectedOutstanding: 500200, availableCredit: 1000, allowed: false,
      standing: { stage: 'BLOCK', reasons: ['Exceeds credit limit by ₹200.00'], applies: true, limit: 500000, outstanding: 499000, overdueAmount: 0, oldestOverdueDays: 0, available: 1000, orderAmount: 1200, projected: 500200, availableAfter: -200, utilisationPct: null, bills: [{ id: 'b1', ref: 'CW-1', billDate: '2026-10-01', dueDate: '2026-10-31', amount: 100, pending: 100, orderId: null, overdueDays: 16 }] },
    };
    const onCredit = toCreditAssessment(check, true);
    expect(onCredit.stage).toBe('BLOCK');
    expect(onCredit.applies).toBe(true);
    expect(onCredit.utilisationPct).toBe(0);
    expect(onCredit.bills[0].customerId).toBe('cust-002');
    expect(toCreditAssessment(check, false).applies).toBe(false);
  });
});
