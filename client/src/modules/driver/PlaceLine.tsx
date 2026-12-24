import { MapPin } from 'lucide-react';
import { Button } from '../../components/ui';
import { isExact, NO_LOCATION, NO_PLACE, type Place } from '../../lib/place';

const NO_PLACE_HELP = {
  NOT_ALLOWED: 'Tap the icon beside the web address, allow Location, then try again.',
  NOT_ANSWERED: 'Try again and tap Allow when the phone asks.',
  NO_FIX: "Turn on the phone's location, or stand near a door or window. It is still looking.",
  NO_GPS: '',
} as const;

const ROUGH = "Only a rough location was found. Tap the icon beside the web address, then Location, and choose Precise. If it stays rough, turn on the precise location for this browser in the phone's settings.";

/** What the driver reads under the photo: `place` is where the phone is now, `onPhoto` what the photo carries (null before it). */
function words(place: Place, onPhoto: Place | null): string {
  if (place.geo === null) return `${NO_LOCATION}: ${NO_PLACE[place.why]}. ${NO_PLACE_HELP[place.why]} You can also deliver without it.`;
  if (place.rough) return `${ROUGH} You can also deliver with this one.`;
  if (!onPhoto) return 'Location found. It goes on the photo.';
  return isExact(onPhoto) ? 'The location is on the photo.' : 'The exact location came after the photo. The delivery keeps it; press Retake to have it on the photo too.';
}

export function PlaceLine({ place, onPhoto, onFind }: { place: Place | null; onPhoto: Place | null; onFind: () => void }) {
  if (!place) return <p className="mt-2 text-xs text-slate-600" role="status">Looking for your location. If the phone asks, tap Allow.</p>;
  const good = isExact(place) && (!onPhoto || isExact(onPhoto));
  const again = !isExact(place) && !(place.geo === null && place.why === 'NO_GPS');
  return (
    <>
      <p className={`mt-2 text-xs ${good ? 'text-emerald-700' : 'text-amber-800'}`} role="status">
        {words(place, onPhoto)}
      </p>
      {again && (
        <Button variant="secondary" size="lg" offline="ok" className="mt-2 w-full" onClick={onFind}>
          <MapPin className="h-5 w-5" aria-hidden /> Find my location
        </Button>
      )}
    </>
  );
}
