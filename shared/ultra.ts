import type { ThreadMeta } from './types';

/** Ultracode: Claude Code's own standing orchestration (many agents a task). A switch on one thread, the person's alone. */
export const ULTRA_COST = 'Ultracode: Claude splits each bigger task over many agents. More thorough, and it uses your plan or credit much faster. This thread only.';

type Who = Pick<ThreadMeta, 'side' | 'reviewOf' | 'scan' | 'reping' | 'crew'>;

/** Why the switch can't be used on this thread, or null. `kept`: an automation sends its runs to it. */
export function ultraBar(t: Who, kind: string, name: string, kept = false): string | null {
  if (kind !== 'claude') return `Ultracode runs on Claude only. ${name} has nothing like it.`;
  if (t.side) return 'A side chat works the way its thread did when it was opened.';
  if (t.reviewOf) return 'A review only reads. Ultracode is not for it.';
  if (t.scan || t.reping) return 'The app runs this thread. Ultracode is not for it.';
  if (t.crew) return "Another thread runs this one. Ultracode is not for it.";
  if (kept) return 'An automation runs in this thread. Ultracode is not for work nobody watches.';
  return null;
}

/** Whether a session opens with it. A side chat keeps what its thread had, so its request matches the thread's cached one. */
export const ultraOn = (t: Who & { ultra?: true }, kind: string, inRun: boolean): boolean => t.ultra === true && kind === 'claude' && !t.scan && !t.reping && !inRun;

/** A Workflow call's own name: from its script's `meta`, a saved workflow's name, or nothing. */
export function workflowName(i: Record<string, unknown>): string {
  const said = typeof i.name === 'string' ? i.name : typeof i.script === 'string' ? /\bname:\s*(['"`])(.*?)\1/.exec(i.script.slice(0, 2000))?.[2] : undefined;
  return (said ?? '').slice(0, 80);
}
