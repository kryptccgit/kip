import { useEffect, useState } from 'react';

// What a page or a panel asks main for as it opens. The last answer is kept, so it is drawn at once the next time while
// the newest is on its way; `askAhead` gets it before the first time. Without it the page came up short and everything
// under the late part jumped down.

const got = new Map<string, unknown>();
const asks = {
  usage: () => window.krypt.usageReport(30),
  scan: () => window.krypt.scanState(),
  free: () => window.krypt.free.state(),
  home: () => window.krypt.home(),
};
type Asks = typeof asks;
type Answer<K extends keyof Asks> = Awaited<ReturnType<Asks[K]>>;

const ask = <K extends keyof Asks>(k: K): Promise<Answer<K>> =>
  (asks[k]() as Promise<Answer<K>>).then((a) => (got.set(k, a), a));

export function askAhead(...of: Array<keyof Asks>): void {
  for (const k of of) if (!got.has(k)) void ask(k).catch(() => undefined);
}

/** The answer, null until there is one. The setter is for a newer one that came another way. */
export function useAsked<K extends keyof Asks>(k: K): [Answer<K> | null, (a: Answer<K>) => void] {
  const [a, setA] = useState<Answer<K> | null>(() => (got.get(k) as Answer<K> | undefined) ?? null);
  useEffect(() => {
    let here = true;
    void ask(k).then((x) => here && setA(x), () => undefined);
    return () => void (here = false);
  }, [k]);
  return [a, setA];
}
