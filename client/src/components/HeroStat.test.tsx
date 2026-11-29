// The figure in a phone desk's coloured header, as the ten desk screens wrote it (27 Nov 2026).
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { HeroStat } from './HeroStat';

describe('HeroStat', () => {
  it('is the white tile: the figure over its label', () => {
    expect(renderToStaticMarkup(<HeroStat label="to pick" value={3} />)).toBe(
      '<div class="rounded-2xl bg-white/15 px-3 py-2 text-right backdrop-blur"><div class="font-display text-2xl font-semibold leading-none">3</div><div class="text-[11px] uppercase tracking-wider text-white/70">to pick</div></div>',
    );
  });

  it('shows a code small (the vehicle over the trip) and keeps a changing count steady', () => {
    expect(renderToStaticMarkup(<HeroStat label="TRP-0042" value="KA01AB1234" code />)).toContain('<div class="font-mono text-sm font-semibold leading-tight">KA01AB1234</div>');
    expect(renderToStaticMarkup(<HeroStat label="counted" value="4/9" tabular />)).toContain('<div class="font-display text-2xl font-semibold leading-none tabular-nums">4/9</div>');
  });
});
