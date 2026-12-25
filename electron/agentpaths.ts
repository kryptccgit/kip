import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Where an agent's own program sits when it is not on PATH. One list for the scan (aiscan.ts) and the start (acp.ts):
// they each had their own until 2026-12-21, and both missed Krypt Code 1.3.2, which keeps krypt-cli.exe beside the app
// instead of in `resources` (1.2.0).

const LOCAL = (): string => process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local');

function places(id: string): string[] {
  const win = process.platform === 'win32';
  const home = os.homedir();
  const exe = win ? '.exe' : '';
  switch (id) {
    case 'kryptcode':
      return win ? [path.join(LOCAL(), 'Programs', 'ai.krypt.desktop', 'krypt-cli.exe'), path.join(LOCAL(), 'Programs', 'ai.krypt.desktop', 'resources', 'krypt-cli.exe')] : [];
    case 'antigravity':
      // Google's install scripts and docs (antigravity.google/docs/cli, read 2026-12-21): %LOCALAPPDATA%\agy\bin on
      // Windows, ~/.local/bin on a Mac and Linux. The app may have started before either was on its PATH.
      return win ? [path.join(LOCAL(), 'agy', 'bin', 'agy.exe')] : [path.join(home, '.local', 'bin', 'agy')];
    case 'opencode':
      // Its install script's folder, and bun's. Then the desktop app's own copy (its local server, opencode-cli, a
      // Tauri sidecar beside the app's program): inferred from how Tauri bundles one, not seen on a real install.
      return [
        path.join(home, '.opencode', 'bin', `opencode${exe}`),
        path.join(home, '.bun', 'bin', `opencode${exe}`),
        ...(win ? [path.join(LOCAL(), 'OpenCode', 'opencode-cli.exe'), path.join(LOCAL(), 'Programs', 'OpenCode', 'opencode-cli.exe')] : process.platform === 'darwin' ? ['/Applications/OpenCode.app/Contents/MacOS/opencode-cli'] : []),
      ];
    case 'kilo':
      // Its install script's folder, and bun's: a fork of OpenCode, laid out the same way.
      return [path.join(home, '.kilo', 'bin', `kilo${exe}`), path.join(home, '.bun', 'bin', `kilo${exe}`)];
    default:
      return [];
  }
}

/**
 * The desktop app of a product that has a command-line tool too, so the scan can say which one is here: Kip Agent
 * runs the command-line side (or, for Claude, its own copy of Claude Code). Only whether a folder exists is looked at.
 * - Claude: the desktop app keeps %APPDATA%\Claude (its claude_desktop_config.json); a Microsoft Store install is the
 *   package Claude_pzs8sxrjxfjjc; the older installer used %LOCALAPPDATA%\AnthropicClaude. Mac: /Applications/Claude.app.
 * - Codex: the Microsoft Store package OpenAI.Codex (seen on this computer, 2026-12-21: codex.exe inside, sign-in in
 *   ~/.codex shared with the command line). Mac: /Applications/Codex.app.
 * - Antigravity: the app's folder was renamed from Programs\Antigravity to Programs\Antigravity IDE (forum reports).
 * - OpenCode, Krypt Code: their desktop apps' install folders (OpenCode 1.18.21 on Windows seen on 2026-12-22: an Electron app
 *   in Programs\@opencode-aidesktop, with no command-line program inside, so an agent of ours needs its own copy).
 */
export interface DesktopApp {
  name: string;
  where: string;
}
export function desktopApp(id: string): DesktopApp | null {
  const win = process.platform === 'win32';
  const mac = process.platform === 'darwin';
  const home = os.homedir();
  const roaming = process.env.APPDATA ?? path.join(home, 'AppData', 'Roaming');
  const pkg = (prefix: string): string | null => {
    try {
      const f = fs.readdirSync(path.join(LOCAL(), 'Packages')).find((d) => d.startsWith(prefix));
      return f ? path.join(LOCAL(), 'Packages', f) : null;
    } catch {
      return null;
    }
  };
  const first = (name: string, files: Array<string | null>): DesktopApp | null => {
    const f = files.find((x): x is string => !!x && fs.existsSync(x));
    return f ? { name, where: f } : null;
  };
  switch (id) {
    case 'claude':
      return first('Claude desktop app', win ? [pkg('Claude_'), path.join(LOCAL(), 'AnthropicClaude'), path.join(roaming, 'Claude')] : mac ? ['/Applications/Claude.app', path.join(home, 'Library', 'Application Support', 'Claude')] : []);
    case 'codex':
      return first('Codex desktop app', win ? [pkg('OpenAI.Codex_')] : mac ? ['/Applications/Codex.app'] : []);
    case 'antigravity':
      return first('Antigravity app', win ? [path.join(LOCAL(), 'Programs', 'Antigravity IDE'), path.join(LOCAL(), 'Programs', 'Antigravity')] : mac ? ['/Applications/Antigravity.app'] : []);
    case 'opencode':
      return first('OpenCode desktop app', win ? [path.join(LOCAL(), 'Programs', '@opencode-aidesktop'), path.join(LOCAL(), 'OpenCode'), path.join(LOCAL(), 'Programs', 'OpenCode')] : mac ? ['/Applications/OpenCode.app'] : []);
    case 'kryptcode':
      return first('Krypt Code app', win ? [path.join(LOCAL(), 'Programs', 'ai.krypt.desktop')] : []);
    default:
      return null;
  }
}

/** Claude Code's own command-line program: on PATH, or where its native installer and npm put it. */
export function claudeCli(): string | null {
  const home = os.homedir();
  const exe = process.platform === 'win32' ? '.exe' : '';
  return onPath('claude') ?? [path.join(home, '.local', 'bin', `claude${exe}`), path.join(home, '.claude', 'local', `claude${exe}`)].find((f) => fs.existsSync(f)) ?? null;
}

/** The agent's program in one of the places its installer uses, or null. */
export const installed = (id: string): string | null => places(id).find((f) => fs.existsSync(f)) ?? null;

/** The cache folder an .npmrc sets (`npm config set cache …`), or null. Nothing else in the file is looked at: it can hold a token. */
export function cacheIn(npmrc: string, env: NodeJS.ProcessEnv = process.env, home = os.homedir()): string | null {
  const raw = [...npmrc.matchAll(/^[^\S\r\n]*cache[^\S\r\n]*=[^\S\r\n]*(.*?)[^\S\r\n]*$/gm)].pop()?.[1];
  const v = raw?.replace(/^(["'])(.*)\1$/, (_m, q: string, s: string) => (q === '"' ? s.replace(/\\\\/g, '\\') : s)).replace(/\$\{([^}]+)\}/g, (m, k: string) => env[k] ?? m);
  if (!v) return null;
  return /^~[\\/]/.test(v) ? path.join(home, v.slice(2)) : v;
}
/** Where npm keeps its cache: a variable, then the person's .npmrc, then npm's own places. */
export function npmCaches(): string[] {
  const env = process.env;
  let set = env.npm_config_cache || env.NPM_CONFIG_CACHE || null;
  if (!set)
    try {
      set = cacheIn(fs.readFileSync(env.npm_config_userconfig || env.NPM_CONFIG_USERCONFIG || path.join(os.homedir(), '.npmrc'), 'utf8'));
    } catch {
      /* no .npmrc */
    }
  if (set) return [set];
  return [...(process.platform === 'win32' ? [path.join(LOCAL(), 'npm-cache')] : []), path.join(os.homedir(), '.npm')];
}

const seen = new Map<string, { at: number; file: string | null }>();
/** PATH changed (something was installed): look again. */
export const forgetPath = (): void => seen.clear();
/** A program on PATH, looked up at most once a minute. */
export function onPath(name: string): string | null {
  const last = seen.get(name);
  if (last && Date.now() - last.at < 60_000) return last.file;
  const exts = process.platform === 'win32' ? (process.env.PATHEXT ?? '.EXE;.CMD;.BAT').split(';').filter(Boolean) : [''];
  const file = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean).flatMap((dir) => exts.map((ext) => path.join(dir, `${name}${ext.toLowerCase()}`))).find((f) => fs.existsSync(f)) ?? null;
  seen.set(name, { at: Date.now(), file });
  return file;
}

/** Kilo, from its preset, the registry or a typed command. */
export const isKilo = (p: { id: string; command?: string; args?: string[] }): boolean => p.id === 'kilo' || /(^|[\\/\s@])kilo(code)?(\.exe|\.cmd)?([\\/\s@]|$)/i.test([p.command ?? '', ...(p.args ?? [])].join(' '));

/** Antigravity's CLI before 1.5.0 has no `acp` command and says so in its own words (its changelog, and a person's report of 2026-12-23). */
export const tooOld = (id: string, command: string | undefined, said: string): boolean => id === 'antigravity' && command === 'agy' && /(unexpected|unknown|unrecognized) (argument|command|subcommand)[^\n]*\bacp\b/i.test(said);
