// The e-mail screens' reads (P8 phase 3), each on useSourced: asked only for the open book and only when the person holds
// the route's permission, keyed [LIVE, book, name, ...inputs] so a write refreshes exactly the names it changes
// (hooks/liveCache.ts, the email* scopes). The calls load the first time an e-mail screen needs one (api/email.ts, a
// chunk of its own). Mail still moving on the server (queued or sending, a notice being written out) is asked again every
// few seconds.
import type {
  ApiDraft,
  ApiCopies,
  ApiCopiesPage,
  ApiEmailSettings,
  ApiLayout,
  ApiLayoutPage,
  ApiLayoutPreview,
  ApiMessage,
  ApiMessagePage,
  ApiNoticePage,
  ApiNoticePreview,
  ApiOptOut,
  ApiOptOutPage,
  ApiPreview,
  ApiSuppression,
  ApiSuppressionPage,
  ApiTemplate,
  ApiTemplatePage,
  ApiVariables,
  ApiVersionDetail,
  ApiVersion,
  ApiVersionPage,
  ApiWithoutEmailPage,
  ContentBody,
  LayoutContentBody,
  MessageFilters,
  NoticeBody,
  RecordStatus,
  SuppressionFilters,
  TemplateFilters,
  TemplateValidation,
} from '../api/email';
import {
  toMessagePage,
  toMessageView,
  toNoticePreview,
  toNoticeView,
  toSenderView,
  toWithoutEmailPage,
  type EmailSenderView,
  type MessagePageView,
  type MessageView,
  type NoticePreviewView,
  type NoticeView,
  type WithoutEmailRow,
} from '../api/emailViews';
import { MOVING_STATUSES } from '../domain/email';
import { useSourced } from './useApi';
import { cursorPageOf, type CursorPageOf, type ServerListQuery } from './useServerList';
import type { CursorQuery } from '../api/paging';

const loadEmail = () => import('../api/email');
const same = <T,>(x: T) => x;

// ---------------------------------------------------------------- the outbox

/**
 * GET /email/messages (email:outbox_view): one page of the outbox by cursor (0.2.0 step 2a-2: page 1 neither a page nor a cursor, a
 * later page its cursor only), by the time made, newest first unless asked.
 */
export const useEmailMessages = (filters: MessageFilters, q: ServerListQuery<'createdAt'>) =>
  useSourced<MessagePageView, ApiMessagePage>({
    route: 'GET /email/messages',
    key: ['email-messages', filters, q.sortOrder, q.cursor ?? '', q.limit],
    live: async (_b, signal) => (await loadEmail()).listMessages(filters, { cursor: q.cursor, limit: q.limit, sortOrder: q.sortOrder }, signal),
    adapt: toMessagePage,
    keepPrevious: true,
    poll: { ms: 5000, while: (p) => p.items.some((m) => MOVING_STATUSES.includes(m.status)) },
  });

/**
 * The whole book's count per status (page 1 of the outbox with no filter, one row): the status chips' figures, and what the
 * mail provider does (the delivery banner).
 */
export const useEmailStatusCounts = (enabled = true) =>
  useSourced<{ counts: Record<string, number>; all: number; allCapped: boolean; sender: EmailSenderView }, ApiMessagePage>({
    route: 'GET /email/messages',
    key: ['email-message-counts'],
    live: async (_b, signal) => (await loadEmail()).listMessages({}, { limit: 1 }, signal),
    adapt: (p) => ({ counts: p.counts ?? {}, all: p.allMessages ?? p.pagination.totalItems ?? 0, allCapped: p.allMessagesCapped === true, sender: toSenderView(p.sender) }),
    enabled,
  });

/** GET /email/messages/:id (email:outbox_view): the frozen message. */
export const useEmailMessage = (id: string | undefined) =>
  useSourced<MessageView, ApiMessage>({
    route: 'GET /email/messages/:id',
    key: ['email-message', id],
    live: async (_b, signal) => (await loadEmail()).getMessage(id!, signal),
    adapt: toMessageView,
    enabled: !!id,
    poll: { ms: 5000, while: (m) => MOVING_STATUSES.includes(m.status) },
  });

/**
 * The message drawn again with its template's live version, from the values it was sent with (POST
 * /email/templates/:key/preview { messageId }): email:template_manage, and the service also asks email:outbox_view.
 * Saves nothing.
 */
export const useMessageTodayPreview = (templateKey: string | undefined, messageId: string | undefined, enabled: boolean) =>
  useSourced<ApiPreview, ApiPreview>({
    route: 'POST /email/templates/:key/preview',
    key: ['email-message-preview', templateKey, messageId],
    live: async (_b, signal) => (await loadEmail()).previewTemplate(templateKey!, { messageId: messageId! }, signal),
    adapt: same,
    enabled: enabled && !!templateKey && !!messageId,
    noRetry: true,
  });

/** GET /email/customers-without-email (email:outbox_view): one page of the book's customers with no address. */
export const useCustomersWithoutEmail = (q: { cursor?: string; limit: number }, enabled = true) =>
  useSourced<CursorPageOf<WithoutEmailRow>, ApiWithoutEmailPage>({
    route: 'GET /email/customers-without-email',
    key: ['customers-without-email', q.cursor ?? '', q.limit],
    live: async (_b, signal) => (await loadEmail()).listCustomersWithoutEmail({ cursor: q.cursor, limit: q.limit }, signal),
    adapt: toWithoutEmailPage,
    keepPrevious: true,
    enabled,
  });

// ---------------------------------------------------------------- settings

/** GET /email/settings (email:settings_manage). */
export const useEmailSettings = (enabled = true) =>
  useSourced<ApiEmailSettings, ApiEmailSettings>({ route: 'GET /email/settings', key: ['email-settings'], live: async (_b, signal) => (await loadEmail()).getEmailSettings(signal), adapt: same, enabled });

// ---------------------------------------------------------------- templates

/** GET /email/templates (email:template_manage): one page, by key. */
export const useEmailTemplates = (filters: TemplateFilters, page: CursorQuery, enabled = true) =>
  useSourced<CursorPageOf<ApiTemplate>, ApiTemplatePage>({
    route: 'GET /email/templates',
    key: ['email-templates', filters, page.cursor ?? '', page.limit],
    live: async (_b, signal) => (await loadEmail()).listTemplates(filters, page, signal),
    adapt: (p) => cursorPageOf(p, same),
    keepPrevious: true,
    enabled,
  });

/** GET /email/templates/:key. */
export const useEmailTemplate = (key: string | undefined) =>
  useSourced<ApiTemplate, ApiTemplate>({ route: 'GET /email/templates/:key', key: ['email-template', key], live: async (_b, signal) => (await loadEmail()).getTemplate(key!, signal), adapt: same, enabled: !!key });

/** GET /email/templates/:key/draft: the draft and its revision (0 with the live content when there is none). */
export const useEmailDraft = (key: string | undefined) =>
  useSourced<ApiDraft, ApiDraft>({ route: 'GET /email/templates/:key/draft', key: ['email-draft', key], live: async (_b, signal) => (await loadEmail()).getDraft(key!, signal), adapt: same, enabled: !!key });

/** POST /email/templates/:key/validate with the content being edited (null: nothing to check yet). Saves nothing. */
export const useDraftValidation = (key: string | undefined, content: ContentBody | null, stamp: string) =>
  useSourced<TemplateValidation, TemplateValidation>({
    route: 'POST /email/templates/:key/validate',
    key: ['email-validate', key, stamp],
    live: async (_b, signal) => (await loadEmail()).validateContent(key!, content!, signal),
    adapt: same,
    enabled: !!key && !!content,
    keepPrevious: true,
    noRetry: true,
  });

/** POST /email/templates/:key/preview with the content being edited, filled with its examples. Saves nothing. */
export const useDraftPreview = (key: string | undefined, content: ContentBody | null, stamp: string) =>
  useSourced<ApiPreview, ApiPreview>({
    route: 'POST /email/templates/:key/preview',
    key: ['email-preview', key, stamp],
    live: async (_b, signal) => (await loadEmail()).previewTemplate(key!, { content: content! }, signal),
    adapt: same,
    enabled: !!key && !!content,
    keepPrevious: true,
    noRetry: true,
  });

/** POST /email/templates/:key/preview of one published version, with its examples. */
export const useVersionPreview = (key: string | undefined, version: number | null) =>
  useSourced<ApiPreview, ApiPreview>({
    route: 'POST /email/templates/:key/preview',
    key: ['email-version-preview', key, version],
    live: async (_b, signal) => (await loadEmail()).previewTemplate(key!, { version: version! }, signal),
    adapt: same,
    enabled: !!key && version !== null,
    noRetry: true,
  });

/** GET /email/templates/:key/versions: the published versions, newest first. */
export const useEmailVersions = (key: string | undefined, page: CursorQuery, enabled = true) =>
  useSourced<CursorPageOf<ApiVersion>, ApiVersionPage>({
    route: 'GET /email/templates/:key/versions',
    key: ['email-versions', key, page.cursor ?? '', page.limit],
    live: async (_b, signal) => (await loadEmail()).listVersions(key!, page, signal),
    adapt: (p) => cursorPageOf(p, same),
    enabled: enabled && !!key,
    keepPrevious: true,
  });

/** GET /email/templates/:key/versions/:n: one version with its content. */
export const useEmailVersion = (key: string | undefined, n: number | null) =>
  useSourced<ApiVersionDetail, ApiVersionDetail>({
    route: 'GET /email/templates/:key/versions/:n',
    key: ['email-version', key, n],
    live: async (_b, signal) => (await loadEmail()).getVersion(key!, n!, signal),
    adapt: same,
    enabled: !!key && n !== null,
  });

/** GET /email/variables: the system values by root, and the data types with their formats. */
export const useEmailVariables = () =>
  useSourced<ApiVariables, ApiVariables>({ route: 'GET /email/variables', key: ['email-variables'], live: async (_b, signal) => (await loadEmail()).getVariables(signal), adapt: same });

// ---------------------------------------------------------------- layouts

/** GET /email/layouts (email:template_manage): one page, by key. */
export const useEmailLayouts = (status: RecordStatus | undefined, page: CursorQuery, enabled = true) =>
  useSourced<CursorPageOf<ApiLayout>, ApiLayoutPage>({
    route: 'GET /email/layouts',
    key: ['email-layouts', status ?? 'all', page.cursor ?? '', page.limit],
    live: async (_b, signal) => (await loadEmail()).listLayouts(status, page, signal),
    adapt: (p) => cursorPageOf(p, same),
    keepPrevious: true,
    enabled,
  });

/** GET /email/template-callers: the services that may be allowed to send a custom template. */
export const useEmailCallers = () =>
  useSourced<string[], string[]>({ route: 'GET /email/template-callers', key: ['email-callers'], live: async (_b, signal) => (await loadEmail()).getTemplateCallers(signal), adapt: same });

/** GET /email/layouts/:key. */
export const useEmailLayout = (key: string | undefined) =>
  useSourced<ApiLayout, ApiLayout>({ route: 'GET /email/layouts/:key', key: ['email-layout', key], live: async (_b, signal) => (await loadEmail()).getLayout(key!, signal), adapt: same, enabled: !!key });

/** POST /email/layouts/:key/preview: sample e-mails in the layout, with the brand and footer being edited. Saves nothing. */
export const useLayoutPreview = (key: string | undefined, content: LayoutContentBody | null, stamp: string) =>
  useSourced<ApiLayoutPreview, ApiLayoutPreview>({
    route: 'POST /email/layouts/:key/preview',
    key: ['email-layout-preview', key, stamp],
    live: async (_b, signal) => (await loadEmail()).previewLayout(key!, content, signal),
    adapt: same,
    enabled: !!key && content !== null,
    keepPrevious: true,
    noRetry: true,
  });

// ---------------------------------------------------------------- copies (0.2.0 step 5-12)

/** GET /email/copies (email:settings_manage): the book's CC and BCC by message type, by cursor. */
export const useEmailCopies = (q: { cursor?: string; limit: number }, enabled = true) =>
  useSourced<CursorPageOf<ApiCopies>, ApiCopiesPage>({
    route: 'GET /email/copies',
    key: ['email-copies', q.cursor ?? '', q.limit],
    live: async (_b, signal) => (await loadEmail()).listCopies({ cursor: q.cursor, limit: q.limit }, signal),
    adapt: (p) => cursorPageOf(p, same),
    keepPrevious: true,
    enabled,
  });

// ---------------------------------------------------------------- who does not get e-mail

/** GET /email/suppressions (email:outbox_view or email:outbox_manage): newest first. */
export const useEmailSuppressions = (filters: SuppressionFilters, q: { cursor?: string; limit: number }, enabled = true) =>
  useSourced<CursorPageOf<ApiSuppression>, ApiSuppressionPage>({
    route: 'GET /email/suppressions',
    key: ['email-suppressions', filters, q.cursor ?? '', q.limit],
    live: async (_b, signal) => (await loadEmail()).listSuppressions(filters, { cursor: q.cursor, limit: q.limit }, signal),
    adapt: (p) => cursorPageOf(p, same),
    keepPrevious: true,
    enabled,
  });

/** GET /email/opt-outs (customer:manage or email:outbox_manage): newest change first. */
export const useEmailOptOuts = (optedOut: boolean | undefined, q: { cursor?: string; limit: number }, enabled = true, changed: { from: string; to: string } = { from: '', to: '' }) =>
  useSourced<CursorPageOf<ApiOptOut>, ApiOptOutPage>({
    route: 'GET /email/opt-outs',
    key: ['email-opt-outs', optedOut ?? 'all', changed.from, changed.to, q.cursor ?? '', q.limit],
    live: async (_b, signal) => (await loadEmail()).listOptOuts(optedOut, { cursor: q.cursor, limit: q.limit }, signal, changed),
    adapt: (p) => cursorPageOf(p, same),
    keepPrevious: true,
    enabled,
  });

// ---------------------------------------------------------------- notices

/** GET /notices (email:notice_send or email:outbox_view): one page, newest first; a notice's counts fill in as it goes out. */
export const useNotices = (page: CursorQuery, enabled = true, sent: { from: string; to: string } = { from: '', to: '' }) =>
  useSourced<CursorPageOf<NoticeView>, ApiNoticePage>({
    route: 'GET /notices',
    key: ['notices', sent.from, sent.to, page.cursor ?? '', page.limit],
    live: async (_b, signal) => (await loadEmail()).listNotices(page, signal, sent),
    adapt: (p) => cursorPageOf(p, toNoticeView),
    keepPrevious: true,
    enabled,
    poll: { ms: 5000, while: (p) => p.items.some((n) => n.status === 'PENDING' || n.status === 'DELIVERING') },
  });

/** POST /notices/preview (email:notice_send): who a notice reaches and how it reads. Saves nothing. */
export const useNoticePreview = (input: NoticeBody, enabled: boolean) =>
  useSourced<NoticePreviewView, ApiNoticePreview>({
    route: 'POST /notices/preview',
    key: ['notice-preview', input],
    live: async (_b, signal) => (await loadEmail()).previewNotice(input, signal),
    adapt: toNoticePreview,
    enabled,
    keepPrevious: true,
    noRetry: true,
  });
