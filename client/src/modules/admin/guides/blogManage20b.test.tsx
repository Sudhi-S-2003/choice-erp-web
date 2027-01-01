// The blog managers' panels of 0.2.0 part 5-20b, rendered on the server (no DOM) with the signed-in person's permissions set
// here and the reads' answers put in the query cache: a version's words before it is loaded, the old addresses with Remove
// (asked first, "Remove" never "Delete"), the posts linking to one in a dialog's line, and the readers' search extract bolding
// exact words only.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { highlightParts, markedWords } from '../../../domain/guides';
import { LIVE } from '../../../hooks/useApi';
import { deleteWords } from '../../../store/confirm';
import { LinkedFromNote, OldAddressesPanel, removeOldSlugQuestion, RevisionPreviewDialog } from './GuidePanels';

const session = vi.hoisted(() => ({ state: { me: null, status: 'signed-in', activeCompany: 'CTL' as string | null, permissions: new Set<string>() as ReadonlySet<string> } }));
vi.mock('../../../auth/session', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../auth/session')>();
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
  holding('blog:post_manage');
});
const render = (el: ReactNode, url = '/admin/blogs') =>
  renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>{el}</MemoryRouter>
    </QueryClientProvider>,
  );
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');
/** The parts of a version's words, as the read leaves them. */
const pages = (items: unknown[], nextCursor: string | null = null, extra: Record<string, unknown> = {}) => ({ pages: [{ items, pagination: { totalItems: null, limit: 20 }, nextCursor, ...extra }], pageParams: [undefined] });

describe('the restore dialog shows the version\'s words', () => {
  it('reads the sections of the version, with Load into the draft', () => {
    qc.setQueryData([LIVE, 'CTL', 'guide-revision-sections', 'a1', 3], pages([{ id: 's1', position: 1, title: 'Before you start', blocks: [{ type: 'paragraph', text: 'Close Tally first.' }] }], null, { version: 3 }));
    const t = text(render(<RevisionPreviewDialog id="a1" version={3} busy={false} onLoad={() => undefined} onClose={() => undefined} />));
    expect(t).toContain('Version 3: load it into the draft?');
    expect(t).toContain('Before you start');
    expect(t).toContain('Close Tally first.');
    expect(t).toContain('Load into the draft');
  });

  it('is closed with no version chosen', () => {
    expect(render(<RevisionPreviewDialog id="a1" version={null} busy={false} onLoad={() => undefined} onClose={() => undefined} />)).toBe('');
  });
});

describe('old addresses and the posts linking to one', () => {
  const linked = (rows: unknown[], nextCursor: string | null = null) => qc.setQueryData([LIVE, 'CTL', 'guide-linked-from', 'a1', '', 10], { rows, total: null, capped: false, nextCursor });

  it('lists each old address with Remove, and asks "Remove" (never Delete) first', () => {
    const t = text(render(<OldAddressesPanel id="a1" oldSlugs={['old-name', 'older-name']} onRemove={() => undefined} removing={null} />));
    expect(t).toContain('/blogs/old-name');
    expect(t).toContain('/blogs/older-name');
    expect(t).toContain('Remove');
    const q = deleteWords(removeOldSlugQuestion('old-name'));
    expect(q.title).toBe('Remove old address /blogs/old-name?');
    expect(q.confirmLabel).toBe('Remove');
    expect(render(<OldAddressesPanel id="a1" oldSlugs={[]} onRemove={() => undefined} removing={null} />)).toBe('');
  });

  it('names the posts linking to one, inline, with the next ones a press away', () => {
    linked([{ id: 'a2', slug: 'connector-setup', title: 'Connector setup', lastPublishedAt: null }], 'more');
    const html = render(<LinkedFromNote id="a1" />);
    expect(text(html)).toContain('Linked from: Connector setup Next . Those links will open "no such post".');
    expect(html).toContain('href="/blogs/connector-setup"');
    // Inline only: it sits in the dialog's paragraph
    expect(html).not.toMatch(/<(div|p|ul|li)\b/);
  });

  it('says when no post links to it', () => {
    linked([]);
    expect(text(render(<LinkedFromNote id="a1" />))).toContain('No published post links to it.');
  });
});

describe('the readers\' search', () => {
  it('bolds the exact words only, in any case, never inside a longer word', () => {
    expect(highlightParts('Keys and the key, KEY or monkey', 'key')).toEqual([
      { text: 'Keys and the ', match: false },
      { text: 'key', match: true },
      { text: ', ', match: false },
      { text: 'KEY', match: true },
      { text: ' or monkey', match: false },
    ]);
    expect(highlightParts('खाता बनाएँ और खाताबही', 'खाता')).toEqual([
      { text: 'खाता', match: true },
      { text: ' बनाएँ और खाताबही', match: false },
    ]);
    expect(markedWords('"private key" -draft or tally')).toEqual(['private', 'tally', 'key']);
  });
});

