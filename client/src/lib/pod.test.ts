import { afterEach, describe, expect, it, vi } from 'vitest';
import { NO_LOCATION, geoText, getGeo, stampLines } from './pod';

type Ok = (p: { coords: { latitude: number; longitude: number; accuracy: number } }) => void;
type Fail = (e: unknown) => void;

/** A phone whose geolocation answers the way `answer` says (or never, for the time-out). */
const phone = (answer: (ok: Ok, fail: Fail) => void) => vi.stubGlobal('navigator', { geolocation: { getCurrentPosition: answer } });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('getGeo', () => {
  it('gives the position as one line', async () => {
    phone((ok) => ok({ coords: { latitude: 8.52412, longitude: 76.93661, accuracy: 11.6 } }));
    await expect(getGeo()).resolves.toBe('8.5241° N, 76.9366° E (±12 m)');
  });
  it('gives null, never a made-up place, when the person says no', async () => {
    phone((_ok, fail) => fail({ code: 1 }));
    await expect(getGeo()).resolves.toBeNull();
  });
  it('gives null when the phone has no geolocation', async () => {
    vi.stubGlobal('navigator', {});
    await expect(getGeo()).resolves.toBeNull();
  });
  it('gives null when no answer comes in time', async () => {
    vi.useFakeTimers();
    phone(() => {});
    const geo = getGeo(4000);
    await vi.advanceTimersByTimeAsync(4000);
    await expect(geo).resolves.toBeNull();
  });
});

describe('stampLines', () => {
  // 15:04 in India on 19 Nov 2026, stamped in the business zone whatever zone the phone is set to
  const at = new Date('2026-11-19T09:34:00.000Z');
  it('stamps the title, the date with its year, and the position', () => {
    const [first, second] = stampLines('POD INV-1', geoText({ latitude: 8.5, longitude: 76.9, accuracy: 5 }), at);
    expect(first).toBe('POD INV-1 · 19 Nov 2026, 3:04 pm');
    expect(second).toBe('GPS 8.5000° N, 76.9000° E (±5 m)');
  });
  it('says the location is unavailable when there is none', () => {
    expect(stampLines('CHEQUE 123456', null, at)[1]).toBe(NO_LOCATION);
    expect(NO_LOCATION).toBe('Location unavailable');
  });
});
