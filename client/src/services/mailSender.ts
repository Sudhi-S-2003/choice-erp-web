// F (point 12): the one place e-mail leaves the system. Connecting a provider (Resend, Amazon SES, …)
// in Phase 2 means replacing `mailSender` below with an implementation that calls it — nothing else
// changes: the outbox, retries, backoff and statuses are already handled by services/email.ts.
//
// Today delivery is OFF by decision (26 Oct 2026, "production-ready, not sending yet"): the sender
// refuses every message with NOT_CONFIGURED, which is permanent, so the outbox records it as Not sent.

export interface OutgoingMail {
  /** Our outbox id; providers accept it as an idempotency key so a retried send is never delivered twice. */
  id: string;
  from: { name: string; address: string };
  replyTo: string;
  to: string;
  subject: string;
  text: string;
  attachments: { name: string }[];
}

export type SendResult =
  | { ok: true; providerMessageId: string }
  /** `retryable`: a timeout, rate limit or 5xx — try again later. Otherwise the message is refused for good. */
  | { ok: false; retryable: boolean; code: string; message: string };

export interface MailSender {
  /** Shown in the outbox ("none" while delivery is not configured). */
  readonly name: string;
  readonly configured: boolean;
  send(mail: OutgoingMail): Promise<SendResult>;
}

export const NOT_CONFIGURED = 'NOT_CONFIGURED';

/** The current sender: accepts nothing, sends nothing. */
export const notConfiguredSender: MailSender = {
  name: 'none',
  configured: false,
  async send() {
    return { ok: false, retryable: false, code: NOT_CONFIGURED, message: 'Delivery not configured' };
  },
};

export const mailSender: MailSender = notConfiguredSender;

/** Attempts before a retryable failure is given up (FAILED). */
export const MAX_ATTEMPTS = 5;

/** Wait before attempt n + 1 after n failed attempts: 1 min, 5 min, 15 min, 1 h, then 6 h. */
const BACKOFF_MS = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000, 6 * 60 * 60_000];
export const backoffMs = (attempts: number) => BACKOFF_MS[Math.min(Math.max(attempts, 1), BACKOFF_MS.length) - 1];
