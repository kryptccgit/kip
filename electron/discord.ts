import crypto from 'node:crypto';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

// Discord Rich Presence for a Krypt tool. Best effort: Discord not running is
// normal, it looks again every 30 s. Never throws. Never keeps the app open.

const CLIENT_ID = '1495323918234423406';
const KRYPT_DISCORD = 'https://discord.gg/muzFKR657F';
const RETRY_MS = 30_000;
const MIN_PUSH_MS = 15_000;       // counter churn
const MIN_TRANSITION_MS = 4_000;  // a real mode change

const OP_HANDSHAKE = 0, OP_FRAME = 1, OP_CLOSE = 2, OP_PING = 3, OP_PONG = 4;

export interface PresenceConfig {
  /** "Krypt Marketo" */
  tool: string;
  /** Hover text after the name: "auto grow social media" */
  pitch: string;
  /** Button 1. */
  toolButton: { label: string; url: string };
  /** The state line when nothing is happening. */
  idle: string;
}

let cfg: PresenceConfig | null = null;
let sock: net.Socket | null = null;
let retry: ReturnType<typeof setTimeout> | null = null;
let pushTimer: ReturnType<typeof setTimeout> | null = null;
let wanted = false;
let connected = false;
let startedAt = 0;
let mode = 'idle';
let status = '';
let sentKey = '';
let sentMode = '';
let sentAt = 0;
let log: (level: 'info' | 'warn', msg: string) => void = () => {};

/** Discord wants 2 to 128 characters. */
const fit = (t: string, fallback: string): string => (t.trim().length >= 2 ? t.trim().slice(0, 128) : fallback);

function activity(): Record<string, unknown> {
  const c = cfg!;
  return {
    details: fit(c.tool, 'Krypt'),
    state: fit(status || c.idle, c.tool),
    timestamps: { start: startedAt },
    assets: { large_image: 'krypt', large_text: `${c.tool}: ${c.pitch}`.slice(0, 128) },
    instance: false,
    buttons: [c.toolButton, { label: 'Krypt Discord', url: KRYPT_DISCORD }],
  };
}

function encode(op: number, data: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(data), 'utf8');
  const head = Buffer.alloc(8);
  head.writeUInt32LE(op, 0);
  head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}

/** Sends the newest state, throttled to what Discord will accept. */
function push(): void {
  if (!sock || !connected || !cfg) return;
  const key = `${mode}\n${status}`;
  if (key === sentKey) return;
  const floor = mode !== sentMode ? MIN_TRANSITION_MS : MIN_PUSH_MS;
  const wait = sentAt + floor - Date.now();
  if (wait > 0) {
    if (!pushTimer) {
      pushTimer = setTimeout(() => { pushTimer = null; push(); }, wait);
      pushTimer.unref?.();
    }
    return;
  }
  sentKey = key;
  sentMode = mode;
  sentAt = Date.now();
  sock.write(encode(OP_FRAME, {
    cmd: 'SET_ACTIVITY',
    args: { pid: process.pid, activity: activity() },
    nonce: crypto.randomUUID(),
  }));
}

function pipePath(i: number): string {
  if (process.platform === 'win32') return `\\\\?\\pipe\\discord-ipc-${i}`;
  const base = process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || process.env.TMP || process.env.TEMP || os.tmpdir() || '/tmp';
  return path.join(base.replace(/\/$/, ''), `discord-ipc-${i}`);
}

/** The first discord-ipc-N that answers (Discord, PTB and Canary take the next free number). */
function open(i = 0): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    if (i > 9) return reject(new Error('Discord is not running'));
    const s = net.createConnection(pipePath(i));
    const fail = (): void => { s.destroy(); open(i + 1).then(resolve, reject); };
    s.once('connect', () => { s.off('error', fail); resolve(s); });
    s.once('error', fail);
  });
}

function scheduleRetry(): void {
  if (!wanted || retry) return;
  retry = setTimeout(() => { retry = null; void connect(); }, RETRY_MS);
  retry.unref?.();
}

function dropped(s: net.Socket): void {
  if (sock !== s) return;
  sock = null;
  if (connected) log('info', '[discord] presence disconnected');
  connected = false;
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = null;
  scheduleRetry();
}

async function connect(): Promise<void> {
  if (!wanted || sock) return;
  let s: net.Socket;
  try { s = await open(); } catch { scheduleRetry(); return; }
  if (!wanted || sock) { s.destroy(); return; }
  sock = s;
  let buf = Buffer.alloc(0);
  s.on('data', (chunk: Buffer) => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 8) {
      const op = buf.readUInt32LE(0);
      const len = buf.readUInt32LE(4);
      if (buf.length < 8 + len) break;
      let msg: { cmd?: string; evt?: string; data?: { message?: string } } = {};
      try { msg = JSON.parse(buf.subarray(8, 8 + len).toString('utf8')); } catch { /* skip */ }
      buf = buf.subarray(8 + len);
      if (op === OP_PING) s.write(encode(OP_PONG, msg));
      else if (op === OP_CLOSE) s.destroy();
      else if (op === OP_FRAME && msg.cmd === 'DISPATCH' && msg.evt === 'READY') {
        connected = true;
        // A fresh connection has no presence: don't hold the first push behind the old clock.
        sentKey = ''; sentMode = ''; sentAt = 0;
        log('info', '[discord] presence on');
        push();
      } else if (op === OP_FRAME && msg.evt === 'ERROR') log('warn', `[discord] ${msg.data?.message ?? 'error'}`);
    }
  });
  s.on('error', () => s.destroy());
  s.on('close', () => dropped(s));
  s.write(encode(OP_HANDSHAKE, { v: 1, client_id: CLIENT_ID }));
}

/** Call once at startup. Never awaited, never throws. */
export function startDiscordPresence(config: PresenceConfig, logger?: typeof log): void {
  if (wanted) return;
  cfg = config;
  if (logger) log = logger;
  wanted = true;
  startedAt = Date.now();
  void connect();
}

/** What the tool is doing now. `nextMode` tells a real change ("recording") from a counter ticking. */
export function setPresence(nextMode: string, text: string): void {
  mode = nextMode;
  status = text;
  push();
}

/** On quit: closing the socket takes the presence off at once. */
export function stopDiscordPresence(): void {
  wanted = false;
  if (retry) clearTimeout(retry);
  if (pushTimer) clearTimeout(pushTimer);
  retry = null;
  pushTimer = null;
  const s = sock;
  sock = null;
  connected = false;
  s?.destroy();
}
