import * as store from './store';

// Hide secrets from the model (`settings.hideSecrets`, on unless turned off). What a tool hands back (a file it read, a
// command's output, a tool server's answer) is searched for things that are plainly keys, tokens and private keys, and
// each is replaced before the model reads it, so a key in a `.env` file or a log never reaches the provider. Claude Code
// threads: every tool, in `makePostToolUse` before the fence and Trim (Trim keeps what it cut on disk, so it must keep
// the cleaned text). ACP agents: only the app's own tools (`mcphost.onAnswer`), because they run their own commands.
//
// Only shapes that are keys on sight: a false hit costs an agent a line of a file, a miss sends a key away. Plain words
// like "password" in code are left alone; a NAME_TOKEN=value line counts only when the value looks like a literal key.

export const MARK = '[secret hidden by Kip Agent]';

const PATTERNS: RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  /\b(?:sk|rk)-(?:ant-|proj-|or-v1-)?[A-Za-z0-9_-]{20,}/g,
  /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{10,}/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{40,}/g,
  /\bglpat-[A-Za-z0-9_-]{18,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{35}\b/g,
  /\bhf_[A-Za-z0-9]{30,}\b/g,
  /\bnpm_[A-Za-z0-9]{36}\b/g,
  /\bxai-[A-Za-z0-9]{30,}\b/g,
  /\bgsk_[A-Za-z0-9]{30,}\b/g,
  /\b(?:kpsk_(?:test|live)|kpwhsec)_[A-Za-z0-9_-]{6,}/g,
  /\b\d{8,10}:AA[A-Za-z0-9_-]{30,}\b/g, // a Telegram bot token
  /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, // a signed JWT
];

// postgres://user:secret@host: the password only.
const URL_PASSWORD = /(\b[a-z][a-z0-9+.-]*:\/\/[^:/\s@]+:)([^@\s/]{3,})@/gi;
// FOO_API_KEY=value, "client_secret": "value": only when the value looks like a key (long, with a digit, not code).
const ASSIGN = /\b([A-Za-z0-9_]*(?:SECRET|TOKEN|PASSWORD|PASSWD|API_?KEY|ACCESS_KEY|PRIVATE_KEY|AUTH)[A-Za-z0-9_]*)("?\s*[:=]\s*)(["']?)([A-Za-z0-9_\-+/=.~]{12,})\3/gi;

function keyLike(v: string): boolean {
  if (!/\d/.test(v) || v.includes(MARK)) return false;
  // Code that names where a key comes from (process.env.X, os.environ, settings.apiKey) is not a key.
  if (/^(process|os|env|import|getenv|config|settings|this|self|window|options|opts|args|props|ctx|req|res)\b/i.test(v)) return false;
  if (/^[A-Za-z_]+(\.[A-Za-z_]+)+$/.test(v)) return false;
  return true;
}

// Values the person saved as env variables for every project and that are secrets by their name (envvars.ts): hidden
// wherever a tool prints one, whatever its shape. Main hands the list in, so this file needs nothing of the secret store.
let exact: () => string[] = () => [];
export function also(values: () => string[]): void {
  exact = values;
}

export function on(): boolean {
  return store.settings().hideSecrets !== false;
}

/** The text with every saved secret value replaced, and how many were. */
function hideExact(t: string): { text: string; hidden: number } {
  let hidden = 0;
  let out = t;
  for (const v of exact()) {
    if (!out.includes(v)) continue;
    const parts = out.split(v);
    hidden += parts.length - 1;
    out = parts.join(MARK);
  }
  return { text: out, hidden };
}

/** The text with every key-shaped thing replaced, and how many were. */
export function scrubText(t: string): { text: string; hidden: number } {
  const first = hideExact(t);
  let hidden = first.hidden;
  let out = first.text;
  for (const re of PATTERNS)
    out = out.replace(re, () => {
      hidden++;
      return MARK;
    });
  out = out.replace(URL_PASSWORD, (_m, head: string) => {
    hidden++;
    return `${head}${MARK}@`;
  });
  out = out.replace(ASSIGN, (m, name: string, sep: string, q: string, v: string) => {
    if (!keyLike(v)) return m;
    hidden++;
    return `${name}${sep}${q}${MARK}${q}`;
  });
  return { text: out, hidden };
}

let total = 0;
/** Secrets hidden since the app started (Settings shows it). */
export const count = (): number => total;

/** A tool's output with secrets hidden, or undefined when there were none (so nothing is rewritten). */
export function scrub(out: unknown): unknown {
  if (!on()) return undefined;
  let hits = 0;
  const walk = (v: unknown, depth: number): unknown => {
    if (typeof v === 'string') {
      // A saved value is 8 characters or more (envvars.secretValues), and no shape is shorter.
      if (v.length < 8) return v;
      // Over 2 MB the shape patterns are skipped for time, but the saved values (a plain split) are still blanked.
      const r = v.length > 2_000_000 ? hideExact(v) : scrubText(v);
      hits += r.hidden;
      return r.hidden ? r.text : v;
    }
    if (depth > 8 || !v || typeof v !== 'object') return v;
    // A picture's bytes hold no readable key, and running the patterns over them is waste.
    if ((v as { type?: unknown }).type === 'image') return v;
    if (Array.isArray(v)) return v.map((x) => walk(x, depth + 1));
    const o: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) o[k] = walk(x, depth + 1);
    return o;
  };
  const next = walk(out, 0);
  if (!hits) return undefined;
  total += hits;
  return next;
}
