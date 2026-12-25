// The rules of a Kip job (electron/kipwork.ts keeps the jobs and wakes Kip).
import type { KipJob, TurnEnd } from './types';

/** A wait longer than this is worth a word to whoever waits for the answer (Kip, a team's lead). */
export const LONG_WAIT_MS = 30 * 60_000;
/** Times Kip may send one task on, and hear its answer, without a word from the person. */
export const MAX_ASKS = 3;

type Task = KipJob['tasks'][number];
/** Kip heard of this wait: `at` stays when he did, so a later one of the same task is not told again. */
const told = (t: Task): boolean => (t.waitsUntil ?? 0) - (t.at ?? Infinity) > LONG_WAIT_MS;

/** A task's turn ended: written on the job. 'settled': every task is in. 'told-wait': Kip should hear that it waits. */
export function endTask(j: KipJob, tid: string, end: TurnEnd, o: { answer?: string; why?: string; until?: number; now: number }): 'none' | 'told-wait' | 'settled' {
  // A task that is in stays as it is: the person may go on talking in its thread.
  const t = j.tasks.find((x) => x.tid === tid && x.status === 'working');
  if (j.status !== 'working' || !t) return 'none';
  t.why = o.why;
  if (end === 'waiting') {
    const heard = told(t);
    t.waitsUntil = o.until;
    if (!heard) t.at = o.now;
    return !heard && told(t) ? 'told-wait' : 'none';
  }
  const ok = end === 'done';
  t.status = ok ? 'done' : 'failed';
  t.answer = o.answer || (ok ? '(no text answer)' : '(no answer)');
  t.at = o.now;
  delete t.waitsUntil;
  return allIn(j) ? 'settled' : 'none';
}

export const allIn = (j: KipJob): boolean => j.tasks.every((x) => x.status !== 'working');

/** Kip writes to a task's thread. 'back': its next answer comes to him as a job message. 'full': not any more, until the person has a word. */
export function reopenTask(j: KipJob, tid: string): 'none' | 'back' | 'full' {
  const t = j.tasks.find((x) => x.tid === tid);
  if (!t || j.status === 'stopped') return 'none';
  if (t.status === 'working') return 'back';
  if ((t.asks ?? 0) >= MAX_ASKS) return 'full';
  t.asks = (t.asks ?? 0) + 1;
  t.status = 'working';
  delete t.why;
  delete t.at;
  j.status = 'working';
  return 'back';
}

/** The last `max` characters of an answer, and how many before them are left out. */
export function keepEnd(text: string, max: number): { text: string; missing: number } {
  const missing = Math.max(0, text.length - max);
  return { text: text.slice(missing), missing };
}
/** The same as one text that says what is missing. An answer's end holds what came of it. `where`: how to get the rest. */
export function endPart(text: string, max: number, where: string): string {
  const k = keepEnd(text, max);
  return k.missing ? `(The first ${k.missing.toLocaleString('en-US')} characters are left out: ${where}.)\n${k.text}` : text;
}
