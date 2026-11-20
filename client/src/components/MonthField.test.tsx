import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MonthField, clampMonth } from './MonthField';

describe('clampMonth', () => {
  const min = { year: 2024, month: 4 };
  const max = { year: 2026, month: 11 };
  it('keeps the month when the year allows it', () => {
    expect(clampMonth(2025, 12, min, max)).toBe('2025-12');
  });
  it('pulls a month past the latest one back to it', () => {
    expect(clampMonth(2026, 12, min, max)).toBe('2026-11');
  });
  it('pulls a month before the earliest one up to it', () => {
    expect(clampMonth(2024, 1, min, max)).toBe('2024-04');
  });
});

describe('MonthField', () => {
  it('shows the month and the year as two named fields in one group', () => {
    const html = renderToStaticMarkup(<MonthField value="2026-09" max="2026-11" ariaLabel="Return month" onChange={() => undefined} />);
    expect(html).toContain('role="group"');
    expect(html).toContain('aria-label="Return month"');
    expect(html).toContain('Return month, month');
    expect(html).toContain('Return month, year');
    expect(html).toContain('Sep');
    expect(html).toContain('2026');
  });
});
