import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Place } from '../../lib/place';
import { PlaceLine } from './PlaceLine';

const EXACT: Place = { geo: '8.5° N, 76.9° E (±12 m)', rough: false };
const ROUGH: Place = { geo: '8.7° N, 76.8° E (±2000 m)', rough: true };
const NONE: Place = { geo: null, why: 'NOT_ALLOWED' };
const says = (place: Place | null, onPhoto: Place | null = null) => renderToStaticMarkup(<PlaceLine place={place} onPhoto={onPhoto} onFind={() => undefined} />);

describe('what the driver reads about the location', () => {
  it('while looking, when found, and when it is on the photo: nothing to press', () => {
    expect(says(null)).toContain('Looking for your location');
    expect(says(EXACT)).toContain('It goes on the photo');
    expect(says(EXACT, EXACT)).toContain('is on the photo');
    expect(says(EXACT, EXACT)).not.toContain('<button');
  });
  it('refused, or only approximate: what to change, and a way to try again', () => {
    expect(says(NONE)).toContain('allow Location');
    expect(says(ROUGH, ROUGH)).toContain('choose Precise');
    for (const place of [NONE, ROUGH]) expect(says(place)).toContain('Find my location');
    expect(says({ geo: null, why: 'NO_GPS' })).not.toContain('<button');
  });
  it('an exact one that came after a photo without it, or with a rough one: Retake', () => {
    for (const onPhoto of [NONE, ROUGH]) expect(says(EXACT, onPhoto)).toContain('press Retake');
  });
});
