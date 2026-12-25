// An agent opened while the person types (runner.ahead): what stops it, and what makes a message open another.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { launchKey, readAtStart, startHooks, wanted } from '../electron/ahead';
import { typingDue } from '../src/lib/typing';

const root = fs.mkdtempSync(path.join(process.env.KRYPT_TEST_TMP!, 'ahead-'));
let n = 0;
function place(): { home: string; dir: string; put: (file: string, text: string | object) => void } {
  const at = path.join(root, String(n++));
  const home = path.join(at, 'home');
  const dir = path.join(at, 'proj');
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(dir, { recursive: true });
  return {
    home,
    dir,
    put: (file, text) => {
      const f = path.join(at, file);
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, typeof text === 'string' ? text : JSON.stringify(text));
    },
  };
}
const hook = [{ hooks: [{ type: 'command', command: 'date' }] }];

test('a hook on the start or end of an agent stops it, others do not', () => {
  const a = place();
  assert.equal(startHooks(a.home, [a.dir]), false);
  a.put('home/settings.json', { hooks: { PreToolUse: hook, Stop: hook, UserPromptSubmit: hook } });
  assert.equal(startHooks(a.home, [a.dir]), false);
  for (const e of ['SessionStart', 'SessionEnd', 'Setup', 'InstructionsLoaded']) {
    a.put('home/settings.json', { hooks: { [e]: hook } });
    assert.equal(startHooks(a.home, [a.dir]), true, e);
  }
  const b = place();
  b.put('proj/.claude/settings.local.json', '{ // mine\n "hooks": { "SessionStart" : [] } }');
  assert.equal(startHooks(b.home, [b.dir]), true);
});

test('hooks a plugin brings count, and a plugin that is not found counts as one', () => {
  const a = place();
  a.put('home/settings.json', { enabledPlugins: { 'quiet@m': true, 'off@m': false } });
  assert.equal(startHooks(a.home, [a.dir]), true, 'no list of what is installed');
  a.put('home/plugins/installed_plugins.json', { version: 2, plugins: { 'quiet@m': [{ installPath: path.join(a.home, 'q') }], 'loud@m': [{ installPath: path.join(a.home, 'l') }] } });
  a.put('home/q/hooks/hooks.json', { hooks: { PostToolUse: hook } });
  a.put('home/l/hooks/hooks.json', { hooks: { SessionStart: hook } });
  assert.equal(startHooks(a.home, [a.dir]), false);
  a.put('home/settings.json', { enabledPlugins: { 'quiet@m': true, 'loud@m': true } });
  assert.equal(startHooks(a.home, [a.dir]), true);
  a.put('home/settings.json', { enabledPlugins: { 'gone@m': true } });
  assert.equal(startHooks(a.home, [a.dir]), true);
});

test('what an agent reads as it starts: a change is seen, the same files give the same answer', () => {
  const a = place();
  a.put('proj/CLAUDE.md', 'Rules.\n@docs/more.md\n');
  a.put('proj/docs/more.md', 'More.');
  a.put('proj/src/x.ts', '1');
  const now = (): string => readAtStart(a.home, a.dir);
  let was = now();
  assert.equal(now(), was);
  const changes: Array<[string, string | object]> = [
    ['proj/CLAUDE.md', 'Other rules.\n@docs/more.md\n'],
    ['proj/docs/more.md', 'More, and longer.'],
    ['proj/CLAUDE.local.md', 'Mine.'],
    ['proj/.claude/settings.json', { permissions: { deny: ['WebFetch'] } }],
    ['proj/.claude/rules/deep/one.md', 'x'],
    ['proj/.claude/skills/zed/SKILL.md', 'x'],
    ['proj/.claude/agents/q.md', 'x'],
    ['proj/.mcp.json', { mcpServers: {} }],
    ['home/CLAUDE.md', 'x'],
    ['home/settings.json', {}],
    ['home/skills/a/SKILL.md', 'x'],
    ['home/commands/c.md', 'x'],
  ];
  for (const [f, t] of changes) {
    a.put(f, t);
    const is = now();
    assert.notEqual(is, was, f);
    was = is;
  }
  a.put('proj/src/x.ts', '2, longer');
  assert.equal(now(), was, 'a source file is not read at start');
});

test('the key of a start: anything the agent gets, its tools too, not its title or functions', () => {
  const server = (description: string): object => {
    const s: Record<string, unknown> = { _registeredTools: { look: { description, handler: () => 1 } } };
    // The real one points back at itself.
    s.server = s;
    return s;
  };
  const o = { cwd: 'a', model: 'm', title: 'New thread', permissionMode: 'default', systemPrompt: { append: 'Fact one.' }, env: { K: '1' }, mcpServers: { pane: { type: 'sdk', name: 'pane', instance: server('Looks.') } }, canUseTool: () => 1 };
  const k = launchKey(o);
  assert.equal(launchKey({ ...o, title: 'Fix it', canUseTool: () => 2, mcpServers: { pane: { type: 'sdk', name: 'pane', instance: server('Looks.') } } }), k);
  for (const x of [{ cwd: 'b' }, { model: 'n' }, { permissionMode: 'plan' }, { systemPrompt: { append: 'Fact two.' } }, { env: { K: '2' } }, { mcpServers: {} }, { mcpServers: { pane: { type: 'sdk', name: 'pane', instance: server('Looks twice.') } } }, { resume: 's' }, { effort: 'low' }]) assert.notEqual(launchKey({ ...o, ...x }), k, Object.keys(x)[0]);
});

test('typing is told at the first letter, then now and then, and at once for another thread or model', () => {
  assert.equal(typingDue('t1 a', 1000), true);
  assert.equal(typingDue('t1 a', 2000), false);
  assert.equal(typingDue('t1 b', 2100), true);
  assert.equal(typingDue('t2 b', 2200), true);
  assert.equal(typingDue('t2 b', 17_100), false);
  assert.equal(typingDue('t2 b', 17_300), true);
});

test('no agent opens before Send unless the person switched it on', () => {
  assert.equal(wanted({}), false);
  assert.equal(wanted({ openAhead: undefined }), false);
  assert.equal(wanted({ openAhead: false }), false);
  assert.equal(wanted({ openAhead: true }), true);
});
