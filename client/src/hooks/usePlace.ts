import { useEffect, useState } from 'react';
import { placeFinder, type Place, type PlaceFinder } from '../lib/place';

/** The phone's position while `on` (a stop open for delivery); looking stops with the screen. */
export function usePlace(on: boolean): { place: Place | null; finder: PlaceFinder } {
  const [place, setPlace] = useState<Place | null>(null);
  const [finder] = useState(() => placeFinder(setPlace));
  useEffect(() => {
    if (!on) return;
    finder.find();
    return finder.stop;
  }, [on, finder]);
  return { place, finder };
}
