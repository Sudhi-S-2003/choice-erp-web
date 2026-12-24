// 0.3.0 part E: Tally sync → Names → Not in Tally yet: what each row says and offers, and the empty states. Also the pairing's id
// check, and a job's number that wraps with its order whole (23 Dec 2026: it ran over the date beside it).
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { ApiMissingLedger } from '../../../api/tallyAdmin';
import { MissingLedgerRows } from './MissingLedgers';
import { JobDocNo } from './parts';
import { TALLY_COMPANY_ID } from './SetupPanel';

vi.mock('../../../hooks/useTallyActions', () => ({ useTallyActions: () => ({}) }));
vi.mock('../../../hooks/useApi', async (real) => ({ ...(await real<object>()), useAction: () => ({ isPending: false, error: null, mutate: () => {} }) }));

const row = (r: Partial<ApiMissingLedger> = {}): ApiMissingLedger => ({ kind: 'CUSTOMER', id: 'c1', name: 'Hotel Blue', code: 'C-1', ledger: 'Hotel Blue', madeBefore: false, nowInTally: null, ...r });
const draw = (rows: ApiMissingLedger[], more: { read?: boolean; more?: boolean } = {}) => renderToStaticMarkup(<MissingLedgerRows kind="CUSTOMER" rows={rows} read more={false} {...more} />);

describe('the ledgers Tally lacks', () => {
  it('offers another name or a new ledger', () => {
    const html = draw([row()]);
    expect(html).toContain('It has another name');
    expect(html).toContain('Make it');
  });

  it('never offers to make again a ledger the ERP sent before, and shows the name it has now', () => {
    const gone = draw([row({ madeBefore: true })]);
    expect(gone).toContain('gone from Tally');
    expect(gone).not.toContain('Make it');
    expect(draw([row({ madeBefore: true, nowInTally: 'HOTEL BLUE TVM' })])).toContain('HOTEL BLUE TVM');
  });

  it('says why it is empty: not read yet, none on this page, or none at all', () => {
    expect(draw([], { read: false })).toContain('has not been read yet');
    expect(draw([], { more: true })).toContain('None on this page.');
    expect(draw([])).toContain('Tally has a ledger for every customer.');
  });
});

describe('the pairing and the jobs', () => {
  it('knows an id of Tally’s from a company’s name', () => {
    expect(TALLY_COMPANY_ID.test('fdf6aa3e-1111-2222-3333-0d4092966cd1')).toBe(true);
    for (const wrong of ['CHOICE TRADE LINKS', 'fdf6aa3e', 'fdf6aa3e-1111-2222-3333-0d4092966cd1-00000001']) expect(TALLY_COMPANY_ID.test(wrong)).toBe(false);
  });

  it('shows a job’s number and its order as two whole parts, so the order can go on the next line', () => {
    const html = renderToStaticMarkup(<JobDocNo docNo="CW-10171/26-27 (ORD-2026-0002)" />);
    expect(html).toMatch(/>CW-10171\/26-27<\/span>.*>\(ORD-2026-0002\)<\/span>/);
    expect(html).not.toContain('whitespace-nowrap');
    expect(renderToStaticMarkup(<JobDocNo docNo="CTL/CN-281/26-27" />)).toContain('CTL/CN-281/26-27');
  });
});
