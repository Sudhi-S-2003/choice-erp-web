// The blog managers' screens of 0.2.0 part 5-20b, rendered on the server (no DOM) with the signed-in person's permissions set
// here and the reads' first parts put in the query cache: "Searches that found nothing" (gated by blog:post_manage, the kind and
// the days in the address, the rows in words, "Write a post" with the words as the title), a version's words before it is
// loaded, the old addresses with Remove (asked first, "Remove" never "Delete"), the posts linking to one in a dialog's line,
// a new post started from a title, the readers' search extract bolding exact words only, and the search click fire and forget.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../../../config';
import { configureClient } from '../../../api/client';
import { highlightParts, markedWords } from '../../../domain/guides';
import { LIVE } from '../../../hooks/useApi';
import { useSearchClick } from '../../../hooks/useGuides';
import { deleteWords } from '../../../store/confirm';
import { newGuideState } from './editorModel';
import { LinkedFromNote, OldAddressesPanel, removeOldSlugQuestion, RevisionPreviewDialog } from './GuidePanels';
import SearchMisses, { foundWords, groupWords, newPostFor } from './SearchMisses';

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
const render = (el: ReactNode, url = '/admin/blogs/search-misses') =>
  renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>{el}</MemoryRouter>
    </QueryClientProvider>,
  );
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');
const pages = (items: unknown[], nextCursor: string | null = null, extra: Record<string, unknown> = {}) => ({ pages: [{ items, pagination: { totalItems: null, limit: 20 }, nextCursor, ...extra }], pageParams: [undefined] });

const MISS = { id: 'm1', at: '2026-12-10T05:00:00.000Z', query: 'tally port busy', found: 0, more: false, groups: [{ id: 'g1', name: 'Billing desk' }, { id: 'g2', name: null }] };

describe('searches that found nothing', () => {
  it('needs blog:post_manage', () => {
    holding('order:create');
    const t = text(render(<SearchMisses />));
    expect(t).toContain('Your role cannot see the blog');
    expect(t).not.toContain('tally port busy');
  });

  it('lists what readers searched for, newest first, with a link to write the post', () => {
    qc.setQueryData([LIVE, 'CTL', 'guide-search-misses', 'none', '', ''], pages([MISS], 'more'));
    const html = render(<SearchMisses />);
    const t = text(html);
    expect(t).toContain('tally port busy');
    expect(t).toContain('Found nothing · Billing desk, A staff group');
    expect(html).toContain('href="/admin/blogs/new?title=tally%20port%20busy"');
    expect(t).toContain('Load more');
    // No total: the service counts none
    expect(t).not.toMatch(/of \d+ searches/);
  });

  it('reads the kind and the days from the address', () => {
    qc.setQueryData([LIVE, 'CTL', 'guide-search-misses', 'no-click', '2026-12-01', '2026-12-10'], pages([{ ...MISS, found: 50, more: true, groups: [] }]));
    const t = text(render(<SearchMisses />, '/admin/blogs/search-misses?kind=no-click&from=2026-12-01&to=2026-12-10'));
    expect(t).toContain('Found 50 posts or more, none opened');
  });

  it('words a row', () => {
    expect(foundWords({ found: 3, more: false }, 'no-click')).toBe('Found 3 posts, none opened');
    expect(foundWords({ found: 0, more: false }, 'none')).toBe('Found nothing');
    expect(groupWords([{ id: 'g', name: '  ' }])).toBe('A staff group');
    expect(groupWords(null)).toBe('');
    expect(newPostFor(' rate & tax ')).toBe('/admin/blogs/new?title=rate%20%26%20tax');
  });

  it('a new post starts from the words, its address following them', () => {
    const s = newGuideState('  GST   on freight ');
    expect(s.title).toBe('GST on freight');
    expect(s.slug).toBe('gst-on-freight');
    expect(newGuideState(undefined).title).toBe('');
    expect(newGuideState('x'.repeat(300)).title).toHaveLength(140);
  });
});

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

  it('names the posts linking to one, inline, with more to show', () => {
    qc.setQueryData([LIVE, 'CTL', 'guide-linked-from', 'a1'], pages([{ id: 'a2', slug: 'connector-setup', title: 'Connector setup', lastPublishedAt: null }], 'more'));
    const html = render(<LinkedFromNote id="a1" />);
    expect(text(html)).toContain('Linked from: Connector setup show more . Those links will open "no such post".');
    expect(html).toContain('href="/blogs/connector-setup"');
    // Inline only: it sits in the dialog's paragraph
    expect(html).not.toMatch(/<(div|p|ul|li)\b/);
  });

  it('says when no post links to it', () => {
    qc.setQueryData([LIVE, 'CTL', 'guide-linked-from', 'a1'], pages([]));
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

describe('the search click is fire and forget', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    setConfigForTests({ apiBaseUrl: '/api' });
    fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetchMock);
    configureClient({ activeCompany: () => 'CTL' });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('returns at once, waits for nothing and shows no failure', async () => {
    let returned: unknown = 'not called';
    function Opener() {
      const click = useSearchClick();
      returned = click('s-9');
      click(null);
      return <span>opened</span>;
    }
    expect(render(<Opener />)).toBe('<span>opened</span>');
    expect(returned).toBeUndefined();
    // The call goes once the API chunk is loaded; its failure is swallowed (an unhandled rejection would fail this run)
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(new URL(fetchMock.mock.calls[0][0] as string, 'http://localhost').pathname).toBe('/api/blogs/searches/s-9/click');
    await new Promise((r) => setTimeout(r, 0));
  });
});
