import test from 'node:test';
import assert from 'node:assert/strict';
import { changed, draftScene, handsOf, nowOf, partial, sceneOf, stepsOf, waitsOn, writes, type Step } from '../shared/live';
import { cleanShell, DEFAULT_SHELL } from '../shared/profile';
import type { Item } from '../shared/types';

type Tool = Extract<Item, { kind: 'tool' }>;
const tool = (t: Partial<Tool>): Tool => ({ kind: 'tool', id: 'a', name: 'Tool', input: {}, status: 'done', ...t });

test('a call is read at every point of its writing, as what it will be', () => {
  const whole = { file_path: 'C:\\w\\a.ts', content: 'let a = "x";\n\tb\\n\u00e9\u{1f600}', deep: { list: ['one', 'file_path'] } };
  const raw = JSON.stringify(whole).replace('é', '\\u00e9');
  for (let i = 0; i <= raw.length; i++) {
    const p = partial(raw.slice(0, i));
    for (const k of ['file_path', 'content'] as const) if (p.input[k] !== undefined) assert.ok(whole[k].startsWith(p.input[k]), `${k} at ${i}: ${p.input[k]}`);
  }
  const end = partial(raw);
  assert.equal(end.input.file_path, whole.file_path);
  assert.equal(end.input.content, whole.content);
  assert.equal(end.open, '');
  assert.equal(partial('{"file_path":"a","content":"hel').open, 'content');
});

test('two changes far apart in one file stay two, with their line numbers', () => {
  const a = Array.from({ length: 40 }, (_, i) => `line ${i + 1}`);
  const b = [...a];
  b[4] = 'five';
  b[30] = 'thirty one';
  const rows = changed(a.join('\n'), b.join('\n'), true);
  assert.deepEqual(rows.filter((r) => r.t === 'add').map((r) => [r.n, r.text]), [[5, 'five'], [31, 'thirty one']]);
  assert.equal(rows.filter((r) => r.t === 'del').length, 2);
  assert.ok(rows.length < 25 && rows.some((r) => r.t === 'gap'));
  assert.equal(changed('a\nb', 'a\nc', false).find((r) => r.t === 'add')?.n, undefined, 'part of a file has no line numbers');
  assert.deepEqual(changed('same', 'same', true).filter((r) => r.t !== 'gap'), []);
});

test('the same work looks the same whichever agent does it', () => {
  const claude = sceneOf(tool({ name: 'Bash', input: { command: 'npm test' }, result: 'ok' }));
  const codex = sceneOf(tool({ name: 'x', toolKind: 'execute', title: 'npm test', input: { command: '"C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -Command \'npm test\'' }, result: 'ok' }));
  assert.deepEqual(claude, { kind: 'term', command: 'npm test', out: 'ok' });
  assert.deepEqual(codex, claude);
  const made = sceneOf(tool({ name: 'Write', input: { file_path: 'a.txt', content: 'x\ny\n' } }));
  assert.deepEqual(sceneOf(tool({ toolKind: 'edit', diffs: [{ path: 'a.txt', oldText: null, newText: 'x\ny\n' }] })), made);
  assert.deepEqual(sceneOf(tool({ name: 'Read', input: { file_path: 'a' }, result: '     7→seven\n     8→eight' })), { kind: 'read', file: 'a', rows: [{ t: 'same', text: 'seven', n: 7 }, { t: 'same', text: 'eight', n: 8 }] });
  for (const t of [{ name: 'mcp__desktop__do' }, { name: 'x', title: 'desktop: do' }, { name: 'x', title: 'desktop.click' }]) assert.equal(handsOf(tool(t)), 'computer');
  assert.equal(handsOf(tool({ name: 'mcp__chrome__click' })), 'browser');
  assert.equal(handsOf(tool({ name: 'Bash', title: 'desktop cleanup' })), null);
});

test('a command that only writes a file shows as that file, and nothing else does', () => {
  const body = '<b>it\'s $5</b>\n\nend';
  assert.deepEqual(writes(`@'\n${body}\n'@ | Set-Content -LiteralPath menu.html -Encoding UTF8`), { file: 'menu.html', text: body });
  assert.deepEqual(writes(`@'\r\nx\r\n'@ | Set-Content -Encoding utf8 -Path 'a b.txt' -NoNewline`), { file: 'a b.txt', text: 'x' });
  assert.deepEqual(writes(`cat > src/a.ts <<'EOF'\n${body}\nEOF`), { file: 'src/a.ts', text: body });
  for (const c of ['npm test', `cat > a <<'EOF'\nx\nEOF\nrm b`, `@'\nx\n'@ | Set-Content a; rm b`, `cat > $HOME/a <<EOF\nx\nEOF`, `@'\nx\n'@ | Add-Content a`]) assert.equal(writes(c), null, c);
  const t = { toolKind: 'execute', input: { command: "@'\nx\n'@ | Set-Content a" } };
  assert.equal(sceneOf(tool(t)).kind, 'code');
  assert.equal(sceneOf(tool({ ...t, status: 'error', result: 'denied' })).kind, 'term');
});

test('a call being written shows once it says what it is about', () => {
  const d = { tid: 't', id: 'a', name: 'Write', open: 'content' };
  assert.equal(draftScene({ ...d, input: {} }), null);
  const s = draftScene({ ...d, input: { file_path: 'a.ts', content: 'one\ntw' }, skipped: 10 });
  assert.ok(s?.kind === 'code' && s.writing);
  assert.deepEqual(s.rows.map((r) => r.n), [11, 12]);
  assert.equal(draftScene({ ...d, name: 'mcp__x__y', input: { command: 'a' } }), null);
});

test('what is at work now comes first, and a helper before the call that started it', () => {
  const steps = stepsOf([
    { kind: 'user', id: 'u', text: 'go' } as Item,
    tool({ id: 'h', name: 'Agent', status: 'running' }),
    tool({ id: 'r', name: 'Read', status: 'running', parentToolId: 'h' }),
    { kind: 'text', id: 't', text: ' ' } as Item,
  ]);
  assert.deepEqual(steps.map((s) => s.id), ['h', 'r']);
  assert.equal(nowOf(steps)?.id, 'r');
  assert.equal(nowOf([] as Step[]), undefined);
  const think = { kind: 'thinking', id: 'k', text: 'hm' } as Step;
  assert.equal(nowOf([tool({ id: 'd', name: 'mcp__desktop__do' }), think])?.id, 'd', 'the window stays in view while it thinks');
  assert.equal(nowOf([tool({ id: 'b', name: 'Bash' }), think])?.id, 'k');
  assert.equal(waitsOn([tool({ status: 'running' })]), null);
  assert.equal(waitsOn([{ kind: 'approval', id: 'q', toolName: 'Bash', input: {}, status: 'pending', canAlways: false } as Item])?.id, 'q');
});

test('a header saved before Live existed gets it beside the side chat, not at the end', () => {
  const was = DEFAULT_SHELL.head.filter((p) => p.id !== 'live');
  assert.deepEqual(cleanShell({ head: was }).head, DEFAULT_SHELL.head);
  assert.equal(cleanShell({ head: [{ id: 'side', on: false }, ...was.filter((p) => p.id !== 'side')] }).head[1].id, 'live');
});
