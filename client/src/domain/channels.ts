// A2: the sales channel decides the invoice series. Each customer has a default channel (Institutional, Retail or
// Lulu), kept apart from the customer type; billing may change it on one order, with a reason, and billing or the
// supervisor may change a customer's default on the customer ledger. Both are audited. The channel also sets the
// order's default price level (A3: Lulu → the Lulu list). The labels and pure helpers; the API keeps the audited change.
import type { Channel, ChannelSource, Customer, InvoiceSeriesKey, PriceLevel } from '../types';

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

/** The channel a customer gets when none is stored: retail and walk-in → Retail, a Lulu account → Lulu. */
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
