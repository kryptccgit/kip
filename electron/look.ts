// Batch reads (Plugins, Spend less): one tool that does several read-only steps in a single call. Reading parts of
// files, searching file contents and listing files each cost a round trip when asked one at a time, and every round
// trip re-reads the whole conversation. Asked together they cost one.
//
// It does only what Read, Grep and Glob already do without asking, and less: inside the thread's own folder, never a
// file that may hold secrets, never where one of the person's rules has something to say about the plain tool. A step
// it will not do says to use the plain tool, where the usual approval applies.
//
// What it shows does not count as read for Claude Code's Edit: the description says to Read a file before changing it.

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { z } from 'zod';
import { KIP, type ThreadMeta } from '../shared/types';
import * as codesearch from './codesearch';
import * as guard from './guard';
import * as mcphost from './mcphost';
import * as store from './store';

export const SERVER = 'batch';
export const ALLOWED = [`mcp__${SERVER}__look`];

const MAX_STEPS = 12;
const READ_LINES = 400;
const MAX_LINES = 800;
const STEP_CHARS = 16_000;
const TOTAL_CHARS = 60_000;
const MAX_HITS = 80;
const MAX_LIST = 200;
const FILE_BYTES = 2_000_000;
const GREP_BYTES = 1_000_000;
const GREP_MS = 3000;
const LIST_MS = 20_000;

/** On the setting alone (a Token use knob the presets own), read for the thread so the usage scan can pin it. */
export const mounted = (meta: ThreadMeta | undefined): boolean => !!meta && meta.projectId !== KIP && !!store.settingsFor(meta).lookTool;

let cwdOf: (tid: string) => string | null = () => null;
export function init(d: { cwdOf(tid: string): string | null }): void {
  cwdOf = d.cwdOf;
}

const DESCRIPTION =
  'Several read-only steps in one call: read parts of files, search file contents with a regular expression, list files by a glob. ' +
  "Use it whenever you want two or more of these and none depends on another's result: one call is one round trip instead of several. " +
  `Up to ${MAX_STEPS} steps, each answered under its own heading. Paths are inside this thread's folder. ` +
  'A search or a listing covers the folder\'s text files: ignored files, lock files and files that may hold secrets are left out. ' +
  'To change a file, read it with Read first: Edit does not count what this tool showed.';

const INSTRUCTIONS = 'Batch reads: look does several reads, searches and listings in one call. Prefer it over a run of single Read, Grep or Glob calls that do not depend on each other.';

const shape = () => ({
  steps: z
    .array(
      z.object({
        read: z.string().max(600).optional().describe('A file to read, relative to the thread folder'),
        from: z.number().int().min(1).optional().describe('For read: the first line, 1 unless said'),
        lines: z.number().int().min(1).max(MAX_LINES).optional().describe(`For read: how many lines, ${READ_LINES} unless said`),
        grep: z.string().max(300).optional().describe('A regular expression to search file contents for (capitals matter)'),
        in: z.string().max(600).optional().describe('For grep: a file or folder to search; the whole thread folder unless said'),
        list: z.string().max(300).optional().describe('A glob of files to list, like src/**/*.ts'),
      }),
    )
    .min(1)
    .max(MAX_STEPS)
    .describe('Each step has exactly one of read, grep or list'),
});

type Step = { read?: string; from?: number; lines?: number; grep?: string; in?: string; list?: string };
type Result = { content: Array<{ type: 'text'; text: string }>; isError?: boolean };

const lists = new Map<string, { at: number; files: string[] }>();
async function filesOf(root: string): Promise<string[]> {
  const had = lists.get(root);
  if (had && Date.now() - had.at < LIST_MS) return had.files;
  const files = (await codesearch.textFiles(root)).sort();
  lists.set(root, { at: Date.now(), files });
  if (lists.size > 12) lists.delete(lists.keys().next().value as string);
  return files;
}

/** A path inside the folder, as its relative form with forward slashes. Null: outside it, or through a link that leads out. */
function inside(root: string, p: string): string | null {
  const abs = path.resolve(root, p);
  const rel = path.relative(root, abs);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  try {
    const real = fs.realpathSync(abs);
    const r = path.relative(fs.realpathSync(root), real);
    if (r.startsWith('..') || path.isAbsolute(r)) return null;
  } catch {
    /* not there: the step says so itself */
  }
  return rel.replace(/\\/g, '/');
}

/** One of the person's rules has something to say about the plain tool for this: the step is theirs to approve there. */
function ruled(tool: 'Read' | 'Grep' | 'Glob', input: Record<string, unknown>, projectId: string | undefined): string | null {
  // A rule is matched on the path when there is one, so a search is also tried the way a plain Grep or Glob with no
  // path comes in: a rule on the pattern then covers the step too.
  const tries: Array<Record<string, unknown>> = tool === 'Read' ? [input] : [input, { pattern: input.pattern }];
  const r = tries.map((i) => guard.rule(tool, i, projectId)).find((x) => x && x.action !== 'allow');
  return r ? `Your rule "${r.name}" covers this. Use ${tool} for it, so the rule is asked.` : null;
}

/** A glob as a pattern over forward-slash paths: ** crosses folders, * and ? do not, {a,b} is a choice. */
export function globRe(glob: string): RegExp {
  let out = '';
  const g = glob.replace(/\\/g, '/').replace(/^\.\//, '');
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*') {
      if (g[i + 1] === '*') {
        i++;
        if (g[i + 1] === '/') {
          i++;
          out += '(?:.*/)?';
        } else out += '.*';
      } else out += '[^/]*';
    } else if (c === '?') out += '[^/]';
    else if (c === '{') {
      const end = g.indexOf('}', i);
      if (end < 0) out += '\\{';
      else {
        out += `(?:${g
          .slice(i + 1, end)
          .split(',')
          .map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
          .join('|')})`;
        i = end;
      }
    } else out += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${out}$`, process.platform === 'win32' ? 'i' : '');
}

const cut = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n)}\n(cut here: narrow the step)` : s);

function readStep(root: string, s: Step, projectId: string | undefined): string {
  const rel = inside(root, s.read!);
  if (rel === null) return 'Outside this thread\'s folder. Use Read for it.';
  // On Windows a colon in a name inside the folder is a stream (.env::$DATA reads .env): the secret check below would miss it.
  if (process.platform === 'win32' && rel.includes(':')) return 'A name with a colon. Use Read for it.';
  if (codesearch.secretFile(rel)) return 'A file that may hold secrets. Use Read for it, so the usual approval applies.';
  const abs = path.join(root, rel);
  try {
    // The file actually opened: a link named config.txt may lead to .env.
    if (codesearch.secretFile(fs.realpathSync.native(abs))) return 'A file that may hold secrets. Use Read for it, so the usual approval applies.';
  } catch {
    /* not there: the stat below says so */
  }
  const rule = ruled('Read', { file_path: abs }, projectId);
  if (rule) return rule;
  let st: fs.Stats;
  try {
    st = fs.statSync(abs);
  } catch {
    return 'No such file.';
  }
  if (!st.isFile()) return 'Not a file. List it with a list step.';
  if (st.size > FILE_BYTES) return `A file of ${Math.round(st.size / 1024)} KB: too large here. Use Read with an offset.`;
  const buf = fs.readFileSync(abs);
  if (buf.subarray(0, 4000).includes(0)) return 'Not a text file.';
  const all = buf.toString('utf8').split(/\r?\n/);
  const from = Math.min(Math.max(1, s.from ?? 1), Math.max(1, all.length));
  const to = Math.min(all.length, from - 1 + Math.min(s.lines ?? READ_LINES, MAX_LINES));
  const body: string[] = [];
  let size = 0;
  let last = from - 1;
  for (let i = from - 1; i < to; i++) {
    const l = `${i + 1}: ${all[i].length > 2000 ? `${all[i].slice(0, 2000)} (line cut)` : all[i]}`;
    if (size + l.length > STEP_CHARS) break;
    body.push(l);
    size += l.length + 1;
    last = i + 1;
  }
  return `Lines ${from} to ${last} of ${all.length}${last < all.length ? ` (more from line ${last + 1})` : ''}:\n${body.join('\n')}`;
}

/** The agent's pattern over a file's lines, with a time limit: a pattern like (a+)+b would hold the app. Gives the indexes that match. */
const grepBox = vm.createContext({ re: null as RegExp | null, lines: [] as string[] });
const grepScript = new vm.Script('(() => { const out = []; for (let i = 0; i < lines.length; i++) if (re.test(lines[i])) out.push(i); return out; })()');

async function grepStep(root: string, s: Step, projectId: string | undefined): Promise<string> {
  const where = s.in?.trim() ? inside(root, s.in.trim()) : '';
  if (where === null) return 'Outside this thread\'s folder. Use Grep for it.';
  const rule = ruled('Grep', { pattern: s.grep, path: where ? path.join(root, where) : root }, projectId);
  if (rule) return rule;
  let re: RegExp;
  try {
    re = new RegExp(s.grep!);
  } catch {
    re = new RegExp(s.grep!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  }
  const all = await filesOf(root);
  const files = where ? all.filter((f) => f === where || f.startsWith(`${where}/`)) : all;
  if (!files.length) return where ? `No text file under ${where}.` : 'No text file here.';
  const hits: string[] = [];
  let more = 0;
  let seen = 0;
  let slow = '';
  let realRoot = root;
  try {
    realRoot = fs.realpathSync(root);
  } catch {
    /* the reads below fail and are skipped */
  }
  const t0 = Date.now();
  for (const f of files) {
    if (Date.now() - t0 > GREP_MS) break;
    seen++;
    let text: string;
    try {
      const abs = path.join(root, f);
      if (fs.lstatSync(abs).isSymbolicLink()) {
        // git lists a link by its own name: one that leads out of the folder, or to a file that may hold secrets, is skipped.
        const real = fs.realpathSync(abs);
        const r = path.relative(realRoot, real);
        if (r.startsWith('..') || path.isAbsolute(r) || codesearch.secretFile(real)) continue;
      }
      const st = fs.statSync(abs);
      if (!st.isFile() || st.size > GREP_BYTES) continue;
      text = fs.readFileSync(abs, 'utf8');
    } catch {
      continue;
    }
    const lines = text.split(/\r?\n/);
    let found: number[] = [];
    try {
      grepBox.re = re;
      grepBox.lines = lines;
      found = grepScript.runInContext(grepBox, { timeout: Math.max(50, GREP_MS - (Date.now() - t0)) }) as number[];
    } catch {
      seen--;
      slow = f;
      break;
    } finally {
      grepBox.lines = [];
    }
    for (const i of found) {
      if (hits.length < MAX_HITS) hits.push(`${f}:${i + 1}: ${lines[i].trim().slice(0, 300)}`);
      else more++;
    }
  }
  const left = files.length - seen;
  const late = slow
    ? `\n(Out of time in ${slow}: ${left} of ${files.length} files not searched. Make the pattern simpler, or name a folder with in.)`
    : left > 0
      ? `\n(${left} of ${files.length} files not searched in time: name a folder with in)`
      : '';
  const tail = `${more ? `\n(${more} more matches: narrow the pattern or the folder)` : ''}${late}`;
  if (!hits.length) return `No match in ${seen} file${seen === 1 ? '' : 's'}.${tail}`;
  return `${hits.length + more} match${hits.length + more === 1 ? '' : 'es'}:\n${hits.join('\n')}${tail}`;
}

async function listStep(root: string, s: Step, projectId: string | undefined): Promise<string> {
  const glob = s.list!.trim();
  const pre = glob.replace(/[*?{].*$/, '');
  const rel = inside(root, pre || '.');
  if (rel === null) return 'Outside this thread\'s folder. Use Glob for it.';
  // C:/proj* names the folder's neighbours too, not only its own files.
  if (path.isAbsolute(pre) && !rel && glob.length > pre.length && !/[\\/]$/.test(pre)) return 'Outside this thread\'s folder. Use Glob for it.';
  const rule = ruled('Glob', { pattern: glob, path: root }, projectId);
  if (rule) return rule;
  // The listed files are relative to the folder: an absolute glob inside it is matched in its relative form.
  const g = path.isAbsolute(pre) ? `${rel}${rel && /[\\/]$/.test(pre) ? '/' : ''}${glob.slice(pre.length)}` || '**' : glob;
  const re = globRe(/[*?{]/.test(g) ? g : `${g.replace(/\/+$/, '')}/**`);
  const found = (await filesOf(root)).filter((f) => re.test(f));
  if (!found.length) return 'No file matches (ignored files, lock files and files that may hold secrets are not listed).';
  return `${found.length} file${found.length === 1 ? '' : 's'}${found.length > MAX_LIST ? `, the first ${MAX_LIST}` : ''}:\n${found.slice(0, MAX_LIST).join('\n')}`;
}

export async function look(tid: string, steps: Step[]): Promise<Result> {
  const root = cwdOf(tid);
  if (!root) return { content: [{ type: 'text', text: 'This thread has no folder to look in.' }], isError: true };
  const projectId = store.thread(tid)?.projectId;
  const out: string[] = [];
  let size = 0;
  for (let i = 0; i < Math.min(steps.length, MAX_STEPS); i++) {
    const s = steps[i] ?? {};
    const kinds = [s.read, s.grep, s.list].filter((x) => typeof x === 'string' && x.trim()).length;
    const head = s.read ? `read ${s.read}` : s.grep ? `grep ${s.grep}${s.in ? ` in ${s.in}` : ''}` : s.list ? `list ${s.list}` : 'nothing';
    let body: string;
    if (size > TOTAL_CHARS) body = 'Not done: the answer is full. Ask again for this step.';
    else if (kinds !== 1) body = 'A step needs exactly one of read, grep or list.';
    else {
      try {
        body = s.read ? readStep(root, s, projectId) : s.grep ? await grepStep(root, s, projectId) : await listStep(root, s, projectId);
      } catch (e) {
        body = `Could not: ${(e as Error).message}`;
      }
    }
    const part = `=== ${i + 1}. ${head}\n${cut(body, STEP_CHARS + 400)}`;
    size += part.length;
    out.push(part);
  }
  return { content: [{ type: 'text', text: out.join('\n\n') }] };
}

type Sdk = typeof import('@anthropic-ai/claude-agent-sdk');
/** In process, for Claude Code threads. */
export function sdkServer(sdk: Sdk, tid: string) {
  const tool = sdk.tool('look', DESCRIPTION, shape(), async (a: { steps: Step[] }): Promise<Result> => look(tid, a.steps ?? []), { annotations: { readOnlyHint: true } });
  return sdk.createSdkMcpServer({ name: SERVER, version: '1.0.0', instructions: INSTRUCTIONS, alwaysLoad: true, tools: [tool] });
}

// ACP agents get the same tool over http, on the same setting.
const host = mcphost.threadHost({
  name: 'krypt-batch',
  instructions: INSTRUCTIONS,
  on: () => true,
  define: (tid, register) => register('look', { description: DESCRIPTION, inputSchema: shape(), annotations: { readOnlyHint: true } }, async (a: { steps: Step[] }) => look(tid, a.steps ?? [])),
});
export const warm = host.warm;
export const endRun = host.endRun;
export const stop = host.stop;
export function forAcp(tid: string): mcphost.AcpServer | null {
  if (!mounted(store.thread(tid))) return null;
  return host.forAcp(tid, SERVER);
}
