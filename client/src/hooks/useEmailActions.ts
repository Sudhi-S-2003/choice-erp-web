// The customer e-mail writes, on notification-email-service (Stage 7). Each answers in the narrow shape the screens read.
// A body keeps only the fields the service takes (api/email.ts), and a refused template comes back with the service's own
// list of problems as its message.
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { EmailSettingsBody, NoticeBody } from '../api/email';
import { ApiError } from '../api/errors';
import type { EmailEvent } from '../types';
import { LIVE } from './useApi';

const loadLive = () => import('../api/billingLive');

export interface EmailActions {
  requeue: (ids: string[], actorId: string) => Promise<{ requeued: number }>;
  runScheduled: () => Promise<{ overdue: number; statements: number; skipped: number }>;
  updateCustomerEmail: (customerId: string, value: string, actorId: string) => Promise<{ email: string | null }>;
  updateSettings: (body: EmailSettingsBody, actorId: string) => Promise<unknown>;
  saveTemplate: (event: EmailEvent, draft: { subject: string; body: string }, actorId: string) => Promise<unknown>;
  resetTemplate: (event: EmailEvent, actorId: string) => Promise<unknown>;
  sendNotice: (input: NoticeBody, actorId: string) => Promise<{ noticeNo: string; queued: number; skipped: number }>;
}

/** 422 TEMPLATE_INVALID lists its problems in `details.errors`: those are the message the person needs. */
function templateProblems(e: unknown): never {
  if (e instanceof ApiError && e.code === 'TEMPLATE_INVALID') {
    const errors = (e.details as { errors?: unknown } | null)?.errors;
    if (Array.isArray(errors) && errors.length) throw new ApiError({ status: e.status, code: e.code, message: errors.map(String).join('; '), details: e.details, requestId: e.requestId });
  }
  throw e;
}

function liveActions(refresh: () => void): EmailActions {
  const after = async <T>(p: Promise<T>) => {
    const r = await p;
    refresh();
    return r;
  };
  return {
    requeue: async (ids) => after((await loadLive()).requeueEmails(ids)),
    runScheduled: async () => after((await loadLive()).runScheduledEmails()),
    updateCustomerEmail: async (customerId, value) => after((await loadLive()).updateCustomerEmail(customerId, value)),
    updateSettings: async (body) => after((await loadLive()).updateEmailSettings(body)),
    saveTemplate: async (event, draft) => after((await loadLive()).saveEmailTemplate(event, draft).catch(templateProblems)),
    resetTemplate: async (event) => after((await loadLive()).resetEmailTemplate(event)),
    sendNotice: async (input) => after((await loadLive()).sendNotice(input)),
  };
}

export function useEmailActions(): EmailActions {
  const qc = useQueryClient();
  return useMemo(() => liveActions(() => void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === LIVE })), [qc]);
}
