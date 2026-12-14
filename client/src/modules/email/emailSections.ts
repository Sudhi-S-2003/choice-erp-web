// The e-mail area's pages and the outbox's parts, as data: the area's tabs (./shared.tsx), the outbox's tabs (./Outbox.tsx)
// and the screen search's sub-pages of E-mail and of the sales desk's E-mail outbox (layouts/deskNav.tsx) read these lists,
// so they cannot drift. Each shows to whoever holds any one permission of `need` (the routes that fill it, auth/deskAccess.ts).
import { Copy, FileText, Inbox, LayoutTemplate, SlidersHorizontal, type LucideIcon } from 'lucide-react';
import type { Permission } from '../../auth/permissions.generated';
import { DESK_ACCESS } from '../../auth/deskAccess';

export interface EmailAreaSection {
  to: string;
  label: string;
  icon: LucideIcon;
  need: readonly Permission[];
  keywords?: string;
}

export const EMAIL_AREA_SECTIONS: readonly EmailAreaSection[] = [
  { to: '/admin/email/templates', label: 'Templates', icon: FileText, need: DESK_ACCESS.emailTemplates, keywords: 'messages wording invoice statement' },
  { to: '/admin/email/layouts', label: 'Layouts', icon: LayoutTemplate, need: DESK_ACCESS.emailTemplates, keywords: 'header footer design' },
  { to: '/admin/email/outbox', label: 'Outbox', icon: Inbox, need: [...DESK_ACCESS.emailOutbox, ...DESK_ACCESS.noticesView, ...DESK_ACCESS.emailSuppressionsView, ...DESK_ACCESS.emailOptOuts], keywords: 'sent queued failed mail' },
  { to: '/admin/email/settings', label: 'Settings', icon: SlidersHorizontal, need: DESK_ACCESS.emailSettings, keywords: 'sender pause allow list delivery' },
  // 0.2.0 step 5-12: CC and BCC per message type, email:settings_manage
  { to: '/admin/email/copies', label: 'Copies', icon: Copy, need: DESK_ACCESS.emailCopies, keywords: 'cc bcc' },
];

export type OutboxTab = 'messages' | 'missing' | 'blocked' | 'opt-outs' | 'notices';

export interface OutboxTabDef {
  value: OutboxTab;
  label: string;
  need: readonly Permission[];
  keywords?: string;
}

/** The outbox's parts: the first one offered is the page itself, the others ?tab=<part> (./Outbox.tsx outboxSections). */
export const OUTBOX_TABS: readonly OutboxTabDef[] = [
  { value: 'messages', label: 'E-mails', need: DESK_ACCESS.emailOutbox, keywords: 'sent queued failed' },
  { value: 'missing', label: 'Customers without e-mail', need: DESK_ACCESS.emailOutbox, keywords: 'no address missing' },
  { value: 'blocked', label: 'Blocked addresses', need: DESK_ACCESS.emailSuppressionsView, keywords: 'bounced suppressed' },
  { value: 'opt-outs', label: 'Notice opt-outs', need: DESK_ACCESS.emailOptOuts, keywords: 'unsubscribed' },
  { value: 'notices', label: 'Notices', need: DESK_ACCESS.noticesView, keywords: 'customer notices' },
];
