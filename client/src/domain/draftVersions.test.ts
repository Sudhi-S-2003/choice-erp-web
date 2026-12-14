// The draft version the editor sends with publish, restore and delete (0.2.0 part 5-8d): its own section writes only.
import { describe, expect, it } from 'vitest';
import { forgetDraft, knownDraftVersion, nextVersion, noteDraftOpened, noteDraftWrite } from './draftVersions';

describe('draft versions', () => {
  it('moves on with each own section write, and stays put on a write that changed nothing', () => {
    noteDraftOpened('g1', 4);
    noteDraftWrite('g1', 5);
    noteDraftWrite('g1', 6);
    noteDraftWrite('g1', 6);
    expect(knownDraftVersion('g1')).toBe(6);
  });

  it('takes answers that arrive out of order once the gap fills', () => {
    noteDraftOpened('g2', 0);
    noteDraftWrite('g2', 2);
    expect(knownDraftVersion('g2')).toBe(0);
    noteDraftWrite('g2', 1);
    expect(knownDraftVersion('g2')).toBe(2);
  });

  it("keeps the value it had when someone else's write came between, so the publish is refused and the editor reloads", () => {
    noteDraftOpened('g3', 3);
    noteDraftWrite('g3', 5);
    expect(knownDraftVersion('g3')).toBe(3);
    noteDraftOpened('g3', 5);
    expect(knownDraftVersion('g3')).toBe(5);
  });

  it('knows nothing of a guide it has not read, and forgets a deleted one', () => {
    noteDraftWrite('g4', 1);
    expect(knownDraftVersion('g4')).toBe(0);
    noteDraftOpened('g4', 2);
    noteDraftOpened('g4', undefined);
    expect(knownDraftVersion('g4')).toBe(2);
    forgetDraft('g4');
    expect(knownDraftVersion('g4')).toBe(0);
  });

  it("follows the guide's version after its own audience change only", () => {
    expect(nextVersion(3, 4)).toBe(4);
    expect(nextVersion(3, 3)).toBe(3);
    expect(nextVersion(3, 6)).toBe(3);
    expect(nextVersion(3, undefined)).toBe(3);
  });
});
