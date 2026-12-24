import { memo, useState } from 'react';
import { getPhoto, storedPhoto } from '../api/photos';
import { useBlobUrl, useFetchedFile } from '../hooks/useFetchedFile';
import { ErrorRef } from './messages';
import { PictureButton } from './preview';

/**
 * A proof-of-delivery or cheque photo: a small picture that opens large. One the service keeps is fetched with the session; any
 * other address (a photo just taken) is shown as it is. `className` gives the small one its size.
 */
export const Photo = memo(function Photo({ src, alt, className }: { src: string; alt: string; className: string }) {
  const stored = storedPhoto(src);
  const { file, error } = useFetchedFile(stored && src, (signal) => getPhoto(stored!, signal));
  const fetched = useBlobUrl(file);
  const [broken, setBroken] = useState<string | null>(null);
  const failed = !src || !!error || broken === src;
  return (
    <PictureButton
      url={stored ? fetched : src}
      alt={alt}
      fileName={stored?.file ?? `${alt.replace(/[^A-Za-z0-9-]+/g, '-')}.jpg`}
      className={className}
      onError={() => setBroken(src)}
      failed={
        failed && (
          <>
            {alt}: the photo could not load
            <ErrorRef error={error} />
          </>
        )
      }
    />
  );
});
