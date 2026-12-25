// Approvals and Kip through the person's own Discord bot: in a direct message, and in a server when that is turned on.
//
// The app has no public address, so the bot listens on Discord's Gateway (a WebSocket) and answers with REST.
// Who it answers is a list of Discord usernames the person types in Settings (`settings.discordNames`, saved only
// through `phone:setDiscordNames`). A username is unique on Discord but can be given up and taken by someone else,
// so each name is tied to the account that first uses it (`discord:pins` in secrets, name to account id) and only
// that account is answered after that. Everyone else gets no answer, in a server not even a refusal.
//
// In a server (`settings.discordServers`) it answers only a message that mentions it: Discord gives a bot the words
// of its own direct messages and of messages that mention it without the privileged Message Content intent, and of
// no other message, so no privileged intent is asked for. What it sends by itself (approvals, notices, Kip's
// briefs) goes to one place, "home": the first direct message from someone on the list, until one of them writes
// `here` somewhere else. A server channel becomes home only that way, because everyone in it reads what lands there.
//
// Messages older than 15 minutes are left alone, a button answers only the ask it was sent with, in the channel it
// was sent to, for someone on the list. What goes out was cleaned by main (`scrub`) before it reaches this file.
// KRYPT_DISCORD_URL (development builds) points REST and the gateway at a mock.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import type WebSocket from 'ws';
import type { Decision, IslandAsk, IslandThread, JobFrom, Task } from '../shared/types';
import { askMessage, jobOf, KIP_FAILED, KIP_HELLO, KIP_NAME, KIP_WAITS, pieces, TEXT_ONLY } from '../shared/kipsay';
import { askLine } from '../shared/plain';
import * as guard from './guard';
import * as kipwork from './kipwork';
import * as secrets from './secrets';
import * as store from './store';
import { testEnv } from './testenv';

export interface Deps {
  view(): { asks: IslandAsk[]; threads: IslandThread[]; tasks: Task[] };
  decide(tid: string, itemId: string, d: Decision, by: string): void;
  /** `before` hears Kip's thread before the message goes: a start that fails ends its turn before this returns. */
  askKip(text: string, before?: (tid: string) => void): Promise<string>;
  changed(): void;
  /** Write the list of names to settings and tell the window. */
  saveNames(names: string[]): void;
  log(level: 'info' | 'warn' | 'error', msg: string): void;
}
let deps: Deps;

const TOKEN = 'discord:token';
/** An account linked with a code, before names existed. It becomes a name on the list at its next message. */
const USER = 'discord:user';
/** Home: where approvals and notices go. */
const CHANNEL = 'discord:channel';
const HOME_GUILD = 'discord:homeGuild';
const HOME_USER = 'discord:homeUser';
const PINS = 'discord:pins';
const API = (): string => `${(testEnv('KRYPT_DISCORD_URL') || 'https://discord.com').replace(/\/+$/, '')}/api/v10`;
const DIRECT_MESSAGES = 1 << 12;
const GUILD_MESSAGES = 1 << 9;
/** A Discord username: 2 to 32 of lowercase letters, digits, underscore and period. */
const NAME = /^[a-z0-9_.]{2,32}$/;
const MAX_NAMES = 10;
/** Close codes that a new connection can't fix: a bad token, bad intents, a bad version. */
const FATAL = new Set([4004, 4010, 4011, 4012, 4013, 4014]);
const STALE_MS = 15 * 60_000;
const MAX_TEXT = 1900;

let running = false;
let stopped = true;
let ws: WebSocket | null = null;
let beat: ReturnType<typeof setTimeout> | null = null;
let retry: ReturnType<typeof setTimeout> | null = null;
let acked = true;
let seq: number | null = null;
let sessionId = '';
let resumeUrl = '';
let botName = '';
let botId = '';
let error = '';
let fails = 0;
let usedIntents = 0;
/** Counts stops: a connect started before the last stop opens nothing. */
let gen = 0;
/** Asks already sent: key → the message that carries their buttons, and the channel it is in. */
const sent = new Map<string, { tid: string; itemId: string; kind: IslandAsk['kind']; msg: string; text: string; channel: string }>();
/**
 * Kip's thread → what was asked him and the channel that asked, oldest first. `again`: its turn said nothing and is
 * asked once more (the empty-reply retry), so the next turn end answers it.
 */
const kipWaiting = new Map<string, Waiting[]>();
type Waiting = { channel: string; text: string; user: string; guild: boolean; again?: boolean; /** It waits behind a turn that failed or was stopped, and they know. */ told?: boolean };
/** "Kip Warden is typing" until his answer goes out (Discord shows it ten seconds a time), a quarter of an hour at most. */
function typing(tid: string, w: Waiting): void {
  const until = Date.now() + STALE_MS;
  const go = (): void => {
    if (!running || Date.now() > until || w.told || !kipWaiting.get(tid)?.includes(w)) return;
    void rest('POST', `/channels/${w.channel}/typing`).catch(() => undefined);
    setTimeout(go, 8000).unref?.();
  };
  go();
}
/** Kip's own words, in as many messages as they need. */
async function kipSays(text: string, channel?: string): Promise<void> {
  for (const p of pieces(text, MAX_TEXT)) await say(p, undefined, channel);
}
/** The person's bot takes Kip's name and picture. Null, or what Discord would not take. */
export async function beKip(): Promise<string | null> {
  let avatar: string | undefined;
  try {
    avatar = `data:image/png;base64,${fs.readFileSync(path.join(app.getAppPath(), 'dist', 'kip.png')).toString('base64')}`;
  } catch {
    /* no picture in this build: the name alone */
  }
  const named = (u: { username?: string } | null): null => {
    if (u?.username) botName = String(u.username).slice(0, 60);
    deps.changed();
    return null;
  };
  try {
    return named(await rest('PATCH', '/users/@me', { username: KIP_NAME, ...(avatar ? { avatar } : {}) }));
  } catch (e) {
    const why = (e as Error).message;
    // A bot's name can be refused (too many share it, or it was changed twice this hour) while the picture is fine.
    const pic = avatar ? await rest('PATCH', '/users/@me', { avatar }).then(() => true, () => false) : false;
    return `Discord did not take the name: ${why}${pic ? ' His picture is set.' : ''}`;
  }
}

/** Accounts told they are not on the list, and when: one answer an hour each. */
const away = new Map<string, number>();
let awayNote = '';

/** The usernames in what the person typed: lowercase, no @, no doubles, ten at most. */
export function cleanNames(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[\s,;]+/) : [];
  const out: string[] = [];
  for (const v of list) {
    const n = String(v ?? '').trim().replace(/^@/, '').toLowerCase();
    if (NAME.test(n) && !out.includes(n)) out.push(n);
    if (out.length >= MAX_NAMES) break;
  }
  return out;
}
const names = (): string[] => cleanNames(store.settings().discordNames);
const pins = (): Record<string, string> => {
  try {
    const j = JSON.parse(secrets.get(PINS) || '{}') as unknown;
    return j && typeof j === 'object' && !Array.isArray(j) ? (j as Record<string, string>) : {};
  } catch {
    return {};
  }
};
const setPins = (p: Record<string, string>): void => secrets.set(PINS, Object.keys(p).length ? JSON.stringify(p) : null);
const servers = (): boolean => !!store.settings().discordServers;
const home = (): string | undefined => secrets.get(CHANNEL);
function setHome(channel: string | null, guild = false, user = ''): void {
  secrets.set(CHANNEL, channel);
  secrets.set(HOME_GUILD, channel && guild ? '1' : null);
  // Who chose it, a server channel too: home goes when that person leaves the list.
  secrets.set(HOME_USER, channel && user ? user : null);
  // Asks sent to the old place are sent again to the new one at the next push.
  sent.clear();
}

let homing = false;
let homingFailed = 0;
/** No home (servers went off, or its owner left the list): open a direct message with the first person on the list who has written. */
function findHome(): void {
  // After a refusal (that person takes no direct messages from the bot) it waits a minute before asking again.
  if (home() || !running || homing || Date.now() - homingFailed < 60_000) return;
  const p = pins();
  const id = names().map((n) => p[n]).find(Boolean);
  if (!id) return;
  homing = true;
  void rest('POST', '/users/@me/channels', { recipient_id: id })
    .then((c: { id?: string }) => {
      if (!c?.id || home()) return;
      setHome(String(c.id), false, id);
      deps.changed();
    })
    .catch(() => void (homingFailed = Date.now()))
    .finally(() => void (homing = false));
}

/**
 * May this account use the bot? An account already tied to a name on the list, or one whose username is on the list
 * and tied to nobody yet: it is tied now. A name tied to another account gets no answer, whoever holds it today.
 */
function allowed(u: any): boolean {
  const id = String(u?.id ?? '');
  if (!id || u?.bot || id === botId) return false;
  const list = names();
  const p = pins();
  const name = String(u?.username ?? '').toLowerCase();
  // Only the new kind of username is unique. An old one with a #1234 after it is not, and is never matched by name.
  const unique = NAME.test(name) && ['0', 'undefined', 'null'].includes(String(u?.discriminator));
  if (secrets.get(USER) === id) {
    if (unique && !p[name]) {
      p[name] = id;
      setPins(p);
      secrets.set(USER, null);
      if (home() && !secrets.get(HOME_GUILD) && !secrets.get(HOME_USER)) secrets.set(HOME_USER, id);
      if (!list.includes(name)) deps.saveNames([...list, name].slice(0, MAX_NAMES));
      deps.changed();
    }
    return true;
  }
  if (list.some((n) => p[n] === id)) return true;
  if (!unique || !list.includes(name) || p[name]) return false;
  p[name] = id;
  setPins(p);
  deps.changed();
  return true;
}

export function init(d: Deps): void {
  deps = d;
  sync();
}

export function state(): NonNullable<import('../shared/types').PhoneState['discord']> {
  const p = pins();
  const people = names().map((name) => ({ name, linked: !!p[name] }));
  // A link from before names existed shows without a name until that account writes again.
  if (secrets.get(USER)) people.push({ name: '', linked: true });
  return {
    on: !!store.settings().discordBot,
    hasToken: !!secrets.get(TOKEN),
    linked: people.some((x) => x.linked),
    people,
    servers: servers(),
    home: home() ? (secrets.get(HOME_GUILD) ? 'server' : 'dm') : undefined,
    bot: botName || undefined,
    error: error || undefined,
    note: awayNote || undefined,
  };
}

export function setToken(v: string | null): void {
  secrets.set(TOKEN, v?.trim() || null);
  // Another bot has other direct-message channels: home is found again. The people stay (an account is the same for every bot).
  setHome(null);
  kipWaiting.clear();
  botName = '';
  error = '';
  stop();
  sync();
  deps.changed();
}

/** The list of people, from the window. A name taken off loses its account, and home when that person chose it. */
export function setNames(raw: unknown): string[] {
  const list = cleanNames(raw);
  const p = pins();
  let dropped = false;
  for (const n of Object.keys(p)) if (!list.includes(n)) dropped = delete p[n];
  setPins(p);
  // A server channel made home before its chooser was kept: it goes when anyone leaves the list.
  if (dropped && secrets.get(HOME_GUILD) && !secrets.get(HOME_USER)) setHome(null);
  // A link from before names existed is on the window's list as an empty name: it stays while that is sent back.
  if (secrets.get(USER) && !(Array.isArray(raw) && raw.includes(''))) {
    secrets.set(USER, null);
    if (!secrets.get(HOME_USER) && !secrets.get(HOME_GUILD)) setHome(null);
  }
  const owner = secrets.get(HOME_USER);
  if (owner && owner !== secrets.get(USER) && !Object.values(p).includes(owner)) setHome(null);
  if (!list.length && !secrets.get(USER)) setHome(null);
  awayNote = '';
  deps.saveNames(list);
  deps.changed();
  return list;
}

export function unlink(): void {
  setNames([]);
}

export function shutdown(): void {
  stop();
}

function stop(): void {
  gen++;
  stopped = true;
  running = false;
  if (beat) clearTimeout(beat);
  if (retry) clearTimeout(retry);
  beat = retry = null;
  try {
    ws?.close(1000);
  } catch {
    /* already closed */
  }
  ws = null;
  sessionId = '';
  resumeUrl = '';
  seq = null;
}

export function sync(): void {
  const on = !!store.settings().discordBot && !!secrets.get(TOKEN);
  if (!on) return stop();
  // Servers turned off: nothing more goes to a server channel.
  if (!servers() && secrets.get(HOME_GUILD)) setHome(null);
  // What the bot listens to is said when it connects, so a change there means connecting again.
  const want = DIRECT_MESSAGES | (servers() ? GUILD_MESSAGES : 0);
  if (running && want !== usedIntents) stop();
  if (running) return void findHome();
  usedIntents = want;
  running = true;
  stopped = false;
  fails = 0;
  void connect(false);
}

async function rest(method: string, path: string, body?: unknown): Promise<any> {
  const t = secrets.get(TOKEN);
  if (!t) throw new Error('No bot token.');
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(`${API()}${path}`, {
      method,
      headers: { authorization: `Bot ${t}`, 'user-agent': `DiscordBot (https://krypt.cc, ${app.getVersion()})`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    if (r.status === 429 && attempt < 2) {
      // Discord says how long to wait: wait that long, a few seconds at most, and try once more.
      const j = (await r.json().catch(() => ({}))) as { retry_after?: number };
      await new Promise((res) => setTimeout(res, Math.min(5000, Math.max(250, (Number(j.retry_after) || 1) * 1000))));
      continue;
    }
    if (r.status === 204) return null;
    const j = (await r.json().catch(() => ({}))) as { message?: string };
    if (!r.ok) throw Object.assign(new Error(j.message || `Discord said ${r.status}.`), { status: r.status });
    return j;
  }
}

const say = (text: string, components?: unknown[], channel = home()): Promise<{ id: string }> => {
  if (!channel) return Promise.reject(new Error('Nowhere to send it yet.'));
  return rest('POST', `/channels/${channel}/messages`, { content: text.slice(0, MAX_TEXT), allowed_mentions: { parse: [] }, ...(components ? { components } : {}) });
};

function setError(msg: string): void {
  if (error === msg) return;
  error = msg;
  deps.changed();
}

function again(resume: boolean): void {
  if (stopped) return;
  if (retry) clearTimeout(retry);
  // Slower each time it fails in a row, a minute at most.
  const wait = Math.min(60_000, 1500 * 2 ** Math.min(fails, 6)) * (0.75 + Math.random() / 2);
  fails++;
  retry = setTimeout(() => void connect(resume), wait);
  retry.unref?.();
}

async function connect(resume: boolean): Promise<void> {
  if (stopped) return;
  const mine = gen;
  let url = resume && resumeUrl ? resumeUrl : '';
  if (!url) {
    try {
      url = String(((await rest('GET', '/gateway/bot')) as { url?: string }).url ?? '');
      if (!url) throw new Error('Discord gave no gateway address.');
    } catch (e) {
      // Stopped (or stopped and started again) while it asked: that run is over, and a newer one is not this one's to end.
      if (stopped || mine !== gen) return;
      // A token Discord does not know will not start working: stop, and say so.
      if ((e as { status?: number }).status === 401) {
        running = false;
        stopped = true;
        return setError('Discord refused the bot token. Paste a new one.');
      }
      setError(`Discord: ${(e as Error).message}`);
      return again(false);
    }
  }
  // Loaded on first use: most people run no bot.
  const Socket = (await import('ws')).default;
  if (stopped || mine !== gen) return;
  const sock = new Socket(`${url.replace(/\/+$/, '')}/?v=10&encoding=json`);
  ws = sock;
  acked = true;
  const send = (op: number, d: unknown): void => {
    if (sock.readyState === Socket.OPEN) sock.send(JSON.stringify({ op, d }));
  };
  const heartbeat = (ms: number): void => {
    if (ws !== sock) return;
    // No answer to the last beat: the line is dead. Close it and pick the session up again.
    if (!acked) return void sock.close(4000);
    acked = false;
    send(1, seq);
    beat = setTimeout(() => heartbeat(ms), ms);
    beat.unref?.();
  };
  sock.on('message', (raw) => {
    let m: { op: number; d?: any; s?: number | null; t?: string | null };
    try {
      m = JSON.parse(String(raw));
    } catch {
      return;
    }
    if (typeof m.s === 'number') seq = m.s;
    if (m.op === 10) {
      // A socket that is no longer the bot's own neither identifies nor touches the heartbeat.
      if (ws !== sock) return void sock.close(1000);
      const ms = Math.max(1000, Number(m.d?.heartbeat_interval) || 41_250);
      if (beat) clearTimeout(beat);
      beat = setTimeout(() => heartbeat(ms), ms * Math.random());
      beat.unref?.();
      const token = secrets.get(TOKEN);
      if (resume && sessionId) send(6, { token, session_id: sessionId, seq });
      else send(2, { token, intents: usedIntents, properties: { os: process.platform, browser: 'krypt-agent', device: 'krypt-agent' } });
    } else if (m.op === 11) acked = true;
    else if (m.op === 1) send(1, seq);
    else if (m.op === 7) sock.close(4000);
    else if (m.op === 9) {
      // The session can't be picked up again: start a new one after the short wait Discord asks for.
      if (!m.d) {
        sessionId = '';
        resumeUrl = '';
        seq = null;
      }
      sock.close(4000);
    } else if (m.op === 0) {
      if (m.t === 'READY') {
        sessionId = String(m.d?.session_id ?? '');
        resumeUrl = String(m.d?.resume_gateway_url ?? '');
        botId = String(m.d?.user?.id ?? '');
        botName = m.d?.user?.username ? String(m.d.user.username).slice(0, 60) : '';
        fails = 0;
        error = '';
        findHome();
        deps.changed();
      } else if (m.t === 'RESUMED') {
        fails = 0;
        setError('');
      } else if (m.t === 'MESSAGE_CREATE') void onMessage(m.d).catch((e) => deps.log('warn', `discord: ${(e as Error).message}`));
      else if (m.t === 'INTERACTION_CREATE') void onInteraction(m.d).catch((e) => deps.log('warn', `discord: ${(e as Error).message}`));
    }
  });
  sock.on('error', (e) => deps.log('warn', `discord socket: ${e.message}`));
  sock.on('close', (code) => {
    if (ws !== sock) return;
    ws = null;
    if (beat) clearTimeout(beat);
    beat = null;
    if (stopped) return;
    if (FATAL.has(code)) {
      running = false;
      stopped = true;
      return setError(code === 4004 ? 'Discord refused the bot token. Paste a new one.' : `Discord closed the connection for good (code ${code}). Check the bot's settings in the Developer Portal.`);
    }
    // 1000 and 1001 end the session; anything else can be picked up where it stopped.
    const canResume = !!sessionId && code !== 1000 && code !== 1001;
    if (!canResume) {
      sessionId = '';
      resumeUrl = '';
      seq = null;
    }
    // The second miss in a row is worth a line in Settings; one blip is not.
    if (fails >= 2) setError('Discord is not reachable. Trying again.');
    again(canResume);
  });
}

async function onMessage(d: any): Promise<void> {
  const author = d?.author;
  const channel = String(d?.channel_id ?? '');
  const guild = !!d?.guild_id;
  if (!channel || !author?.id || author.bot || String(author.id) === botId) return;
  let text = String(d?.content ?? '').trim();
  if (guild) {
    // In a server: only with the setting on, and only a message that mentions the bot (Discord sends it the words of no other).
    if (!servers() || !botId || !Array.isArray(d?.mentions) || !d.mentions.some((m: any) => String(m?.id) === botId)) return;
  }
  if (botId) text = text.split(`<@${botId}>`).join(' ').split(`<@!${botId}>`).join(' ').trim();
  const at = Date.parse(String(d?.timestamp ?? ''));
  const stale = Number.isFinite(at) && Date.now() - at > STALE_MS;
  const to = (t: string): Promise<unknown> =>
    rest('POST', `/channels/${channel}/messages`, { content: t.slice(0, MAX_TEXT), allowed_mentions: { parse: [] }, ...(guild && d?.id ? { message_reference: { message_id: String(d.id), fail_if_not_exists: false } } : {}) });
  if (!allowed(author)) {
    // Someone else found the bot. In a server: nothing. In a direct message: one line an hour, so the owner who has
    // not typed their name yet learns what to type.
    if (guild || stale) return;
    const id = String(author.id);
    if (Date.now() - (away.get(id) ?? 0) < 3_600_000) return;
    if (away.size > 200) away.clear();
    away.set(id, Date.now());
    const name = String(author.username ?? '').toLowerCase();
    // A name that is on the list but tied to another account is told nothing about names.
    const known = NAME.test(name) && !names().includes(name);
    awayNote = known ? `${name} wrote to the bot and is not on the list. Add the name above if it is yours.` : NAME.test(name) ? `Another account now called ${name} wrote to the bot and was turned away: the name is tied to the account that used it first.` : 'Someone wrote to the bot and is not on the list.';
    deps.changed();
    await to(`This bot answers only the people named in Kip Agent: Settings, Phone and bots.${known ? ` Your Discord username is \`${name}\`.` : ''}`);
    return;
  }
  if (stale) return void (await to('That message arrived while Kip Agent was closed, so I left it. Send it again if you still want it.'));
  // Home is the first direct message from someone on the list. Someone who has only written in a server gets a direct message opened for it.
  if (!home()) {
    if (!guild) setHome(channel, false, String(author.id));
    else
      await rest('POST', '/users/@me/channels', { recipient_id: String(author.id) })
        .then((c: { id?: string }) => c?.id && !home() && setHome(String(c.id), false, String(author.id)))
        .catch(() => undefined);
    deps.changed();
  }
  // The words that came with a file still go to Kip.
  if ((Array.isArray(d?.attachments) && d.attachments.length) || (Array.isArray(d?.sticker_items) && d.sticker_items.length)) await to(TEXT_ONLY).catch(() => undefined);
  if (!text) return;
  if (/^[!/]?status$/i.test(text)) {
    for (const p of pieces(statusText(), MAX_TEXT)) await to(p);
    return;
  }
  if (/^[!/]?(help|start)$/i.test(text)) return void (await to(KIP_HELLO));
  if (/^[!/]?here$/i.test(text)) {
    setHome(channel, guild, String(author.id));
    deps.changed();
    return void (await to(guild ? 'Approvals and notices come to this channel now. Everyone who can read it sees them. Write `here` to me in a direct message to move them back.' : 'Approvals and notices come here now.'));
  }
  const w: Waiting = { channel, text, user: String(author.id), guild };
  let tid = '';
  try {
    // Waiting before the message goes: when Kip can't start, his turn has ended by the time askKip returns.
    await deps.askKip(text, (id) => {
      tid = id;
      kipWaiting.set(id, [...(kipWaiting.get(id) ?? []), w].slice(-20));
      typing(id, w);
    });
  } catch (e) {
    deps.log('warn', `discord: ${(e as Error).message}`);
    const q = kipWaiting.get(tid);
    // Not there any more: the turn's end already said so.
    if (tid && !q?.includes(w)) return;
    if (q) kipWaiting.set(tid, q.filter((x) => x !== w));
    await to(KIP_FAILED);
  }
}

async function onInteraction(d: any): Promise<void> {
  if (d?.type !== 3) return;
  const answer = (type: number, data: Record<string, unknown>): Promise<unknown> => rest('POST', `/interactions/${String(d.id)}/${String(d.token)}/callback`, { type, data });
  const quiet = (text: string): Promise<unknown> => answer(4, { content: text, flags: 64 });
  // In a direct message the person is `user`; in a server the click carries `member`.
  const guild = !!d?.guild_id;
  const who = guild ? d?.member?.user : d?.user;
  const channel = String(d?.channel_id ?? d?.channel?.id ?? '');
  if ((guild && !servers()) || !allowed(who)) return void (await quiet('This bot answers only the people it is set up for.').catch(() => undefined));
  const [, key, choice] = /^d\|([\w-]+)\|([yn])$/.exec(String(d?.data?.custom_id ?? '')) ?? [];
  const s = key ? sent.get(key) : undefined;
  // The button must sit on the very message this ask was sent as, in the channel it was sent to.
  if (!s || !s.msg || String(d?.message?.id ?? '') !== s.msg || channel !== s.channel) return void (await quiet('Already answered.').catch(() => undefined));
  const yes = choice === 'y';
  sent.delete(key);
  let note: string;
  try {
    deps.decide(s.tid, s.itemId, s.kind === 'checkpoint' ? { kind: 'checkpoint', go: yes } : { kind: 'approval', allow: yes }, 'discord');
    note = s.kind === 'checkpoint' ? (yes ? 'Going on.' : 'Stopped.') : yes ? 'Allowed.' : 'Denied.';
  } catch {
    note = 'That did not go through. Answer in Kip Agent.';
  }
  // The message keeps its words and loses its buttons.
  await answer(7, { content: `${s.text}\n\n${note}`.slice(0, MAX_TEXT), components: [] });
}

function statusText(): string {
  const v = deps.view();
  const lines: string[] = [];
  if (v.asks.length) lines.push(`Waiting on you:\n${v.asks.map((a) => `- ${a.thread}: ${askLine(a)}`).join('\n')}`);
  const working = v.threads.filter((t) => t.status === 'working');
  lines.push(working.length ? `Working:\n${working.map((t) => `- ${t.title} (${t.project}): ${t.line}`).join('\n')}` : 'Nothing is working.');
  const open = v.tasks.filter((t) => t.status !== 'done');
  if (open.length) lines.push(`Kip's list:\n${open.map((t) => `- [${t.status === 'needs' ? 'needs you' : 'handling'}] ${t.title}`).join('\n')}`);
  return lines.join('\n\n');
}

const newKey = (): string => crypto.randomBytes(9).toString('base64url');
const live = (): boolean => running && !!home();

/** The asks changed: send new ones, close answered ones. Called by main on every push, with cleaned text. */
export function onAsks(asks: IslandAsk[]): void {
  findHome();
  if (!live()) return;
  const channel = home()!;
  const open = new Set(asks.map((a) => `${a.tid}:${a.itemId}`));
  for (const [k, s] of sent) {
    if (open.has(`${s.tid}:${s.itemId}`)) continue;
    sent.delete(k);
    if (s.msg) void rest('PATCH', `/channels/${s.channel}/messages/${s.msg}`, { content: `${s.text}\n\nAnswered.`.slice(0, MAX_TEXT), components: [] }).catch(() => undefined);
  }
  for (const a of asks) {
    if ([...sent.values()].some((s) => s.tid === a.tid && s.itemId === a.itemId)) continue;
    const key = newKey();
    const text = askMessage(a, MAX_TEXT - 40, true);
    const pair = a.kind === 'approval' ? ['Allow', 'Deny'] : a.kind === 'checkpoint' ? ['Keep going', 'Stop here'] : null;
    const components = pair
      ? [{ type: 1, components: [{ type: 2, style: 3, label: pair[0], custom_id: `d|${key}|y` }, { type: 2, style: 4, label: pair[1], custom_id: `d|${key}|n` }] }]
      : undefined;
    // Hold the place so a second push doesn't send it twice.
    sent.set(key, { tid: a.tid, itemId: a.itemId, kind: a.kind, msg: '', text, channel });
    void say(components ? text : `${text}\n\nAnswer in Kip Agent.`, components, channel)
      .then((m) => {
        const s = sent.get(key);
        if (s) s.msg = String(m?.id ?? '');
      })
      .catch((e) => {
        sent.delete(key);
        deps.log('warn', `discord send: ${(e as Error).message}`);
      });
  }
}

/** A workflow's message to the person: the home channel, when the bot runs. The caller has cleaned the text. */
export async function tell(text: string): Promise<boolean> {
  if (!running) return false;
  findHome();
  if (!home()) return false;
  await say(text.slice(0, 1900));
  return true;
}

/** The messages the turn that just ended answered, newest first: every one since the turn before it ended (a steer joins the running turn). */
function askedThisTurn(tid: string): string[] {
  const items = store.items(tid);
  const out: string[] = [];
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.kind === 'user') out.push(it.text.trim());
    else if (it.kind === 'result' && out.length) break;
  }
  return out;
}

/** Where the message Kip's turn is answering now came from: a job he starts in it reports back there. */
export function asking(tid: string): JobFrom['discord'] {
  const asked = askedThisTurn(tid);
  const w = running ? kipWaiting.get(tid)?.find((x) => asked.includes(x.text)) : undefined;
  return w && { channel: w.channel, user: w.user, ...(w.guild ? { guild: true } : {}) };
}
/** A job can end hours later: its result goes there only while that person is on the list, and to a server only while servers are on. */
const stillOpen = (f: NonNullable<JobFrom['discord']>): boolean => (!f.guild || servers()) && (secrets.get(USER) === f.user || names().some((n) => pins()[n] === f.user));
/** A finished job whose turn said nothing and is asked once more. */
let jobAgain: string | undefined;

/** A thread ended a turn. Kip's answers to Discord (and his briefs) go back; other threads only if asked for. */
export function onTurn(tid: string, ok: boolean, title: string, reply: string | undefined, isKip: boolean, fromAutomation: boolean): void {
  if (!running) return;
  findHome();
  if (isKip && fromAutomation) {
    // A brief nobody asked for goes home.
    const text = reply?.trim();
    if (!text || /^Nothing needs you\.?$/i.test(text)) return;
    void kipSays(text).catch(() => undefined);
    return;
  }
  const q = isKip ? kipWaiting.get(tid) : undefined;
  const asked = isKip ? askedThisTurn(tid) : [];
  // The queue pauses after a turn that failed or was stopped, and stays paused: whoever waits in it hears that once, not silence.
  if (q && (!ok || store.thread(tid)?.queuePaused))
    for (const w of q)
      if (!w.told && !asked.includes(w.text) && store.thread(tid)?.queue?.some((m) => m.text === w.text.trim())) {
        w.told = true;
        void kipSays(KIP_WAITS, w.channel).catch(() => undefined);
      }
  if (isKip && !q?.some((w) => asked.includes(w.text))) {
    // A job asked for here is over: Kip promised to say what came of it, and nobody asked again.
    const job = jobOf(asked) ?? jobAgain;
    jobAgain = undefined;
    const from = job ? kipwork.findJob(job)?.from?.discord : undefined;
    if (from) {
      const text = reply?.trim();
      if (!text && ok && guard.willRetry(tid)) return void (jobAgain = job);
      if (stillOpen(from)) void kipSays(text || KIP_FAILED, from.channel).catch(() => undefined);
      return;
    }
  }
  if (q) {
    // An answer goes back only to the channel whose message this turn answered. A turn that answered the window, the
    // island or another channel (Kip was busy, so the ask waited in his queue) sends nothing here.
    let at = -1;
    for (const a of asked) {
      // Sent again after KIP_WAITS: the new one was answered, the old one still waits.
      at = q.findIndex((w) => w.text === a && !w.told);
      if (at < 0) at = q.findIndex((w) => w.text === a);
      if (at >= 0) break;
    }
    if (at < 0) at = q.findIndex((w) => w.again);
    for (const w of q) w.again = false;
    if (at < 0) return;
    const text = reply?.trim();
    // Said nothing and will be asked once more: the retried turn's answer goes out instead.
    if (!text && ok && guard.willRetry(tid)) return void (q[at].again = true);
    const [w] = q.splice(at, 1);
    if (!q.length) kipWaiting.delete(tid);
    if (text || !ok) void kipSays(text || KIP_FAILED, w.channel).catch(() => undefined);
    return;
  }
  if (!isKip && store.settings().discordDone) void say(`${ok ? 'Done' : 'Failed'}: ${title}${reply ? `\n${reply.slice(0, 400)}` : ''}`).catch(() => undefined);
}
