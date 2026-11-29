// Pieces the e-mail screens share: the message status badge, the delivery banner, the e-mail
// area's tabs (Supervisor > E-mail) and where the outbox lives (the sales desk's /billing/email, or the
// supervisor's /admin/email/outbox; both are the same screen).
import { FileText, Inbox, LayoutTemplate, MailWarning, SlidersHorizontal } from 'lucide-react';
import { SectionNav } from '../../components/SectionNav';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { MappedBadge, Notice, type StatusLook } from '../../components/ui';
import { EMAIL_STATUS_LABEL, type EmailStatus } from '../../domain/email';
import type { EmailSenderView } from '../../api/emailViews';
import { useActor } from '../../hooks/useActor';
import { shortName } from '../../lib/format';
import { formatInstant } from '../../lib/time';

export const MESSAGE_STATUS_LOOK: Record<EmailStatus, StatusLook> = {
  QUEUED: { label: EMAIL_STATUS_LABEL.QUEUED, tone: 'blue' },
  SENDING: { label: EMAIL_STATUS_LABEL.SENDING, tone: 'blue' },
  SENT: { label: EMAIL_STATUS_LABEL.SENT, tone: 'emerald' },
  DELIVERED: { label: EMAIL_STATUS_LABEL.DELIVERED, tone: 'emerald' },
  NOT_SENT: { label: EMAIL_STATUS_LABEL.NOT_SENT, tone: 'amber' },
  DELAYED: { label: EMAIL_STATUS_LABEL.DELAYED, tone: 'amber' },
  HELD: { label: EMAIL_STATUS_LABEL.HELD, tone: 'amber' },
  FAILED: { label: EMAIL_STATUS_LABEL.FAILED, tone: 'rose' },
  DELIVERY_FAILED: { label: EMAIL_STATUS_LABEL.DELIVERY_FAILED, tone: 'rose' },
  BOUNCED: { label: EMAIL_STATUS_LABEL.BOUNCED, tone: 'rose' },
  SKIPPED: { label: EMAIL_STATUS_LABEL.SKIPPED, tone: 'slate' },
  CANCELLED: { label: EMAIL_STATUS_LABEL.CANCELLED, tone: 'slate' },
};

/** A message's status; one the screen does not know yet shows in its own words, in grey. */
export const MessageStatusBadge = ({ status }: { status: string }) => <MappedBadge map={MESSAGE_STATUS_LOOK} value={status} dot />;

/**
 * "23 Nov 2026, 10:30 by Ravi K": when and by whom, from the name the service sends with each record (the staff directory's;
 * "System" for the system's own work). Either part is left out when the answer has none.
 */
export function byWords(at: string | null | undefined, name: string | null | undefined): string {
  return [at ? formatInstant(at) : '', name ? `by ${shortName(name)}` : ''].filter(Boolean).join(' ');
}

/** Where the outbox is for this address: the supervisor's e-mail area, or the sales desk. */
export const outboxBase = (pathname: string) => (pathname.startsWith('/admin/') ? '/admin/email/outbox' : '/billing/email');

/** What the mail provider really does, wherever e-mail shows: nothing when it sends to everyone. */
export function DeliveryBanner({ sender, paused }: { sender: EmailSenderView | undefined; paused?: boolean }) {
  if (!sender) return null;
  const allow = sender.allowList;
  if (sender.configured && !allow && !paused) return null;
  // Who still gets real mail, in words. The server sends counts only, never the addresses or domains themselves
  const who = allow
    ? [
        allow.addresses ? `${allow.addresses} exact address${allow.addresses === 1 ? '' : 'es'}` : '',
        allow.domains ? `every address at ${allow.domains} listed domain${allow.domains === 1 ? '' : 's'}` : '',
      ]
        .filter(Boolean)
        .join(', and ')
    : '';
  return (
    <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900" role="status">
      <MailWarning className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0">
        {paused && (
          <>
            <b>Sending is paused.</b> E-mails are made and kept queued; they go out once sending is resumed in the e-mail settings.{' '}
          </>
        )}
        {!sender.configured ? (
          <>
            <b>E-mail delivery is not configured.</b> Every e-mail is rendered and recorded here exactly as it would be sent, then marked <b>Not sent</b>.
          </>
        ) : allow ? (
          <>
            <b>Real mail goes out only to the allow-list</b> ({who || 'a few listed addresses'}). Every other e-mail is written and kept here, marked <b>Not sent</b>.
          </>
        ) : null}
      </span>
    </div>
  );
}

/** The e-mail area's pages, each shown to whoever may read the route that fills it. */
export function useEmailAreaTabs() {
  const { can } = useActor();
  return [
    { to: '/admin/email/templates', label: 'Templates', icon: FileText, show: can(DESK_ACCESS.emailTemplates) },
    { to: '/admin/email/layouts', label: 'Layouts', icon: LayoutTemplate, show: can(DESK_ACCESS.emailTemplates) },
    { to: '/admin/email/outbox', label: 'Outbox', icon: Inbox, show: can(DESK_ACCESS.emailOutbox) || can(DESK_ACCESS.noticesView) || can(DESK_ACCESS.emailSuppressionsView) || can(DESK_ACCESS.emailOptOuts) },
    { to: '/admin/email/settings', label: 'Settings', icon: SlidersHorizontal, show: can(DESK_ACCESS.emailSettings) },
  ].filter((t) => t.show);
}

/** The e-mail area's tabs, under each of its pages' headers (a link each: Tab, then Enter). */
export function EmailAreaNav() {
  const tabs = useEmailAreaTabs();
  // The shared section links (29 Nov 2026): the old row hid its overflow with no scrollbar, so a section past the edge
  // of a phone could not be seen. Spacing is the callers' own, as before.
  return <SectionNav label="E-mail" sections={tabs} className="" />;
}

/** A screen the person's permissions do not open, said plainly instead of an empty page. */
export function NoAccess({ what }: { what: string }) {
  return <Notice tone="neutral">Your role cannot open {what}. Ask the supervisor if you need it.</Notice>;
}
