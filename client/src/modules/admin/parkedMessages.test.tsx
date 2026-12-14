// Supervisor > Parked messages (0.2.0 piece 9d, M1), rendered on the server (no DOM) with the signed-in person's permissions set
// here and the answers put in the query cache as the live reads would leave them: the service in the address picks the service
// read, Replay and Dismiss only with admin:settings:manage and only on a parked message, the message laid out read-only, the
// refusals in words, and the menu item by permission.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/errors';
import type { ApiParkedMessage } from '../../api/parkedMessages';
import { allows, heldByName } from '../../auth/can';
import { ROUTES } from '../../auth/routes.generated';
import { messageText } from '../../domain/parkedMessages';
import { LIVE } from '../../hooks/useApi';
import { deskNav, NO_COUNTS, pageReads, type NavChecks } from '../../layouts/deskNav';
import ParkedMessages, { listProblem, MessageActions, MessageDetail, parkedRefusal } from './ParkedMessages';

const session = vi.hoisted(() => ({ state: { me: null, activeCompany: 'CTL' as string | null, permissions: new Set<string>() as ReadonlySet<string> } }));
vi.mock('../../auth/session', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../auth/session')>();
  const useSession = Object.assign(<T,>(select: (s: typeof session.state) => T) => select(session.state), { getState: () => session.state, subscribe: () => () => undefined });
  return { ...real, useSession };
});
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
  holding('admin:settings:view');
});
const render = (el: ReactNode, url = '/admin/parked-messages') =>
  renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>{el}</MemoryRouter>
    </QueryClientProvider>,
  );
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/\s+/g, ' ');
const noop = () => undefined;

const ROW: ApiParkedMessage = {
  id: '0193a1b2-0000-7000-8000-000000000001',
  groupId: 'order-sales-service-numbering',
  topic: 'order-lifecycle-events',
  partition: 0,
  kafkaOffset: '1204',
  key: 'ord-1',
  headers: {},
  payload: '{"type":"ORDER_CONFIRMED","orderId":"ord-1"}',
  kind: 'REFUSED',
  errorCode: 'INVOICE_DATE_MISSING',
  error: 'The invoice has no date',
  attempts: 1,
  status: 'PARKED',
  parkedAt: '2026-12-02T05:30:00.000Z',
  resolvedAt: null,
  resolvedBy: null,
  note: null,
};
/** A first page of one service in the cache, as useParkedPage keys it. */
const seed = (service: string, rows: ApiParkedMessage[], status = 'PARKED') => qc.setQueryData([LIVE, 'CTL', 'parked-messages', service, status, '', '', 25], { items: rows, nextCursor: null, service });

describe('the service picker drives the read', () => {
  it('opens on Orders and sales, reading the orders service', () => {
    seed('orders', [ROW]);
    const t = text(render(<ParkedMessages />));
    expect(t).toContain('Orders and sales');
    expect(t).toContain('order-lifecycle-events');
    expect(t).toContain('INVOICE_DATE_MISSING');
  });

  it('?service=tally reads Tally sync, not the orders list', () => {
    seed('orders', [ROW]);
    seed('tally', [{ ...ROW, id: '0193a1b2-0000-7000-8000-000000000002', topic: 'tally-voucher-events', errorCode: 'LEDGER_MISSING' }]);
    const t = text(render(<ParkedMessages />, '/admin/parked-messages?service=tally'));
    expect(t).toContain('Tally sync');
    expect(t).toContain('tally-voucher-events');
    expect(t).not.toContain('INVOICE_DATE_MISSING');
  });

  it('the status in the address is sent to the service, and an empty filtered list offers Clear filters', () => {
    seed('orders', [], 'DISMISSED');
    const t = text(render(<ParkedMessages />, '/admin/parked-messages?status=dismissed'));
    expect(t).toContain('Clear filters');
  });

  it('nothing parked says so in plain words', () => {
    seed('receivables', []);
    expect(text(render(<ParkedMessages />, '/admin/parked-messages?service=receivables'))).toContain('Nothing is parked in customers and receivables');
  });
});

describe('Replay and Dismiss', () => {
  it('show only with admin:settings:manage, and only on a parked message', () => {
    expect(render(<MessageActions status="PARKED" mayManage={false} replaying={false} dismissing={false} onReplay={noop} onDismiss={noop} />)).toBe('');
    const shown = text(render(<MessageActions status="PARKED" mayManage replaying={false} dismissing={false} onReplay={noop} onDismiss={noop} />));
    expect(shown).toContain('Replay');
    expect(shown).toContain('Dismiss');
    expect(render(<MessageActions status="DISMISSED" mayManage replaying={false} dismissing={false} onReplay={noop} onDismiss={noop} />)).toBe('');
    expect(render(<MessageActions status="REPLAYED" mayManage replaying={false} dismissing={false} onReplay={noop} onDismiss={noop} />)).toBe('');
  });
});

describe('the message', () => {
  it('lays the message out read-only, with why, the error, the tries and where it came from', () => {
    const t = text(render(<MessageDetail m={ROW} />));
    expect(t).toContain('Refused: the service said no');
    expect(t).toContain('The invoice has no date');
    expect(t).toContain('1 try');
    expect(t).toContain('partition 0 · offset 1204');
    expect(t).toContain('"orderId": "ord-1"');
    expect(render(<MessageDetail m={ROW} />)).not.toContain('<textarea');
  });

  it('a message that is not JSON shows as it came; a dismissed one shows its reason and who closed it', () => {
    expect(messageText('not json')).toEqual({ text: 'not json', json: false });
    expect(messageText(null)).toBeNull();
    const t = text(render(<MessageDetail m={{ ...ROW, payload: 'not json', status: 'DISMISSED', resolvedAt: '2026-12-02T06:00:00.000Z', resolvedBy: 'usr-9', note: 'A test message' }} actorId="usr-9" />));
    expect(t).toContain('not JSON: shown as it came');
    expect(t).toContain('Reason A test message');
    expect(t).toContain('by you');
  });
});

describe('errors in words', () => {
  const err = (status: number, code: string, message = 'x') => new ApiError({ status, code, message });

  it('a refusal of replay or dismiss says what happened', () => {
    expect(parkedRefusal(err(409, 'NOT_PARKED'))).toContain('already replayed or dismissed');
    expect(parkedRefusal(err(409, 'NO_HANDLER'))).toContain('could not replay it');
    expect(parkedRefusal(err(422, 'REPLAY_FAILED', 'The replay failed again: no date'))).toBe('The replay failed again: no date. It stays parked, with the new error and one more try counted.');
    expect(parkedRefusal(err(404, 'FAILED_EVENT_NOT_FOUND'))).toContain('no longer there');
    expect(parkedRefusal(err(400, 'REASON_REQUIRED'))).toContain('3 letters');
    expect(parkedRefusal(new Error('Say why'))).toBeNull();
  });

  it("a service that cannot be read says so, naming it, and leaves the others alone", () => {
    expect(listProblem('Tally sync', err(0, 'NETWORK'))).toContain('Tally sync cannot be reached just now');
    expect(listProblem('Tally sync', err(404, 'Not Found', 'Cannot GET /tally/failed-events'))).toContain('older than this screen');
    expect(listProblem('Tally sync', err(403, 'Forbidden', 'No access'))).toBe("Tally sync's parked messages could not be read. No access");
  });
});

describe('the menu', () => {
  const checks = (held: ReadonlySet<string>): NavChecks => ({ allows: (r) => allows(held, r), byName: (r) => r.some((p) => heldByName(held, p)), reads: (route) => allows(held, ROUTES[route].anyOf) });
  const supervisorItems = (held: ReadonlySet<string>) => deskNav('admin', checks(held), NO_COUNTS).find((g) => g.desk === 'admin')?.items.map((i) => i.to) ?? [];

  it('Parked messages shows with admin:settings:view or :manage, and the page check reads every service', () => {
    expect(supervisorItems(new Set(['admin:settings:view']))).toContain('/admin/parked-messages');
    expect(supervisorItems(new Set(['admin:settings:manage']))).toContain('/admin/parked-messages');
    expect(supervisorItems(new Set(['order:credit_override']))).not.toContain('/admin/parked-messages');
    expect(pageReads('/admin/parked-messages')).toHaveLength(11);
  });
});
