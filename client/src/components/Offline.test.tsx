// The phone desks' connection pill (web walk, 14 Dec 2026): 48 px under a finger, the godown, security and driver desks' rule
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { NetworkPill } from './Offline';

describe('NetworkPill', () => {
  it('is 48 px tall on touch screens', () => {
    const html = renderToStaticMarkup(<NetworkPill />);
    expect(html).toContain('[@media(pointer:coarse)]:min-h-[48px]');
    expect(html).not.toContain('min-h-[44px]');
  });
});
