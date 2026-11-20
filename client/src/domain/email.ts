// Customer e-mail (point 12): the events, their labels and when each is sent, the outbox status labels, and the
// outbox filter.
import type { EmailEvent, EmailStatus } from '../types';

/** The customer events: every event but the order confirmation and the staff alert. */
export const EMAIL_EVENTS: EmailEvent[] = ['INVOICE', 'RECEIPT', 'CREDIT_WARNING', 'CREDIT_HOLD', 'OVERDUE', 'STATEMENT', 'DELIVERY', 'NOTICE'];
/** Every event of the live e-mail service, in its own order. */
export const ALL_EMAIL_EVENTS: EmailEvent[] = ['ORDER_CONFIRMATION', ...EMAIL_EVENTS, 'STAFF_ALERT'];

export const EVENT_LABEL: Record<EmailEvent, string> = {
  ORDER_CONFIRMATION: 'Order confirmation',
  STAFF_ALERT: 'Staff notification',
  INVOICE: 'Invoice copy',
  RECEIPT: 'Payment receipt',
  CREDIT_WARNING: 'Credit-limit warning',
  CREDIT_HOLD: 'Credit hold',
  OVERDUE: 'Overdue reminder',
  STATEMENT: 'Monthly statement',
  DELIVERY: 'Delivery confirmation',
  NOTICE: 'Notice from management',
};

export const EVENT_WHEN: Record<EmailEvent, string> = {
  ORDER_CONFIRMATION: 'When an order goes to the godown.',
  STAFF_ALERT: 'When a notification to a member of staff is sent by e-mail.',
  INVOICE: 'When an invoice is issued: at release for deliveries, at payment for counter sales. The invoice PDF is attached.',
  RECEIPT: 'When a receipt is issued: counter, cash on delivery, or a payment against old bills.',
  CREDIT_WARNING: 'When the outstanding reaches the warning % of the credit limit; once until the customer pays again.',
  CREDIT_HOLD: 'When a credit order goes on hold for the supervisor’s approval.',
  OVERDUE: 'Each reminder stage (days past the due date), once per bill per stage. Checked every 15 minutes.',
  STATEMENT: 'At the start of each month, last month’s statement for every credit customer.',
  DELIVERY: 'When the driver completes a delivery; the POD photo is attached.',
  NOTICE: 'When the supervisor sends a notice to all customers or a group.',
};

export const EMAIL_STATUS_LABEL: Record<EmailStatus, string> = {
  QUEUED: 'Queued',
  SENDING: 'Sending',
  SENT: 'Sent',
  NOT_SENT: 'Not sent',
  FAILED: 'Failed',
  SKIPPED: 'Skipped',
  DELIVERED: 'Delivered',
  DELAYED: 'Delayed',
  HELD: 'Held',
  DELIVERY_FAILED: 'Delivery failed',
  BOUNCED: 'Bounced',
};

export interface OutboxQuery {
  event?: EmailEvent | '';
  customerId?: string;
  status?: EmailStatus | '';
  /** Words in the subject. */
  search?: string;
}
