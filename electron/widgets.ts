import crypto from 'node:crypto';
import { BrowserWindow, protocol, session } from 'electron';
import { cleanHosts, MAX_CODE, pageOf, policy } from '../shared/widgetcode';

// The pages of widgets a person or Kip wrote (shared/widgetcode.ts). Each is served under an address of its own, the
// hash of what is in it: another origin and so another process, and one that hangs takes nothing with it. What it may
// load is in a header, where nothing in the page can change it.

export const SCHEME = 'krypt-widget';
const KEEP = 200;
const pages = new Map<string, { code: string; hosts: string[] }>();

/** The address a widget's page is at. */
export function serve(code: unknown, hosts: unknown): string {
  const page = { code: String(code ?? '').slice(0, MAX_CODE), hosts: cleanHosts(hosts) };
  const id = crypto.createHash('sha256').update(JSON.stringify(page)).digest('hex').slice(0, 40);
  // Asked for again: the newest once more, so a long session never drops one on screen first.
  pages.delete(id);
  pages.set(id, page);
  while (pages.size > KEEP) pages.delete(pages.keys().next().value!);
  return `${SCHEME}://${id}/`;
}

function answer(req: { url: string }): Response {
  const u = new URL(req.url);
  const p = u.pathname === '/' ? pages.get(u.host) : undefined;
  if (!p) return new Response('Not found', { status: 404 });
  return new Response(pageOf(p.code), {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': policy(p.hosts),
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), display-capture=(), clipboard-read=(), usb=(), serial=(), hid=(), bluetooth=(), midi=()',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'X-DNS-Prefetch-Control': 'off',
      'Cache-Control': 'no-store',
    },
  });
}
export const handleScheme = (): void => protocol.handle(SCHEME, answer);

/** A frame in the window may only be a widget's page, and stays at its address: leaving it would be a way online. */
export function guard(contents: Electron.WebContents): void {
  contents.on('will-frame-navigate', (e) => {
    if (e.isMainFrame) return;
    const from = e.frame?.url ?? '';
    // Its first page is set by the app; from there on the page itself would be asking.
    if (!e.url.startsWith(`${SCHEME}://`) || (from.startsWith(`${SCHEME}://`) && from.split('#')[0] !== e.url.split('#')[0])) e.preventDefault();
  });
}

let testing: Electron.Session | null = null;
function testSession(): Electron.Session {
  if (testing) return testing;
  testing = session.fromPartition('kip-widget-test');
  testing.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  testing.setPermissionCheckHandler(() => false);
  testing.protocol.handle(SCHEME, answer);
  testing.on('will-download', (e) => e.preventDefault());
  return testing;
}
export interface Tried {
  /** It never answered: a loop without an end. */
  hangs?: boolean;
  errors: string[];
  /** Nothing to see: no words, pictures, drawings or fields. */
  empty?: boolean;
  /** What is in it is taller or wider than the box, in pixels. */
  over?: { w: number; h: number };
}
/** Runs a page unseen for a moment, offline, in a box this big, and says how it went. */
export async function tryOut(code: string, box: { w: number; h: number }): Promise<Tried> {
  const w = new BrowserWindow({ show: false, frame: false, width: Math.round(box.w), height: Math.round(box.h), useContentSize: true, skipTaskbar: true, focusable: false, webPreferences: { session: testSession(), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  const wait = (ms: number): Promise<'late'> => new Promise((r) => setTimeout(() => r('late'), ms));
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const at = `${serve(code, [])}#${encodeURIComponent(JSON.stringify({ look: { '--ink': '#fff', '--scheme': 'dark' } }))}`;
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  try {
    if ((await Promise.race([w.loadURL(at).catch(() => undefined), wait(5000)])) === 'late') return { hangs: true, errors: [] };
    await wait(1200);
    const seen = await Promise.race([
      w.webContents.executeJavaScript(
        `({errors:window.__kipErrors||[],empty:!document.body.innerText.trim()&&!document.querySelector('img,svg,canvas,input,button,select,textarea,video,progress,meter'),w:document.documentElement.scrollWidth-innerWidth,h:Math.max(document.body.scrollHeight,document.documentElement.scrollHeight)-innerHeight})`,
      ) as Promise<{ errors: string[]; empty: boolean; w: number; h: number }>,
      wait(3000),
    ]);
    if (seen === 'late') return { hangs: true, errors: [] };
    const over = { w: Math.max(0, seen.w), h: Math.max(0, seen.h) };
    return { errors: seen.errors.map(String).slice(0, 8), ...(seen.empty ? { empty: true } : {}), ...(over.w > 2 || over.h > 2 ? { over } : {}) };
  } finally {
    // destroy, not close: a page that hangs never answers a close.
    if (!w.isDestroyed()) w.destroy();
  }
}
