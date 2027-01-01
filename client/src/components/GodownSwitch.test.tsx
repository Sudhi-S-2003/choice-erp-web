// The godown switch (0.5.0): one godown open, and what waits in each, so work in the other is seen without mixing the two.
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GodownSwitch, waitingText } from './GodownSwitch';

const at = vi.hoisted(() => ({ choices: [] as { id: string; label: string }[], waiting: new Map<string, number>() }));
vi.mock('../hooks/useOpenGodown', () => ({ useOpenGodown: () => ({ open: 'chk', godown: { id: 'chk', name: 'Main (Chackai)' }, choices: at.choices, change: vi.fn() }) }));
vi.mock('../hooks/useWaitingPicks', () => ({ useWaitingPicks: () => at.waiting }));

const BOTH = [{ id: 'chk', label: 'Chackai' }, { id: 'wm', label: 'World Market' }];
const html = () => renderToStaticMarkup(<GodownSwitch />);

describe('the godown switch', () => {
  beforeEach(() => {
    at.choices = BOTH;
    at.waiting = new Map();
  });

  it('only names the godown for someone who works in one', () => {
    at.choices = BOTH.slice(0, 1);
    expect(html()).toContain('Chackai');
    expect(html()).not.toContain('<button');
  });

  it('says that orders wait in the other godown, and nothing when none do', () => {
    at.waiting = new Map([['chk', 4], ['wm', 0]]);
    expect(html()).not.toContain('World Market: ');
    at.waiting = new Map([['chk', 4], ['wm', 3]]);
    expect(html()).toContain('World Market: 3 orders to pick.');
  });

  it('counts in words, and says nothing before the count is read', () => {
    expect([waitingText(undefined), waitingText(0), waitingText(1)]).toEqual([undefined, 'No orders to pick', '1 order to pick']);
  });
});
