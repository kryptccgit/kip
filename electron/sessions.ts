import { app } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import type { Item, PastSession, ThreadMeta } from '../shared/types';
import { isBookkeeping, startedHere, type Said } from '../shared/pasttalk';
import * as past from './pastagents';
import * as secretguard from './secretguard';
import * as store from './store';

// The person's own Claude Code sessions (~/.claude/projects): list them,
// bring one in as a thread that continues the same session, and search them,
// with every other agent's (pastagents.ts), for Kip. Sessions Kip Agent started itself are SDK sessions and stay
// out of the list.

type Sdk = typeof import('@anthropic-ai/claude-agent-sdk');

const projectsDir = (): string => path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
const inAppData = (p: string): boolean => path.resolve(p).toLowerCase().startsWith(path.resolve(app.getPath('userData')).toLowerCase());

const cut = (s: string, n: number): string => {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > n ? `${one.slice(0, n - 1)}…` : one;
};

export async function list(sdk: Sdk): Promise<PastSession[]> {
  const all = await sdk.listSessions({ includeProgrammatic: false, limit: 400 });
  const mine = new Set(store.threads().map((t) => t.sessionId).filter(Boolean));
  return all
    .filter((x) => x.cwd && !inAppData(x.cwd))
    .map((x) => ({
      id: x.sessionId,
      agent: 'Claude Code',
      title: cut(x.customTitle || x.summary || x.firstPrompt || 'Untitled session', 120),
      cwd: x.cwd!,
      at: x.lastModified,
      size: x.fileSize ?? 0,
      branch: x.gitBranch,
      imported: mine.has(x.sessionId),
    }));
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** Every one in a text, also right behind another hex letter. */
const UUIDS = /(?=([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}))/gi;
/** Whether a path has one of these ids in it. Nearly every id is a uuid: those are read out of the path and looked up. Each id against each path took seconds with thousands of both. */
export function holdsOne(ids: Set<string>): (file: string) => boolean {
  const odd = [...ids].filter((id) => !UUID.test(id));
  return (file) => [...file.matchAll(UUIDS)].some((m) => ids.has(m[1])) || odd.some((id) => file.includes(id));
}

const LIST_MAX = 400;
const LIST_MS = 8000;
const keyOf = (f: past.PastFile): string => `${f.agent}|${f.sid ?? f.file}`;
/** Which of the app's agents carries a session on. One that isn't set up: what new threads start on. */
const PROVIDER: Record<string, string> = { Codex: 'codex', Cursor: 'grok', 'Gemini CLI': 'gemini', 'Qwen Code': 'qwen', Copilot: 'copilot', 'Grok Build': 'grok', OpenCode: 'opencode' };

function folderOf(f: past.PastFile): string {
  if (f.dir) return f.dir;
  // Gemini CLI names a project's folder by the hash of its path.
  if (f.slug && /^[0-9a-f]{64}$/.test(f.slug)) return store.projects().find((p) => [p.path, path.resolve(p.path)].some((x) => createHash('sha256').update(x).digest('hex') === f.slug))?.path ?? '';
  return (f.agent === 'Cursor' || f.agent === 'Qwen Code') && f.slug ? past.unslug(f.slug) ?? '' : '';
}

/** Every agent's sessions, newest first, by the first thing the person asked. Antigravity's can't be read (it encrypts them). */
export async function listAll(sdk: Sdk): Promise<PastSession[]> {
  const until = Date.now() + LIST_MS;
  const [claude] = await Promise.all([list(sdk).catch(() => [] as PastSession[]), past.ready()]);
  const mine = new Set(store.threads().map((t) => t.broughtFrom).filter(Boolean));
  // The app's own threads: an agent keeps the session's id in the file's name, or in its folder's (Grok Build).
  const own = new Set(store.threads().map((t) => t.sessionId).filter((x): x is string => !!x && x.length >= 8));
  const inPath = holdsOne(own);
  const isOwn = (f: past.PastFile): boolean => (f.sid ? own.has(f.sid) : inPath(f.file));
  const files = past.files().filter((f) => f.agent !== 'Antigravity' && !isOwn(f)).sort((a, b) => b.mtime - a.mtime).slice(0, LIST_MAX);
  const folders = new Map<string, string>();
  const out: PastSession[] = [];
  let next = 0;
  // A few at a time: each is only the start of a file.
  const worker = async (): Promise<void> => {
    for (let f = files[next++]; f && Date.now() < until; f = files[next++]) {
      const k = f.dir ?? `${f.agent}|${f.slug}`;
      if (!folders.has(k)) folders.set(k, folderOf(f));
      let cwd = folders.get(k) ?? '';
      let title = '';
      for await (const s of past.talk(f, Math.min(until, Date.now() + 1500), (d) => (cwd ||= d))) {
        if (s.role !== 'user') continue;
        // Started by the app, and its thread may be gone since: not one of the person's own.
        if (startedHere(s.text)) break;
        title = cut(secretguard.scrubText(s.text.slice(0, 2000)).text, 120);
        break;
      }
      if (!title || (cwd && inAppData(cwd))) continue;
      const id = keyOf(f);
      out.push({ id, agent: f.agent, title, cwd, at: f.mtime, size: f.sid ? 0 : f.size, imported: mine.has(id) });
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return [...claude, ...out].sort((a, b) => b.at - a.at);
}

const MAX_TURNS = 4000;
/** Bring in any agent's session. Claude Code's own carries on as the same session; any other comes in as what was said, and its agent gets that with the next message. */
export async function bring(sdk: Sdk, id: string, pid?: string): Promise<ThreadMeta> {
  if (!id.includes('|')) return importSession(sdk, id);
  const existing = store.threads().find((t) => t.broughtFrom === id);
  if (existing) return existing;
  await past.ready();
  const f = past.files().find((x) => keyOf(x) === id);
  if (!f) throw new Error('That session is gone.');
  let cwd = folderOf(f);
  const items: Item[] = [];
  for await (const s of past.talk(f, Date.now() + 15_000, (d) => (cwd ||= d))) {
    if (items.length >= MAX_TURNS) items.shift();
    const last = items[items.length - 1];
    if (s.role === 'user') items.push({ kind: 'user', id: store.id(), text: s.text, at: s.at ? Date.parse(s.at) || f.mtime : f.mtime });
    // The same words twice: Codex writes a message as an event and as an item.
    else if (!(last?.kind === 'text' && last.text === s.text)) items.push({ kind: 'text', id: store.id(), text: s.text });
  }
  if (!items.some((i) => i.kind === 'user')) throw new Error('Nothing could be read from that session.');
  const there = !!cwd && fs.existsSync(cwd);
  const proj = there ? store.addProject(cwd) : pid ? store.project(pid) : undefined;
  if (!proj) throw new Error(cwd ? `Its folder is gone: ${cwd}. Open a project first, and it comes in there.` : `${f.agent} kept no word of its folder. Open a project first, and it comes in there.`);
  const t = store.createThread(proj.id);
  const prov = store.provider(PROVIDER[f.agent] ?? '');
  const first = items.find((i): i is Extract<Item, { kind: 'user' }> => i.kind === 'user')!;
  const at = items.flatMap((i) => (i.kind === 'user' ? [i.at] : []));
  const meta = store.updateThread(t.id, {
    title: cut(first.text, 60),
    ...(prov?.enabled ? { provider: prov.id, model: '' } : {}),
    broughtFrom: id,
    carry: { how: 'import', from: f.agent },
    createdAt: at[0],
    updatedAt: f.mtime,
  })!;
  const who = store.provider(meta.provider ?? 'claude')?.name ?? 'the agent';
  items.unshift({ kind: 'notice', id: store.id(), level: 'info', text: `Brought in from ${f.agent} (${new Date(f.mtime).toLocaleString()}): what was said, without its tool calls. ${who} carries on from here and gets the conversation with your next message. Pick any other agent or model below to carry on there instead.${there ? '' : ' Its own folder was not found, so it works in this project.'}` });
  store.setItems(t.id, items);
  store.flush();
  return meta;
}

/** Text of a message's content: a string, or its text blocks. */
function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .filter((c): c is { type: string; text: string } => !!c && c.type === 'text' && typeof c.text === 'string')
    .map((c) => c.text)
    .join('\n');
}

function resultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((c: { type?: string; text?: string }) => (c?.type === 'text' ? c.text ?? '' : c?.type === 'image' ? '[image]' : '')).join('\n');
  return '';
}

/** Turn a session's messages into a transcript. */
function toItems(msgs: Awaited<ReturnType<Sdk['getSessionMessages']>>, at: number): { items: Item[]; model?: string } {
  const items: Item[] = [];
  const tools = new Map<string, Extract<Item, { kind: 'tool' }>>();
  let model: string | undefined;
  for (const m of msgs) {
    const msg = m.message as { role?: string; content?: unknown; model?: string } | undefined;
    if (!msg) continue;
    if (m.type === 'user') {
      if (Array.isArray(msg.content)) {
        for (const b of msg.content as Array<Record<string, unknown>>) {
          if (b?.type !== 'tool_result') continue;
          const t = tools.get(String(b.tool_use_id));
          if (t) {
            t.status = b.is_error ? 'error' : 'done';
            const r = resultText(b.content);
            t.result = r.length > 20_000 ? `${r.slice(0, 20_000)}\n…` : r;
          }
        }
      }
      const text = textOf(msg.content).trim();
      if (!text || isBookkeeping(text) || m.parent_tool_use_id) continue;
      items.push({ kind: 'user', id: m.uuid, text, at });
    } else if (m.type === 'assistant' && Array.isArray(msg.content)) {
      if (msg.model && !msg.model.startsWith('<')) model = msg.model;
      (msg.content as Array<Record<string, unknown>>).forEach((b, i) => {
        if (b?.type === 'text' && typeof b.text === 'string' && b.text.trim()) items.push({ kind: 'text', id: `${m.uuid}:${i}`, text: b.text, parentToolId: m.parent_tool_use_id });
        else if (b?.type === 'thinking' && typeof b.thinking === 'string' && b.thinking.trim()) items.push({ kind: 'thinking', id: `${m.uuid}:${i}`, text: b.thinking });
        else if (b?.type === 'tool_use') {
          const t: Extract<Item, { kind: 'tool' }> = { kind: 'tool', id: String(b.id), name: String(b.name), input: (b.input ?? {}) as Record<string, unknown>, status: 'done', parentToolId: m.parent_tool_use_id };
          tools.set(t.id, t);
          items.push(t);
        }
      });
    }
  }
  return { items, model };
}

/** Bring a session in: its folder as a project, and a thread that resumes the same session. */
export async function importSession(sdk: Sdk, id: string): Promise<ThreadMeta> {
  const info = (await sdk.listSessions({ includeProgrammatic: false, limit: 400 })).find((x) => x.sessionId === id);
  if (!info?.cwd) throw new Error('That session is gone.');
  const existing = store.threads().find((t) => t.sessionId === id);
  if (existing) return existing;
  if (!fs.existsSync(info.cwd)) throw new Error(`Its folder is gone: ${info.cwd}`);
  const msgs = await sdk.getSessionMessages(id, { dir: info.cwd });
  const { items, model } = toItems(msgs, info.createdAt ?? info.lastModified);
  const proj = store.addProject(info.cwd);
  const t = store.createThread(proj.id);
  const title = cut(info.customTitle || info.summary || info.firstPrompt || 'Imported session', 60);
  const meta = store.updateThread(t.id, {
    title,
    sessionId: id,
    provider: 'claude',
    model: model && /^claude-/.test(model) ? model : t.model,
    imported: true,
    createdAt: info.createdAt ?? info.lastModified,
    updatedAt: info.lastModified,
  })!;
  items.unshift({ kind: 'notice', id: store.id(), level: 'info', text: `Brought in from Claude Code (${new Date(info.lastModified).toLocaleString()}). Your next message continues the same session.` });
  store.setItems(t.id, items);
  store.flush();
  return meta;
}

// ── Search, for Kip ───────────────────────────────────────────────────────
const MAX_FILES = 400;
const MAX_BYTES = 600 * 1024 * 1024;
const MAX_MS = 6000;
const words = (s: string): string[] => [...new Set((s.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'_-]*/gu) ?? []).filter((w) => w.length > 1))];

function snippet(t: string, at: number, len = 300): string {
  const start = Math.max(0, Math.min(at - Math.floor(len / 3), t.length - len));
  let s = t.slice(start, start + len).replace(/\s+/g, ' ').trim();
  if (start > 0) s = `…${s}`;
  if (start + len < t.length) s = `${s}…`;
  return s;
}

const folderName = (dir: string): string => path.basename(dir.replace(/[\\/]+$/, '').replace(/\\/g, '/'));
/** Sessions apps ran for themselves (folders in AppData, temp folders) come after the person's own. */
const background = (project: string): number => (/-AppData-|^[A-Za-z]--tmp-|-Temp-/i.test(project) ? 1 : 0);

/** Every session file on this machine, of every agent whose history can be read (pastagents.ts), the person's own first. */
async function allFiles(): Promise<past.PastFile[]> {
  await past.ready();
  const out: past.PastFile[] = [];
  const root = projectsDir();
  let dirs: fs.Dirent[] = [];
  try {
    dirs = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory());
  } catch {
    /* no Claude Code here */
  }
  for (const d of dirs) {
    try {
      for (const name of fs.readdirSync(path.join(root, d.name))) {
        if (!name.endsWith('.jsonl')) continue;
        const file = path.join(root, d.name, name);
        const st = fs.statSync(file);
        if (st.isFile() && st.size > 0) out.push({ agent: 'Claude Code', file, project: d.name, mtime: st.mtimeMs, size: st.size });
      }
    } catch {
      /* gone */
    }
  }
  return [...out, ...past.files()].sort((a, b) => background(a.project) - background(b.project) || b.mtime - a.mtime);
}
const day = (at: string | number): string => new Date(at).toISOString().slice(0, 16).replace('T', ' ');
const tally = (list: past.PastFile[]): string => {
  const n = new Map<string, number>();
  for (const f of list) n.set(f.agent, (n.get(f.agent) ?? 0) + 1);
  return [...n].map(([a, c]) => `${a} ${c}`).join(', ');
};
const NONE = 'No earlier sessions of any coding agent were found on this machine.';

/** The newest sessions, some from each agent, by what the person first asked. */
export async function recent(limit = 24): Promise<string> {
  const until = Date.now() + MAX_MS;
  const files = (await allFiles()).filter((f) => !background(f.project));
  if (!files.length) return NONE;
  // Taken in turns, so an agent used every day does not hide the others.
  const by = new Map<string, past.PastFile[]>();
  for (const f of files) by.set(f.agent, [...(by.get(f.agent) ?? []), f]);
  const lines: string[] = [];
  const seen = new Set<string>();
  const max = Math.max(1, Math.min(60, limit));
  for (let turn = 0; lines.length < max && turn < 120 && Date.now() < until; turn++) {
    let left = false;
    for (const [agent, list] of by) {
      const f = list[turn];
      if (!f || lines.length >= max || Date.now() > until) continue;
      left = true;
      let project = f.agent === 'Claude Code' ? '' : f.project;
      let own = false;
      let first = '';
      for await (const s of past.talk(f, Math.min(until, Date.now() + 700), (d) => ((own ||= inAppData(d)), (project ||= folderName(d))))) {
        if (own) break;
        if (s.role === 'assistant' && f.agent !== 'Antigravity') continue;
        first = cut(s.text, 160);
        break;
      }
      const key = `${agent} ${project} ${first}`;
      if (own || !first || seen.has(key)) continue;
      seen.add(key);
      lines.push(`- ${agent}${project ? `, ${project}` : ''}, ${day(f.mtime)}: ${secretguard.scrubText(first).text}`);
    }
    if (!left) break;
  }
  return lines.length ? `${lines.join('\n')}\n\nOn this machine: ${tally(files)}. Search for words to read more of one.` : NONE;
}

export interface Hit {
  /** As listAll and bring name the session. */
  id: string;
  score: number;
  role: string;
  agent: string;
  project: string;
  date: string;
  text: string;
  mtime: number;
}
/** Words across every agent's sessions on this machine, best first, and a line on how much of it was read. `perSession`: one hit from each. */
export async function find(query: string, limit = 8, perSession = false): Promise<{ hits: Hit[]; scope: string }> {
  const q = words(query);
  if (!q.length) return { hits: [], scope: 'Give some words to look for.' };
  const n = Math.max(1, Math.min(30, limit));
  const started = Date.now();
  const files = await allFiles();
  if (!files.length) return { hits: [], scope: NONE };
  const hits: Hit[] = [];
  const read: past.PastFile[] = [];
  let bytes = 0;
  let stopped = '';
  for (const f of files.slice(0, MAX_FILES)) {
    if (Date.now() - started > MAX_MS) {
      stopped = 'time';
      break;
    }
    if (bytes + f.size > MAX_BYTES) {
      stopped = 'size';
      continue;
    }
    bytes += f.size;
    read.push(f);
    let project = f.agent === 'Claude Code' ? '' : f.project;
    let own = false;
    for await (const s of past.talk(f, started + MAX_MS + 1500, (d) => ((own ||= inAppData(d)), (project ||= folderName(d))))) {
      if (own) break;
      const t = s.text;
      if (t.length < 3) continue;
      const tl = t.toLowerCase();
      let distinct = 0;
      let total = 0;
      let first = -1;
      for (const w of q) {
        let i = tl.indexOf(w);
        if (i < 0) continue;
        distinct++;
        if (first < 0 || i < first) first = i;
        let c = 0;
        while (i >= 0 && c < 20) {
          c++;
          i = tl.indexOf(w, i + w.length);
        }
        total += c;
      }
      if (!distinct) continue;
      hits.push({ id: idOf(f), score: distinct * 10 + Math.min(total, 10) + (s.role === 'user' ? 1 : 0), role: s.role, agent: f.agent, project: project || f.project, date: day(s.at ?? f.mtime), text: snippet(t, first), mtime: f.mtime });
      if (hits.length > 2000) {
        hits.sort((a, b) => b.score - a.score || b.mtime - a.mtime);
        hits.length = 500;
      }
    }
  }
  hits.sort((a, b) => b.score - a.score || b.date.localeCompare(a.date));
  const seen = new Set<string>();
  const top: Hit[] = [];
  for (const h of hits) {
    const k = perSession ? h.id : h.text;
    if (seen.has(k)) continue;
    seen.add(k);
    top.push(h);
    if (top.length >= n) break;
  }
  const secs = ((Date.now() - started) / 1000).toFixed(1);
  const scope = `Searched ${read.length} of ${files.length} sessions (${tally(read)}; ${secs} s)${stopped ? (stopped === 'time' ? '; stopped at the time limit, so older ones were not searched' : '; some big or older ones were skipped') : ''}.`;
  return { hits: top.map((h) => ({ ...h, text: secretguard.scrubText(h.text).text })), scope };
}

/** The same as text, for Kip. Ported from Kippy, for Claude Code alone then. */
export async function search(query: string, limit = 8): Promise<string> {
  const { hits, scope } = await find(query, limit);
  if (!hits.length) return /^Searched/.test(scope) ? `Nothing found for "${query}". ${scope}` : scope;
  return `${hits.map((h, i) => `${i + 1}. [${h.agent}, ${h.project}] ${h.date} ${h.role}: ${h.text}`).join('\n\n')}\n\n${scope}`;
}

/** Claude Code's go by the session's id, which is its file's name; the rest by agent and file. */
const idOf = (f: past.PastFile): string => (f.agent === 'Claude Code' ? path.basename(f.file, '.jsonl') : keyOf(f));

/** What was said in one session, oldest first, keys taken out: the last `most` messages of it. */
export async function read(id: string, most = 400): Promise<{ agent: string; at: number; cwd: string; said: Said[]; more: boolean }> {
  const f = (await allFiles()).find((x) => idOf(x) === id);
  if (!f) throw new Error('That session is gone.');
  let cwd = folderOf(f);
  const all: Said[] = [];
  let more = false;
  for await (const s of past.talk(f, Date.now() + 15_000, (d) => (cwd ||= d))) {
    const last = all[all.length - 1];
    // The same words twice: Codex writes a message as an event and as an item.
    if (last && last.role === s.role && last.text === s.text) continue;
    all.push(s);
    // The first message stays: it says what the work was.
    if (all.length > most) more = !!all.splice(1, 1);
  }
  return { agent: f.agent, at: f.mtime, cwd, said: all.map((s) => ({ ...s, text: secretguard.scrubText(s.text).text })), more };
}
