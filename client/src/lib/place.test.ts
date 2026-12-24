import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bestGeo, placeFinder, type Place } from './place';

type Ok = (p: { coords: { latitude: number; longitude: number; accuracy: number } }) => void;
type Fail = (e: { code: number }) => void;
const at = (accuracy: number) => ({ coords: { latitude: 8.52412, longitude: 76.93661, accuracy } });
const HERE = '8.5241° N, 76.9366° E';

/** A phone the test answers for: the exact watch, the rough single read, and what the browser's permission says. */
function phone(permission: PermissionState = 'granted') {
  const p = { exact: (() => {}) as Ok, exactFails: (() => {}) as Fail, rough: (() => {}) as Ok, cleared: 0 };
  vi.stubGlobal('navigator', {
    permissions: { query: async () => ({ state: permission }) },
    geolocation: {
      watchPosition: (ok: Ok, fail: Fail) => ((p.exact = ok), (p.exactFails = fail), 7),
      getCurrentPosition: (ok: Ok) => void (p.rough = ok),
      clearWatch: () => void p.cleared++,
    },
  });
  return p;
}
const last = <T,>(of: T[]) => of[of.length - 1];
const opened = () => {
  const heard: (Place | null)[] = [];
  const finder = placeFinder((place) => heard.push(place));
  finder.find();
  return { finder, heard };
};

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('the place of a delivery', () => {
  it('keeps looking after it has said there is none yet, so a position that comes late is used', async () => {
    const p = phone();
    const { finder, heard } = opened();
    await vi.advanceTimersByTimeAsync(12_000);
    expect(last(heard)).toEqual({ geo: null, why: 'NO_FIX' });
    await vi.advanceTimersByTimeAsync(60_000);
    p.exact(at(11.6));
    expect(last(heard)).toEqual({ geo: `${HERE} (±12 m)`, rough: false });
    await expect(finder.settle()).resolves.toEqual({ geo: `${HERE} (±12 m)`, rough: false });
  });

  it('takes the rough position at once and the exact one over it, never the other way; the screen hears only the first', () => {
    const p = phone();
    const { finder, heard } = opened();
    p.rough(at(500));
    p.exact(at(12));
    p.rough(at(500));
    expect(finder.latest()).toEqual({ geo: `${HERE} (±12 m)`, rough: false });
    expect(heard).toEqual([null, { geo: `${HERE} (±500 m)`, rough: false }]);
  });

  it('says when the phone gives only its approximate location, and when that turns good', () => {
    const p = phone();
    const { heard } = opened();
    p.exact(at(2000));
    p.exact(at(2000));
    p.exact(at(15));
    p.exact(at(2000));
    expect(heard.slice(1)).toEqual([
      { geo: `${HERE} (±2000 m)`, rough: true },
      { geo: `${HERE} (±15 m)`, rough: false },
    ]);
  });

  it('says when the browser’s question was not answered, and when it was refused', async () => {
    phone('prompt');
    const asked = opened();
    await vi.advanceTimersByTimeAsync(12_000);
    expect(last(asked.heard)).toEqual({ geo: null, why: 'NOT_ANSWERED' });
    const p = phone('denied');
    const refused = opened();
    p.exactFails({ code: 1 });
    await expect(refused.finder.settle()).resolves.toEqual({ geo: null, why: 'NOT_ALLOWED' });
  });

  it('a photo waits a little for a position on its way, and goes without one after that', async () => {
    const p = phone();
    const { finder } = opened();
    const soon = finder.settle(6000);
    await vi.advanceTimersByTimeAsync(3000);
    p.exact(at(20));
    await expect(soon).resolves.toEqual({ geo: `${HERE} (±20 m)`, rough: false });
    phone();
    const none = opened().finder.settle(6000);
    await vi.advanceTimersByTimeAsync(6000);
    await expect(none).resolves.toEqual({ geo: null, why: 'NO_FIX' });
  });

  it('stops looking with the screen, and starts afresh on a tap', () => {
    const p = phone();
    const { finder, heard } = opened();
    finder.find();
    expect(p.cleared).toBe(1);
    finder.stop();
    expect(p.cleared).toBe(2);
    p.exact(at(5));
    expect(heard).toEqual([null, null]);
  });

  it('the delivery is sent with the photo’s position, or a better one found since', () => {
    const exact: Place = { geo: 'exact', rough: false };
    const rough: Place = { geo: 'rough', rough: true };
    const none: Place = { geo: null, why: 'NO_FIX' };
    expect([bestGeo(exact, rough), bestGeo(rough, exact), bestGeo(none, rough), bestGeo(rough, none), bestGeo(none, none)]).toEqual(['exact', 'exact', 'rough', 'rough', undefined]);
  });

  it('a device with none says so', () => {
    vi.stubGlobal('navigator', {});
    expect(last(opened().heard)).toEqual({ geo: null, why: 'NO_GPS' });
  });
});
