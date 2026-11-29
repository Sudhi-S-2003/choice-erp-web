// A guide in sections: the reader's background loading, the jump that loads in order, the progress, and the import's batches.
import { describe, expect, it, vi } from 'vitest';
import { firstBelow, importBatches, importInBatches, keepLoading, loadedSections, progressFromOutline, sectionAnchors, sectionHeight, splitDocument } from './guideSections';

describe('background loading', () => {
  it('loads while there is more, and stops when the page is left, a part fails or one is on its way', () => {
    const base = { hasNextPage: true, isFetching: false, failed: false, stopped: false };
    expect(keepLoading(base)).toBe(true);
    expect(keepLoading({ ...base, stopped: true })).toBe(false);
    expect(keepLoading({ ...base, failed: true })).toBe(false);
    expect(keepLoading({ ...base, isFetching: true })).toBe(false);
    expect(keepLoading({ ...base, hasNextPage: false })).toBe(false);
  });

  it('knows which sections are in, by id, from the parts in order', () => {
    const map = loadedSections([{ items: [{ id: 'a' }, { id: 'b' }] }, { items: [{ id: 'c' }] }]);
    expect([...map.keys()]).toEqual(['a', 'b', 'c']);
  });
});

describe('progress and size', () => {
  it('works out the share read from the outline lengths', () => {
    expect(progressFromOutline([100, 100, 200], 1, 0.5)).toBeCloseTo(0.375);
    expect(progressFromOutline([100], 1, 0)).toBe(1);
    expect(sectionHeight(7_000)).toBeGreaterThan(sectionHeight(700));
  });
  it('finds the first section below a line with few looks', () => {
    const bottoms = [10, 50, 90, 130];
    const looked: number[] = [];
    expect(firstBelow(4, (i) => (looked.push(i), bottoms[i]), 60)).toBe(2);
    expect(looked.length).toBeLessThanOrEqual(3);
  });
  it('uses the outline anchors for a section sub-headings', () => {
    expect(sectionAnchors([{ type: 'heading', level: 3, text: 'Keys' }, { type: 'paragraph', text: 'x' }], [{ anchor: 'svc-keys' }], 's1-')).toEqual(['svc-keys', null]);
  });
});

describe('import', () => {
  it('splits a document at its h2 headings into sections with blocks', () => {
    const s = splitDocument('Opening words\n\n## Install\nRun it.\n\n- one\n- two\n### Docker\nUse the volume.\n## Rotate\nA second key.');
    expect(s.map((x) => x.title)).toEqual(['Introduction', 'Install', 'Rotate']);
    expect(s[1].blocks).toEqual([
      { type: 'paragraph', text: 'Run it.' },
      { type: 'list', ordered: false, items: ['one', 'two'] },
      { type: 'heading', level: 3, text: 'Docker' },
      { type: 'paragraph', text: 'Use the volume.' },
    ]);
  });

  it('sends 50 sections a request, in turn, and stops when stopped', async () => {
    const sections = Array.from({ length: 120 }, (_, i) => i);
    expect(importBatches(sections).map((b) => b.length)).toEqual([50, 50, 20]);
    const send = vi.fn().mockResolvedValue(undefined);
    const seen: number[] = [];
    expect(await importInBatches(sections, send, (d) => seen.push(d))).toBe(120);
    expect(send).toHaveBeenCalledTimes(3);
    expect(seen).toEqual([50, 100, 120]);
    const ctl = new AbortController();
    const stopping = vi.fn().mockImplementation(async () => ctl.abort());
    expect(await importInBatches(sections, stopping, () => undefined, ctl.signal)).toBe(50);
    expect(stopping).toHaveBeenCalledTimes(1);
  });
});

describe('one revision at a time', () => {
  it('drops parts of another revision and says the guide changed', async () => {
    const { pagesOfRevision, revisionMixed } = await import('./guideSections');
    const pages = [{ revisionId: 'r1', items: [] }, { revisionId: 'r2', items: [] }];
    expect(pagesOfRevision(pages, 'r1')).toEqual([pages[0]]);
    expect(revisionMixed(pages, 'r1')).toBe(true);
    expect(revisionMixed([pages[0]], 'r1')).toBe(false);
  });
});
