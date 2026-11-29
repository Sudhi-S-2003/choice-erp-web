// Each service's background jobs (release 0.1.0; choice-doc system-architecture/architecture/background-jobs.md sections 3 and
// 4), for Supervisor > Jobs. Three status routes, admin:settings:manage or admin:settings:view:
// inventory `GET /inventory/jobs`, analytics `GET /analytics/jobs` and notification `GET /notifications/jobs` all answer
// `{ jobs: [{ job, runs }] }` (each job's latest runs, 7 by default).
// Each run is the shared job runner's status() shape (common/jobs/job-runner.ts): rows, cursors (rows, done, attempts, lag),
// chunks by status, parked work with attempts, error code and time. Notification's fan-out reports one continuous run per
// queue with `rows` null (it keeps no running total), its lag on the run, and each parked broadcast or notice with its own
// `resume` route ("POST /notifications/<id>/resume", "POST /notices/<id>/resume", fanout-jobs.service.ts).
// Resume (admin:settings:manage): inventory's and analytics' `POST /<base>/jobs/:runId/cursors/:partition/resume` and
// `.../chunks/:startKey/resume`, and notification's own resume route per park. Every resume answers 200 `{ ..., resumed: true }`,
// 404 JOB_RUN_NOT_FOUND for work that does not exist, and 409 NOT_PARKED for work that is not parked (all three services
// alike, checked in the code on 23 Nov 2026). Paths from ./endpoints.ts.
import { z } from 'zod';
import { request } from './client';
import { ENDPOINTS, pathOf } from './endpoints';

const text = z.string().nullish();

const ParkedSchema = z.object({
  kind: z.string(),
  /** A cursor's partition (a number) or a chunk's start key; a notification park's broadcast or notice id. */
  key: z.union([z.string(), z.number()]),
  attempts: z.number(),
  lastErrorCode: text,
  parkedAt: text,
  alertedAt: text,
  companyId: text,
  /** Notification only: the route that resumes this park. */
  resume: text,
});
export type ApiParked = z.infer<typeof ParkedSchema>;

const CursorSchema = z.object({
  partition: z.number(),
  rows: z.number(),
  done: z.boolean(),
  attempts: z.number(),
  lastErrorCode: text,
  parkedAt: text,
  alertedAt: text,
  lagSeconds: z.number().nullish(),
});

const RunSchema = z.object({
  id: z.string(),
  job: z.string(),
  runKey: z.string(),
  status: z.string(),
  startedAt: text,
  finishedAt: text,
  /** Null where the job keeps no running total (notification's fan-out): show nothing, not 0. */
  rows: z.number().nullable(),
  cursors: z.array(CursorSchema),
  chunks: z.record(z.string(), z.number()),
  /** Notification's fan-out: the lag of the queue as a whole (its oldest waiting broadcast). */
  lagSeconds: z.number().nullish(),
  parked: z.array(ParkedSchema),
  /** More parks than listed (notification lists 50 a queue). */
  parkedMore: z.boolean().optional(),
});
export type ApiJobRun = z.infer<typeof RunSchema>;

const JobsSchema = z.object({ jobs: z.array(z.object({ job: z.string(), runs: z.array(RunSchema) })) });
export type ApiJobs = z.infer<typeof JobsSchema>;

/**
 * The services with jobs, as the park alert names them (`?service=<Kafka client id>`, job-parked.ts). Web 0.1.0 (26 Nov 2026):
 * customer-receivables' price jobs too (`GET /customer-price-jobs`, the same `{ jobs: [{ job, runs }] }` from the shared
 * job-runner.ts; customer-price-refresh and customer-price-daily; a parked cursor resumes on its cursor route, no chunk route).
 */
export const JOB_SERVICES = ['inventory-godown-service', 'analytics-reporting-service', 'notification-email-service', 'customer-receivables-service'] as const;
export type JobService = (typeof JOB_SERVICES)[number];

const STATUS: Record<JobService, string> = {
  'inventory-godown-service': ENDPOINTS.inventory.jobs,
  'analytics-reporting-service': ENDPOINTS.analytics.jobs,
  'notification-email-service': ENDPOINTS.notifications.jobs,
  'customer-receivables-service': ENDPOINTS.screens010.priceJobs,
};

/** GET /<base>/jobs: the service's jobs, their latest runs (inventory sends its own default of 7 a job). */
export async function getJobs(service: JobService, signal?: AbortSignal): Promise<ApiJobs> {
  return request(STATUS[service], { signal, schema: JobsSchema });
}

const ResumedSchema = z.object({ resumed: z.literal(true) }).passthrough();

/** The resume of one park, as the page names it. */
export type ResumeTarget =
  | { kind: 'cursor' | 'chunk'; service: 'inventory-godown-service' | 'analytics-reporting-service'; runId: string; key: string }
  /** A cursor of a service with no chunk route: notification's licence reminders, customer-receivables' price jobs. */
  | { kind: 'cursor'; service: 'notification-email-service' | 'customer-receivables-service'; runId: string; key: string }
  | { kind: 'broadcast' | 'notice'; id: string };

/**
 * Which route resumes a park: inventory's and analytics' cursor or chunk routes; customer-receivables' cursor route (a chunk
 * has none there); for notification, the park's own `resume` route, read as a broadcast, a notice or (the licence reminders,
 * licence-reminders.service.ts) one of the job's cursors. Anything else cannot be resumed from here: null.
 */
export function resumeTargetOf(service: JobService, runId: string, p: Pick<ApiParked, 'kind' | 'key' | 'resume'>): ResumeTarget | null {
  if (service === 'notification-email-service') {
    const cursor = /^POST \/notifications\/jobs\/([A-Za-z0-9_-]{1,64})\/cursors\/(\d{1,9})\/resume$/.exec(p.resume ?? '');
    if (cursor) return { kind: 'cursor', service, runId: cursor[1], key: cursor[2] };
    const m = /^POST \/(notifications|notices)\/([A-Za-z0-9_-]{1,64})\/resume$/.exec(p.resume ?? '');
    if (!m) return null;
    return { kind: m[1] === 'notifications' ? 'broadcast' : 'notice', id: m[2] };
  }
  if (service === 'customer-receivables-service') return p.kind === 'cursor' ? { kind: 'cursor', service, runId, key: String(p.key) } : null;
  if (p.kind !== 'cursor' && p.kind !== 'chunk') return null;
  return { kind: p.kind, service, runId, key: String(p.key) };
}

/** Each service's cursor route (inventory's and analytics' chunk routes are in resumeParked). */
const CURSOR_RESUME = {
  'inventory-godown-service': ENDPOINTS.inventory.jobCursorResume,
  'analytics-reporting-service': ENDPOINTS.analytics.jobCursorResume,
  'notification-email-service': ENDPOINTS.screens010.notificationJobCursorResume,
  'customer-receivables-service': ENDPOINTS.screens010.priceJobCursorResume,
} as const;

/** POST the resume: it went back to work; a refusal (409 NOT_PARKED, 404 JOB_RUN_NOT_FOUND) throws as the service's ApiError. */
export async function resumeParked(t: ResumeTarget): Promise<void> {
  if ('id' in t) {
    const path = t.kind === 'broadcast' ? pathOf(ENDPOINTS.notifications.resume, { id: t.id }) : pathOf(ENDPOINTS.email.noticeResume, { id: t.id });
    await request(path, { method: 'POST', schema: ResumedSchema });
    return;
  }
  const path =
    t.kind === 'cursor'
      ? pathOf(CURSOR_RESUME[t.service], { runId: t.runId, partition: t.key })
      : pathOf(t.service === 'inventory-godown-service' ? ENDPOINTS.inventory.jobChunkResume : ENDPOINTS.analytics.jobChunkResume, { runId: t.runId, startKey: t.key });
  await request(path, { method: 'POST', schema: ResumedSchema });
}
