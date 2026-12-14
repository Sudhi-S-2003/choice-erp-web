// Who sees the blog: Blog for everyone signed in (the main screens, Go To, the desks' Blog menu), the manage pages only with
// blog:post_manage; signed out, a post that is not public asks to sign in and comes back after. Also the small pieces the
// pages decide with: the audience picker's words and chips, the tag picker's choices, the address's tags, moving sections.
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { afterSignIn } from '../../../auth/returnTo';
import { checksFor, deskNav, NO_COUNTS } from '../../../layouts/deskNav';
import { mayOpen, screensFor } from '../../../real/screens';
import { SignInToRead } from '../../help/guideParts';
import { partsOf, readingTime, sectionStyle } from '../../help/GuideReader';
import { tagsParam, withTags } from '../../help/tagParts';
import { audienceProblem, chipsShown, reachWords } from './AudiencePicker';
import { afterForDrop, afterForStep } from './SectionOutline';
import { sectionProblems } from './SectionEditor';
import { tagOptions } from './TagPicker';

const blogOf = (held: string[]) => deskNav('admin', checksFor(new Set(held)), NO_COUNTS).find((g) => g.title === 'Blog');

describe('who sees the blog', () => {
  it('shows Blog to everyone signed in, and the manage pages with blog:post_manage only', () => {
    expect(screensFor(new Set()).some((s) => s.route === '/blogs')).toBe(true);
    expect(blogOf(['order:create'])?.items.map((i) => i.to)).toEqual(['/blogs']);
    expect(blogOf(['blog:post_manage'])?.items.map((i) => i.to)).toEqual(['/blogs', '/admin/blogs', '/admin/blogs/tags', '/admin/blogs/search-misses']);
    expect(blogOf(['*'])?.items).toHaveLength(4);
  });

  it('puts Blog last on every desk menu', () => {
    const groups = deskNav('billing', checksFor(new Set(['*'])), NO_COUNTS);
    expect(groups[groups.length - 1].title).toBe('Blog');
  });

  it('sends a signed-out reader to sign in and back to the same post', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <SignInToRead path="/blogs/tally-external-apps" />
      </MemoryRouter>,
    );
    expect(html).toContain('Sign in to read this post');
    expect(html).toContain('href="/sign-in?redirect-to=/blogs/tally-external-apps"');
    expect(mayOpen('/blogs/tally-external-apps', new Set())).toBe(true);
    expect(afterSignIn('?redirect-to=/blogs/tally-external-apps', new Set(), { open: mayOpen, home: () => '/' })).toBe('/blogs/tally-external-apps');
  });
});

describe('the reader of a long guide', () => {
  it('skips drawing off-screen sections only on a guide over 100,000 characters, and counts its parts', () => {
    expect(sectionStyle(5_000, false)).toBeUndefined();
    expect(sectionStyle(5_000, true)).toMatchObject({ contentVisibility: 'auto' });
    expect(partsOf(400_000, 1, true)).toBe(3);
    expect(readingTime(120_000)).toBe('100 min read');
  });
});

describe('pickers and chips', () => {
  it('words the audience, caps the chips at 8 and says what is missing', () => {
    expect(audienceProblem({ groups: [], people: [] })).toMatch(/at least one/);
    expect(reachWords({ groups: [{ id: 'g', name: 'G', memberCount: 41, capped: false, active: true }], people: [{ id: 'p', name: 'P' }] })).toBe('Reaches about 42 people');
    expect(chipsShown(Array.from({ length: 12 }, (_, i) => i), false)).toEqual({ shown: [0, 1, 2, 3, 4, 5, 6, 7], hidden: 4 });
  });

  it('offers "Create tag" only when no tag has the name typed', () => {
    const found = [{ id: 't1', name: 'Tally', slug: 'tally' }];
    expect(tagOptions(found, [], 'tally').map((o) => o.label)).toEqual(['Tally']);
    expect(tagOptions(found, [], 'tally sync').map((o) => o.label)).toEqual(['Tally', "Create tag 'tally sync'"]);
    expect(tagOptions(found, found, 'x')).toEqual([]);
  });

  it('keeps tags in the address, real slugs only, at most 5', () => {
    expect(tagsParam(new URLSearchParams('tag=tally,setup&tag=Bad%20One&tag=keys'))).toEqual(['tally', 'setup', 'keys']);
    expect(withTags(new URLSearchParams('q=x'), ['a', 'b']).toString()).toBe('q=x&tag=a%2Cb');
  });
});

describe('sections', () => {
  const rows = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  it('moves a section by a step or a drop', () => {
    expect(afterForStep(rows, 'c', -1)).toBe('a');
    expect(afterForStep(rows, 'b', -1)).toBeNull();
    expect(afterForStep(rows, 'a', -1)).toBeUndefined();
    expect(afterForDrop(rows, 'c', 0)).toBeNull();
    expect(afterForDrop(rows, 'a', 2)).toBe('b');
  });
  it('says what keeps a section from saving', () => {
    expect(sectionProblems({ title: '', blocks: [] })).toContain('Give the section a heading.');
  });
});

describe('section 16', () => {
  it('turns an audience chip into an add or remove call on a saved guide', async () => {
    const { audienceChangeOf } = await import('./editorModel');
    expect(audienceChangeOf({ type: 'addPeople', people: [{ id: 'u1', name: 'A' }] })).toEqual({ add: true, change: { userIds: ['u1'] } });
    expect(audienceChangeOf({ type: 'removeGroup', id: 'g1' })).toEqual({ add: false, change: { groupIds: ['g1'] } });
    expect(audienceChangeOf({ type: 'title', value: 'x' })).toBeNull();
  });

  it('resets only the reader queries of that guide on Reload', async () => {
    const { isGuideQueryOf } = await import('../../../hooks/useGuides');
    const { LIVE } = await import('../../../hooks/useApi');
    expect(isGuideQueryOf([LIVE, 'CTL', 'guide-sections', 'g', 'r1'], 'g')).toBe(true);
    expect(isGuideQueryOf(['public-guide', 'g'], 'g')).toBe(true);
    expect(isGuideQueryOf([LIVE, 'CTL', 'guide-sections', 'other', 'r1'], 'g')).toBe(false);
    expect(isGuideQueryOf([LIVE, 'CTL', 'guides-manage', 'g'], 'g')).toBe(false);
  });
});
