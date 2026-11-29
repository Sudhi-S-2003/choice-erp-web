// The guide editor's reducers: the address following the title, tags at most 10, blocks added, moved, removed and put back
// (unchanged blocks keep their objects), only changed fields sent, and the reach capped at 1,000.
import { describe, expect, it } from 'vitest';
import type { GuideFields } from '../../../api/blogs';
import { blockForSave, changedFields, editorReducer, fieldsOf, newEditorState, reachOf, sectionReducer, type EditorBlock, type SectionState } from './editorModel';

describe('editorReducer', () => {
  it('fills the address from the title until it is typed, and keeps a published one', () => {
    let s = editorReducer(newEditorState(), { type: 'title', value: 'Rotate a key' });
    expect(s.slug).toBe('rotate-a-key');
    s = editorReducer(s, { type: 'slug', value: 'Keys' });
    s = editorReducer(s, { type: 'title', value: 'Other' });
    expect(s.slug).toBe('keys');
    s = editorReducer(editorReducer(s, { type: 'lockSlug' }), { type: 'slug', value: 'changed' });
    expect(s.slug).toBe('keys');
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
});
