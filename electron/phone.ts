import crypto from 'node:crypto';
import http from 'node:http';
import { unmark } from '../shared/unmark';
import os from 'node:os';
import QRCode from 'qrcode';
import type { Decision, IslandAsk, IslandThread, PhoneState, PhoneThread, Task } from '../shared/types';
import { homeFirst } from '../shared/addresses';
import { askLine } from '../shared/plain';
import { askMessage, jobOf, KIP_FAILED, KIP_HELLO, KIP_NAME, KIP_ROLE, KIP_WAITS, pieces, TEXT_ONLY } from '../shared/kipsay';
import * as guard from './guard';
import * as kipwork from './kipwork';
import * as secrets from './secrets';
import * as store from './store';
import { PAGE } from './phonePage';
import { testEnv } from './testenv';

// Approving from a phone, two ways:
// - a page on this network (off until turned on): threads, what waits on
//   you, Kip's tasks, and a box to ask Kip. The address carries a secret in
//   its #fragment, which never reaches a server log; every API call sends it.
// - the user's own Telegram bot: approvals arrive as messages with buttons,
//   and anything typed to the bot goes to Kip.

export interface Deps {
  view(): { asks: IslandAsk[]; threads: IslandThread[]; tasks: Task[]; kip: { tid?: string; running: boolean; reply?: string; asked?: string } };
  decide(tid: string, itemId: string, d: Decision, by: string): void;
  /** `before` hears Kip's thread before the message goes: a start that fails ends its turn before this returns. */
  askKip(text: string, before?: (tid: string) => void): Promise<string>;
  /** A thread's last messages, or nothing. */
  thread(tid: string): PhoneThread | null;
  /** A message from the phone to a thread. Returns why not, or nothing. */
  tell(tid: string, text: string): Promise<string | null>;
  stop(tid: string): string | null;
  changed(): void;
  log(level: 'info' | 'warn' | 'error', msg: string): void;
}
let deps: Deps;

export function init(d: Deps): void {
  deps = d;
  sync();
}

export function shutdown(): void {
  server?.close();
  server = null;
  stopBot();
}

/** What the window shows in Settings. */
export async function state(): Promise<PhoneState> {
  const s = store.settings();
  const urls = server && listening ? addresses().map((ip) => `http://${ip}:${listening}/#t=${token()}`) : [];
  let qr: string | undefined;
  if (urls[0]) qr = await QRCode.toDataURL(urls[0], { margin: 1, width: 220, color: { dark: '#0a0812', light: '#ffffff' } }).catch(() => undefined);
  return {
    lan: { on: s.phone, listening: !!listening, urls, qr, error: lanError || undefined },
    telegram: { on: s.telegram, hasToken: !!secrets.get(TG_TOKEN), linked: !!secrets.get(TG_CHAT), bot: botName || undefined, code: secrets.get(TG_CHAT) ? undefined : pairCode, error: tgError || pairNote || undefined, refused: tgRefused || undefined },
  };
}

export function sync(): void {
  syncLan();
  syncBot();
}

// ── The page on this network ──────────────────────────────────────────────
const TOKEN = 'phone:token';
const token = (): string => {
  let t = secrets.get(TOKEN);
  if (!t) {
    t = crypto.randomBytes(24).toString('base64url');
    secrets.set(TOKEN, t);
  }
  return t;
};
/** A new secret: the old address stops working. */
export function newLink(): void {
  secrets.set(TOKEN, crypto.randomBytes(24).toString('base64url'));
  deps.changed();
}

/** This machine's addresses on the local network, home networks first. */
function addresses(): string[] {
  const out: Array<{ name: string; ip: string }> = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal) out.push({ name, ip: a.address });
  }
  return homeFirst(out);
}

let server: http.Server | null = null;
let listening = 0;
let lanError = '';
const strikes = new Map<string, { n: number; at: number }>();

function syncLan(): void {
  const s = store.settings();
  if (server && (!s.phone || listening !== s.phonePort)) {
    server.close();
    server = null;
    listening = 0;
  }
  if (!s.phone || server) return;
  lanError = '';
  const srv = http.createServer((req, res) =>
    void handle(req, res).catch((e) => {
      deps.log('warn', `phone: ${(e as Error).message}`);
      if (!res.headersSent) res.writeHead(500, HEADERS);
      res.end();
    }),
  );
  srv.once('error', (e) => {
    lanError = `Could not listen on port ${s.phonePort}: ${(e as Error).message}`;
    deps.log('warn', lanError);
    server = null;
    listening = 0;
    deps.changed();
  });
  srv.listen(s.phonePort, '0.0.0.0', () => {
    listening = s.phonePort;
    deps.changed();
  });
  server = srv;
}

const HEADERS = {
  'Cache-Control': 'no-store',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'",
};

function authed(req: http.IncomingMessage): boolean {
  // Byte lengths, not string lengths: timingSafeEqual throws on a mismatch, and "é" is one character but two bytes.
  const given = Buffer.from(/^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1] ?? '');
  const want = Buffer.from(token());
  try {
    return given.length === want.length && crypto.timingSafeEqual(given, want);
  } catch {
    return false;
  }
}

async function body(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  let raw = '';
  // Decoded as one stream: a character split across two chunks stays whole.
  req.setEncoding('utf8');
  for await (const c of req) {
    raw += c;
    if (raw.length > 16_384) throw new Error('Too big.');
  }
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
}

async function handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const send = (code: number, type: string, data: string): void => {
    res.writeHead(code, { ...HEADERS, 'Content-Type': type });
    res.end(data);
  };
  const json = (code: number, v: unknown): void => send(code, 'application/json', JSON.stringify(v));
  // Only a request to this machine by address: a web page on some other name can't reach in (DNS rebinding).
  const host = (req.headers.host ?? '').replace(/:\d+$/, '');
  if (!/^(\d{1,3}(\.\d{1,3}){3}|localhost|\[[0-9a-f:]+\])$/i.test(host)) return send(421, 'text/plain', 'Use the address shown in Kip Agent.');
  const ip = req.socket.remoteAddress ?? '?';
  const url = new URL(req.url ?? '/', 'http://x');
  if (req.method === 'GET' && url.pathname === '/') return send(200, 'text/html; charset=utf-8', PAGE);
  if (!url.pathname.startsWith('/api/')) return send(404, 'text/plain', 'Not found.');
  const st = strikes.get(ip);
  if (st && st.n >= 20 && Date.now() - st.at < 10 * 60_000) return json(429, { error: 'Too many wrong tries. Wait ten minutes.' });
  if (!authed(req)) {
    strikes.set(ip, { n: (st && Date.now() - st.at < 10 * 60_000 ? st.n : 0) + 1, at: Date.now() });
    return json(401, { error: 'This link is old or wrong. Scan the code in Kip Agent again.' });
  }
  strikes.delete(ip);
  try {
    // What the phone may do with threads (Settings, Phone): a line each, read them, or read, message and stop them.
    const reach = store.settings().phoneThreads ?? 'full';
    if (req.method === 'GET' && url.pathname === '/api/state') return json(200, { ...deps.view(), reach });
    if (req.method === 'GET' && url.pathname === '/api/thread') {
      if (reach === 'off') return json(403, { error: 'Reading threads from the phone is off in Kip Agent.' });
      const t = deps.thread(String(url.searchParams.get('tid') ?? ''));
      return t ? json(200, t) : json(404, { error: 'That thread is gone.' });
    }
    if (req.method === 'POST' && (url.pathname === '/api/send' || url.pathname === '/api/stop')) {
      if (reach !== 'full') return json(403, { error: 'Messaging threads from the phone is off in Kip Agent.' });
      const b = await body(req);
      const tid = String(b.tid ?? '');
      if (url.pathname === '/api/stop') {
        const no = deps.stop(tid);
        return no ? json(409, { error: no }) : json(200, { ok: true });
      }
      const text = String(b.text ?? '').trim().slice(0, 4000);
      if (!text) return json(400, { error: 'Say something.' });
      const no = await deps.tell(tid, text);
      return no ? json(409, { error: no }) : json(200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/decide') {
      const b = await body(req);
      const tid = String(b.tid ?? '');
      const itemId = String(b.itemId ?? '');
      // Only what the page was shown: something waiting on the person right now.
      const ask = deps.view().asks.find((x) => x.tid === tid && x.itemId === itemId);
      if (!ask) return json(409, { error: 'Already answered.' });
      if (ask.kind !== 'approval' && ask.kind !== 'checkpoint') return json(400, { error: 'Answer this one in Kip Agent.' });
      const d: Decision = ask.kind === 'checkpoint' ? { kind: 'checkpoint', go: !!b.go } : { kind: 'approval', allow: !!b.allow };
      deps.decide(tid, itemId, d, 'phone');
      return json(200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/kip') {
      const b = await body(req);
      const text = String(b.text ?? '').trim().slice(0, 4000);
      if (!text) return json(400, { error: 'Say something.' });
      await deps.askKip(text);
      return json(200, { ok: true });
    }
    return json(404, { error: 'Not found.' });
  } catch (e) {
    return json(400, { error: (e as Error).message });
  }
}

// ── Telegram ──────────────────────────────────────────────────────────────
const TG_TOKEN = 'telegram:token';
const TG_CHAT = 'telegram:chat';
/** The Telegram user who linked the chat (from.id). Pairings made before this was kept get it from their next message. */
const TG_USER = 'telegram:user';
const TG = (): string => (testEnv('KRYPT_TELEGRAM_URL') || 'https://api.telegram.org').replace(/\/+$/, '');

let botRunning = false;
let botStop: AbortController | null = null;
let botName = '';
let tgError = '';
/** Telegram does not know the token (or it is malformed): asking again cannot help, a new one can. */
let tgRefused = false;
const newCode = (): string => String(crypto.randomInt(100000, 1000000));
let pairCode = newCode();
/** Wrong codes sent to the bot since the code last changed. */
let pairMisses = 0;
const PAIR_TRIES = 5;
/** After that many, the bot takes no code at all for a while: guessing gets five tries per ten minutes, not one per message. */
const PAIR_LOCK_MS = 10 * 60_000;
let pairLockedUntil = 0;
/** Shown in Settings after the code changed because of wrong tries. */
let pairNote = '';
/** Asks already sent: key → the message that carries their buttons. */
const sent = new Map<string, { tid: string; itemId: string; kind: IslandAsk['kind']; chat: string; msg: number; text: string }>();
/** Kip conversations waiting on an answer to send back. */
/** Kip's thread → what Telegram asked him, oldest first. `again`: its turn said nothing and is asked once more (the empty-reply retry). */
/** `told`: it waits behind a turn that failed or was stopped, and the person knows. */
const kipWaiting = new Map<string, { text: string; again?: boolean; told?: boolean }[]>();

function forgetLink(): void {
  secrets.set(TG_CHAT, null);
  secrets.set(TG_USER, null);
  sent.clear();
  kipWaiting.clear();
  pairCode = newCode();
  pairMisses = 0;
  pairLockedUntil = 0;
  pairNote = '';
}

export function setBotToken(v: string | null): void {
  secrets.set(TG_TOKEN, v?.trim() || null);
  forgetLink();
  botName = '';
  tgError = '';
  tgRefused = false;
  stopBot();
  syncBot();
  deps.changed();
}
export function unlinkBot(): void {
  forgetLink();
  deps.changed();
}

async function tg(method: string, payload: Record<string, unknown>, signal?: AbortSignal): Promise<any> {
  const t = secrets.get(TG_TOKEN);
  if (!t) throw new Error('No bot token.');
  const r = await fetch(`${TG()}/bot${t}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload), signal: signal ?? AbortSignal.timeout(20_000) });
  const j = (await r.json().catch(() => ({}))) as { ok?: boolean; result?: unknown; description?: string };
  // The status only when Telegram itself said no: a proxy's own 404 page is not a refused token.
  if (!j.ok) throw Object.assign(new Error(j.description || `Telegram said ${r.status}.`), { status: j.ok === false ? r.status : 0 });
  return j.result;
}

function stopBot(): void {
  botStop?.abort();
  botStop = null;
  botRunning = false;
}

function syncBot(): void {
  const on = store.settings().telegram && !!secrets.get(TG_TOKEN);
  if (!on) return stopBot();
  if (botRunning) return;
  botRunning = true;
  const ctl = new AbortController();
  botStop = ctl;
  void runBot(ctl.signal);
}

async function runBot(signal: AbortSignal): Promise<void> {
  let offset = 0;
  // 401: not a token it knows; 404: not shaped like one. The bot stops; a new token or a change in Settings tries again.
  const refused = (e: unknown): boolean => {
    if (![401, 404].includes((e as { status?: number }).status ?? 0)) return false;
    stopBot();
    tgRefused = true;
    tgError = 'Telegram did not accept this token. Copy it again from @BotFather and paste it below.';
    deps.changed();
    return true;
  };
  try {
    const me = (await tg('getMe', {}, AbortSignal.any([signal, AbortSignal.timeout(20_000)]))) as { username?: string };
    botName = me.username ? `@${me.username}` : '';
    tgRefused = false;
    tgError = '';
    deps.changed();
  } catch (e) {
    if (signal.aborted || refused(e)) return;
    tgError = `Telegram: ${(e as Error).message}`;
    deps.changed();
  }
  while (!signal.aborted) {
    try {
      const updates = (await tg('getUpdates', { offset, timeout: 50, allowed_updates: ['message', 'callback_query'] }, AbortSignal.any([signal, AbortSignal.timeout(65_000)]))) as Array<Record<string, any>>;
      if (tgError) {
        tgRefused = false;
        tgError = '';
        deps.changed();
      }
      for (const u of updates) {
        offset = Math.max(offset, u.update_id + 1);
        await onUpdate(u).catch((e) => deps.log('warn', `telegram: ${(e as Error).message}`));
      }
    } catch (e) {
      // refused() stops the bot itself, so an older run that was stopped must not get there.
      if (signal.aborted || refused(e)) break;
      const msg = (e as Error).message;
      if (!/aborted|timeout/i.test(msg)) {
        tgError = `Telegram: ${msg}`;
        deps.changed();
      }
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}

const linkedChat = (): string | undefined => secrets.get(TG_CHAT);

type Waiting = { text: string; again?: boolean; told?: boolean };
/** "typing…" until Kip's answer goes out (Telegram shows it five seconds a time), a quarter of an hour at most. */
function typing(tid: string, chat: string, w: Waiting): void {
  const until = Date.now() + STALE_MS;
  const go = (): void => {
    if (!botRunning || chat !== linkedChat() || Date.now() > until || w.told || !kipWaiting.get(tid)?.includes(w)) return;
    void tg('sendChatAction', { chat_id: chat, action: 'typing' }).catch(() => undefined);
    setTimeout(go, 4500).unref?.();
  };
  go();
}
/** Kip's own words, in as many messages as they need. */
async function kipSays(chat: string, text: string): Promise<void> {
  // Sent as plain text, so a reply's Markdown would show as stars and backticks.
  for (const p of pieces(unmark(text), 4000)) await tg('sendMessage', { chat_id: chat, text: p });
}
/** The person's bot takes Kip's name, a line about him and his two commands. Its picture is set in BotFather. Null, or why not. */
export async function beKip(): Promise<string | null> {
  try {
    await tg('setMyName', { name: KIP_NAME });
    await tg('setMyShortDescription', { short_description: `${KIP_ROLE}, from Kip Agent.` });
    await tg('setMyCommands', { commands: [{ command: 'status', description: 'What is going on' }, { command: 'help', description: 'What Kip can do' }] });
    return null;
  } catch (e) {
    return `Telegram did not take it: ${(e as Error).message}`;
  }
}

/**
 * The person who linked the chat. A pairing from before the user was kept
 * takes the first sender it hears from in that chat.
 */
function isLinkedUser(from: unknown): boolean {
  const id = String((from as { id?: unknown } | undefined)?.id ?? '');
  if (!id) return false;
  const want = secrets.get(TG_USER);
  if (want) return id === want;
  secrets.set(TG_USER, id);
  return true;
}

/** Messages sent while the app was closed: work asked for long ago shouldn't start by surprise. */
const STALE_MS = 15 * 60_000;

/** Only the code itself, or /start with it (a t.me/bot?start= link). */
const pairAttempt = (text: string): string | null => /^(?:\/start(?:@\w+)?\s+)?(\d{6})$/.exec(text)?.[1] ?? null;

let lastAlbum = '';
async function onUpdate(u: Record<string, any>): Promise<void> {
  const sentAt = Number(u.message?.date ?? 0) * 1000;
  if (sentAt && Date.now() - sentAt > STALE_MS) {
    const chat = String(u.message.chat?.id ?? '');
    if (chat && chat === linkedChat() && isLinkedUser(u.message.from)) await tg('sendMessage', { chat_id: chat, text: 'That message arrived while Kip Agent was closed, so I left it. Send it again if you still want it.' }).catch(() => undefined);
    return;
  }
  if (u.message) {
    const chat = String(u.message.chat?.id ?? '');
    const m = u.message;
    const text = String(m.text ?? m.caption ?? '').trim();
    const media = !!(m.photo || m.document || m.voice || m.audio || m.video || m.video_note || m.sticker);
    if (!chat) return;
    if (!linkedChat()) {
      if (u.message.chat?.type !== 'private' || !u.message.from?.id) return; // groups and channels never link
      if (/^\/start(?:@\w+)?$/.test(text)) return void (await tg('sendMessage', { chat_id: chat, text: 'Send the six-digit code from Kip Agent: Settings, Phone.' }));
      if (Date.now() < pairLockedUntil) return;
      const code = pairAttempt(text);
      if (code && code.length === pairCode.length && crypto.timingSafeEqual(Buffer.from(code), Buffer.from(pairCode))) {
        secrets.set(TG_CHAT, chat);
        secrets.set(TG_USER, String(u.message.from.id));
        pairMisses = 0;
        pairNote = '';
        deps.changed();
        await tg('sendMessage', { chat_id: chat, text: KIP_HELLO });
        return;
      }
      if (++pairMisses >= PAIR_TRIES) {
        pairCode = newCode();
        pairMisses = 0;
        pairLockedUntil = Date.now() + PAIR_LOCK_MS;
        pairNote = 'Five wrong codes reached the bot, so the code changed and the bot takes none for ten minutes. Send the new one below after that.';
        deps.changed();
        await tg('sendMessage', { chat_id: chat, text: 'Too many wrong codes. Kip Agent shows a new one in Settings, Phone. Wait ten minutes before sending it.' });
        return;
      }
      await tg('sendMessage', { chat_id: chat, text: 'That is not the code. Send only the six digits from Kip Agent: Settings, Phone.' });
      return;
    }
    if (chat !== linkedChat() || !isLinkedUser(u.message.from)) return; // someone else found the bot: say nothing
    // The words under a picture still go to Kip.
    // An album is a message for each picture: said once.
    const album = String(m.media_group_id ?? '');
    if (media && !(album && album === lastAlbum)) await tg('sendMessage', { chat_id: chat, text: TEXT_ONLY }).catch(() => undefined);
    if (album) lastAlbum = album;
    if (!text) return;
    if (/^\/status\b/.test(text)) {
      for (const p of pieces(statusText(), 4000)) await tg('sendMessage', { chat_id: chat, text: p });
      return;
    }
    if (/^\/(start|help)\b/.test(text)) return void (await tg('sendMessage', { chat_id: chat, text: KIP_HELLO }));
    const w: Waiting = { text };
    let at = '';
    try {
      // Waiting before the message goes: when Kip can't start, his turn has ended by the time askKip returns.
      await deps.askKip(text, (tid) => {
        at = tid;
        kipWaiting.set(tid, [...(kipWaiting.get(tid) ?? []), w].slice(-20));
        typing(tid, chat, w);
      });
    } catch (e) {
      deps.log('warn', `telegram: ${(e as Error).message}`);
      const q = kipWaiting.get(at);
      // Not there any more: the turn's end already said so.
      if (at && !q?.includes(w)) return;
      if (q) kipWaiting.set(at, q.filter((x) => x !== w));
      await tg('sendMessage', { chat_id: chat, text: KIP_FAILED });
    }
    return;
  }
  if (u.callback_query) {
    const q = u.callback_query;
    // Telegram shows a spinner on the button until the query is answered: answer it whatever happens.
    let reply: string | undefined;
    try {
      const chat = String(q.message?.chat?.id ?? '');
      if (!linkedChat() || chat !== linkedChat() || !isLinkedUser(q.from)) return;
      const [, key, choice] = /^d\|([\w-]+)\|([yn])$/.exec(String(q.data ?? '')) ?? [];
      const s = key ? sent.get(key) : undefined;
      // The button must sit on the very message this ask was sent as.
      if (!s || s.chat !== chat || !s.msg || q.message?.message_id !== s.msg) {
        reply = 'Already answered.';
        return;
      }
      const yes = choice === 'y';
      deps.decide(s.tid, s.itemId, s.kind === 'checkpoint' ? { kind: 'checkpoint', go: yes } : { kind: 'approval', allow: yes }, 'telegram');
      reply = s.kind === 'checkpoint' ? (yes ? 'Going on.' : 'Stopped.') : yes ? 'Allowed.' : 'Denied.';
    } catch (e) {
      reply = 'That did not go through. Answer in Kip Agent.';
      throw e;
    } finally {
      await tg('answerCallbackQuery', { callback_query_id: q.id, ...(reply ? { text: reply } : {}) }).catch(() => undefined);
    }
  }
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

/** A button's key: random, so a button from before a restart or a relink can never answer a new ask. 12 characters, well inside the 64-byte callback_data. */
const newKey = (): string => crypto.randomBytes(9).toString('base64url');

/** Island state changed: send new asks, close answered ones. Called by main on every push. */
export function onAsks(asks: IslandAsk[]): void {
  const chat = linkedChat();
  if (!botRunning || !chat) return;
  const live = new Set(asks.map((a) => `${a.tid}:${a.itemId}`));
  for (const [k, s] of sent) {
    if (live.has(`${s.tid}:${s.itemId}`)) continue;
    sent.delete(k);
    void tg('editMessageText', { chat_id: s.chat, message_id: s.msg, text: `${s.text}\n\nAnswered.` }).catch(() => undefined);
  }
  for (const a of asks) {
    if ([...sent.values()].some((s) => s.tid === a.tid && s.itemId === a.itemId)) continue;
    const key = newKey();
    // Telegram takes 4096 characters and refuses more: an approval too long would never arrive.
    const text = askMessage(a, 3900);
    const buttons =
      a.kind === 'approval'
        ? [[{ text: 'Allow', callback_data: `d|${key}|y` }, { text: 'Deny', callback_data: `d|${key}|n` }]]
        : a.kind === 'checkpoint'
          ? [[{ text: 'Keep going', callback_data: `d|${key}|y` }, { text: 'Stop here', callback_data: `d|${key}|n` }]]
          : null;
    // Hold the place so a second push doesn't send it twice.
    sent.set(key, { tid: a.tid, itemId: a.itemId, kind: a.kind, chat, msg: 0, text });
    void tg('sendMessage', { chat_id: chat, text: buttons ? text : `${text}\n\nAnswer in Kip Agent.`, ...(buttons ? { reply_markup: { inline_keyboard: buttons } } : {}) })
      .then((m: { message_id: number }) => {
        const s = sent.get(key);
        if (s) s.msg = m.message_id;
      })
      .catch((e) => {
        sent.delete(key);
        deps.log('warn', `telegram send: ${(e as Error).message}`);
      });
  }
}

/** A thread ended a turn. Kip's answers to Telegram (and his briefs) go back; other threads only if asked for. */
/** A workflow's message to the person: the linked chat, when the bot runs. The caller has cleaned the text. */
export async function tell(text: string): Promise<boolean> {
  const chat = linkedChat();
  if (!botRunning || !chat) return false;
  await tg('sendMessage', { chat_id: chat, text: text.slice(0, 3800) });
  return true;
}

/** The messages the turn that just ended answered, newest first: every one since the turn before it ended. */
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

/** The chat whose message Kip's turn is answering now: a job he starts in it reports back there. */
export function asking(tid: string): string | undefined {
  const asked = askedThisTurn(tid);
  return botRunning && kipWaiting.get(tid)?.some((w) => asked.includes(w.text)) ? linkedChat() : undefined;
}
/** A finished job whose turn said nothing and is asked once more. */
let jobAgain: string | undefined;

export function onTurn(tid: string, ok: boolean, title: string, reply: string | undefined, isKip: boolean, fromAutomation: boolean): void {
  const chat = linkedChat();
  if (!botRunning || !chat) return;
  if (isKip && fromAutomation) {
    // A brief nobody asked for.
    const text = reply?.trim();
    if (!text || /^Nothing needs you\.?$/i.test(text)) return;
    void kipSays(chat, text).catch(() => undefined);
    return;
  }
  const q = isKip ? kipWaiting.get(tid) : undefined;
  const asked = isKip ? askedThisTurn(tid) : [];
  // The queue pauses after a turn that failed or was stopped, and stays paused: whoever waits in it hears that once, not silence.
  if (q && (!ok || store.thread(tid)?.queuePaused))
    for (const w of q)
      if (!w.told && !asked.includes(w.text) && store.thread(tid)?.queue?.some((m) => m.text === w.text.trim())) {
        w.told = true;
        void kipSays(chat, KIP_WAITS).catch(() => undefined);
      }
  if (isKip && !q?.some((w) => asked.includes(w.text))) {
    // A job asked for here is over: Kip promised to say what came of it, and nobody asked again.
    const job = jobOf(asked) ?? jobAgain;
    jobAgain = undefined;
    if (job && kipwork.findJob(job)?.from?.telegram === chat) {
      const text = reply?.trim();
      if (!text && ok && guard.willRetry(tid)) return void (jobAgain = job);
      void kipSays(chat, text || KIP_FAILED).catch(() => undefined);
      return;
    }
  }
  if (q) {
    // Only the turn that answered Telegram's message goes back: one that answered the window or Discord (Kip was busy, so
    // this ask waited in his queue) sends nothing here.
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
    q.splice(at, 1);
    if (!q.length) kipWaiting.delete(tid);
    if (text || !ok) void kipSays(chat, text || KIP_FAILED).catch(() => undefined);
    return;
  }
  if (!isKip && store.settings().telegramDone) void tg('sendMessage', { chat_id: chat, text: `${ok ? 'Done' : 'Failed'}: ${title}${reply ? `\n${reply.slice(0, 400)}` : ''}` }).catch(() => undefined);
}
