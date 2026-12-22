// Krypt Bio: the person's own page on krypt.cc can show how many tokens their Kip Agent has used, and a light
// while an agent is working. Read from https://krypt.cc/bio/developers.md on 2026-12-19: one call,
// POST /api/bio/v1/agent/report, with a key whose only permission is agent:write.
//
// What leaves this computer, and nothing else: a random id for this install, a true or false for "working", and for
// each of the last seven UTC days one number, the tokens the models used. Never a project,
// a thread, a model's name, a prompt or code. Only while the plugin is on and a key is saved; Krypt shows it on the
// page only once the person switches that on in their dashboard. The key lives in secrets (`kryptbio:key`), is added
// to the request here in main, and never reaches a model, the window or a file. Nothing here is a tool: no agent can
// call it, and it changes no thread's tool list or system prompt.
// KRYPT_BIO_URL (development builds) points the call at a stand-in. Notes: .claude/rules/krypt-apps.md.
import crypto from 'node:crypto';
import type { KryptBioState } from '../shared/types';
import * as bus from './bus';
import * as secrets from './secrets';
import * as store from './store';
import { testEnv } from './testenv';
import * as usage from './usage';

const KEY = 'kryptbio:key';
const INSTALL = 'kryptbio:install';
/** The guide: "kbsk_ followed by 48 letters and digits". */
const KEY_RE = /^kbsk_[A-Za-z0-9]{48}$/;
const origin = (): string => (testEnv('KRYPT_BIO_URL') || 'https://krypt.cc').replace(/\/+$/, '');
/** The guide caps what it shows at this many tokens a machine a day. */
const CAP = 1_000_000_000;
/** "Send a report about once a minute while working." */
const EVERY = 60_000;
const DAYS = 7;

export const on = (): boolean => !!store.settings().kryptBio;
const showWorking = (): boolean => store.settings().kryptBioWorking !== false;

let last: KryptBioState['last'];
let lastError = '';
/** What the last report that Krypt took said, so an idle app with nothing new sends nothing. */
let sent = { working: false, days: '' };
/** A key Krypt refused is not sent again until it is replaced. */
let halted = false;
let waitUntil = 0;
let timer: NodeJS.Timeout | null = null;
let soon: NodeJS.Timeout | null = null;
let busy = false;

/** This install's id for Krypt Bio: made once, random, 22 characters of A-Z a-z 0-9 - _. It names nothing. */
function installId(): string {
  let id = secrets.get(INSTALL);
  if (!id || !/^[A-Za-z0-9_-]{16,64}$/.test(id)) {
    id = crypto.randomBytes(16).toString('base64url');
    secrets.set(INSTALL, id);
  }
  return id;
}

const days = (): Array<{ date: string; tokens_total: number }> =>
  usage.utcDays(DAYS).map((d) => ({ date: d.date, tokens_total: Math.min(CAP, Math.round(d.tokens)) }));

export function state(): KryptBioState {
  const today = usage.utcDays(1)[0];
  return { on: on(), hasKey: !!secrets.get(KEY), working: showWorking(), today: { tokens: Math.round(today?.tokens ?? 0) }, last, error: lastError || undefined };
}

const clean = (s: unknown, n = 160): string =>
  String(s ?? '')
    .replace(/[\x00-\x1f\x7f]/g, ' ')
    .slice(0, n);

/** One report. `working` is what to say; the days are always the last seven. */
async function post(key: string, working: boolean): Promise<{ ok: boolean; note: string; refused?: boolean }> {
  const list = days();
  let res: Response;
  try {
    res = await fetch(`${origin()}/api/bio/v1/agent/report`, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', 'user-agent': 'krypt-agent' },
      body: JSON.stringify({ install_id: installId(), working, days: list }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (e) {
    return { ok: false, note: `Krypt Bio could not be reached: ${clean((e as Error).message, 100)}` };
  }
  if (res.ok) {
    sent = { working, days: JSON.stringify(list) };
    return { ok: true, note: 'Krypt Bio took the report.' };
  }
  const j = (await res.json().catch(() => null)) as { error?: { code?: unknown; message?: unknown } } | null;
  const code = clean(j?.error?.code, 40);
  if (res.status === 429) {
    const wait = Math.min(3600, Math.max(30, Number(res.headers.get('retry-after')) || 60));
    waitUntil = Date.now() + wait * 1000;
    return { ok: false, note: `Krypt Bio asked for a pause of ${wait} seconds.` };
  }
  if (res.status === 401) return { ok: false, refused: true, note: code === 'api_key_expired' ? 'This key has expired. Make a new one in your Krypt dashboard and paste it here.' : 'Krypt Bio refused the key. It may be revoked or mistyped.' };
  if (res.status === 403) return { ok: false, refused: true, note: code === 'missing_scope' ? 'This key may not report for Kip Agent. Make one with the "agent:write" permission.' : `Krypt Bio refused the report (${code || 403}).` };
  return { ok: false, note: `Krypt Bio answered ${res.status}${code ? ` (${code})` : ''}.` };
}

/**
 * Send a report if there is something to say: an agent is working (about once a minute), the working light changed,
 * or a day's numbers did. `force` sends whatever the case (the page's Send now, a key just saved).
 */
export async function report(force = false): Promise<KryptBioState> {
  const key = secrets.get(KEY);
  if (!on() || !key || busy) return state();
  if (!force && (halted || Date.now() < waitUntil)) return state();
  const working = showWorking() && bus.runningCount() > 0;
  if (!force && !working && working === sent.working && JSON.stringify(days()) === sent.days) return state();
  busy = true;
  try {
    const r = await post(key, working);
    halted = !!r.refused;
    lastError = r.ok ? '' : r.note;
    last = { at: Date.now(), ok: r.ok, note: r.note };
    // The plugin or the light was switched off, or the key taken away, while this was on its way: `changed` and
    // `setKey` saw the light still off, so put it out here.
    if (r.ok && working && (!on() || !showWorking() || !secrets.get(KEY))) void post(key, false);
  } finally {
    busy = false;
  }
  return state();
}

/** Save the key the person pasted, or take it away. With the plugin on it is tried at once, and a refused key is not kept. */
export async function setKey(raw: string | null): Promise<KryptBioState> {
  const k = typeof raw === 'string' ? raw.trim() : '';
  lastError = '';
  if (!k) {
    // Taken away while the light was on: one last report with the old key puts it out.
    const old = secrets.get(KEY);
    if (old && on() && sent.working) void post(old, false);
    secrets.set(KEY, null);
    sent = { working: false, days: '' };
    last = undefined;
    halted = false;
    return state();
  }
  if (!KEY_RE.test(k)) {
    lastError = 'That is not a Krypt Bio key. It starts with kbsk_ and has 48 letters and digits after it.';
    return state();
  }
  halted = false;
  waitUntil = 0;
  if (!on()) {
    secrets.set(KEY, k);
    return state();
  }
  const r = await post(k, showWorking() && bus.runningCount() > 0);
  last = { at: Date.now(), ok: r.ok, note: r.note };
  if (r.refused) {
    lastError = secrets.get(KEY) ? `${r.note} The key saved before is still the one in use.` : r.note;
    return state();
  }
  // Not reachable just now: the key is kept, and the next report tries again.
  secrets.set(KEY, k);
  lastError = r.ok ? '' : r.note;
  return state();
}

/** For the Plugins page. Looks only: nothing is sent from here. */
export function check(): Array<{ label: string; ok: boolean; note?: string; advisory?: boolean }> {
  if (!secrets.get(KEY)) return [{ label: 'A key', ok: false, note: 'Paste a Krypt Bio key under Settings below.' }];
  if (!last) return [{ label: 'A key', ok: true, note: on() ? 'Saved. The first report goes out within a minute.' : 'Saved. Turn the plugin on to start reporting.' }];
  return [{ label: 'The last report', ok: last.ok, note: `${last.note} ${new Date(last.at).toLocaleTimeString()}` }];
}

/** A thread started or stopped working: say so within a few seconds, not at the next minute. */
export function poke(): void {
  if (!on() || soon) return;
  soon = setTimeout(() => {
    soon = null;
    void report();
  }, 3000);
  soon.unref?.();
}

/** The switch, or the working light's switch, changed. Turned off while the light was on: one last report puts it out. */
export function changed(wasOn: boolean): void {
  const key = secrets.get(KEY);
  if (wasOn && !on() && key && sent.working) void post(key, false);
  else if (on()) void report(true);
}

export function start(): void {
  if (timer) return;
  timer = setInterval(() => void report(), EVERY);
  timer.unref?.();
  poke();
}

/** Closing: the light goes out now, not five minutes from now. Best effort; the app does not wait for it. */
export function stop(): void {
  if (timer) clearInterval(timer);
  if (soon) clearTimeout(soon);
  timer = null;
  soon = null;
  const key = secrets.get(KEY);
  if (on() && key && sent.working) void post(key, false);
}
