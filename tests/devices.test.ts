// The krypt command's launchers, telling a Wayland session, and the Chrome extension's connection and dropdowns.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { shLauncher, windowsLauncher } from '../electron/clifiles';
import { isWayland } from '../electron/deskinput';

const tmp = process.env.KRYPT_TEST_TMP!;

test('krypt runs through a link', { skip: process.platform === 'win32' }, () => {
  const dir = path.join(tmp, "it's a folder", 'bin');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'krypt.mjs'), 'console.log(process.argv.slice(2).join("|"));');
  fs.writeFileSync(path.join(dir, 'krypt'), shLauncher(dir, process.execPath), { mode: 0o755 });
  const link = path.join(tmp, 'krypt-link');
  fs.symlinkSync(path.join(dir, 'krypt'), link);
  assert.equal(spawnSync(link, ['a b', 'c'], { encoding: 'utf8' }).stdout.trim(), 'a b|c');
  // Without node on the PATH: this app's own program.
  assert.equal(spawnSync('/bin/sh', [link, 'd'], { encoding: 'utf8', env: { PATH: '/nowhere' } }).stdout.trim(), 'd');
});

test('krypt on Windows needs no name with an accent', () => {
  const s = windowsLauncher('C:\\Users\\José\\AppData\\Roaming\\Kip\\bin', 'C:\\Users\\José\\AppData\\Local\\Programs\\Kip\\Kip.exe');
  assert.ok(s.includes('"%~dp0..\\..\\..\\Local\\Programs\\Kip\\Kip.exe" "%~dp0krypt.mjs" %*'));
  assert.ok(!s.includes('José'));
  assert.ok(windowsLauncher('C:\\a\\bin', 'D:\\Kip\\Kip.exe').includes('"D:\\Kip\\Kip.exe"'));
});

test('krypt on Windows starts in a folder with an accent, without node', { skip: process.platform !== 'win32' }, () => {
  const dir = path.join(tmp, 'José', 'data', 'bin');
  const exe = path.join(tmp, 'José', 'app', 'kip.exe');
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(path.dirname(exe), { recursive: true });
  fs.copyFileSync(process.execPath, exe);
  fs.writeFileSync(path.join(dir, 'krypt.mjs'), 'console.log("ran " + process.argv[2]);');
  fs.writeFileSync(path.join(dir, 'krypt.cmd'), windowsLauncher(dir, exe));
  const sys = path.join(process.env.SystemRoot!, 'System32');
  const r = spawnSync(path.join(sys, 'cmd.exe'), ['/d', '/c', 'krypt.cmd', 'ok'], { encoding: 'utf8', env: { SystemRoot: process.env.SystemRoot, PATHEXT: process.env.PATHEXT, Path: `${dir};${sys}` } });
  assert.equal(r.stdout.trim(), 'ran ok', r.stderr);
});

test('a Wayland session is told by its type, not by DISPLAY', () => {
  assert.equal(isWayland({ XDG_SESSION_TYPE: 'wayland', DISPLAY: ':0' }), true);
  assert.equal(isWayland({ XDG_SESSION_TYPE: 'x11', DISPLAY: ':0', WAYLAND_DISPLAY: 'wayland-0' }), false);
  assert.equal(isWayland({ DISPLAY: ':0', WAYLAND_DISPLAY: 'wayland-0' }), true);
  assert.equal(isWayland({ DISPLAY: ':0' }), false);
});

// ── The extension's background.js, run with a stand-in chrome and WebSocket ──
const CODE = 'A'.repeat(32);
const mac = (code: string, what: string): string => createHmac('sha256', code).update(what).digest('hex');
const later = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
/** Waits for it to hold, a few seconds at most (a slow test machine). */
const until = async (f: () => unknown): Promise<void> => {
  for (let i = 0; i < 300 && !f(); i++) await later(10);
};

function extension() {
  const socks: Sock[] = [];
  class Sock {
    static CONNECTING = 0;
    static OPEN = 1;
    readyState = 0;
    sent: Array<Record<string, string>> = [];
    closed?: number;
    onopen?: () => void;
    onclose?: (e: { code: number }) => void;
    onmessage?: (e: { data: string }) => void;
    constructor() {
      socks.push(this);
      setTimeout(() => {
        this.readyState = 1;
        this.onopen?.();
      }, 1);
    }
    send(s: string): void {
      this.sent.push(JSON.parse(s));
    }
    close(code = 1005): void {
      this.closed = code;
      this.readyState = 2;
      setTimeout(() => this.drop(code), 5);
    }
    drop(code: number): void {
      this.readyState = 3;
      this.onclose?.({ code });
    }
    hear(m: unknown): void {
      this.onmessage?.({ data: JSON.stringify(m) });
    }
  }
  const wakes: Array<() => void> = [];
  const session: Record<string, unknown> = {};
  let onMessage!: (m: unknown, sender: unknown, reply: (r: Record<string, unknown>) => void) => void;
  const wake = { addListener: (f: () => void) => void wakes.push(f) };
  const chrome = {
    storage: {
      session: { get: async () => (await later(5), session), set: async (v: object) => void Object.assign(session, v), remove: async (k: string) => void delete session[k] },
      local: { get: async () => (await later(5), { pair: CODE }), set: async () => undefined },
    },
    action: { setBadgeText() {}, setBadgeBackgroundColor() {}, setTitle() {} },
    runtime: { id: 'x', getManifest: () => ({ version: '0' }), onMessage: { addListener: (f: typeof onMessage) => void (onMessage = f) }, onStartup: wake, onInstalled: wake },
    alarms: { create() {}, onAlarm: wake },
  };
  const box = vm.createContext({ chrome, WebSocket: Sock, crypto: globalThis.crypto, TextEncoder, setTimeout: (f: () => void, ms: number) => setTimeout(f, ms).unref(), clearTimeout, Event: class {} }) as Record<string, (...a: unknown[]) => unknown>;
  vm.runInContext(fs.readFileSync(path.join(process.cwd(), 'extension/background.js'), 'utf8'), box);
  const status = (): Promise<Record<string, unknown>> => new Promise((r) => onMessage({ type: 'status' }, { id: 'x' }, r));
  const prove = async (s: Sock, code: string): Promise<void> => {
    const nonce = 'b'.repeat(32);
    s.hear({ proof: mac(code, `app|${s.sent[0].nonce}|${nonce}`), nonce });
    await until(() => s.sent.length > 1 || s.closed);
  };
  return { socks, wakes, box, status, prove };
}

test('two events that wake the extension open one connection, and it answers', async () => {
  const x = extension();
  x.wakes[0]();
  await until(() => x.socks[0]?.sent.length);
  await later(60);
  assert.equal(x.socks.length, 1);
  const s = x.socks[0];
  await x.prove(s, CODE);
  assert.equal(s.sent[1].proof, mac(CODE, `ext|${'b'.repeat(32)}|${s.sent[0].nonce}`));
  s.hear({ paired: true });
  s.hear({ cmd: 'ping' });
  assert.deepEqual({ ...s.sent[2] }, { pong: true });
  assert.equal((await x.status()).connected, true);
});

test('a late close of an old connection leaves the new one alone', async () => {
  const x = extension();
  await until(() => x.socks[0]?.sent.length);
  const [old] = x.socks;
  old.readyState = 2;
  x.wakes[0]();
  await until(() => x.socks[1]?.sent.length);
  const s = x.socks[1];
  await x.prove(s, CODE);
  s.hear({ paired: true });
  old.drop(4001);
  const st = await x.status();
  assert.equal(st.connected, true);
  assert.equal(st.replaced, false);
});

test('a wrong code hangs up with 4004 and says so', async () => {
  const x = extension();
  await until(() => x.socks[0]?.sent.length);
  await x.prove(x.socks[0], 'B'.repeat(32));
  assert.equal(x.socks[0].closed, 4004);
  assert.equal(x.socks[0].sent.length, 1);
  assert.match(String((await x.status()).note), /^This code does not match/);
});

test('the popup keeps what was wrong with a code until the field changes', async () => {
  const els: Record<string, Record<string, unknown>> = {};
  const $ = (id: string): Record<string, unknown> => (els[id] ??= { value: '' });
  let tick = (): unknown => undefined;
  const answer = (m: { type: string }): object => (m.type === 'pair' ? { ok: false, note: 'bad code' } : { connected: false, paired: false, note: 'Not paired.' });
  const box = vm.createContext({ document: { getElementById: $ }, chrome: { runtime: { sendMessage: async (m: { type: string }) => answer(m) } }, setTimeout: () => 0, setInterval: (f: () => unknown) => (tick = f) });
  vm.runInContext(fs.readFileSync(path.join(process.cwd(), 'extension/popup.js'), 'utf8'), box);
  await ($('save').onclick as () => Promise<void>)();
  assert.equal($('note').textContent, 'bad code');
  await tick();
  assert.equal($('note').textContent, 'bad code');
  ($('code').oninput as () => void)();
  await tick();
  assert.equal($('note').textContent, 'Not paired.');
});

test('type picks a choice of a dropdown, and changes nothing when none fits', () => {
  const { box } = extension();
  const options = [['', 'Choose'], ['CA', 'California'], ['NY', 'New York'], ['NJ', 'New Jersey'], ['XX', 'Closed']].map(([value, label], index) => ({ value, label, text: label, index, disabled: value === 'XX' }));
  const el = { tagName: 'SELECT', name: 'state', options, selectedIndex: 0, scrollIntoView() {}, focus() {}, getAttribute: () => null, dispatchEvent: (): boolean => true };
  box.window = { __kryptSensitive: () => false } as never;
  box.document = { querySelector: () => el } as never;
  const type = (v: string): { ok: boolean; options?: string[]; label?: string } => box.pageType('', '1', '', v, true, false) as never;
  assert.equal(type(' california ').label, 'state = "California"');
  assert.equal(el.selectedIndex, 1);
  type('ny');
  assert.equal(el.selectedIndex, 2);
  type('jersey');
  assert.equal(el.selectedIndex, 3);
  const no = type('new');
  assert.equal(no.ok, false);
  assert.deepEqual([...no.options!], ['Choose', 'California', 'New York', 'New Jersey']);
  assert.equal(type('Closed').ok, false);
  assert.equal(el.selectedIndex, 3);
});
