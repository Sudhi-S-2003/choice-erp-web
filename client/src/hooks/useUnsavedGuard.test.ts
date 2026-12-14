// Two guards on one screen (the blog editor: the post and the open section). The router asks only one blocker, so each
// guard's test answers for all of them (web walk, 14 Dec 2026).
import { afterEach, describe, expect, it } from 'vitest';
import { blocksMove, hasUnsavedChanges, lostWhat, setGuardDirty } from './useUnsavedGuard';

const post = Symbol('post');
const section = Symbol('section');
const postWords = { current: 'your changes to this post' };
const sectionWords = { current: 'your changes to this section' };

afterEach(() => {
  setGuardDirty(post, false, postWords);
  setGuardDirty(section, false, sectionWords);
});

describe('unsaved guards', () => {
  it('asks about a move to another screen when any guard has unsaved typing, whichever guard the router asks', () => {
    expect(blocksMove('/admin/blogs/1', '/admin/staff')).toBe(false);
    // Only the post is dirty: the section's guard (the one the router may ask) still stops the move
    setGuardDirty(post, true, postWords);
    expect(blocksMove('/admin/blogs/1', '/admin/staff')).toBe(true);
    expect(hasUnsavedChanges()).toBe(true);
  });

  it('does not ask about a change of the query alone', () => {
    setGuardDirty(section, true, sectionWords);
    expect(blocksMove('/admin/blogs/1', '/admin/blogs/1')).toBe(false);
  });

  it('names what the first dirty guard would lose, else the asking guard’s own words', () => {
    expect(lostWhat('your changes')).toBe('your changes');
    setGuardDirty(post, true, postWords);
    setGuardDirty(section, true, sectionWords);
    expect(lostWhat('your changes to this section')).toBe('your changes to this post');
  });

  it('lets the move after a save go: the saved guard is clean, the others still count', () => {
    setGuardDirty(post, true, postWords);
    setGuardDirty(section, true, sectionWords);
    setGuardDirty(post, false, postWords);
    expect(blocksMove('/admin/blogs/1', '/admin/blogs')).toBe(true);
    setGuardDirty(section, false, sectionWords);
    expect(blocksMove('/admin/blogs/1', '/admin/blogs')).toBe(false);
    expect(hasUnsavedChanges()).toBe(false);
  });
});
