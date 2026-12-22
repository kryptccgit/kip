// One Brain on linked computers. On for a link only when the person turned it on at
// both ends: each end then lets the other read its notes and Kip's remembered facts, and fetches what it lacks. Nothing
// is pushed and nothing is written from outside: each computer changes only its own files (shared/brainsync.ts decides).
// A note that holds a key or a token stays where it is.
import crypto from 'node:crypto';
import path from 'node:path';
import { app } from 'electron';
import { goneSince, plan, stamps, type Stamps } from '../shared/brainsync';
import type { BrainShare, LinkPeer } from '../shared/types';
import * as brain from './brain';
import * as bus from './bus';
import * as memory from './memory';
import * as safefile from './safefile';

type Call = (method: 'GET' | 'POST', path: string, data?: unknown, ms?: number) => Promise<Record<string, unknown>>;
interface Kept {
  notes: Record<string, string>;
  facts: Record<string, string>;
  at?: number;
  took?: number;
  error?: string;
  /** The Brain folder `notes` is about. */
  root?: string;
}
const MAX = 3000;
const MAX_FACT = 1000;
const BATCH = 15;

const file = (): string => path.join(app.getPath('userData'), 'data', 'brain-sync.json');
let data: Record<string, Kept> | null = null;
const get = (): Record<string, Kept> => (data ??= safefile.readJson<Record<string, Kept>>(file(), {}, (m) => bus.log('warn', m)));
const put = (id: string, k: Kept | null): void => {
  const { [id]: _was, ...rest } = get();
  data = k ? { ...rest, [id]: k } : rest;
  safefile.writeJson(file(), data);
};
/**
 * With another Kip Agent folder picked, the notes agreed on are in the old one: in the new one they are missing, not
 * removed, and the other computer must not throw its own away. Facts are not kept in that folder.
 */
const of = (id: string): Kept => {
  const k = get()[id] ?? { notes: {}, facts: {} };
  return k.root && k.root !== brain.root() ? { ...k, notes: {} } : k;
};
export const forget = (id: string): void => void (get()[id] && put(id, null));

const sha = (t: string): string => crypto.createHash('sha256').update(t).digest('hex');
let scrub: (t: string) => string = (t) => t;
export const init = (clean: (t: string) => string): void => void (scrub = clean);

/** Hashed again only when the note changed. `ok`: it holds no key, so it may leave. */
const hashed = new Map<string, { at: number; h: string; ok: boolean }>();
interface Mine {
  id: string;
  h: string;
  at: number;
  ok: boolean;
}
function mine(): Record<string, Mine> {
  const out: Record<string, Mine> = {};
  for (const n of brain.syncList()) {
    const k = n.id.toLowerCase();
    let had = hashed.get(k);
    if (!had || had.at !== n.at) {
      const t = brain.syncText(n.id);
      if (t === null) continue;
      had = { at: n.at, h: sha(t), ok: scrub(t) === t };
      hashed.set(k, had);
    }
    out[k] = { id: n.id, h: had.h, at: Math.round(n.at), ok: had.ok };
  }
  return out;
}
const factKey = (t: string): string => sha(t.trim().replace(/\s+/g, ' ').toLowerCase());
const facts = (): Record<string, { id: string; text: string; h: string; at: number }> =>
  Object.fromEntries(memory.confirmed().map((f) => [factKey(f.text), { id: f.id, text: f.text, h: factKey(f.text), at: f.at }]));

// ── Asked by the other computer ─────────────────────────────────────────────
export function index(peer: LinkPeer): Record<string, unknown> {
  const m = mine();
  const f = facts();
  const was = of(peer.id);
  return {
    notes: Object.values(m).filter((n) => n.ok).map(({ id, h, at }) => ({ id, h, at })),
    // Of a note kept back since, the other computer keeps the copy it has: it is not gone.
    gone: goneSince(m, was.notes),
    facts: Object.values(f).map((x) => x.text).filter((t) => scrub(t) === t),
    factsGone: goneSince(f, was.facts),
  };
}
export function notes(ids: unknown): Array<{ id: string; text: string; at: number }> {
  const m = mine();
  return (Array.isArray(ids) ? ids : []).slice(0, BATCH).flatMap((id) => {
    const n = typeof id === 'string' ? m[id.toLowerCase()] : undefined;
    const text = n?.ok ? brain.syncText(n.id) : null;
    // Looked at again: it may have changed since it was hashed.
    return n && text !== null && scrub(text) === text ? [{ id: n.id, text, at: n.at }] : [];
  });
}

// ── Fetching from the other computer ─────────────────────────────────────────
const going = new Map<string, Promise<void>>();
export function pull(peer: LinkPeer, call: Call): Promise<void> {
  const had = going.get(peer.id);
  if (had) return had;
  const p = run(peer, call)
    .catch((e) => {
      const error = String((e as Error).message).slice(0, 300);
      if (of(peer.id).error !== error) bus.log('warn', `Sharing the Brain with ${peer.name}: ${error}`);
      put(peer.id, { ...of(peer.id), error, root: brain.root() });
    })
    .finally(() => going.delete(peer.id));
  going.set(peer.id, p);
  return p;
}
/** Names this computer can't have, said once in the log and not fetched again every minute. */
const odd = new Set<string>();
async function run(peer: LinkPeer, call: Call): Promise<void> {
  if (!brain.on()) return;
  const root = brain.root();
  const r = await call('GET', '/link/brain', undefined, 30_000);
  // Another Kip Agent folder was picked meanwhile: the next look starts over with that one. Nothing of this one is kept.
  if (brain.root() !== root) return;
  const theirs = stamps(r.notes, MAX);
  const strings = (v: unknown): string[] => (Array.isArray(v) ? v : []).filter((x): x is string => typeof x === 'string').slice(0, MAX);
  const was = of(peer.id);
  const start = mine();
  const p = plan(start as Stamps, theirs, strings(r.gone), was.notes);
  let took = 0;
  const take = p.take.filter((k) => {
    if (brain.holds(theirs[k].id)) return true;
    if (!odd.has(k)) bus.log('warn', `Sharing the Brain: ${theirs[k].id} was left out. This computer can't have a file of that name.`);
    odd.add(k);
    return false;
  });
  for (let i = 0; i < take.length; i += BATCH) {
    const part = take.slice(i, i + BATCH);
    const got = await call('POST', '/link/brain/notes', { ids: part.map((k) => theirs[k].id) }, 60_000);
    if (brain.root() !== root) return;
    for (const x of Array.isArray(got.notes) ? (got.notes as Array<Record<string, unknown>>) : []) {
      const k = typeof x?.id === 'string' ? x.id.toLowerCase() : '';
      if (!part.includes(k) || typeof x.text !== 'string') continue;
      const now = mine();
      // Written here while it was being fetched: left for the next look.
      if (now[k]?.h !== start[k]?.h) continue;
      try {
        brain.syncPut(now[k]?.id ?? theirs[k].id, x.text, theirs[k].at);
        p.base[k] = sha(x.text);
        took++;
      } catch (e) {
        bus.log('warn', `Sharing the Brain: ${theirs[k].id} was left out. ${(e as Error).message}`);
      }
    }
  }
  const here = mine();
  for (const k of p.drop) if (here[k] && here[k].h === was.notes[k]) brain.remove(here[k].id);

  // Facts have no text to change: a reworded one is one gone and one new.
  const mineF = facts();
  const said = new Map(strings(r.facts).filter((t) => t.trim() && t.length <= MAX_FACT).map((t) => [factKey(t), t]));
  const f = plan(mineF, Object.fromEntries([...said.keys()].map((k) => [k, { h: k, at: 1 }])), strings(r.factsGone), was.facts);
  for (const k of f.take) {
    // A full list would push out an old fact here, and that would then look removed there.
    if (memory.full()) break;
    memory.remember(said.get(k)!);
    f.base[k] = k;
    took++;
  }
  for (const k of f.drop) memory.forget(mineF[k].id);
  put(peer.id, { notes: p.base, facts: f.base, at: Date.now(), took: (was.took ?? 0) + took, root });
  if (took || p.drop.length || f.drop.length) bus.log('info', `Shared Brain, ${peer.name}: ${took} came here, ${p.drop.length + f.drop.length} removed here.`);
}
export function share(peer: LinkPeer): BrainShare {
  const k = of(peer.id);
  const held = peer.brain ? Object.values(mine()).filter((n) => !n.ok).length : 0;
  return { on: !!peer.brain, at: k.at, took: k.took ?? 0, held, error: k.error, busy: going.has(peer.id) };
}
