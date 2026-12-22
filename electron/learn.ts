import crypto from 'node:crypto';
import path from 'node:path';
import { app } from 'electron';
import { digest, HOLD, judge, offered, outcome, parseReview, REVIEW_SYSTEM, sides, signalsOf, typed, worth, type LearnLook, type LearnView, type LessonState, type Trial } from '../shared/learn';
import { KIP, type ThreadMeta } from '../shared/types';
import { fence } from './automations';
import * as brain from './brain';
import * as bus from './bus';
import * as safefile from './safefile';
import * as secretguard from './secretguard';
import * as skillfiles from './skillfiles';
import * as store from './store';
import { testEnv } from './testenv';

// Learning. When a piece of
// work went wrong and was put right, or took long and worked, one call to the text model writes down how to do that kind
// of work next time: a note in the Brain, which any agent on any model gets when a new thread asks for the same thing.
//
// What Hermes Agent (Nous Research, MIT) does and this keeps: the look back after the work, changing a lesson rather
// than piling up new ones, never deleting. What is different: the app decides by itself, for nothing, whether there is
// anything to learn; and each lesson is on trial. One fitting thread in three does without it, and what the person's
// corrections and the project's checks say on both sides decides whether it stays.

const MAX_DAY = 20;
const MAX_FOLDER = 40;
const LOOKS = 40;
const ROWS = 4000;
/** Quiet this long after a turn: the person may still be about to say what was wrong. */
const WAIT = (): number => Number(testEnv('KRYPT_LEARN_WAIT')) || 90_000;

export interface Deps {
  ask(tid: string, system: string, prompt: string): Promise<string>;
  /** Why this thread's words may not go to the model that would read them. */
  barred(meta: ThreadMeta): string | null;
  isRunning(tid: string): boolean;
  inRun(tid: string): boolean;
  capped(): string | null;
  changed(): void;
}
let deps: Deps;

interface Saved {
  /** What the person set, by lesson. */
  set: Record<string, 'always' | 'off'>;
  trials: Trial[];
  /** The last item already looked at, by thread. */
  upTo: Record<string, string>;
  looks: LearnLook[];
  day: { date: string; n: number };
  /** Lessons the person took out: not to be written again. */
  gone: string[];
}
const file = (): string => path.join(app.getPath('userData'), 'data', 'learn.json');
let data: Saved | null = null;
const get = (): Saved => (data ??= { set: {}, trials: [], upTo: {}, looks: [], day: { date: '', n: 0 }, gone: [], ...safefile.readJson<Partial<Saved>>(file(), {}, (m) => bus.log('warn', m)) });
function put(p: Partial<Saved>): void {
  data = { ...get(), ...p };
  safefile.writeJson(file(), data);
  deps.changed();
}

export const on = (): boolean => brain.on() && store.settings().learn !== false;
const today = (): string => new Date().toLocaleDateString('en-CA');
const spentToday = (): number => (get().day.date === today() ? get().day.n : 0);
const stamp = (body: string): string => crypto.createHash('sha1').update(body.trim()).digest('hex').slice(0, 10);
const plain = (t: ThreadMeta | undefined): t is ThreadMeta => !!t && t.projectId !== KIP && !t.scan && !t.side && !t.reviewOf && !t.reping && !t.crew && !deps.inRun(t.id);

function stateOf(l: brain.LessonNote): LessonState {
  return get().set[l.lesson] ?? judge(sides(get().trials.filter((r) => r.lesson === l.lesson && r.v === stamp(l.body))));
}

export function init(d: Deps): void {
  deps = d;
  brain.onLessons({
    // A new thread's first message fits these lessons. Which does it get?
    choose: (meta, fits) => {
      if (!on()) return [];
      const rows: Trial[] = [];
      const give: string[] = [];
      for (const l of fits) {
        const s = stateOf(l);
        if (!offered(s)) continue;
        const given = s !== 'trying' || Math.random() >= HOLD;
        if (given) give.push(l.lesson);
        if (s === 'trying' && plain(meta)) rows.push({ lesson: l.lesson, v: stamp(l.body), tid: meta.id, at: Date.now(), given });
      }
      if (rows.length) put({ trials: [...get().trials, ...rows].slice(-ROWS) });
      return give;
    },
    open: (l) => on() && offered(stateOf(l)),
    locked: (l) => get().set[l.lesson] === 'always',
    gone: (title) => put({ gone: [...get().gone.filter((t) => t !== title), title].slice(-40) }),
  });
}

const timers = new Map<string, NodeJS.Timeout>();
let queue: Promise<unknown> = Promise.resolve();

export function onTurn(tid: string): void {
  if (!plain(store.thread(tid))) return;
  score(tid);
  if (on()) arm(tid, WAIT());
}
function arm(tid: string, ms: number): void {
  clearTimeout(timers.get(tid));
  timers.set(tid, setTimeout(() => {
    timers.delete(tid);
    // Its next turn's end comes back here.
    if (deps.isRunning(tid)) return;
    if (store.thread(tid)?.check?.status === 'running') return arm(tid, 15_000);
    score(tid);
    queue = queue.then(() => look(tid)).catch((e: Error) => bus.log('warn', `learn: ${e.message}`));
  }, ms));
}
export function onThreadRemoved(tid: string): void {
  clearTimeout(timers.get(tid));
  timers.delete(tid);
  if (get().upTo[tid]) {
    const { [tid]: _x, ...upTo } = get().upTo;
    put({ upTo });
  }
}
export function shutdown(): void {
  for (const t of timers.values()) clearTimeout(t);
}

/** How the thread's first task went, on the lessons it was given or did without. */
function score(tid: string): void {
  if (!get().trials.some((r) => r.tid === tid)) return;
  const o = outcome(store.items(tid));
  if (!o) return;
  // It looked up the very lesson it was to do without: it counts for neither side.
  const peeked = new Set(brain.lessons().filter((l) => brain.readIn(l.id, tid)).map((l) => l.lesson));
  put({ trials: get().trials.filter((r) => r.tid !== tid || r.given || !peeked.has(r.lesson)).map((r) => (r.tid === tid ? { ...r, ...o } : r)) });
}

/** The look back. `asked`: the person typed /learn, so it need not be worth it by the app's own signs. */
async function look(tid: string, asked = false): Promise<string> {
  const meta = store.thread(tid);
  if (!plain(meta) || !on()) return 'There is nothing to learn from in this kind of thread.';
  const items = store.items(tid);
  const at = asked ? -1 : items.findIndex((i) => i.id === get().upTo[tid]);
  const part = items.slice(at + 1);
  if (!part.some(typed) || !part.some((i) => i.kind === 'result')) return 'Nothing has been finished here yet.';
  const why = asked ? 'You asked' : worth(signalsOf(part, at < 0));
  if (!why) return '';
  const no = deps.capped() ?? deps.barred(meta) ?? (spentToday() >= MAX_DAY ? `It has looked back ${MAX_DAY} times today, which is the most.` : null);
  const upTo = { ...get().upTo, [tid]: items[items.length - 1].id };
  const note = (l: Partial<LearnLook>): void => put({ looks: [{ at: Date.now(), tid, title: meta.title, why, wrote: [], ...l }, ...get().looks].slice(0, LOOKS) });
  if (no) {
    // Left unread, so that it is looked at once there is room again and the thread goes on.
    if (get().looks[0]?.error !== no) note({ error: no });
    return no;
  }
  put({ upTo, day: { date: today(), n: spentToday() + 1 } });
  const kept = brain.lessonsFor(meta);
  const had = new Set(get().trials.filter((r) => r.tid === tid && r.given).map((r) => r.lesson));
  const inPlay = kept.filter((l) => had.has(l.lesson) || brain.readIn(l.id, tid));
  const prompt = [
    fence(secretguard.scrubText(digest(part)).text, 'the record of the work'),
    kept.length ? fence(kept.slice(0, 60).map((l) => `- ${l.title}: when ${l.when}`).join('\n'), 'the lessons already kept') : 'No lesson is kept yet.',
    ...(inPlay.length ? [fence(inPlay.map((l) => `# ${l.title}\n${l.body}`).join('\n\n'), 'the lessons this agent had while it worked. Where the record shows one to be wrong or short of a step, change it')] : []),
    ...(get().gone.length ? [fence(get().gone.join('\n'), 'lessons the person threw out. Do not write these again')] : []),
    'Now the JSON.',
  ].join('\n\n');
  let out: string;
  try {
    out = await deps.ask(tid, REVIEW_SYSTEM, prompt);
  } catch (e) {
    note({ error: (e as Error).message.slice(0, 200) });
    return `The model could not look back: ${(e as Error).message.slice(0, 200)}`;
  }
  const got = parseReview(out);
  if (!got) {
    note({ error: 'The model did not answer in the form asked for.' });
    return 'The model did not answer in a form the app can read. Another text model may do better (Settings, General).';
  }
  const wrote: string[] = [];
  const now = store.thread(tid);
  for (const l of now ? got : []) {
    const old = kept.find((k) => k.title.toLowerCase() === (l.changes ?? l.title).toLowerCase());
    if (!old && l.changes) continue;
    // The person said "always use this one": its words are theirs.
    if (old && get().set[old.lesson] === 'always') continue;
    if (!old && (get().gone.some((t) => t.toLowerCase() === l.title.toLowerCase()) || kept.length >= MAX_FOLDER)) continue;
    try {
      const id = brain.learn(now!, { title: old?.title ?? l.title, when: l.when, body: l.steps, person: l.about === 'person', why, ...(old ? { change: old.id } : {}) });
      if (id) wrote.push(id);
    } catch (e) {
      bus.log('info', `learn: left one out: ${(e as Error).message}`);
    }
  }
  note({ wrote });
  return wrote.length ? `Written down: ${wrote.map((w) => w.split('/').pop()).join(', ')}.` : 'It found nothing worth keeping for next time.';
}

/** /learn: look back over the whole thread now. */
export function now(tid: string): Promise<string> {
  if (!on()) return Promise.resolve('Learning is off. Turn it on in the Brain, under What it learned.');
  if (deps.isRunning(tid)) return Promise.resolve('Wait until this turn ends.');
  const run = queue.then(() => look(tid, true));
  queue = run.catch(() => undefined);
  return run;
}

export function view(): LearnView {
  const { trials, looks } = get();
  return {
    on: on(),
    today: spentToday(),
    max: MAX_DAY,
    looks,
    lessons: brain
      .lessons()
      .map((l) => ({ note: l.id, title: l.title, when: l.when, lesson: l.lesson, state: stateOf(l), ...sides(trials.filter((r) => r.lesson === l.lesson && r.v === stamp(l.body))), from: l.thread, because: l.because, at: l.at }))
      .sort((a, b) => b.at - a.at),
  };
}
/** The person's own word on a lesson. Null: let the count decide. */
export function set(lesson: string, to: 'always' | 'off' | null): LearnView {
  const { [lesson]: _x, ...rest } = get().set;
  put({ set: to === 'always' || to === 'off' ? { ...rest, [lesson]: to } : rest });
  return view();
}
/** What the person showed or wrote themselves: always used, never tested or rewritten. */
export function teach(o: { title: string; when: string; body: string }): LearnView {
  if (!on()) throw new Error('The Brain or learning is off. Turn it on first.');
  return set(brain.teach(o), 'always');
}
/** The lesson as a skill file of the person's own, to use by name or share. */
export function asSkill(lesson: string): string {
  const l = brain.lessons().find((x) => x.lesson === lesson);
  if (!l) throw new Error('That lesson is gone.');
  const name = l.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  if (!name) throw new Error('Give it a name with letters in it first.');
  if (skillfiles.read('', name)) throw new Error(`You already have a skill called ${name}.`);
  const err = skillfiles.save({ where: '', name, description: `Use when ${l.when}`, body: l.body });
  if (err) throw new Error(err);
  return name;
}
