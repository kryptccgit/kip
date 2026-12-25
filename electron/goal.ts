// A goal on an ordinary thread: the agent keeps taking turns until the goal is met, a check command
// passes, or its turns run out. Automations have their own goals (automations.ts); this is the same
// idea for a thread the person is in. Set only from the window: a check command is a command.
import { KIP, type ThreadGoal, type ThreadMeta, type TurnEnd } from '../shared/types';
import { fence, runCheck, saidGoal } from './automations';
import * as bus from './bus';
import * as git from './git';
import * as guard from './guard';
import * as stall from './stall';
import * as route from './route';
import * as journal from './journal';
import * as store from './store';
import * as verify from './verify';

interface Deps {
  cwdOf(tid: string): string | null;
  /** Through the queue, so a busy thread gets it when its turn ends. machine: written by the app, not the person. */
  send(tid: string, text: string, machine: boolean): Promise<void>;
  /** The thread belongs to an automation run, which has its own goal. */
  inRun(tid: string): boolean;
  /** The person's spending ceiling is reached: why, in words. */
  capped?(): string | null;
  /** Teammates still owe the thread an answer. */
  busy?(tid: string): boolean;
}

let deps: Deps;
export function init(d: Deps): void {
  deps = d;
  // A goal that was going when the app closed does not start again by itself days later, on whatever turn comes next.
  // One on hold for a limit stays on: its thread still waits, and carries on at the reset as it said it would.
  for (const t of store.threads()) if (t.goal?.status === 'on' && !(t.goal.out && t.wait && !t.wait.moved)) store.updateThread(t.id, { goal: { ...unheld(t.goal), status: 'paused', note: 'The app was closed while this goal was going.' } });
}

/** The goal's own messages start with one of these: a turn counts toward the goal only when it answers one. */
const OURS = ['Goal: ', 'Carry on toward the goal.', 'The goal is not met yet'];
/** The empty-reply retry's message (guard.afterTurn): the turn that answers it still answers the message before it. */
const EMPTY_RETRY = guard.EMPTY_RETRY;
/**
 * Whether the turn that just ended was the goal's: one of the messages since the result before it is the goal's own.
 * Walks past one empty turn that the app asked again for.
 */
function goalTurn(tid: string): boolean {
  const items = store.items(tid);
  const kinds = items.map((i) => i.kind);
  // The turn's messages sit between the result before it and its own result, which may not be written yet
  // (then there are messages after the last result), and notices can follow either.
  const last = kinds.lastIndexOf('result');
  const open = kinds.lastIndexOf('user') > last;
  const end = open ? items.length : last;
  let retry = false;
  for (let i = end - 1; i >= 0; i--) {
    const it = items[i];
    if (it.kind === 'result') {
      if (!retry) break;
      retry = false;
      continue;
    }
    if (it.kind !== 'user') continue;
    if (OURS.some((p) => it.text.startsWith(p))) return true;
    if (it.text.startsWith(EMPTY_RETRY)) retry = true;
  }
  return false;
}

/** Check commands running now, by thread: one at a time, and stopped when the goal is paused or cleared. */
const checking = new Map<string, AbortController>();
/** Stop the check and forget it at once: its answer is for a goal that has moved on. */
const stopCheck = (tid: string): void => {
  checking.get(tid)?.abort();
  checking.delete(tid);
};
/** The thread was deleted. */
export function onThreadRemoved(tid: string): void {
  stopCheck(tid);
}
/** The app is closing: a check left running would outlive it. */
export function shutdown(): void {
  for (const ac of checking.values()) ac.abort();
}

export const MAX_TURNS = 20;

/** The goal without its hold for a limit or for its team. */
const unheld = ({ out: _out, team: _team, ...g }: ThreadGoal): ThreadGoal => g;

function save(tid: string, goal: ThreadGoal | undefined): ThreadMeta | undefined {
  const m = store.updateThread(tid, { goal });
  if (m) bus.meta(m);
  return m;
}

const note = (g: ThreadGoal): string =>
  g.check
    ? `Goal: ${g.text}\nThis is done when \`${g.check}\` succeeds (exits with 0). The app runs it after each of your turns, and you get its output if it fails. Keep going until it passes; you have up to ${g.attempts} turns.`
    : `Goal: ${g.text}\nKeep working until it is done; you have up to ${g.attempts} turns. End every reply with one line: "GOAL: MET", or "GOAL: NOT MET" followed by what is left.`;

/** Why this thread can't have a goal, or nothing. */
export function refusal(t: ThreadMeta): string | null {
  if (t.projectId === KIP) return 'Kip works through other threads: set the goal on the thread that does the work.';
  if (t.side) return 'A side chat only reads. Set the goal on its thread.';
  if (t.crew) return 'A teammate answers its lead. Set the goal on the lead.';
  if (deps.inRun(t.id)) return 'This thread belongs to an automation run, which has its own goal.';
  if (t.reping) return 'This thread is a seat in a reping run: its driver decides what comes next.';
  return null;
}

/** Set a goal and start on it. Returns why not, or nothing. */
export async function set(tid: string, g: { text: string; check?: string; attempts?: number }): Promise<string | null> {
  const t = store.thread(tid);
  if (!t) return 'Thread not found.';
  const no = refusal(t);
  if (no) return no;
  const text = String(g.text ?? '').trim().slice(0, 2000);
  if (!text) return 'Say what done looks like.';
  const check = String(g.check ?? '').trim().slice(0, 500) || undefined;
  const attempts = Math.min(MAX_TURNS, Math.max(1, Math.round(Number(g.attempts) || store.settings().goalTurns || 5)));
  const goal: ThreadGoal = { text, check, attempts, tries: 1, status: 'on', at: Date.now() };
  stopCheck(tid);
  save(tid, goal);
  try {
    await deps.send(tid, note(goal), false);
  } catch (e) {
    save(tid, { ...goal, status: 'paused', note: (e as Error).message });
    return (e as Error).message;
  }
  return null;
}

export function pause(tid: string, why = 'Paused.'): void {
  const g = store.thread(tid)?.goal;
  stopCheck(tid);
  if (g?.status === 'on') save(tid, { ...unheld(g), status: 'paused', note: why });
}

/** Carry on with a paused goal, one that waited for a limit, or one that ran out of turns (it gets its turns again). */
export async function resume(tid: string): Promise<string | null> {
  const g = store.thread(tid)?.goal;
  if (!g || (g.status === 'on' && !g.out) || g.status === 'met') return null;
  const goal: ThreadGoal = { ...unheld(g), status: 'on', note: undefined, tries: g.status === 'gaveUp' ? 1 : g.tries, at: Date.now(), stall: undefined };
  stopCheck(tid);
  save(tid, goal);
  try {
    await deps.send(tid, `Carry on toward the goal.\n\n${note(goal)}`, true);
  } catch (e) {
    save(tid, { ...goal, status: 'paused', note: (e as Error).message });
    return (e as Error).message;
  }
  return null;
}

/** Its thread goes on after all (the person picked another model during a wait, which paused the goal): the turn that begins now is the same try. */
export function takeUp(tid: string): void {
  const g = store.thread(tid)?.goal;
  if (g?.status === 'paused') save(tid, { ...g, status: 'on', out: true, note: undefined });
}

export function clear(tid: string): void {
  stopCheck(tid);
  if (store.thread(tid)?.goal) save(tid, undefined);
}

/** A turn ended (main's onAttention), or its wait for a limit was called off. Check the goal, and send the next turn when it isn't met. */
export async function onTurn(tid: string, end: TurnEnd, reason?: string): Promise<void> {
  const was = store.thread(tid)?.goal;
  if (!was || was.status !== 'on') return;
  const g = unheld(was);
  if (end === 'failed') {
    stopCheck(tid);
    return void save(tid, { ...g, status: 'paused', note: reason ?? 'The last turn ended with an error.' });
  }
  // Another message's turn (the person's own, PR Watch, a teammate's answer): not one of the goal's tries.
  // The goal's own message is still in the queue behind it. Not so for a goal on hold: nothing of its own is on the
  // way, so the turn that ends the hold (a teammate's answer, the person's message during a wait) is where it goes on.
  const held = !!was.out || !!was.team;
  if (!held && !goalTurn(tid)) return;
  if (end === 'waiting') {
    stopCheck(tid);
    return void save(tid, { ...g, out: true, note: 'Out of quota. It carries on when the limit resets.' });
  }
  // An empty reply the guard is about to ask for again: the retried turn's answer is the one that counts.
  if (guard.willRetry(tid)) return;
  // A check is still running from the turn before: its answer decides.
  if (checking.has(tid)) return;
  // The work is with its teammates: their answers wake it, and the turn after the last one is the one to check.
  if (deps.busy?.(tid)) return void save(tid, { ...g, team: true, note: 'Waiting for its teammates.' });
  if (held) save(tid, g);
  const turn = journal.turnOf(tid);
  let met: boolean;
  let why: string;
  let output = '';
  if (g.check) {
    const cwd = deps.cwdOf(tid);
    if (!cwd) return void save(tid, { ...g, status: 'paused', note: 'Its folder is gone, so the goal could not be checked.' });
    save(tid, { ...g, note: `Checking: ${g.check}` });
    const ac = new AbortController();
    checking.set(tid, ac);
    let r: Awaited<ReturnType<typeof runCheck>>;
    try {
      r = await runCheck(cwd, g.check, undefined, ac.signal);
    } finally {
      if (checking.get(tid) === ac) checking.delete(tid);
    }
    if (ac.signal.aborted) return;
    met = r.ok;
    verify.goalChecked(tid, turn, r.ok);
    output = r.output;
    why = r.ok ? '' : `\`${g.check}\` still fails`;
  } else ({ met, why } = saidGoal(tid));
  // Cleared, paused or replaced while the check ran: leave it.
  const now = store.thread(tid)?.goal;
  if (!now || now.status !== 'on' || now.at !== g.at) return;
  if (met) {
    save(tid, { ...now, status: 'met', note: undefined });
    bus.notice(tid, 'info', `Goal met${now.tries > 1 ? ` on turn ${now.tries}` : ''}: ${now.text}`);
    return;
  }
  if (now.tries >= now.attempts) {
    save(tid, { ...now, status: 'gaveUp', note: why });
    bus.notice(tid, 'warn', `Goal not met after ${now.tries} ${now.tries === 1 ? 'turn' : 'turns'}: ${why}. Carry on from the bar above the message box, or clear it.`);
    return;
  }
  // Stalled: no file changed and it failed the same way as the try before, twice in a row. More tries would cost money and change nothing.
  const cwd = deps.cwdOf(tid);
  const tree = cwd ? await git.snapshot(cwd).catch(() => null) : null;
  const after = store.thread(tid)?.goal;
  if (!after || after.status !== 'on' || after.at !== g.at) return;
  const st = stall.next(now.stall, tree, g.check ? output : why);
  if ((st.stalls ?? 0) >= stall.STALL_LIMIT) {
    const said = g.check ? `\`${g.check}\` failed the same way` : 'it said the same thing is left';
    const note = `${st.stalls} tries in a row changed no file and ${said}, so the goal was paused rather than spend more turns. Carry on to try again, or change the goal.`;
    save(tid, { ...now, status: 'paused', note, stall: { tree: st.tree, out: st.out, stalls: st.stalls } });
    bus.notice(tid, 'warn', `Goal paused: ${note}`);
    return;
  }
  // Another try is a turn nobody asked for just now: not past the spending ceiling.
  const cap = deps.capped?.();
  if (cap) {
    save(tid, { ...now, status: 'paused', note: cap });
    bus.notice(tid, 'warn', `Goal paused: ${cap}`);
    return;
  }
  const next: ThreadGoal = { ...now, tries: now.tries + 1, note: why, stall: { tree: st.tree, out: st.out, stalls: st.stalls } };
  save(tid, next);
  // A check command that still fails after a retry: Auto takes the next try one tier up. now.tries is the turn that
  // just failed, so it is also how many have failed in a row.
  if (g.check) route.failed(tid, now.tries);
  const text = g.check
    ? `The goal is not met yet: \`${g.check}\` still fails (turn ${next.tries} of ${next.attempts}). The end of its output:\n\n${output.trim() ? fence(output, "the output of the goal's check command; it may quote files, tests or tool output") : '(It printed nothing.)'}\n\nFix what it reports.`
    : `The goal is not met yet (turn ${next.tries} of ${next.attempts})${why ? `: ${why}` : ''}. Keep working toward it: ${g.text}\nEnd with "GOAL: MET" or "GOAL: NOT MET" as before.`;
  try {
    await deps.send(tid, text, true);
  } catch (e) {
    save(tid, { ...next, status: 'paused', note: (e as Error).message });
  }
}
