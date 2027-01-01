// The staff screen's godown choice (0.5.0): what is sent, and what a supervisor may give.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { HeldGodowns } from '../../auth/godown';
import { GodownAccessFields, godownsBody } from './GodownAccessFields';

// A server render reads a zustand store's initial state (signed out), so the session is answered here instead
const session = vi.hoisted(() => ({ state: { me: { godowns: {} as Record<string, HeldGodowns> } } }));
vi.mock('../../auth/session', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../auth/session')>()),
  useSession: <T,>(select: (s: typeof session.state) => T) => select(session.state),
}));

const GODOWNS = [
  { id: 'chk', code: 'CHK', name: 'Main (Chackai)', companyId: 'CTL', isActive: true },
  { id: 'wm', code: 'WM', name: 'World Market', companyId: 'CTL', isActive: true },
  { id: 'old', code: 'OLD', name: 'Old Yard', companyId: 'CTL', isActive: false },
];

/** Each tick box as "name: ticked, can be changed". */
function boxes(mine: HeldGodowns, value: HeldGodowns, had: HeldGodowns = []) {
  session.state = { me: { godowns: { CTL: mine } } };
  const client = new QueryClient();
  client.setQueryData(['staff', 'godowns', 'CTL'], GODOWNS);
  const html = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <GodownAccessFields companies={['CTL']} value={{ CTL: value }} had={{ CTL: had }} onChange={() => undefined} />
    </QueryClientProvider>,
  );
  return [...html.matchAll(/<input([^>]*)>(.*?)<\/label>/g)].map(([, input, text]) => {
    const name = text.replace(/<[^>]+>/g, '');
    return `${name}: ${input.includes('checked') ? 'on' : 'off'}${input.includes('disabled') ? ', fixed' : ''}`;
  });
}

describe('the godowns given', () => {
  it('go whole: every godown, a list, or none', () => {
    expect(godownsBody({ CTL: 'ALL', FS: ['a'] })).toEqual([
      { companyId: 'CTL', all: true },
      { companyId: 'FS', godownIds: ['a'] },
    ]);
    expect(godownsBody({ CTL: [] })).toEqual([{ companyId: 'CTL', godownIds: [] }]);
  });
});

describe('the choice', () => {
  it('a supervisor of every godown may give any open one; a closed one is not offered', () => {
    const [all, ...rest] = boxes('ALL', ['chk']);
    expect(all).toMatch(/^Every godown.*: off$/);
    expect(rest.map((b) => b.split(': ')[1])).toEqual(['on', 'off']);
  });

  it('every godown ticks each one, and the list is not changed one by one', () => {
    expect(boxes('ALL', 'ALL').map((b) => b.split(': ')[1])).toEqual(['on', 'on, fixed', 'on, fixed']);
  });

  it('a supervisor of one godown gives only that one, but may leave or take what the person had', () => {
    expect(boxes(['chk'], ['wm'], ['wm']).map((b) => b.split(': ')[1])).toEqual(['off, fixed', 'off', 'on']);
    expect(boxes(['chk'], []).map((b) => b.split(': ')[1])).toEqual(['off, fixed', 'off', 'off, fixed']);
  });

  it('a closed godown the person still has can be taken off', () => {
    expect(boxes('ALL', ['old'], ['old']).slice(-1)[0]).toMatch(/\(closed\): on$/);
  });
});
