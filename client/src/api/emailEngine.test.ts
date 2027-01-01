// The e-mail template engine's API on the web (P8 phase 3), without a server: what each call sends (path, query, If-Match,
// the exact body the service's DTO takes) and how the real answers (shapes read from notification-email-service on
// 23 Nov 2026: email-admin.service.ts, email-templates.service.ts, email-layouts.service.ts, email-preferences.service.ts)
// become the screens' views.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { configureClient } from './client';
import {
  cancelMessage,
  createLayout,
  createTemplate,
  emailRefusal,
  frameSrc,
  getDraft,
  getMessage,
  issuesOf,
  listMessages,
  listNotices,
  listTemplates,
  listVersions,
  messagePageQuery,
  newTemplateBody,
  noticeBody,
  pauseSending,
  previewNotice,
  previewTemplate,
  publishTemplate,
  removeSuppression,
  requeueMessages,
  resendMessage,
  restoreVersion,
  saveDraft,
  setOptOut,
  updateCustomerEmail,
  updateEmailSettings,
  validateContent,
} from './email';
import { toMessagePage, toMessageView, toNoticePreview, toNoticeView, valueText, versionWords } from './emailViews';
import { ApiError } from './errors';

let fetchMock: ReturnType<typeof vi.fn>;
const JSON_TYPE = { 'Content-Type': 'application/json' };
const init = (call = 0) => fetchMock.mock.calls[call][1] as RequestInit;
const headers = (call = 0) => init(call).headers as Record<string, string>;
const sent = (call = 0) => JSON.parse(init(call).body as string);
const urlOf = (call = 0) => new URL(fetchMock.mock.calls[call][0] as string, 'http://localhost');
const answer = (data: unknown, status = 200) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data, timestamp: '' }), { status, headers: JSON_TYPE }));
const meta = (totalItems: number, limit = 25) => ({ totalItems, totalPages: Math.max(1, Math.ceil(totalItems / limit)), currentPage: 1, limit, hasNextPage: false, hasPrevPage: false });

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'CTL' });
});
afterEach(() => vi.unstubAllGlobals());

const SENDER = { name: 'postal', configured: true, allowList: { addresses: 2, domains: 1 } };
/** A frame path as the service gives it: /email/frame/ and a 256-bit token (43 base64url characters). */
const TOKEN = 'Ab3_-'.repeat(8) + 'xyz';
const FRAME = `/email/frame/${TOKEN}`;

describe('the frame an e-mail is shown in', () => {
  it('loads the frame route under the API base, ?view=dark for the dark view', () => {
    expect(TOKEN).toHaveLength(43);
    expect(frameSrc(FRAME)).toBe(`/api/email/frame/${TOKEN}`);
    expect(frameSrc(FRAME, true)).toBe(`/api/email/frame/${TOKEN}?view=dark`);
  });

  it('never loads anything but a frame path the service gave', () => {
    expect(frameSrc(null)).toBeNull();
    expect(frameSrc('https://evil.example/email/frame/' + TOKEN)).toBeNull();
    expect(frameSrc('/email/frame/short')).toBeNull();
    expect(frameSrc(`/email/frame/${TOKEN}?x=1`)).toBeNull();
    expect(frameSrc(`/email/messages/${TOKEN}`)).toBeNull();
  });
});

/** One outbox row as email-admin.service.ts OUTBOX_ROW answers it, with the names it reads. */
const ROW = {
  id: '0193f6e2-0001',
  messageNo: 'MSG-00420/26-27',
  templateKey: 'invoice.copy',
  templateVersion: 3,
  customerId: 'cust-105',
  recipientUserId: null,
  to: 'accounts@technocity.example',
  subject: 'Invoice CW-05696/26-27 for ₹10,540.00',
  attachments: [{ kind: 'INVOICE_PDF', name: 'Invoice CW-05696.pdf', refId: 'ord-1' }],
  status: 'DELIVERED',
  reason: null,
  attempts: 1,
  nextAttemptAt: null,
  sentAt: '2026-11-23T05:00:02.000Z',
  deliveredAt: '2026-11-23T05:00:09.000Z',
  bouncedAt: null,
  deliveryUpdatedAt: '2026-11-23T05:00:09.000Z',
  deliveryDetails: null,
  triggeredBy: 'usr-anjali',
  createdAt: '2026-11-23T05:00:00.000Z',
  customerName: 'Technocity Food Court',
  triggeredByName: 'Anjali M',
};

describe('the outbox', () => {
  it('asks one page with only the filters given, newest first', async () => {
    expect(messagePageQuery({ search: '  ', statuses: ['FAILED', 'FAILED'], template: 'invoice.copy', from: '2026-11-01' }, { limit: 500 })).toEqual({
      limit: 100,
      search: undefined,
      status: 'FAILED',
      template: 'invoice.copy',
      customerId: undefined,
      from: '2026-11-01',
      to: undefined,
      sortBy: 'createdAt',
      sortOrder: 'desc',
    });
    answer({ items: [ROW], pagination: meta(140), nextCursor: 'abc', counts: { DELIVERED: 120, FAILED: 2 }, allMessages: 147, sender: SENDER });
    const page = toMessagePage(await listMessages({ statuses: ['DELIVERED'], customerId: 'cust-105' }, { cursor: 'c2', limit: 25 }));
    expect(urlOf().pathname).toBe('/api/email/messages');
    expect(urlOf().searchParams.get('status')).toBe('DELIVERED');
    expect(urlOf().searchParams.get('customerId')).toBe('cust-105');
    // A later page sends its cursor only, never a page number (0.2.0 step 2a-2)
    expect(urlOf().searchParams.get('cursor')).toBe('c2');
    expect(urlOf().searchParams.has('page')).toBe(false);
    expect(headers()).toMatchObject({ 'X-Company-Id': 'CTL' });
    expect(page.total).toBe(140);
    expect(page.nextCursor).toBe('abc');
    expect(page.counts).toEqual({ DELIVERED: 120, FAILED: 2 });
    expect(page.allMessages).toBe(147);
    expect(page.sender.allowList).toEqual({ addresses: 2, domains: 1 });
    expect(page.rows[0]).toMatchObject({ templateKey: 'invoice.copy', templateName: 'Invoice copy', version: 3, attachmentNames: ['Invoice CW-05696.pdf'], triggeredByName: 'Anjali M' });
  });

  it('keeps a status the screen does not know yet, and names a custom template by its key', async () => {
    answer({ items: [{ ...ROW, status: 'QUARANTINED', templateKey: 'custom.price_list_update' }], pagination: { totalItems: 1, limit: 25 }, nextCursor: null, counts: null, allMessages: null, sender: { name: 'none', configured: false } });
    const page = toMessagePage(await listMessages({}, { limit: 25 }));
    expect(page.rows[0].status).toBe('QUARANTINED');
    expect(page.rows[0].templateName).toBe('custom.price_list_update');
    expect(page.counts).toBeNull();
    expect(page.sender).toEqual({ name: 'none', configured: false, allowList: null });
  });

  it('reads the frozen message: its version, the values to read (a code masked), a test, a removed body', async () => {
    const message = {
      ...ROW,
      companyId: 'CTL',
      templateId: 'tpl-1',
      templateVersionId: 'ver-3',
      layoutId: 'lay-1',
      category: 'TRANSACTIONAL',
      dedupeKey: 'INVOICE:ord-1',
      fromName: 'Choice Trade Links',
      fromAddress: 'no-reply@choice.example',
      replyTo: '',
      preheader: 'Payment: Due by 16 Oct 2026.',
      // The service still sends the HTML; the web does not read it: it shows the frame route's copy
      html: '<!doctype html><html><body><script>alert(1)</script>Invoice</body></html>',
      frameUrl: FRAME,
      text: 'Dear Technocity Food Court,',
      attachmentsSent: [{ kind: 'INVOICE_PDF', name: 'Invoice CW-05696.pdf', size: 20480, sha256: 'ab'.repeat(32) }],
      values: { data: { invoiceNo: 'CW-05696/26-27', amount: '10540.00', bills: [{ billNo: 'CW-1' }], paid: false }, system: { company: { name: 'Choice Trade Links' }, recipient: { name: 'Technocity Food Court' } } },
      listUnsubscribe: null,
      requestHash: null,
      bodiesPrunedAt: null,
      lastAttemptAt: '2026-11-23T05:00:01.000Z',
      providerMessageId: 'p-1',
      history: [{ at: '2026-11-23T05:00:00.000Z', status: 'QUEUED', note: null }],
      refs: { orderId: 'ord-1', podPhotoUrl: 'javascript:alert(1)' },
      podPhotoUrl: 'http://insecure.example/p.jpg',
      orderNo: 'ORD-2026-0001',
      invoiceNo: 'CW-05696/26-27',
    };
    answer(message);
    const m = toMessageView(await getMessage('0193f6e2-0001'));
    expect(urlOf().pathname).toBe('/api/email/messages/0193f6e2-0001');
    expect(m.replyTo).toBeNull();
    expect(m.frameUrl).toBe(FRAME);
    expect(JSON.stringify(m)).not.toContain('<script>');
    expect(m.values?.data).toEqual([
      { path: 'data.invoiceNo', value: 'CW-05696/26-27' },
      { path: 'data.amount', value: '10540.00' },
      { path: 'data.bills', value: '[{"billNo":"CW-1"}]' },
      { path: 'data.paid', value: 'No' },
    ]);
    expect(m.values?.system).toEqual([
      { path: 'company.name', value: 'Choice Trade Links' },
      { path: 'recipient.name', value: 'Technocity Food Court' },
    ]);
    // Only an https photo is shown as an image
    expect(m.podPhotoUrl).toBeNull();
    expect(m.isTest).toBe(false);
    expect(m.attachmentsSent[0]).toEqual({ name: 'Invoice CW-05696.pdf', size: 20480, sha256: 'ab'.repeat(32), skipped: null });
    expect(versionWords(m.version, m.isTest)).toBe('version 3');

    answer({ ...message, templateVersion: 0, values: null, html: null, frameUrl: null, text: null, bodiesPrunedAt: '2028-11-23T00:00:00.000Z', refs: { test: 'true' }, podPhotoUrl: null });
    const t = toMessageView(await getMessage('0193f6e2-0002'));
    expect(t.frameUrl).toBeNull();
    expect(t.isTest).toBe(true);
    expect(t.values).toBeNull();
    expect(t.prunedAt).toBe('2028-11-23T00:00:00.000Z');
    expect(versionWords(t.version, t.isTest)).toBe('a draft (test e-mail)');
    expect(valueText('********')).toBe('********');
  });

  it('resends, cancels (an empty reason sends nothing), and queues again with each id once', async () => {
    answer({ id: 'm2', messageNo: 'MSG-00421/26-27', status: 'QUEUED', resentFrom: 'm1' });
    expect((await resendMessage('m1')).messageNo).toBe('MSG-00421/26-27');
    expect(urlOf(0).pathname).toBe('/api/email/messages/m1/resend');
    expect(init(0).method).toBe('POST');
    answer({ id: 'm3', messageNo: 'MSG-00422/26-27', status: 'CANCELLED' });
    await cancelMessage('m3', '  ');
    expect(urlOf(1).pathname).toBe('/api/email/messages/m3/cancel');
    expect(sent(1)).toEqual({});
    answer({ requeuedCount: 1, requeued: 1 });
    expect(await requeueMessages(['m1', 'm1'])).toEqual({ requeued: 1 });
    expect(urlOf(2).pathname).toBe('/api/email/messages/requeue');
    expect(sent(2)).toEqual({ ids: ['m1'] });
  });

  it('a blank customer address clears it (null, never "")', async () => {
    answer({ customerId: 'c1', email: null, updatedAt: '' });
    expect(await updateCustomerEmail('c1', '  ')).toEqual({ email: null });
    expect(urlOf().pathname).toBe('/api/customers/c1/email');
    expect(sent()).toEqual({ email: null });
  });
});

const SETTINGS = {
  companyId: 'CTL',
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
  updatedAt: '2026-11-22T10:00:00.000Z',
  appLinkHost: 'erp.choice.example',
  allowedSenderDomains: ['choice.example'],
  allowedReplyToDomains: ['choice.example'],
  sendingPausedGlobally: false,
  sender: SENDER,
};

describe('settings', () => {
  it('sends exactly the six fields of EmailSettingsDto, trimmed and in lower case, each host once', async () => {
    answer(SETTINGS);
    await updateEmailSettings({ senderName: ' Choice ', senderAddress: ' No-Reply@Choice.Example ', replyTo: '', linkHosts: [' WWW.choice.example', 'www.choice.example', ''], creditWarnPct: 80, overdueDays: [7, 15] });
    expect(init().method).toBe('PUT');
    expect(urlOf().pathname).toBe('/api/email/settings');
    expect(sent()).toEqual({ senderName: 'Choice', senderAddress: 'no-reply@choice.example', replyTo: '', linkHosts: ['www.choice.example'], creditWarnPct: 80, overdueDays: [7, 15] });
  });

  it('pauses with the reason', async () => {
    answer({ ...SETTINGS, sendingPaused: true, pausedReason: 'Wrong prices', pausedAt: '2026-11-23T06:00:00.000Z' });
    const s = await pauseSending('  Wrong prices ');
    expect(urlOf().pathname).toBe('/api/email/settings/pause');
    expect(sent()).toEqual({ reason: 'Wrong prices' });
    expect(s.sendingPaused).toBe(true);
  });
});

const TEMPLATE = {
  key: 'invoice.copy',
  name: 'Invoice copy',
  description: 'When an invoice is issued',
  category: 'TRANSACTIONAL',
  audience: 'CUSTOMER',
  origin: 'SYSTEM',
  enabled: true,
  status: 'ACTIVE',
  paused: null,
  layoutKey: 'default',
  allowedCallers: [],
  liveVersion: 3,
  draft: { revision: 2, savedAt: '2026-11-23T04:00:00.000Z', savedBy: 'usr-ravi', savedByName: 'Ravi K' },
  newerDefault: false,
  createdBy: 'system',
  createdByName: 'System',
  updatedByName: 'Ravi K',
  createdAt: '2026-11-20T00:00:00.000Z',
  updatedBy: 'usr-ravi',
  updatedAt: '2026-11-23T04:00:00.000Z',
};
const CONTENT = {
  subject: 'Invoice {{data.invoiceNo}}',
  preheader: null,
  header: { text: 'Invoice {{data.invoiceNo}}' },
  blocks: [{ type: 'text', text: 'Dear {{recipient.name}},' }],
  footer: null,
  variables: [{ name: 'invoiceNo', type: 'text', required: true, label: 'Invoice number', example: 'CW-05696/26-27' }],
};

describe('templates, drafts and versions', () => {
  it('lists with the service filters and reads its rows', async () => {
    answer({ items: [TEMPLATE], pagination: meta(1), nextCursor: null });
    const page = await listTemplates({ category: 'TRANSACTIONAL', origin: 'SYSTEM', q: ' inv ' }, { limit: 25 });
    expect(urlOf().searchParams.get('category')).toBe('TRANSACTIONAL');
    expect(urlOf().searchParams.get('origin')).toBe('SYSTEM');
    expect(urlOf().searchParams.get('q')).toBe('inv');
    expect(urlOf().searchParams.get('status')).toBeNull();
    expect(page.items[0].draft?.revision).toBe(2);
    // The names the service reads for the editor: who made it, who changed it, who saved the draft
    expect(page.items[0]).toMatchObject({ createdByName: 'System', updatedByName: 'Ravi K', draft: { savedByName: 'Ravi K' } });
  });

  it('reads who drafted and who published each version', async () => {
    answer({
      items: [{ number: 3, state: 'PUBLISHED', live: true, changeNote: 'Shorter subject', contentHash: 'h3', createdBy: 'usr-divya', createdByName: 'Divya R', createdAt: '', publishedBy: 'usr-ravi', publishedByName: 'Ravi K', publishedAt: '2026-11-23T05:00:00.000Z' }],
      pagination: meta(1, 10),
      nextCursor: null,
    });
    const page = await listVersions('invoice.copy', { limit: 10 });
    expect(urlOf().pathname).toBe('/api/email/templates/invoice.copy/versions');
    expect(page.items[0]).toMatchObject({ createdByName: 'Divya R', publishedByName: 'Ravi K' });
  });

  it('reads a draft that does not exist yet as revision 0 with the live content', async () => {
    answer({ exists: false, revision: 0, content: CONTENT, savedAt: null, savedBy: null, savedByName: null, validation: { ok: true, errors: [], warnings: [] } });
    const d = await getDraft('invoice.copy');
    expect(urlOf().pathname).toBe('/api/email/templates/invoice.copy/draft');
    expect(d).toMatchObject({ exists: false, revision: 0 });
  });

  it('saves the draft with If-Match and the content alone; publishes and restores with the revision', async () => {
    answer({ revision: 3, validation: { ok: false, errors: [{ path: 'blocks[0].text', rule: 'UNKNOWN_VARIABLE', message: 'data.x is not declared' }], warnings: [] } });
    const r = await saveDraft('invoice.copy', 2, { ...CONTENT, preheader: null, header: CONTENT.header, footer: null });
    expect(init(0).method).toBe('PUT');
    expect(headers(0)['If-Match']).toBe('"2"');
    expect(Object.keys(sent(0))).toEqual(['content']);
    expect(Object.keys(sent(0).content).sort()).toEqual(['blocks', 'footer', 'header', 'preheader', 'subject', 'variables']);
    expect(r.validation.errors[0].rule).toBe('UNKNOWN_VARIABLE');

    answer({ key: 'invoice.copy', version: 4, warnings: [], changes: ['subject'] });
    await publishTemplate('invoice.copy', 3, '  Shorter subject ');
    expect(urlOf(1).pathname).toBe('/api/email/templates/invoice.copy/publish');
    expect(headers(1)['If-Match']).toBe('"3"');
    expect(sent(1)).toEqual({ changeNote: 'Shorter subject' });

    answer({ revision: 1, restoredFrom: 2 });
    await restoreVersion('invoice.copy', 2, 0);
    expect(urlOf(2).pathname).toBe('/api/email/templates/invoice.copy/versions/2/restore');
    expect(init(2).method).toBe('POST');
    expect(headers(2)['If-Match']).toBe('"0"');
  });

  it('checks and previews the content being edited, saving nothing', async () => {
    answer({ ok: true, errors: [], warnings: [{ path: 'subject', rule: 'TOO_LONG', message: 'Phones cut a subject over 70 characters' }] });
    const v = await validateContent('custom.price_list', { ...CONTENT, preheader: null, header: null, footer: null });
    expect(urlOf(0).pathname).toBe('/api/email/templates/custom.price_list/validate');
    expect(v.warnings).toHaveLength(1);
    answer({ subject: 'Invoice CW-1', preheader: '', text: 'Dear', html: '<html></html>', frameUrl: FRAME, warnings: [], source: { kind: 'content' } });
    const p = await previewTemplate('invoice.copy', { messageId: 'm1' });
    expect(sent(1)).toEqual({ messageId: 'm1' });
    expect(p.source.kind).toBe('content');
    expect(p.frameUrl).toBe(FRAME);
    expect('html' in p).toBe(false);
    // The service's cache down: no frame, and the answer still reads
    answer({ subject: 'Invoice CW-1', preheader: '', text: 'Dear', html: '<html></html>', frameUrl: null, warnings: [], source: { kind: 'draft' } });
    expect((await previewTemplate('invoice.copy', {})).frameUrl).toBeNull();
  });

  it('a new custom template sends only what was given', async () => {
    expect(newTemplateBody({ key: ' custom.price_list ', name: ' Price list ', description: ' ', audience: 'CUSTOMER', allowedCallers: [' order-sales-service ', ''] })).toEqual({
      key: 'custom.price_list',
      name: 'Price list',
      audience: 'CUSTOMER',
      allowedCallers: ['order-sales-service'],
    });
    answer({ ...TEMPLATE, key: 'custom.price_list', origin: 'CUSTOM', liveVersion: null, draft: { revision: 1, savedAt: '2026-11-23T04:00:00.000Z', savedBy: 'usr-ravi', savedByName: 'Ravi K' }, validation: { ok: true, errors: [], warnings: [] } });
    const t = await createTemplate({ key: 'custom.price_list', name: 'Price list', audience: 'STAFF' });
    expect(sent()).toEqual({ key: 'custom.price_list', name: 'Price list', audience: 'STAFF' });
    expect(t.validation.ok).toBe(true);
  });
});

describe('layouts, suppressions, opt-outs and notices', () => {
  it('a layout goes with its brand and footer trimmed, no blank line, the colour in lower case', async () => {
    answer({ key: 'festive', name: 'Festive', isDefault: false, status: 'ACTIVE', brand: { wordmark: 'Choice', accent: '#0b5d6b' }, footer: { customer: ['Line'], staff: [] }, templates: 0, updatedBy: 'usr-ravi', createdAt: '', updatedAt: '' });
    await createLayout(' festive ', ' Festive ', { brand: { wordmark: ' Choice ', accent: ' #0B5D6B ' }, footer: { customer: [' Line ', '  '], staff: [''] } }, false);
    expect(sent()).toEqual({ key: 'festive', name: 'Festive', brand: { wordmark: 'Choice', accent: '#0b5d6b' }, footer: { customer: ['Line'], staff: [] } });
  });

  it('allows a blocked address again with the reason; changes an opt-out with the reason', async () => {
    answer({ id: 'sup-1', removed: true });
    await removeSuppression('sup-1', '  The address works now ');
    expect(init(0).method).toBe('DELETE');
    expect(urlOf(0).pathname).toBe('/api/email/suppressions/sup-1');
    expect(sent(0)).toEqual({ reason: 'The address works now' });
    answer({ id: 'p-1', companyId: 'CTL', customerId: 'cust-1', noticesOptOut: true, changedVia: 'STAFF', changedBy: 'usr-ravi', reason: 'Asked by phone', changedAt: '2026-11-23T06:00:00.000Z', createdAt: '', customerName: 'Fresh Mart' });
    await setOptOut('cust-1', true, ' Asked by phone ');
    expect(init(1).method).toBe('PUT');
    expect(urlOf(1).pathname).toBe('/api/email/opt-outs/cust-1');
    expect(sent(1)).toEqual({ noticesOptOut: true, reason: 'Asked by phone' });
  });

  it('notices: only the audience kind’s own list goes; a parked one reads as parked; the preview is a sample', async () => {
    expect(noticeBody({ title: ' Hi ', body: ' x ', audience: { kind: 'TYPES', types: ['HORECA', 'HORECA'] } })).toEqual({ title: 'Hi', body: 'x', audience: { kind: 'TYPES', types: ['HORECA'] } });
    answer({
      items: [{ id: 'n1', companyId: 'CTL', noticeNo: 'NTC-0001', title: 'Holiday', body: 'Closed', audience: { kind: 'ALL' }, status: 'FAILED', cursor: 'x', attempts: 5, nextAttemptAt: null, lastErrorCode: 'DB', parkedAt: '2026-11-23T06:00:00.000Z', recipients: 10, queued: 4, skipped: 1, createdBy: 'usr-ravi', createdAt: '2026-11-23T05:00:00.000Z', completedAt: null }],
      pagination: meta(1, 10),
      nextCursor: null,
    });
    const page = await listNotices({ limit: 10 });
    expect(urlOf(0).searchParams.get('sortOrder')).toBe('desc');
    expect(toNoticeView(page.items[0])).toMatchObject({ parked: true, audience: { kind: 'ALL', types: [], customers: 0 } });
    answer({ matchingCustomerCount: 30, withEmailCount: 25, subject: 'Holiday', preheader: '', body: 'Closed', html: '<html></html>', frameUrl: FRAME, sample: [{ customerId: 'a', name: 'A', hasEmail: false }, { customerId: 'b', name: 'B', hasEmail: true }] });
    const v = toNoticePreview(await previewNotice({ title: 'Holiday', body: 'Closed', audience: { kind: 'ALL' } }));
    expect(v).toMatchObject({ total: 30, withEmail: 25, sampleCustomer: 'B', skippedNames: ['A'], skippedPartial: true, frameUrl: FRAME });
  });
});

describe('refusals in plain words', () => {
  it('reads the rules a refusal lists, never a value; names the codes a person needs said plainly', () => {
    const e = new ApiError({ status: 422, code: 'TEMPLATE_INVALID', message: 'The draft breaks 1 publish rule(s)', details: [{ path: 'preheader', rule: 'SECRET_NOT_ALLOWED', message: 'No code in the preview line' }] });
    expect(issuesOf(e)).toEqual([{ path: 'preheader', rule: 'SECRET_NOT_ALLOWED', message: 'No code in the preview line' }]);
    expect(issuesOf(new ApiError({ status: 400, code: 'BAD_REQUEST', message: 'x', details: ['property x should not exist'] }))).toEqual([]);
    expect(emailRefusal(new ApiError({ status: 409, code: 'DRAFT_CHANGED', message: 'x' }))).toMatch(/Someone else saved this draft/);
    expect(emailRefusal(new ApiError({ status: 429, code: 'RATE_LIMITED', message: 'x' }))).toMatch(/Wait a minute/);
    expect(emailRefusal(new ApiError({ status: 404, code: 'TEMPLATE_NOT_FOUND', message: 'No template x' }))).toBeNull();
    expect(emailRefusal(new Error('plain'))).toBeNull();
  });
});
