import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import type { DatabaseSync } from 'node:sqlite';
import { isBookkeeping, said, words, type Said } from '../shared/pasttalk';
import { testEnv } from './testenv';

// Where each coding agent keeps its own history on this computer, for Kip's past_sessions (sessions.ts). Read only, and
// only when he is asked. Claude Code's is in sessions.ts. Antigravity encrypts its conversations: what can be read is the
// plans and write-ups it leaves as Markdown.

export interface PastFile {
  agent: string;
  file: string;
  project: string;
  mtime: number;
  size: number;
  /** Its folder's name for the project it ran in ("C-Users-ann-shop"), or the folder itself, when that is how the agent files it. */
  slug?: string;
  dir?: string;
  /** One session of a database rather than a file. */
  sid?: string;
}

const home = (): string => testEnv('KRYPT_PAST_HOME') || os.homedir();

function walk(dir: string, depth: number, want: (name: string) => boolean, out: Array<{ file: string; mtime: number; size: number }>): void {
  let list: fs.Dirent[];
  try {
    list = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of list) {
    if (out.length > 5000) return;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (depth > 0 && e.name !== 'subagents') walk(p, depth - 1, want, out);
    } else if (e.isFile() && want(e.name)) {
      try {
        const st = fs.statSync(p);
        if (st.size) out.push({ file: p, mtime: st.mtimeMs, size: st.size });
      } catch {
        /* gone */
      }
    }
  }
}
/** "C-Users-ann-code-shop" is "shop": the folder's last word is all such a name can give. */
const tail = (s: string): string => s.replace(/-+$/, '').split(/[\\/]/).pop()!.split('-').slice(-2).join('-');

export function files(): PastFile[] {
  const h = home();
  const out: PastFile[] = [];
  const add = (agent: string, dir: string, depth: number, want: (n: string) => boolean, project: (rel: string[]) => string): void => {
    const got: Array<{ file: string; mtime: number; size: number }> = [];
    walk(dir, depth, want, got);
    for (const f of got) {
      const rel = path.relative(dir, f.file).split(path.sep);
      out.push({ agent, ...f, project: project(rel), slug: rel[0] });
    }
  };
  const jsonl = (n: string): boolean => n.endsWith('.jsonl');
  const codex = process.env.CODEX_HOME && !testEnv('KRYPT_PAST_HOME') ? process.env.CODEX_HOME : path.join(h, '.codex');
  for (const d of ['sessions', 'archived_sessions']) add('Codex', path.join(codex, d), 4, (n) => n.startsWith('rollout-') && jsonl(n), () => '');
  add('Cursor', path.join(h, '.cursor', 'projects'), 4, jsonl, (r) => tail(r[0]));
  add('Gemini CLI', path.join(h, '.gemini', 'tmp'), 3, (n) => /^session-.*\.jsonl?$/.test(n), (r) => (/^[0-9a-f]{32,}$/.test(r[0]) ? '' : r[0]));
  add('Qwen Code', path.join(h, '.qwen', 'projects'), 3, jsonl, (r) => tail(r[0]));
  add('Copilot', path.join(h, '.copilot', 'session-state'), 2, jsonl, () => '');
  add('Grok Build', path.join(h, '.grok', 'sessions'), 4, (n) => n === 'updates.jsonl', (r) => {
    try {
      return path.basename(decodeURIComponent(r[0]).replace(/\\/g, '/'));
    } catch {
      return '';
    }
  });
  for (const d of ['antigravity', 'antigravity-ide', 'antigravity-cli']) add('Antigravity', path.join(h, '.gemini', d, 'brain'), 1, (n) => /\.md$/i.test(n), () => '');
  out.push(...opencode(path.join(h, '.local', 'share', 'opencode', 'opencode.db')));
  return out;
}

const slugOf = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
/**
 * The folder behind a name like "c-Users-ann-code-my-shop" (Cursor, Qwen Code, Claude Code): the dashes stand for
 * separators, spaces and dashes alike, so real folders are walked for the one that comes out the same.
 */
export function unslug(slug: string): string | null {
  const want = slugOf(slug);
  let left = 4000;
  const go = (dir: string, rest: string): string | null => {
    if (!rest) return dir;
    let names: fs.Dirent[];
    try {
      names = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return null;
    }
    // The longest name first: "my-shop" before "my".
    for (const e of names.filter((x) => x.isDirectory()).map((x) => ({ n: x.name, s: slugOf(x.name) })).filter((x) => x.s && (rest === x.s || rest.startsWith(`${x.s}-`))).sort((a, b) => b.s.length - a.s.length)) {
      if (!left--) return null;
      const r = go(path.join(dir, e.n), rest.slice(e.s.length + 1));
      if (r) return r;
    }
    return null;
  };
  const drive = process.platform === 'win32' ? /^([a-z])-(.*)$/.exec(want) : null;
  return drive ? go(`${drive[1].toUpperCase()}:\\`, drive[2]) : process.platform === 'win32' ? null : go('/', want);
}

let Sqlite: typeof DatabaseSync | null = null;
export async function ready(): Promise<void> {
  if (!Sqlite) Sqlite = (await import('node:sqlite')).DatabaseSync;
}
const opened = <T>(file: string, run: (db: DatabaseSync, has: Set<string>) => T, none: T): T => {
  if (!Sqlite || !fs.existsSync(file)) return none;
  let db: DatabaseSync | null = null;
  try {
    db = new Sqlite(file, { readOnly: true });
    const has = new Set((db.prepare("select name from sqlite_master where type = 'table'").all() as Array<{ name: string }>).map((r) => r.name));
    return run(db, has);
  } catch {
    return none;
  } finally {
    db?.close();
  }
};
function opencode(file: string): PastFile[] {
  return opened(
    file,
    (db, has) => {
      const t = ['session_v2', 'session'].filter((x) => has.has(x));
      return t.flatMap((x) => (db.prepare(`select id, directory, time_updated from "${x}" order by time_updated desc limit 200`).all() as Array<{ id: string; directory: string; time_updated: number }>).map((r) => ({ agent: 'OpenCode', file, sid: r.id, dir: String(r.directory ?? ''), project: path.basename(String(r.directory ?? '').replace(/\\/g, '/')), mtime: r.time_updated, size: 1 })));
    },
    [],
  );
}
function* opencodeSaid(f: PastFile): Generator<Said> {
  const rows = opened(
    f.file,
    (db, has) => {
      const got: Array<{ role: unknown; data: string; at: number }> = [];
      if (has.has('session_message')) got.push(...(db.prepare('select type as role, data, time_created as at from session_message where session_id = ? order by seq limit 4000').all(f.sid!) as never[]));
      // Before that: a message holds the role, its parts hold the words.
      if (!got.length && has.has('message') && has.has('part')) got.push(...(db.prepare("select json_extract(m.data, '$.role') as role, p.data as data, p.time_created as at from part p join message m on m.id = p.message_id where p.session_id = ? order by p.time_created limit 4000").all(f.sid!) as never[]));
      return got;
    },
    [],
  );
  for (const r of rows) {
    if (r.role !== 'user' && r.role !== 'assistant') continue;
    try {
      const d = JSON.parse(r.data) as { text?: unknown; content?: unknown; type?: string };
      const text = words(d.type ? d : (d.text ?? d.content)).trim();
      if (text) yield { role: r.role, text, at: new Date(r.at).toISOString() };
    } catch {
      /* not a message */
    }
  }
}

/** What was said in one session, oldest first. `cwd` is told as soon as the file says which folder it ran in. */
export async function* talk(f: PastFile, until: number, cwd?: (dir: string) => void): AsyncGenerator<Said> {
  if (f.sid) return yield* opencodeSaid(f);
  if (/\.md$/i.test(f.file)) {
    if (f.size < 2_000_000) yield { role: 'assistant', text: `${path.basename(f.file)}: ${fs.readFileSync(f.file, 'utf8')}` };
    return;
  }
  if (f.file.endsWith('.json')) {
    if (f.size > 60_000_000) return;
    try {
      const j = JSON.parse(fs.readFileSync(f.file, 'utf8')) as { messages?: unknown[] };
      for (const m of j.messages ?? []) {
        const s = said(m);
        if (s && !isBookkeeping(s.text)) yield s;
      }
    } catch {
      /* half written */
    }
    return;
  }
  const rl = readline.createInterface({ input: fs.createReadStream(f.file, { encoding: 'utf8', highWaterMark: 1 << 18 }), crlfDelay: Infinity });
  let open: Said | null = null;
  try {
    for await (const line of rl) {
      if (Date.now() > until) break;
      if (line.length < 10) continue;
      let j: Record<string, unknown>;
      try {
        j = JSON.parse(line) as Record<string, unknown>;
      } catch {
        continue;
      }
      const dir = (j.payload as { cwd?: unknown } | undefined)?.cwd ?? j.cwd ?? (j.data as { context?: { cwd?: unknown } } | undefined)?.context?.cwd;
      if (typeof dir === 'string' && dir) cwd?.(dir);
      const s = said(j);
      if (!s) continue;
      if (s.part) {
        if (open && open.role === s.role) open.text += s.text;
        else {
          if (open && !isBookkeeping(open.text)) yield open;
          open = s;
        }
        continue;
      }
      if (!isBookkeeping(s.text)) yield s;
    }
    if (open && !isBookkeeping(open.text)) yield open;
  } finally {
    rl.close();
  }
}
