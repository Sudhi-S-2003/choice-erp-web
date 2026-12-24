import { describe, expect, it } from 'vitest';
import { CREDIT_STAGE, CREDIT_STATUS, ORDER_STATUS } from './ui';
import { statusWidth } from './statusWidth';

describe('a status column', () => {
  // The px each longest badge takes, measured in the browser with its cell's padding
  it.each([
    ['Warning, with its icon', CREDIT_STAGE, 'icon', 80 + 24],
    ['Counter Completed, with its dot', ORDER_STATUS, 'dot', 138 + 24],
    ['Override approved', CREDIT_STATUS, 'none', 124 + 24],
  ] as const)('is wide enough for %s, with a little to spare', (_name, looks, mark, px) => {
    const width = Number.parseFloat(statusWidth(looks, mark)) * 16;
    expect(width).toBeGreaterThan(px);
    expect(width).toBeLessThanOrEqual(px + 16);
  });
});
