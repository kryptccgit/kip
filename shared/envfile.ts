import { PROVIDER_PRESETS } from './presets';

// Env variables for every project (Settings, Env variables; electron/envvars.ts). This file reads pasted text
// (NAME=value lines, a whole .env file) and says what a name will change (`warnName`). No name is refused. Main
// decides what is saved: the window uses the same functions only to show, before Save, what was found.

export interface EnvPair {
  name: string;
  value: string;
}
export interface EnvParse {
  vars: EnvPair[];
  /** Lines that are not NAME=value, by their number in the text. */
  bad: Array<{ line: number; why: string }>;
}

/** How much is kept. Windows gives a program 32,767 characters of environment in all, the computer's own included. */
export const ENV_LIMITS = { count: 200, value: 8000, total: 20_000 };

const unescape = (s: string): string => s.replace(/\\([nrt"\\])/g, (_m, c: string) => (c === 'n' ? '\n' : c === 'r' ? '\r' : c === 't' ? '\t' : c));

/**
 * NAME=value lines as a .env file writes them: `#` comments, an `export` or `set` in front, values in quotes (double
 * quotes take \n, single quotes take nothing; either may run over several lines, as a private key does). A name given
 * twice keeps its last value.
 */
export function parseEnv(text: string): EnvParse {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const found = new Map<string, string>();
  const bad: EnvParse['bad'] = [];
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^(?:export\s+|set\s+)?([^=\s]+)\s*=\s?(.*)$/i.exec(line);
    if (!m) {
      bad.push({ line: i + 1, why: 'no NAME=value on this line' });
      continue;
    }
    const name = m[1];
    let rest = m[2].trimStart();
    let value: string;
    const q = rest[0];
    if (q === '"' || q === "'" || q === '`') {
      // The closing quote: on this line, or on a later one.
      let body = rest.slice(1);
      let end = closing(body, q);
      let j = i;
      while (end < 0 && j + 1 < lines.length) {
        j++;
        body += `\n${lines[j]}`;
        end = closing(body, q);
      }
      if (end < 0) {
        // Never closed: the line as written, quote and all, and nothing after it is swallowed.
        value = rest.trimEnd();
      } else {
        value = q === '"' ? unescape(body.slice(0, end)) : body.slice(0, end);
        i = j;
      }
    } else {
      // A comment after a bare value starts at a # with a space before it.
      rest = rest.replace(/\s+#.*$/, '');
      value = rest.trim();
    }
    found.delete(name);
    found.set(name, value);
  }
  return { vars: [...found].map(([name, value]) => ({ name, value })), bad };
}

function closing(body: string, q: string): number {
  for (let k = 0; k < body.length; k++) {
    if (q === '"' && body[k] === '\\') k++;
    else if (body[k] === q) return k;
  }
  return -1;
}

const LOADS_CODE = new Set([
  'NODE_OPTIONS',
  'LD_PRELOAD',
  'LD_LIBRARY_PATH',
  'BASH_ENV',
  'ENV',
  'PROMPT_COMMAND',
  'PYTHONSTARTUP',
  'PERL5OPT',
  'RUBYOPT',
  'JAVA_TOOL_OPTIONS',
  '_JAVA_OPTIONS',
  'GIT_SSH',
  'GIT_SSH_COMMAND',
  'GIT_ASKPASS',
  'SSH_ASKPASS',
  'GIT_EXEC_PATH',
]);
const PROXY = new Set(['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY']);
const SYSTEM = new Set(['PATH', 'PATHEXT', 'COMSPEC', 'SHELL', 'SYSTEMROOT', 'WINDIR', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP', 'TMPDIR', 'PWD']);

/** A name the system can set: letters, digits and underscores, not starting with a digit. */
export const validName = (name: string): boolean => /^[A-Za-z_][A-Za-z0-9_]*$/.test(name);

// The names other agents sign in with (Codex, Gemini CLI and the rest): each preset's own key name, and the ones
// that move an agent to another server.
const AGENT_KEYS = new Set<string>(['OPENAI_BASE_URL', 'OPENAI_API_BASE', 'CODEX_API_KEY', 'GOOGLE_API_KEY', 'GOOGLE_GENAI_USE_VERTEXAI', ...PROVIDER_PRESETS.map((p) => p.keyEnv ?? '').filter(Boolean)].map((n) => n.toUpperCase()));

/**
 * What a person should know before a variable of this name goes to every program the app starts, or null when there
 * is nothing to say. Nothing is refused: it is their computer and their accounts. The app only says what the name
 * will change. Names are compared without case, as Windows does.
 */
export function warnName(name: string): string | null {
  const n = name.toUpperCase();
  if (n === 'ANTHROPIC_API_KEY' || n === 'ANTHROPIC_AUTH_TOKEN') return 'Claude Code threads bill this key in place of a Claude plan sign-in. A key saved under General is used ahead of it';
  if (n === 'ANTHROPIC_BASE_URL') return 'Claude Code threads talk to this server in place of Anthropic. Free models and servers added under Models keep their own';
  if (n.startsWith('ANTHROPIC_') || n.startsWith('CLAUDE_') || n === 'CLAUDECODE') return 'changes how Claude Code itself runs, in every thread. Where the app sets the same name for a thread, the app wins';
  if (AGENT_KEYS.has(n)) return 'an agent that signs in with this name (Codex, Gemini CLI and others) may bill this key in place of the plan you are signed in to';
  if (n.startsWith('KRYPT_') || n.startsWith('ELECTRON_')) return 'the app and Electron use names like this themselves: programs the app starts may behave differently';
  if (PROXY.has(n)) return "every agent's traffic to its provider goes through this proxy too";
  if (LOADS_CODE.has(n) || n.startsWith('DYLD_')) return 'every program the app starts, the agents included, loads or runs what this names';
  if (n === 'NODE_TLS_REJECT_UNAUTHORIZED') return 'turns off certificate checks for every Node program the app starts, the agents included';
  if (SYSTEM.has(n)) return "replaces the computer's own value for every program the app starts: commands may stop being found";
  return null;
}

const SECRET_NAME = /SECRET|TOKEN|PASSWORD|PASSWD|KEY|AUTH|CREDENTIAL|PRIVATE/i;

/**
 * True when Hide secrets should blank this value wherever a tool prints it: the name says it is a secret, and the
 * value is long, one piece and not a path. A short or ordinary value (a port, "development", a file's place) is left
 * readable, or the model would lose it from everything it reads.
 */
export function secretPair(name: string, value: string): boolean {
  if (!SECRET_NAME.test(name) || value.length < 12 || /\s/.test(value)) return false;
  if (/^([/~.]|[A-Za-z]:[\\/])/.test(value)) return false;
  return true;
}
