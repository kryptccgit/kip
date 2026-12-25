// npm test: the unit tests in tests/*.test.ts, on whatever system this runs on (CI runs it on Windows, macOS and
// Linux). Each test file is bundled with esbuild (TypeScript, the @shared alias) with `electron` and the app's
// stateful modules stubbed, then run by node's own test runner. Nothing here starts the app, a model or a network call.
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(here);
const only = process.argv[2];
const files = fs.readdirSync(here).filter((f) => f.endsWith('.test.ts') && (!only || f.includes(only)));
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'krypt-tests-'));

// The app's own modules that hold state or reach the window: a test gets a stand-in whose functions answer undefined.
// A test of a module with state of its own puts what it needs on globalThis.__fake before it calls: { './store': { thread: (id) => ... } }.
// Looked up at each use, so one test can change it for the next.
const STUB = /^(electron|\.\/(bus|overview|store|mcphost|usage|automations|secretguard|kip|runner))$/;
// The names are reached through the prototype: esbuild copies a module's own names once, and a stand-in has none to copy.
// `threadHost` is called while a module loads, and what it gives is read then.
const STAND_IN = (name) => `
const get = (_, k) => (k === '__esModule' || k === 'then' ? undefined : (globalThis.__fake?.[${JSON.stringify(name)}]?.[k] ?? (k === 'threadHost' ? () => ({}) : () => undefined)));
module.exports = new Proxy({}, { get, getPrototypeOf: () => new Proxy({}, { get }) });`;
const stub = {
  name: 'stub',
  setup(b) {
    b.onResolve({ filter: STUB }, (a) => (a.path === 'electron' ? { path: path.join(here, 'stubs', 'electron.ts') } : { path: a.path, namespace: 'stub' }));
    b.onResolve({ filter: /^virtual:settings-labels$/ }, () => ({ path: path.join(here, 'stubs', 'settings-labels.ts') }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: STAND_IN(a.path), loader: 'js' }));
  },
};

await build({
  entryPoints: files.map((f) => path.join(here, f)),
  outdir: out,
  outExtension: { '.js': '.mjs' },
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  alias: { '@shared': path.join(root, 'shared') },
  // node:sqlite and the rest of node's own modules stay imports.
  external: ['node:*'],
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  plugins: [stub],
  logLevel: 'warning',
});

const built = files.map((f) => path.join(out, f.replace(/\.ts$/, '.mjs')));
const r = spawnSync(process.execPath, ['--test', ...built], { stdio: 'inherit', env: { ...process.env, KRYPT_TEST_TMP: out, KRYPT_TEST_ROOT: root } });
fs.rmSync(out, { recursive: true, force: true });
process.exit(r.status ?? 1);
