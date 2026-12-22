import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app, shell } from 'electron';
import { blankArgs, choices, keyShaped, placeholder, readAddon, readLink, slug, withoutPlaceholders, SHELVES, TOPIC, type Shelf, type AddonSort, type Addon, type AddonChoice, type AddonFiles, type AddonFound, type AddonMade, type AddonPreview, type AddonShare } from '../shared/addons';
import { cleanTemplate, TEMPLATE_LIMITS } from '../shared/templates';
import type { Connector } from '../shared/types';
import * as activity from './activity';
import * as bus from './bus';
import * as githubacct from './githubacct';
import * as oauth from './oauth';
import * as safefile from './safefile';
import * as secretguard from './secretguard';
import * as skillfiles from './skillfiles';
import * as store from './store';
import * as templates from './templates';
import { testEnv } from './testenv';
import { unzip } from './unzip';
import { zip } from './zip';

// Community plugins: getting one from GitHub, a zip or a folder, showing all of it, adding the parts the person ticked,
// taking them out again, and packing the person's own to share. The window only: no agent, Kip, phone or automation can
// add one. Nothing of a plugin is run here. What a part may be is decided in shared/addons.ts.

const MAX_ZIP = 80_000_000;
/** GitHub hands out whole repositories: a few skills often sit in one with pictures and videos. */
const MAX_REPO = 200_000_000;
const MAX_SKILL = 5_000_000;
const MAX_FILES = 200;

interface Box extends AddonFiles {
  read(name: string): Buffer;
}
interface Held {
  box: Box;
  preview: AddonPreview;
}
const held = new Map<string, Held>();

const file = (): string => path.join(app.getPath('userData'), 'data', 'addons.json');
let mine: Addon[] | null = null;
export const list = (): Addon[] => (mine ??= safefile.readJson<{ addons?: Addon[] }>(file(), {}, (m) => bus.log('warn', m)).addons ?? []);
function keep(next: Addon[]): void {
  mine = next;
  safefile.writeJson(file(), { addons: next });
}

// ── Getting one ──────────────────────────────────────────────────────────

const boxOf = (names: string[], read: (n: string) => Buffer): Box => ({ names, read, text: (n) => read(n).toString('utf8') });

function fromZip(b: Buffer): { box: Box; commit?: string } {
  const z = unzip(b, MAX_SKILL);
  // GitHub, and most people, put everything in one folder.
  const top = z.names[0]?.split('/')[0];
  const strip = z.names.length && z.names.every((n) => n.startsWith(`${top}/`)) ? `${top}/` : '';
  return { box: boxOf(z.names.map((n) => n.slice(strip.length)), (n) => z.read(strip + n)), commit: /^[0-9a-f]{40}$/.exec(z.comment)?.[0] };
}
function fromFolder(root: string): Box {
  const names: string[] = [];
  const walk = (dir: string, rel: string, depth: number): void => {
    if (depth > 8) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === '.git' || e.name === 'node_modules' || e.isSymbolicLink()) continue;
      if (names.length > 20_000) throw new Error('That folder has too many files to be a plugin.');
      if (e.isDirectory()) walk(path.join(dir, e.name), `${rel}${e.name}/`, depth + 1);
      else if (e.isFile()) names.push(rel + e.name);
    }
  };
  walk(root, '', 0);
  return boxOf(names, (n) => {
    const p = path.join(root, ...n.split('/'));
    if (fs.statSync(p).size > MAX_SKILL) throw new Error(`${n} is too large.`);
    return fs.readFileSync(p);
  });
}

async function get(url: string, max: number, wait = 90_000): Promise<Buffer> {
  const r = await fetch(url, { headers: { 'User-Agent': 'krypt-agent' }, signal: AbortSignal.timeout(wait) });
  if (r.status === 404) throw new Error('GitHub has nothing public there. Check the link, or that the repository is not private.');
  if (r.status === 403 || r.status === 429) throw new Error('GitHub wants a short break. Try again in a minute.');
  if (!r.ok || !r.body) throw new Error(`GitHub answered ${r.status}.`);
  const out: Buffer[] = [];
  let n = 0;
  for await (const c of r.body as unknown as AsyncIterable<Uint8Array>) {
    n += c.length;
    if (n > max) throw new Error(`That repository is over ${Math.round(max / 1e6)} MB, too large to open here.`);
    out.push(Buffer.from(c));
  }
  return Buffer.concat(out);
}

type Opened = { preview: AddonPreview } | { choices: AddonChoice[]; key: string; source: string };

interface From {
  box: Box;
  source: string;
  url?: string;
  commit?: string;
}
const boxes = new Map<string, { from: From; all: AddonChoice[] }>();
const hold = <T>(m: Map<string, T>, v: T): string => {
  const key = store.id();
  m.set(key, v);
  // Only the last one of its kind is in use, and each can hold a whole repository in memory.
  for (const k of m.keys()) if (m.size > 1) m.delete(k);
  return key;
};
function look(from: From, dir: string): Opened {
  const all = choices(from.box, dir);
  if (all.length === 1 && all[0].dir !== undefined) return { preview: preview(from, all[0].dir, all[0]) };
  held.clear();
  return { choices: all, key: hold(boxes, { from, all }), source: from.source };
}
/** Opened by a link or from the disk. A list stays only while a plugin picked from it is open, for Back to go to. */
function opened(from: From, dir: string): Opened {
  const o = look(from, dir);
  if ('preview' in o) boxes.clear();
  return o;
}
function preview(from: From, dir: string, c?: AddonChoice): AddonPreview {
  const at = dir.replace(/\/$/, '');
  const read = readAddon(from.box, dir, c?.name || at.split('/').pop() || from.source.split('/').pop()!);
  if (!read.about && c?.about) read.about = c.about;
  if (!read.parts.length) throw new Error(read.left.length ? 'That plugin has only parts that run by themselves or need its own programs, which Kip Agent does not take.' : 'There is no plugin there: no skills, agents or connectors were found.');
  const source = at ? `${from.source}/${at}` : from.source;
  const old = list().find((a) => a.id === source);
  const own = { skills: new Set(old?.skills), agents: new Set(old?.agents.map((a) => a.name.toLowerCase())), connectors: new Set(old?.connectors.map((x) => x.name.toLowerCase())) };
  const have: string[] = [];
  const skills = new Set(skillfiles.list().filter((s) => !s.where).map((s) => s.name));
  for (const p of read.parts) {
    if (p.blocked) continue;
    if (p.kind === 'skill') {
      if (own.skills.has(p.name)) have.push(p.id);
      else if (skills.has(p.name)) p.blocked = `You already have a skill called ${p.name}.`;
      const files = p.files ?? [];
      if (files.length > MAX_FILES) p.blocked = `It has ${files.length} files, more than a skill may have (${MAX_FILES}).`;
      const run = files.filter((x) => /\.(?:sh|bash|ps1|bat|cmd|py|js|mjs|cjs|ts|rb|pl|exe|dll|so|dylib)$/i.test(x));
      if (run.length) p.notes.push(`${run.length} of its files ${run.length === 1 ? 'is a program' : 'are programs'} an agent may ask to run: ${run.slice(0, 6).join(', ')}${run.length > 6 ? '…' : ''}`);
    } else if (p.kind === 'agent') {
      if (own.agents.has(p.name.toLowerCase())) have.push(p.id);
      else if (templates.find(p.name)) p.blocked = `You already have an agent called ${p.name}.`;
      if (p.text.length > TEMPLATE_LIMITS.instructions) p.notes.push('Its instructions are cut to fit.');
    } else if (own.connectors.has(p.name.toLowerCase())) {
      have.push(p.id);
      p.notes.push('You have it: it stays as you set it.');
    } else if (store.connectors().some((x) => x.name.toLowerCase() === p.name.toLowerCase())) p.blocked = `You already have a connector called ${p.name}.`;
  }
  const v: AddonPreview = { ...read, key: '', source, url: from.url, commit: from.commit, have, ...(old ? { installed: { version: old.version, commit: old.commit, same: !!old.commit && old.commit === from.commit } } : {}) };
  v.key = hold(held, { box: from.box, preview: v });
  return v;
}

const codeload = (): string => testEnv('KRYPT_GITHUB_ZIP') || 'https://codeload.github.com';
async function fetched(text: string): Promise<{ from: From; dir: string }> {
  const l = readLink(String(text ?? ''));
  if (!l) throw new Error('That is not a GitHub link. It looks like github.com/someone/their-plugin.');
  const z = fromZip(await get(`${codeload()}/${l.repo}/zip/${encodeURIComponent(l.ref)}`, MAX_REPO, 5 * 60_000));
  return { from: { ...z, source: l.repo, url: `https://github.com/${l.repo}` }, dir: l.dir };
}
export async function openLink(text: string): Promise<Opened> {
  const { from, dir } = await fetched(text);
  return opened(from, dir);
}
export function openPath(p: string): Opened {
  const st = fs.statSync(p);
  const name = path.basename(p).replace(/\.zip$/i, '');
  if (st.isDirectory()) return opened({ box: fromFolder(p), source: name }, '');
  if (st.size > MAX_ZIP) throw new Error('That file is too large to be a plugin.');
  return opened({ ...fromZip(fs.readFileSync(p)), source: name }, '');
}
export async function openChoice(key: string, i: number): Promise<Opened> {
  const b = boxes.get(key);
  const c = b?.all[i];
  if (!b || !c) throw new Error('That list is gone. Open the link again.');
  if (!c.link) return { preview: preview(b.from, c.dir ?? '', c) };
  const { from, dir } = await fetched(c.link);
  // Read as the plugin it was listed as. Listed again, a repository that lists itself would come back here for ever.
  try {
    return { preview: preview(from, dir, c) };
  } catch (e) {
    const all = choices(from.box, dir);
    if (all.every((x) => x.link || x.dir === dir)) throw e;
    return look(from, dir);
  }
}

/** What GitHub answered lately: it allows ten searches a minute, and going back to a list should not spend one. */
const lately = new Map<string, { at: number; v: { total: number; list: AddonFound[] } }>();
/** Plugins on GitHub by topic. Runs when the person opens Community or searches, and sends GitHub the words and nothing else. */
export async function search(words: string, where: Shelf, by: AddonSort = 'stars'): Promise<{ total: number; list: AddonFound[] }> {
  const q = `${String(words ?? '').replace(/[:"\\]/g, ' ').trim().slice(0, 100)} topic:${(SHELVES.find((s) => s.id === where) ?? SHELVES[0]).topic} archived:false`.trim();
  const api = testEnv('KRYPT_GITHUB_API') || 'https://api.github.com';
  const at = `${api}/search/repositories?q=${encodeURIComponent(q)}&sort=${by === 'updated' ? 'updated' : 'stars'}&order=desc&per_page=30`;
  const had = lately.get(at);
  if (had && Date.now() - had.at < 3 * 60_000) return had.v;
  const j = JSON.parse((await get(at, 5_000_000)).toString('utf8')) as { total_count?: number; items?: Array<Record<string, unknown>> };
  const s = (v: unknown, n: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').slice(0, n) : '');
  const v = { total: j.total_count ?? 0, list: (j.items ?? []).map((r) => ({ repo: s(r.full_name, 150), about: s(r.description, 300), stars: Number(r.stargazers_count) || 0, pushed: s(r.pushed_at, 30), license: s((r.license as { spdx_id?: unknown } | null)?.spdx_id, 30) || undefined })).filter((r) => readLink(r.repo)) };
  if (lately.size > 40) lately.clear();
  lately.set(at, { at: Date.now(), v });
  return v;
}

// ── Adding and removing ──────────────────────────────────────────────────

const trash = async (name: string): Promise<void> => {
  const dir = skillfiles.removable('', name);
  if (dir) await shell.trashItem(dir);
};

/** Add the ticked parts. An older copy of the same plugin makes way: its skills go to the bin, its agents keep their place. */
export async function install(key: string, ids: string[]): Promise<{ addon: Addon; notes: string[] }> {
  const h = held.get(String(key));
  if (!h) throw new Error('That plugin is no longer open. Open it again.');
  const { box, preview: v } = h;
  const parts = v.parts.filter((p) => !p.blocked && Array.isArray(ids) && ids.includes(p.id));
  if (!parts.length) throw new Error('Tick at least one part.');
  const old = list().find((a) => a.id === v.source);
  const notes: string[] = [];
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'krypt-plugin-'));
  const addon: Addon = { id: v.source, name: v.name, title: v.title, about: v.about, version: v.version, author: v.author, source: v.source, url: v.url, commit: v.commit, at: Date.now(), skills: [], agents: [], connectors: [] };
  try {
    // Every skill unpacked first: what can't be read fails here, before anything here changed.
    const skills = parts.filter((p) => p.kind === 'skill');
    for (const p of skills) {
      const dir = path.join(tmp, p.name);
      fs.mkdirSync(dir, { recursive: true });
      let bytes = 0;
      for (const f of p.files ?? []) {
        const data = box.read((p.dir ?? '') + f);
        if ((bytes += data.length) > MAX_SKILL) throw new Error(`The skill ${p.name} is over 5 MB.`);
        const to = path.join(dir, ...f.split('/'));
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.writeFileSync(to, data);
      }
      fs.writeFileSync(path.join(dir, 'SKILL.md'), p.text);
    }
    for (const s of old?.skills ?? []) await trash(s);
    for (const p of skills) {
      const r = skillfiles.importFrom(path.join(tmp, p.name), '');
      if (r.name) addon.skills.push(r.name);
      else notes.push(r.error ?? `${p.name} was not added.`);
    }
    for (const p of parts.filter((x) => x.kind === 'agent')) {
      const was = old?.agents.find((a) => a.name.toLowerCase() === p.name.toLowerCase());
      const t = cleanTemplate({ name: p.name, about: p.about, instructions: p.text }, { imported: true });
      if (!t) continue;
      const before = new Set(templates.list().map((x) => x.id));
      try {
        const now = templates.save({ ...t, ...(was && before.has(was.id) ? { id: was.id } : {}), from: `From the plugin ${v.title}` });
        const id = was && before.has(was.id) ? was.id : now.find((x) => !before.has(x.id))?.id;
        if (id) addon.agents.push({ id, name: p.name });
      } catch (e) {
        notes.push((e as Error).message);
      }
    }
    for (const a of old?.agents ?? []) if (!addon.agents.some((x) => x.id === a.id)) templates.remove(a.id);
    const now = store.connectors();
    const add: Connector[] = [];
    for (const p of parts.filter((x) => x.kind === 'connector')) {
      const was = old?.connectors.find((c) => c.name.toLowerCase() === p.name.toLowerCase());
      if (was && now.some((c) => c.id === was.id)) addon.connectors.push(was);
      else if (p.connector) {
        // Off until the person turns it on: that is what starts a program or sends anything.
        const c: Connector = { id: store.id(), name: p.name, enabled: false, ...p.connector };
        add.push(c);
        addon.connectors.push({ id: c.id, name: c.name });
      }
    }
    const drop = (old?.connectors ?? []).filter((c) => !addon.connectors.some((x) => x.id === c.id)).map((c) => c.id);
    for (const id of drop) oauth.forget(id);
    if (add.length || drop.length) store.saveConnectors([...now.filter((c) => !drop.includes(c.id)), ...add]);
    keep([...list().filter((a) => a.id !== addon.id), addon]);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  held.delete(key);
  boxes.clear();
  return { addon, notes };
}

export async function remove(id: string): Promise<void> {
  const a = list().find((x) => x.id === id);
  if (!a) return;
  for (const s of a.skills) await trash(s);
  for (const t of a.agents) templates.remove(t.id);
  const gone = new Set(a.connectors.map((c) => c.id));
  for (const c of gone) oauth.forget(c);
  if (gone.size) store.saveConnectors(store.connectors().filter((c) => !gone.has(c.id)));
  keep(list().filter((x) => x !== a));
}

// ── Sharing one ──────────────────────────────────────────────────────────

export const shelf = (): string => path.join(store.homeDir(), 'Shared plugins');

/** What the person has that is theirs to share: not what came with somebody else's plugin. */
export function shareable(): { skills: Array<{ name: string; about: string }>; agents: Array<{ id: string; name: string; about: string }>; connectors: Array<{ id: string; name: string; about: string }> } {
  const got = list();
  const from = { s: new Set(got.flatMap((a) => a.skills)), a: new Set(got.flatMap((a) => a.agents.map((x) => x.id))), c: new Set(got.flatMap((a) => a.connectors.map((x) => x.id))) };
  return {
    skills: skillfiles.list().filter((s) => !s.where && !from.s.has(s.name)).map((s) => ({ name: s.name, about: s.description })),
    agents: templates.list().filter((t) => !from.a.has(t.id) && t.instructions).map((t) => ({ id: t.id, name: t.name, about: t.about ?? '' })),
    connectors: store.connectors().filter((c) => !from.c.has(c.id)).map((c) => ({ id: c.id, name: c.name, about: c.command ? [c.command, ...(c.args ?? [])].join(' ').slice(0, 120) : (c.url ?? '') })),
  };
}

const hasKey = (text: string): boolean => {
  const t = withoutPlaceholders(text);
  return !!secretguard.scrubText(t).hidden || activity.redact(t) !== t;
};
/** Stops at a file with a key, or a path that says who the person is, in it. */
function check(files: Array<{ name: string; data: string | Buffer }>): void {
  const home = os.homedir().toLowerCase();
  for (const f of files) {
    const text = typeof f.data === 'string' ? f.data : f.data.includes(0) ? '' : f.data.toString('utf8');
    if (hasKey(text)) throw new Error(`${f.name} has something in it that looks like a key or password. Take it out, then share it.`);
    if ([home, home.replace(/\\/g, '/'), home.replace(/\\/g, '\\\\')].some((h) => text.toLowerCase().includes(h))) throw new Error(`${f.name} has a path on your computer in it, with your user name. Take it out, then share it.`);
  }
}

/** Write the person's plugin as a folder ready for GitHub, and as a zip beside it. Keys never go in, and one found in a file stops it. */
export function share(raw: AddonShare): AddonMade {
  const name = slug(String(raw?.name ?? ''));
  const one = (v: unknown, n: number): string => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
  const about = one(raw?.about, 300);
  const author = one(raw?.author, 80);
  const version = /^\d+\.\d+\.\d+$/.test(String(raw?.version)) ? raw.version : '1.0.0';
  if (!name) throw new Error('Give the plugin a name.');
  if (!about) throw new Error('Say in a line what it does.');
  if (!author) throw new Error('Say who made it. Any name you want people to see.');
  const mineNow = shareable();
  const files: Array<{ name: string; data: string | Buffer }> = [];
  const lines: string[] = [];
  for (const s of mineNow.skills.filter((x) => raw.skills?.includes(x.name))) {
    const dir = skillfiles.removable('', s.name);
    if (!dir) continue;
    const box = fromFolder(dir);
    if (box.names.length > MAX_FILES + 1) throw new Error(`The skill ${s.name} has too many files.`);
    // Hidden files stay home: a .env is one.
    for (const n of box.names.filter((x) => !x.split('/').some((p) => p.startsWith('.')))) files.push({ name: `skills/${s.name}/${n}`, data: box.read(n) });
    lines.push(`- **${s.name}** (skill): ${one(s.about, 200)}`);
  }
  const used = new Set<string>();
  for (const t of templates.list().filter((x) => mineNow.agents.some((m) => m.id === x.id) && raw.agents?.includes(x.id))) {
    let f = slug(t.name) || 'agent';
    while (used.has(f)) f += '-2';
    used.add(f);
    files.push({ name: `agents/${f}.md`, data: `---\nname: ${JSON.stringify(t.name)}\ndescription: ${JSON.stringify(t.about || t.name)}\n---\n\n${t.instructions.trim()}\n` });
    lines.push(`- **${t.name}** (agent)${t.about ? `: ${one(t.about, 200)}` : ''}`);
  }
  const servers: Record<string, unknown> = {};
  const sent: AddonMade['connectors'] = [];
  for (const c of store.connectors().filter((x) => mineNow.connectors.some((m) => m.id === x.id) && raw.connectors?.includes(x.id))) {
    // The names of what a connector needs, never the values.
    const blank = (r?: Record<string, string>): Record<string, string> | undefined => (r && Object.keys(r).length ? Object.fromEntries(Object.keys(r).map((k) => [k, placeholder(k)])) : undefined);
    // Read here as one line: in the file a flag and its value sit apart, where a key check does not see they belong together.
    const args = blankArgs(c.args ?? []);
    const said = c.type === 'stdio' ? [c.command ?? '', ...args] : [c.url ?? ''];
    if (said.some((v) => keyShaped(v) || /[?&][^=]*(?:key|token|secret|auth|pass)[^=]*=/i.test(v)) || hasKey(said.join(' '))) throw new Error(`The ${c.type === 'stdio' ? 'command' : 'address'} of the connector ${c.name} has something in it that looks like a key. Leave that connector out.`);
    servers[c.name] = c.type === 'stdio' ? { command: c.command, args, env: blank(c.env) } : { type: c.type, url: c.url, headers: blank(c.headers) };
    sent.push({ name: c.name, line: said.join(' ') });
    lines.push(`- **${one(c.name, 60)}** (connector)`);
  }
  if (Object.keys(servers).length) files.push({ name: '.mcp.json', data: JSON.stringify({ mcpServers: servers }, null, 2) + '\n' });
  if (!files.length) throw new Error('Tick at least one part.');
  files.push(
    { name: '.claude-plugin/plugin.json', data: JSON.stringify({ name, version, description: about, author: { name: author }, keywords: [TOPIC] }, null, 2) + '\n' },
    { name: '.claude-plugin/marketplace.json', data: JSON.stringify({ name, description: about, owner: { name: author }, plugins: [{ name, description: about, source: './' }] }, null, 2) + '\n' },
    { name: 'README.md', data: `# ${name}\n\n${about}\n\n## What is in it\n\n${lines.join('\n')}\n\n## Add it to Kip Agent\n\nPlugins, Search plugins, then paste this repository's link. You see everything in it before anything is added.\n\nIt is also a Claude Code plugin: \`/plugin marketplace add <owner>/<repository>\`, then \`/plugin install ${name}@${name}\`.\n` },
  );
  check(files);
  const dir = path.join(shelf(), name);
  // Made again: only what this writes is replaced. A README the person wrote and their .git stay.
  for (const d of ['skills', 'agents', '.claude-plugin', '.mcp.json']) fs.rmSync(path.join(dir, d), { recursive: true, force: true });
  for (const f of files) {
    const to = path.join(dir, ...f.name.split('/'));
    if (f.name === 'README.md' && fs.existsSync(to)) continue;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, f.data);
  }
  const packed = path.join(shelf(), `${name}.zip`);
  fs.writeFileSync(packed, zip(files.map((f) => ({ name: `${name}/${f.name}`, data: f.data }))));
  return { dir, zip: packed, name, connectors: sent };
}

/** Pack it, then put it in a public repository of the person's with the topic that lists it in Community. */
export async function publish(raw: AddonShare): Promise<{ url: string; updated: boolean }> {
  const made = share(raw);
  const box = fromFolder(made.dir);
  // What is packed, and the README and licence the person wrote beside it. Anything else in the folder stays home.
  const files = box.names.filter((n) => /^(skills|agents|\.claude-plugin)\//.test(n) || /^(\.mcp\.json|README\.md|LICENSE(\.\w+)?)$/i.test(n)).map((name) => ({ name, data: box.read(name) }));
  check(files);
  lately.clear();
  return githubacct.publish({ name: made.name, about: String(raw.about).replace(/\s+/g, ' ').trim().slice(0, 300), topic: TOPIC, message: `${made.name} ${/^\d+\.\d+\.\d+$/.test(raw.version) ? raw.version : '1.0.0'}`, files });
}
