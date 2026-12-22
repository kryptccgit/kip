import assert from 'node:assert/strict';
import { test } from 'node:test';
import { desktopAccounts, filled, loginOk, repoName } from '../shared/github';

test("GitHub Desktop's accounts are read by name from the credential list", () => {
  const list = '    Target: LegacyGeneric:target=GitHub - https://api.github.com/octo-cat\r\n    Type: Generic\r\n    Target: LegacyGeneric:target=git:https://github.com\r\n    Target: LegacyGeneric:target=GitHub - https://api.github.com/octo-cat\r\n    Target: LegacyGeneric:target=GitHub - https://api.github.com/a";rm\r\n';
  assert.deepEqual(desktopAccounts(list), ['octo-cat']);
  assert.deepEqual(desktopAccounts(''), []);
});
test("git's answer gives its password, or nothing", () => {
  assert.equal(filled('protocol=https\r\nhost=github.com\r\nusername=x\r\npassword=gho_abc=1\r\n'), 'gho_abc=1');
  assert.equal(filled('protocol=https\nhost=github.com\n'), null);
});
test('names that could be an option, a path or an address are turned down', () => {
  for (const n of ['--upload-pack=x/y', 'a/..', 'a/b/c', '../x', 'a/b c', 'https://x/y', '-a/b', 'a']) assert.equal(repoName(n), false, n);
  assert.ok(repoName('octo-cat/hello.world'));
  assert.equal(loginOk('a/b'), false);
});
