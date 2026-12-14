// One duplicate-protection key per form (0.2.0 F6, F7). Until 0.2.0 each call made a fresh key, so a lost reply followed by a
// second click made the write twice (a credit note, a set-off, a contra, petty cash, cash to the MD). Now the form keeps its key
// while what it sends is the same, so the second click is the same request and the server answers the first; an edited form
// gets a new key (never "used for a different request"); and after a success the next submit starts afresh. As Counts.tsx keeps
// a count part's key.
import { useRef } from 'react';
import { newRequestId } from '../lib/requestId';

/** The key keeper itself, without React: the hook keeps one for the life of the form. */
export function requestKeyKeeper(prefix: string) {
  let last: { body: string; key: string } | null = null;
  /** The key for this submit: the same as the last one while `body` is unchanged and no success came between. */
  const keyFor = (body: unknown): string => {
    const sent = JSON.stringify(body ?? null);
    if (last?.body !== sent) last = { body: sent, key: newRequestId(prefix) };
    return last.key;
  };
  /** After a success: the next submit, even of the same figures, is a new write. */
  const done = () => {
    last = null;
  };
  return {
    keyFor,
    done,
    /** Sends `body`'s write with its key; a success clears the key, a failure keeps it for the retry. */
    async run<R>(body: unknown, send: (key: string) => Promise<R>): Promise<R> {
      const result = await send(keyFor(body));
      done();
      return result;
    },
  };
}

/** A form's key keeper (requestKeyKeeper). */
export type RequestKeyKeeper = ReturnType<typeof requestKeyKeeper>;

export function useRequestKey(prefix: string) {
  const keeper = useRef<RequestKeyKeeper | null>(null);
  keeper.current ??= requestKeyKeeper(prefix);
  return keeper.current;
}
