// 0.2.0 step 5-12: the e-mail copies screen (CC and BCC per message type, email:settings_manage only, paged on the server by
// cursor) and a supervisor's password reset as one choice (a code by e-mail for 30 minutes, or a temporary password shown
// once). Rendered on the server (no DOM) with the person's permissions set here and the live answer put in the query cache.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { COPIES_MAX_EACH, MessageSchema, type ApiCopies } from '../../api/email';
import { ENDPOINTS } from '../../api/endpoints';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { ROUTES } from '../../auth/routes.generated';
import { DEFAULT_PAGE_SIZE } from '../../components/Pagination';
import { LIVE } from '../../hooks/useApi';
import { LIVE_SCOPES } from '../../hooks/liveCache';
import { ADMIN_CODE_MINUTES, resetChoices, ResetPasswordDialog } from '../admin/ResetPasswordDialog';
import EmailCopies, { CopiesDialog, copiesProblems, copiesTypeLabel } from './EmailCopies';

const session = vi.hoisted(() => ({ state: { me: null, activeCompany: 'CTL' as string | null, permissions: new Set<string>() as ReadonlySet<string> } }));
vi.mock('../../auth/session', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../auth/session')>();
  const useSession = Object.assign(<T,>(select: (s: typeof session.state) => T) => select(session.state), { getState: () => session.state, subscribe: () => () => undefined });
  return { ...real, useSession };
});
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
const render = (el: ReactNode) =>
  renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/admin/email/copies']}>
        <Routes>
          <Route path="*" element={el} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

const row = (over: Partial<ApiCopies>): ApiCopies => ({
  id: 'c1',
  messageType: 'invoice.copy',
  cc: ['accounts@choice.example'],
  bcc: ['audit@choice.example'],
  version: 2,
  createdByName: 'Supervisor',
  updatedByName: 'Supervisor',
  createdAt: '2026-12-10T05:00:00.000Z',
  updatedAt: '2026-12-10T06:00:00.000Z',
  ...over,
});

describe('the e-mail copies', () => {
  it('every route behind email:settings_manage, the paths from endpoints.ts, and a cache scope of their own', () => {
    for (const key of ['GET /email/copies', 'GET /email/copies/:id', 'POST /email/copies', 'PUT /email/copies/:id', 'DELETE /email/copies/:id'] as const) {
      expect(ROUTES[key].anyOf).toEqual(['email:settings_manage']);
    }
    expect([ENDPOINTS.email.copies, ENDPOINTS.email.copy]).toEqual(['/email/copies', '/email/copies/:id']);
    expect(DESK_ACCESS.emailCopies).toEqual(['email:settings_manage']);
    expect(LIVE_SCOPES.emailCopies).toEqual(['email-copies', 'email-copy']);
  });

  it('open only with email:settings_manage, and list the rows of the page the server sent', () => {
    put(['email-copies', '', DEFAULT_PAGE_SIZE], { items: [row({}), row({ id: 'c2', messageType: 'system.alert', cc: [], bcc: ['owner@choice.example'] })], pagination: { totalItems: 2, limit: DEFAULT_PAGE_SIZE }, nextCursor: null, maxEach: 5 });
    holding('email:template_manage', 'email:outbox_manage');
    expect(render(<EmailCopies />)).toContain('Your role cannot open the e-mail copies');
    holding('email:settings_manage');
    const html = render(<EmailCopies />);
    for (const words of ['invoice.copy', 'accounts@choice.example', 'audit@choice.example', 'System alerts (the alert list e-mail)', 'owner@choice.example', 'Add copies', 'Security e-mails never get copies']) expect(html).toContain(words);
  });

  it('checks the form as the service does: at most 5 each, whole addresses, each once, never a security e-mail', () => {
    expect(COPIES_MAX_EACH).toBe(5);
    const five = Array.from({ length: 5 }, (_, i) => `copy${i + 1}@choice.example`);
    expect(copiesProblems({ messageType: 'statement.monthly', cc: five, bcc: five.map((a) => a.replace('copy', 'hidden')) }, true)).toEqual({});
    expect(copiesProblems({ messageType: 'invoice.copy', cc: [...five, 'sixth@choice.example'], bcc: [] }, true)).toEqual({ cc: 'CC takes at most 5 addresses.' });
    expect(copiesProblems({ messageType: 'invoice.copy', cc: [], bcc: [...five, 'sixth@choice.example'] }, true)).toEqual({ bcc: 'BCC takes at most 5 addresses.' });
    expect(copiesProblems({ messageType: 'security.admin_reset_code', cc: [], bcc: [] }, true).messageType).toBe('Security e-mails (sign-in and reset codes, account notices) never get copies.');
    expect(copiesProblems({ messageType: 'invoice.copy', cc: ['a@choice.example'], bcc: ['A@choice.example'] }, true)).toEqual({ bcc: 'BCC address 1 is already in the copies: each address once.' });
    expect(copiesProblems({ messageType: 'invoice.copy', cc: ['not an address', ''], bcc: [] }, true)).toEqual({ cc: 'CC address 1 is not a whole e-mail address.' });
    // A change keeps its type: only the lists are checked
    expect(copiesProblems({ messageType: '', cc: [], bcc: [] }, false)).toEqual({});
    expect(copiesTypeLabel('system.alert')).toBe('System alerts (the alert list e-mail)');
  });

  it('the dialog offers 5 boxes at most in each list; a change does not ask the type again', () => {
    const five = Array.from({ length: 5 }, (_, i) => `copy${i + 1}@choice.example`);
    const full = render(<CopiesDialog row={row({ cc: five, bcc: [] })} onClose={() => undefined} />);
    expect(full).not.toContain('Add a CC address');
    expect(full).toContain('Add a BCC address');
    expect(full).not.toContain('placeholder="invoice.copy"');
    expect(render(<CopiesDialog row={null} onClose={() => undefined} />)).toContain('placeholder="invoice.copy"');
  });

  it('the message detail reads its frozen CC and BCC, empty when the service sends none', () => {
    const cc = MessageSchema.shape.cc.parse(undefined);
    expect(cc).toEqual([]);
    expect(MessageSchema.shape.bcc.parse(['audit@choice.example'])).toEqual(['audit@choice.example']);
  });
});

describe('a supervisor\'s password reset (0.2.0 D2-14)', () => {
  it('one dialog, the code by e-mail first and chosen, valid 30 minutes; never a password by e-mail', () => {
    expect(resetChoices('anjali@choice.example')).toEqual(['EMAIL_CODE', 'TEMPORARY_PASSWORD']);
    const html = render(<ResetPasswordDialog fullName="Anjali" email="anjali@choice.example" onClose={() => undefined} onChoose={() => undefined} />);
    const radios = html.match(/<input[^>]*type="radio"[^>]*>/g) ?? [];
    expect(radios.map((r) => r.match(/value="([^"]+)"/)?.[1])).toEqual(['EMAIL_CODE', 'TEMPORARY_PASSWORD']);
    expect(radios[0]).toContain('checked=""');
    expect(ADMIN_CODE_MINUTES).toBe(30);
    for (const words of ['Send a code by e-mail', 'for 30 minutes', 'anjali@choice.example', 'Show a temporary password', 'A password is never sent by e-mail.']) expect(html).toContain(words);
  });

  it('with no address on file only the temporary password, and the dialog says why', () => {
    expect(resetChoices(null)).toEqual(['TEMPORARY_PASSWORD']);
    const html = render(<ResetPasswordDialog fullName="Arun" email={null} onClose={() => undefined} onChoose={() => undefined} />);
    expect(html.match(/type="radio"/g)).toHaveLength(1);
    expect(html).not.toContain('Send a code by e-mail');
    expect(html).toContain('There is no e-mail address on file, so no code can be sent');
  });
});
