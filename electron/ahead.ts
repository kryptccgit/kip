// An agent opened while the person types (runner.ts, `ahead`): what Claude Code reads and runs by itself as it starts.
// Files only: no state and nothing of Electron, so tests can run it.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { imports } from './instrfiles';
import { above } from './projectruns';

function text(file: string): string | null {
  try {
    const st = fs.statSync(file);
    return st.isFile() && st.size <= 2_000_000 ? fs.readFileSync(file, 'utf8') : null;
  } catch {
    return null;
  }
}

/** The settings of the computer's owner or a company, which Claude Code puts above everyone's own. */
const managed = (): string =>
  path.join(process.platform === 'win32' ? path.join(process.env.ProgramFiles || 'C:\\Program Files', 'ClaudeCode') : process.platform === 'darwin' ? '/Library/Application Support/ClaudeCode' : '/etc/claude-code', 'managed-settings.json');

// Read as text, so a file with comments or a slip in it counts too. One word too many only means today's way.
const START_HOOK = /"(SessionStart|SessionEnd|Setup|InstructionsLoaded)"\s*:/;

/**
 * Hooks that run because an agent starts or ends. Opened ahead they would run for a message that may never be sent, and
 * one that adds the time or the state of something to the conversation would add it too early. `home`: Claude Code's own
 * folder. `dirs`: where the thread works, when its own settings count.
 */
export function startHooks(home: string, dirs: string[]): boolean {
  const files = [managed(), path.join(home, 'settings.json'), ...dirs.flatMap((d) => above(d)).flatMap((d) => ['settings.json', 'settings.local.json'].map((f) => path.join(d, '.claude', f)))];
  const said = [...new Set(files)].map(text).filter((t): t is string => !!t);
  if (said.some((t) => START_HOOK.test(t))) return true;
  // Plugins bring hooks of their own.
  const on = said.flatMap((t) => [...t.matchAll(/"enabledPlugins"\s*:\s*\{([^}]*)\}/g)].flatMap((m) => [...m[1].matchAll(/"([^"]+)"\s*:\s*(?!false|\s)/g)].map((x) => x[1])));
  if (!on.length) return false;
  let list: Record<string, Array<{ installPath?: string }>>;
  try {
    list = JSON.parse(text(path.join(home, 'plugins', 'installed_plugins.json')) ?? '').plugins ?? {};
  } catch {
    return true;
  }
  // One that is on and can't be found may come from anywhere: not known counts as yes.
  return on.some((name) => {
    const at = (Array.isArray(list[name]) ? list[name] : [list[name]]).map((p) => (p as { installPath?: string } | undefined)?.installPath).filter((p): p is string => !!p);
    return !at.length || at.some((d) => [path.join('hooks', 'hooks.json'), path.join('.claude-plugin', 'plugin.json')].some((f) => START_HOOK.test(text(path.join(d, f)) ?? '')));
  });
}

/**
 * The files Claude Code reads once, as it starts: instructions (with what they pull in), settings, skills, commands,
 * helpers and the project's tool servers. Changed since: the message goes to an agent that starts after the change.
 */
export function readAtStart(home: string, cwd: string): string {
  const h = createHash('sha256');
  const seen = new Set<string>();
  const stamp = (file: string): boolean => {
    if (seen.has(file)) return false;
    seen.add(file);
    try {
      const st = fs.statSync(file);
      h.update(`${file}\n${st.mtimeMs} ${st.size}\n`);
      return true;
    } catch {
      return false;
    }
  };
  const words = (file: string, hop = 0): void => {
    if (!stamp(file) || hop >= 4) return;
    for (const f of imports(text(file) ?? '', path.dirname(file))) words(f, hop + 1);
  };
  const folder = (dir: string, depth: number): void => {
    let list: fs.Dirent[];
    try {
      list = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const n of list) {
      const p = path.join(dir, n.name);
      // A skill's folder can hold a whole program: only its own file is looked at.
      if (n.isFile() ? /\.md$/i.test(n.name) : true) stamp(p);
      if (!n.isFile() && depth > 0) folder(p, depth - 1);
      else if (!n.isFile()) stamp(path.join(p, 'SKILL.md'));
    }
  };
  const own = (dir: string): void => {
    for (const f of ['settings.json', 'settings.local.json']) stamp(path.join(dir, f));
    folder(path.join(dir, 'skills'), 0);
    for (const d of ['rules', 'commands', 'agents', 'output-styles']) folder(path.join(dir, d), 2);
  };
  stamp(managed());
  words(path.join(home, 'CLAUDE.md'));
  own(home);
  stamp(path.join(home, 'plugins', 'installed_plugins.json'));
  for (const d of above(cwd)) {
    for (const f of ['CLAUDE.md', 'CLAUDE.local.md', 'AGENTS.md', path.join('.claude', 'CLAUDE.md')]) words(path.join(d, f));
    own(path.join(d, '.claude'));
    stamp(path.join(d, '.mcp.json'));
  }
  // The day it says today is.
  return h.update(new Date().toDateString()).digest('hex');
}

/** Whether the person wants agents opened before a message is sent. Off until they switch it on. */
export const wanted = (set: { openAhead?: boolean }): boolean => set.openAhead === true;

/** The tools of one of the app's own servers, as an agent reads them. The SDK keeps them under a name of its own: gone one day, the server's name still counts. */
const toolsOf = (v: unknown): unknown => Object.entries((v as { _registeredTools?: Record<string, { description?: string }> } | null)?._registeredTools ?? {}).map(([name, t]) => [name, t.description]);

/** What a session is started with, as one short line to compare. Its title does not count: the message gives a new thread its name. */
export function launchKey(options: object): string {
  const plain = JSON.stringify(options, (k, v: unknown) => (k === 'title' ? undefined : k === 'instance' ? toolsOf(v) : typeof v === 'function' ? 'fn' : v));
  return createHash('sha256').update(plain).digest('hex');
}
