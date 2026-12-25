import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { look } from '../electron/livefiles';
import { FILES, handsOf, listed, noise } from '../shared/live';

const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

test('what changed while a command ran, and only that', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kip-live-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const at = (f: string): string => path.join(dir, f);
  const sh = (...a: string[]): void => void execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: dir, stdio: 'ignore' });
  for (const f of ['kept.txt', 'edited.txt', 'removed.txt']) fs.writeFileSync(at(f), f);
  fs.writeFileSync(at('.gitignore'), 'out/\n');
  sh('init', '-q');
  sh('add', '-A');
  sh('commit', '-qm', 'x');
  await pause(120);
  const l = look(dir)!;
  assert.ok(l);
  await pause(80);
  fs.readFileSync(at('kept.txt'));
  fs.writeFileSync(at('edited.txt'), 'other');
  fs.mkdirSync(at('src'));
  await pause(60);
  fs.writeFileSync(at('src/né w.ts'), 'a');
  fs.mkdirSync(at('out'));
  await pause(60);
  fs.writeFileSync(at('out/bundle.js'), 'a');
  fs.mkdirSync(at('node_modules'));
  await pause(60);
  fs.writeFileSync(at('node_modules/x.js'), 'a');
  fs.writeFileSync(at('scratch.tmp'), 'a');
  fs.rmSync(at('scratch.tmp'));
  if (process.platform !== 'linux') fs.rmSync(at('removed.txt'));
  await pause(300);
  const got = await l.now();
  l.stop();
  const want = [{ path: 'edited.txt', what: 'changed' }, ...(process.platform !== 'linux' ? [{ path: 'removed.txt', what: 'gone' }] : []), { path: 'src/né w.ts', what: 'new' }];
  assert.deepEqual(got.files, want);
  // On Linux git is asked, and it leaves out what it ignores.
  assert.equal(got.ignored, process.platform === 'linux' ? 0 : 1);
});

test('a whole drive and the home folder are not looked at', () => {
  assert.equal(look(os.homedir()), null);
  assert.equal(look(path.parse(os.homedir()).root), null);
});

test('a long list is cut and says by how much', () => {
  const r = listed(Array.from({ length: FILES + 7 }, (_, i) => ({ path: `f${i}`, what: 'new' as const })));
  assert.equal(r.files.length, FILES);
  assert.equal(r.more, 7);
  assert.ok(noise('a\\node_modules\\b.js') && noise('.git/index') && !noise('src/git/x.ts') && !noise('.gitignore'));
});

test('a preview page and a phone are seen; their lists and logs are read', () => {
  const h = (name: string, title?: string): unknown => handsOf({ name, title, input: {} });
  assert.equal(h('mcp__preview__click'), 'preview');
  assert.equal(h('mcp__android__tap'), 'phone');
  assert.equal(h('x', 'iphone/launch'), 'phone');
  assert.equal(h('mcp__desktop__press'), 'computer');
  for (const n of ['mcp__preview__console', 'mcp__android__logs', 'mcp__iphone__apps', 'mcp__docker__logs']) assert.equal(h(n), null, n);
});
