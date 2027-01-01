// The page bar: the rows-per-page field is the shared Select named by the "Rows" label beside it, the compact and full
// layouts are both there (the container query picks one), and the page keys are left to a field, a dropdown included.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { FIELD_KEYS, Pagination, typingIn } from './Pagination';

const realError = console.error;
const quiet = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
  if (!String(args[0]).includes('useLayoutEffect does nothing on the server')) realError(...args);
});
afterAll(() => quiet.mockRestore());

const noop = () => undefined;

describe('Pagination', () => {
  it('names the rows-per-page dropdown with the Rows label beside it, never a native select with a mouse', () => {
    const html = renderToStaticMarkup(<Pagination page={2} pageSize={25} total={1240} onPageChange={noop} onPageSizeChange={noop} noun="orders" />);
    const labelFor = html.match(/<label for="([^"]+)">Rows<\/label>/)?.[1];
    expect(labelFor).toBeTruthy();
    expect(html).toMatch(new RegExp(`<button id="${labelFor!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*role="combobox"`));
    expect(html).not.toContain('<select');
    // The label sits beside the field, not round it
    expect(html).not.toMatch(/<label[^>]*>Rows<(?!\/label)/);
    // The chosen size reads on the closed field
    expect(html).toMatch(/role="combobox"[^>]*>.*?>25<\/span>/);
  });

  it('keeps both layouts: the compact one and the full one with the count', () => {
    const html = renderToStaticMarkup(<Pagination page={2} pageSize={25} total={1240} onPageChange={noop} noun="orders" />);
    expect(html).toContain('pager-compact');
    expect(html).toContain('pager-full');
    expect(html).toMatch(/Page <b class="text-slate-900">2<\/b> of 50/);
    expect(html).toMatch(/Showing <b class="text-slate-900">26–50<\/b> of <b class="text-slate-900">1,240<\/b> orders/);
    // No size change offered: no Rows field
    expect(html).not.toContain('Rows');
  });

  it('sits under the list, or inside its card under a line', () => {
    const bar = (inCard?: boolean) => renderToStaticMarkup(<Pagination page={1} pageSize={25} total={31} onPageChange={noop} inCard={inCard} />).match(/<nav[^>]*class="([^"]+)"/)![1].split(' ');
    expect(bar()).not.toContain('border-t');
    expect(bar(true)).toEqual(expect.arrayContaining(['border-t', 'px-4']));
  });

  it('says "of 200+" for a cursor list and draws nothing for an empty one', () => {
    expect(renderToStaticMarkup(<Pagination page={1} pageSize={100} total={200} more onPageChange={noop} noun="vouchers" />)).toContain('200+');
    expect(renderToStaticMarkup(<Pagination page={1} pageSize={25} total={0} onPageChange={noop} />)).toBe('');
  });
});

describe('page keys and fields', () => {
  /** A stand-in element: `closest` answers for the selector the guard asks with. */
  const el = (inField: boolean, editable = false) => ({ isContentEditable: editable, closest: (sel: string) => (inField && sel === FIELD_KEYS ? {} : null) });

  it('counts the app’s dropdowns (open or closed) as fields, as the native select was', () => {
    expect(FIELD_KEYS).toContain('select');
    expect(FIELD_KEYS).toContain('[role="combobox"]');
    expect(FIELD_KEYS).toContain('[role="listbox"]');
  });

  it('leaves the keys to a field and turns the page elsewhere', () => {
    expect(typingIn(el(true) as unknown as EventTarget)).toBe(true);
    expect(typingIn(el(false, true) as unknown as EventTarget)).toBe(true);
    expect(typingIn(el(false) as unknown as EventTarget)).toBe(false);
    expect(typingIn(null)).toBe(false);
    expect(typingIn({} as EventTarget)).toBe(false); // the window or the document: no closest()
  });
});
