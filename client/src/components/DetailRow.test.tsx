// One fact on a record's page (the staff, vehicle and home pages wrote their own until 27 Nov 2026).
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DetailRow } from './DetailRow';

describe('DetailRow', () => {
  it('is the label over the value on a phone, beside it from 640 px, and a long value wraps', () => {
    expect(renderToStaticMarkup(<DetailRow label="E-mail">someone@example.com</DetailRow>)).toBe(
      '<div class="grid gap-1 px-5 py-3 sm:grid-cols-[180px_1fr] sm:gap-4"><div class="text-label-sm font-semibold uppercase tracking-wider text-slate-500">E-mail</div><div class="break-words text-sm text-slate-900">someone@example.com</div></div>',
    );
  });
});
