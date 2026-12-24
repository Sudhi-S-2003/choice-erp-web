// Where the driver stands, for the proof of delivery. The phone is asked as the stop opens and keeps looking while it stays open:
// a phone indoors, or one whose location is turned on late, can take a minute (26 Dec 2026: one try of a few seconds lost it).

/** What the strip says when there is no position: never a made-up place. */
export const NO_LOCATION = 'Location unavailable';

/** Why there is no position, in the words of the strip and the screen. */
export const NO_PLACE = {
  NOT_ALLOWED: 'not allowed in this browser',
  NOT_ANSWERED: "the phone's question was not answered",
  NO_FIX: 'the phone found no position in time',
  NO_GPS: 'this device gives none',
} as const;

/** Where a photo was taken (`rough`: only to a kilometre or more), or why that is not known. */
export type Place = { geo: string; rough: boolean } | { geo: null; why: keyof typeof NO_PLACE };

/** The phone's position as one line ("8.5241° N, 76.9366° E (±12 m)"). */
export const geoText = (c: Pick<GeolocationCoordinates, 'latitude' | 'longitude' | 'accuracy'>) =>
  `${c.latitude.toFixed(4)}° N, ${c.longitude.toFixed(4)}° E (±${Math.round(c.accuracy)} m)`;

/** An Android browser allowed only the "approximate" location gives 2,000 m (seen 26 Dec 2026); a phone's own network gives some 500 m or less. */
const ROUGH_M = 1000;
const placeOf = (p: GeolocationPosition): Place => ({ geo: geoText(p.coords), rough: p.coords.accuracy >= ROUGH_M });

export const isExact = (place: Place) => place.geo !== null && !place.rough;

/** What the delivery is sent with: the photo's own position, unless the phone has found a better one since. */
export const bestGeo = (onPhoto: Place | null, now: Place | null): string | undefined => (onPhoto && isExact(onPhoto) ? onPhoto.geo : (now?.geo ?? onPhoto?.geo)) ?? undefined;

const DENIED = 1;
/** When the screen says there is none yet; the phone goes on looking */
const SLOW_MS = 12_000;

/** Nothing within the time: is the browser's "Allow location?" still open, or has the phone no signal? */
async function whyNone(): Promise<Place> {
  const state = await navigator.permissions?.query({ name: 'geolocation' }).then((p) => p.state, () => null);
  return { geo: null, why: state === 'prompt' ? 'NOT_ANSWERED' : 'NO_FIX' };
}

export interface PlaceFinder {
  /** Starts, or starts afresh. From a tap, the browser may also offer to turn the phone's location on. */
  find: () => void;
  stop: () => void;
  latest: () => Place | null;
  /** The position for a photo: at once when known or refused, else what comes within `waitMs`. */
  settle: (waitMs?: number) => Promise<Place>;
}

/** `changed` hears of the first position, of a rough one turned good, and of why there is none; not of every step the phone then moves. */
export function placeFinder(changed: (place: Place | null) => void): PlaceFinder {
  let latest: Place | null = null;
  let end = () => {};
  const waiting = new Set<() => void>();
  const final = () => latest !== null && (latest.geo !== null || latest.why === 'NOT_ALLOWED' || latest.why === 'NO_GPS');

  const tell = (place: Place) => {
    // Gone indoors since: the exact one found at this stop stays
    if (latest && isExact(latest) && !isExact(place)) return;
    const news = latest === null || latest.geo === null || place.geo === null || latest.rough !== place.rough;
    latest = place;
    if (news) changed(place);
    if (final()) for (const go of [...waiting]) go();
  };

  const find = () => {
    end();
    latest = null;
    changed(null);
    const gps = typeof navigator === 'undefined' ? undefined : navigator.geolocation;
    if (!gps) return tell({ geo: null, why: 'NO_GPS' });
    let on = true;
    let exact = false;
    const failed = (e: Pick<GeolocationPositionError, 'code'>) => {
      if (on && e.code === DENIED && latest?.geo == null) tell({ geo: null, why: 'NOT_ALLOWED' });
    };
    // The exact position for as long as the stop is open, always a new one (an old one stays rough for a minute after the driver
    // allows the precise location), and the network's, which comes first indoors
    const watch = gps.watchPosition(
      (p) => {
        exact = true;
        if (on) tell(placeOf(p));
      },
      failed,
      { enableHighAccuracy: true, maximumAge: 0 },
    );
    gps.getCurrentPosition((p) => on && !exact && tell(placeOf(p)), failed, { enableHighAccuracy: false, maximumAge: 60_000 });
    const slow = setTimeout(() => void whyNone().then((none) => on && latest === null && tell(none)), SLOW_MS);
    end = () => {
      on = false;
      clearTimeout(slow);
      gps.clearWatch(watch);
    };
  };

  return {
    find,
    stop: () => end(),
    latest: () => latest,
    settle: (waitMs = 6000) =>
      new Promise((resolve) => {
        const go = () => {
          clearTimeout(timer);
          waiting.delete(go);
          if (latest) resolve(latest);
          else void whyNone().then(resolve);
        };
        const timer = setTimeout(go, waitMs);
        if (final()) go();
        else waiting.add(go);
      }),
  };
}
