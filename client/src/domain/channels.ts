// A2: the sales channel decides the invoice series. Each customer has a default channel (Institutional, Retail or
// Lulu), kept apart from the customer type; billing may change it on one order, with a reason, and billing or the
// supervisor may change a customer's default on the customer ledger. Both are audited. The order's price level
// is the customer's own, else its channel's (domain/priceLevels.ts). The labels and pure helpers; the API keeps the audited change.
import type { Channel, ChannelSource, Customer, InvoiceSeriesKey } from '../types';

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

/** The customer's default channel: the form's choice, never read from the name (P6 D-M2); Institutional when none is known. */
export const channelOf = (c: Pick<Customer, 'channel'>): Channel => c.channel ?? 'INSTITUTIONAL';

