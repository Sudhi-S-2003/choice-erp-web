import { describe, expect, it } from 'vitest';
import { isScreenLoadFailure } from './screenLoad';

describe('a screen whose file could not be downloaded', () => {
  it("is known by each browser's words; a crash inside a screen is not one", () => {
    for (const words of [
      'Failed to fetch dynamically imported module: https://web.example.com/assets/DispatchBoard-abc.js',
      'error loading dynamically imported module: https://web.example.com/assets/DispatchBoard-abc.js',
      'Importing a module script failed.',
      'Unable to preload CSS for /assets/DispatchBoard-abc.css',
    ])
      expect(isScreenLoadFailure(new TypeError(words)), words).toBe(true);
    expect([new TypeError("Cannot read properties of undefined (reading 'id')"), 'text', null].map(isScreenLoadFailure)).toEqual([false, false, false]);
  });
});
