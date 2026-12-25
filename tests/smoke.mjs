// node tests/smoke.mjs [release folder, or an .AppImage file]: start the packaged app on an empty data folder and see its first screen.
// Run by .github/workflows/release.yml on Windows, macOS and Linux before a draft release is opened. No model is called.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const at = path.resolve(process.argv[2] ?? 'release');
const spots = {
  win32: ['win-unpacked/krypt-agent.exe'],
  // The name people see in Applications: mac.executableName in package.json sets it, and any other name must fail here.
  darwin: ['mac-arm64/Kip Agent.app/Contents/MacOS/Kip Agent'],
  linux: ['linux-unpacked/krypt-agent'],
}[process.platform];
// The AppImage is what people open on Linux: its own start-up needs more of the system than the folder does.
const image = at.endsWith('.AppImage');
const exe = (image ? [at] : spots.map((s) => path.join(at, s))).find((f) => fs.existsSync(f));
if (!exe) { console.error(image ? `No file ${at}` : `No app in ${at}: looked for ${spots.join(', ')}. There: ${fs.existsSync(at) ? fs.readdirSync(at).flatMap((d) => (/^mac/.test(d) ? fs.readdirSync(path.join(at, d)).map((x) => `${d}/${x}`) : [d])).join(', ') : 'nothing'}`); process.exit(1); }
// Only the built app is packed. A system's own `files` list with nothing but exclusions means "everything else too" to
// electron-builder: that once took in the whole project folder, old installers and notes included.
if (!image) {
  const { getRawHeader } = createRequire(import.meta.url)('@electron/asar');
  const asar = path.join(path.dirname(exe), process.platform === 'darwin' ? '../Resources' : 'resources', 'app.asar');
  const extra = Object.keys(getRawHeader(asar).header.files).filter((f) => !['dist', 'dist-electron', 'resources', 'node_modules', 'package.json'].includes(f));
  if (extra.length) { console.error(`Packed by mistake: ${extra.join(', ')}. See "files" in package.json.`); process.exit(1); }
}
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'krypt-smoke-'));
// A free port each time: the release runs this twice in a row, and the first app may still be letting go of its own.
const PORT = await new Promise((r, j) => {
  const s = net.createServer().once('error', j).listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); });
});
const args = [`--user-data-dir=${data}`, '--hidden', `--remote-debugging-port=${PORT}`];
// A CI machine's user namespaces are locked down; this is the test machine's sandbox, not what people run.
// Not for the AppImage: its launcher decides that itself, and that has to work.
if (process.platform === 'linux' && !image) args.push('--no-sandbox');
let out = '';
const app = spawn(exe, args, { stdio: ['ignore', 'pipe', 'pipe'] });
app.stdout.on('data', (d) => (out += d));
app.stderr.on('data', (d) => (out += d));
let gone = null;
app.on('exit', (code) => (gone = code));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function run(expression) {
  const page = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((t) => t.type === 'page' && /index\.html/.test(t.url) && !t.url.includes('#'));
  if (!page) throw new Error('no window yet');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error('no connection')); });
  const m = await new Promise((r, j) => { setTimeout(() => j(new Error('no answer')), 20_000).unref(); ws.onmessage = (e) => r(JSON.parse(e.data)); ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: `(async()=>{${expression}})()`, awaitPromise: true, returnByValue: true } })); });
  ws.close();
  if (m.result?.exceptionDetails) throw new Error(m.result.exceptionDetails.exception?.description ?? 'failed');
  return m.result.result.value;
}
let ok = false;
let last = '';
for (let i = 0; i < 90 && !ok && gone === null; i++) {
  await sleep(1000);
  try {
    const v = await run("const b=await window.krypt.boot(); return {platform:window.krypt.platform, providers:b.providers.length, first:!!document.querySelector('[data-guide]'), text:document.body.innerText.slice(0,120)}");
    ok = v.platform === process.platform && v.providers > 5 && v.first;
    last = JSON.stringify(v);
  } catch (e) { last = e.message; }
}
console.log(ok ? `The app opened: ${last}` : `The app did not open its first screen${gone === null ? '' : ` (it ended with ${gone})`}: ${last}\n${out.slice(-4000)}`);
if (process.platform === 'win32') try { execFileSync('taskkill', ['/pid', String(app.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* gone */ } else app.kill('SIGKILL');
for (let i = 0; i < 50 && gone === null && app.signalCode === null; i++) await sleep(100);
process.exit(ok ? 0 : 1);
