// Mouse and keyboard for desktop tools on a Mac and on Linux, answering the same commands as the Windows helper
// (resources/desktop-helper.ps1), so desktop.ts keeps one set of checks for every system.
//
// - Linux: the `xdotool` program, on X11 only (Wayland gives no program the pointer). The app installs nothing: without
//   xdotool every acting call says how to get it. Units are X's pixels.
// - Mac: JavaScript for Automation through `osascript` (part of macOS): Quartz events for the pointer, System Events for
//   keys and text. Kip Agent needs Accessibility (and Screen Recording for pictures) in System Settings. Units are
//   points, which are what Electron counts screens in on a Mac.
// What neither can do yet: list a window's parts (the elements tool), and on Linux tell a password box from a text
// field. Neither has been run on a real Mac or Linux desktop: see .claude/rules/devices.md.
import { execFile } from 'node:child_process';

export interface Answer {
  ok: boolean;
  error?: string;
  at?: string;
  pid?: number;
  title?: string;
  password?: boolean;
  hwnd?: number;
  /** What is under a point, by name (base64). Windows only. */
  name?: string;
  /** "pressed", why not, or empty when there was no single button of that name. Windows only. */
  press?: string;
  list?: string;
  rect?: string;
  front?: boolean;
  /** Milliseconds since the person last used the mouse or keyboard, not counting the helper's own input. */
  idle?: number;
}
export type Cmd = { do: string } & Record<string, unknown>;

const run = (file: string, args: string[], ms = 15_000): Promise<string> =>
  new Promise((done, fail) =>
    execFile(file, args, { timeout: ms, maxBuffer: 4 * 1024 * 1024, windowsHide: true }, (e, out, err) => {
      if (e) fail(Object.assign(e, { stderr: String(err ?? '') }));
      else done(String(out));
    }),
  );
const b64 = (s: string): string => Buffer.from(s, 'utf8').toString('base64');

// ── Linux (xdotool) ─────────────────────────────────────────────────────────

/** Windows virtual key codes (what desktop.ts parses keys into) → X keysym names. */
const X_KEYS: Record<number, string> = {
  0x11: 'ctrl', 0x12: 'alt', 0x10: 'shift', 0x5b: 'super', 0x0d: 'Return', 0x09: 'Tab', 0x1b: 'Escape', 0x08: 'BackSpace', 0x2e: 'Delete', 0x2d: 'Insert', 0x20: 'space',
  0x26: 'Up', 0x28: 'Down', 0x25: 'Left', 0x27: 'Right', 0x24: 'Home', 0x23: 'End', 0x21: 'Prior', 0x22: 'Next',
};
const xKey = (vk: number): string | undefined => X_KEYS[vk] ?? (vk >= 0x70 && vk <= 0x7b ? `F${vk - 0x6f}` : (vk >= 0x41 && vk <= 0x5a) || (vk >= 0x30 && vk <= 0x39) ? String.fromCharCode(vk).toLowerCase() : undefined);

/**
 * A Wayland session. DISPLAY says nothing: most Wayland desktops set it too, for older programs, and xdotool then
 * reaches only those. WAYLAND_DISPLAY counts only when the session's type is unknown: it can be left over in an X11 one.
 */
export const isWayland = (env: NodeJS.ProcessEnv): boolean => env.XDG_SESSION_TYPE === 'wayland' || ((!env.XDG_SESSION_TYPE || env.XDG_SESSION_TYPE === 'tty') && !!env.WAYLAND_DISPLAY);

let xChecked: string | null | undefined;
/** Why xdotool can't be used here, or null. Asked once. */
async function xMissing(): Promise<string | null> {
  if (xChecked !== undefined) return xChecked;
  if (isWayland(process.env) || !process.env.DISPLAY)
    xChecked = 'Mouse and keyboard need an X11 session on Linux (Wayland lets no program move the pointer). Log in with an X11 session to use them; looking still works. Some newer desktops no longer offer an X11 session: there the mouse and keyboard cannot be used.';
  else
    xChecked = await run('xdotool', ['version'], 5000).then(
      () => null,
      () => 'Mouse and keyboard on Linux go through the xdotool program, which is not installed. Install it with your package manager (for example: sudo apt install xdotool), then try again. Kip Agent installs nothing itself.',
    );
  return xChecked;
}
/** The same, for the plugin page: a "no" is asked again, because xdotool may have been installed since. */
export function linuxMissing(): Promise<string | null> {
  if (xChecked) xChecked = undefined;
  return xMissing();
}
const shell = (out: string): Record<string, string> => Object.fromEntries(out.split('\n').map((l) => l.split('=')).filter((p) => p.length === 2) as Array<[string, string]>);
const xPid = (w: string): Promise<number> => run('xdotool', ['getwindowpid', w], 5000).then((s) => Number(s.trim()) || 0, () => 0);
const xName = (w: string): Promise<string> => run('xdotool', ['getwindowname', w], 5000).then((s) => s.trim(), () => '');

export async function linuxAsk(c: Cmd): Promise<Answer> {
  const no = await xMissing();
  if (no) return { ok: false, error: no };
  const n = (k: string): string => String(Math.round(Number(c[k])));
  try {
    switch (c.do) {
      case 'move':
        await run('xdotool', ['mousemove', '--sync', n('x'), n('y')]);
        return { ok: true };
      case 'where': {
        const s = shell(await run('xdotool', ['getmouselocation', '--shell']));
        return { ok: true, at: `${s.X},${s.Y}` };
      }
      case 'click': {
        const button = c.button === 'right' ? '3' : c.button === 'middle' ? '2' : '1';
        await run('xdotool', ['mousemove', '--sync', n('x'), n('y'), 'sleep', '0.04', 'click', '--repeat', String(Number(c.count) === 2 ? 2 : 1), '--delay', '70', button]);
        return { ok: true };
      }
      case 'drag':
        await run('xdotool', ['mousemove', '--sync', n('x'), n('y'), 'sleep', '0.06', 'mousedown', '1', 'sleep', '0.08', 'mousemove', '--sync', n('x2'), n('y2'), 'sleep', '0.06', 'mouseup', '1']);
        return { ok: true };
      case 'scroll': {
        const notches = Math.round(Number(c.notches));
        if (!notches) return { ok: true };
        // Button 5 turns the wheel toward you (down the page), 4 away.
        await run('xdotool', ['mousemove', '--sync', n('x'), n('y'), 'click', '--repeat', String(Math.abs(notches)), '--delay', '30', notches > 0 ? '5' : '4']);
        return { ok: true };
      }
      case 'type': {
        const text = Buffer.from(String(c.text), 'base64').toString('utf8').replace(/\r/g, '');
        await run('xdotool', ['type', '--delay', '4', '--', text], 120_000);
        return { ok: true };
      }
      case 'keys': {
        const names = (c.vks as number[]).map(xKey);
        if (names.some((k) => !k)) return { ok: false, error: 'That key has no name on this system.' };
        await run('xdotool', ['key', '--clearmodifiers', names.join('+')]);
        return { ok: true };
      }
      case 'at': {
        // X has no "window at a point" without the pointer there: it goes there, which the next step does anyway.
        const s = shell(await run('xdotool', ['mousemove', '--sync', n('x'), n('y'), 'getmouselocation', '--shell']));
        const w = s.WINDOW ?? '0';
        return { ok: true, hwnd: Number(w), pid: await xPid(w), title: b64(await xName(w)) };
      }
      case 'front': {
        const w = (await run('xdotool', ['getactivewindow'])).trim();
        // A password box can't be recognised here: the instructions say never to type one, and that is all there is.
        return { ok: true, hwnd: Number(w), pid: await xPid(w), title: b64(await xName(w)), password: false };
      }
      case 'windows': {
        const ids = (await run('xdotool', ['search', '--onlyvisible', '--name', '.']).catch(() => '')).split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 80);
        const rows: string[] = [];
        for (const w of ids) {
          const name = await xName(w);
          if (name) rows.push(`${w}|${await xPid(w)}|${b64(name)}`);
        }
        return { ok: true, list: rows.map((r) => `${r};`).join('') };
      }
      case 'rect': {
        const g = await run('xdotool', ['getwindowgeometry', '--shell', n('hwnd')]).catch(() => null);
        if (!g) return { ok: true, rect: 'gone' };
        const s = shell(g);
        return { ok: true, rect: `${s.X},${s.Y},${s.WIDTH},${s.HEIGHT}` };
      }
      case 'pid':
        return { ok: true, pid: await xPid(n('hwnd')) };
      case 'focus': {
        await run('xdotool', ['windowactivate', '--sync', n('hwnd')], 8000).catch(() => '');
        const w = (await run('xdotool', ['getactivewindow']).catch(() => '')).trim();
        return { ok: true, front: w === n('hwnd') };
      }
      case 'elements':
        return { ok: false, error: "Listing a window's parts works on Windows only for now. Use screenshot, and text when Screen reading is on." };
      default:
        return { ok: false, error: 'Unknown command.' };
    }
  } catch (e) {
    const err = e as Error & { stderr?: string };
    return { ok: false, error: (err.stderr || err.message || 'xdotool failed.').trim().slice(0, 300) };
  }
}

// ── Mac (osascript, JavaScript for Automation) ───────────────────────────────

/** Windows virtual key codes → Mac key codes, for keys that are not a letter or a digit. */
const MAC_CODES: Record<number, number> = {
  0x0d: 36, 0x09: 48, 0x20: 49, 0x08: 51, 0x1b: 53, 0x2e: 117, 0x24: 115, 0x23: 119, 0x21: 116, 0x22: 121, 0x25: 123, 0x27: 124, 0x28: 125, 0x26: 126,
  0x70: 122, 0x71: 120, 0x72: 99, 0x73: 118, 0x74: 96, 0x75: 97, 0x76: 98, 0x77: 100, 0x78: 101, 0x79: 109, 0x7a: 103, 0x7b: 111,
};
const MAC_MODS: Record<number, string> = { 0x11: 'control down', 0x12: 'option down', 0x10: 'shift down', 0x5b: 'command down' };

// One script for every command; the command comes in as JSON in argv. It answers one JSON line.
const MAC_SCRIPT = String.raw`
ObjC.import('CoreGraphics'); ObjC.import('AppKit'); ObjC.import('ApplicationServices');
function windows(dialogs) {
  // On-screen windows, front to back, of the normal layer; with dialogs also floating windows (3) and message boxes (8),
  // which is where this app's own Allow questions are.
  var list = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(1 | 16, 0))) || [];
  return list.filter(function (w) { var l = w.kCGWindowLayer; return (l === 0 || (dialogs && (l === 3 || l === 8))) && w.kCGWindowBounds; });
}
function inside(w, x, y) { var b = w.kCGWindowBounds; return x >= b.X && y >= b.Y && x < b.X + b.Width && y < b.Y + b.Height; }
function name(w) { return [w.kCGWindowOwnerName, w.kCGWindowName].filter(function (s) { return s; }).join(': '); }
function b64(s) { return $.NSString.alloc.initWithUTF8String(s).dataUsingEncoding($.NSUTF8StringEncoding).base64EncodedStringWithOptions(0).js; }
function post(type, x, y, button, clicks) {
  var e = $.CGEventCreateMouseEvent(null, type, $.CGPointMake(x, y), button);
  if (clicks) $.CGEventSetIntegerValueField(e, 1, clicks);
  $.CGEventPost(0, e);
}
function where() { var p = $.CGEventGetLocation($.CGEventCreate(null)); return Math.round(p.x) + ',' + Math.round(p.y); }
function sleep(s) { $.NSThread.sleepForTimeInterval(s); }
function trusted() { if (!$.AXIsProcessTrusted()) throw new Error('Allow Kip Agent under System Settings, Privacy and Security, Accessibility, then try again.'); }
function run(argv) {
  var c = JSON.parse(argv[0]), out = { ok: true };
  try {
    switch (c.do) {
      case 'move': trusted(); $.CGWarpMouseCursorPosition($.CGPointMake(c.x, c.y)); post(5, c.x, c.y, 0); break;
      case 'where': out.at = where(); break;
      case 'click': {
        trusted();
        var b = c.button === 'right' ? 1 : c.button === 'middle' ? 2 : 0;
        var down = b === 1 ? 3 : b === 2 ? 25 : 1, up = b === 1 ? 4 : b === 2 ? 26 : 2;
        post(5, c.x, c.y, 0); sleep(0.04);
        for (var n = 1; n <= (c.count === 2 ? 2 : 1); n++) { post(down, c.x, c.y, b, n); sleep(0.025); post(up, c.x, c.y, b, n); sleep(0.07); }
        break;
      }
      case 'drag': {
        trusted();
        post(5, c.x, c.y, 0); sleep(0.06); post(1, c.x, c.y, 0); sleep(0.08);
        for (var s = 1; s <= 12; s++) { post(6, c.x + (c.x2 - c.x) * s / 12, c.y + (c.y2 - c.y) * s / 12, 0); sleep(0.015); }
        sleep(0.06); post(2, c.x2, c.y2, 0);
        break;
      }
      case 'scroll': {
        trusted();
        post(5, c.x, c.y, 0); sleep(0.04);
        // Lines; a negative amount goes down the page.
        $.CGEventPost(0, $.CGEventCreateScrollWheelEvent2(null, 1, 1, -c.notches, 0, 0));
        break;
      }
      case 'type': {
        trusted();
        var se = Application('System Events');
        var lines = $.NSString.alloc.initWithDataEncoding($.NSData.alloc.initWithBase64EncodedStringOptions(c.text, 0), $.NSUTF8StringEncoding).js.replace(/\r/g, '').split('\n');
        lines.forEach(function (l, i) { if (i) se.keyCode(36); if (l) se.keystroke(l); });
        break;
      }
      case 'keys': {
        trusted();
        var se2 = Application('System Events');
        var opts = c.mods.length ? { using: c.mods } : {};
        if (c.code !== undefined) se2.keyCode(c.code, opts); else se2.keystroke(c.char, opts);
        break;
      }
      case 'at': {
        var w = windows(true).find(function (w) { return inside(w, c.x, c.y); });
        out.pid = w ? w.kCGWindowOwnerPID : 0; out.hwnd = w ? w.kCGWindowNumber : 0; out.title = b64(w ? name(w) : '');
        break;
      }
      case 'front': {
        var app = $.NSWorkspace.sharedWorkspace.frontmostApplication, pid = app.processIdentifier;
        var fw = windows().find(function (w) { return w.kCGWindowOwnerPID === pid; });
        out.pid = pid; out.hwnd = fw ? fw.kCGWindowNumber : 0; out.title = b64(fw ? name(fw) : '');
        out.password = false;
        try {
          var p = Application('System Events').processes.whose({ frontmost: true })[0];
          var f = p.attributes.byName('AXFocusedUIElement').value();
          out.password = f.subrole() === 'AXSecureTextField';
        } catch (e) { }
        break;
      }
      case 'windows': out.list = windows().filter(function (w) { return name(w); }).map(function (w) { return w.kCGWindowNumber + '|' + w.kCGWindowOwnerPID + '|' + b64(name(w)) + ';'; }).join(''); break;
      case 'rect': {
        var all = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(0, 0))) || [];
        var r = all.find(function (w) { return w.kCGWindowNumber === c.hwnd; });
        out.rect = !r ? 'gone' : !r.kCGWindowIsOnscreen ? 'min' : [r.kCGWindowBounds.X, r.kCGWindowBounds.Y, r.kCGWindowBounds.Width, r.kCGWindowBounds.Height].join(',');
        break;
      }
      case 'pid': {
        var all2 = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(0, 0))) || [];
        var r2 = all2.find(function (w) { return w.kCGWindowNumber === c.hwnd; });
        out.pid = r2 ? r2.kCGWindowOwnerPID : 0;
        break;
      }
      case 'focus': {
        // A Mac brings an app forward, not one of its windows.
        var all3 = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(0, 0))) || [];
        var r3 = all3.find(function (w) { return w.kCGWindowNumber === c.hwnd; });
        if (r3) $.NSRunningApplication.runningApplicationWithProcessIdentifier(r3.kCGWindowOwnerPID).activateWithOptions(2);
        sleep(0.2);
        out.front = !!r3 && $.NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier === r3.kCGWindowOwnerPID;
        break;
      }
      case 'elements': throw new Error("Listing a window's parts works on Windows only for now. Use screenshot, and text when Screen reading is on.");
      default: throw new Error('Unknown command.');
    }
  } catch (e) { out = { ok: false, error: String(e && e.message || e) }; }
  return JSON.stringify(out);
}`;

export async function macAsk(c: Cmd): Promise<Answer> {
  let cmd: Record<string, unknown> = c;
  if (c.do === 'keys') {
    const vks = c.vks as number[];
    const mods = vks.filter((v) => MAC_MODS[v]).map((v) => MAC_MODS[v]);
    const key = vks.find((v) => !MAC_MODS[v]);
    if (key === undefined) return { ok: false, error: 'A modifier key alone cannot be pressed on a Mac.' };
    const letter = (key >= 0x41 && key <= 0x5a) || (key >= 0x30 && key <= 0x39) ? String.fromCharCode(key).toLowerCase() : undefined;
    const code = MAC_CODES[key];
    if (!letter && code === undefined) return { ok: false, error: 'That key has no code on a Mac.' };
    cmd = { do: 'keys', mods, ...(letter ? { char: letter } : { code }) };
  }
  try {
    return JSON.parse((await run('osascript', ['-l', 'JavaScript', '-e', MAC_SCRIPT, JSON.stringify(cmd)], c.do === 'type' ? 120_000 : 15_000)).trim()) as Answer;
  } catch (e) {
    const err = e as Error & { stderr?: string };
    return { ok: false, error: (err.stderr || err.message || 'osascript failed.').trim().slice(0, 300) };
  }
}
