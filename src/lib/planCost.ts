import type { Item } from '../../shared/types';

/**
 * How much of a thread's cost ran on Claude itself, which a Claude plan covers: a thread can move between Claude and
 * something that bills. `now`: what the thread is on, for turns from before a result line said what it ran on, and for
 * a thread with no such line yet.
 */
export function claudeShare(items: readonly Item[], now: string | undefined): 'all' | 'some' | 'none' {
  let on = false;
  let off = false;
  for (const i of items) {
    if (i.kind !== 'result' || !(i.costUsd > 0)) continue;
    if ((i.provider ?? now ?? 'claude') === 'claude') on = true;
    else off = true;
  }
  if (!on && !off) return (now ?? 'claude') === 'claude' ? 'all' : 'none';
  return on && off ? 'some' : on ? 'all' : 'none';
}
