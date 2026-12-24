// A trip's photos on logistics-dispatch-service: the proof of delivery and the cheques. A row keeps the photo's own path
// (`/logistics/photos/<trip>/<file>`), which is on the API and needs the session: an <img src> with it asks the web's own
// address and shows a broken picture (26 Dec 2026). So the bytes are read here and shown from a blob address (components/Photo).
import { download } from './client';
import { ENDPOINTS, pathOf } from './endpoints';

const STORED = /^\/logistics\/photos\/([^/?#]+)\/([^/?#]+)$/;

/** The trip and file of a photo the service keeps; null for an address the browser can show by itself (https, data, blob). */
export function storedPhoto(src: string): { tripId: string; file: string } | null {
  const m = STORED.exec(src);
  return m ? { tripId: m[1], file: m[2] } : null;
}

/** GET /logistics/photos/:tripId/:file: the service checks the trip's own book, so the open book does not matter. */
export async function getPhoto(photo: { tripId: string; file: string }, signal?: AbortSignal): Promise<Blob> {
  return (await download(pathOf(ENDPOINTS.dispatch.photo, photo), { signal })).blob;
}
