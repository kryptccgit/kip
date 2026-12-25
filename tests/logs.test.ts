// The log export: what leaves in the zip and what must not, and that the zip is one other programs open.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import * as applog from '../electron/applog';
import { zip } from '../electron/zip';

test('a zip holds its files byte for byte, and tar on this system reads it', () => {
  const files = [
    { name: 'report.txt', data: 'one\nzwei: äöü €\n' },
    { name: 'empty.log', data: '' },
    { name: 'long.log', data: 'the same line again\n'.repeat(50_000) },
  ];
  const z = zip(files);
  assert.ok(z.length < 20_000, 'text is packed');
  const first = 30 + 'report.txt'.length;
  assert.equal(inflateRawSync(z.subarray(first, first + z.readUInt32LE(18))).toString('utf8'), files[0].data);
  // Windows and macOS ship a tar that reads zip; GNU tar does not.
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  if (process.platform === 'linux') return;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'krypt zip '));
  fs.writeFileSync(path.join(dir, 'a.zip'), z);
  execFileSync(tar, ['-xf', 'a.zip'], { cwd: dir });
  for (const f of files) assert.equal(fs.readFileSync(path.join(dir, f.name), 'utf8'), f.data);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('log entries, the lines under them included', () => {
  const l = applog.parse('2026-12-21T10:00:00.000Z WARN  [main] first\n2026-12-21T10:00:01.000Z ERROR [crash] boom\n    at a.ts:1\n    at b.ts:2\n');
  assert.deepEqual(l.map((x) => [x.level, x.source, x.text]), [['warn', 'main', 'first'], ['error', 'crash', 'boom\nat a.ts:1\nat b.ts:2']]);
});

test('only switches, numbers and fixed choices of the settings leave', () => {
  const out = applog.safeSettings({ island: true, compactAt: 200000, cacheTtl: '1h', claudePath: 'C:\\Users\\someone\\claude.exe', shareMail: 'a@b.test', linkName: 'Desk', rules: [{ x: 1 }], keys: { a: 'b' } });
  assert.deepEqual(out, { island: true, compactAt: 200000, cacheTtl: '1h' });
});

test('an export says what happened and hides the home folder, the account and saved keys', () => {
  const home = os.homedir();
  const files = applog.bundle({ note: `It broke in ${path.join(home, 'work')} with hunter2hunter2`, about: ['Version 1'], settings: { island: true }, scans: { results: [{ model: 'm', why: path.join(home, 'x') }] }, clean: (t) => t.split('hunter2hunter2').join('[hidden]') });
  const all = files.map((f) => String(f.data)).join('\n');
  assert.match(all, /It broke in ~/);
  assert.ok(!all.includes(home) && !all.includes(JSON.stringify(home).slice(1, -1)) && !all.includes('hunter2'));
  assert.deepEqual(files.slice(0, 3).map((f) => f.name), ['report.txt', 'settings.json', 'scans.json']);
  JSON.parse(String(files[2].data));
});

test('files added to a report: text is cleaned, a picture is not touched, names stay names', () => {
  const home = os.homedir();
  const bytes = (t: string): Uint8Array => new TextEncoder().encode(t);
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 255]);
  const wide = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('saved by Notepad: hunter2hunter2', 'utf16le')]);
  const files = applog.reportFiles([
    { name: 'BUG-REPORT-full-access.md', data: bytes(`# Bug\nin ${path.join(home, 'work')} with hunter2hunter2`) },
    { name: 'BUG-REPORT-full-access.md', data: bytes('second') },
    { name: '..\\..\\up/shot.png', data: png },
    { name: 'wide.txt', data: new Uint8Array(wide) },
    { name: 'no bytes' },
    null,
  ]);
  assert.equal(files.length, 4);
  const out = applog.bundle({ note: 'x', files, about: [], settings: {}, scans: [], clean: (t) => t.split('hunter2hunter2').join('[hidden]') });
  const at = (n: string): string | Buffer => out.find((f) => f.name === n)!.data;
  assert.match(String(at('added/BUG-REPORT-full-access.md')), /^# Bug\nin ~.*\[hidden\]$/);
  assert.equal(at('added/2-BUG-REPORT-full-access.md'), 'second');
  assert.equal(at('added/wide.txt'), 'saved by Notepad: [hidden]');
  const shot = out.find((f) => f.name.endsWith('shot.png'))!;
  assert.match(shot.name, /^added\/[^/\\]+$/);
  assert.deepEqual(new Uint8Array(shot.data as Buffer), png);
  assert.match(String(out[0].data), /FILES ADDED\nadded\/BUG-REPORT-full-access\.md/);
  assert.throws(() => applog.reportFiles(Array.from({ length: 11 }, () => ({ name: 'a', data: png }))), /up to 10 files/);
});
