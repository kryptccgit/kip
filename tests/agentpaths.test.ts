import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { cacheIn } from '../electron/agentpaths';

test("npm's cache folder is read from an .npmrc", () => {
  const at = (s: string): string | null => cacheIn(s, { DISK: 'E:' }, '/home/a');
  assert.equal(at('registry=https://x\r\ncache=D:\\npm-cache\r\n'), 'D:\\npm-cache');
  assert.equal(at('  cache = "D:\\\\npm cache"  '), 'D:\\npm cache');
  assert.equal(at('cache=${DISK}/npm'), 'E:/npm');
  assert.equal(at('cache=~/big/npm'), path.join('/home/a', 'big/npm'));
  assert.equal(at('cache=/one\ncache=/two\n'), '/two');
  for (const none of ['', '; cache=/x\n', '#cache=/x', 'cache-min=10\n', 'cache=\nregistry=https://x', '//r/:_authToken=cache=/x']) assert.equal(at(none), null, none);
});
