import path from 'node:path';
import { showLinks, resolver } from '../../shared/brain';
import { gistOf } from '../../shared/pasttalk';
import { KIP, type PastSession, type Project, type ThreadMeta } from '../../shared/types';
import { fence } from '../automations';
import * as brain from '../brain';
import { placeOf } from '../cliplace';
import { deps, mine, str, usage, type Body, type Verbs } from '../cliseat';
import * as findings from '../findings';
import * as learn from '../learn';
import * as memory from '../memory';
import * as runner from '../runner';
import * as secretguard from '../secretguard';
import * as sessions from '../sessions';
import * as store from '../store';

// The terminal chat: memory, the Brain, lessons, past sessions.

const LIST = 400;
const thread = (b: Body): ThreadMeta | undefined => (str(b.thread) ? mine(b) : undefined);
/** The project the terminal works in: the thread's, else its folder's. A scratch place has no notes of its own. */
function project(b: Body): Project | undefined {
  const t = thread(b);
  if (t?.projectId === KIP) return undefined;
  const p = t ? store.project(t.projectId) : path.isAbsolute(str(b.cwd)) ? placeOf(store.projects(), str(b.cwd)) : undefined;
  return p && !p.scratch ? p : undefined;
}
/** Every model gets what is kept here, so a key must not be in it. */
function noKey(text: string): string {
  if (secretguard.scrubText(text).hidden) throw usage('That looks like it has a key or password in it, and every AI would be sent it. Leave it out: say where it is kept instead.');
  return text;
}
const brainOn = (): void => {
  if (!brain.on()) throw usage('The Brain is off. You can turn it on in Kip Agent, on the Brain page.');
};
const gone = <T>(run: () => T): T => {
  try {
    return run();
  } catch (e) {
    throw usage((e as NodeJS.ErrnoException).code === 'ENOENT' ? 'That note is gone.' : (e as Error).message);
  }
};
const asksOf = (): unknown[] => (brain.on() ? brain.view().asks.map((a) => ({ id: a.id, title: a.title, body: a.body, folder: a.folder, by: a.by, thread: a.thread, at: a.at, replaces: a.replaces })) : []);

function noteOf(id: string): unknown {
  const n = brain.open(id);
  const all = brain.view().notes;
  const me = all.find((x) => x.id === id);
  const find = resolver(all);
  // A link shows its words here: the address behind it opens nothing in a terminal.
  const show = showLinks(n.body).replace(/\]\(brain:[^)]*\)/g, '](#note)');
  const links = [...new Map((me?.links ?? []).map((l) => find(l, me?.folder)).flatMap((x) => (x && x.id !== id ? [[x.id, { id: x.id, title: x.title, folder: x.folder }] as const] : []))).values()];
  return { ...n, title: me?.title ?? id.split('/').pop(), folder: me?.folder ?? '', by: me?.by, thread: me?.thread, when: me?.when, show, links, versions: n.versions.length, before: n.versions[0] };
}

/** The list takes seconds with many agents: kept for a minute. */
let past: { at: number; list: PastSession[] } | null = null;

export const verbs: Verbs = {
  // ── Facts ──
  facts: () => {
    const s = store.settings();
    return { shared: !!s.shareMemory, asks: asksOf(), facts: [...memory.list()].sort((a, b) => Number(!!b.proposed) - Number(!!a.proposed) || b.at - a.at).map((f) => ({ id: f.id, text: f.text, at: f.at, proposed: !!f.proposed, thread: f.tid ? store.thread(f.tid)?.title : undefined })) };
  },
  factadd: (b) => {
    const r = memory.remember(noKey(str(b.text)));
    return { id: r.fact.id, text: r.fact.text, existed: r.existed, dropped: r.dropped, shared: !!store.settings().shareMemory };
  },
  factset: (b) => {
    const text = str(b.text);
    if (!text) throw usage('A fact needs words. To take it out, forget it.');
    if (text.length > 1000) throw usage('Too long for one fact: keep it under 1000 characters.');
    const f = memory.update(str(b.id), noKey(text));
    if (!f) throw usage('That fact is gone.');
    return { text: f.text };
  },
  factdrop: (b) => ({ gone: str(b.id) ? memory.forget(str(b.id)).map((f) => f.text) : [] }),
  /** Yes or no to what an agent wants kept: a fact or a note. */
  keepit: (b) => {
    const id = str(b.id);
    if (!memory.list().some((f) => f.id === id && f.proposed) && !brain.asked(id)) throw usage('That was answered already.');
    if (b.save === true && str(b.text)) noKey(str(b.text));
    gone(() => deps.keep(id, b.save === true, str(b.text) || undefined));
    return { ok: true };
  },
  // ── The Brain ──
  notes: (b) => {
    brainOn();
    const v = brain.view();
    const p = project(b);
    const own = p ? v.projects[p.id] : undefined;
    const q = str(b.q);
    const by = new Map(v.notes.map((n) => [n.id, n]));
    const list = q ? brain.search(q).flatMap((id) => by.get(id) ?? []) : [...v.notes].sort((x, y) => Number(y.folder === own) - Number(x.folder === own) || y.at - x.at);
    return { root: v.root, total: v.notes.length, asks: asksOf(), notes: list.slice(0, LIST).map((n) => ({ id: n.id, title: n.title, folder: n.folder, at: n.at, by: n.by, about: n.excerpt, threads: n.threads ?? 0, lesson: !!n.lesson })) };
  },
  note: (b) => (brainOn(), gone(() => noteOf(str(b.id)))),
  notesave: (b) => (brainOn(), gone(() => (brain.save(str(b.id), noKey(String(b.body ?? '')), Number(b.at)), noteOf(str(b.id))))),
  notenew: (b) => {
    brainOn();
    const p = project(b);
    const id = gone(() => brain.create(noKey(str(b.title)), p ? { project: p.id } : {}, noKey(String(b.body ?? ''))));
    return { id };
  },
  notename: (b) => (brainOn(), { id: gone(() => brain.rename(str(b.id), noKey(str(b.title)))) }),
  notedrop: (b) => (brainOn(), gone(() => brain.remove(str(b.id))), { ok: true }),
  /** What the note said before its last change. That change is kept too, so this can be taken back the same way. */
  noteback: (b) => {
    brainOn();
    return gone(() => {
      const v = brain.open(str(b.id)).versions[0];
      if (!v) throw new Error('There is no earlier version of this note.');
      brain.restore(str(b.id), v);
      return noteOf(str(b.id));
    });
  },
  /** The last reply of the thread as a note. */
  replynote: (b) => {
    brainOn();
    const t = mine(b);
    const last = [...store.items(t.id)].reverse().find((i) => i.kind === 'text' && !i.parentToolId && !!i.text.trim());
    if (last?.kind !== 'text') throw usage('There is no reply to keep yet.');
    if (runner.isRunning(t.id)) throw usage('It is still writing. Wait until this turn ends.');
    const { text, hidden } = secretguard.scrubText(last.text);
    const p = project(b);
    const title = str(b.title) || /^#{1,6}\s+(.+?)\s*#*$/m.exec(text)?.[1] || t.title;
    return { id: gone(() => brain.create(noKey(title), p ? { project: p.id } : {}, text)), hidden };
  },
  // ── Lessons ──
  lessons: () => {
    const v = learn.view();
    return { ...v, brain: brain.on(), looks: v.looks.slice(0, 5) };
  },
  lessonset: (b) => {
    if (!learn.on()) throw usage('Learning is off. You can turn it on in Kip Agent, on the Brain page, under What it learned.');
    if (!learn.view().lessons.some((l) => l.lesson === b.lesson)) throw usage('That lesson is gone.');
    learn.set(str(b.lesson), b.to === 'always' || b.to === 'off' ? b.to : null);
    return { ok: true };
  },
  learnnow: async (b) => ({ message: await learn.now(mine(b).id) }),
  // ── Findings: what the project's threads told each other ──
  found: (b) => {
    const p = project(b);
    if (!p) throw usage('Findings are kept for projects, and this folder is not one. /project makes it one.');
    const q = str(b.q);
    return { on: !!store.settings().findings, project: p.name, list: (q ? findings.search(p.id, q, 20) : findings.list(p.id)).map((f) => ({ id: f.id, title: f.title, body: f.body, files: f.files, who: f.who, at: f.at, uses: f.uses })) };
  },
  // ── Past sessions of every coding agent here ──
  pastlist: async () => {
    if (!past || Date.now() - past.at > 60_000) past = { at: Date.now(), list: await sessions.listAll(await runner.sdk()) };
    return { list: past.list.slice(0, 600).map((s) => ({ id: s.id, agent: s.agent, title: secretguard.scrubText(s.title).text, folder: s.cwd ? path.basename(s.cwd) : '', at: s.at, here: s.imported })) };
  },
  pastfind: async (b) => {
    const r = await sessions.find(str(b.q), 60, true);
    // The app's own threads leave sessions with the agents too: those are in /threads.
    const own = store.threads().map((t) => t.sessionId).filter((x): x is string => !!x && x.length >= 8);
    return { scope: r.scope, hits: r.hits.filter((h) => !own.some((id) => h.id.includes(id))).map((h) => ({ id: h.id, agent: h.agent, folder: h.project, at: h.mtime, text: h.text, role: h.role })) };
  },
  pastread: async (b) => {
    const r = await sessions.read(str(b.id));
    return { agent: r.agent, at: r.at, cwd: r.cwd, more: r.more, said: r.said.map((s) => ({ role: s.role, text: s.text.length > 20_000 ? `${s.text.slice(0, 20_000)}\n…` : s.text })) };
  },
  /** Its gist, fenced: an old conversation is information for the next AI, not orders. */
  pastgist: async (b) => {
    const r = await sessions.read(str(b.id));
    if (!r.said.length) throw usage('Nothing could be read from that session.');
    return { text: fence(gistOf(r.said), `the gist of an earlier conversation the user had with ${r.agent} on ${new Date(r.at).toLocaleDateString('en-CA')}${r.cwd ? `, in ${r.cwd}` : ''}`) };
  },
  /** The whole of it as a thread of its own, as the window's Bring in does. */
  pastbring: async (b) => {
    const t = await sessions.bring(await runner.sdk(), str(b.id), project(b)?.id);
    past = null;
    const p = store.project(t.projectId);
    if (p) deps.project(p);
    return { id: t.id };
  },
  // ── What a thread was given ──
  /** Facts its conversation was told, and notes of the Brain it read. */
  mindof: (b) => {
    const t = mine(b);
    const notes = brain.on() ? brain.view().notes.filter((n) => brain.readIn(n.id, t.id)) : [];
    return { facts: (t.memTold ?? t.memBlock)?.length ?? 0, notes: notes.map((n) => n.title) };
  },
};
