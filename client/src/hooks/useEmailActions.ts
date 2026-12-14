// The e-mail writes (P8 phase 3) on notification-email-service, and a customer's address on customer-receivables-service.
// Each refreshes only the live answers that show what it changed (hooks/liveCache.ts), after a refusal too: a refusal
// such as DRAFT_CHANGED or INVALID_MESSAGE_STATE means what is on screen is out of date. Screens call these, never
// api/email.ts directly. A body keeps only the fields the service takes (api/email.ts).
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { ContentBody, EmailSettingsBody, LayoutContentBody, NewTemplateBody, NoticeBody, StatementsBody, TemplatePatch } from '../api/email';
import { invalidateLive, type LiveScope } from './liveCache';

const loadEmail = () => import('../api/email');
type EmailApi = Awaited<ReturnType<typeof loadEmail>>;

export function useEmailActions() {
  const qc = useQueryClient();
  return useMemo(() => {
    const write =
      (...scopes: LiveScope[]) =>
      async <T>(run: (m: EmailApi) => Promise<T>): Promise<T> => {
        try {
          return await run(await loadEmail());
        } finally {
          void invalidateLive(qc, ...scopes);
        }
      };
    const messages = write('emailMessages');
    const templates = write('emailTemplates');
    return {
      // The outbox
      // 0.2.0 part 5-20b: with the screen's Idempotency-Key, so a retry after a lost answer is not a second message
      resend: (id: string, idempotencyKey?: string) => messages((m) => m.resendMessage(id, idempotencyKey)),
      cancel: (id: string, reason: string) => messages((m) => m.cancelMessage(id, reason)),
      requeue: (ids: readonly string[]) => messages((m) => m.requeueMessages(ids)),
      runScheduled: () => messages((m) => m.runScheduled()),
      // A customer's address: the customer's screens and the outbox's list of customers without one
      updateCustomerEmail: (customerId: string, value: string) => write('customers', 'emailMessages')((m) => m.updateCustomerEmail(customerId, value)),
      // Settings
      updateSettings: (body: EmailSettingsBody) => write('emailSettings')((m) => m.updateEmailSettings(body)),
      pause: (reason: string) => write('emailSettings')((m) => m.pauseSending(reason)),
      resume: () => write('emailSettings', 'emailMessages')((m) => m.resumeSending()),
      // 0.2.0 step 5-12: CC and BCC per message type
      createCopies: (messageType: string, cc: readonly string[], bcc: readonly string[]) => write('emailCopies')((m) => m.createCopies(messageType, cc, bcc)),
      updateCopies: (id: string, version: number, cc: readonly string[], bcc: readonly string[]) => write('emailCopies')((m) => m.updateCopies(id, version, cc, bcc)),
      deleteCopies: (id: string, version: number) => write('emailCopies')((m) => m.deleteCopies(id, version)),
      // Templates, drafts and versions
      createTemplate: (body: NewTemplateBody) => templates((m) => m.createTemplate(body)),
      updateTemplate: (key: string, patch: TemplatePatch) => templates((m) => m.updateTemplate(key, patch)),
      deleteTemplate: (key: string) => templates((m) => m.deleteTemplate(key)),
      saveDraft: (key: string, revision: number, content: ContentBody) => templates((m) => m.saveDraft(key, revision, content)),
      discardDraft: (key: string) => templates((m) => m.discardDraft(key)),
      resetDraft: (key: string) => templates((m) => m.resetDraft(key)),
      publish: (key: string, revision: number, changeNote: string) => templates((m) => m.publishTemplate(key, revision, changeNote)),
      restore: (key: string, n: number, revision: number) => templates((m) => m.restoreVersion(key, n, revision)),
      // A test is a message in the outbox too
      sendTest: (key: string) => write('emailMessages')((m) => m.sendTestEmail(key)),
      // Layouts: a template list names its layout
      createLayout: (key: string, name: string, content: LayoutContentBody, isDefault: boolean) => write('emailLayouts')((m) => m.createLayout(key, name, content, isDefault)),
      updateLayout: (key: string, patch: { name?: string; content?: LayoutContentBody; isDefault?: true }) => write('emailLayouts', 'emailTemplates')((m) => m.updateLayout(key, patch)),
      deleteLayout: (key: string) => write('emailLayouts', 'emailTemplates')((m) => m.deleteLayout(key)),
      // Who does not get e-mail
      removeSuppression: (id: string, reason: string) => write('emailBlocked')((m) => m.removeSuppression(id, reason)),
      setOptOut: (customerId: string, optedOut: boolean, reason: string) => write('emailBlocked')((m) => m.setOptOut(customerId, optedOut, reason)),
      // Notices: each one writes its e-mails into the outbox
      // 0.2.0 part 5-20b: with the form's clientRequestId (hooks/useRequestKey.ts), so a second press is the same notice
      sendNotice: (input: NoticeBody, clientRequestId?: string) => write('notices', 'emailMessages')((m) => m.sendNotice(input, clientRequestId)),
      resumeNotice: (id: string) => write('notices')((m) => m.resumeNotice(id)),
      // 0.2.0 step 5-11: a customer group's statements of a month, listed with the notices
      sendStatements: (body: StatementsBody) => write('notices', 'emailMessages')((m) => m.sendStatements(body)),
    };
  }, [qc]);
}
