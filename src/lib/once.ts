import { useLayoutEffect, useState } from 'react';

// Code that is fetched when it is first needed instead of at the start: a page nobody opened, the terminal, the 3D
// library. It is on this computer, so it is there in a few milliseconds, and drawn straight away every time after that.

export interface Once<T> {
  /** What was loaded, or null while it is not here. */
  now: () => T | null;
  load: () => Promise<T>;
}

/** Loads something one time. A load that failed is tried once more, and again at the next call. */
export function once<T>(get: () => Promise<T>): Once<T> {
  let have: T | null = null;
  let job: Promise<T> | null = null;
  return {
    now: () => have,
    load: () =>
      (job ??= get()
        .catch(() => get())
        .then(
          (v) => (have = v),
          (e) => {
            job = null;
            throw e;
          },
        )),
  };
}

/** What was loaded, with a new draw when it arrives. Asked for only while `wanted`. */
export function useOnce<T>(it: Once<T>, wanted = true, failed?: () => void): T | null {
  const [, came] = useState(0);
  // Before the frame is painted: a file that is already here is then on screen in the same one.
  useLayoutEffect(() => {
    if (!wanted || it.now()) return;
    let on = true;
    it.load().then(
      () => on && came((n) => n + 1),
      () => on && failed?.(),
    );
    return () => {
      on = false;
    };
  }, [it, wanted]);
  return it.now();
}
