// Usage limits of agents and services other than Claude Code, for the sidebar's readout (main.ts limitList). Each
// source is on once the person has that agent or service on, as Claude's own reading always was, and has a switch
// (Settings, Agent programs, or the Models page: "Show its limits in the sidebar"). A source reads only what its vendor writes or documents; nothing here sends a prompt, takes a token out of another
// program's store, or calls an address that is not the service's own. What each one reads, and where that was
// checked, is in `what` and in .claude/rules/failover.md.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import type { LimitInfo, LimitSourceView } from '../shared/types';
import * as accounts from './accounts';
import * as agentpaths from './agentpaths';
import * as agentprogram from './agentprogram';
import * as envvars from './envvars';
import { keyOf } from './providers';
import * as store from './store';
import { testEnv } from './testenv';

interface Source {
  id: string;
  name: string;
  /** One sentence for the person: what is read and what else is in there. */
  what: string;
  /** The least time between two reads that nobody pressed for. A file costs nothing; a service is asked every ten minutes. */
  every?: number;
  read(now: number): Promise<LimitInfo[]>;
}

const status = (pct: number): LimitInfo['status'] => (pct >= 100 ? 'rejected' : pct >= 75 ? 'allowed_warning' : 'allowed');
/** "5-hour", "weekly", "3-day": a window's length in the words people use for it. */
export function windowName(minutes: number): string {
  if (minutes === 10080) return 'weekly';
  if (minutes >= 1440 && minutes % 1440 === 0) return `${minutes / 1440}-day`;
  if (minutes >= 60 && minutes % 60 === 0) return `${minutes / 60}-hour`;
  return `${Math.round(minutes)}-minute`;
}

// ── Codex ────────────────────────────────────────────────────────────────────
// Codex writes a line after each turn into its own session file (<CODEX_HOME or ~/.codex>/sessions/<year>/<month>/
// <day>/rollout-*.jsonl): {"timestamp", "type":"event_msg", "payload":{"type":"token_count", "rate_limits":{
// "primary":{"used_percent","window_minutes","resets_at"}, "secondary":{…}, "plan_type"}}}. Seen in this shape on
// 2026-12-19 in files Codex itself wrote. The same files hold the conversation; only that line is parsed, and only
// its numbers are kept. So the reading is as fresh as Codex's last turn on this computer, from this app or not.
// Codex also answers this without a turn (`codex app-server`, account/rateLimits/read): not used, because it means
// starting Codex in the background, and this app starts no program by itself.
const TAIL = 512 * 1024;
const codexHome = (): string => envvars.over({ ...process.env } as Record<string, string | undefined>).CODEX_HOME || path.join(os.homedir(), '.codex');

/** The newest session files, newest first: the folders are dates, so the last names are the latest. */
function newestRollouts(root: string, want: number): string[] {
  const out: string[] = [];
  const names = (dir: string): string[] => {
    try {
      return fs.readdirSync(dir).sort().reverse();
    } catch {
      return [];
    }
  };
  for (const y of names(root).slice(0, 2))
    for (const m of names(path.join(root, y)).slice(0, 3))
      for (const d of names(path.join(root, y, m)).slice(0, 8)) {
        for (const f of names(path.join(root, y, m, d))) if (/^rollout-.*\.jsonl(\.zst)?$/.test(f)) out.push(path.join(root, y, m, d, f));
        if (out.length >= want * 4) return byTime(out).slice(0, want);
      }
  return byTime(out).slice(0, want);
}
const mtime = (f: string): number => {
  try {
    return fs.statSync(f).mtimeMs;
  } catch {
    return 0;
  }
};
const byTime = (files: string[]): string[] => files.map((f) => [f, mtime(f)] as const).sort((a, b) => b[1] - a[1]).map(([f]) => f);

// Codex can pack a finished session file (rollout-….jsonl.zst): those are unpacked in memory, up to 16 MB packed.
const unzstd = (zlib as unknown as { zstdDecompressSync?: (b: Buffer) => Buffer }).zstdDecompressSync;
function tail(file: string): string {
  if (file.endsWith('.zst')) {
    if (!unzstd || fs.statSync(file).size > 16 * 1024 * 1024) return '';
    const all = unzstd(fs.readFileSync(file));
    return all.subarray(Math.max(0, all.length - TAIL)).toString('utf8');
  }
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const len = Math.min(size, TAIL);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len);
    return buf.toString('utf8');
  } finally {
    fs.closeSync(fd);
  }
}

type Win = { used_percent?: unknown; window_minutes?: unknown; resets_at?: unknown; resets_in_seconds?: unknown };
/** The last limits line in one session file's tail, or null. */
function codexLine(file: string): { at: number; primary?: Win; secondary?: Win; plan?: string } | null {
  let text: string;
  try {
    text = tail(file);
  } catch {
    return null;
  }
  const lines = text.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].includes('"rate_limits"')) continue;
    try {
      const j = JSON.parse(lines[i]) as { timestamp?: unknown; payload?: { rate_limits?: { primary?: Win; secondary?: Win; plan_type?: unknown } | null } };
      const rl = j.payload?.rate_limits;
      const at = typeof j.timestamp === 'string' ? Date.parse(j.timestamp) : NaN;
      if (!rl || typeof rl !== 'object' || !Number.isFinite(at)) continue;
      return { at, primary: rl.primary ?? undefined, secondary: rl.secondary ?? undefined, plan: typeof rl.plan_type === 'string' ? rl.plan_type.replace(/[^\w -]/g, '').slice(0, 24) : undefined };
    } catch {
      /* a line cut by the tail, or not JSON: the one before it */
    }
  }
  return null;
}

/** One per account: each keeps its session files in a folder of its own. */
const codexIn = (id: string, name: string, home: () => string, where: string, fresh: string): Source => ({
  id,
  name,
  what: `Reads the limits line Codex writes into its own session files after each turn (${where}). Those files also hold your Codex conversations; only that line is read, and only its numbers are kept. It is as fresh as ${fresh}.`,
  async read(now) {
    const files = newestRollouts(path.join(home(), 'sessions'), 6);
    let best: ReturnType<typeof codexLine> = null;
    for (const f of files) {
      const got = codexLine(f);
      if (got && got.at <= now + 60_000 && (!best || got.at > best.at)) best = got;
    }
    if (!best) return [];
    const rows: LimitInfo[] = [];
    for (const [key, w] of [
      ['primary', best.primary],
      ['secondary', best.secondary],
    ] as const) {
      if (!w || typeof w !== 'object' || typeof w.used_percent !== 'number' || typeof w.window_minutes !== 'number') continue;
      const resetsAt = typeof w.resets_at === 'number' ? w.resets_at * 1000 : typeof w.resets_in_seconds === 'number' ? best.at + w.resets_in_seconds * 1000 : undefined;
      // The window has reset since Codex wrote this: the number says nothing about the new one.
      if (resetsAt && resetsAt <= now) continue;
      const pct = Math.max(0, Math.min(100, w.used_percent));
      rows.push({
        status: status(pct),
        type: `agent:${id}:${key}`,
        name: `${name} ${windowName(w.window_minutes)}`,
        why: `From Codex’s own session files, as of its last turn${best.plan ? ` (plan: ${best.plan})` : ''}`,
        utilization: pct / 100,
        resetsAt,
        at: best.at,
      });
    }
    return rows;
  },
});
const codex = codexIn('codex', 'Codex', codexHome, 'the .codex folder in your home folder', 'Codex’s last turn, here or anywhere else');

// ── Services with a key ─────────────────────────────────────────────────────────
// Each asks the service's own address, with the key the person saved for that service, the question its own pages
// describe. Only when the provider's address is still the service's own host: a key is never sent to a host the
// read was not written for. Every answer is outside data: only numbers are taken from it.
const ASK_EVERY = 600_000;

interface Asked {
  status: number;
  body: unknown;
}
/** GET https://<host><path> with the given headers. KRYPT_LIMITS_API (dev runs only) sends it to a mock: <mock>/<host><path>. */
async function ask(host: string, urlPath: string, headers: Record<string, string>): Promise<Asked> {
  const mock = testEnv('KRYPT_LIMITS_API');
  const res = await fetch(mock ? `${mock.replace(/\/$/, '')}/${host}${urlPath}` : `https://${host}${urlPath}`, { headers: { accept: 'application/json', ...headers }, signal: AbortSignal.timeout(8000), redirect: 'error' });
  // The service is down or busy: that says nothing about the account, so what was shown stands (refresh keeps it).
  if (res.status >= 500 || res.status === 429) throw new Error(`status ${res.status}`);
  let body: unknown = null;
  try {
    body = JSON.parse((await res.text()).slice(0, 200_000));
  } catch {
    /* not JSON: the status says enough */
  }
  return { status: res.status, body };
}

/** The key and host of a model server, when it is on, has a key and still points at one of the service's own hosts. */
function service(pid: string, hosts: string[]): { key: string; host: string } | null {
  const p = store.provider(pid);
  const key = keyOf(pid);
  if (!p?.enabled || !key) return null;
  let host = '';
  try {
    host = new URL(p.baseUrl ?? '').hostname.toLowerCase();
  } catch {
    return null;
  }
  return hosts.includes(host) ? { key, host } : null;
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v.replace(/%$/, '')) : NaN;
  return Number.isFinite(n) ? n : null;
};
const SIGN: Record<string, string> = { USD: '$', CNY: '¥' };
/** "$4.12 left": money as the service gave it, never worked out from prices here. */
const left = (amount: number, currency: string): string => `${amount < 0 ? '-' : ''}${SIGN[currency] ?? ''}${Math.abs(amount).toFixed(2)}${SIGN[currency] ? '' : ` ${currency}`} left`;
const balance = (id: string, key: string, name: string, amount: number, currency: string, now: number, why: string): LimitInfo => ({
  status: amount <= 0 ? 'rejected' : 'allowed',
  type: `agent:${id}:${key}`,
  name,
  why,
  value: left(amount, currency),
  at: now,
});
const used = (id: string, key: string, name: string, pct: number, now: number, why: string, resetsAt?: number): LimitInfo => {
  const p = Math.max(0, Math.min(100, pct));
  return { status: status(p), type: `agent:${id}:${key}`, name, why, utilization: p / 100, resetsAt, at: now };
};

// OpenRouter: GET /api/v1/key (data.limit, data.limit_remaining, in dollars) and GET /api/v1/credits
// (data.total_credits, data.total_usage). Read off openrouter.ai/docs/api-reference on 2026-12-19. An organisation's
// plain key is refused the credits question (403): that row is then left out.
const openrouter: Source = {
  id: 'openrouter',
  name: 'OpenRouter',
  every: ASK_EVERY,
  what: 'Asks OpenRouter, with the key saved here, what the key has left: its own limit when it has one, and your credit. Two requests to openrouter.ai, at most every ten minutes while the window is showing. No prompt is sent.',
  async read(now) {
    const s = service('openrouter', ['openrouter.ai']);
    if (!s) return [];
    const auth = { authorization: `Bearer ${s.key}` };
    const rows: LimitInfo[] = [];
    const why = 'From OpenRouter, for the key saved here';
    const k = await ask(s.host, '/api/v1/key', auth);
    const d = obj(obj(k.body).data);
    const limit = num(d.limit);
    const remaining = num(d.limit_remaining);
    if (k.status === 200 && limit != null && limit > 0 && remaining != null) rows.push(used('openrouter', 'key', 'OpenRouter key limit', ((limit - remaining) / limit) * 100, now, why));
    const c = await ask(s.host, '/api/v1/credits', auth);
    const cd = obj(obj(c.body).data);
    const total = num(cd.total_credits);
    const spent = num(cd.total_usage);
    if (c.status === 200 && total != null && spent != null) rows.push(balance('openrouter', 'credit', 'OpenRouter credit', total - spent, 'USD', now, why));
    return rows;
  },
};

// DeepSeek: GET /user/balance: { is_available, balance_infos: [{ currency: "CNY" | "USD", total_balance: "110.00" }] }.
// The answer was read off api-docs.deepseek.com/api/get-user-balance on 2026-12-19. That page shows neither the host
// nor the header: the host is the one the provider already uses, and the key goes as a bearer token, as it does for
// its models.
const deepseek: Source = {
  id: 'deepseek',
  name: 'DeepSeek',
  every: ASK_EVERY,
  what: 'Asks DeepSeek, with the key saved here, for your balance. One request to api.deepseek.com, at most every ten minutes while the window is showing. No prompt is sent.',
  async read(now) {
    const s = service('deepseek', ['api.deepseek.com']);
    if (!s) return [];
    const r = await ask(s.host, '/user/balance', { authorization: `Bearer ${s.key}` });
    if (r.status !== 200) return [];
    const b = obj(r.body);
    const infos = Array.isArray(b.balance_infos) ? b.balance_infos : [];
    const rows: LimitInfo[] = [];
    for (const raw of infos.slice(0, 2)) {
      const cur = String(obj(raw).currency ?? '').replace(/[^A-Z]/g, '').slice(0, 3);
      const amount = num(obj(raw).total_balance);
      if (amount == null || !cur) continue;
      const row = balance('deepseek', cur.toLowerCase(), 'DeepSeek balance', amount, cur, now, 'From DeepSeek, for the key saved here');
      rows.push(b.is_available === false ? { ...row, status: 'rejected' } : row);
    }
    return rows;
  },
};

// Moonshot (Kimi): GET /v1/users/me/balance: { code: 0, data: { available_balance, voucher_balance, cash_balance } },
// dollars on api.moonshot.ai and yuan on api.moonshot.cn. Read off platform.kimi.ai/docs/api/balance on 2026-12-19.
const moonshot: Source = {
  id: 'moonshot',
  name: 'Kimi',
  every: ASK_EVERY,
  what: 'Asks Moonshot (Kimi), with the key saved here, for your balance. One request to the Moonshot address this server uses, at most every ten minutes while the window is showing. No prompt is sent.',
  async read(now) {
    const s = service('moonshot', ['api.moonshot.ai', 'api.moonshot.cn']);
    if (!s) return [];
    const r = await ask(s.host, '/v1/users/me/balance', { authorization: `Bearer ${s.key}` });
    const amount = num(obj(obj(r.body).data).available_balance);
    if (r.status !== 200 || amount == null) return [];
    return [balance('moonshot', 'balance', 'Kimi balance', amount, s.host.endsWith('.cn') ? 'CNY' : 'USD', now, 'From Moonshot (Kimi), for the key saved here')];
  },
};

// MiniMax's plan: GET /backend/account/token_plan/remains_percent: { model_remains: [{ current_interval_used_percent:
// "8%", current_interval_status: 1 | 2 | 3, end_time: <ms>, current_weekly_used_percent, current_weekly_status,
// weekly_end_time }], base_resp: { status_code: 0 } }. Status 3 is "no limit". Read off
// platform.minimax.io/docs/m-plan/usage-rules on 2026-12-19. A pay-as-you-go key is refused there (1003): no rows.
const minimax: Source = {
  id: 'minimax',
  name: 'MiniMax',
  every: ASK_EVERY,
  what: 'Asks MiniMax, with the key saved here, how much of its plan’s 5-hour and weekly allowance is used. One request to api.minimax.io, at most every ten minutes while the window is showing. It answers for a plan key only, not a pay-as-you-go key. No prompt is sent.',
  async read(now) {
    const s = service('minimax', ['api.minimax.io']);
    if (!s) return [];
    const r = await ask(s.host, '/backend/account/token_plan/remains_percent', { authorization: `Bearer ${s.key}` });
    const b = obj(r.body);
    if (r.status !== 200 || num(obj(b.base_resp).status_code) !== 0) return [];
    const m = obj(Array.isArray(b.model_remains) ? b.model_remains[0] : null);
    const rows: LimitInfo[] = [];
    const why = 'From MiniMax, for the plan key saved here';
    for (const [key, name, pct, state, end] of [
      ['interval', 'MiniMax 5-hour', m.current_interval_used_percent, m.current_interval_status, m.end_time],
      ['weekly', 'MiniMax weekly', m.current_weekly_used_percent, m.current_weekly_status, m.weekly_end_time],
    ] as const) {
      const p = num(pct);
      if (p == null || state === 3) continue;
      const row = used('minimax', key, name, p, now, why, num(end) ?? undefined);
      rows.push(state === 2 ? { ...row, status: 'rejected' } : row);
    }
    return rows;
  },
};

// Z.ai's coding plan: GET /api/monitor/usage/quota/limit with the key as the whole Authorization header:
// { data: { limits: [{ type: "TOKENS_LIMIT", percentage }, { type: "TIME_LIMIT", percentage }] } }. This is not in
// Z.ai's API pages: it is the request Z.ai's own usage plugin makes (zai-org/zai-coding-plugins, glm-plan-usage,
// query-usage.mjs, read 2026-12-19), which names the first as the 5-hour token use and the second as the month's
// tool use. A second TOKENS_LIMIT, which others say is the week, is not named by Z.ai and is left out.
const zai: Source = {
  id: 'zai',
  name: 'Z.ai',
  every: ASK_EVERY,
  what: 'Asks Z.ai, with the key saved here, how much of its coding plan’s 5-hour allowance is used. One request to the Z.ai address this server uses, at most every ten minutes while the window is showing. It is the request Z.ai’s own usage plugin makes and is not in its API pages, so it may stop answering. No prompt is sent.',
  async read(now) {
    const s = service('zai', ['api.z.ai', 'open.bigmodel.cn']);
    if (!s) return [];
    const r = await ask(s.host, '/api/monitor/usage/quota/limit', { authorization: s.key, 'accept-language': 'en-US,en' });
    const limits = obj(obj(r.body).data).limits;
    if (r.status !== 200 || !Array.isArray(limits)) return [];
    const rows: LimitInfo[] = [];
    const why = 'From Z.ai, for the plan key saved here';
    const tokens = limits.map(obj).find((l) => l.type === 'TOKENS_LIMIT');
    const tools = limits.map(obj).find((l) => l.type === 'TIME_LIMIT');
    const tp = num(tokens?.percentage);
    if (tp != null) rows.push(used('zai', 'tokens', 'Z.ai 5-hour', tp, now, why));
    const mp = num(tools?.percentage);
    if (mp != null) rows.push(used('zai', 'tools', 'Z.ai tools this month', mp, now, why));
    return rows;
  },
};

// Krypt Code: its own program answers what its /usage page shows, with its own sign-in, which stays in it:
// `krypt api --standalone GET /api/experimental/usage/limits` gives { data: { go: { rolling, weekly, monthly } } }, each
// { percent, limited, resetsAt }, or data null when it is not signed in. --standalone is a private server that ends with
// the command. Seen on 2026-12-22 with 1.3.2; the address says experimental, so an answer of another shape shows nothing.
export function planRows(id: string, who: string, answer: unknown, now: number): LimitInfo[] {
  const go = obj(obj(obj(answer).data).go);
  const rows: LimitInfo[] = [];
  for (const [key, name] of [
    ['rolling', '5-hour'],
    ['weekly', 'weekly'],
    ['monthly', 'monthly'],
  ] as const) {
    const w = obj(go[key]);
    const p = num(w.percent);
    if (p == null) continue;
    const row = used(id, key, `${who} ${name}`, p, now, `From ${who} itself, for the account it is signed in to`, num(w.resetsAt) ?? undefined);
    rows.push(w.limited === true ? { ...row, status: 'rejected' } : row);
  }
  return rows;
}
/** Its own service would not say (401): the card gives that as the reason. Any other failure is null. */
export function refusedRow(id: string, who: string, answer: string, now: number): LimitInfo | null {
  if (!/\b401\b/.test(answer)) return null;
  return { status: 'allowed', type: `agent:${id}:refused`, name: `${who} plan`, value: 'Not shared', why: `${who}'s service would not say how much of a plan is left (401). If you have a plan with it, sign in again in ${who}.`, at: now };
}
/** Tokens in one answer of `stats --json`, or null for another shape. */
export function statTokens(answer: string): number | null {
  try {
    const t = obj(obj(JSON.parse(answer)).tokens);
    const c = obj(t.cache);
    const all = [t.input, t.output, t.reasoning, c.read, c.write].map(num);
    return num(t.input) == null ? null : all.reduce<number>((a, b) => a + (b ?? 0), 0);
  } catch {
    return null;
  }
}
/**
 * OpenCode answers the same command (2.6.7, 2026-12-22): its Go plan's allowance, or data null without that plan. Both
 * also count their own tokens, outside this app too: `stats --standalone --days <n> --json`, where 0 is today (seen
 * 2026-12-23 with 1.3.2 and 2.6.7).
 */
const asksItself = (id: 'kryptcode' | 'opencode', name: string, command: string): Source => ({
  id,
  name,
  every: ASK_EVERY,
  what: `Runs ${name}’s own program for a moment and asks it how much of your plan is used and how many tokens it has counted, at most every ten minutes while the window is showing, and once more when it says you are out. Its sign-in stays with it. No prompt is sent.`,
  async read(now) {
    const exe = agentprogram.program(id, command) ?? agentpaths.installed(id) ?? agentpaths.onPath(command);
    if (!exe) return [];
    const run = (args: string[]): Promise<{ ok: boolean; out: string; all: string }> =>
      new Promise((resolve) => execFile(exe, args, { cwd: os.homedir(), windowsHide: true, timeout: 20_000, maxBuffer: 4_000_000 }, (err, out, bad) => resolve({ ok: !err, out, all: `${out}\n${bad}` })));
    const [plan, ...counts] = await Promise.all([run(['api', '--standalone', 'GET', '/api/experimental/usage/limits']), ...[30, 7, 0].map((d) => run(['stats', '--standalone', '--days', String(d), '--json']))]);
    const refused = plan.ok ? null : refusedRow(id, name, plan.all, now);
    const [month, week, today] = counts.map((c) => (c.ok ? statTokens(c.out) : null));
    // Neither was answered: what was shown stands (refresh keeps it).
    if (!plan.ok && !refused && month == null) throw new Error('no answer');
    const rows = plan.ok ? planRows(id, name, JSON.parse(plan.out), now) : refused ? [refused] : [];
    if (month != null) rows.push({ status: 'allowed', type: `agent:${id}:own`, name, used: { month, week: week ?? 0, hours: 0, today: today ?? 0 }, at: now });
    return rows;
  },
});

const FIXED: Source[] = [codex, asksItself('kryptcode', 'Krypt Code', 'krypt'), asksItself('opencode', 'OpenCode', 'opencode'), openrouter, deepseek, moonshot, minimax, zai];
/** Those, and one for each Codex account the person added (accounts.ts). */
function sources(): Source[] {
  const added = store.providers().flatMap((p) => {
    const home = accounts.homeOf(p);
    return home ? [codexIn(p.id, p.name, () => home, 'this account’s own folder', 'this account’s last turn here')] : [];
  });
  return added.length ? [...FIXED, ...added] : FIXED;
}

const on = (id: string): boolean => !!store.provider(id)?.enabled && !(store.settings().agentLimitsOff ?? []).includes(id);
/** For Settings: every source and whether it is on. */
export const list = (): LimitSourceView[] => sources().map((s) => ({ id: s.id, name: s.name, what: s.what, on: !(store.settings().agentLimitsOff ?? []).includes(s.id) }));
const of = (id: string) => (r: LimitInfo): boolean => (r.type ?? '').startsWith(`agent:${id}:`);
/** Turn one on or off. From the window only (main.ts limits:setSource). */
export function set(id: string, yes: boolean): LimitSourceView[] {
  const all = sources();
  if (!all.some((s) => s.id === id)) return list();
  const off = (store.settings().agentLimitsOff ?? []).filter((x) => x !== id && all.some((s) => s.id === x));
  store.saveSettings({ agentLimitsOff: yes ? off : [...off, id] });
  readAt.delete(id);
  switched++;
  if (!yes) cache = cache.filter((r) => !of(id)(r));
  return list();
}

let cache: LimitInfo[] = [];
const readAt = new Map<string, number>();
let reading: Promise<boolean> | null = null;
/** Counts set() calls, so a read that began before a source was switched is not handed to the caller that switched it. */
let switched = 0;
let readingAs = { pressed: false, switched: 0 };
/** The rows as last read, without those whose window has reset since. */
export const rows = (now = Date.now()): LimitInfo[] => cache.filter((r) => !r.resetsAt || r.resetsAt > now);
/** A reading is as old as the last turn, so a window that was nearly full then may be the one that refused now. */
const FULL = 0.95;
/** When this AI's own limits say its full window resets: the last one, when several are full. Null: not known. */
export function resetOf(pid: string, now = Date.now(), from = rows(now)): number | null {
  // A tool allowance (Z.ai), a token count and a "would not say" are no limit on turns.
  const full = from.filter((r) => of(pid)(r) && !/:(tools|own|refused)$/.test(r.type ?? '') && r.resetsAt && r.resetsAt > now && (r.status === 'rejected' || (r.utilization ?? 0) >= FULL));
  return full.length ? Math.max(...full.map((r) => r.resetsAt!)) : null;
}
/** One read for all the threads one AI refuses at the same moment. */
const soon = new Map<string, Promise<void>>();
/** The same after a fresh read of that one source, for a turn that was just refused. Codex writes its line as the turn ends, so an empty answer is read once more. */
export async function resetSoon(pid: string, maxMs = 2500): Promise<number | null> {
  const s = sources().find((x) => x.id === pid);
  if (!s || !on(pid)) return null;
  const read = async (): Promise<void> => {
    const got = await s.read(Date.now());
    readAt.set(pid, Date.now());
    if (on(pid)) cache = sources().flatMap((x) => (x.id === pid ? got : cache.filter(of(x.id))));
  };
  const look = async (): Promise<void> => {
    await read();
    // A service is not asked twice in a row.
    if (s.every || resetOf(pid) != null) return;
    await new Promise((r) => setTimeout(r, 1000));
    await read();
  };
  let going = soon.get(pid);
  if (!going) {
    going = look()
      .catch(() => undefined)
      .finally(() => soon.delete(pid));
    soon.set(pid, going);
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([going, new Promise((r) => (timer = setTimeout(r, maxMs)))]);
  clearTimeout(timer);
  return resetOf(pid);
}
/** Read every source that is on and due (all of them when the person pressed). Resolves to whether anything shown changed. */
export function refresh(pressed = false): Promise<boolean> {
  // A read already going is shared only when it asks what this call would: a press, or a source switched since it
  // began, waits for it to end and then reads again.
  if (reading && ((pressed && !readingAs.pressed) || readingAs.switched !== switched)) return reading.catch(() => false).then(() => refresh(pressed));
  if (!reading) readingAs = { pressed, switched };
  reading ??= (async () => {
    const now = Date.now();
    const next: LimitInfo[] = [];
    for (const s of sources()) {
      if (!on(s.id)) continue;
      const kept = cache.filter(of(s.id));
      // Not due yet: what it showed stands, with its age.
      if (!pressed && s.every && now - (readAt.get(s.id) ?? 0) < s.every) {
        next.push(...kept);
        continue;
      }
      readAt.set(s.id, now);
      try {
        next.push(...(await s.read(now)));
      } catch {
        // A source that will not read keeps what it showed: its age says how old that is.
        next.push(...kept);
      }
    }
    const key = (l: LimitInfo[]): string => l.map((r) => `${r.type}|${r.status}|${r.utilization}|${r.value}|${r.used?.month}|${r.resetsAt}|${r.at}`).join(';');
    // A source switched off while this read was going keeps none of its rows.
    const shown = next.filter((r) => sources().some((s) => on(s.id) && of(s.id)(r)));
    const changed = key(shown) !== key(cache);
    cache = shown;
    return changed;
  })().finally(() => {
    reading = null;
  });
  return reading;
}
