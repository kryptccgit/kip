import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { REPEATED } from '../shared/apptools';
import { DEFAULT_RULES, type ApprovalRule, type Item, type RuleTest, type RunLimits } from '../shared/types';
import * as bus from './bus';
import * as overview from './overview';
import * as store from './store';

/** How the empty-reply retry starts. goal.ts and reping.ts find the retried turn by it, so it is one constant. */
export const EMPTY_RETRY = 'Your last reply came back empty.';

// Run safety, for both runtimes:
// - standing approval rules ("always ask before git push"), checked before a call runs;
// - a loop guard for an agent that keeps making the same call;
// - limits on unattended runs (time, tool calls), which pause with a "Keep going?" card;
// - one more try when a turn ends with nothing at all.

export interface Deps {
  send(tid: string, text: string): Promise<void>;
  interrupt(tid: string): Promise<void>;
  isRunning(tid: string): boolean;
  /** Someone answered a checkpoint. */
  onCheckpoint(tid: string, go: boolean, itemId: string): void;
  /** Nobody watches this thread and the spending ceiling is reached: nothing more starts in it by itself. */
  held(tid: string): boolean;
}
let deps: Deps;
export function init(d: Deps): void {
  deps = d;
}

// ── Rules ─────────────────────────────────────────────────────────────────

/** The text a rule's words are matched against: the command, path or URL, else the whole input. */
export function callText(input: Record<string, unknown>): string {
  const i = input ?? {};
  const main = [i.command, i.file_path, i.path, i.url, i.notebook_path, i.text, i.query].filter((v) => typeof v === 'string').join(' ');
  if (main) return main;
  try {
    return JSON.stringify(i);
  } catch {
    return '';
  }
}

const globRe = (g: string): RegExp => new RegExp(`^${g.trim().replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`, 'i');

/** One path written any way Windows takes it (C:\x, C:/x, C:\\x, Git Bash's /c/x) reads the same. Lowercase text in. */
const slashes = (s: string): string => s.replace(/\\+/g, '/').replace(/(^|[\s'"=(])\/([a-z])\//g, '$1$2:/');

/** The command line a call runs and the shell it is for. `script` is '' when a shell call does not say its command. */
export interface ShellCall {
  tool: 'Bash' | 'PowerShell';
  script: string;
}
const shellCall = (tool: string, input: Record<string, unknown>): ShellCall | undefined =>
  SHELL.has(tool) || typeof input?.command === 'string' ? { tool: tool === 'PowerShell' ? 'PowerShell' : 'Bash', script: typeof input?.command === 'string' ? input.command : '' } : undefined;

/** An Allow rule's plain words cover a command line only when every command on it starts with them: `npm test` is not `rm -r src; npm test`. */
function allowsCommand(words: string, sh: ShellCall): boolean {
  const w = squash(words).toLowerCase();
  const starts = (part: string): boolean => {
    const c = squash(part).toLowerCase();
    return [[c, w], [slashes(c), slashes(w)]].some(([a, b]) => a === b || a.startsWith(`${b} `));
  };
  if (squash(sh.script).toLowerCase() === w) return true;
  const parts = shellParts(sh.script, sh.tool);
  return !!parts?.length && parts.every(starts);
}

function matches(r: ApprovalRule, tool: string, text: string, sh?: ShellCall): boolean {
  const tools = r.tools.split(',').map((t) => t.trim()).filter(Boolean);
  if (tools.length && !tools.some((t) => globRe(t).test(tool))) return false;
  const m = r.match.trim();
  if (!m) return true;
  // An agent that sends its command as a list has it inside JSON in `text`, where a pattern for a command's start finds
  // nothing: the command itself is read too. Allow reads only the command, not the title the agent wrote beside it.
  const lines = !sh?.script || sh.script === text ? [text] : r.action === 'allow' ? [sh.script] : [text, sh.script];
  const re = /^\/(.+)\/([a-z]*)$/s.exec(m);
  if (re) {
    let pattern: RegExp;
    try {
      pattern = new RegExp(re[1], (re[2].includes('i') ? re[2] : `${re[2]}i`).replace(/[gy]/g, ''));
    } catch {
      return false;
    }
    // A pattern that can't finish (a huge call, a slow pattern) counts as a hit for Never and Ask: the agent's text must not slip past a rule by being long.
    return lines.some((l) => {
      const hit = reTry(pattern, l, 1_000_000);
      return hit === undefined ? r.action !== 'allow' : !!hit;
    });
  }
  if (r.action === 'allow' && sh) return allowsCommand(m, sh);
  const w = m.toLowerCase();
  return lines.some((l) => {
    const t = l.toLowerCase();
    return t.includes(w) || slashes(t).includes(slashes(w));
  });
}

// ── Automation grants ─────────────────────────────────────────────────────
// A grant says what a run may do, so it is matched the strict way round: a shell command is cut into the
// commands it chains and every one of them must be granted; a path must sit inside the granted folder.
// (A Never or Ask rule's words are matched loosely, anywhere in the call, because such a rule exists to catch things.)

const SHELL = new Set(['Bash', 'PowerShell']);
/** Tools that write one file, and the input that names it. */
const PATHS: Record<string, string> = { Write: 'file_path', Edit: 'file_path', MultiEdit: 'file_path', NotebookEdit: 'notebook_path' };
/** A call's fields that hold the agent's own words, not what the call acts on: they never meet a grant. */
const FREE_TEXT = /^(text|body|title|message|content|description|comment|prompt|query|subject|summary|note|notes|markdown|html|caption)$/i;

/** A person's regex, run with a time limit: the text is the agent's, and a pattern like (a+)+b would hold the app. */
const reBox = vm.createContext({ re: null as RegExp | null, text: '' });
const reScript = new vm.Script('re.exec(text)');
/** undefined when the pattern could not be run (text over `max`, out of time), which is not the same as no match. */
function reTry(re: RegExp, text: string, max = 20_000): RegExpExecArray | null | undefined {
  if (text.length > max) return undefined;
  // The limit is time on the clock, so on a busy computer a short, harmless line can run out of it: that one gets a second try.
  for (const timeout of text.length < 2000 ? [50, 400] : [50]) {
    try {
      reBox.re = re;
      reBox.text = text;
      return reScript.runInContext(reBox, { timeout }) as RegExpExecArray | null;
    } catch {
      // Out of time.
    }
  }
  return undefined;
}
export function reExec(re: RegExp, text: string): RegExpExecArray | null {
  return reTry(re, text) ?? null;
}
const reWhole = (re: RegExp, text: string): boolean => {
  const m = reExec(re, text);
  return !!m && m.index === 0 && m[0].length === text.length;
};

/** What a command word may hold outside quotes. Anything else means something to bash or PowerShell. */
const PLAIN = /[\p{L}\p{N} \t_\-./:=@,+%~^*?]/u;
/** $NAME (and $?): a value put in place, nothing run. Not ${…}, $(…), $[…], $'…'. */
const VAR = /[A-Za-z_?]/;

/**
 * The commands a shell line runs, one per item, or null when the line is more than plain commands chained
 * together: a command inside another, a redirect to a file, a subshell, a comment, an escape, a function.
 * It only accepts what it fully understands, in the shell the tool runs: anything else fits a grant with no words only.
 */
export function shellParts(command: string, tool = 'Bash'): string[] | null {
  const ps = tool === 'PowerShell';
  // PowerShell reads curly quotes as quotes.
  if (/[‘-‟\u0000]/.test(command)) return null;
  const out: string[] = [];
  let cur = '';
  const push = (): void => {
    if (cur.trim()) out.push(cur.trim().replace(/[ \t]+/g, ' '));
    cur = '';
  };
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    const next = command[i + 1] ?? '';
    if (c === "'") {
      // Literal in both shells up to the next quote.
      const end = command.indexOf("'", i + 1);
      if (end < 0) return null;
      cur += command.slice(i, end + 1);
      i = end;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      for (; j < command.length && command[j] !== '"'; j++) {
        const d = command[j];
        if (d === '`' || (d === '\\' && !ps) || (d === '$' && !VAR.test(command[j + 1] ?? ''))) return null;
      }
      if (j >= command.length) return null;
      cur += command.slice(i, j + 1);
      i = j;
      continue;
    }
    if (c === '$') {
      if (!VAR.test(next)) return null;
      cur += c;
      continue;
    }
    if (c === '\\' && ps) {
      cur += c;
      continue;
    }
    if (c === '>') {
      // Only a redirect that writes no file: 2>&1, >/dev/null in bash, >$null in PowerShell.
      const m = (ps ? /^(&\d+|\s*\$null)(?=$|[\s;|&])/i : /^(&\d+|\s*\/dev\/null)(?=$|[\s;|&])/).exec(command.slice(i + 1));
      if (!m) return null;
      cur += c + m[0];
      i += m[0].length;
      continue;
    }
    if (c === '\n' || c === '\r' || c === ';' || c === '|' || c === '&') {
      if ((c === '|' || c === '&') && next === c) i++;
      push();
      continue;
    }
    if (!PLAIN.test(c)) return null;
    cur += c;
  }
  push();
  return out;
}

const squash = (t: string): string => t.trim().replace(/[ \t]+/g, ' ');
/** "npm test" covers exactly that; "npm test *" covers it with anything after. Flags can turn a harmless command into another one. */
const coversCommand = (cmd: string, words: string): boolean => {
  const w = squash(words);
  if (!w.endsWith('*')) return squash(cmd) === w;
  const head = squash(w.slice(0, -1));
  const c = squash(cmd);
  return !!head && (c === head || c.startsWith(`${head} `));
};
const asRegex = (m: string): RegExp | null => {
  const re = /^\/(.+)\/([a-z]*)$/s.exec(m);
  if (!re) return null;
  try {
    return new RegExp(re[1], re[2]);
  } catch {
    return /$^/;
  }
};

/**
 * Where a path really is: links followed as far as the path exists, so a link inside a granted folder can't lead out of it.
 * A link to something missing is followed to where its target would be (writing through it creates the target). null: a link loop.
 */
function realPath(p: string): string | null {
  let rest = '';
  let cur = p;
  let hops = 0;
  for (;;) {
    try {
      return path.join(fs.realpathSync.native(cur), rest);
    } catch {
      let link = false;
      try {
        link = fs.lstatSync(cur).isSymbolicLink();
      } catch {
        // The name really is missing.
      }
      if (link) {
        if (++hops > 40) return null;
        try {
          cur = path.resolve(path.dirname(cur), fs.readlinkSync(cur));
        } catch {
          return null;
        }
        continue;
      }
      const up = path.dirname(cur);
      if (up === cur) return p;
      rest = path.join(path.basename(cur), rest);
      cur = up;
    }
  }
}
const fold = (p: string): string => (process.platform === 'win32' ? p.toLowerCase() : p);

type Kind = 'command' | 'path' | 'url' | 'other';
/** Whether one grant covers one piece of work: a single command, a file, an address, or one of a call's values. */
function grantFits(g: { tool: string; match: string }, tool: string, text: string, kind: Kind, cwd: string | null): boolean {
  const tools = g.tool.split(',').map((t) => t.trim()).filter(Boolean);
  if (!tools.length || !tools.some((t) => globRe(t).test(tool))) return false;
  const m = g.match.trim();
  if (!m) return true;
  const re = asRegex(m);
  if (kind === 'command') return re ? reWhole(re, squash(text)) : coversCommand(text, m);
  if (kind === 'path') {
    if (!cwd || !text) return false;
    const root = realPath(path.resolve(cwd));
    const file = realPath(path.resolve(cwd, text));
    if (!root || !file) return false;
    if (re) {
      // The person's pattern is about paths inside the thread's folder, written with forward slashes.
      const rel = path.relative(root, file);
      return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel) && reWhole(re, rel.split(path.sep).join('/'));
    }
    const real = realPath(path.resolve(cwd, m));
    if (!real) return false;
    const folder = fold(real);
    const f = fold(file);
    return f === folder || f.startsWith(folder.endsWith(path.sep) ? folder : folder + path.sep);
  }
  if (kind === 'url') {
    if (re) return reWhole(re, text);
    let u: URL;
    try {
      u = new URL(text);
    } catch {
      return false;
    }
    // A site by name (example.com, and its subdomains), or an address: exactly, or what starts with it when it ends in *.
    if (!m.includes('/')) return u.hostname.toLowerCase() === m.toLowerCase() || u.hostname.toLowerCase().endsWith(`.${m.toLowerCase()}`);
    return m.endsWith('*') ? text.startsWith(m.slice(0, -1)) && u.origin === new URL(m.slice(0, -1)).origin : text === m;
  }
  if (re) return reWhole(re, text);
  return m.endsWith('*') ? text.startsWith(m.slice(0, -1)) : text === m;
}

/**
 * Whether a tool call is covered by an automation's grants, and the pieces of it that are not.
 * Every command in a chained shell line needs a grant of its own.
 */
export function granted(list: { tool: string; match: string }[], tool: string, input: Record<string, unknown>, cwd: string | null): { ok: boolean; missing: string[] } {
  const i = input ?? {};
  const any = (): boolean => list.some((g) => !g.match.trim() && grantFits(g, tool, '', 'other', cwd));
  // Anything that takes a command is a shell, whatever it is called.
  if (SHELL.has(tool) || typeof i.command === 'string') {
    const command = String(i.command ?? '');
    // "Bash, anything" is the person's own choice, and the only grant that covers what can't be cut into plain commands.
    if (any()) return { ok: true, missing: [] };
    const parts = shellParts(command, tool);
    if (!parts) return { ok: false, missing: [command] };
    const missing = parts.filter((p) => !list.some((g) => grantFits(g, tool, p, 'command', cwd)));
    return { ok: parts.length > 0 && !missing.length, missing };
  }
  if (tool in PATHS) {
    const file = typeof i[PATHS[tool]] === 'string' ? (i[PATHS[tool]] as string) : '';
    const ok = !!file && list.some((g) => grantFits(g, tool, file, 'path', cwd));
    return { ok, missing: ok ? [] : [file] };
  }
  if (typeof i.url === 'string') {
    const ok = list.some((g) => grantFits(g, tool, i.url as string, 'url', cwd));
    return { ok, missing: ok ? [] : [i.url] };
  }
  if (any()) return { ok: true, missing: [] };
  // Another tool: the grant's words must be one of the call's own values (a channel, a repository, an id), not words somewhere in its text.
  // The agent writes the free text (a title, a message body), so a value there names no target and covers nothing.
  const values = Object.entries(i)
    .filter(([k, v]) => !FREE_TEXT.test(k) && (typeof v === 'string' ? v.length <= 200 && !/[\r\n]/.test(v) : typeof v === 'number' || typeof v === 'boolean'))
    .map(([, v]) => String(v));
  const ok = list.some((g) => values.some((v) => grantFits(g, tool, v, 'other', cwd)));
  return { ok, missing: ok ? [] : [callText(i)] };
}

/** The grant to offer for a call a test run wanted: exact when it is short and holds nothing secret, else its first words and anything after. */
export function grantFor(tool: string, input: Record<string, unknown>, part?: string, clean: (s: string) => string = (s) => s): string {
  if (part !== undefined) {
    const p = squash(part);
    // The exact command whenever it can be shown: a star grant covers every flag after it, and some flags write files (git log --output=).
    if (p.length <= 200 && clean(p) === p) return p;
    const words = p.split(' ');
    const head = words.slice(0, /^(git|npm|pnpm|yarn|npx|gh|cargo|go|docker|kubectl|make|python|python3|node|uv|pip|dotnet)$/.test(words[0] ?? '') ? 2 : 1).join(' ');
    return clean(head) === head && head.length <= 60 ? `${head} *` : '';
  }
  if (tool in PATHS) return '';
  if (typeof input?.url === 'string') {
    try {
      return new URL(input.url).hostname;
    } catch {
      return '';
    }
  }
  return '';
}

/** An allow rule that names nothing would wave every call through: it matches nothing instead. */
const tooWide = (r: ApprovalRule): boolean => r.action === 'allow' && !r.match.trim() && !r.tools.split(',').some((t) => t.trim() && t.trim() !== '*');

const rank = (hits: ApprovalRule[]): ApprovalRule | undefined => hits.find((r) => r.action === 'deny') ?? hits.find((r) => r.action === 'ask') ?? hits[0];

/**
 * The rule that applies to this call in this project. Never wins over ask, and ask over allow.
 * sh: the command it runs, when the caller knows it better than the input's `command` says (an ACP agent's call).
 */
export function rule(tool: string, input: Record<string, unknown>, projectId?: string, rules: ApprovalRule[] = store.settings().rules, sh: ShellCall | undefined = shellCall(tool, input)): ApprovalRule | undefined {
  const text = callText(input);
  return rank(rules.filter((r) => r.enabled && !tooWide(r) && (!r.projectId || r.projectId === projectId) && matches(r, tool, text, sh)));
}

/** The built-in rules' patterns before 2026-12-22: they missed `rm -fr`, `rm -r -f`, `git -C x push`. */
const OLD_DEFAULTS: Record<string, { match: string; name: string }> = {
  push: { match: '/\\bgit\\s+push\\b/', name: 'Pushing with git' },
  publish: { match: '/\\b(npm|pnpm|yarn|cargo)\\s+publish\\b/', name: 'Publishing a package' },
  wipe: { match: '/\\brm\\s+-[a-z]*r[a-z]*f|Remove-Item[^\\n]*-Recurse/', name: 'Deleting folders with rm -rf' },
};
/** Saved built-in rules still on an old pattern get today's. One the person changed stays, and on/off, action, tools and project are theirs. */
export function upgradeDefaults(rules: ApprovalRule[]): { rules: ApprovalRule[]; changed: string[] } {
  const changed: string[] = [];
  const out = rules.map((r) => {
    const old = OLD_DEFAULTS[r.id];
    const now = DEFAULT_RULES.find((d) => d.id === r.id);
    if (!old || !now || r.match !== old.match) return r;
    changed.push(r.name);
    return { ...r, match: now.match, name: r.name === old.name ? now.name : r.name };
  });
  return { rules: out, changed };
}

/**
 * A dry run: how each rule (on or off) would have treated the tool calls in
 * recent threads, so a rule can be tried before it is turned on.
 */
export function whatIf(rules: ApprovalRule[], days = 14): RuleTest {
  const since = Date.now() - days * 86_400_000;
  const out = new Map(rules.map((r) => [r.id, { id: r.id, hits: 0, examples: [] as RuleTest['rules'][number]['examples'] }]));
  let calls = 0;
  let threads = 0;
  const recent = store.threads().filter((t) => t.updatedAt >= since).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 80);
  for (const t of recent) {
    let any = false;
    for (const it of store.items(t.id)) {
      if (it.kind !== 'tool' || calls >= 5000) continue;
      calls++;
      any = true;
      const text = callText(it.input);
      for (const r of rules) {
        if (tooWide(r) || (r.projectId && r.projectId !== t.projectId) || !matches(r, it.name, text, shellCall(it.name, it.input))) continue;
        const o = out.get(r.id)!;
        o.hits++;
        if (o.examples.length < 5) o.examples.push({ thread: t.title, tool: it.name, line: text.replace(/\s+/g, ' ').trim().slice(0, 160) || overview.toolLine(it) });
      }
    }
    if (any) threads++;
  }
  return { calls, threads, rules: [...out.values()] };
}

/** One made-up call against the rules: which rule would catch it. */
export function testCall(rules: ApprovalRule[], tool: string, text: string): ApprovalRule | null {
  const name = tool.trim();
  const sh = SHELL.has(name) ? shellCall(name, { command: text }) : undefined;
  const hits = rules.filter((r) => !tooWide(r) && matches(r, name, text, sh));
  return rank(hits.filter((r) => r.enabled)) ?? hits[0] ?? null;
}

// ── Loop guard ────────────────────────────────────────────────────────────
const LIMITS = { warn: 3, stop: 5 };
/** For the app's own tools that are called again on purpose (REPEATED): room to scroll a long page or wait out an installer. */
const LIMITS_REPEATED = { warn: 20, stop: 30 };
/** When the same call in a row is refused, and when it stops the turn. */
export const loopLimits = (name: string): { warn: number; stop: number } => (REPEATED.includes(name) ? LIMITS_REPEATED : LIMITS);
/** Per thread and agent (the main loop, or each subagent): the last call and how often it came in a row. */
const calls = new Map<string, { sig: string; n: number }>();
const callKey = (tid: string, agent?: string): string => `${tid}\u0000${agent ?? ''}`;
const ofThread = (key: string, tid: string): boolean => key.startsWith(`${tid}\u0000`);
/** Asking the same thing again is how these wait on something: polling, not a loop. */
const POLLING = new Set(['TodoWrite', 'BashOutput', 'TaskOutput', 'TaskGet', 'TaskList', 'ReadNotifications', 'CronList', 'ListAgents', 'WaitForMcpServers']);

const signature = (name: string, input: Record<string, unknown>): string => {
  try {
    return `${name}:${JSON.stringify(input)}`;
  } catch {
    return name;
  }
};

/**
 * A tool call is about to run (Claude Code) or has started (ACP). Same call,
 * same input, again and again: warn at 3 (Claude Code refuses the call with
 * a nudge), stop the turn at 5 (later for REPEATED tools). Subagents run side by side, so each counts on
 * its own (agent: Claude Code's agent_id, absent on the main loop).
 */
export function onToolCall(tid: string, name: string, input: Record<string, unknown>, agent?: string): 'ok' | 'warn' | 'stop' {
  watchTool(tid);
  if (!store.settings().loopGuard || POLLING.has(name)) return 'ok';
  const key = callKey(tid, agent);
  const sig = signature(name, input);
  const prev = calls.get(key);
  const n = prev && prev.sig === sig ? prev.n + 1 : 1;
  calls.set(key, { sig, n });
  const at = loopLimits(name);
  if (n >= at.stop) {
    calls.delete(key);
    const what = typeof input?.command === 'string' ? `\`${input.command.length > 80 ? `${input.command.slice(0, 80)}…` : input.command}\`` : overview.toolLine({ kind: 'tool', id: '', name, input, status: 'running' });
    bus.notice(tid, 'warn', `Stopped: it called ${name} ${n} times in a row with the same input (${what}). Tell it what to try instead, or send "continue".`);
    void deps.interrupt(tid);
    return 'stop';
  }
  return n >= at.warn ? 'warn' : 'ok';
}

export const LOOP_NUDGE = 'You have made this exact call several times in a row with the same input and it is not getting anywhere. Do not repeat it. Try a different approach, or stop and explain what is blocking you.';

function clearCalls(tid: string): void {
  for (const k of [...calls.keys()]) if (ofThread(k, tid)) calls.delete(k);
}

/** A new message from the person starts the count again. */
export function onUserMessage(tid: string): void {
  clearCalls(tid);
  retried.delete(tid);
  pausing.delete(tid);
}

/** The thread is gone (or its sessions dropped): nothing of it stays in memory here. */
export const forget = onUserMessage;

// ── Unattended runs: time and tool limits ─────────────────────────────────
interface Watch {
  limits: RunLimits;
  started: number;
  tools: number;
  timer: ReturnType<typeof setInterval>;
}
const watched = new Map<string, Watch>();
/** Stopped at a limit, with a "Keep going?" card on its way: the stop isn't the end of the run. */
const pausing = new Set<string>();

/** An automation run started in this thread: pause it at its limits. */
export function watch(tid: string, limits: RunLimits): void {
  unwatch(tid);
  const w: Watch = { limits, started: Date.now(), tools: 0, timer: setInterval(() => checkTime(tid), 30_000) };
  w.timer.unref?.();
  watched.set(tid, w);
}

export function unwatch(tid: string): void {
  const w = watched.get(tid);
  if (w) clearInterval(w.timer);
  watched.delete(tid);
}

/** A watched run sat idle this long (a workflow's wait, a card nobody answered): not working time. */
export function rested(tid: string, ms: number): void {
  const w = watched.get(tid);
  if (w) w.started = Math.min(Date.now(), w.started + ms);
}

function watchTool(tid: string): void {
  const w = watched.get(tid);
  if (!w) return;
  w.tools++;
  if (w.limits.tools > 0 && w.tools >= w.limits.tools) pause(tid, `This run has made ${w.tools} tool calls, its limit.`);
}

function checkTime(tid: string): void {
  const w = watched.get(tid);
  if (!w || !deps.isRunning(tid)) return;
  const mins = (Date.now() - w.started) / 60_000;
  if (w.limits.minutes > 0 && mins >= w.limits.minutes) pause(tid, `This run has worked for ${Math.round(mins)} minutes, its limit.`);
}

const hasPending = (tid: string): boolean => store.items(tid).some((i) => i.kind === 'checkpoint' && i.status === 'pending');

/** The turn was stopped to ask "Keep going?": the runtime doesn't count it as ended. */
export const atLimit = (tid: string): boolean => pausing.has(tid);

function pause(tid: string, why: string): void {
  if (hasPending(tid)) return;
  const w = watched.get(tid);
  if (w) {
    // Counting starts again when the person says to keep going.
    w.started = Date.now();
    w.tools = 0;
  }
  pausing.add(tid);
  void deps.interrupt(tid).then(() => {
    bus.item(tid, { kind: 'checkpoint', id: `cp:${store.id()}`, text: `${why} Keep going?`, status: 'pending' });
  });
}

/** The answer to a "Keep going?" card. */
export function decideCheckpoint(tid: string, itemId: string, go: boolean): boolean {
  const it = store.findItem(tid, itemId);
  if (!it || it.kind !== 'checkpoint' || it.status !== 'pending') return false;
  pausing.delete(tid);
  bus.item(tid, { ...it, status: go ? 'continued' : 'stopped' });
  deps.onCheckpoint(tid, go, itemId);
  // A workflow's own "go on?" card (automations.ts) sends its next step itself.
  if (go && !itemId.startsWith('wf:')) void deps.send(tid, 'Keep going where you left off.');
  return true;
}

// ── Empty turns ───────────────────────────────────────────────────────────
const retried = new Set<string>();

/** A turn ended well: if it said and did nothing at all, ask once more. Returns true when it did. */
export function afterTurn(tid: string): boolean {
  if (deps.isRunning(tid) || !willRetry(tid)) return false;
  retried.add(tid);
  bus.notice(tid, 'info', 'The model answered with nothing. Asking once more.');
  void deps.send(tid, `${EMPTY_RETRY} Please continue with the task.`).then(() => retried.add(tid));
  return true;
}

/** Whether the turn that just ended gets the one more try: a teammate's empty answer is not passed on before it. */
export function willRetry(tid: string): boolean {
  if (!store.settings().emptyRetry || deps.held(tid)) return false;
  const items = store.items(tid);
  let i = items.length - 1;
  while (i >= 0 && items[i].kind !== 'user') i--;
  if (i < 0) return false;
  // A slash command (/compact, /clear) is done when it ends: no words are owed.
  const asked = items[i];
  if (asked.kind === 'user' && asked.text.trimStart().startsWith('/')) return false;
  const turn = items.slice(i + 1);
  const empty = !turn.some((x: Item) => (x.kind === 'text' && x.text.trim()) || x.kind === 'tool' || x.kind === 'approval' || x.kind === 'question' || x.kind === 'plan' || x.kind === 'checkpoint');
  const ended = turn.some((x) => x.kind === 'result' && x.ok);
  return empty && ended && !retried.has(tid);
}
