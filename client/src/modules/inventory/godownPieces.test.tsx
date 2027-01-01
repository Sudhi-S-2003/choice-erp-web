// The Godown pages' shared pieces: the row of tabs, the page bar that stays away when there is nothing to turn, the words of the
// expiry filter, and a table that becomes cards on a phone.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { Table, TBody, TD, TFoot, TH, THead, TR } from '../../components/Table';
import { ListTabs, PageBar } from './GodownPage';
import { stageHelp } from './Alerts';

describe('ListTabs', () => {
  const html = renderToStaticMarkup(<ListTabs label="Orders shown" value="picked" onChange={vi.fn()} tabs={[{ value: '', label: 'To pick', count: '23' }, { value: 'picked', label: 'Picked' }]} help="Waiting for release." />);
  it('marks the open tab, shows a count where there is one, and says what the tab lists', () => {
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-pressed="true"[^>]*><span[^>]*>Picked/);
    expect(html).toContain('>23<');
    expect(html).toContain('Waiting for release.');
  });
});

describe('PageBar', () => {
  const bar = (p: { page: number; total: number; more: boolean }) => renderToStaticMarkup(<PageBar {...p} pageSize={25} onPageChange={vi.fn()} noun="orders" />);
  it('is not drawn on one short page, and is on a list with more or on a later page', () => {
    expect(bar({ page: 1, total: 4, more: false })).toBe('');
    expect(bar({ page: 1, total: 40, more: true })).toContain('Next');
    expect(bar({ page: 2, total: 27, more: false })).toContain('Prev');
  });
});

describe('the expiry filter', () => {
  it('says something different for each choice, with the business\'s own number of days', () => {
    const words = ([null, 'NEAR_EXPIRY', 'LAST_DAY', 'EXPIRED'] as Parameters<typeof stageHelp>[0][]).map((s) => String(stageHelp(s, 30)));
    expect(new Set(words).size).toBe(4);
    expect(words[0]).toContain('30');
  });
});

describe('a table on a phone', () => {
  const wide = (columns: string[], phone?: 'table') =>
    renderToStaticMarkup(
      <Table phone={phone}>
        <THead>{columns.map((c) => <TH key={c}>{c}</TH>)}</THead>
        <TBody>
          <TR>{columns.map((c) => <TD key={c}>1</TD>)}</TR>
        </TBody>
        <TFoot>
          <TD colSpan={2}>Total</TD>
          {columns.slice(2).map((c) => <TD key={c}>9</TD>)}
        </TFoot>
      </Table>,
    );
  const COLUMNS = ['Item', 'Batch', 'Free', 'Held', 'Damaged', 'Total'];
  it('is cards with each column\'s name on its line, unless it asks to stay a table', () => {
    expect(wide(COLUMNS)).toContain('data-stack');
    expect(wide(COLUMNS)).toContain('--h3:&quot;Free&quot;');
    expect(wide(COLUMNS, 'table')).not.toContain('data-stack');
  });
  it('keeps the columns\' own names in the totals after a cell over two columns', () => {
    const foot = wide(COLUMNS).split('<tfoot')[1];
    expect(foot).toContain('--h1:none');
    expect(foot).toContain('--h2:&quot;Free&quot;');
  });
});
