// Customer and staff e-mail (P8, the template engine): the words the e-mail screens show for the service's codes, the
// built-in templates' names, the block catalogue and the variable types. Every list here is fixed by code or by the
// engine's design (choice-doc plans/EMAIL-TEMPLATE-ENGINE.md sections 3, 5, 6 and 13), not data: a template, a layout
// or a setting is data and comes from the API.

/** A template's category (engine section 3, the service's EmailCategory): one document, a security notice, a notice to many. */
export const TEMPLATE_CATEGORIES = ['TRANSACTIONAL', 'SECURITY', 'BROADCAST'] as const;
export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number];

/** Security e-mails: codes and account notices, fixed in code, never edited here, never resent (their code was never kept). */
export const SECURITY_CATEGORY: TemplateCategory = 'SECURITY';

/** Whether a template or a message is a security one (a category, never a role: e-mail has no roles). */
export const isSecurityCategory = (category: string | null | undefined): boolean => category === SECURITY_CATEGORY;

/** A message's status (the service's EmailStatus). A status not listed shows in its own words (lookOf). */
export const EMAIL_STATUSES = ['QUEUED', 'SENDING', 'SENT', 'DELIVERED', 'NOT_SENT', 'FAILED', 'SKIPPED', 'DELAYED', 'HELD_AT_PROVIDER', 'DELIVERY_FAILED', 'BOUNCED', 'CANCELLED'] as const;
export type EmailStatus = (typeof EMAIL_STATUSES)[number];

export const EMAIL_STATUS_LABEL: Record<EmailStatus, string> = {
  QUEUED: 'Queued',
  SENDING: 'Sending',
  SENT: 'Sent',
  DELIVERED: 'Delivered',
  NOT_SENT: 'Not sent',
  FAILED: 'Failed',
  SKIPPED: 'Skipped',
  DELAYED: 'Delayed',
  HELD_AT_PROVIDER: 'Held by the mail server',
  DELIVERY_FAILED: 'Delivery failed',
  BOUNCED: 'Bounced',
  CANCELLED: 'Cancelled',
};

/** Mail still moving on the server: its screens ask again every few seconds. */
export const MOVING_STATUSES: readonly string[] = ['QUEUED', 'SENDING'];
/** A message that can be queued again: refused, given up on, bounced, undelivered, cancelled or skipped (email-admin.service.ts requeue). */
export const REQUEUABLE_STATUSES: readonly string[] = ['NOT_SENT', 'FAILED', 'SKIPPED', 'BOUNCED', 'DELIVERY_FAILED', 'CANCELLED'];
/** A message that went out and can be sent again as a new copy (email-messages.service.ts RESENDABLE). */
export const RESENDABLE_STATUSES: readonly string[] = ['SENT', 'DELIVERED', 'DELAYED', 'HELD_AT_PROVIDER'];
/**
 * Held by Postal (its send limit, or a hold rule: 0.2.0 D2-45): Postal deletes held mail after 7 days unless it is released on the
 * Postal server. The outbox and the message say so in these words.
 */
export const HELD_AT_PROVIDER_NOTE = 'The mail server (Postal) is holding this e-mail. Postal deletes held e-mail after 7 days unless it is released on the Postal server.';
/** A message that can still be stopped. */
export const CANCELLABLE_STATUSES: readonly string[] = ['QUEUED'];

/**
 * The built-in templates, by key (section 13), with their names: the outbox names an e-mail by its template for anyone
 * who reads the outbox, whether or not they may open the template list. A custom template (custom.*) shows its key.
 */
export const SYSTEM_TEMPLATE_NAMES: Readonly<Record<string, string>> = {
  'order.confirmation': 'Order confirmation',
  'invoice.copy': 'Invoice copy',
  'receipt.issued': 'Payment receipt',
  'credit.warning': 'Credit-limit warning',
  'credit.hold': 'Credit hold',
  'bill.overdue': 'Overdue reminder',
  'payment.day': 'Payment-day reminder',
  'statement.monthly': 'Monthly statement',
  'delivery.done': 'Delivery confirmation',
  'notice.broadcast': 'Notice to customers',
  'staff.alert': 'Staff notification',
};

/** A template's name for a person: the built-in name, else its key. */
export const templateLabel = (key: string, name?: string | null) => name || SYSTEM_TEMPLATE_NAMES[key] || key;

export const CATEGORY_LABEL: Record<string, string> = { TRANSACTIONAL: 'One document', BROADCAST: 'Notice to many', SECURITY: 'Security' };
export const AUDIENCE_LABEL: Record<string, string> = { CUSTOMER: 'Customers', STAFF: 'Staff' };
export const ORIGIN_LABEL: Record<string, string> = { SYSTEM: 'Built in', CUSTOM: 'Made here' };
export const RECORD_STATUS_LABEL: Record<string, string> = { ACTIVE: 'In use', ARCHIVED: 'Archived' };

/** The closed block catalogue (section 5.4), in the order the editor offers them. */
export const BLOCK_TYPES = ['text', 'details', 'table', 'button', 'note', 'divider', 'code'] as const;
export type BlockType = (typeof BLOCK_TYPES)[number];

export const BLOCK_LABEL: Record<BlockType, string> = {
  text: 'Text',
  details: 'Details panel',
  table: 'Table',
  button: 'Button',
  note: 'Note',
  divider: 'Divider',
  code: 'Code',
};

export const BLOCK_HINT: Record<BlockType, string> = {
  text: 'Paragraphs. A blank line starts a new one; **bold**, [label](https://...) and plain https addresses become links.',
  details: 'Label and value rows in a light panel. A row whose value comes out empty is left out.',
  table: 'One row per item of a list value, with an optional total.',
  button: 'A large link button, also in Outlook.',
  note: 'A tinted box with a coloured edge.',
  divider: 'A thin line.',
  code: 'A one-time code. Security e-mails only.',
};

/** The data types of section 6.4, with what a caller sends. */
export const VARIABLE_TYPES = ['text', 'multiline', 'number', 'money', 'percent', 'date', 'datetime', 'url', 'email', 'phone', 'choice', 'boolean', 'list', 'secret'] as const;
export type VariableType = (typeof VARIABLE_TYPES)[number];

export const VARIABLE_TYPE_LABEL: Record<VariableType, string> = {
  text: 'Text',
  multiline: 'Text with line breaks',
  number: 'Number',
  money: 'Amount in rupees',
  percent: 'Percentage',
  date: 'Date',
  datetime: 'Date and time',
  url: 'Web address',
  email: 'E-mail address',
  phone: 'Phone number',
  choice: 'Choice',
  boolean: 'Yes or no',
  list: 'List (for a table)',
  secret: 'One-time code',
};

/** The item fields a list may have: flat values only (engine types.ts ITEM_FIELD_TYPES). */
export const ITEM_FIELD_TYPES = ['text', 'number', 'money', 'percent', 'date', 'datetime', 'phone'] as const;

/** Each type's display formats (engine formats.ts TYPE_FORMATS); the first is the default. GET /email/variables sends the same. */
export const TYPE_FORMATS: Readonly<Record<string, readonly string[]>> = {
  number: ['grouped', 'plain', 'days'],
  money: ['inr', 'inr0', 'plain'],
  percent: ['whole', 'oneDecimal'],
  date: ['medium', 'long', 'short', 'weekday', 'month'],
  datetime: ['medium', 'date', 'time'],
};

export const FORMAT_LABEL: Readonly<Record<string, string>> = {
  grouped: '1,25,000',
  plain: 'Plain figures',
  days: '15 days',
  inr: '₹1,25,000.00',
  inr0: '₹1,25,000',
  whole: '75%',
  oneDecimal: '75.5%',
  medium: '16 Oct 2026',
  long: '16 October 2026',
  short: '16/10/2026',
  weekday: 'Fri, 16 Oct 2026',
  month: 'October 2026',
  date: 'The date only',
  time: 'The time only',
};

/** Why a template's issue is listed, in plain words, by its rule; the service's own sentence follows it. */
export const ISSUE_RULE_LABEL: Readonly<Record<string, string>> = {
  UNKNOWN_VARIABLE: 'Unknown value',
  UNKNOWN_IF: 'Unknown condition',
  LINK_HOST_NOT_ALLOWED: 'Link not allowed',
  LINK_NOT_HTTPS: 'Link must be https',
  LINK_INVALID: 'Link not valid',
  SECRET_NOT_ALLOWED: 'Code not allowed here',
  SUBJECT_REQUIRED: 'Subject needed',
  BLOCKS_REQUIRED: 'Body needed',
  TOO_LONG: 'Too long',
  EXAMPLE_REQUIRED: 'Example needed',
  EXAMPLE_INVALID: 'Example not valid',
  UNUSED_VARIABLE: 'Not used',
  OPTIONAL_MID_SENTENCE: 'May be empty',
  SYSTEM_VARIABLES_FIXED: 'Values fixed',
  FORMAT_NOT_ALLOWED: 'Format not allowed',
  DUPLICATE_VARIABLE: 'Name used twice',
  VARIABLE_NAME: 'Name not valid',
};
