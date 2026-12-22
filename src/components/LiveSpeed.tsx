import { useEffect, useState } from 'react';
import { useApp } from '../state/store';
import * as rate from '../lib/rate';

/** While a turn runs: the live estimate as text streams, else the last call's exact speed. */
export function LiveSpeed({ tid, running }: { tid: string; running: boolean }) {
  const last = useApp((s) => s.speed[tid]);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(t);
  }, [running]);
  if (!running) return null;
  const now = rate.live(tid);
  if (now != null) return <span title="Estimated from the text streaming now (four characters a token)">≈ {now} tok/s</span>;
  // The last call's exact figure (cleared when a turn starts, so it is this turn's).
  if (last) return <span title="The last call's output tokens over the time it took to write them">{last.tps} tok/s</span>;
  return null;
}
