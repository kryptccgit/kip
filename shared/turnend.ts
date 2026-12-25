import type { Item, ThreadMeta, TurnEnd } from './types';

/**
 * How a turn ended, for whoever waits on the thread. 'waiting': it hit a limit and the thread carries on by itself.
 * Not when the person picked another model meanwhile (`moved`: no timer runs) or pressed Stop: nothing comes by itself then.
 */
export function endOf(ok: boolean, wait: ThreadMeta['wait'], stopped: boolean): TurnEnd {
  return ok ? 'done' : wait && !wait.moved && !stopped ? 'waiting' : 'failed';
}

/** It waits for a limit and a timer carries it on. Not once the person picked another model meanwhile (`moved`): then it waits for their press. */
export const waits = (t: { wait?: ThreadMeta['wait'] } | undefined): boolean => !!t?.wait && !t.wait.moved;

/** A time a wait ends, as people read it. With the weekday: a weekly limit can be days off. */
export const whenAt = (t: number): string => new Date(t).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });

/** What the app says when it sends a thread on with work a turn did not finish. runner.ts sends these; askedAt knows a carry-on by them. */
export const CARRY_ON = {
  reset: 'The usage limit that stopped you has reset. Carry on with the task from where it stopped.',
  now: 'Carry on with the task from where the usage limit stopped it.',
  model: 'The model you were on ran out partway through, so you are on another one now. Carry on with the task from where it stopped.',
  agent: 'The agent you take over from ran out partway through. Carry on with the task from where it stopped.',
} as const;
/** The same, and the starts of the others: after a close (main.ts), a lost conversation (runner.ts) and an empty reply (guard.ts). */
const GOES_ON = [...Object.values(CARRY_ON), 'The app closed while you were working on this', 'The last message was:', 'The last messages were:', 'Your last reply came back empty.'];
export const carriesOn = (text: string): boolean => GOES_ON.some((s) => text.startsWith(s));

/**
 * Where the message is that the newest turn answers: past the app's own carry-ons, because such a turn finishes the work
 * asked for before it. Any other message of the app's (mail from a thread, a teammate's answer) is a request of its own. -1: none.
 */
export function askedAt(items: readonly Item[]): number {
  const kinds = items.map((i) => i.kind);
  let at = kinds.lastIndexOf('user');
  for (;;) {
    const it = items[at];
    const before = at > 0 ? kinds.lastIndexOf('user', at - 1) : -1;
    if (before < 0 || it.kind !== 'user' || !it.machine || !carriesOn(it.text)) return at;
    at = before;
  }
}
