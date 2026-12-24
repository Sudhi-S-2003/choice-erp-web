// Supervisor > Jobs (release 0.1.0; choice-doc system-architecture/architecture/background-jobs.md sections 3 and 4): the
// services and their jobs in words, and `?service=<service>` from the address (the park alert links there with the service as
// its events name it, the Kafka client id: notification job-parked.ts JOBS_PAGE). Pure: no data access.
import { JOB_SERVICES, type JobService } from '../api/jobs';

export { JOB_SERVICES, type JobService };

export const JOB_SERVICE_LABEL: Record<JobService, string> = {
  'inventory-godown-service': 'Godown and stock',
  'analytics-reporting-service': 'Reports and figures',
  'notification-email-service': 'Notifications and e-mail',
  'customer-receivables-service': 'Customer prices',
};

/** Each job in words; a job this app does not know shows its own name. */
const JOB_LABEL: Record<string, string> = {
  'expiry-reminders': 'Near-expiry reminders (once a day after 08:00)',
  'expiry-reminders-prune': 'Old reminder records cleared',
  'stock-level-expiry': 'Low stock worked out again when stock expires (once a day)',
  sale_line_facts: 'Sale lines for the claims and margin figures',
  notification_fanout: 'Staff notifications sent out',
  notice_fanout: 'Customer notices sent out',
  licence_reminders: 'Licence renewal reminders (once a day)',
  'customer-price-refresh': 'Customer prices worked out again after a change',
  'customer-price-daily': 'Customer prices checked each day for rules coming into force',
};
export const jobLabel = (job: string) => JOB_LABEL[job] ?? job;

/** Run and chunk statuses in words; an unknown one shows as it came. */
const STATUS_LABEL: Record<string, string> = { RUNNING: 'Running', DONE: 'Done', PENDING: 'Waiting', IN_PROGRESS: 'In progress', PARKED: 'Parked', FAILED: 'Failed' };
export const jobStatusLabel = (s: string) => STATUS_LABEL[s] ?? s;

/**
 * The service a `?service=` value names: the full name as the park alert sends it, or its first word ("inventory",
 * "analytics", "notification"); null for anything else (the page then shows every service).
 */
export function jobServiceOf(value: string | null | undefined): JobService | null {
  const v = value?.trim().toLowerCase();
  if (!v) return null;
  return JOB_SERVICES.find((s) => s === v || s.split('-')[0] === v) ?? null;
}

/** "40 s", "12 min", "3 h 5 min", "2 days": how far behind a job is. */
export function lagWords(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
  return `${Math.floor(h / 24)} days`;
}

/** A lag worth flagging: over 15 minutes (the reminder timer's own step). */
export const LAG_WARN_SECONDS = 15 * 60;
