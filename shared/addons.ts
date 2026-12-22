// Plugins people share: what is in one, read and
// cleaned. The format is Claude Code's plugin folder (.claude-plugin/plugin.json, skills/, commands/, agents/, .mcp.json),
// so what is out there already works here and what is shared from here works there. Three kinds of part come in: skills,
// agents and connectors. Nothing that runs by itself does: hooks, language servers, a skill's own permissions and the
// commands a skill runs while it loads are left out and named. Pure: electron/addons.ts reads and writes the files.

export const TOPIC = 'kip-agent-plugin';
/** Where to look on GitHub: the topics plugin and skill authors tag theirs with, for every agent whose parts can be read here. */
export const SHELVES = [
  { id: 'krypt', label: 'Made for Kip', topic: TOPIC },
  { id: 'skills', label: 'Any agent', topic: 'agent-skills' },
  { id: 'claude', label: 'Claude Code', topic: 'claude-code-plugin' },
  { id: 'codex', label: 'Codex', topic: 'codex-plugin' },
  { id: 'gemini', label: 'Gemini CLI', topic: 'gemini-cli-extension' },
  { id: 'cursor', label: 'Cursor', topic: 'cursor-plugin' },
] as const;
export type Shelf = (typeof SHELVES)[number]['id'];
/** GitHub's own orders. It has none by when a repository was made: latest is the last change. */
export const SORTS = [
  { id: 'stars', label: 'Most starred' },
  { id: 'updated', label: 'Latest' },
] as const;
export type AddonSort = (typeof SORTS)[number]['id'];
/** The file that makes a folder a plugin, in each agent's own format. */
const MANIFESTS = ['.claude-plugin/plugin.json', '.codex-plugin/plugin.json', '.cursor-plugin/plugin.json', 'gemini-extension.json', 'plugin.json'];
const MARKETS = ['.claude-plugin/marketplace.json', '.cursor-plugin/marketplace.json', '.agents/plugins/marketplace.json'];
/** Where a repository keeps skills for one agent. */
const SKILL_DIRS = ['skills', '.agents/skills', '.claude/skills', '.codex/skills', '.cursor/skills', '.gemini/skills', '.github/skills', '.opencode/skills'];

export interface AddonConnector {
  type: 'stdio' | 'http' | 'sse';
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
}
export interface AddonPart {
  id: string;
  kind: 'skill' | 'agent' | 'connector';
  name: string;
  about: string;
  /** What the person reads before adding it: the skill or agent as it will be saved, or what a connector runs. */
  text: string;
  /** The skill's folder in the plugin, with its other files. A command has none. */
  dir?: string;
  files?: string[];
  connector?: AddonConnector;
  notes: string[];
  /** Can't be added, and why. */
  blocked?: string;
  /** Characters an agent is sent with every request because of it (a skill's name and when to use it). */
  carries?: number;
}
export interface AddonRead {
  name: string;
  title: string;
  version?: string;
  about: string;
  author?: string;
  parts: AddonPart[];
  /** What the plugin has that is not taken. */
  left: string[];
}
export interface AddonChoice {
  name: string;
  about: string;
  /** A folder of the same download. */
  dir?: string;
  /** Somewhere else on GitHub. */
  link?: string;
}
export interface AddonPreview extends AddonRead {
  key: string;
  source: string;
  url?: string;
  commit?: string;
  /** Parts of this plugin that are here already. */
  have: string[];
  installed?: { version?: string; commit?: string; same: boolean };
}
export interface Addon {
  id: string;
  name: string;
  title: string;
  about: string;
  version?: string;
  author?: string;
  source: string;
  url?: string;
  commit?: string;
  at: number;
  skills: string[];
  agents: Array<{ id: string; name: string }>;
  connectors: Array<{ id: string; name: string }>;
}
export interface AddonFound {
  repo: string;
  about: string;
  stars: number;
  pushed: string;
  license?: string;
}
export interface AddonShare {
  name: string;
  about: string;
  version: string;
  author: string;
  skills: string[];
  agents: string[];
  connectors: string[];
}

export interface AddonMade {
  dir: string;
  zip: string;
  name: string;
  /** What each connector in it says, as it will be sent, for the person to read first. */
  connectors: Array<{ name: string; line: string }>;
}

/** The files of a plugin, by their path in it, "/" between folders. */
export interface AddonFiles {
  names: string[];
  text(name: string): string;
}

const line = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
export const slug = (v: string): string =>
  v
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
/** Text that reads differently from what an agent gets: direction overrides and the invisible tag letters. */
const HIDDEN = /[\u202a-\u202e\u2066-\u2069]|[\u{e0020}-\u{e007e}]/u;

/** Front matter: its top-level values as text (folded and block text joined), the names of all its keys, and the rest. */
export function front(text: string): { head: Record<string, string>; keys: string[]; body: string } {
  const m = /^\ufeff?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)([\s\S]*)$/.exec(text);
  if (!m) return { head: {}, keys: [], body: text.replace(/^\ufeff/, '') };
  const head: Record<string, string> = {};
  const keys: string[] = [];
  const lines = m[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const kv = /^["']?([A-Za-z][\w-]*)["']?\s*:\s*(.*)$/.exec(lines[i]);
    if (!kv) continue;
    keys.push(kv[1]);
    let v = kv[2].trim();
    const more: string[] = [];
    while (i + 1 < lines.length && (/^\s+\S/.test(lines[i + 1]) || /^- /.test(lines[i + 1]) || (!lines[i + 1].trim() && i + 2 < lines.length && /^\s+\S/.test(lines[i + 2])))) more.push(lines[++i].trim());
    if (/^[>|][+-]?\d?$/.test(v)) v = more.join(' ');
    else if (more.length) v = [v, ...more].join(' ');
    const q = /^"([\s\S]*)"$/.exec(v);
    if (q) v = q[1].replace(/\\(["\\])/g, '$1').replace(/\\n/g, ' ');
    else v = v.replace(/^'([\s\S]*)'$/, (_x, s: string) => s.replace(/''/g, "'"));
    head[kv[1]] = v.trim();
  }
  return { head, keys, body: m[2] };
}

/** Front matter lines a skill may keep: words, and whether an agent may pick it by itself. */
const KEEP = ['argument-hint', 'when_to_use', 'license', 'version'];
const FLAGS = ['disable-model-invocation', 'user-invocable'];

/** Where a command's arguments go. With none given nothing stands there, and the marks on both sides of it meet. */
const ARG = String.raw`\$(?:ARGUMENTS(?:\[\d+\])?|\d+)`;
// Each takes a whole run of marks, also one that turns out harmless, so a file full of them is read once and not for ever.
const INLINE = new RegExp(`!(?:!|${ARG})*(\`?)`, 'g');
const BLOCK = new RegExp(`(\`(?:\`|${ARG})*(?:[ \\t](?:[ \\t]|${ARG})*)?|(?<!~)~{3,}[ \\t]*)(!*)`, 'g');
/**
 * The text with nothing in it that runs by itself. `!` before inline code, or a code block that starts with `!`: Claude
 * Code runs those while the skill loads, before anybody is asked. Every `!` in a row goes (one of two left would still
 * run), and a block counts anywhere on a line, as it does there. `found` is called for each; `lang` stands where a
 * block's `!` was.
 */
const still = (v: string, lang: string, found?: () => void): string =>
  v
    .replace(INLINE, (m: string, tick: string) => (tick ? (found?.(), m.replace(/!/g, '')) : m))
    .replace(BLOCK, (m: string, f: string, bang: string) => (bang && (f[0] === '~' || f.replace(/[^`]/g, '').length > 2) ? (found?.(), f + lang) : m));

/** A skill as it will be saved: nothing in it runs or is allowed by itself. */
export function cleanSkill(text: string, name: string, command = false): { text: string; about: string; notes: string[]; carries: number } {
  const { head, keys, body } = front(text);
  const notes: string[] = [];
  // The same marks as in the text below, so no line of the file holds one.
  const quiet = (v: string): string => still(v, '');
  const about = quiet(line(head.description, 1000) || line(body.replace(/^#+\s*/gm, '').split('\n').find((l) => l.trim()) ?? '', 200)) || name;
  if (head['allowed-tools']) notes.push(`It asked to use these without asking you: ${line(head['allowed-tools'], 160)}. Left out: your own rules decide.`);
  if (keys.includes('hooks')) notes.push('It had commands that run by themselves. Left out.');
  let shell = 0;
  const safe = still(body.replace(/\r\n/g, '\n'), 'sh', () => void shell++);
  if (shell) notes.push(`${shell === 1 ? 'A command' : `${shell} commands`} it runs while it loads became plain text, so the agent has to ask to run ${shell === 1 ? 'it' : 'them'}.`);
  if (/\$\{?CLAUDE_PLUGIN_(?:ROOT|DATA)/.test(body)) notes.push('It points at files elsewhere in its plugin, which are not copied, so parts of it may not work.');
  const out = [`name: ${name}`, `description: ${JSON.stringify(about)}`];
  for (const k of KEEP) if (head[k]) out.push(`${k}: ${JSON.stringify(quiet(line(head[k], 500)))}`);
  // A command is run by name: an agent is not told of it, so it costs nothing until then.
  const alone = command || head['disable-model-invocation'] === 'true';
  for (const k of FLAGS) if (k === 'disable-model-invocation' ? alone : /^(true|false)$/.test(head[k] ?? '')) out.push(`${k}: ${k === 'disable-model-invocation' ? 'true' : head[k]}`);
  return { text: `---\n${out.join('\n')}\n---\n\n${safe.trim()}\n`, about, notes, carries: alone ? 0 : name.length + about.length + line(head.when_to_use, 500).length };
}

/** Words in the name of a flag or a variable that say its value is a secret. */
const SECRET_WORDS = new Set(['token', 'key', 'secret', 'password', 'passwd', 'passphrase', 'pass', 'pwd', 'pat', 'auth', 'bearer', 'jwt', 'credential', 'credentials']);
/** Two words written as one: ACCESSTOKEN, --secretkey. */
const GLUED = /(?:token|secret|password|(?:api|access|secret|private|auth|client)key)$/;
/** By whole words, so --author and --max-tokens are not taken for one. */
function secretName(name: string): boolean {
  const words = name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().split(/[^a-z]+/);
  return !words.includes('no') && words.some((w) => SECRET_WORDS.has(w) || GLUED.test(w));
}
/** What stands in for a value that is not shared. */
export const placeholder = (name: string): string => `\${${name.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'VALUE'}}`;
/** A connector's arguments to share: the value of a flag or variable that names a secret, and of any header, becomes ${NAME}. */
export function blankArgs(args: string[]): string[] {
  const out: string[] = [];
  const header = (v: string): string => v.replace(/^([\w-]+)(\s*:\s*)[\s\S]+$/, (_m, k: string, sep: string) => `${k}${sep}${placeholder(k)}`);
  let next: { header: boolean; name: string } | null = null;
  for (const a of args) {
    const was = next;
    next = null;
    if (was && !a.startsWith('-')) {
      out.push(was.header ? header(a) : placeholder(was.name));
      continue;
    }
    const eq = /^(-{0,2})([A-Za-z_][\w.-]*)=([\s\S]+)$/.exec(a);
    const flag = eq ? null : /^--?([A-Za-z][\w.-]*)$/.exec(a);
    const name = eq?.[2] ?? flag?.[1] ?? '';
    const isHeader = (!!flag || !!eq?.[1]) && /^(?:H|headers?)$/i.test(name);
    if (eq) out.push(isHeader ? `${eq[1]}${name}=${header(eq[3])}` : secretName(name) ? `${eq[1]}${name}=${placeholder(name)}` : a);
    else {
      out.push(a);
      if (flag && (isHeader || secretName(name))) next = { header: isHeader, name };
    }
  }
  return out;
}
/** A long run of letters and digits mixed, or a UUID: a key with no name beside it, in an argument or an address. */
export const keyShaped = (v: string): boolean => (v.match(/[A-Za-z0-9]{16,}/g) ?? []).some((r) => /\d/.test(r) && /[A-Za-z]/.test(r)) || /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/i.test(v);
/** The text as the key check should read it: a ${NAME} is where a key goes, not one. */
export const withoutPlaceholders = (text: string): string => text.replace(/\$\{[A-Z0-9_]+\}/g, '[hidden]');

const VAR = /\$\{([A-Za-z_][\w.]*)(?::-([^}]*))?\}/g;
function readConnector(name: string, raw: unknown): AddonPart {
  const id = `connector:${name}`;
  const base = { id, kind: 'connector' as const, name, notes: [] as string[] };
  const no = (blocked: string): AddonPart => ({ ...base, about: '', text: '', blocked });
  if (!raw || typeof raw !== 'object') return no('It does not say how to connect.');
  const r = raw as Record<string, unknown>;
  const needs = new Set<string>();
  const fill = (v: unknown, empty = false): string =>
    line(v, 4000).replace(VAR, (_m, n: string, d?: string) => {
      if (d) return d;
      needs.add(n);
      return empty ? '' : `<${n}>`;
    });
  const pairs = (v: unknown, empty: boolean): Record<string, string> => Object.fromEntries(Object.entries(v && typeof v === 'object' ? v : {}).filter(([k]) => /^[\w.-]{1,100}$/.test(k)).slice(0, 40).map(([k, x]) => [k, fill(typeof x === 'string' ? x : String(x ?? ''), empty)]));
  let c: AddonConnector;
  if (typeof r.command === 'string') {
    const all = JSON.stringify([r.command, r.args, r.env, r.cwd]);
    // Gemini CLI's name for the extension's own folder. As the folder to start in (cwd) it does no harm: that is not taken.
    const inside = /\$\{extensionPath\}/.test(JSON.stringify([r.command, r.args, r.env]));
    if (inside || /CLAUDE_PLUGIN_(?:ROOT|DATA)/.test(all) || /^\.{0,2}[\\/]/.test(r.command)) return no("It runs a program from inside the plugin. Those are not brought in.");
    if (/\$\{workspacePath\}/.test(JSON.stringify([r.command, r.args, r.env]))) return no('It has to be told the folder you work in, which Kip Agent does not do for a connector.');
    // Gemini CLI's names for the slash between folders.
    const slash = (a: unknown): string => String(a).replace(/\$\{(?:\/|pathSeparator)\}/g, '/');
    c = { type: 'stdio', command: line(r.command, 1000), args: (Array.isArray(r.args) ? r.args : []).slice(0, 60).map((a) => fill(slash(a))), env: pairs(r.env, true) };
  } else if (typeof r.url === 'string') {
    const url = fill(r.url);
    if (!/^https:\/\//i.test(url) && !/^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(?:\/|$)/i.test(url)) return no('Its address is not https.');
    c = { type: r.type === 'sse' ? 'sse' : 'http', url, headers: pairs(r.headers, false) };
  } else return no('It does not say how to connect.');
  if (needs.size) base.notes.push(`Needs ${[...needs].join(', ')} from you before it works.`);
  const extra = Object.entries(c.env ?? c.headers ?? {}).map(([k, v]) => `${k}${c.env ? '=' : ': '}${v}`);
  return { ...base, about: c.command ? 'Runs a program on this computer' : `Connects to ${/^[a-z]+:\/\/([^/?#]+)/i.exec(c.url!)?.[1] ?? c.url}`, connector: c, text: [c.command ? [c.command, ...(c.args ?? [])].join(' ') : c.url, ...extra].join('\n') };
}

const json = (f: AddonFiles, name: string): Record<string, unknown> | null => {
  if (!f.names.includes(name)) return null;
  try {
    const v: unknown = JSON.parse(f.text(name).replace(/^\ufeff/, ''));
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};
/** A path the plugin names, from its own folder. Never out of it. */
const within = (dir: string, p: unknown): string | null => {
  if (typeof p !== 'string') return null;
  const parts = p.replace(/\\/g, '/').split('/').filter((x) => x && x !== '.');
  return parts.includes('..') || /^[a-z]+:/i.test(p) ? null : dir + parts.join('/');
};
/** A skill's other files. Hidden ones stay out: a .claude-plugin folder would make the skill a plugin of its own, hooks and all. */
const plain = (p: string): boolean => !p.split('/').some((x) => x.startsWith('.'));
const listOf = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined ? [] : [v]);
const base = (p: string): string => p.split('/').pop()!;
/** The folder a list says a plugin is in: '' or ending in "/". */
const folder = (at: string, source: unknown): string | null => {
  const d = within(at, source);
  return d && !d.endsWith('/') ? `${d}/` : d;
};
/** What the download's own lists say of the plugin in this folder. An entry can name the parts itself, and then nothing else does. */
const listed = (f: AddonFiles, dir: string): Array<Record<string, unknown>> =>
  dir
    .split('/')
    .map((_x, i, up) => up.slice(0, i).map((x) => `${x}/`).join(''))
    .flatMap((at) =>
      MARKETS.flatMap((m) => {
        const all = json(f, at + m)?.plugins;
        return (Array.isArray(all) ? (all as Array<Record<string, unknown> | null>) : []).filter((p): p is Record<string, unknown> => typeof p?.source === 'string' && folder(at, p.source) === dir);
      }),
    );
/** Parts read from one plugin. What is over that is counted and said. */
const MAX_PARTS = 200;

/** One plugin: `dir` is its folder in the download, '' or ending in "/". */
export function readAddon(f: AddonFiles, dir: string, fallback: string): AddonRead {
  const manifest = MANIFESTS.map((m) => json(f, dir + m)).find(Boolean);
  const man = manifest ?? {};
  const entries = listed(f, dir);
  const name = slug(line(man.name, 64)) || slug(fallback) || 'plugin';
  const parts: AddonPart[] = [];
  const left: string[] = [];
  const over = new Set<string>();
  const all = new Set(f.names);
  /** No room for it, or it is there already. */
  const full = (id: string): boolean => {
    if (parts.some((x) => x.id === id)) return true;
    if (parts.length >= MAX_PARTS) over.add(id);
    return parts.length >= MAX_PARTS;
  };
  const add = (p: AddonPart): void => {
    if (HIDDEN.test(p.text) || HIDDEN.test(p.about)) p.blocked = 'It has hidden characters in it, which can carry instructions you would not see.';
    if (!full(p.id)) parts.push(p);
  };

  const skill = (at: string, called: string): void => {
    const n = slug(called) || name;
    if (full(`skill:${n}`)) return;
    const c = cleanSkill(f.text(`${at}SKILL.md`), n);
    const files = at === dir && !at ? [] : f.names.filter((x) => x.startsWith(at) && x !== `${at}SKILL.md`).map((x) => x.slice(at.length)).filter(plain);
    add({ id: `skill:${n}`, kind: 'skill', name: n, about: c.about, text: c.text, dir: at, files, notes: c.notes, carries: c.carries });
  };
  const roots = [...SKILL_DIRS.map((d) => dir + d), ...[man, ...entries].flatMap((e) => listOf(e.skills)).map((p) => within(dir, p)).filter((p): p is string => p !== null)];
  for (const root of new Set(roots)) {
    const r = root && !root.endsWith('/') ? `${root}/` : root;
    if (r !== dir && all.has(`${r}SKILL.md`)) skill(r, base(root));
    for (const x of f.names) {
      const m = x.startsWith(r) ? /^([^/]+)\/SKILL\.md$/.exec(x.slice(r.length)) : null;
      if (m) skill(`${r}${m[1]}/`, m[1]);
    }
  }
  // A folder that is one skill and nothing else. Only its own top files: the rest of a repository is not the skill's.
  const none = !parts.length;
  const single = none && all.has(`${dir}SKILL.md`);
  if (single) {
    const c = cleanSkill(f.text(`${dir}SKILL.md`), name);
    const files = f.names.filter((x) => x.startsWith(dir) && /^(?:(?:references?|scripts|assets|templates|examples)\/.+|[^/]+\.(?:md|txt|json|py|js|sh))$/i.test(x.slice(dir.length)) && !/^(?:SKILL|README|LICENSE|CHANGELOG|CONTRIBUTING)\b/i.test(x.slice(dir.length))).map((x) => x.slice(dir.length)).filter(plain);
    add({ id: `skill:${name}`, kind: 'skill', name, about: c.about, text: c.text, dir, files, notes: c.notes, carries: c.carries });
  }
  // Skills right in the folder, as most collections keep them, where nothing says what is in it.
  if (none || !(manifest || entries.length))
    for (const x of f.names) {
      const m = x.startsWith(dir) ? /^([^/]+)\/SKILL\.md$/.exec(x.slice(dir.length)) : null;
      if (m && plain(m[1]) && !(single && /^(?:references?|scripts|assets|templates|examples)$/i.test(m[1]))) skill(`${dir}${m[1]}/`, m[1]);
    }
  const mds = (def: 'commands' | 'agents', named: unknown): string[] => {
    const paths = (v: unknown): string[] => listOf(v).map((p) => within(dir, p)).filter((p): p is string => p !== null);
    const want = [...(named === undefined || (typeof named === 'object' && !Array.isArray(named)) ? [`${dir}${def}`] : paths(named)), ...entries.flatMap((e) => paths(e[def]))];
    return f.names.filter((x) => /\.md$/i.test(x) && !/^readme\.md$/i.test(base(x)) && want.some((w) => x === w || x.startsWith(w.endsWith('/') ? w : `${w}/`)));
  };
  for (const x of mds('commands', man.commands)) {
    const n = slug(base(x).replace(/\.md$/i, ''));
    if (!n) continue;
    const c = cleanSkill(f.text(x), n, true);
    add({ id: `skill:${n}`, kind: 'skill', name: n, about: c.about, text: c.text, files: [], notes: [`Runs when you type /${n}.`, ...c.notes], carries: c.carries });
  }
  // Gemini CLI writes a command as TOML: prompt and description.
  for (const x of f.names) {
    const m = x.startsWith(`${dir}commands/`) ? /^((?:[^/]+\/)*[^/]+)\.toml$/i.exec(x.slice(dir.length + 9)) : null;
    const n = m ? slug(m[1].replace(/\//g, '-')) : '';
    if (!n) continue;
    const t = f.text(x);
    const str = (k: string): string => {
      const v = new RegExp(`^${k}\\s*=\\s*(?:"""([\\s\\S]*?)"""|'''([\\s\\S]*?)'''|"((?:[^"\\\\\\n]|\\\\.)*)"|'([^'\\n]*)')`, 'm').exec(t);
      return (v?.[1] ?? v?.[2] ?? v?.[4] ?? v?.[3]?.replace(/\\n/g, '\n').replace(/\\(["\\])/g, '$1') ?? '').trim();
    };
    const body = str('prompt').replace(/\{\{args\}\}/g, '$ARGUMENTS');
    if (!body) continue;
    const c = cleanSkill(`---\ndescription: ${JSON.stringify(line(str('description'), 500) || n)}\n---\n\n${body}`, n, true);
    add({ id: `skill:${n}`, kind: 'skill', name: n, about: c.about, text: c.text, files: [], notes: [`Runs when you type /${n}.`, ...(/!\{/.test(body) ? ['It had a command run by itself as it loads. Here the agent only reads that line.'] : []), ...c.notes], carries: c.carries });
  }
  // A Gemini CLI extension's standing notes go into every request there. Here they come as a skill, read when they fit.
  for (const p of listOf(man.contextFileName ?? (all.has(`${dir}gemini-extension.json`) ? 'GEMINI.md' : undefined))) {
    const at = within(dir, p);
    if (!at || !all.has(at) || parts.some((x) => x.id === `skill:${name}`)) continue;
    const c = cleanSkill(`---\ndescription: ${JSON.stringify(line(man.description, 500) || `How to work with ${name}`)}\n---\n\n${f.text(at)}`, name);
    add({ id: `skill:${name}`, kind: 'skill', name, about: c.about, text: c.text, files: [], notes: [`Its ${base(at)}, which Gemini CLI puts in every request.`, ...c.notes], carries: c.carries });
  }
  for (const x of mds('agents', man.agents)) {
    const { head, body } = front(f.text(x));
    const n = line(head.name, 60) || base(x).replace(/\.md$/i, '');
    if (!body.trim()) continue;
    add({ id: `agent:${n.toLowerCase()}`, kind: 'agent', name: n, about: line(head.description, 200), text: body.replace(/\r\n/g, '\n').trim(), notes: head.tools ? ['It asked for its own list of tools. Left out: a thread started as it has your usual tools and rules.'] : [] });
  }

  const own = [man, ...entries].flatMap((e) => listOf(e.mcpServers)).flatMap((v) => (typeof v === 'string' ? [json(f, within(dir, v) ?? '')] : [v as Record<string, unknown>]));
  for (const src of [json(f, `${dir}.mcp.json`), ...own]) {
    if (!src || typeof src !== 'object') continue;
    const servers = src.mcpServers && typeof src.mcpServers === 'object' ? (src.mcpServers as Record<string, unknown>) : src;
    for (const [n, v] of Object.entries(servers).slice(0, 40)) if (v && typeof v === 'object') add(readConnector(line(n, 60) || 'connector', v));
  }

  const has = (p: string): boolean => f.names.some((x) => x.startsWith(`${dir}${p}`));
  const says = (k: string): boolean => [man, ...entries].some((e) => e[k] !== undefined);
  if (over.size) left.push(`${over.size} more ${over.size === 1 ? 'part' : 'parts'}, because only ${MAX_PARTS} are read at once. To get one of them, open the link to its own folder`);
  if (says('hooks') || has('hooks/')) left.push('Hooks: commands that run by themselves');
  if (says('lspServers') || all.has(`${dir}.lsp.json`)) left.push('Language servers');
  if (says('outputStyles') || has('output-styles/')) left.push('Output styles');
  if (has('rules/') || f.names.some((x) => x.startsWith(dir) && /\.mdc$/i.test(x))) left.push('Rules that apply to every request');
  if (has('bin/')) left.push('Programs of its own');
  const who = man.author && typeof man.author === 'object' ? (man.author as { name?: unknown }).name : man.author;
  return { name, title: line(man.displayName, 60) || name, version: line(man.version, 30) || undefined, about: line(man.description, 400), author: line(who, 80) || undefined, parts, left };
}

/** A GitHub address, "owner/repo", or either with a branch and a folder. */
export function readLink(text: string): { repo: string; ref: string; dir: string } | null {
  const t = text.trim().replace(/^git\+/, '').replace(/^git@github\.com:/, 'https://github.com/');
  const m = /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/)?([A-Za-z0-9][A-Za-z0-9-]{0,38})\/([\w.-]{1,100}?)(?:\.git)?(?:\/(?:tree|blob)\/([\w.-]+)(\/[^?#]*)?)?\/?(?:[?#].*)?$/.exec(t);
  if (!m || /^\.+$/.test(m[2])) return null;
  let dir = '';
  try {
    dir = decodeURIComponent(m[4] ?? '').replace(/^\/+|\/+$/g, '').replace(/(?:^|\/)(?:SKILL\.md|\.claude-plugin(?:\/.*)?)$/, '');
  } catch {
    return null;
  }
  if (dir.split('/').includes('..')) return null;
  return { repo: `${m[1]}/${m[2]}`, ref: m[3] ?? 'HEAD', dir: dir ? `${dir}/` : '' };
}

/** Which plugins a download holds: one to read, or several to pick from. */
export function choices(f: AddonFiles, at = ''): AddonChoice[] {
  const out: AddonChoice[] = [];
  const add = (c: AddonChoice): void => {
    if (!out.some((x) => (c.link ? x.link === c.link : x.dir === c.dir))) out.push(c);
  };
  const shop = MARKETS.map((m) => json(f, at + m)).find((j) => Array.isArray(j?.plugins));
  /** Several listed plugins in one folder are read as one, so it goes by the list's name and not the first plugin's. */
  const joined = (dir: string, name: string): boolean => {
    const c = out.find((x) => x.dir === dir);
    if (!c) return false;
    if (c.name !== name) {
      c.name = line(shop?.name, 64);
      c.about = line((shop?.metadata as { description?: unknown } | undefined)?.description, 300) || line(shop?.description, 300);
    }
    return true;
  };
  for (const p of (Array.isArray(shop?.plugins) ? shop.plugins : []).slice(0, 500) as Array<Record<string, unknown>>) {
    const name = line(p?.name, 64);
    if (!name) continue;
    const about = line(p.description, 300);
    const src = p.source as Record<string, unknown> | string | undefined;
    if (typeof src === 'string') {
      const dir = folder(at, src);
      if (dir !== null && !joined(dir, name)) add({ name, about, dir });
    } else if (src && typeof src === 'object') {
      const l = readLink(line(src.repo ?? src.url, 300));
      const sub = within('', src.path ?? '');
      // A branch with a slash in its name can't be told from a folder in a link: the default branch then.
      const ref = /^[\w.-]{1,100}$/.test(String(src.ref ?? '')) ? String(src.ref) : '';
      if (l) add({ name, about, link: `https://github.com/${l.repo}${sub || ref ? `/tree/${ref || 'HEAD'}${sub ? `/${sub}` : ''}` : ''}` });
    }
  }
  if (out.length) return out;
  if (MANIFESTS.slice(0, 4).some((m) => f.names.includes(at + m))) return [{ name: '', about: '', dir: at }];
  for (const x of f.names) {
    const m = x.startsWith(at) ? /^((?:[^/]+\/){1,3})(?:\.(?:claude|codex|cursor)-plugin\/plugin\.json|gemini-extension\.json)$/.exec(x.slice(at.length)) : null;
    if (m) add({ name: base(m[1].slice(0, -1)), about: line(json(f, x)?.description, 300), dir: at + m[1] });
  }
  // The rest of the download: skills none of those has. Left unsaid, the one plugin found looked like all there is.
  const rest = loose(f, at, out.map((c) => c.dir!));
  const top = rest.get('');
  const other = out.length ? /^(?:SKILL\.md|(?:commands|agents)\/.+\.(?:md|toml))$/i : /^(?:SKILL\.md|\.mcp\.json|(?:commands|agents)\/.+\.(?:md|toml))$/i;
  const here = top || f.names.some((x) => x.startsWith(at) && other.test(x.slice(at.length)) && !/readme\.md$/i.test(x));
  for (const [dir, names] of rest) {
    // The same skills again, copied for another agent.
    if (!dir || (top && [...names].every((n) => top.has(n)))) continue;
    add({ name: base(dir.slice(0, -1)), about: `${names.size} ${names.size === 1 ? 'skill' : 'skills'} in ${dir.slice(0, -1)}`, dir: at + dir });
  }
  if (!out.length) return [{ name: '', about: '', dir: at }];
  // No name: the download's own.
  if (here) out.unshift({ name: base(at.slice(0, -1)), about: top ? `${top.size} ${top.size === 1 ? 'skill' : 'skills'} in the top folder` : 'What is in the top folder', dir: at });
  return out;
}

/** Skills outside the folders in `taken`, by the folder that is read to get them (from `at`: '' or ending in "/"). */
function loose(f: AddonFiles, at: string, taken: string[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const skills = new Set(f.names.filter((x) => x.startsWith(at) && x.endsWith('/SKILL.md') && !taken.some((d) => x.startsWith(d))).map((x) => x.slice(at.length, -9)).filter(Boolean));
  const single = f.names.includes(`${at}SKILL.md`);
  for (const s of skills) {
    const up = s.split('/');
    const name = up.pop()!;
    // One inside another skill's folder is a part of that one.
    if (up.some((_x, i) => skills.has(up.slice(0, i + 1).join('/')))) continue;
    const p = up.join('/');
    // The longest first: "skills" ends the others too.
    const kept = [...SKILL_DIRS].reverse().find((d) => p === d || p.endsWith(`/${d}`));
    const dir = kept ? p.slice(0, -kept.length) : p && `${p}/`;
    // A folder that is one skill keeps what is deeper in it.
    if (!plain(kept ? dir : s) || (single && dir)) continue;
    out.set(dir, (out.get(dir) ?? new Set<string>()).add(name));
  }
  return out;
}
