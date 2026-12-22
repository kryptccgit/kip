// Workflow steps that reach outside without an agent: a web request, a message, a GitHub comment or issue.
// The person draws them (only a save from the window changes a flow); the run only fills in values.
// Secrets for them live in secrets.ts as flow:<name>: the window sets and removes them and sees names only.

import * as secrets from './secrets';
import * as activity from './activity';
import { testEnv } from './testenv';
import { SECRET_NAME, type FlowNode } from '../shared/flow';

export interface Deps {
  /** A notification here, plus Telegram and Discord when they are linked. Returns where it went. */
  tellMe(title: string, text: string): Promise<string[]>;
  githubToken(): Promise<string | null>;
  log(level: 'info' | 'warn', msg: string): void;
}
let deps: Deps;
export function init(d: Deps): void {
  deps = d;
}

// ── Secrets ───────────────────────────────────────────────────────────────

const LIST = 'flow:names';
export function names(): string[] {
  try {
    const v = JSON.parse(secrets.get(LIST) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && SECRET_NAME.test(x)) : [];
  } catch {
    return [];
  }
}
export function setSecret(name: string, value: string): string[] {
  if (!SECRET_NAME.test(name)) throw new Error('A name starts with a letter and holds letters, digits, - and _ (40 at most).');
  const v = String(value ?? '');
  if (!v.trim() || v.length > 8000) throw new Error('The value is empty or too long.');
  secrets.set(`flow:${name}`, v);
  const list = [...new Set([...names(), name])].sort();
  secrets.set(LIST, JSON.stringify(list));
  return list;
}
export function removeSecret(name: string): string[] {
  secrets.set(`flow:${name}`, null);
  const list = names().filter((x) => x !== name);
  secrets.set(LIST, JSON.stringify(list));
  return list;
}

// ── Filling in values ─────────────────────────────────────────────────────

/** What a run has: the output of each step by node id, and the latest. */
export interface Values {
  out: Map<string, string>;
  last?: string;
}
type Mode = 'raw' | 'url' | 'json';
const PLACE = /\{\{\s*(last|out\.([\w-]+)|secret\.([A-Za-z][\w-]{0,39})|date|time)\s*\}\}/g;

/** Fill a field of a service step. Secret values used are added to `used`, so they can be hidden in what comes back. */
function fill(text: string, v: Values, mode: Mode, used: Set<string>): string {
  const now = new Date();
  return text.replace(PLACE, (_m, what: string, out?: string, secret?: string) => {
    let val: string;
    if (secret) {
      const s = secrets.get(`flow:${secret}`);
      if (s === undefined) throw new Error(`There is no workflow secret named ${secret}. Add it in the step's settings.`);
      used.add(s);
      val = s;
    } else if (what === 'date') val = now.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
    else if (what === 'time') val = now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    else val = (out ? v.out.get(out) : v.last) ?? '';
    // A secret in an address is used as written (a webhook address is the whole secret); other values are escaped.
    if (mode === 'url') return secret ? val : encodeURIComponent(val);
    if (mode === 'json') return JSON.stringify(val).slice(1, -1);
    return val;
  });
}

/** What comes back, safe to keep and show: keys and the secrets this step used are hidden. */
function clean(text: string, used: Set<string>): string {
  let t = text;
  for (const s of used) if (s.length >= 6) t = t.split(s).join('[secret]');
  return activity.redact(t);
}

const MAX_BACK = 200_000;
const KEEP = 20_000;
async function readCapped(r: Response): Promise<string> {
  const reader = r.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    chunks.push(value);
    size += value.length;
    if (size >= MAX_BACK) {
      void reader.cancel().catch(() => undefined);
      break;
    }
  }
  return Buffer.concat(chunks).toString('utf8');
}
const short = (t: string): string => (t.length > KEEP ? `${t.slice(0, KEEP)}\n[cut: ${t.length - KEEP} more characters]` : t);

export interface Result {
  ok: boolean;
  /** What later steps get as {{last}} and {{out.ID}}. */
  output?: string;
  /** Why it failed, in words. */
  error?: string;
}

/** A web request. 2xx takes Pass; anything else, or no answer in 30 s, takes Fail. */
export async function http(n: FlowNode, v: Values): Promise<Result> {
  const used = new Set<string>();
  let url: URL;
  let init: RequestInit;
  try {
    url = new URL(fill((n.url ?? '').trim(), v, 'url', used));
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return { ok: false, error: 'Only http and https addresses are allowed.' };
    const headers = new Headers({ 'User-Agent': 'krypt-agent-workflow' });
    for (const line of (n.headers ?? '').split(/\r?\n/)) {
      const m = /^\s*([!#$%&'*+.^_`|~\w-]+)\s*:\s*(.*)$/.exec(line);
      if (m) headers.set(m[1], fill(m[2].trim(), v, 'raw', used));
    }
    const method = n.method ?? 'GET';
    const rawBody = n.body ?? '';
    const body = method === 'GET' || !rawBody.trim() ? undefined : fill(rawBody, v, /^\s*[[{]/.test(rawBody) ? 'json' : 'raw', used);
    if (body !== undefined && !headers.has('content-type')) headers.set('content-type', /^\s*[[{]/.test(body) ? 'application/json' : 'text/plain; charset=utf-8');
    init = { method, headers, body, redirect: 'follow', signal: AbortSignal.timeout(30_000) };
  } catch (e) {
    return { ok: false, error: clean((e as Error).message, used) };
  }
  deps.log('info', `workflow request: ${init.method} ${url.origin}`);
  try {
    const r = await fetch(url, init);
    const text = await readCapped(r);
    const output = clean(`HTTP ${r.status}${r.statusText ? ` ${r.statusText}` : ''}\n${text}`, used);
    return r.ok ? { ok: true, output: short(output) } : { ok: false, output: short(output), error: `The request answered ${r.status}${r.statusText ? ` ${r.statusText}` : ''}.` };
  } catch (e) {
    const why = (e as Error).name === 'TimeoutError' ? 'no answer in 30 seconds' : (e as Error).message;
    return { ok: false, output: `No answer: ${why}`, error: clean(`The request to ${url.origin} failed: ${why}.`, used) };
  }
}

/** A message: to the person (here, Telegram, Discord), or to a Slack or Discord channel through a webhook. */
export async function message(n: FlowNode, v: Values, title: string): Promise<Result> {
  const used = new Set<string>();
  let text: string;
  try {
    text = fill(n.text ?? '', v, 'raw', used).trim().slice(0, 3800);
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
  if (!text) return { ok: false, error: 'The message came out empty.' };
  if ((n.to ?? 'me') === 'me') {
    const where = await deps.tellMe(title, clean(text, used));
    return { ok: true, output: `Sent to ${where.join(', ')}.` };
  }
  const hook = n.secret ? secrets.get(`flow:${n.secret}`) : undefined;
  if (!hook) return { ok: false, error: `There is no workflow secret named ${n.secret ?? '(none picked)'} for the webhook address.` };
  let url: URL;
  try {
    url = new URL(hook.trim());
  } catch {
    return { ok: false, error: `The secret ${n.secret} does not hold a web address.` };
  }
  if (url.protocol !== 'https:' && !testEnv('KRYPT_FLOW_TEST')) return { ok: false, error: `The webhook in ${n.secret} is not an https address.` };
  const payload = n.to === 'slack' ? { text } : { content: text.slice(0, 2000), allowed_mentions: { parse: [] } };
  deps.log('info', `workflow message: ${n.to} webhook ${url.host}`);
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(20_000) });
    if (!r.ok) return { ok: false, error: `${n.to === 'slack' ? 'Slack' : 'Discord'} answered ${r.status}.` };
    return { ok: true, output: `Posted to ${n.to === 'slack' ? 'Slack' : 'Discord'}.` };
  } catch (e) {
    return { ok: false, error: `The webhook failed: ${(e as Error).message}.` };
  }
}

const GITHUB = (): string => testEnv('KRYPT_GITHUB_API') || 'https://api.github.com';
/** A comment on an issue or pull request, or a new issue, with the person's GitHub token (Automations, events) or the GitHub CLI's. */
export async function github(n: FlowNode, v: Values): Promise<Result> {
  const used = new Set<string>();
  const repo = (n.repo ?? '').trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '');
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return { ok: false, error: 'The repository must look like owner/name.' };
  const token = await deps.githubToken();
  if (!token) return { ok: false, error: 'GitHub is not linked. Link it under Settings, Connectors.' };
  let path: string;
  let body: Record<string, string>;
  try {
    const text = fill(n.text ?? '', v, 'raw', used).slice(0, 60_000);
    if (n.action === 'issue') {
      path = `/repos/${repo}/issues`;
      body = { title: fill(n.title ?? '', v, 'raw', used).slice(0, 250), body: text };
    } else {
      const num = fill(n.number ?? '', v, 'raw', used).trim().replace(/^#/, '');
      if (!/^\d{1,9}$/.test(num)) return { ok: false, error: `"${num.slice(0, 40)}" is not an issue or pull request number.` };
      path = `/repos/${repo}/issues/${num}/comments`;
      body = { body: text };
    }
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
  deps.log('info', `workflow GitHub: ${n.action === 'issue' ? 'issue' : 'comment'} on ${repo}`);
  try {
    const r = await fetch(`${GITHUB()}${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'krypt-agent', 'X-GitHub-Api-Version': '2022-11-28', 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    const j = (await r.json().catch(() => ({}))) as { html_url?: string; message?: string };
    if (!r.ok) return { ok: false, error: `GitHub answered ${r.status}${j.message ? `: ${clean(String(j.message), used).slice(0, 200)}` : ''}.` };
    return { ok: true, output: j.html_url ?? 'Done.' };
  } catch (e) {
    return { ok: false, error: `GitHub could not be reached: ${(e as Error).message}.` };
  }
}
