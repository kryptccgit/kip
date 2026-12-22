import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { ActivityEntry, Item } from '../shared/types';
import * as overview from './overview';
import * as store from './store';

// Every tool call and every approval decision, across all threads: a JSON
// line each, so the person can see what their agents did and who allowed it.

const KEEP_IN_MEMORY = 3000;
const ROTATE_BYTES = 8 * 1024 * 1024;

const file = (): string => path.join(app.getPath('userData'), 'data', 'activity.jsonl');
let recent: ActivityEntry[] | null = null;
let notify: (e: ActivityEntry) => void = () => undefined;

export function init(onEntry: (e: ActivityEntry) => void): void {
  notify = onEntry;
}

function load(): ActivityEntry[] {
  if (recent) return recent;
  recent = [];
  try {
    const lines = fs.readFileSync(file(), 'utf8').split('\n');
    for (const line of lines.slice(-KEEP_IN_MEMORY - 1)) {
      if (!line.trim()) continue;
      try {
        recent.push(JSON.parse(line) as ActivityEntry);
      } catch {
        /* a torn line */
      }
    }
  } catch {
    /* nothing yet */
  }
  return recent;
}

/** Keys and tokens in a command or an address stay out of the log: it is plain text on disk. */
const SECRET = [
  /\b(sk|pk|rk)-[A-Za-z0-9_-]{12,}/g,
  /\b(ghp|gho|ghu|ghs|ghr|github_pat|glpat|xox[abpr])[-_][A-Za-z0-9_-]{10,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  // Krypt Pay secret keys and webhook signing secrets.
  /\b(kpsk_(test|live)|kpwhsec)_[A-Za-z0-9_-]{6,}/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g,
];
export function redact(t: string): string {
  let out = t
    .replace(/(authorization|x-api-key|api-key|cookie)(\s*[:=]\s*)("?)(bearer\s+|basic\s+)?[^\s"']+/gi, (_m, k: string, sep: string, q: string, kind = '') => `${k}${sep}${q}${kind}[hidden]`)
    .replace(/\b(bearer)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 [hidden]')
    // A connection string's password: postgres://user:secret@host.
    .replace(/(\b[a-z][a-z0-9+.-]*:\/\/[^:/\s@]+:)[^@\s/]+@/gi, '$1[hidden]@')
    .replace(/([?&](?:token|access_token|key|api_key|apikey|secret|password|pwd|sig|signature|code)=)[^&\s"']+/gi, '$1[hidden]')
    .replace(/(--?(?:token|password|api-key|key|secret)[= ])[^\s"']+/gi, '$1[hidden]')
    // FOO_TOKEN=value, $env:API_KEY = "value" (not MAX_TOKENS=4000).
    .replace(/\b([A-Z0-9_]*(?:SECRET|TOKEN(?!S)|PASSWORD|PASSWD|APIKEY|API_KEY|ACCESS_KEY|PRIVATE_KEY)[A-Z0-9_]*)(\s*=\s*)(?:"[^"]*"|'[^']*'|[^\s"']+)/g, '$1$2[hidden]')
    // "password": "value" in a JSON body.
    .replace(/("(?:password|passwd|secret|client_secret|token|access_token|refresh_token|api_?key|private_key)"\s*:\s*")[^"]*/gi, '$1[hidden]')
    .replace(/(\/\/[^/\s:@]+:)[^@\s/]+@/g, '$1[hidden]@');
  for (const re of SECRET) out = out.replace(re, '[hidden]');
  return out;
}

function append(e: ActivityEntry): void {
  e = { ...e, line: redact(e.line) };
  const list = load();
  list.push(e);
  if (list.length > KEEP_IN_MEMORY) list.splice(0, list.length - KEEP_IN_MEMORY);
  try {
    const f = file();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    // Past the size: keep the newest half.
    if (fs.existsSync(f) && fs.statSync(f).size > ROTATE_BYTES) {
      const lines = fs.readFileSync(f, 'utf8').split('\n');
      // Through a temp file: a crash mid-write must not lose the log.
      const tmp = `${f}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, lines.slice(Math.floor(lines.length / 2)).join('\n'));
      fs.renameSync(tmp, f);
    }
    fs.appendFileSync(f, `${JSON.stringify(e)}\n`);
  } catch {
    /* kept in memory */
  }
  notify(e);
}

/** Who answered an approval, set just before the answer reaches the runtime. */
const deciders = new Map<string, string>();
export function decidedBy(tid: string, itemId: string, by: string): void {
  // Plan and question answers are never read back: the oldest go, so the map stays small.
  if (deciders.size >= 500) deciders.delete(deciders.keys().next().value as string);
  deciders.set(`${tid}:${itemId}`, by);
}

const head = (tid: string): Pick<ActivityEntry, 'tid' | 'thread' | 'project'> => {
  const t = store.thread(tid);
  return { tid, thread: t?.title ?? '', project: (t && store.project(t.projectId)?.name) ?? '' };
};

/** The exact thing that ran: the command itself, the full path, the address. A log is for checking, not a summary. */
function exact(name: string, input: Record<string, unknown> | undefined, fallback: string): string {
  const i = input ?? {};
  const s = (v: unknown): string => (typeof v === 'string' ? v : '');
  const mcp = /^mcp__(.+?)__(.+)$/.exec(name);
  if (mcp) name = `${mcp[2].replace(/_/g, ' ')} (${mcp[1]})`;
  const cut = (t: string): string => (t.length > 300 ? `${t.slice(0, 300)}…` : t);
  if (s(i.command)) return cut(`$ ${s(i.command).replace(/\s+/g, ' ').trim()}`);
  const file = s(i.file_path) || s(i.notebook_path);
  if (file) return `${name === 'Read' ? 'Read' : 'Edited'} ${file}`;
  if (s(i.url)) return `${name}: ${s(i.url)}`;
  if (s(i.pattern)) return cut(`${name}: ${s(i.pattern)}${s(i.path) ? ` in ${s(i.path)}` : ''}`);
  if (s(i.query)) return cut(`${name}: ${s(i.query)}`);
  return fallback;
}

/** From the bus, with the item as it was before this change. */
export function onItem(tid: string, it: Item, prev: Item | undefined): void {
  if (it.kind === 'tool') {
    if (it.status === 'running' || (prev?.kind === 'tool' && prev.status === it.status)) return;
    if (it.name === 'TodoWrite') return;
    append({ at: Date.now(), ...head(tid), tool: it.name, line: exact(it.name, it.input, overview.toolLine(it)), status: it.status === 'error' ? 'error' : 'done' });
    return;
  }
  if (it.kind === 'approval' && it.status !== 'pending' && prev?.kind === 'approval' && prev.status === 'pending') {
    const key = `${tid}:${it.id}`;
    const by = deciders.get(key);
    deciders.delete(key);
    const what = exact(it.toolName, it.input, it.title || overview.toolLine({ kind: 'tool', id: it.id, name: it.toolName, input: it.input ?? {}, status: 'running' }));
    append({ at: Date.now(), ...head(tid), tool: it.toolName, line: what, status: it.status === 'allowed' ? 'allowed' : 'denied', by: by ?? (it.status === 'denied' ? 'stopped' : undefined) });
  }
}

/** A rule refused a call before it ran. */
export function blocked(tid: string, tool: string, line: string, by: string): void {
  append({ at: Date.now(), ...head(tid), tool, line, status: 'blocked', by });
}

/** A model's provider stopped a reply on its own safety check (safeguard.ts). `by` is the provider. */
export function safeguard(tid: string, line: string, by: string): void {
  append({ at: Date.now(), ...head(tid), tool: 'safeguard', line, status: 'blocked', by });
}

/** A fact an agent proposed, kept or dismissed by the person. */
export function remembered(tid: string | undefined, text: string, saved: boolean, by: string): void {
  append({ at: Date.now(), ...(tid ? head(tid) : { tid: '', thread: '', project: '' }), tool: 'memory', line: `Remember: ${text}`, status: saved ? 'allowed' : 'denied', by });
}

/** An agent asked for a secret and the person answered its card. The name only: never the value. */
export function secretAsked(tid: string, name: string, saved: boolean, by: string): void {
  append({ at: Date.now(), ...head(tid), tool: 'secret', line: `Asked for ${name}`, status: saved ? 'allowed' : 'denied', by });
}

/** A "Keep going?" card answered: who let a run carry on past its limits, or stopped it. */
export function checkpoint(tid: string, text: string, go: boolean, by: string): void {
  append({ at: Date.now(), ...head(tid), tool: 'checkpoint', line: text, status: go ? 'allowed' : 'denied', by });
}

/** A call the person's own allow rule let through without a card. */
export function allowed(tid: string, tool: string, line: string, by: string): void {
  append({ at: Date.now(), ...head(tid), tool, line, status: 'allowed', by });
}

export function list(o: { tid?: string; q?: string; limit?: number } = {}): ActivityEntry[] {
  const q = o.q?.trim().toLowerCase();
  const out: ActivityEntry[] = [];
  const all = load();
  for (let i = all.length - 1; i >= 0 && out.length < (o.limit ?? 400); i--) {
    const e = all[i];
    if (o.tid && e.tid !== o.tid) continue;
    if (q && !`${e.tool} ${e.line} ${e.thread} ${e.project} ${e.status} ${e.by ?? ''}`.toLowerCase().includes(q)) continue;
    out.push(e);
  }
  return out;
}

/** Entries since a time, oldest first (Kip's digests). */
export const since = (at: number): ActivityEntry[] => load().filter((e) => e.at >= at);
