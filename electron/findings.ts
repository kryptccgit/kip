import { z } from 'zod';
import { KIP, type Finding, type ThreadMeta } from '../shared/types';
import { fence } from './automations';
import * as journal from './journal';
import * as mcphost from './mcphost';
import * as store from './store';

// Shared findings: what one thread learned about a project (where a thing lives, how a part works, what broke and
// why), kept short, for the project's other threads to find instead of reading it all again. Kept in the journal's
// file (`findings`, with an FTS5 index), per project. Two tools, on the setting alone (`settings.findings`):
// share_finding and find_findings. With it on, a reping worker's brief and a teammate's task carry the few findings
// that match their words, inside fence(): they are other agents' notes, not instructions.
//
// Nothing here reaches a system prompt or a tool list after a session starts: the tools mount on the setting, and the
// matching findings travel in the message they belong to.

export const SERVER = 'findings';
export const ALLOWED = [`mcp__${SERVER}__find_findings`, `mcp__${SERVER}__share_finding`];

const TITLE = 160;
const BODY = 1500;
const PER_PROJECT = 2000;

export const mounted = (meta: ThreadMeta | undefined): boolean => !!meta && meta.projectId !== KIP && meta.reping?.role !== 'driver' && !!store.settingsFor(meta).findings;

let ready = false;
/** After journal.init: the table and its index live in the journal's file. */
export function init(): void {
  const db = journal.handle();
  if (!db) return;
  try {
    db.exec(`
      create table if not exists findings(id integer primary key, project text not null, at integer not null, tid text, who text, title text not null, body text not null, files text not null default '', uses integer not null default 0);
      create index if not exists findings_project on findings(project, at);
      create virtual table if not exists findings_fts using fts5(title, body, files, content='findings', content_rowid='id', tokenize='porter unicode61');
      create trigger if not exists findings_ai after insert on findings begin insert into findings_fts(rowid, title, body, files) values (new.id, new.title, new.body, new.files); end;
      create trigger if not exists findings_ad after delete on findings begin insert into findings_fts(findings_fts, rowid, title, body, files) values ('delete', old.id, old.title, old.body, old.files); end;
      create trigger if not exists findings_au after update of title, body, files on findings begin
        insert into findings_fts(findings_fts, rowid, title, body, files) values ('delete', old.id, old.title, old.body, old.files);
        insert into findings_fts(rowid, title, body, files) values (new.id, new.title, new.body, new.files);
      end;
    `);
    ready = true;
  } catch {
    ready = false;
  }
}

const row = (r: Record<string, unknown>): Finding => ({
  id: Number(r.id),
  project: String(r.project),
  at: Number(r.at),
  tid: (r.tid as string) ?? undefined,
  who: (r.who as string) ?? undefined,
  title: String(r.title),
  body: String(r.body),
  files: String(r.files || '') ? String(r.files).split('\n') : [],
  uses: Number(r.uses ?? 0),
});

const clean = (s: string, n: number): string => s.replace(/\r/g, '').trim().slice(0, n);

/** Keep one. A finding with the same title in the project is replaced, so a thread can correct its own note. */
export function share(project: string, f: { title: string; body: string; files?: string[] }, by: { tid?: string; who?: string }): Finding | null {
  const db = journal.handle();
  if (!db || !ready) return null;
  const title = clean(f.title, TITLE);
  const body = clean(f.body, BODY);
  if (!title || !body) return null;
  const files = (f.files ?? []).map((x) => clean(String(x), 300)).filter(Boolean).slice(0, 20).join('\n');
  const old = db.prepare('select id from findings where project = ? and lower(title) = lower(?)').get(project, title) as { id: number } | undefined;
  if (old) db.prepare('update findings set at = ?, tid = ?, who = ?, title = ?, body = ?, files = ? where id = ?').run(Date.now(), by.tid ?? null, by.who ?? null, title, body, files, old.id);
  else db.prepare('insert into findings(project, at, tid, who, title, body, files) values (?, ?, ?, ?, ?, ?, ?)').run(project, Date.now(), by.tid ?? null, by.who ?? null, title, body, files);
  // The oldest go past the cap.
  db.prepare(`delete from findings where project = ? and id not in (select id from findings where project = ? order by at desc limit ${PER_PROJECT})`).run(project, project);
  const r = db.prepare('select * from findings where project = ? and lower(title) = lower(?)').get(project, title) as Record<string, unknown> | undefined;
  return r ? row(r) : null;
}

const STOP = new Set(
  'the and for with that this from into your you are was were have has had not but all any can will would should could then than them they their there what when where which while who why how its also only just more most some such each other about after before over under again further once here both few own same very a an to of in on at by is it be as or if do does did so no nor up out off too our we us i me my he she his her him'.split(' '),
);
/** The words of a text worth matching on, as an FTS5 query: each word quoted, any of them. */
export function queryOf(text: string, most = 24): string {
  const seen = new Set<string>();
  for (const w of text.toLowerCase().match(/[a-z0-9_][a-z0-9_.-]{2,40}/g) ?? []) {
    const k = w.replace(/[.-]+$/, '');
    if (k.length < 3 || STOP.has(k) || /^\d+$/.test(k)) continue;
    seen.add(k);
    if (seen.size >= most) break;
  }
  return [...seen].map((w) => `"${w.replace(/"/g, '')}"`).join(' OR ');
}

/** The project's findings that best match a text (bm25), newest first when nothing matches. */
export function search(project: string, text: string, limit = 8, notBy?: string): Finding[] {
  const db = journal.handle();
  if (!db || !ready) return [];
  const q = queryOf(text);
  const lim = Math.max(1, Math.min(20, limit));
  let rows: Array<Record<string, unknown>> = [];
  if (q) {
    try {
      rows = db
        .prepare(`select f.* from findings_fts join findings f on f.id = findings_fts.rowid where findings_fts match ? and f.project = ?${notBy ? ' and coalesce(f.tid, \'\') <> ?' : ''} order by bm25(findings_fts, 4.0, 1.0, 2.0) limit ${lim}`)
        .all(...(notBy ? [q, project, notBy] : [q, project])) as Array<Record<string, unknown>>;
    } catch {
      rows = [];
    }
  }
  return rows.map(row);
}

export function list(project?: string, limit = 200): Finding[] {
  const db = journal.handle();
  if (!db || !ready) return [];
  const rows = (project ? db.prepare(`select * from findings where project = ? order by at desc limit ${Math.min(1000, limit)}`).all(project) : db.prepare(`select * from findings order by at desc limit ${Math.min(1000, limit)}`).all()) as Array<Record<string, unknown>>;
  return rows.map(row);
}

export function remove(id: number): void {
  journal.handle()?.prepare('delete from findings where id = ?').run(id);
}
export function clear(project: string): void {
  journal.handle()?.prepare('delete from findings where project = ?').run(project);
}
/** The project went: its findings go with it. */
export function forgetProject(project: string): void {
  if (ready) clear(project);
}

function used(ids: number[]): void {
  const db = journal.handle();
  if (!db || !ids.length) return;
  db.prepare(`update findings set uses = uses + 1 where id in (${ids.map(() => '?').join(',')})`).run(...ids);
}

const render = (f: Finding): string => `## ${f.title}${f.who ? ` (from ${f.who})` : ''}\n${f.body}${f.files.length ? `\nFiles: ${f.files.join(', ')}` : ''}`;

/**
 * For a brief or a task: the few findings that match it, fenced, to put after it. Empty when the setting is off for
 * the thread, or nothing matches. At most `chars` characters of findings.
 */
export function forTask(meta: ThreadMeta | undefined, text: string, k = 5, chars = 3000): string {
  if (!meta || !mounted(meta)) return '';
  const hits = search(meta.projectId, text, k, meta.id);
  if (!hits.length) return '';
  const out: string[] = [];
  let size = 0;
  for (const f of hits) {
    const part = render(f);
    if (size + part.length > chars) break;
    out.push(part);
    size += part.length;
  }
  if (!out.length) return '';
  used(hits.slice(0, out.length).map((f) => f.id));
  return `\n\nNotes other threads in this project shared that match this task. Check them before reading those parts again; they may be out of date. find_findings searches for more, and share_finding adds what you learn.\n${fence(out.join('\n\n'), "other agents' notes about this project")}`;
}

/** Titles of what was shared since a time, for a reping driver's round report. */
export function sharedSince(project: string, since: number): string[] {
  const db = journal.handle();
  if (!db || !ready) return [];
  return (db.prepare('select title, who from findings where project = ? and at >= ? order by at limit 30').all(project, since) as Array<{ title: string; who: string | null }>).map((r) => `${r.title}${r.who ? ` (${r.who})` : ''}`);
}

// ── The tools ─────────────────────────────────────────────────────────────

const SHARE =
  "Keep a short note for this project's other threads and agents: a fact you had to dig for (where something lives, how a part works, why something failed, a command that works). " +
  'One finding per fact, a plain title that names it, a body of a few lines, and the files it is about. Do not share secrets, guesses or a log of what you did. A finding with the same title replaces the old one.';
const FIND = "Search the notes this project's threads and agents shared (share_finding) before reading code or docs to find something out. Words, not a sentence, work best.";
const INSTRUCTIONS = 'Shared findings: notes about this project that its threads and agents keep for each other. find_findings before digging; share_finding for a fact others will need.';

const shareShape = () => ({
  title: z.string().min(3).max(TITLE).describe('What the finding is about, plainly: "Where sessions are saved", "Why the build fails on Windows"'),
  body: z.string().min(3).max(BODY).describe('The fact, in a few lines'),
  files: z.array(z.string()).max(20).optional().describe('Paths it is about, relative to the project folder'),
});
const findShape = () => ({
  query: z.string().min(2).max(300).describe('Words to look for'),
  limit: z.number().int().min(1).max(20).optional(),
});

type Result = { content: Array<{ type: 'text'; text: string }>; isError?: boolean };
const text = (t: string, err = false): Result => ({ content: [{ type: 'text', text: t }], ...(err ? { isError: true } : {}) });

function whoOf(meta: ThreadMeta): string {
  if (meta.reping) return meta.reping.role === 'driver' ? 'the reping driver' : `reping worker ${meta.reping.n}`;
  if (meta.crew) return `teammate "${meta.title.slice(0, 60)}"`;
  return `thread "${meta.title.slice(0, 60)}"`;
}

function doShare(tid: string, a: { title: string; body: string; files?: string[] }): Result {
  const meta = store.thread(tid);
  if (!meta || !mounted(meta)) return text('Shared findings are off for this thread.', true);
  const f = share(meta.projectId, a, { tid, who: whoOf(meta) });
  return f ? text(`Kept: "${f.title}".`) : text('Nothing was kept: the title or the body was empty, or the store is not open.', true);
}
function doFind(tid: string, a: { query: string; limit?: number }): Result {
  const meta = store.thread(tid);
  if (!meta || !mounted(meta)) return text('Shared findings are off for this thread.', true);
  const hits = search(meta.projectId, a.query, a.limit ?? 8);
  if (!hits.length) return text('No finding matches. Look it up, then share_finding what others will need.');
  used(hits.map((f) => f.id));
  return text(fence(hits.map(render).join('\n\n'), "other agents' notes about this project"));
}

type Sdk = typeof import('@anthropic-ai/claude-agent-sdk');
export function sdkServer(sdk: Sdk, tid: string) {
  return sdk.createSdkMcpServer({
    name: SERVER,
    version: '1.0.0',
    instructions: INSTRUCTIONS,
    alwaysLoad: true,
    tools: [
      sdk.tool('find_findings', FIND, findShape(), async (a: { query: string; limit?: number }) => doFind(tid, a), { annotations: { readOnlyHint: true } }),
      sdk.tool('share_finding', SHARE, shareShape(), async (a: { title: string; body: string; files?: string[] }) => doShare(tid, a)),
    ],
  });
}

const host = mcphost.threadHost({
  name: 'krypt-findings',
  instructions: INSTRUCTIONS,
  on: () => true,
  define: (tid, register) => {
    register('find_findings', { description: FIND, inputSchema: findShape(), annotations: { readOnlyHint: true } }, async (a: { query: string; limit?: number }) => doFind(tid, a));
    register('share_finding', { description: SHARE, inputSchema: shareShape() }, async (a: { title: string; body: string; files?: string[] }) => doShare(tid, a));
  },
});
export const warm = host.warm;
export const endRun = host.endRun;
export const stop = host.stop;
export function forAcp(tid: string): mcphost.AcpServer | null {
  if (!mounted(store.thread(tid))) return null;
  return host.forAcp(tid, SERVER);
}
