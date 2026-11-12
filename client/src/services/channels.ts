// A2: the sales channel decides the invoice series. Each customer has a default channel (Institutional, Retail or
// Lulu), kept apart from the customer type; billing may change it on one order, with a reason, and billing or the
// supervisor may change a customer's default on the customer ledger. Both are audited. The channel also sets the
// order's default price level (A3: Lulu → the Lulu list).
import { z } from 'zod';
import type { Channel, ChannelSource, Customer, Database, InvoiceSeriesKey, PriceLevel } from '../types';
import { transact } from './db';
import { badRequest } from './errors';
import { audit, findCustomer } from './orders';
import { DEMO_ACCESS } from '../data/demoAccess';
import { requirePermission } from './roles';
import { parse } from './schemas';

export const CHANNELS: Channel[] = ['INSTITUTIONAL', 'RETAIL', 'LULU'];

export const CHANNEL_LABEL: Record<Channel, string> = { INSTITUTIONAL: 'Institutional', RETAIL: 'Retail', LULU: 'Lulu' };

export const CHANNEL_SOURCE_LABEL: Record<ChannelSource, string> = {
  SAMPLES: 'from the sampled invoices',
  GROUP: 'from the Tally group or name',
  DEFAULT: 'default (nothing in the samples)',
  MANUAL: 'set by staff',
};

/** Tally voucher type (series) per channel: Sales (I) → CW / FW, Sales (R) → CR / FR, Sales - Lulu → CLU / FLU. */
export const CHANNEL_SERIES: Record<Channel, InvoiceSeriesKey> = { INSTITUTIONAL: 'INST', RETAIL: 'RET', LULU: 'LULU' };

/** The channel a customer gets when none is stored (demo seed, older books): retail and walk-in → Retail, a Lulu account → Lulu. */
export function inferChannel(c: Pick<Customer, 'customerType' | 'name'>): Channel {
  if (/\blulu\b/i.test(c.name)) return 'LULU';
  return c.customerType === 'RETAIL' || c.customerType === 'WALKIN' ? 'RETAIL' : 'INSTITUTIONAL';
}

/** The customer's default channel. */
export const channelOf = (c: Pick<Customer, 'customerType' | 'name' | 'channel'>): Channel => c.channel ?? inferChannel(c);

/**
 * Default price level for a channel: Institutional → the customer's own level (Institutional or Cash & Carry);
 * Retail → Cash & Carry; Lulu → the Lulu list (A3; Tally's "S" label).
 */
export function channelPriceLevel(c: Pick<Customer, 'defaultPriceLevel'>, channel: Channel): PriceLevel {
  return channel === 'RETAIL' ? 'Cash & Carry' : channel === 'LULU' ? 'Lulu' : c.defaultPriceLevel;
}

/** Invoice series for an order: its own channel, else the customer's. */
export const seriesFor = (customer: Customer, channel?: Channel | null): InvoiceSeriesKey => CHANNEL_SERIES[channel ?? channelOf(customer)];

/** The printed prefix of each channel in the open book (CW / CR / CLU or FW / FR / FLU). */
export const channelPrefixes = (db: Readonly<Database>): Record<Channel, string> => ({
  INSTITUTIONAL: db.series.prefix.INST,
  RETAIL: db.series.prefix.RET,
  LULU: db.series.prefix.LULU,
});

/**
 * Checks an order's channel against the customer's default: a different channel needs a reason. Returns the
 * reason to store (null when the order follows the customer).
 */
export function orderChannel(customer: Customer, channel: Channel | undefined, reason: string | undefined): { channel: Channel; reason: string | null } {
  const def = channelOf(customer);
  const chosen = channel ?? def;
  if (chosen === def) return { channel: chosen, reason: null };
  const why = reason?.trim() ?? '';
  if (why.length < 3) throw badRequest('CHANNEL_REASON', `Give a reason for billing ${customer.name} as ${CHANNEL_LABEL[chosen]} (their channel is ${CHANNEL_LABEL[def]}).`);
  return { channel: chosen, reason: why };
}

const setChannelSchema = z.object({
  channel: z.enum(['INSTITUTIONAL', 'RETAIL', 'LULU']),
  reason: z.string().trim().min(3, 'Give a reason for the change'),
});

/** PUT /api/customers/:id/channel — billing or the supervisor changes a customer's default channel (audited). */
export function setCustomerChannel(customerId: string, input: unknown, actorId: string) {
  const body = parse(setChannelSchema, input);
  return transact((db) => {
    requirePermission(db, actorId, DEMO_ACCESS.customerManage, 'Only billing or the supervisor can change a customer’s channel');
    const c = findCustomer(db, customerId);
    if (c.sisterCompany) throw badRequest('SISTER_CHANNEL', 'The sister company is always billed on the institutional series.');
    const before = channelOf(c);
    if (before === body.channel) return c;
    c.channel = body.channel;
    c.channelSource = 'MANUAL';
    audit(db, actorId, null, 'CUSTOMER_CHANNEL_CHANGED', `${c.name}: channel ${CHANNEL_LABEL[before]} → ${CHANNEL_LABEL[body.channel]} (series ${db.series.prefix[CHANNEL_SERIES[body.channel]]}): ${body.reason}`, { customerId: c.id });
    return c;
  });
}
