import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { isPdf, sha256Of, type CheckAnswer } from '../../api/documentCheck';
import { answerWords, Slip } from './DocumentCheckPage';

const answer = (result: CheckAnswer['result'], over: object = {}): CheckAnswer => ({
  result,
  at: result === 'GENUINE' ? null : '2026-12-24T05:30:00.000Z',
  document: { company: 'Example Trade Links', title: 'Tax invoice', number: 'EX-101', date: '2026-12-23', total: 124500, issuedAt: '2026-12-23T04:45:00.000Z', ...over },
});
const slip = (a: CheckAnswer) => renderToStaticMarkup(<Slip answer={a} by="code" onAgain={() => undefined} />);

describe('the public document check', () => {
  it('works out the fingerprint of a file as every tool does, and knows a PDF by its bytes', async () => {
    expect(await sha256Of(new Blob(['abc']))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(await isPdf(new Blob(['%PDF-1.7 ...']))).toBe(true);
    expect(await isPdf(new Blob(['PK a zip named bill.pdf']))).toBe(false);
  });

  it('says what each answer means, and never more than is known', () => {
    expect(answerWords(answer('GENUINE'), 'file')).toBe('This is the original file from Example Trade Links.');
    expect(answerWords(answer('CANCELLED'), 'code')).toBe('We issued this, but it is cancelled.');
    expect(answerWords(answer('REPLACED'), 'file')).toBe('We issued this, but there is a newer one.');
    const none: CheckAnswer = { result: 'NOT_FOUND', at: null, document: null };
    expect(answerWords(none, 'file')).toContain('not our original file');
    expect(answerWords(none, 'code')).toContain('We did not issue');
  });

  it('shows the slip in Indian dates and amounts, with the mark in words; no total line without a total', () => {
    const html = slip(answer('CANCELLED'));
    for (const text of ['EX-101', '23 Dec 2026', '₹1,24,500.00', 'Cancelled', 'Compare this with your copy']) expect(html).toContain(text);
    expect(slip(answer('GENUINE', { total: null }))).not.toContain('Total');
  });
});
