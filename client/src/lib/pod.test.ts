import { describe, expect, it } from 'vitest';
import { geoText } from './place';
import { stampLines } from './pod';

describe('stampLines', () => {
  // 15:04 in India on 19 Nov 2026, stamped in the business zone whatever zone the phone is set to
  const at = new Date('2026-11-19T09:34:00.000Z');
  it('stamps the title, the date with its year, and the position', () => {
    const [first, second] = stampLines('POD INV-1', { geo: geoText({ latitude: 8.5, longitude: 76.9, accuracy: 5 }), rough: false }, at);
    expect(first).toBe('POD INV-1 · 19 Nov 2026, 3:04 pm');
    expect(second).toBe('GPS 8.5000° N, 76.9000° E (±5 m)');
  });
  it('says why the location is unavailable', () => {
    expect(stampLines('CHEQUE 123456', { geo: null, why: 'NOT_ALLOWED' }, at)[1]).toBe('Location unavailable: not allowed in this browser');
  });
});
