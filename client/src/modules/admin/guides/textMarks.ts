// The editor toolbar's marks (blog redesign, 13 Dec 2026): bold, code and a link put round the words chosen in a block's text,
// as the marks the body already takes (**bold**, `code`, [words](address); never HTML). Pure, so it is tested without a page;
// `putMark` writes the answer into the box the way typing does, so the block's own onChange keeps the editor's state.

export type TextMark = 'bold' | 'code' | 'link';

/** A box's new text and what to select in it afterwards. */
export interface MarkEdit {
  value: string;
  start: number;
  end: number;
}

const WRAP: Readonly<Record<Exclude<TextMark, 'link'>, { mark: string; empty: string }>> = {
  bold: { mark: '**', empty: 'bold words' },
  code: { mark: '`', empty: 'code' },
};

/**
 * Puts a mark round the selection (`start` to `end`). Nothing selected: a placeholder in the mark, selected so typing replaces
 * it. Bold or code on words already in that mark takes it off. A link puts the words in [] and selects the address to type.
 */
export function applyMark(value: string, start: number, end: number, mark: TextMark): MarkEdit {
  const from = Math.max(0, Math.min(start, end, value.length));
  const to = Math.min(value.length, Math.max(start, end));
  const chosen = value.slice(from, to);
  const before = value.slice(0, from);
  const after = value.slice(to);
  if (mark === 'link') {
    const words = chosen || 'words';
    const address = 'https://';
    const text = `[${words}](${address})`;
    const wordsAt = from + 1;
    const addressAt = wordsAt + words.length + 2;
    return chosen ? { value: before + text + after, start: addressAt, end: addressAt + address.length } : { value: before + text + after, start: wordsAt, end: wordsAt + words.length };
  }
  const { mark: m, empty } = WRAP[mark];
  // Already marked (bold chosen inside its ** **, but not one * of a bold for code): taken off
  if (chosen && before.endsWith(m) && after.startsWith(m) && !(mark === 'code' && (before.endsWith('``') || after.startsWith('``')))) {
    return { value: before.slice(0, -m.length) + chosen + after.slice(m.length), start: from - m.length, end: to - m.length };
  }
  const inner = chosen || empty;
  return { value: before + m + inner + m + after, start: from + m.length, end: from + m.length + inner.length };
}

/** Whether a box takes marks: the block fields that say so (paragraph, list items, a callout's text). */
export const takesMarks = (el: Element | null): el is HTMLTextAreaElement | HTMLInputElement =>
  !!el && (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) && el.dataset.marks === 'true' && !el.disabled;

/** Writes the edit into the box as typing would (React's onChange sees it), then selects what the edit says. */
export function putMark(el: HTMLTextAreaElement | HTMLInputElement, mark: TextMark): void {
  const edit = applyMark(el.value, el.selectionStart ?? el.value.length, el.selectionEnd ?? el.value.length, mark);
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, edit.value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.focus();
  el.setSelectionRange(edit.start, edit.end);
}
