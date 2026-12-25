import type { Item } from '@shared/types';

/**
 * How many quiet seconds until a running thread shows its "Working" line, or null while something on screen already
 * says so (a tool at work, a card that waits for the person). What only lies in between (a notice, a fact to keep) is
 * looked past: it can come right after the message, and the turn runs on.
 */
export function quietBefore(items: readonly Item[]): number | null {
  let i = items.length - 1;
  while (i >= 0 && (items[i].kind === 'notice' || items[i].kind === 'memory')) i--;
  const last = items[i];
  if (!last) return 0;
  if (last.kind === 'tool') return last.status === 'running' ? null : 0;
  // The text may still be coming, or a file is being written, which shows nothing until it is whole.
  // After a result the turn is over, or the next message is on its way.
  if (last.kind === 'text' || last.kind === 'result') return 3;
  if (last.kind === 'thinking') return i === items.length - 1 ? null : 3;
  if ('status' in last) return last.status === 'pending' || items.some((x) => x.kind === 'tool' && x.status === 'running') ? null : 0;
  return 0;
}

/** Replies that are only the words of an error, which the turn's own red line says too: shown once, there. */
export function saidTwice(items: readonly Item[]): Set<string> {
  const out = new Set<string>();
  let error = '';
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.kind === 'result') error = it.ok ? '' : (it.error ?? '').trim();
    else if (it.kind === 'user') error = '';
    else if (it.kind === 'text' && !it.parentToolId && error && it.text.trim() === error) out.add(it.id);
  }
  return out;
}

/**
 * The end of each finished turn's answer, by the id of its last piece, with what Copy under it takes: all the agent wrote
 * since its last tool call. A turn still running has none yet.
 */
export function answers(items: readonly Item[], running: boolean, skip: ReadonlySet<string> = new Set()): Map<string, string> {
  const out = new Map<string, string>();
  let last = '';
  let said: string[] = [];
  let tool = false;
  const close = (): void => {
    if (last) out.set(last, said.join('\n\n'));
    last = '';
    said = [];
    tool = false;
  };
  for (const it of items) {
    if ('parentToolId' in it && it.parentToolId) continue;
    if (it.kind === 'user' || it.kind === 'result') close();
    else if (it.kind === 'tool') tool = true;
    else if (it.kind === 'text' && it.text.trim() && !skip.has(it.id)) {
      if (tool) said = [];
      tool = false;
      last = it.id;
      said.push(it.text.trim());
    }
  }
  // A turn that ends in a tool call has its last words further up: they are what is copied.
  if (!running) close();
  return out;
}
