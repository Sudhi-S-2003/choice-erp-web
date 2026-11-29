// The table pieces carry the visual standard: figures right-aligned and tabular, the header's sort order said to screen
// readers, rows that open by keyboard, one empty row and one loading row across every column, and the two densities.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { fixedTableMin, nextSort, ownTextSize, Table, TableEmpty, TableLoading, TBody, TD, TFoot, TH, THead, TR } from './Table';

const html = (node: React.ReactNode) => renderToStaticMarkup(<>{node}</>);
/** The class attribute of the first element with this tag (`th` does not match `<thead`). React writes `colSpan` as is. */
const classOf = (markup: string, tag: string) => new RegExp(`<${tag}[ >][^>]*?class="([^"]*)"`).exec(markup)?.[1].split(' ') ?? [];

describe('Table', () => {
  it('is a full-width table of body text that passes its own props through', () => {
    const markup = html(<Table aria-label="Orders" className="min-w-[880px]" />);
    expect(markup).toContain('aria-label="Orders"');
    expect(classOf(markup, 'table')).toEqual(expect.arrayContaining(['w-full', 'text-sm', 'min-w-[880px]']));
    expect(markup).toContain('data-density="normal"');
  });

  it('pads cells by its density: normal, or compact for dense sheets', () => {
    const normal = html(
      <Table>
        <TBody>
          <TR>
            <TD>A</TD>
          </TR>
        </TBody>
      </Table>,
    );
    const compact = html(
      <Table density="compact">
        <TBody>
          <TR>
            <TD>A</TD>
          </TR>
        </TBody>
      </Table>,
    );
    expect(classOf(normal, 'td')).toEqual(expect.arrayContaining(['px-3', 'py-2.5', 'first:pl-4', 'last:pr-4']));
    expect(classOf(compact, 'td')).toEqual(expect.arrayContaining(['px-2', 'py-1.5', 'first:pl-3', 'last:pr-3']));
    expect(compact).toContain('data-density="compact"');
  });

  it('leaves a flush cell without padding', () => {
    const markup = html(
      <Table>
        <TBody>
          <TR>
            <TD flush>A</TD>
          </TR>
        </TBody>
      </Table>,
    );
    expect(classOf(markup, 'td').some((c) => /^(px|py|first:pl|last:pr)-/.test(c))).toBe(false);
  });
});

describe('THead and TH', () => {
  it('draws the header band, one row of column headers, with a tint when asked', () => {
    const markup = html(
      <Table>
        <THead tint="order">
          <TH>PO</TH>
          <TH numeric>Total</TH>
        </THead>
      </Table>,
    );
    expect(classOf(markup, 'thead')).toEqual(expect.arrayContaining(['table-head', 'tint-order']));
    expect(markup).toMatch(/<thead[^>]*><tr><th/);
    expect(markup.match(/scope="col"/g)).toHaveLength(2);
  });

  it('right-aligns a numeric header with tabular figures on one line', () => {
    const markup = html(
      <Table>
        <THead>
          <TH numeric>Total</TH>
        </THead>
      </Table>,
    );
    expect(classOf(markup, 'th')).toEqual(expect.arrayContaining(['table-th', 'text-right', 'tabular-nums', 'whitespace-nowrap']));
  });

  it('says the sort order to screen readers and makes the header a button only where the screen sorts', () => {
    const sorted = (sort: 'asc' | 'desc' | 'none', onSort?: () => void) =>
      html(
        <Table>
          <THead>
            <TH sort={sort} onSort={onSort}>
              Supplier
            </TH>
          </THead>
        </Table>,
      );
    expect(sorted('asc', () => undefined)).toContain('aria-sort="ascending"');
    expect(sorted('desc', () => undefined)).toContain('aria-sort="descending"');
    expect(sorted('none', () => undefined)).toContain('aria-sort="none"');
    expect(sorted('asc', () => undefined)).toMatch(/<button type="button"[^>]*>Supplier<svg/);
    // An order shown without a way to change it here: no button
    expect(sorted('asc')).not.toContain('<button');
    // A column nobody sorts by says nothing
    expect(
      html(
        <Table>
          <THead>
            <TH>Supplier</TH>
          </THead>
        </Table>,
      ),
    ).not.toContain('aria-sort');
  });

  it('puts the arrow on the figures side of a numeric label, so the label stays lined up with them', () => {
    const markup = html(
      <Table>
        <THead>
          <TH numeric sort="desc" onSort={() => undefined}>
            Total
          </TH>
        </THead>
      </Table>,
    );
    expect(markup).toMatch(/<button[^>]*><svg[^>]*>.*<\/svg>Total<\/button>/);
  });

  it('cycles the order: ascending first, then descending, then ascending again', () => {
    expect(nextSort('none')).toBe('asc');
    expect(nextSort(undefined)).toBe('asc');
    expect(nextSort('asc')).toBe('desc');
    expect(nextSort('desc')).toBe('asc');
  });
});

describe('TBody, TR and TD', () => {
  const row = (props: React.ComponentProps<typeof TR>) =>
    html(
      <Table>
        <TBody>
          <TR {...props}>
            <TD>A</TD>
          </TR>
        </TBody>
      </Table>,
    );

  it('divides the rows with a hairline', () => {
    expect(classOf(row({}), 'tbody')).toEqual(expect.arrayContaining(['divide-y', 'divide-slate-100']));
  });

  it('tints a row on hover by default, and not when switched off', () => {
    expect(classOf(row({}), 'tr')).toContain('hover:bg-slate-50');
    expect(classOf(row({ hover: false }), 'tr')).not.toContain('hover:bg-slate-50');
  });

  it('marks the selected row (for a pinned first cell too) and greys a muted one', () => {
    const selected = row({ selected: true });
    expect(classOf(selected, 'tr')).toContain('bg-brand-50');
    expect(classOf(selected, 'tr')).not.toContain('hover:bg-slate-50');
    expect(selected).toContain('data-selected="true"');
    expect(classOf(row({ muted: true }), 'tr')).toContain('text-slate-400');
  });

  it('gives a row that opens a record the pointer, the keyboard ring and a Tab stop', () => {
    const opens = row({ onOpen: () => undefined });
    expect(opens).toContain('tabindex="0"');
    expect(classOf(opens, 'tr')).toEqual(expect.arrayContaining(['cursor-pointer', 'focus-visible:outline-brand-500']));
    // Interactive alone (the table handles the keys, as KeyTable does): the pointer, no Tab stop of its own
    const interactive = row({ interactive: true });
    expect(classOf(interactive, 'tr')).toContain('cursor-pointer');
    expect(interactive).not.toContain('tabindex');
  });

  it('passes VirtualList measuring props through to the row', () => {
    const measured = html(
      <Table>
        <TBody>
          <TR data-index={7} ref={() => undefined}>
            <TD>A</TD>
          </TR>
        </TBody>
      </Table>,
    );
    expect(measured).toContain('data-index="7"');
  });

  it('right-aligns figures, tabular and on one line, and keeps a nowrap cell on one line', () => {
    const markup = html(
      <Table>
        <TBody>
          <TR>
            <TD numeric>₹1,24,500.00</TD>
            <TD nowrap>17 Nov 2026</TD>
            <TD align="center">x</TD>
          </TR>
        </TBody>
      </Table>,
    );
    const cells = [...markup.matchAll(/<td class="([^"]*)"/g)].map((m) => m[1].split(' '));
    expect(cells[0]).toEqual(expect.arrayContaining(['text-right', 'tabular-nums', 'whitespace-nowrap']));
    expect(cells[1]).toContain('whitespace-nowrap');
    expect(cells[1]).not.toContain('text-right');
    expect(cells[2]).toContain('text-center');
  });
});

describe('TFoot, TableEmpty and TableLoading', () => {
  it('draws the totals band as one row of cells', () => {
    const markup = html(
      <Table>
        <TFoot>
          <TD>Total</TD>
          <TD numeric>₹10.00</TD>
        </TFoot>
      </Table>,
    );
    expect(classOf(markup, 'tfoot')).toEqual(expect.arrayContaining(['table-foot']));
    expect(markup).toMatch(/<tfoot[^>]*><tr><td/);
  });

  it('shows nothing-to-show as one row across every column, with the shared empty message', () => {
    const markup = html(
      <Table>
        <TBody>
          <TableEmpty colSpan={5} title="No purchase orders yet" description="Raise one from Purchase > New PO." />
        </TBody>
      </Table>,
    );
    expect(markup).toMatch(/colspan="5"/i);
    expect(markup).toContain('role="status"');
    expect(markup).toContain('No purchase orders yet');
    expect(markup).toContain('Raise one from Purchase &gt; New PO.');
    // Your own words instead
    expect(
      html(
        <Table>
          <TBody>
            <TableEmpty colSpan={2}>Nothing matches the search.</TableEmpty>
          </TBody>
        </Table>,
      ),
    ).toContain('Nothing matches the search.');
  });

  it('shows the skeleton rows while loading, across every column, and says so to screen readers', () => {
    const markup = html(
      <Table>
        <TBody>
          <TableLoading colSpan={4} rows={3} />
        </TBody>
      </Table>,
    );
    expect(markup).toContain('aria-busy="true"');
    expect(markup).toMatch(/colspan="4"/i);
    expect(markup).toContain('Loading the list…');
    // Three skeleton rows of four bars
    expect(markup.match(/animate-pulse/g)).toHaveLength(12);
  });
});

describe('column widths', () => {
  it('keeps the columns where they are with a colgroup and a fixed layout when a header cell has a width', () => {
    const markup = html(
      <Table>
        <THead>
          <TH width="12rem">Customer</TH>
          <TH>Owner</TH>
          {['Due', 'Overdue'].map((h) => (
            <TH key={h} numeric width="9rem">
              {h}
            </TH>
          ))}
        </THead>
      </Table>,
    );
    expect(markup).toContain('data-layout="fixed"');
    expect(markup).toContain('<colgroup><col style="width:12rem"/><col/><col style="width:9rem"/><col style="width:9rem"/></colgroup>');
    // The header cell carries its width too
    expect(markup).toMatch(/<th scope="col" class="[^"]*" style="width:12rem">Customer<\/th>/);
  });

  it('takes every width at once from `widths`, and lays out as usual without any', () => {
    const given = html(<Table widths={['10rem', undefined]} />);
    expect(given).toContain('<colgroup><col style="width:10rem"/><col/></colgroup>');
    const none = html(
      <Table>
        <THead>
          <TH>Customer</TH>
        </THead>
      </Table>,
    );
    expect(none).not.toContain('colgroup');
    expect(none).not.toContain('data-layout');
  });

  it('lets a header over several columns share their widths', () => {
    const markup = html(
      <Table>
        <THead>
          <TH colSpan={2} width="20rem">
            Name
          </TH>
          <TH width="8rem">Due</TH>
        </THead>
      </Table>,
    );
    expect(markup).toContain('<colgroup><col/><col/><col style="width:8rem"/></colgroup>');
  });
});

describe('text size', () => {
  it('replaces the body size with one set in className, and keeps it for colours and child selectors', () => {
    expect(renderToStaticMarkup(<Table className="text-xs" />)).toContain('class="w-full text-xs"');
    expect(renderToStaticMarkup(<Table className="min-w-[420px] text-xs tabular-nums" />)).not.toContain('text-sm');
    expect(renderToStaticMarkup(<Table className="text-slate-600" />)).toContain('class="w-full text-sm text-slate-600"');
    expect(ownTextSize('sm:text-base')).toBe(true);
    expect(ownTextSize('!text-xs')).toBe(true);
    expect(ownTextSize('[&_td]:text-xs')).toBe(false);
    expect(ownTextSize(undefined)).toBe(false);
  });
});

describe('joined rows', () => {
  it('drops the hairline above a row that belongs to the one before it', () => {
    const markup = renderToStaticMarkup(
      <table>
        <TBody>
          <TR joined hover={false} />
        </TBody>
      </table>,
    );
    expect(markup).toContain('!border-t-0');
  });
});

describe('a fixed-layout table works out its own minimum width (27 Nov 2026: long names painted over the next column)', () => {
  it('adds the fixed columns and 12rem for each column without a width', () => {
    expect(fixedTableMin(['10rem', undefined, '8rem'], '12rem')).toBe('calc(10rem + 8rem + 12rem)');
  });

  it('never goes under the min-w the screen gives', () => {
    expect(fixedTableMin(['10rem', undefined], '12rem', 'min-w-[940px]')).toBe('max(940px, calc(10rem + 12rem))');
  });

  it('puts the minimum on the table, and keeps a larger one passed in style', () => {
    const html = renderToStaticMarkup(
      <Table style={{ minWidth: '70rem' }}>
        <THead>
          <TH>Item</TH>
          <TH width="10rem">Batch</TH>
        </THead>
      </Table>,
    );
    expect(html).toContain('min-width:max(70rem, calc(10rem + 12rem))');
  });
});
