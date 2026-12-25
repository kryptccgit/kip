import assert from 'node:assert/strict';
import test from 'node:test';
import { readable, words } from '../shared/shell';

const PS = String.raw`"C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"`;

test('the shell an agent wraps its command in is left out', () => {
  assert.equal(readable(`${PS} -Command 'git diff --stat; npm.cmd test'`), 'git diff --stat; npm.cmd test');
  assert.equal(readable(String.raw`${PS} -Command "Get-Content test\\*.js"`), String.raw`Get-Content test\*.js`);
  assert.equal(readable(`${PS} -Command '$code = "$PWD'"\\\\cart.js"'"'`), String.raw`$code = "$PWD\cart.js"`);
  assert.equal(readable(`/bin/bash -lc 'npm test'`), 'npm test');
  assert.equal(readable(['bash', '-lc', 'npm test']), 'npm test');
  assert.equal(readable(`${PS} -NoProfile -Command 'ls'`), 'ls');
});

test('what is not understood to the last word stays as it came', () => {
  for (const c of ['npm test', 'git -c x=y log', "bash -c 'a' b", `${PS} -ExecutionPolicy Bypass -Command 'ls'`, "bash -c 'open", 'bash deploy.sh -c', 'ls -la && rm x']) assert.equal(readable(c), c);
  assert.equal(readable(['git', '-c', 'x']), 'git -c x');
  assert.equal(readable(undefined), '');
});

test('a step into the thread’s own folder is left out, any other is not', () => {
  assert.equal(readable('cd "C:/a b/cart" && npm test', 'C:\\a b\\cart'), 'npm test');
  assert.equal(readable('cd /c/work && npm test', 'C:\\work'), 'npm test');
  assert.equal(readable('cd "C:/a b/other" && npm test', 'C:\\a b\\cart'), 'cd "C:/a b/other" && npm test');
  assert.equal(readable('cd ../x && rm -rf y', 'C:\\x'), 'cd ../x && rm -rf y');
  assert.equal(readable('cd /w || rm x', '/w'), 'cd /w || rm x');
});

test('words', () => {
  assert.deepEqual(words(String.raw`a "b \"c\" \d" '\e' f\ g ""`), ['a', String.raw`b "c" \d`, String.raw`\e`, 'f g', '']);
  assert.equal(words('a "b'), null);
});
