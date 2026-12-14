// The e-mail screens (P8 phase 3), rendered on the server (no DOM) with the signed-in person's permissions set here and the
// live answers put in the query cache as the reads would leave them: e-mail HTML only ever in a sandboxed frame, publishing
// only with email:template_publish, the settings only with email:settings_manage, the outbox's tabs by their own reads, the
// validation list, the block forms, the keys, the menus and the activity log's links.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../../config';
import { frameSrc, type ApiDraft, type ApiEmailSettings, type ApiTemplate } from '../../api/email';
import { toMessageView, type MessageView } from '../../api/emailViews';
import { checksFor, deskNav, NO_COUNTS } from '../../layouts/deskNav';
import { LIVE } from '../../hooks/useApi';
import { KEYS } from '../../keyboard/keys';
import { SEEDED_ROLE_PERMISSIONS } from '../../test/seededRoles.generated';
import { docTarget, docWords } from '../management/ActivityLog';
import { BlockCard } from './BlockForms';
import { EmailFrame, EmailPreview } from './EmailFrame';
import EmailSettings, { settingsBodyOf, settingsFormOf, settingsProblems } from './EmailSettings';
import { accentOf, accentProblemOf, layoutContentOf, layoutFormOf, ratioText, whiteContrast } from './LayoutEditor';
import { LayoutRows } from './LayoutList';
import { VersionHistory } from './VersionHistory';
import { MessageBody } from './MessagePage';
import { noticeMissing } from './Notices';
import Outbox, { outboxSections, outboxStatusOptions } from './Outbox';
import { EMAIL_STATUS_LABEL, HELD_AT_PROVIDER_NOTE } from '../../domain/email';
import { activeSection } from '../../components/SectionNav';
import { clearOutboxFilters, outboxFiltersOf, outboxLink, withOutboxFilter } from './outboxFilters';
import TemplateEditor, { IssuesPanel } from './TemplateEditor';
import TemplateList, { customKeyOf, newTemplateProblem, ONLY_CUSTOM, templateFiltersOf } from './TemplateList';
import { blockFromRaw, editorFromContent, issueWhere } from './templateModel';
import { PickerDialog } from './ValuePicker';

const session = vi.hoisted(() => ({ state: { me: null, activeCompany: 'CTL' as string | null, permissions: new Set<string>() as ReadonlySet<string> } }));
vi.mock('../../auth/session', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../auth/session')>();
  const useSession = Object.assign(<T,>(select: (s: typeof session.state) => T) => select(session.state), { getState: () => session.state, subscribe: () => () => undefined });
  return { ...real, useSession };
});
// Leaving a screen with unsaved typing asks through the data router, which a server render has not got
vi.mock('../../hooks/useUnsavedGuard', () => ({ useUnsavedGuard: () => () => undefined, hasUnsavedChanges: () => false }));
const realError = console.error;
const quiet = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
  if (!String(args[0]).includes('useLayoutEffect does nothing on the server')) realError(...args);
});
afterAll(() => quiet.mockRestore());

const holding = (...permissions: string[]) => {
  session.state = { ...session.state, permissions: new Set(permissions) };
};

let qc: QueryClient;
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
const put = (key: unknown[], data: unknown) => qc.setQueryData([LIVE, 'CTL', ...key], data);
const render = (el: ReactNode, url = '/', path = '*') =>
  renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path={path} element={el} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

/** The HTML the service still sends in its answers: the web must not draw it anywhere. */
const HOSTILE = '<!doctype html><html><head><style>@media (prefers-color-scheme:dark){.e-bg{background:#0b1015!important}}</style></head><body class="e-bg"><script>alert(document.cookie)</script><p>Dear Technocity</p></body></html>';
const API = 'https://stg.api.choice.sudhi.online';
const TOKEN = 'Ab3_-'.repeat(8) + 'xyz';
const FRAME = `/email/frame/${TOKEN}`;
beforeEach(() => setConfigForTests({ apiBaseUrl: API }));

/** The frame tags of some markup. */
const frames = (html: string) => html.match(/<iframe[^>]*>/g) ?? [];

describe('e-mail HTML only in the sandboxed frame, loaded from the frame route', () => {
  it('the frame loads the frame route under the API base, with an empty sandbox, no srcdoc, no allow-*, no referrer', () => {
    const html = renderToStaticMarkup(<EmailFrame src={`${API}${FRAME}`} title="Invoice: preview" />);
    const [frame] = frames(html);
    expect(frame).toContain(`src="${API}${FRAME}"`);
    expect(frame).toContain('sandbox=""');
    expect(frame).not.toMatch(/srcdoc/i);
    expect(frame).not.toMatch(/allow-scripts|allow-same-origin|allow-forms|allow-popups|allow-top-navigation|allow="/);
    expect(frame).toMatch(/referrerpolicy="no-referrer"/i);
  });

  it('the preview asks the frame route for the dark view with ?view=dark, and never draws the HTML itself', () => {
    const wide = renderToStaticMarkup(<EmailPreview email={{ subject: 'Invoice <b>CW-1</b>', preheader: 'Pay by Friday', frameUrl: FRAME, text: 'Dear Technocity' }} title="Preview" note="Not sent." onRefresh={() => undefined} />);
    expect(frames(wide)).toHaveLength(1);
    expect(frames(wide)[0]).toContain(`src="${API}${FRAME}"`);
    expect(wide).toContain('Invoice &lt;b&gt;CW-1&lt;/b&gt;');
    for (const words of ['As the reader sees it', 'Plain text', 'Wide', 'Phone', 'Dark', 'Show again']) expect(wide).toContain(words);
    expect(wide).not.toMatch(/srcdoc/i);
    // The dark view is the frame route's own: the same token with ?view=dark
    const src = (dark: boolean) => (dark ? `${API}${FRAME}?view=dark` : `${API}${FRAME}`);
    expect(frameSrc(FRAME, true)).toBe(src(true));
    expect(renderToStaticMarkup(<EmailFrame src={src(true)} title="Dark" view="dark" />)).toContain('width:375px');
  });

  it('with no frame (the service could not make one) says so plainly and offers to ask again; never a fall-back', () => {
    const html = renderToStaticMarkup(<EmailPreview email={{ subject: 's', preheader: '', frameUrl: null, text: 'Line <one>' }} title="Text" onRefresh={() => undefined} />);
    expect(frames(html)).toHaveLength(0);
    expect(html).not.toMatch(/srcdoc/i);
    expect(html).toContain('The e-mail cannot be shown as the reader sees it right now');
    expect(html).toContain('Show again');
    // A frame path that is not one of the service's is no frame either
    expect(frames(renderToStaticMarkup(<EmailPreview email={{ subject: 's', preheader: '', frameUrl: 'https://evil.example/x', text: null }} title="x" />))).toHaveLength(0);
  });
});

const MESSAGE = {
  id: 'm1',
  companyId: 'CTL',
  messageNo: 'MSG-00420/26-27',
  templateId: 'tpl-1',
  templateKey: 'invoice.copy',
  templateVersionId: 'ver-3',
  templateVersion: 3,
  layoutId: 'lay-1',
  category: 'TRANSACTIONAL',
  customerId: 'cust-105',
  recipientUserId: null,
  to: 'accounts@technocity.example',
  fromName: 'Choice Trade Links',
  fromAddress: 'no-reply@choice.example',
  replyTo: 'accounts@choice.example',
  subject: 'Invoice CW-05696/26-27',
  preheader: 'Payment: Due by 16 Oct 2026.',
  html: HOSTILE,
  frameUrl: FRAME,
  text: 'Dear Technocity Food Court,',
  attachments: [],
  attachmentsSent: [],
  values: { data: { invoiceNo: 'CW-05696/26-27' }, system: { company: { name: 'Choice Trade Links' } } },
  listUnsubscribe: null,
  bodiesPrunedAt: null,
  status: 'DELIVERED',
  reason: null,
  attempts: 1,
  nextAttemptAt: null,
  lastAttemptAt: null,
  sentAt: '2026-11-23T05:00:02.000Z',
  deliveredAt: '2026-11-23T05:00:09.000Z',
  bouncedAt: null,
  deliveryUpdatedAt: null,
  deliveryDetails: null,
  history: [{ at: '2026-11-23T05:00:00.000Z', status: 'QUEUED', note: null }],
  refs: {},
  triggeredBy: 'usr-anjali',
  createdAt: '2026-11-23T05:00:00.000Z',
  customerName: 'Technocity Food Court',
  triggeredByName: 'Anjali M',
  podPhotoUrl: null,
  orderNo: null,
  invoiceNo: 'CW-05696/26-27',
  // 0.2.0 step 5-12: the frozen copies
  cc: [] as string[],
  bcc: [] as string[],
};
const message = (): MessageView => toMessageView(MESSAGE as Parameters<typeof toMessageView>[0]);

describe('the frozen message', () => {
  it('shows the HTML as it went out in the frame, the values used, and the template version it came from', () => {
    holding('email:outbox_view');
    const html = render(<MessageBody m={message()} onRefresh={() => undefined} />);
    expect(frames(html)).toHaveLength(1);
    expect(frames(html)[0]).toContain(`src="${API}${FRAME}"`);
    expect(frames(html)[0]).toContain('sandbox=""');
    // The answer's own HTML is never drawn, not even escaped into an attribute
    expect(html).not.toContain('alert(document.cookie)');
    expect(html).toContain('Show again');
    expect(html).toContain('As it went out. It never changes.');
    expect(html).toContain('{{data.invoiceNo}}');
    expect(html).toContain('{{company.name}}');
    expect(html).toContain('Sent by the caller (data)');
    expect(html).toContain('Filled in by the system');
    expect(html).toContain('version 3');
    // Today's version needs the template's preview route as well as the outbox
    expect(html).not.toContain('Preview with today');
  });

  it('offers "Preview with today\'s version" to a person who may preview templates and read the outbox', () => {
    holding('email:outbox_view', 'email:template_manage');
    expect(render(<MessageBody m={message()} />)).toContain('Preview with today&#x27;s version');
  });

  it('says plainly when the body was removed after 24 months', () => {
    holding('email:outbox_view');
    const pruned = toMessageView({ ...MESSAGE, html: null, frameUrl: null, text: null, values: null, bodiesPrunedAt: '2028-11-23T00:00:00.000Z' } as Parameters<typeof toMessageView>[0]);
    const html = render(<MessageBody m={pruned} />);
    expect(html).toContain('after 24 months');
    expect(html).not.toContain('<iframe');
  });

  it('a message whose frame could not be made says so, with a way to ask again', () => {
    holding('email:outbox_view');
    const noFrame = toMessageView({ ...MESSAGE, frameUrl: null } as Parameters<typeof toMessageView>[0]);
    const html = render(<MessageBody m={noFrame} onRefresh={() => undefined} />);
    expect(frames(html)).toHaveLength(0);
    expect(html).toContain('cannot be shown as the reader sees it right now');
    expect(html).toContain('Show again');
  });
});

const TEMPLATE: ApiTemplate = {
  key: 'custom.price_list',
  name: 'Price list update',
  description: 'When a new price list takes effect',
  category: 'TRANSACTIONAL',
  audience: 'CUSTOMER',
  origin: 'CUSTOM',
  enabled: true,
  status: 'ACTIVE',
  paused: null,
  layoutKey: 'default',
  allowedCallers: ['inventory-godown-service'],
  liveVersion: 2,
  draft: { revision: 4, savedAt: '2026-11-23T04:00:00.000Z', savedBy: 'usr-divya', savedByName: 'Divya R (Billing)' },
  newerDefault: false,
  createdBy: 'usr-ravi',
  createdByName: 'Ravi K',
  createdAt: '2026-11-20T00:00:00.000Z',
  updatedBy: 'usr-anjali',
  updatedByName: 'Anjali M',
  updatedAt: '2026-11-23T04:00:00.000Z',
};
const DRAFT: ApiDraft = {
  exists: true,
  revision: 4,
  content: {
    subject: 'New prices from {{data.effectiveFrom}}',
    preheader: null,
    header: { text: 'New price list' },
    blocks: [{ type: 'text', text: 'Hello {{recipient.name}},' }, { type: 'details', rows: [{ label: 'From', value: '{{data.effectiveFrom}}' }] }],
    footer: null,
    variables: [{ name: 'effectiveFrom', type: 'date', required: true, label: 'Effective from', example: '2026-12-01' }],
  },
  savedAt: '2026-11-23T04:00:00.000Z',
  savedBy: 'usr-divya',
  savedByName: 'Divya R (Billing)',
  validation: { ok: true, errors: [], warnings: [] },
};

const editor = () => {
  put(['email-template', TEMPLATE.key], TEMPLATE);
  put(['email-draft', TEMPLATE.key], DRAFT);
  return render(<TemplateEditor />, `/admin/email/templates/${TEMPLATE.key}`, '/admin/email/templates/:key');
};

describe('the template editor by permission', () => {
  it('a maker (email:template_manage) saves drafts and tests, and is told a checker publishes', () => {
    holding('email:template_manage', 'order:credit_override');
    const html = editor();
    expect(html).toContain('Save draft');
    expect(html).toContain('Send a test to me');
    expect(html).toContain('Versions');
    expect(html).not.toContain('>Publish');
    expect(html).toContain('a person who publishes templates checks the draft');
    // A custom template is deleted by the checker only
    expect(html).not.toContain('Delete');
    // Its values are declared here: a custom template's are forms
    expect(html).toContain('Add a value');
  });

  it('says who made the template, who changed it last and who saved the draft (by name, without the role)', () => {
    holding('email:template_manage', 'order:credit_override');
    const html = editor();
    expect(html).toMatch(/Made [^<]*by Ravi K · last changed [^<]*by Anjali M/);
    expect(html).toMatch(/draft saved [^<]*by Divya R(?! \()/);
  });

  it('the version history names who published each version, and who drafted it when that was someone else', () => {
    holding('email:template_manage');
    put(['email-versions', TEMPLATE.key, 1, 10], {
      items: [
        { number: 2, state: 'PUBLISHED', live: true, changeNote: 'Shorter subject', contentHash: 'h2', createdBy: 'usr-divya', createdByName: 'Divya R', createdAt: '', publishedBy: 'usr-ravi', publishedByName: 'Ravi K', publishedAt: '2026-11-23T05:00:00.000Z' },
        { number: 1, state: 'PUBLISHED', live: false, changeNote: 'First', contentHash: 'h1', createdBy: 'usr-ravi', createdByName: 'Ravi K', createdAt: '', publishedBy: 'usr-ravi', publishedByName: 'Ravi K', publishedAt: '2026-11-21T05:00:00.000Z' },
      ],
      pagination: { totalItems: 2, totalPages: 1, currentPage: 1, limit: 10, hasNextPage: false, hasPrevPage: false },
    });
    const html = render(<VersionHistory templateKey={TEMPLATE.key} name={TEMPLATE.name} onRestore={() => undefined} restoring={null} mayRestore onClose={() => undefined} />);
    expect(html).toMatch(/published [^<]*by Ravi K/);
    expect(html).toContain('Drafted by Divya R');
    // Version 1 was drafted and published by the same person: said once
    expect((html.match(/Drafted by/g) ?? []).length).toBe(1);
  });

  it('a layout names who changed it last, when the service sends the name', () => {
    holding('email:template_manage');
    const layout = { key: 'default', name: 'Default', isDefault: true, status: 'ACTIVE' as const, brand: { wordmark: 'Choice', accent: null }, footer: { customer: [], staff: [] }, templates: 12, updatedBy: 'usr-ravi', updatedByName: 'Ravi K', createdAt: '', updatedAt: '2026-11-23T05:00:00.000Z' };
    expect(render(<LayoutRows rows={[layout]} onOpen={() => undefined} />)).toMatch(/Changed [^<]*by Ravi K/);
    expect(render(<LayoutRows rows={[{ ...layout, updatedByName: undefined }]} onOpen={() => undefined} />)).not.toContain(' by ');
  });

  it('a checker (email:template_publish) also publishes and deletes', () => {
    holding('email:template_manage', 'email:template_publish');
    const html = editor();
    expect(html).toContain('Publish');
    expect(html).toContain('Ctrl+Enter');
    expect(html).toContain('Delete');
  });

  it('without email:template_manage the editor does not open', () => {
    holding('email:outbox_view');
    expect(editor()).toContain('Your role cannot open the e-mail templates');
  });

  it('every text field has its "Insert value" button and an id the issues go to', () => {
    holding('*');
    const html = editor();
    expect(html).toContain('id="tpl-subject"');
    expect(html).toContain('id="tpl-preheader"');
    expect(html).toContain('id="tpl-blocks-0-text"');
    expect(html).toContain('id="tpl-blocks-1-rows-0-value"');
    expect((html.match(/Insert value<span class="sr-only">/g) ?? []).length).toBeGreaterThan(4);
    // No HTML is written anywhere: no rich editor, no contenteditable
    expect(html).not.toContain('contenteditable');
  });

  it('a built-in template shows its values read only', () => {
    holding('*');
    put(['email-template', 'invoice.copy'], { ...TEMPLATE, key: 'invoice.copy', origin: 'SYSTEM', allowedCallers: [] });
    put(['email-draft', 'invoice.copy'], DRAFT);
    const html = render(<TemplateEditor />, '/admin/email/templates/invoice.copy', '/admin/email/templates/:key');
    expect(html).toContain('come from its event and cannot change');
    expect(html).not.toContain('Add a value');
    expect(html).toContain('Reset to default');
  });
});

describe('the validation list', () => {
  it('lists errors to fix and warnings to look at, each with where it is and a way to go to it', () => {
    const state = editorFromContent(DRAFT.content!, 'CUSTOM');
    const html = renderToStaticMarkup(
      <IssuesPanel
        errors={[{ path: 'blocks[1].rows[0].value', rule: 'UNKNOWN_VARIABLE', message: 'data.efectiveFrom is not declared' }]}
        warnings={[{ path: 'subject', rule: 'TOO_LONG', message: 'Phones cut a subject over 70 characters' }]}
        checking={false}
        failure={null}
        where={(p) => issueWhere(p, state)}
        onGoTo={() => undefined}
      />,
    );
    expect(html).toContain('1 to fix, 1 to look at');
    expect(html).toContain('To fix before publishing');
    expect(html).toContain('Block 2 (Details panel), row 1, value');
    expect(html).toContain('Unknown value');
    expect(html).toContain('data.efectiveFrom is not declared');
    expect(html).toContain('To look at (publishing is still allowed)');
    expect((html.match(/>Go to</g) ?? []).length).toBe(2);
    const none = renderToStaticMarkup(<IssuesPanel errors={[]} warnings={[]} checking={false} failure={null} where={(p) => p} onGoTo={() => undefined} />);
    expect(none).toContain('None: it can be published.');
  });

  it('a block shows its own field’s issue under the field', () => {
    const html = renderToStaticMarkup(
      <BlockCard
        block={blockFromRaw({ type: 'button', label: 'Open', url: 'https://evil.example/x' })}
        index={0}
        count={2}
        onChange={() => undefined}
        onMove={() => undefined}
        onRemove={() => undefined}
        conditions={[{ value: 'data.link', label: 'Link (data.link)' }]}
        lists={[]}
        issues={{ errors: [{ path: 'blocks[0].url', rule: 'LINK_HOST_NOT_ALLOWED', message: 'Links may point only to the hosts in the e-mail settings' }], warnings: [] }}
      />,
    );
    expect(html).toContain('Block 1: Button');
    expect(html).toContain('id="tpl-blocks-0-url"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('Links may point only to the hosts in the e-mail settings');
    expect(html).toContain('Move block 1 up');
    expect(html).toContain('Move block 1 down');
    expect(html).toContain('Remove block 1');
    expect(html).toContain('data-move="blocks"');
  });
});

describe('the value picker', () => {
  it('groups the values with their types, a format to choose for a date', () => {
    const data = [{ name: 'effectiveFrom', type: 'date', label: 'Effective from', required: true, item: [] }];
    const catalog = { providers: [{ root: 'company', description: 'The company', audiences: ['CUSTOMER' as const], fields: [{ name: 'name', path: 'company.name', type: 'text', required: true, description: 'Trading name', example: 'Choice' }] }], dataTypes: [] };
    const html = renderToStaticMarkup(<PickerDialog target={{ label: 'subject', el: () => null, set: () => undefined }} catalog={catalog} audience="CUSTOMER" data={data} onPick={() => undefined} onClose={() => undefined} />);
    expect(html).toContain('Filled in by the system');
    expect(html).toContain('Sent by the caller (data)');
    expect(html).toContain('{{company.name}}');
    expect(html).toContain('{{data.effectiveFrom}}');
    expect(html).toContain('Date');
    expect(html).toContain('16 October 2026');
    expect(html).toContain('data-pick');
  });
});

const SETTINGS: ApiEmailSettings = {
  senderName: 'Choice Trade Links',
  senderAddress: 'no-reply@choice.example',
  replyTo: '',
  creditWarnPct: 80,
  overdueDays: [7, 15, 30],
  linkHosts: ['www.choice.example'],
  sendingPaused: false,
  pausedReason: null,
  pausedBy: null,
  pausedAt: null,
  updatedBy: null,
  updatedAt: null,
  appLinkHost: 'erp.choice.example',
  allowedSenderDomains: ['choice.example'],
  allowedReplyToDomains: ['choice.example'],
  sendingPausedGlobally: false,
  sender: { name: 'postal', configured: true, allowList: null },
};

describe('the e-mail settings', () => {
  it('open only with email:settings_manage', () => {
    put(['email-settings'], SETTINGS);
    holding('email:template_manage', 'email:outbox_manage');
    expect(render(<EmailSettings />)).toContain('Your role cannot open the e-mail settings');
    holding('email:settings_manage');
    const html = render(<EmailSettings />);
    expect(html).toContain('Sender address');
    expect(html).toContain('Links e-mails may carry');
    expect(html).toContain('Pause sending');
    expect(html).toContain('erp.choice.example');
  });

  it('checks the sender and reply-to domains, the hosts and the days going up, as the service does', () => {
    const f = settingsFormOf(SETTINGS);
    expect(settingsProblems(f, SETTINGS)).toEqual({});
    expect(settingsProblems({ ...f, senderAddress: 'x@gmail.com', replyTo: 'me@gmail.com', linkHosts: ['https://x.com/a'], overdueDays: ['15', '7', ''], creditWarnPct: '0' }, SETTINGS)).toEqual({
      senderAddress: 'The sender must be on choice.example: the mail server sends for those only.',
      replyTo: "The reply-to must be one of the company's own mailboxes, on choice.example.",
      linkHosts: 'https://x.com/a is not a host name: write it as www.example.com, with no https:// or path.',
      creditWarnPct: 'A whole number from 1 to 100.',
      overdueDays: 'The days must go up: for example 7, 15, 30.',
    });
    expect(settingsBodyOf({ ...f, overdueDays: ['7', '', '30'] })).toEqual({ senderName: 'Choice Trade Links', senderAddress: 'no-reply@choice.example', replyTo: '', linkHosts: ['www.choice.example'], creditWarnPct: 80, overdueDays: [7, 30] });
  });
});

describe('the outbox', () => {
  it('shows each tab only to whoever may read the route behind it', () => {
    put(['email-message-counts'], { items: [], pagination: { totalItems: 0, limit: 1 }, nextCursor: null, counts: {}, allMessages: 0, sender: { name: 'postal', configured: true } });
    const tabs = (html: string) => ['E-mails', 'Customers without e-mail', 'Blocked addresses', 'Notice opt-outs', 'Notices'].filter((t) => html.includes(`>${t}`));
    holding(...SEEDED_ROLE_PERMISSIONS.BILLING);
    expect(tabs(render(<Outbox />, '/billing/email'))).toEqual(['E-mails', 'Customers without e-mail', 'Blocked addresses', 'Notice opt-outs', 'Notices']);
    holding('email:outbox_view');
    expect(tabs(render(<Outbox />, '/billing/email'))).toEqual(['E-mails', 'Customers without e-mail', 'Blocked addresses', 'Notices']);
    holding('customer:manage');
    expect(render(<Outbox />, '/billing/email')).toContain('Customers who stopped notices');
    holding('reports:executive_dashboard');
    expect(render(<Outbox />, '/billing/email')).toContain('Nothing here for your role');
  });

  it('offers "Check reminders now" only with email:outbox_manage', () => {
    holding('email:outbox_view');
    expect(render(<Outbox />, '/billing/email')).not.toContain('Check reminders now');
    holding('email:outbox_view', 'email:outbox_manage');
    expect(render(<Outbox />, '/billing/email')).toContain('Check reminders now');
  });

  it('keeps its filters in the address, dropping what the service would refuse', () => {
    const f = outboxFiltersOf(new URLSearchParams('tab=messages&q=invoice&status=FAILED&template=invoice.copy&customer=cust-105&from=2026-11-01&to=2026-11-23'));
    expect(f).toEqual({ search: 'invoice', statuses: ['FAILED'], template: 'invoice.copy', customerId: 'cust-105', from: '2026-11-01', to: '2026-11-23' });
    expect(outboxFiltersOf(new URLSearchParams('status=WHATEVER&template=Invoice Copy&customer=a b&from=2026-13-01&to=2026-11-01'))).toEqual({ search: undefined, statuses: undefined, template: undefined, customerId: undefined, from: undefined, to: '2026-11-01' });
    expect(outboxFiltersOf(new URLSearchParams('from=2026-11-20&to=2026-11-01')).to).toBeUndefined();
    expect(withOutboxFilter(new URLSearchParams('tab=messages'), 'status', 'SENT').toString()).toBe('tab=messages&status=SENT');
    expect(clearOutboxFilters(new URLSearchParams('tab=blocked&q=x')).toString()).toBe('tab=blocked');
    expect(outboxLink('/billing/email', 'notice.broadcast', ' Holiday ')).toBe('/billing/email?tab=messages&template=notice.broadcast&q=Holiday');
  });

  it('has its parts as tabs in the address (29 Nov 2026), the old ?tab= links marking their part', () => {
    const tabs = [
      { value: 'messages' as const, label: 'E-mails' },
      { value: 'blocked' as const, label: 'Blocked addresses' },
      { value: 'notices' as const, label: 'Notices' },
    ];
    const sections = outboxSections('/billing/email', tabs, '1,000+');
    expect(sections).toEqual([
      { to: '/billing/email', label: 'E-mails (1,000+)' },
      { to: '/billing/email?tab=blocked', label: 'Blocked addresses' },
      { to: '/billing/email?tab=notices', label: 'Notices' },
    ]);
    expect(activeSection('/billing/email', sections, '?tab=messages&template=notice.broadcast')).toBe('/billing/email');
    expect(activeSection('/billing/email', sections, '?tab=notices')).toBe('/billing/email?tab=notices');
    holding(...SEEDED_ROLE_PERMISSIONS.BILLING);
    expect(render(<Outbox />, '/billing/email')).toContain('aria-label="Outbox"');
  });

  it('offers each status as a chip with the whole book’s count, a chosen one with none included', () => {
    expect(outboxStatusOptions(null).map((o) => o.count)).toEqual(Array(8).fill(null));
    const opts = outboxStatusOptions({ SENT: 4, DELAYED: 2, HELD_AT_PROVIDER: 0 }, 'HELD_AT_PROVIDER');
    expect(opts.find((o) => o.value === 'SENT')).toEqual({ value: 'SENT', label: 'Sent', count: 4 });
    expect(opts.find((o) => o.value === 'FAILED')?.count).toBe(0);
    expect(opts.map((o) => o.value).slice(8)).toEqual(['DELAYED', 'HELD_AT_PROVIDER']);
  });

  it('names mail Postal holds, and says Postal deletes it after 7 days unless released (D2-45)', () => {
    expect(EMAIL_STATUS_LABEL.HELD_AT_PROVIDER).toBe('Held by the mail server');
    expect(HELD_AT_PROVIDER_NOTE).toMatch(/deletes held e-mail after 7 days unless it is released/);
  });

  it('has the customer as one of the bar’s filters, its pill taken off by the one "Clear filters" too', () => {
    put(['email-message-counts'], { items: [], pagination: { totalItems: 0, limit: 1 }, nextCursor: null, counts: { SENT: 3 }, allMessages: 3, sender: { name: 'postal', configured: true } });
    holding('email:outbox_view');
    const html = render(<Outbox />, '/billing/email?customer=cust-105&status=SENT');
    expect(html).toContain('aria-label="Remove Customer: one customer"');
    // 29 Nov 2026: no picker of its own on the right any more
    expect(html).not.toContain('id="outbox-customer"');
    expect(html).toContain('Clear filters');
    expect(html).toMatch(/aria-pressed="true"[^>]*>Sent/);
  });

  it('searches every template on the server once the Template filter opens, and names a chosen one in its pill', () => {
    holding('email:outbox_view', 'email:template_manage');
    const builtIn = render(<Outbox />, '/billing/email?template=invoice.copy');
    expect(builtIn).toContain('aria-label="Remove Template: Invoice copy"');
    // Not asked before the filter opens (29 Nov 2026: the first 50 custom templates were read on every visit, and no more)
    const asked = qc.getQueryCache().findAll({ queryKey: [LIVE, 'CTL', 'email-templates'] });
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.every((q) => q.isDisabled())).toBe(true);
    const custom = render(<Outbox />, '/billing/email?template=custom.price_list_update');
    expect(custom).toContain('aria-label="Remove Template: custom.price_list_update"');
  });
});

describe('the templates list', () => {
  it('has "Only made here" as a switch on ?origin=CUSTOM, and a link’s ?origin=SYSTEM as a pill', () => {
    holding('email:template_manage');
    const custom = render(<TemplateList />, '/admin/email/templates?origin=CUSTOM');
    expect(ONLY_CUSTOM).toBe('Only made here');
    expect(custom).toMatch(/type="checkbox"[^>]*checked=""[^>]*\/>Only made here/);
    expect(custom).toContain('aria-label="Remove Only made here"');
    const system = render(<TemplateList />, '/admin/email/templates?origin=SYSTEM');
    expect(system).toContain('Only built in');
    expect(system).not.toMatch(/checked=""[^>]*\/>Only made here/);
  });
});

describe('the forms’ own checks', () => {
  it('a new custom template’s key and name', () => {
    expect(customKeyOf('Price List-Update')).toBe('custom.price_list_update');
    expect(customKeyOf('custom.offers')).toBe('custom.offers');
    expect(newTemplateProblem({ key: '', name: 'x' })).toMatch(/Give the template a key/);
    expect(newTemplateProblem({ key: '9lives', name: 'x' })).toMatch(/lower-case letters/);
    expect(newTemplateProblem({ key: 'offers', name: ' ' })).toBe('Give the template a name.');
    expect(newTemplateProblem({ key: 'offers', name: 'Offers' })).toBeNull();
    expect(templateFiltersOf(new URLSearchParams('category=SECURITY&audience=STAFF&origin=CUSTOM&status=ARCHIVED&q=inv'))).toEqual({ category: undefined, audience: 'STAFF', origin: 'CUSTOM', status: 'ARCHIVED', q: 'inv' });
  });

  it('a layout’s colour, brand and footer', () => {
    expect(accentOf('#0B5D6B')).toBe('#0b5d6b');
    expect(accentOf('0b5d6b')).toBe('#0b5d6b');
    expect(accentOf('teal')).toBeNull();
    // White text on the colour: the e-mail service's 4.5:1 rule, told before the round trip
    expect(whiteContrast('#ffffff')).toBeCloseTo(1, 5);
    expect(whiteContrast('#000000')).toBeCloseTo(21, 5);
    expect(ratioText(whiteContrast('#ff0000'))).toBe('3.9:1'); // pure red fails
    expect(ratioText(4.46)).toBe('4.4:1'); // never rounded up to a passing figure
    expect(accentProblemOf('')).toBeNull();
    expect(accentProblemOf('#076a7f')).toBeNull();
    expect(accentProblemOf('teal')).toMatch(/#rrggbb/);
    expect(accentProblemOf('FF0000')).toMatch(/only 3\.9:1; it needs 4\.5:1/);
    const form = layoutFormOf({ key: 'default', name: 'Default', isDefault: true, status: 'ACTIVE', brand: { wordmark: 'Choice', accent: null }, footer: { customer: ['A'], staff: [] }, templates: 12, updatedBy: 'x', createdAt: '', updatedAt: '' });
    expect(layoutContentOf(form)).toEqual({ brand: { wordmark: 'Choice' }, footer: { customer: ['A'], staff: [] } });
    expect(layoutContentOf({ ...form, accent: '#0b5d6b' }).brand).toEqual({ wordmark: 'Choice', accent: '#0b5d6b' });
  });

  it('a notice says what it still lacks', () => {
    expect(noticeMissing({ title: '', body: 'x', audience: { kind: 'ALL' } })).toMatch(/Write a title/);
    expect(noticeMissing({ title: 'Hi', body: 'x', audience: { kind: 'ALL' } })).toMatch(/at least 3/);
    expect(noticeMissing({ title: 'Holiday', body: 'x', audience: { kind: 'TYPES', types: [] } })).toMatch(/customer type/);
    expect(noticeMissing({ title: 'Holiday', body: 'Closed', audience: { kind: 'CUSTOMERS', customerIds: ['c1'] } })).toBeNull();
  });
});

describe('keys', () => {
  it('the editor’s keys are in the catalogue, none a key the browser or the system keeps', () => {
    expect(KEYS.insertValue.keys).toEqual(['Ctrl+Space']);
    expect(KEYS.blockMove.keys).toEqual(['Alt+Up', 'Alt+Down']);
    expect(KEYS.templatePublish.keys).toEqual(['Ctrl+Enter']);
    for (const id of ['insertValue', 'blockMove', 'templatePublish'] as const) {
      expect(KEYS[id].group).toBe('Screens');
      expect(KEYS[id].inFields).toBe(true);
      expect(KEYS[id].keys.some((k) => ['Alt+Left', 'Alt+Right', 'Ctrl+N', 'Ctrl+W', 'Ctrl+T'].includes(k))).toBe(false);
    }
    expect(KEYS.save.does).toContain("an e-mail template's draft");
    expect(KEYS.create.does).toContain('an e-mail template, an e-mail layout');
  });
});

describe('the menus and the activity log’s links', () => {
  const links = (held: readonly string[], desk: 'admin' | 'billing') => deskNav(desk, checksFor(new Set(held)), NO_COUNTS).flatMap((g) => g.items.map((i) => i.to));

  it('the supervisor sees E-mail; the MD, who reads no e-mail route, does not; billing has the outbox', () => {
    expect(links(SEEDED_ROLE_PERMISSIONS.ADMIN, 'admin')).toContain('/admin/email');
    expect(links(SEEDED_ROLE_PERMISSIONS.MANAGEMENT, 'admin')).not.toContain('/admin/email');
    expect(links(SEEDED_ROLE_PERMISSIONS.MANAGEMENT, 'billing')).not.toContain('/billing/email');
    expect(links(SEEDED_ROLE_PERMISSIONS.BILLING, 'billing')).toContain('/billing/email');
  });

  it('an e-mail, a template and a layout open their screens for whoever may read them; a notification its page', () => {
    const can = (held: string[]) => (rule: readonly string[]) => held.includes('*') || rule.some((p) => held.includes(p));
    const billing = can([...SEEDED_ROLE_PERMISSIONS.BILLING]);
    expect(docTarget('EMAIL', '0193f6e2-0001', billing)).toBe('/billing/email/0193f6e2-0001');
    expect(docTarget('EMAIL_TEMPLATE', 'invoice.copy', billing)).toBeUndefined();
    expect(docTarget('NOTICE', 'n1', billing)).toBe('/billing/email?tab=notices');
    const supervisor = can(['*']);
    expect(docTarget('EMAIL_TEMPLATE', 'invoice.copy', supervisor)).toBe('/admin/email/templates/invoice.copy');
    expect(docTarget('EMAIL_LAYOUT', 'default', supervisor)).toBe('/admin/email/layouts/default');
    // email:template_manage alone does not pass the supervisor desk's gate, so no link that would open on a refusal
    expect(docTarget('EMAIL_TEMPLATE', 'invoice.copy', can(['email:template_manage']))).toBeUndefined();
    const md = can([...SEEDED_ROLE_PERMISSIONS.MANAGEMENT]);
    expect(docTarget('EMAIL', 'm1', md)).toBeUndefined();
    expect(docTarget('NOTIFICATION', 'nt1', md)).toBe('/notifications');
    expect(docTarget('PO', 'po1', supervisor)).toBe('/purchase/orders/po1');
    expect(docTarget(null, 'x', supervisor)).toBeUndefined();
    expect(docWords('EMAIL', '')).toBe('E-mail');
    expect(docWords('EMAIL_TEMPLATE', 'invoice.copy')).toBe('invoice.copy');
  });
});
