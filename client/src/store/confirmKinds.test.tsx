// D2-50: the two confirmation helpers on the one host. Nothing is sent before Confirm; Cancel, Esc (the dialog's close, the
// same settle(false)), N and Enter on Cancel send nothing; the review shows the figures it was given and the fixed Tally
// line; a referenced item is deactivated, not deleted; a failed send keeps the box open and the same request key. Rendered
// on the server (no DOM), as the other dialog tests: which button holds the first focus is read from data-autofocus.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { cancelFirst, confirmAnswer, ConfirmBox } from '../components/ConfirmDialog';
import { FinalReviewView } from '../components/FinalReview';
import { NoteBox } from '../components/NoteDialog';
import { requestKeyKeeper } from '../hooks/useRequestKey';
import { KEYS } from '../keyboard/keys';
import { confirm, confirmDelete, confirmFinal, DELETE_EFFECT, deleteWords, FINAL_LOCAL_LINE, FINAL_TALLY_LINE, useConfirm } from './confirm';
import { askNote, noteEnter, useNoteDialog } from './noteDialog';

// The dialog's layout effects warn on a server render, as in components/Pagination.test.tsx
const realError = console.error;
const quiet = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
  if (!String(args[0]).includes('useLayoutEffect does nothing on the server')) realError(...args);
});
afterAll(() => quiet.mockRestore());

const key = (code: string, mods: Partial<Record<'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey', boolean>> = {}) => ({ code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...mods });
const flush = () => new Promise((r) => setTimeout(r, 0));
const settle = (ok: boolean) => useConfirm.getState().settle(ok);
const box = () => {
  const s = useConfirm.getState();
  return s.request ? renderToStaticMarkup(<ConfirmBox request={s.request} sending={s.sending} failed={s.failed} settle={s.settle} />) : '';
};

afterEach(() => {
  if (useConfirm.getState().request) useConfirm.setState({ sending: false });
  settle(false);
  useNoteDialog.getState().close(null);
});

const receipt = () => ({
  document: 'Customer receipt',
  party: 'ABC Food Services',
  confirmLabel: 'Record receipt',
  figures: [
    { label: 'Total', value: '₹12,000.00' },
    { label: 'Cash', value: '₹2,000.00' },
    { label: 'UPI', value: '₹10,000.00' },
  ],
  lines: [{ label: 'CW/25-26/0012', value: '₹12,000.00', detail: 'Balance after ₹0.00' }],
});

describe('confirmFinal', () => {
  it('sends nothing before Confirm, and sends once on Confirm', async () => {
    const send = vi.fn(() => Promise.resolve());
    const answer = confirmFinal({ ...receipt(), send });
    await flush();
    expect(send).not.toHaveBeenCalled();
    expect(useConfirm.getState().request?.kind).toBe('final');
    settle(true);
    await expect(answer).resolves.toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('Cancel, Esc and N send nothing (each is settle(false))', async () => {
    const send = vi.fn(() => Promise.resolve());
    const answer = confirmFinal({ ...receipt(), send });
    expect(confirmAnswer('final', key('KeyN'))).toBe('no');
    settle(false);
    await expect(answer).resolves.toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  it('Enter is never an answer, and the first focus is Cancel: Enter on Cancel sends nothing', async () => {
    const send = vi.fn(() => Promise.resolve());
    void confirmFinal({ ...receipt(), send });
    expect(confirmAnswer('final', key('Enter'))).toBeNull();
    expect(cancelFirst('final', 'warning')).toBe(true);
    const html = box();
    expect(html).toMatch(/<button[^>]*data-autofocus="true"[^>]*data-confirm-cancel/);
    expect(html).not.toMatch(/data-confirm-yes[^>]*data-autofocus/);
    expect(send).not.toHaveBeenCalled();
  });

  it('answers only its own key F: Y and Ctrl+A, the habits of a plain confirm and of Tally, do not post', () => {
    expect(confirmAnswer('final', key('KeyF'))).toBe('yes');
    expect(confirmAnswer('final', key('KeyY'))).toBeNull();
    expect(confirmAnswer('final', key('KeyA', { ctrlKey: true }))).toBeNull();
    expect(confirmAnswer('final', key('KeyD'))).toBeNull();
    expect(KEYS.confirmFinal.keys).toEqual(['F']);
  });

  it('shows the document, the party, the figures, the lines and the fixed line, in warning tone', () => {
    void confirmFinal(receipt());
    const html = box();
    for (const text of ['Post Customer receipt?', 'ABC Food Services', 'Total', '₹12,000.00', 'Cash', '₹2,000.00', 'UPI', '₹10,000.00', 'CW/25-26/0012', 'Balance after ₹0.00', 'Record receipt']) expect(html).toContain(text);
    expect(html).toContain(FINAL_TALLY_LINE.replace("'", '&#x27;'));
    expect(html).toMatch(/data-variant="warning"[^>]*data-confirm-yes|data-confirm-yes[^>]*data-variant="warning"/);
    expect(html).toContain('>F</kbd>');
  });

  it('a final step not sent to Tally says so instead, and long lists show eight lines and "and N more"', () => {
    const lines = Array.from({ length: 11 }, (_, i) => ({ label: `Item ${i + 1}`, value: `${i + 1} kg` }));
    const html = renderToStaticMarkup(<FinalReviewView review={{ document: 'Order', tally: false, lines }} />);
    expect(html).toContain(FINAL_LOCAL_LINE.replace("'", '&#x27;'));
    expect(html).not.toContain('Tally');
    expect(html).toContain('Item 8');
    expect(html).not.toContain('Item 9');
    expect(html).toContain('and 3 more');
  });

  it('while it sends the button is busy and the box cannot be cancelled; a failure keeps it open with the same request key', async () => {
    const keys = requestKeyKeeper('rcpt');
    const body = { amount: 12000 };
    const sent: string[] = [];
    let fail = true;
    const send = () => keys.run(body, async (k) => {
      sent.push(k);
      if (fail) throw new Error('network');
    });
    const answer = confirmFinal({ ...receipt(), send });
    settle(true);
    expect(useConfirm.getState().sending).toBe(true);
    expect(box()).toMatch(/aria-busy="true"/);
    settle(false); // Cancel is disabled while sending: ignored
    expect(useConfirm.getState().request).not.toBeNull();
    await flush();
    expect(useConfirm.getState()).toMatchObject({ sending: false, failed: true });
    expect(box()).toContain('It did not go through');
    fail = false;
    settle(true);
    await expect(answer).resolves.toBe(true);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toBe(sent[0]);
  });
});

describe('confirmDelete', () => {
  it('a referenced item is deactivated, one that nothing points at is deleted', () => {
    expect(deleteWords({ what: 'godown', name: 'Kannur Main', referenced: true })).toEqual({ title: 'Deactivate godown Kannur Main?', message: DELETE_EFFECT.referenced, confirmLabel: 'Deactivate' });
    expect(deleteWords({ what: 'e-mail layout', name: 'Plain', referenced: false })).toEqual({ title: 'Delete e-mail layout Plain?', message: DELETE_EFFECT.unreferenced, confirmLabel: 'Delete' });
    expect(deleteWords({ what: 'member', name: 'Anjali', referenced: false, verb: 'Remove', effect: 'Their account stays.' }).confirmLabel).toBe('Remove');
  });

  it('renders the button label, the danger tone, the one effect line and Cancel focused', () => {
    void confirmDelete({ what: 'bank', name: 'SBI Kannur', referenced: true });
    const html = box();
    expect(html).toContain('Deactivate bank SBI Kannur?');
    expect(html).toContain(DELETE_EFFECT.referenced);
    expect(html).toMatch(/data-confirm-yes="true" data-variant="danger"/);
    expect(html).toMatch(/<button[^>]*data-autofocus="true"[^>]*data-confirm-cancel/);
    expect(html).toContain('>D</kbd>');
  });

  it('sends nothing before Confirm; Cancel, N and Enter send nothing; D answers yes', async () => {
    const remove = vi.fn();
    const answer = confirmDelete({ what: 'godown', name: 'Kannur Main', referenced: true }).then((ok) => ok && remove());
    expect(remove).not.toHaveBeenCalled();
    expect(confirmAnswer('delete', key('Enter'))).toBeNull();
    expect(confirmAnswer('delete', key('KeyY'))).toBeNull();
    expect(confirmAnswer('delete', key('KeyN'))).toBe('no');
    expect(confirmAnswer('delete', key('KeyD'))).toBe('yes');
    settle(false);
    await answer;
    expect(remove).not.toHaveBeenCalled();
    const again = confirmDelete({ what: 'godown', name: 'Kannur Main', referenced: true }).then((ok) => ok && remove());
    settle(true);
    await again;
    expect(remove).toHaveBeenCalledTimes(1);
  });
});

describe('one box at a time', () => {
  it('a helper opened over a plain confirm or a note settles that one as no', async () => {
    const plain = confirm({ title: 'Discard?', confirmLabel: 'Discard' });
    const final = confirmFinal(receipt());
    await expect(plain).resolves.toBe(false);
    const note = askNote({ title: 'Why?' });
    await expect(final).resolves.toBe(false);
    const del = confirmDelete({ what: 'bank', name: 'SBI', referenced: false });
    await expect(note).resolves.toBeNull();
    settle(false);
    await expect(del).resolves.toBe(false);
  });

  it('a plain confirm keeps Y and Ctrl+A', () => {
    expect(confirmAnswer('plain', key('KeyY'))).toBe('yes');
    expect(confirmAnswer('plain', key('KeyA', { ctrlKey: true }))).toBe('yes');
    expect(confirmAnswer('plain', key('Enter'))).toBeNull();
  });
});

describe('a reason prompt on the same host', () => {
  it('Enter confirms a required reason, but not an optional note or the last step of a final post', () => {
    expect(noteEnter({})).toBe('confirm');
    expect(noteEnter({ required: false })).toBe('cancel-focus');
    expect(noteEnter({ review: { document: 'Supplier bill B-12' } })).toBe('cancel-focus');
  });

  it('a final step shows the review and the fixed line above the reason, with the F key on its button', () => {
    void askNote({ title: 'Approve stock take ST-4?', confirmLabel: 'Approve', review: { document: 'Stock take ST-4', party: 'Kannur Main', figures: [{ label: 'Lines', value: '12' }] } });
    const html = renderToStaticMarkup(<NoteBox request={useNoteDialog.getState().request!} close={() => undefined} />);
    for (const text of ['Stock take ST-4', 'Kannur Main', 'Lines', 'Approve']) expect(html).toContain(text);
    expect(html).toContain(FINAL_TALLY_LINE.replace("'", '&#x27;'));
    expect(html).toContain('>F</kbd>');
  });
});
