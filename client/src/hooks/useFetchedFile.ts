import { useEffect, useRef, useState } from 'react';

/**
 * A file read from the API with the session (an <img> or <iframe> cannot send it): a photo, a scan, a printed document. `key`
 * says which one; null reads nothing yet. Leaving, or another key, cancels a read on its way, and its answer is never shown.
 * Only the key and `retry` read again: a screen that draws itself again, with a new `load`, does not.
 */
export function useFetchedFile<T>(key: string | null, load: (signal: AbortSignal) => Promise<T>): { file: T | null; error: Error | null; retry: () => void } {
  const [got, setGot] = useState<{ key: string; file: T | null; error: Error | null } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const latest = useRef(load);
  useEffect(() => {
    latest.current = load;
  });
  useEffect(() => {
    if (key === null) return;
    const ctl = new AbortController();
    const settle = (file: T | null, error: Error | null) => !ctl.signal.aborted && setGot({ key, file, error });
    latest.current(ctl.signal).then(
      (file) => settle(file, null),
      (e: unknown) => settle(null, e instanceof Error ? e : new Error(String(e))),
    );
    return () => ctl.abort();
  }, [key, attempt]);
  const here = got?.key === key ? got : null;
  const retry = () => {
    setGot(null);
    setAttempt((n) => n + 1);
  };
  return { file: here?.file ?? null, error: here?.error ?? null, retry };
}

/** A blob's address for an <img>, <iframe> or download: made when it comes, freed when it goes. */
export function useBlobUrl(blob: Blob | null | undefined): string | null {
  const [made, setMade] = useState<{ blob: Blob; url: string } | null>(null);
  useEffect(() => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    setMade({ blob, url });
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  return made && made.blob === blob ? made.url : null;
}
