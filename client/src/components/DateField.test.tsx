// The date field: the calendar grid's keys (a day, a week, a month, a year, the week's ends, never past min and max), the
// typing box's keys, and what it draws: 22 Nov 2026 on screen, YYYY-MM-DD in the form, a native date input under a finger.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { calendarKey, DateField, fieldKey, TouchDateField, unreadable } from './DateField';

// The server renderer warns that layout effects (placing the calendar) do not run there: expected, and only noise here
const realError = console.error;
const quiet = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
  if (!String(args[0]).includes('useLayoutEffect does nothing on the server')) realError(...args);
});
afterAll(() => quiet.mockRestore());

const FRI = '2026-11-20';
const key = (k: string, more: Partial<Record<'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey', boolean>> = {}) => ({ key: k, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...more });
const noop = () => undefined;

describe('calendar keys', () => {
  it('moves a day with Left and Right, a week with Up and Down', () => {
    expect(calendarKey(FRI, 'ArrowLeft', false)).toEqual({ focus: '2026-11-19' });
    expect(calendarKey(FRI, 'ArrowRight', false)).toEqual({ focus: '2026-11-21' });
    expect(calendarKey(FRI, 'ArrowUp', false)).toEqual({ focus: '2026-11-13' });
    expect(calendarKey(FRI, 'ArrowDown', false)).toEqual({ focus: '2026-11-27' });
    expect(calendarKey('2026-12-31', 'ArrowRight', false)).toEqual({ focus: '2027-01-01' });
    expect(calendarKey('2026-03-01', 'ArrowLeft', false)).toEqual({ focus: '2026-02-28' });
  });

  it('moves a month with PageUp and PageDown, a year with Shift, kept inside the month', () => {
    expect(calendarKey(FRI, 'PageUp', false)).toEqual({ focus: '2026-10-20' });
    expect(calendarKey(FRI, 'PageDown', false)).toEqual({ focus: '2026-12-20' });
    expect(calendarKey(FRI, 'PageUp', true)).toEqual({ focus: '2025-11-20' });
    expect(calendarKey(FRI, 'PageDown', true)).toEqual({ focus: '2027-11-20' });
    expect(calendarKey('2026-01-31', 'PageDown', false)).toEqual({ focus: '2026-02-28' });
    expect(calendarKey('2028-02-29', 'PageDown', true)).toEqual({ focus: '2029-02-28' });
  });

  it('goes to the week’s Monday and Sunday with Home and End', () => {
    expect(calendarKey(FRI, 'Home', false)).toEqual({ focus: '2026-11-16' });
    expect(calendarKey(FRI, 'End', false)).toEqual({ focus: '2026-11-22' });
    expect(calendarKey('2026-12-02', 'Home', false)).toEqual({ focus: '2026-11-30' });
  });

  it('chooses with Enter or Space', () => {
    expect(calendarKey(FRI, 'Enter', false)).toEqual({ pick: FRI });
    expect(calendarKey(FRI, ' ', false)).toEqual({ pick: FRI });
  });

  it('stops at min and max, and never chooses a day outside them', () => {
    expect(calendarKey(FRI, 'ArrowUp', false, '2026-11-18')).toEqual({ focus: '2026-11-18' });
    expect(calendarKey(FRI, 'PageDown', false, undefined, '2026-11-25')).toEqual({ focus: '2026-11-25' });
    expect(calendarKey(FRI, 'PageUp', true, '2026-01-01', '2026-12-31')).toEqual({ focus: '2026-01-01' });
    expect(calendarKey('2026-11-10', 'Enter', false, '2026-11-18')).toEqual({ focus: '2026-11-10' });
  });

  it('leaves other keys alone (Tab moves on, Esc is the calendar’s own)', () => {
    expect(calendarKey(FRI, 'Tab', false)).toBeNull();
    expect(calendarKey(FRI, 'Escape', false)).toBeNull();
    expect(calendarKey(FRI, 'a', false)).toBeNull();
  });
});

describe('typing box keys', () => {
  it('opens the calendar with Alt+Down (F4 is Contra and submit elsewhere)', () => {
    expect(fieldKey(key('ArrowDown', { altKey: true }))).toBe('open');
    expect(fieldKey(key('F4'))).toBeNull();
  });

  it('accepts on Enter, puts back on Esc, and moves a day with Up and Down', () => {
    expect(fieldKey(key('Enter'))).toBe('commit');
    expect(fieldKey(key('Enter', { ctrlKey: true }))).toBe('commit');
    expect(fieldKey(key('Escape'))).toBe('revert');
    expect(fieldKey(key('ArrowUp'))).toBe('nextDay');
    expect(fieldKey(key('ArrowDown'))).toBe('previousDay');
  });

  it('leaves text selection and typing to the box', () => {
    expect(fieldKey(key('ArrowUp', { shiftKey: true }))).toBeNull();
    expect(fieldKey(key('ArrowUp', { altKey: true }))).toBeNull();
    expect(fieldKey(key('ArrowLeft'))).toBeNull();
    expect(fieldKey(key('2'))).toBeNull();
  });

  it('says what to type when the text is not a date', () => {
    expect(unreadable('32/13')).toBe('Could not read “32/13”. Type a date like 22 Nov 2026.');
  });
});

describe('the field with a mouse', () => {
  it('reads 22 Nov 2026 and sends YYYY-MM-DD with the form', () => {
    const html = renderToStaticMarkup(<DateField id="due" name="due" value="2026-11-22" onChange={noop} />);
    expect(html).toContain('value="22 Nov 2026"');
    expect(html).toContain('<input type="hidden" name="due" value="2026-11-22"/>');
    expect(html).toContain('id="due"');
  });

  it('is a date-picker combobox with its calendar closed, and says how to open it', () => {
    const html = renderToStaticMarkup(<DateField value="" onChange={noop} ariaLabel="Wanted by" />);
    expect(html).toContain('role="combobox"');
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-label="Wanted by"');
    expect(html).toContain('placeholder="dd mmm yyyy"');
    expect(html).toContain('press Alt+Down for a calendar');
    expect(html).toContain('aria-label="Choose a date from the calendar"');
    expect(html).toContain('role="dialog"');
    expect(html).not.toContain('role="grid"'); // drawn only while open
  });

  it('marks a day outside min and max as invalid, as a native field would', () => {
    expect(renderToStaticMarkup(<DateField value="2026-11-01" min="2026-11-10" onChange={noop} />)).toContain('aria-invalid="true"');
    expect(renderToStaticMarkup(<DateField value="2026-11-12" min="2026-11-10" onChange={noop} />)).not.toContain('aria-invalid');
  });

  it('takes required, disabled, the large size, the box classes and the clear button', () => {
    const html = renderToStaticMarkup(<DateField value="2026-11-22" onChange={noop} required large clearable className="w-40" />);
    expect(html).toContain('required=""');
    expect(html).toMatch(/class="input-lg [^"]*w-40/);
    expect(html).toContain('aria-label="Clear the date"');
    const off = renderToStaticMarkup(<DateField value="2026-11-22" onChange={noop} disabled clearable />);
    expect(off).toContain('disabled=""');
    expect(off).not.toContain('Clear the date');
  });

  it('shows a value it cannot read as empty, never as garbage', () => {
    expect(renderToStaticMarkup(<DateField value="2026-11-22T10:00:00Z" onChange={noop} />)).toContain('value=""');
  });
});

describe('the field under a finger', () => {
  it('keeps a native date input over the field, which still reads 22 Nov 2026', () => {
    const html = renderToStaticMarkup(<TouchDateField id="cheque" name="chequeDate" value="2026-11-22" min="2026-11-01" onChange={noop} large />);
    expect(html).toContain('type="date"');
    expect(html).toContain('id="cheque"');
    expect(html).toContain('name="chequeDate"');
    expect(html).toContain('value="2026-11-22"');
    expect(html).toContain('min="2026-11-01"');
    expect(html).toContain('opacity-0');
    expect(html).toMatch(/<span aria-hidden="true"[^>]*>22 Nov 2026<\/span>/);
    expect(html).toContain('input-lg');
  });

  it('shows the placeholder while empty and drops a bound that is not a day', () => {
    const html = renderToStaticMarkup(<TouchDateField value="" max="" onChange={noop} />);
    expect(html).toContain('dd mmm yyyy');
    expect(html).not.toContain('max=');
  });
});
