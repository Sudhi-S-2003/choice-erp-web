// The date range field: its words (1 Nov – 26 Nov 2026), the quick ranges on a business day (cut to min and max), the
// two clicks that make a range, the months on screen, typed days, and what it draws with a mouse and under a finger.
import { renderToStaticMarkup } from 'react-dom/server';
import { businessToday, formatDay, monthGrid } from '../lib/time';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  checkTyped,
  createShadeStore,
  DayCell,
  dayLook,
  DATE_PRESET,
  DATE_PRESETS,
  DateRangeField,
  EMPTY_RANGE,
  formatRange,
  isRangeSet,
  matchingPreset,
  pickDay,
  presetRange,
  RangeEditor,
  RangeMonth,
  RANGE_SIZES,
  rangeLayout,
  rangeAt,
  rangeLength,
  TouchRangeField,
  viewFor,
  type ShadeStore,
} from './DateRangeField';

const realError = console.error;
const quiet = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
  if (!String(args[0]).includes('useLayoutEffect does nothing on the server')) realError(...args);
});
afterAll(() => quiet.mockRestore());

const THU = '2026-11-26';
const noop = () => undefined;
const r = (from: string, to: string) => ({ from, to });

describe('the range in words', () => {
  it('names the year once when both days share it, both years when they do not', () => {
    expect(formatRange(r('2026-11-01', THU))).toBe('1 Nov – 26 Nov 2026');
    expect(formatRange(r('2025-12-15', '2026-01-10'))).toBe('15 Dec 2025 – 10 Jan 2026');
    expect(formatRange(r('2026-11-01', THU), 'text')).toBe('1 Nov to 26 Nov 2026');
  });

  it('says one day once, and an open end as from or up to', () => {
    expect(formatRange(r(THU, THU))).toBe('26 Nov 2026');
    expect(formatRange(r('2026-11-01', ''))).toBe('From 1 Nov 2026');
    expect(formatRange(r('', THU))).toBe('Up to 26 Nov 2026');
    expect(formatRange(r('2026-11-01', ''), 'text')).toBe('from 1 Nov 2026');
    expect(formatRange(r('', THU), 'text')).toBe('up to 26 Nov 2026');
  });

  it('is empty for no range, and ignores what is not a day', () => {
    expect(formatRange(EMPTY_RANGE)).toBe('');
    expect(formatRange(r('2026-11-26T10:00:00Z', 'soon'))).toBe('');
    expect(isRangeSet(EMPTY_RANGE)).toBe(false);
    expect(isRangeSet(r('', THU))).toBe(true);
  });

  it('counts the days, both ends included', () => {
    expect(rangeLength(r('2026-11-01', THU))).toBe('26 days');
    expect(rangeLength(r(THU, THU))).toBe('1 day');
    expect(rangeLength(r(THU, ''))).toBe('');
  });
});

describe('quick ranges', () => {
  const on = (id: keyof typeof DATE_PRESET, today = THU) => presetRange(DATE_PRESET[id], today);

  it('looks back from the business day', () => {
    expect(on('today')).toEqual(r(THU, THU));
    expect(on('yesterday')).toEqual(r('2026-11-25', '2026-11-25'));
    expect(on('thisWeek')).toEqual(r('2026-11-23', THU)); // Monday to today
    expect(on('last7')).toEqual(r('2026-11-20', THU));
    expect(on('thisMonth')).toEqual(r('2026-11-01', THU));
    expect(on('lastMonth')).toEqual(r('2026-10-01', '2026-10-31'));
    expect(on('lastMonth', '2026-03-31')).toEqual(r('2026-02-01', '2026-02-28'));
    expect(on('lastMonth', '2027-01-15')).toEqual(r('2026-12-01', '2026-12-31'));
  });

  it('starts the financial year on 1 April', () => {
    expect(on('thisFinancialYear')).toEqual(r('2026-04-01', THU));
    expect(on('thisFinancialYear', '2027-02-10')).toEqual(r('2026-04-01', '2027-02-10'));
    expect(on('thisFinancialYear', '2026-04-01')).toEqual(r('2026-04-01', '2026-04-01'));
    expect(on('lastFinancialYear')).toEqual(r('2025-04-01', '2026-03-31'));
  });

  it('looks ahead for due dates and deliveries', () => {
    expect(on('tomorrow')).toEqual(r('2026-11-27', '2026-11-27'));
    expect(on('next7')).toEqual(r(THU, '2026-12-02'));
    expect(on('wholeMonth')).toEqual(r('2026-11-01', '2026-11-30'));
    expect(on('nextMonth')).toEqual(r('2026-12-01', '2026-12-31'));
    expect(on('beforeToday')).toEqual(r('', '2026-11-25'));
    expect(DATE_PRESETS.ahead.map((p) => p.label)).toContain('Next 7 days');
  });

  it('offers the brief’s list by default, in order', () => {
    expect(DATE_PRESETS.default.map((p) => p.label)).toEqual(['Today', 'Yesterday', 'This week', 'Last 7 days', 'This month', 'Last month', 'This financial year']);
  });

  it('is cut to min and max, and off when nothing of it is left', () => {
    expect(presetRange(DATE_PRESET.thisMonth, THU, '2026-11-10')).toEqual(r('2026-11-10', THU));
    expect(presetRange(DATE_PRESET.next7, THU, undefined, '2026-11-28')).toEqual(r(THU, '2026-11-28'));
    expect(presetRange(DATE_PRESET.lastMonth, THU, '2026-11-01')).toBeNull();
    expect(presetRange(DATE_PRESET.tomorrow, THU, undefined, THU)).toBeNull();
  });

  it('marks the quick range the value is, else none (Custom)', () => {
    expect(matchingPreset(DATE_PRESETS.default, r('2026-11-01', THU), THU)).toBe('thisMonth');
    expect(matchingPreset(DATE_PRESETS.default, r('2026-11-02', THU), THU)).toBeNull();
    expect(matchingPreset(DATE_PRESETS.default, EMPTY_RANGE, THU)).toBeNull();
  });
});

describe('choosing in the calendar', () => {
  it('takes the first click as the first day and the second as the last, in either order', () => {
    expect(pickDay(null, '2026-11-10')).toEqual({ anchor: '2026-11-10' });
    expect(pickDay('2026-11-10', '2026-11-20')).toEqual({ range: r('2026-11-10', '2026-11-20') });
    expect(pickDay('2026-11-20', '2026-11-10')).toEqual({ range: r('2026-11-10', '2026-11-20') });
    expect(pickDay('2026-11-20', '2026-11-20')).toEqual({ range: r('2026-11-20', '2026-11-20') });
  });

  it('places each day in the range', () => {
    expect(rangeAt('2026-11-10', '2026-11-10', '2026-11-20')).toBe('start');
    expect(rangeAt('2026-11-15', '2026-11-10', '2026-11-20')).toBe('inside');
    expect(rangeAt('2026-11-20', '2026-11-10', '2026-11-20')).toBe('end');
    expect(rangeAt('2026-11-21', '2026-11-10', '2026-11-20')).toBeNull();
    expect(rangeAt('2026-11-10', '2026-11-10', '2026-11-10')).toBe('single');
    expect(rangeAt('2026-11-10', '2026-11-10', '')).toBe('single');
    expect(rangeAt('2026-11-11', '2026-11-10', '')).toBeNull();
  });

  it('moves the months shown only as far as the focused day needs', () => {
    expect(viewFor('2026-10-01', '2026-11-26', 2)).toBe('2026-10-01');
    expect(viewFor('2026-10-01', '2026-12-01', 2)).toBe('2026-11-01');
    expect(viewFor('2026-10-01', '2026-09-30', 2)).toBe('2026-09-01');
    expect(viewFor('2026-11-01', '2026-12-05', 1)).toBe('2026-12-01');
  });
});

describe('typed days', () => {
  it('reads what DateField reads', () => {
    expect(checkTyped('1/11', 'from', '', THU)).toEqual({ day: '2026-11-01' });
    expect(checkTyped('t', 'to', '', THU)).toEqual({ day: THU });
    expect(checkTyped('  ', 'to', THU, THU)).toEqual({ day: '' });
  });

  it('says why a day is not taken', () => {
    expect(checkTyped('32/13', 'from', '', THU)).toEqual({ message: 'Could not read “32/13”. Type a date like 22 Nov 2026.' });
    expect(checkTyped('1/12', 'to', '', THU, undefined, THU)).toEqual({ message: 'Choose 26 Nov 2026 or earlier.' });
    expect(checkTyped('27/11', 'from', THU, THU)).toEqual({ message: 'The first day must be on or before 26 Nov 2026.' });
    expect(checkTyped('1/11', 'to', '2026-11-05', THU)).toEqual({ message: 'The last day must be on or after 05 Nov 2026.' });
  });
});

describe('the field with a mouse', () => {
  it('reads the range, and names it with what it holds', () => {
    const html = renderToStaticMarkup(<DateRangeField label="Bill date" value={r('2026-11-01', THU)} onChange={noop} />);
    expect(html).toContain('1 Nov – 26 Nov 2026');
    expect(html).toContain('aria-label="Bill date, 1 Nov to 26 Nov 2026"');
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-label="Clear bill date"');
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-label="Bill date: choose a range"');
    expect(html).not.toContain('role="grid"'); // drawn only while open
  });

  it('shows the placeholder while empty, with no clear button', () => {
    const html = renderToStaticMarkup(<DateRangeField label="Due date" value={EMPTY_RANGE} onChange={noop} id="due" />);
    expect(html).toContain('Any due date');
    expect(html).toContain('id="due"');
    expect(html).toContain('aria-label="Due date, any date"');
    expect(html).not.toContain('Clear due date');
  });

  it('takes the box classes, the large size and disabled', () => {
    const html = renderToStaticMarkup(<DateRangeField value={r(THU, THU)} onChange={noop} large disabled className="w-60" />);
    expect(html).toMatch(/class="input-lg [^"]*w-60/);
    expect(html).toContain('disabled=""');
    expect(html).not.toContain('Clear dates');
  });
});

describe('under a finger', () => {
  it('is the same face, opening a sheet', () => {
    const html = renderToStaticMarkup(<TouchRangeField label="Valid until" value={r('', THU)} onChange={noop} />);
    expect(html).toContain('Up to 26 Nov 2026');
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).not.toContain('<dialog'); // the sheet is drawn only while open
  });

  it('lists the quick ranges as large buttons, the matching one pressed, and two date fields bound by each other', () => {
    const month = presetRange(DATE_PRESET.thisMonth, businessToday())!;
    const html = renderToStaticMarkup(<RangeEditor idBase="d" value={month} presets={DATE_PRESETS.default} onChange={noop} />);
    expect(html).toContain('aria-label="Quick ranges"');
    expect(html).toMatch(/aria-pressed="true"[^>]*>(This month|Today)</); // Today on the 1st, which comes first
    expect(html).toContain('min-h-[44px]');
    expect(html).toContain('id="d-from"');
    expect(html).toContain('id="d-to"');
    expect(html).toContain(`value="${formatDay(month.from)}"`);
  });
});

describe('re-renders while choosing (React rules: a mouse over the calendar re-renders only the cells that change)', () => {
  // A day cell re-renders when its look from the store changes (useSyncExternalStore compares the string it reads) or a
  // prop changes (it is memo). A hover touches no prop and no state of the panel, so the cells counted here are all of it.
  const november = monthGrid(2026, 11).flat().filter((d): d is string => !!d);
  const watch = (store: ShadeStore, from = '', to = '') => {
    const renders = new Map<string, number>();
    for (const day of november) {
      let look = dayLook(day, store.get(), from, to);
      store.subscribe(() => {
        const next = dayLook(day, store.get(), from, to);
        if (next !== look) renders.set(day, (renders.get(day) ?? 0) + 1);
        look = next;
      });
    }
    return renders;
  };

  it('memoizes the months and the day cells', () => {
    expect((RangeMonth as unknown as { $$typeof: symbol }).$$typeof).toBe(Symbol.for('react.memo'));
    expect((DayCell as unknown as { $$typeof: symbol }).$$typeof).toBe(Symbol.for('react.memo'));
  });

  it('re-renders two cells when the mouse moves one day on, and only the days it crosses for a longer move', () => {
    const store = createShadeStore({ anchor: '2026-11-10', focus: '2026-11-10' });
    const renders = watch(store);
    store.set({ hover: '2026-11-12' }); // 10 to 12: 11 becomes inside, 12 the end, 10 goes from alone to the start
    expect([...renders.keys()].sort()).toEqual(['2026-11-10', '2026-11-11', '2026-11-12']);
    renders.clear();
    store.set({ hover: '2026-11-13' });
    expect([...renders.keys()].sort()).toEqual(['2026-11-12', '2026-11-13']);
    renders.clear();
    store.set({ hover: '2026-11-20' });
    expect(renders.size).toBe(8); // 13 to 20
  });

  it('re-renders nothing for the same hover again, and nothing in a month the range does not reach', () => {
    const store = createShadeStore({ anchor: '2026-11-10', hover: '2026-11-12', focus: '2026-11-10' });
    const renders = watch(store);
    store.set({ hover: '2026-11-12' });
    expect(renders.size).toBe(0);
    store.set({ focus: '2026-11-11' }); // the mouse leads while it is over the calendar
    expect(renders.size).toBe(0);
  });

  it('reads a chosen range without a first day, and the range being chosen with one', () => {
    const idle = createShadeStore();
    expect(dayLook('2026-11-05', idle.get(), '2026-11-01', '2026-11-26')).toBe('inside');
    expect(dayLook('2026-11-01', idle.get(), '2026-11-01', '2026-11-26')).toBe('start');
    const choosing = createShadeStore({ anchor: '2026-11-10', hover: '2026-11-08' });
    expect(dayLook('2026-11-08', choosing.get(), '2026-11-01', '2026-11-26')).toBe('p-start');
    expect(dayLook('2026-11-10', choosing.get(), '2026-11-01', '2026-11-26')).toBe('p-end');
    expect(dayLook('2026-11-05', choosing.get(), '2026-11-01', '2026-11-26')).toBe('none');
  });
});

describe('a month of the calendar', () => {
  it('draws a grid of days with the chosen range selected and named, and one Tab stop', () => {
    const store = createShadeStore({ focus: '2026-11-26' });
    const html = renderToStaticMarkup(
      <RangeMonth month="2026-11-01" headingId="h" focusDay="2026-11-26" from="2026-11-01" to="2026-11-26" today="2026-11-26" max="2026-11-26" store={store} onGridKeys={noop} onPick={noop} onFocusDay={noop} onShift={noop} first last canPrevYear canPrev canNext={false} canNextYear={false} />,
    );
    expect(html).toContain('role="grid"');
    expect(html).toContain('November 2026');
    expect(html.match(/aria-selected="true"/g)).toHaveLength(26);
    expect(html.match(/tabindex="0"/g)).toHaveLength(1);
    expect(html).toContain('aria-label="Sunday, 1 November 2026, first day of the range"');
    expect(html).toContain('aria-label="Thursday, 26 November 2026, today, last day of the range"');
    expect(html).toMatch(/data-day="2026-11-27"[^>]*aria-disabled="true"/);
  });
});

describe('the layout for the room there is', () => {
  const field = (top: number) => ({ top, bottom: top + 40 });

  it('gives a laptop two months below the field, with the quick ranges beside them', () => {
    expect(rangeLayout({ width: 1264, height: 690 }, field(200))).toEqual({ months: 2, presetsBeside: true, side: 'below' });
    expect(rangeLayout({ width: 1440, height: 900 }, field(240))).toEqual({ months: 2, presetsBeside: true, side: 'below' });
  });

  it('opens above when the room is there and not below', () => {
    expect(rangeLayout({ width: 1264, height: 690 }, field(600))).toEqual({ months: 2, presetsBeside: true, side: 'above' });
  });

  it('falls back to one month when neither side holds the compact height, or two do not fit across', () => {
    expect(rangeLayout({ width: 1264, height: 400 }, field(150))).toEqual({ months: 1, presetsBeside: true, side: 'below' });
    expect(rangeLayout({ width: 640, height: 900 }, field(200))).toEqual({ months: 1, presetsBeside: true, side: 'below' });
  });

  it('puts the quick ranges above one month as chips on a narrow window', () => {
    expect(rangeLayout({ width: 420, height: 900 }, field(200))).toEqual({ months: 1, presetsBeside: false, side: 'below' });
  });

  it('holds the compact sizes: about 340 px for two months, 690 px across', () => {
    expect(RANGE_SIZES.height).toBeLessThanOrEqual(360);
    expect(rangeLayout({ width: RANGE_SIZES.twoMonthsWidth + 16, height: 900 }, field(100)).months).toBe(2);
    expect(rangeLayout({ width: RANGE_SIZES.twoMonthsWidth + 15, height: 900 }, field(100)).months).toBe(1);
  });
});
