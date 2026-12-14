// 0.2.0 piece 13a: the note on a document about where it stands with Tally (the request with who, when and why, and its
// Withdraw; a refusal; the cancel Tally confirmed), and the statutory document's Tally side. Rendered on the server.
import type { ReactElement } from 'react';
import { renderToStaticMarkup as render } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TallyAlterNoteView, TallyRequestNoteView } from './TallyRequestNote';

const noop = () => undefined;
/** The markup without React's text separators (<!-- -->), so a sentence reads whole. */
const renderToStaticMarkup = (el: ReactElement) => render(el).replace(/<!-- -->/g, '');

describe('TallyRequestNoteView', () => {
  it('a cancel waiting for Tally: the headline, who and when, why, that nothing changes yet, and Withdraw', () => {
    const html = renderToStaticMarkup(
      <TallyRequestNoteView doc={{ tallyRequest: 'CANCEL', tallyRequestedAt: '2026-12-04T05:30:00.000Z', tallyRequestReason: 'Paid twice' }} noun="receipt" who="Asha" onWithdraw={noop} />,
    );
    expect(html).toContain('role="status"');
    expect(html).toContain('data-tally-state="requested"');
    expect(html).toContain('Cancel requested: waits for Tally');
    expect(html).toMatch(/Asked by Asha on 04 Dec/);
    expect(html).toContain('Why: Paid twice');
    expect(html).toContain('Nothing changes in the ERP until Tally confirms the cancel; the receipt stands as it is meanwhile.');
    expect(html).toContain('Withdraw request');
  });

  it('no Withdraw when the screen gives none (no permission, or already handed to Tally)', () => {
    const html = renderToStaticMarkup(<TallyRequestNoteView doc={{ tallyRequest: 'ALTER' }} noun="credit note" />);
    expect(html).toContain('Change requested: waits for Tally');
    expect(html).toContain('confirms the change');
    expect(html).not.toContain('Withdraw request');
  });

  it("Tally's refusal: its reason, the document stays as it was; the final line when the cancel had reached Tally", () => {
    const html = renderToStaticMarkup(<TallyRequestNoteView doc={{ tallyRefusal: 'Voucher is locked' }} noun="voucher" onWithdraw={noop} />);
    expect(html).toContain('data-tally-state="refused"');
    expect(html).toContain('Tally refused: Voucher is locked');
    expect(html).toContain('The voucher stays as it was.');
    expect(html).not.toContain('Withdraw request');
    const final = renderToStaticMarkup(<TallyRequestNoteView doc={{ tallyRefusal: 'Locked', tallyCancelFinal: true }} noun="bill" />);
    expect(final).toContain('the accountant corrects it in Tally');
  });

  it('cancelled in Tally', () => {
    const html = renderToStaticMarkup(<TallyRequestNoteView doc={{ tallyCancelFinal: true }} undone noun="payment" />);
    expect(html).toContain('Cancelled in Tally');
    expect(html).toContain('the payment keeps its number');
  });

  it('nothing at all when there is nothing to say', () => {
    expect(renderToStaticMarkup(<TallyRequestNoteView doc={{}} noun="receipt" />)).toBe('');
    expect(renderToStaticMarkup(<TallyRequestNoteView doc={{}} noun="receipt" compact />)).toBe('');
  });

  it('the compact row note says the same', () => {
    const html = renderToStaticMarkup(<TallyRequestNoteView doc={{ tallyRequest: 'CANCEL', tallyRequestReason: 'Wrong' }} noun="voucher" who="Asha" compact onWithdraw={noop} />);
    expect(html).toContain('Cancel requested: waits for Tally');
    expect(html).toContain('By Asha');
    expect(html).toContain('Why: Wrong');
    expect(html).toContain('Withdraw request');
  });
});

describe('TallyAlterNoteView', () => {
  it('the sale in Tally waits, changed, or refused', () => {
    expect(renderToStaticMarkup(<TallyAlterNoteView doc={{ tallyAlter: 'REQUESTED' }} />)).toContain('Change requested: waits for Tally');
    expect(renderToStaticMarkup(<TallyAlterNoteView doc={{ tallyAlter: 'DONE' }} />)).toContain('Changed in Tally');
    const refused = renderToStaticMarkup(<TallyAlterNoteView doc={{ tallyAlter: 'REFUSED', tallyAlterReason: 'Period locked' }} />);
    expect(refused).toContain('Tally refused: Period locked');
    expect(refused).toContain('data-tally-alter="REFUSED"');
    expect(renderToStaticMarkup(<TallyAlterNoteView doc={{}} />)).toBe('');
  });
});
