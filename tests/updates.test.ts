import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { UpdateState } from '../shared/types';
import { pickGithub } from '../shared/release';
import { updateLine, updateNews } from '../src/lib/updates';

const st = (p: Partial<UpdateState>): UpdateState => ({ status: 'idle', current: '0.9.0', feed: true, version: '0.9.1', page: 'https://github.com/kryptccgit/kip/releases/latest', ...p });

test('Linux is told to fetch the AppImage, not that there is none', () => {
  const s = st({ status: 'available', canInstall: false });
  assert.match(updateLine(s, 'linux'), /Download the new AppImage/);
  assert.match(updateLine(s, 'darwin'), /no installer for this computer/);
  assert.equal(updateNews(s, 'linux'), 'Kip 0.9.1 is out.');
  assert.equal(updateNews(s, 'darwin'), null);
});

test('Install says what it does on each system', () => {
  const s = st({ status: 'ready', canInstall: true });
  assert.match(updateLine(s, 'win32'), /runs the installer/);
  assert.match(updateLine(s, 'darwin'), /disk image.*Replace/);
  assert.match(updateNews(s, 'win32') ?? '', /ready to install/);
  for (const status of ['idle', 'checking', 'current', 'downloading', 'error'] as const) assert.equal(updateNews(st({ status }), 'win32'), null);
});

test('each system finds its own file among the names package.json gives', () => {
  const base = 'https://github.com/kryptccgit/kip/releases/download/v0.9.1/';
  const assets = ['Kip_Agent_Setup_0.9.1.exe', 'Kip_Agent-0.9.1-arm64.dmg', 'Kip_Agent-0.9.1-x86_64.AppImage'].map((n) => ({ state: 'uploaded', browser_download_url: base + n }));
  const rel = { draft: false, prerelease: false, tag_name: 'v0.9.1', assets };
  const pick = (p: string, a: string) => pickGithub(rel, 'kryptccgit/kip', p, a);
  assert.match(pick('win32', 'x64')?.file ?? '', /\.exe$/);
  assert.match(pick('darwin', 'arm64')?.file ?? '', /\.dmg$/);
  assert.deepEqual(pick('darwin', 'x64'), { version: '0.9.1' });
  assert.deepEqual(pick('linux', 'x64'), { version: '0.9.1' });
});
