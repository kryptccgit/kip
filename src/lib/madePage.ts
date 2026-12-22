import type { Item } from '@shared/types';

const PAGE = /\.html?$/i;
const EDITS = new Set(['Edit', 'MultiEdit', 'Write']);

/**
 * The web page the turn that just ended wrote or changed, as its tools named it: index.html when it is one of several,
 * else the last one. '' when there is none, or the turn did not end well. From tool names and from diffs, so it works
 * for every agent.
 */
export function madePage(items: Item[]): string {
  let last = '';
  let ended = false;
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.kind === 'result') {
      if (ended) break;
      if (!it.ok) return '';
      ended = true;
    } else if (!ended) {
      // Something newer was sent and has no end yet.
      if (it.kind === 'user') return '';
    } else if (it.kind === 'tool' && it.status === 'done') {
      const named = EDITS.has(it.name) ? it.input?.file_path : undefined;
      for (const p of [...(it.diffs ?? []).map((d) => d.path), ...(typeof named === 'string' ? [named] : [])]) {
        if (!PAGE.test(p)) continue;
        if (/(^|[\\/])index\.html?$/i.test(p)) return p;
        last ||= p;
      }
    }
  }
  return last;
}
