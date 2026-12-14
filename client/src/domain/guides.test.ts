// The guides' rules: the address, the caps in words, the headings list and anchors, the search extract and its heading.
import { describe, expect, it } from 'vitest';
import type { ArticleBlock } from '../api/blogs';
import { blockProblems, bodyProblems, headingAnchors, highlightParts, needsReview, slugFromTitle, slugProblem, tableOfContents, TEXT_HEADING_KEY, withTextHeading } from './guides';

describe('address', () => {
  it('follows the rule and keeps the service paths', () => {
    expect(slugProblem('tally-external-apps')).toBeNull();
    expect(slugProblem('Tally Apps')).toMatch(/small letters/);
    for (const r of ['manage', 'public', 'images', 'tags']) expect(slugProblem(r)).toMatch(/kept/);
    expect(slugProblem('groups')).toBeNull(); // free since 0.2.0: the blog's own groups are gone
    expect(slugFromTitle('How the Tally connector signs in')).toBe('how-the-tally-connector-signs-in');
  });
});

describe('caps in words', () => {
  it('refuses an empty block, a bad link, too many list items and too long code', () => {
    expect(blockProblems({ type: 'paragraph', text: ' ' })).toEqual(['Write its text, or remove the block.']);
    expect(blockProblems({ type: 'paragraph', text: '[x](http://a)' })[0]).toMatch(/https/);
    expect(blockProblems({ type: 'list', ordered: false, items: Array.from({ length: 51 }, (_, i) => `i${i}`) })[0]).toMatch(/at most 50 items/);
    expect(blockProblems({ type: 'code', text: 'x'.repeat(10_001) })[0]).toMatch(/10,000/);
    expect(blockProblems({ type: 'image', imageId: 'img1', alt: 'ab' })[0]).toMatch(/alt text/);
  });
  it('counts blocks and pictures for the whole body', () => {
    const many: ArticleBlock[] = Array.from({ length: 201 }, () => ({ type: 'divider' }));
    expect(bodyProblems(many)[0].message).toMatch(/at most 200 blocks/);
  });
});

describe('the headings list', () => {
  it('gives unique anchors and the levels in order', () => {
    const blocks: ArticleBlock[] = [
      { type: 'heading', level: 2, text: 'Steps' },
      { type: 'paragraph', text: 'x' },
      { type: 'heading', level: 3, text: 'Steps' },
    ];
    const anchors = headingAnchors(blocks);
    expect(anchors).toEqual(['steps', null, 'steps-2']);
    expect(tableOfContents(blocks, anchors)).toEqual([
      { id: 'steps', text: 'Steps', level: 2 },
      { id: 'steps-2', text: 'Steps', level: 3 },
    ]);
  });

  it('keeps Hindi and Malayalam words in the anchor, so headings in those scripts are not all "section" (5-8e)', () => {
    const blocks: ArticleBlock[] = [
      { type: 'heading', level: 3, text: 'खाता कैसे बनाएँ' },
      { type: 'heading', level: 3, text: 'ലെഡ്ജർ ഉണ്ടാക്കുക' },
      { type: 'heading', level: 2, text: 'खाता कैसे बनाएँ' },
      { type: 'heading', level: 2, text: '!!!' },
    ];
    expect(headingAnchors(blocks)).toEqual(['खाता-कैसे-बनाएँ', 'ലെഡ്ജർ-ഉണ്ടാക്കുക', 'खाता-कैसे-बनाएँ-2', 'section']);
  });
});

describe('search results', () => {
  it('marks the words searched, safely as parts', () => {
    expect(highlightParts('the private key stays', 'Private KEY')).toEqual([
      { text: 'the ', match: false },
      { text: 'private', match: true },
      { text: ' ', match: false },
      { text: 'key', match: true },
      { text: ' stays', match: false },
    ]);
    expect(highlightParts('a (b)', '(b)')).toEqual([{ text: 'a ', match: false }, { text: '(b)', match: true }]);
    // 0.2.0 part 5-20b: exact words only, not a part of a longer word
    expect(highlightParts('the keys stay', 'key')).toEqual([{ text: 'the keys stay', match: false }]);
  });

  it('puts "Mentioned in the text" before the first text match that follows title matches', () => {
    const rows = [
      { slug: 'a', match: 'title' },
      { slug: 'b', match: 'tag' },
      { slug: 'c', match: 'text' },
      { slug: 'd', match: 'text' },
    ];
    expect(withTextHeading(rows).map((i) => i.key)).toEqual(['a', 'b', TEXT_HEADING_KEY, 'c', 'd']);
    expect(withTextHeading([{ slug: 'c', match: 'text' }]).map((i) => i.key)).toEqual(['c']);
  });
});

describe('review mark', () => {
  it('marks a published guide not republished for 180 days', () => {
    const at = new Date('2026-11-26T00:00:00Z');
    expect(needsReview('PUBLISHED', '2026-05-01T00:00:00Z', at)).toBe(true);
    expect(needsReview('PUBLISHED', '2026-10-01T00:00:00Z', at)).toBe(false);
    expect(needsReview('DRAFT', '2026-01-01T00:00:00Z', at)).toBe(false);
  });
});
