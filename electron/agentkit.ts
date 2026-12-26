// What a person set up in one coding agent, for every agent: skills and project instructions. Each agent loads only
// its own folders and files (Claude Code `.claude/skills` and CLAUDE.md, Gemini CLI GEMINI.md, ...). A thread gets the
// rest from here, once, as its conversation begins: skills as a list of names with where each one is, instructions
// whole. Nothing is copied into another agent's folder and no file is changed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { KIP, type ThreadMeta } from '../shared/types';
import * as projecttrust from './projecttrust';
import * as skillfiles from './skillfiles';
import * as store from './store';
import { testEnv } from './testenv';

export interface Skill {
  name: string;
  description: string;
  /** Its folder. */
  dir: string;
  /** The agent whose folder it is in. */
  from: string;
}

const home = (): string => testEnv('KRYPT_PAST_HOME') || os.homedir();

/** Every place a skill folder is kept: [the agent it belongs to, folder]. The shared `.agents` first, then each agent's own. */
const USER: Array<[string, string]> = [
  ['Every agent', '.agents/skills'],
  ['Codex', '.codex/skills'],
  ['Cursor', '.cursor/skills'],
  ['Gemini CLI', '.gemini/skills'],
  ['Antigravity', '.gemini/config/skills'],
  ['Antigravity', '.gemini/antigravity/skills'],
  ['Antigravity', '.gemini/antigravity-cli/skills'],
  ['Copilot', '.copilot/skills'],
  ['OpenCode', '.config/opencode/skills'],
  ['Kilo', '.kilo/skills'],
  ['Kilo', '.kilocode/skills'],
  ['Qwen Code', '.qwen/skills'],
  ['Grok Build', '.grok/skills'],
];
const PROJECT: Array<[string, string]> = [
  ['Every agent', '.agents/skills'],
  ['Codex', '.codex/skills'],
  ['Cursor', '.cursor/skills'],
  ['Gemini CLI', '.gemini/skills'],
  ['Antigravity', '.agent/skills'],
  ['Copilot', '.github/skills'],
  ['OpenCode', '.opencode/skills'],
  ['Kilo', '.kilo/skills'],
  ['Kilo', '.kilocode/skills'],
  ['Qwen Code', '.qwen/skills'],
  ['Grok Build', '.grok/skills'],
];
const CLAUDE = 'Claude Code';
/** The agent whose folders a provider loads by itself. Anything not here loads nothing of these that the app knows of. */
const OWN: Record<string, string> = { codex: 'Codex', gemini: 'Gemini CLI', antigravity: 'Antigravity', copilot: 'Copilot', opencode: 'OpenCode', kilo: 'Kilo', qwen: 'Qwen Code', grok: 'Grok Build' };

function inDir(dir: string, from: string, out: Map<string, Skill>): void {
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return;
  }
  for (const n of names.slice(0, 300)) {
    if (n.startsWith('.') || out.has(n.toLowerCase())) continue;
    try {
      const file = path.join(dir, n, 'SKILL.md');
      if (!fs.statSync(file).isFile()) continue;
      const head = skillfiles.parse(fs.readFileSync(file, 'utf8').slice(0, 8000));
      out.set(n.toLowerCase(), { name: n, description: head.description.replace(/\s+/g, ' ').trim().slice(0, 300), dir: path.join(dir, n), from });
    } catch {
      /* not a skill folder */
    }
  }
}

/** Every skill on this computer that works in a folder, by name: the project's own first, then the person's. */
export function skills(cwd: string | null | undefined): Skill[] {
  const out = new Map<string, Skill>();
  if (cwd) {
    inDir(path.join(cwd, '.claude', 'skills'), CLAUDE, out);
    for (const [from, d] of PROJECT) inDir(path.join(cwd, d), from, out);
  }
  inDir(skillfiles.userDir(), CLAUDE, out);
  for (const [from, d] of USER) inDir(path.join(home(), d), from, out);
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** The skills other agents keep for every project, for the window's list: read there, changed in their own place. */
export function elsewhere(): Skill[] {
  const out = new Map<string, Skill>();
  for (const [from, d] of USER) inDir(path.join(home(), d), from, out);
  return [...out.values()];
}

const plain = (meta: ThreadMeta): boolean => meta.projectId !== KIP && !meta.scan && meta.reping?.role !== 'driver';
const isAcp = (meta: ThreadMeta): boolean => store.provider(meta.provider ?? 'claude')?.kind === 'acp';

/** The skills this thread may use that its agent does not load by itself. Follows the thread's agent, else Settings, Token use. */
export function given(meta: ThreadMeta, cwd: string | null | undefined): Skill[] {
  if (!plain(meta)) return [];
  const pick = Array.isArray(meta.template?.skills) ? meta.template.skills : store.settingsFor(meta).threadSkills;
  if (Array.isArray(pick) && !pick.length) return [];
  // An added Codex account starts without what ~/.codex holds (accounts.ts), so those are not handed to it here either.
  const own = isAcp(meta) ? OWN[store.provider(meta.provider ?? '')?.accountOf ?? meta.provider ?? ''] : CLAUDE;
  const want = Array.isArray(pick) ? new Set(pick.map((s) => s.toLowerCase())) : null;
  // Opened without the project's own settings, the agent does not load the project's skills by itself either.
  const inProject = (s: Skill): boolean => !!cwd && readsNone(meta) && s.dir.startsWith(cwd + path.sep);
  return skills(cwd).filter((s) => (s.from !== own || inProject(s)) && (!want || want.has(s.name.toLowerCase())));
}

const LIST_CHARS = 6000;
/** The list as the conversation begins: names, when to use each, and where. */
export function skillBlock(meta: ThreadMeta, cwd: string | null | undefined): string {
  const list = given(meta, cwd);
  if (!list.length) return '';
  const lines: string[] = [];
  let n = 0;
  for (const s of list) {
    const l = `- ${s.name}: ${s.description.slice(0, 200) || 'no description'} (${path.join(s.dir, 'SKILL.md')})`;
    if ((n += l.length + 1) > LIST_CHARS) break;
    lines.push(l);
  }
  const more = list.length - lines.length;
  return [
    '# Skills',
    `The user's skills, each a file of instructions for one kind of task. When a task fits one, read its SKILL.md first and follow it.${isAcp(meta) ? " If you can't read files outside this folder, the `skill` tool gives you the text." : ''}`,
    ...lines,
    ...(more ? [`${more} more did not fit here.`] : []),
  ].join('\n');
}

const MAX_SKILL = 60_000;
/** A skill's instructions by name, or one of the other files in its folder. */
export function readSkill(meta: ThreadMeta, cwd: string | null | undefined, name: string, file?: string): { text: string } | { error: string } {
  if (!plain(meta)) return { error: 'No skills here.' };
  const s = skills(cwd).find((x) => x.name.toLowerCase() === name.trim().toLowerCase().replace(/^\//, ''));
  if (!s) return { error: `There is no skill called ${name}.` };
  try {
    const root = fs.realpathSync(s.dir);
    const at = fs.realpathSync(path.resolve(root, file?.trim() || 'SKILL.md'));
    if (!at.startsWith(root + path.sep)) return { error: "That file is not in the skill's folder." };
    if (fs.statSync(at).size > 2_000_000) return { error: 'That file is too large to read here.' };
    const text = fs.readFileSync(at, 'utf8').slice(0, MAX_SKILL);
    if (file?.trim()) return { text };
    const rest = fs.readdirSync(root, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && e.name !== 'SKILL.md').slice(0, 60).map((e) => path.relative(root, path.join(e.parentPath, e.name)).replace(/\\/g, '/'));
    return { text: `${skillfiles.parse(text).body.trim()}\n\n(The skill's folder is ${root}.${rest.length ? ` Its other files: ${rest.join(', ')}.` : ''})` };
  } catch {
    return { error: 'Could not read that.' };
  }
}

/** `/name words` typed for a skill this agent has no command for: its instructions in front of the person's words. Null: not one. */
export function slash(meta: ThreadMeta, cwd: string | null | undefined, body: string): string | null {
  const m = /^\/([A-Za-z0-9][\w-]{0,63})(?:\s+([\s\S]*))?$/.exec(body);
  if (!m || (meta.commands ?? []).some((c) => c.name.toLowerCase() === m[1].toLowerCase())) return null;
  if (!given(meta, cwd).some((s) => s.name.toLowerCase() === m[1].toLowerCase())) return null;
  const r = readSkill(meta, cwd, m[1]);
  if ('error' in r) return null;
  const words = m[2]?.trim() ?? '';
  const text = r.text.includes('$ARGUMENTS') ? r.text.replaceAll('$ARGUMENTS', words) : r.text;
  return `Follow the user's skill "${m[1]}":\n\n${text}${words && !r.text.includes('$ARGUMENTS') ? `\n\nWhat the user asks with it: ${words}` : ''}`;
}

// ── Project instructions ──────────────────────────────────────────────────
/** What each agent reads by itself in a project's folder, from its own docs. One not listed is taken to read AGENTS.md. */
const READS: Record<string, string[]> = {
  engine: ['CLAUDE.md', '.claude/CLAUDE.md', 'AGENTS.md'],
  gemini: ['GEMINI.md'],
  qwen: ['QWEN.md'],
  antigravity: ['GEMINI.md', 'AGENTS.md'],
  opencode: ['AGENTS.md', 'CLAUDE.md'],
  kilo: ['AGENTS.md', 'CLAUDE.md'],
  copilot: ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md', '.github/copilot-instructions.md'],
  grok: ['AGENTS.md', 'CLAUDE.md', '.cursor/rules', '.cursorrules'],
};
const FILES = ['AGENTS.md', 'CLAUDE.md', '.claude/CLAUDE.md', 'GEMINI.md', 'QWEN.md', '.github/copilot-instructions.md', '.cursorrules', '.cursor/rules', '.windsurfrules', '.clinerules'];
const MAX_RULES = 24_000;

function rules(cwd: string, f: string): string {
  try {
    const p = path.join(cwd, f);
    if (fs.statSync(p).isFile()) return fs.readFileSync(p, 'utf8').trim();
    // Cursor's rule files: the ones that always apply. A rule for some files only, or on request, is not for every task.
    return fs
      .readdirSync(p)
      .filter((n) => /\.mdc?$/i.test(n))
      .sort()
      .map((n) => fs.readFileSync(path.join(p, n), 'utf8'))
      .filter((t) => /^---\r?\n[\s\S]*?^alwaysApply:\s*true/m.test(t))
      .map((t) => skillfiles.parse(t).body.trim())
      .join('\n\n');
  } catch {
    return '';
  }
}

/** Opened without the project's own settings (projecttrust.ts), these load none of its instruction files either. Codex still reads AGENTS.md. */
const readsNone = (meta: ThreadMeta): boolean => !!meta.projectOff && (!isAcp(meta) || projecttrust.skipsRules(meta));

/** The names of the instruction files this thread's agent loads by itself. */
export const readsOf = (meta: ThreadMeta): string[] => readsNone(meta) ? [] : (isAcp(meta) ? READS[meta.provider ?? ''] ?? ['AGENTS.md'] : READS.engine);

/** The project's instructions when they are written for other agents only: whole, from the first file there is. '' when this agent finds its own. */
export function rulesFor(meta: ThreadMeta, cwd: string | null | undefined): { file: string; text: string } | null {
  if (!plain(meta) || !cwd) return null;
  const own = readsOf(meta);
  if (own.some((f) => rules(cwd, f))) return null;
  // The engine's own first file first, as it would have read them.
  for (const f of readsNone(meta) && !isAcp(meta) ? [...READS.engine, ...FILES] : FILES) {
    const text = own.includes(f) ? '' : rules(cwd, f);
    if (text) return { file: f, text };
  }
  return null;
}
export function rulesBlock(meta: ThreadMeta, cwd: string | null | undefined): string {
  const r = rulesFor(meta, cwd);
  if (!r) return '';
  const cut = r.text.length > MAX_RULES;
  return `# Project instructions, from ${r.file}${readsNone(meta) ? '\n(A line that starts with @ names another file: read it too.)' : ''}\n${r.text.slice(0, MAX_RULES)}${cut ? `\n(cut here: read ${r.file} for the rest)` : ''}`;
}
