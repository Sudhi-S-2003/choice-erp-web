// The guide editor's reducers: the address following the title, tags at most 10, blocks added, moved, removed and put back
// (unchanged blocks keep their objects), only changed fields sent, the books, and the reach capped at 1,000.
import { describe, expect, it } from 'vitest';
import type { GuideFields } from '../../../api/blogs';
import { blockForSave, brokenLinksWords, changedFields, editorReducer, fieldsOf, linkedFromWords, newEditorState, reachOf, sectionReducer, type EditorBlock, type SectionState } from './editorModel';

describe('editorReducer', () => {
  it('fills the address from the title until it is typed; a published one changes only when typed (5-8e)', () => {
    let s = editorReducer(newEditorState(), { type: 'title', value: 'Rotate a key' });
    expect(s.slug).toBe('rotate-a-key');
    s = editorReducer(s, { type: 'slug', value: 'Keys' });
    s = editorReducer(s, { type: 'title', value: 'Other' });
    expect(s.slug).toBe('keys');
    s = editorReducer(editorReducer(newEditorState(), { type: 'title', value: 'Keys' }), { type: 'lockSlug' });
    s = editorReducer(s, { type: 'title', value: 'Other' });
    expect(s.slug).toBe('keys');
    s = editorReducer(s, { type: 'slug', value: 'Changed' });
    expect(s.slug).toBe('changed');
  });

  it('says which links open no published post after a publish, and how many posts link to one taken down (5-8e)', () => {
    expect(brokenLinksWords(['old-guide'], 1)).toBe('A link in this post opens no published post: /blogs/old-guide. Readers following it are told there is no such post.');
    expect(brokenLinksWords(['a', 'b', 'c', 'd', 'e', 'f'], 9)).toContain('/blogs/a, /blogs/b, /blogs/c, /blogs/d, /blogs/e and 4 more.');
    expect(linkedFromWords({ count: 0, capped: false })).toBe('');
    expect(linkedFromWords(null)).toBe('');
    expect(linkedFromWords({ count: 1, capped: false })).toBe(' 1 published post links to it: those links now find no post.');
    expect(linkedFromWords({ count: 1000, capped: true })).toBe(' More than 1000 published posts link to it: those links now find no post.');
  });

  it('holds at most 10 tags, each once', () => {
    let s = newEditorState();
    for (let i = 0; i < 12; i++) s = editorReducer(s, { type: 'addTag', tag: { id: `t${i % 11}`, name: `T${i}`, slug: `t${i}` } });
    expect(s.tags).toHaveLength(10);
  });

  it('sends only what changed, and null to leave a series', () => {
    const base: GuideFields = { slug: 'a', title: 'A guide', summary: '', kind: 'GUIDE', visibility: 'STAFF', tagIds: [], seriesKey: 'x', seriesPart: 1 };
    const now = { ...base, title: 'A better guide', seriesKey: undefined, seriesPart: undefined };
    expect(changedFields(now, base)).toEqual({ title: 'A better guide', seriesKey: null, seriesPart: null });
    expect(fieldsOf({ ...newEditorState(), visibility: 'RESTRICTED', audience: { groups: [], people: [{ id: 'u1', name: 'A' }] } }).audience).toEqual({ groupIds: [], userIds: ['u1'] });
  });

  it('holds the books in book order (0.2.0): none is every book, PUBLIC clears them and takes none, a change is sent', () => {
    let s = editorReducer(newEditorState(), { type: 'book', code: 'FS', on: true });
    s = editorReducer(s, { type: 'book', code: 'CTL', on: true });
    expect(s.books).toEqual(['CTL', 'FS']);
    expect(editorReducer(s, { type: 'book', code: 'CTL', on: true })).toBe(s);
    const base = fieldsOf(newEditorState());
    expect(base.bookIds).toEqual([]);
    expect(changedFields(fieldsOf(s), base)).toEqual({ bookIds: ['CTL', 'FS'] });
    const open = editorReducer(s, { type: 'visibility', value: 'PUBLIC' });
    expect(open.books).toEqual([]);
    expect(editorReducer(open, { type: 'book', code: 'FS', on: true })).toBe(open);
    expect(changedFields(fieldsOf(open), fieldsOf(s))).toEqual({ visibility: 'PUBLIC', bookIds: [] });
    expect(editorReducer(s, { type: 'book', code: 'FS', on: false }).books).toEqual(['CTL']);
  });

  it('caps the reach at 1,000', () => {
    expect(reachOf({ groups: [{ id: 'g', name: 'G', memberCount: 1_200, capped: false, active: true }], people: [] })).toEqual({ count: 1_000, capped: true });
    expect(reachOf({ groups: [{ id: 'g', name: 'G', memberCount: 5, capped: false, active: false }], people: [{ id: 'p', name: 'P' }] })).toEqual({ count: 1, capped: false });
  });
});

describe('sectionReducer', () => {
  const a: EditorBlock = { id: 'a', type: 'paragraph', text: 'one' };
  const b: EditorBlock = { id: 'b', type: 'paragraph', text: 'two' };
  const start: SectionState = { title: 'S', blocks: [a, b] };

  it('updates one block and keeps the other object', () => {
    const s = sectionReducer(start, { type: 'update', block: { ...a, text: 'uno' } });
    expect(s.blocks[1]).toBe(b);
    expect(s.blocks[0]).not.toBe(a);
  });

  it('moves, removes and puts a block back where it was', () => {
    expect(sectionReducer(start, { type: 'move', id: 'b', delta: -1 }).blocks.map((x) => x.id)).toEqual(['b', 'a']);
    expect(sectionReducer(start, { type: 'move', id: 'a', delta: -1 })).toBe(start);
    const gone = sectionReducer(start, { type: 'remove', id: 'a' });
    expect(sectionReducer(gone, { type: 'restore', block: a, index: 0 }).blocks.map((x) => x.id)).toEqual(['a', 'b']);
  });

  it('adds a block of a type and saves blocks without editor ids', () => {
    const s = sectionReducer(start, { type: 'add', blockType: 'table', id: 'c' });
    expect(s.blocks[2]).toMatchObject({ id: 'c', type: 'table', header: ['', ''] });
    expect(blockForSave(s.blocks[2])).toEqual({ type: 'table', header: ['', ''], rows: [['', '']] });
    expect(blockForSave({ id: 'l', type: 'list', ordered: true, items: ['x', ' ', 'y'] })).toEqual({ type: 'list', ordered: true, items: ['x', 'y'] });
  });

  it('leaves an empty optional text out instead of sending null, which the service refuses', () => {
    const image = blockForSave({ id: 'i', type: 'image', imageId: 'img-1', alt: ' A screen ', caption: ' ', width: 1200, height: 600 });
    expect(image).toEqual({ type: 'image', imageId: 'img-1', alt: 'A screen', width: 1200, height: 600 });
    expect('caption' in image).toBe(false);
    expect(blockForSave({ id: 'i', type: 'image', imageId: 'img-1', alt: 'A screen', caption: ' Step 1 ', width: null, height: null })).toMatchObject({ caption: 'Step 1' });
    expect('title' in blockForSave({ id: 'n', type: 'callout', tone: 'info', title: null, text: 'Read this' })).toBe(false);
    expect(blockForSave({ id: 'n', type: 'callout', tone: 'info', title: 'Note', text: 'Read this' })).toMatchObject({ title: 'Note' });
    expect('language' in blockForSave({ id: 'c', type: 'code', language: '', text: 'npm ci' })).toBe(false);
    expect(blockForSave({ id: 'c', type: 'code', language: ' bash ', text: 'npm ci' })).toMatchObject({ language: 'bash' });
  });
});
