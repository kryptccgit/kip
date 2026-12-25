// The kip command run for real against a stand-in app: folders, one job, exit codes, and what it prints where.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathScript, projectAt, windowsLauncher } from '../electron/clifiles';

const tmp = process.env.KRYPT_TEST_TMP!;
type Body = Record<string, unknown>;
type Answer = (cmd: string, b: Body) => unknown;

/** A data folder with the command in it, and a stand-in for the app behind it. */
async function rig(name: string, answer: Answer) {
  const dir = path.join(tmp, `cli-${name}`);
  const work = path.join(dir, 'work');
  fs.mkdirSync(path.join(dir, 'bin'), { recursive: true });
  fs.mkdirSync(work);
  fs.copyFileSync(path.resolve('resources/kip-cli.mjs'), path.join(dir, 'bin', 'kip.mjs'));
  const calls: Array<[string, Body]> = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => (raw += d));
    req.on('end', () => {
      const cmd = req.url!.split('/').pop()!;
      const b = JSON.parse(raw) as Body;
      calls.push([cmd, b]);
      const r = (answer(cmd, b) ?? {}) as { status400?: string };
      res.writeHead(r.status400 ? 400 : 200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(r.status400 ? { error: r.status400 } : r));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  // A failed check never leaves the file running.
  server.unref();
  fs.writeFileSync(path.join(dir, 'cli.json'), JSON.stringify({ port: (server.address() as { port: number }).port, token: 't' }));
  const run = (args: string[], stdin?: string) =>
    new Promise<{ code: number | null; out: string; err: string }>((resolve) => {
      const c = spawn(process.execPath, [path.join(dir, 'bin', 'kip.mjs'), ...args], { cwd: work, stdio: [stdin === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
      let out = '';
      let err = '';
      c.stdout!.on('data', (d) => (out += d));
      c.stderr!.on('data', (d) => (err += d));
      if (stdin !== undefined) c.stdin!.end(stdin);
      c.on('close', (code) => resolve({ code, out, err }));
    });
  return { dir, work, calls, run, close: () => server.close() };
}

const T = { id: 'abcdef1234', title: 'A job', project: 'demo', agent: 'Codex', queued: 0, queuePaused: false, pending: [] as string[], reply: '' };
const here: Answer = (cmd) => (cmd === 'where' ? { project: { id: 'p', name: 'demo', path: '/' }, ai: 'Codex', last: { ...T, status: 'done', id: 'lastlast99' } } : undefined);

test('kip "a job": the reply alone on stdout, what it did on stderr, no terminal codes', async () => {
  let n = 0;
  const r = await rig('once', (cmd, b) => {
    if (cmd === 'new') return { ...T, status: 'working' };
    if (cmd !== 'follow') return here(cmd, b);
    return n++ ? { ...T, status: 'done', reply: 'All \u001b[31mgood\u0007', items: [{ kind: 'text', text: 'All good' }], at: 2, have: 8 } : { ...T, status: 'working', items: [{ kind: 'user', text: 'fix it' }, { kind: 'tool', text: 'Running npm test' }], at: 2, have: 0 };
  });
  const o = await r.run(['fix it', '--agent', 'codex']);
  assert.equal(o.code, 0, o.err);
  assert.equal(o.out, 'All [31mgood\n');
  assert.match(o.err, /Running npm test/);
  const made = r.calls.find(([c]) => c === 'new')![1];
  assert.equal(made.prompt, 'fix it');
  assert.equal(made.agent, 'codex');
  assert.equal(path.basename(String(made.cwd)), 'work');
  r.close();
});

test('kip: what is piped in goes along, -c carries on the last thread, and a pipe left open does not hang it', async () => {
  const r = await rig('pipe', (cmd, b) => (cmd === 'send' ? { id: b.thread, at: 4 } : cmd === 'follow' ? { ...T, status: 'done', reply: 'ok', items: [{ kind: 'user', text: 'x' }], at: 5, have: 0 } : here(cmd, b)));
  assert.equal((await r.run(['-c', 'review this'], 'diff --git a b\n')).code, 0);
  const sent = r.calls.find(([c]) => c === 'send')![1];
  assert.deepEqual(sent, { thread: 'lastlast99', message: 'review this\n\ndiff --git a b' });
  assert.equal(r.calls.find(([c]) => c === 'follow')![1].at, 4);
  r.close();
});

test('kip: exit codes for waiting on you, a failed turn, a folder that is no project, a mistyped word', async () => {
  let status = 'needs';
  let project: unknown = { id: 'p', name: 'demo', path: '/' };
  const r = await rig('codes', (cmd) =>
    cmd === 'where' ? { project, ai: 'Codex', last: null } : cmd === 'new' ? { ...T, status: 'working' } : cmd === 'follow' ? { ...T, status, pending: status === 'needs' ? ['run npm install'] : [], items: [{ kind: 'user', text: 'x' }], at: 1, have: 0 } : {},
  );
  const waits = await r.run(['do a thing']);
  assert.equal(waits.code, 2);
  assert.match(waits.err, /Waiting on you: run npm install/);
  status = 'failed';
  assert.equal((await r.run(['do a thing'])).code, 1);
  assert.equal((await r.run(['-c', 'more please'])).code, 4);
  project = null;
  // A folder that is no project works all the same, and is not made one.
  status = 'done';
  assert.equal((await r.run(['do a thing'])).code, 0);
  assert.equal(r.calls.filter(([c]) => c === 'add').length, 0);
  const before = r.calls.length;
  assert.equal((await r.run(['stauts'])).code, 4);
  assert.equal((await r.run(['threads', '--activ'])).code, 4);
  assert.equal(r.calls.length, before);
  r.close();
});

test('kip starts the app for work, and only for work', async () => {
  const r = await rig('start', () => ({}));
  const conn = fs.readFileSync(path.join(r.dir, 'cli.json'), 'utf8');
  fs.rmSync(path.join(r.dir, 'cli.json'));
  // The stand-in app: writes the connection file, as the real one does once it listens.
  const fake = path.join(r.dir, 'app.mjs');
  fs.writeFileSync(fake, `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(path.join(r.dir, 'started'))}, process.argv.slice(2).join(' ')); fs.writeFileSync(${JSON.stringify(path.join(r.dir, 'cli.json'))}, ${JSON.stringify(conn)});`);
  const say = (off: boolean) => fs.writeFileSync(path.join(r.dir, 'bin', 'app.json'), JSON.stringify({ exe: process.execPath, args: [fake], off }));
  say(true);
  const off = await r.run(['open']);
  assert.equal(off.code, 5);
  assert.match(off.err, /switched off/);
  say(false);
  assert.equal((await r.run(['threads'])).code, 5);
  assert.equal(fs.existsSync(path.join(r.dir, 'started')), false);
  assert.equal((await r.run(['open'])).code, 0);
  assert.equal(fs.readFileSync(path.join(r.dir, 'started'), 'utf8'), '--hidden');
  r.close();
});

test('the project a folder is in: the deepest one, and not one whose name only starts the same', () => {
  const list = [{ path: 'C:\\code' }, { path: 'C:\\code\\app' }, { path: 'C:\\code\\ap' }];
  assert.equal(projectAt(list, 'c:\\CODE\\app\\src', 'win32'), list[1]);
  assert.equal(projectAt(list, 'C:\\code\\apple', 'win32'), list[0]);
  assert.equal(projectAt(list, 'D:\\code', 'win32'), undefined);
  assert.equal(projectAt([{ path: '/a/B' }], '/a/b', 'linux'), undefined);
  assert.ok(projectAt([{ path: '/a/B' }], '/a/b', 'darwin'));
  assert.ok(projectAt([{ path: '/a' }], '/a/..b', 'linux'));
});

test('the Windows launcher hands back the exit code, with node and after a failed one', { skip: process.platform !== 'win32' }, () => {
  const dir = path.join(tmp, 'cli-exit');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'kip.mjs'), 'process.exit(Number(process.argv[2]));');
  fs.writeFileSync(path.join(dir, 'kip.cmd'), windowsLauncher(dir, process.execPath));
  for (const n of [0, 2]) assert.equal(spawnSync('cmd.exe', ['/d', '/c', '.\\kip.cmd', String(n)], { cwd: dir }).status, n);
});

test('PATH: added once, taken off again, and what else is in it stays as written', { skip: process.platform !== 'win32' }, () => {
  const key = `Software\\KipTest${process.pid}`;
  const ps = (cmd: string) => {
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  const read = `$k=[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('${key}'); $k.GetValueKind('Path').ToString() + '|' + $k.GetValue('Path','','DoNotExpandEnvironmentNames')`;
  try {
    ps(`[Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('${key}').SetValue('Path','%USERPROFILE%\\bin;C:\\x;','ExpandString')`);
    const dir = "C:\\it's\\bin";
    const out = ps([pathScript(dir, true, key), pathScript(dir, true, key), read, pathScript(dir, false, key), read].join('; ')).split(/\r?\n/);
    assert.deepEqual(out, [`ExpandString|%USERPROFILE%\\bin;C:\\x;${dir}`, 'ExpandString|%USERPROFILE%\\bin;C:\\x']);
  } finally {
    ps(`[Microsoft.Win32.Registry]::CurrentUser.DeleteSubKeyTree('${key}')`);
  }
});

test('kip -p --output stream-json: one object a line, and what goes along with the message', async () => {
  let n = 0;
  const r = await rig('stream', (cmd, b) => {
    if (cmd === 'new') return { ...T, status: 'working', mode: 'default', folder: '/w' };
    if (cmd !== 'follow') return here(cmd, b);
    return n++
      ? { ...T, status: 'done', reply: 'All good', items: [{ kind: 'text', text: ' good', more: true }], at: 2, have: 8, sig: 'b' }
      : { ...T, status: 'working', items: [{ kind: 'user', text: 'x' }, { kind: 'tool', text: 'Running\u001b[2J npm test' }, { kind: 'text', text: 'All' }], at: 2, have: 3, sig: 'a' };
  });
  fs.writeFileSync(path.join(r.work, 'ask.txt'), '\uFEFFfrom a file\n');
  fs.writeFileSync(path.join(r.work, 'pic.png'), 'x');
  const o = await r.run(['-p', '-f', 'ask.txt', '--file', 'pic.png', '--file', 'ask.txt', '--append', 'Be brief', '--max-cost', '0.5', '-o', 'stream-json']);
  assert.equal(o.code, 0, o.err);
  const lines = o.out.trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>);
  assert.deepEqual(lines.map((l) => l.type), ['start', 'user', 'tool', 'text', 'text', 'end']);
  assert.equal(lines[2].text, 'Running[2J npm test');
  assert.equal(lines[4].more, true);
  assert.deepEqual([lines[5].status, lines[5].reply, lines[5].exit], ['done', 'All good', 0]);
  const made = r.calls.find(([c]) => c === 'new')![1];
  assert.equal(made.prompt, 'from a file');
  assert.deepEqual((made.files as string[]).map((f) => path.basename(f)), ['pic.png', 'ask.txt']);
  assert.ok(path.isAbsolute((made.files as string[])[0]));
  assert.deepEqual([made.append, made.maxCost], ['Be brief', 0.5]);
  // It says what it has already, so the app can hold its answer.
  assert.equal(r.calls.filter(([c]) => c === 'follow')[1][1].sig, 'a');
  const before = r.calls.length;
  assert.equal((await r.run(['-p', 'x', '--file', 'nope.png'])).code, 4);
  assert.equal((await r.run(['-p', 'x', '-o', 'yaml'])).code, 4);
  assert.equal((await r.run(['-p', 'x', '--timeout', 'soon'])).code, 4);
  assert.equal((await r.run(['-p', '-c', 'x', '--max-cost', '1'])).code, 4);
  assert.equal(r.calls.length, before);
  r.close();
});

test('kip -p -r <thread>: carries that one on', async () => {
  const r = await rig('resume', (cmd, b) => (cmd === 'status' ? { ...T, status: 'done' } : cmd === 'send' ? { id: b.thread, at: 7 } : cmd === 'follow' ? { ...T, status: 'done', reply: 'ok', items: [{ kind: 'user', text: 'x' }], at: 8, have: 0 } : here(cmd, b)));
  const o = await r.run(['-p', '-r', 'abcdef12', 'go on']);
  assert.equal(o.out, 'ok\n', o.err);
  assert.deepEqual(r.calls.find(([c]) => c === 'send')![1], { thread: 'abcdef1234', message: 'go on' });
  assert.equal((await r.run(['-p', '-r', 'last', 'go on'])).code, 4);
  r.close();
});

test('kip: a mistyped command or option is told what was meant, and help knows each command', async () => {
  const r = await rig('meant', here);
  assert.match((await r.run(['thraeds'])).err, /Did you mean threads\?/);
  assert.match((await r.run(['threads', '--jsno'])).err, /Did you mean --json\?/);
  assert.doesNotMatch((await r.run(['zebra'])).err, /Did you mean/);
  assert.match((await r.run(['help', 'send'])).out, /^kip send <thread> <message>/);
  assert.match((await r.run(['send', '--help'])).out, /^kip send <thread> <message>/);
  assert.equal((await r.run(['up', 'the', 'version'])).code, 4);
  assert.deepEqual(r.calls, []);
  r.close();
});

test('kip __complete: commands, options, names from the app, and nothing slow or odd without it', async () => {
  const r = await rig('tab', (cmd) => (cmd === 'words' ? { projects: ['My site'], automations: ['Nightly'], threads: [{ id: 'abcdef12', title: 'Fix\tthe\n\u001b[31mbuild' }], agents: [{ name: 'Codex', default: true, models: ['gpt-x'] }, { name: 'Mock', models: ['mock-1'] }] } : {}));
  const tab = async (now: string, ...before: string[]) => (await r.run(['__complete', `=${now}`, ...before])).out.trimEnd().split('\n').map((l) => l.split('\t')[0]);
  assert.deepEqual(await tab('th'), ['threads']);
  assert.deepEqual(await tab('--pr', 'logs'), ['--problems']);
  assert.deepEqual(await tab('', 'run'), ['Nightly']);
  assert.deepEqual(await tab('my', 'new'), ['My site']);
  assert.deepEqual(await tab('', '-p', '--agent', 'codex', '--model'), ['gpt-x']);
  assert.deepEqual(await tab('', '-p', '--file'), [':files']);
  assert.equal((await r.run(['__complete', '=', 'status'])).out, 'abcdef12\tFix the [31mbuild\n');
  fs.rmSync(path.join(r.dir, 'cli.json'));
  assert.deepEqual(await tab('', 'status'), ['']);
  assert.deepEqual(await tab('fu', '--mode'), ['full']);
  r.close();
});

test('kip: the app itself, up to asking before it quits', async () => {
  const state = { version: '1.2.3', startedAt: 1, threads: [{ id: 'abcdef1234', title: 'A job', project: 'demo', agent: 'Codex', status: 'working' }], next: null, today: 0 };
  let seat: unknown = { refused: 'An agent.' };
  const r = await rig('app', (cmd, b) => (cmd === 'state' ? state : cmd === 'attach' ? seat : cmd === 'ais' ? { ais: [{ name: 'Codex', on: true, default: true, why: 'its program (codex) is not on this computer' }] } : cmd === 'remember' ? { saved: false } : cmd === 'keepfact' ? { saved: true } : cmd === 'memory' ? { facts: [{ text: `about ${b.query}` }] } : {}));
  assert.match((await r.run(['status'])).out, /Working\n {2}abcdef12 {2}A job/);
  const asks = await r.run(['down']);
  assert.equal(asks.code, 4);
  assert.match(asks.err, /Still working: abcdef12 A job/);
  // An agent's terminal: no quitting, no word with Kip, and a fact waits for the person.
  assert.equal((await r.run(['down', '--yes'])).code, 1);
  assert.equal((await r.run(['kip', 'hello'])).code, 1);
  assert.match((await r.run(['remember', 'uses pnpm'])).out, /waits for you/);
  assert.equal(r.calls.filter(([c]) => c === 'quitapp' || c === 'tellkip').length, 0);
  seat = { seat: 's' };
  assert.match((await r.run(['remember', 'uses pnpm'])).out, /Remembered/);
  assert.equal((await r.run(['memory', 'pnpm'])).out, '- about pnpm\n');
  const doc = await r.run(['doctor', '--json']);
  assert.equal(doc.code, 1);
  assert.ok((JSON.parse(doc.out) as { checks: Array<{ state: string; name: string }> }).checks.some((c) => c.name === 'Codex' && c.state === 'bad'));
  fs.rmSync(path.join(r.dir, 'cli.json'));
  assert.equal((await r.run(['status'])).code, 5);
  assert.equal((await r.run(['down'])).code, 0);
  r.close();
});

test('kip logs: the last lines, newest last, with or without the app', async () => {
  const r = await rig('logs', () => ({}));
  fs.rmSync(path.join(r.dir, 'cli.json'));
  assert.equal((await r.run(['logs'])).code, 0);
  fs.mkdirSync(path.join(r.dir, 'logs'));
  fs.writeFileSync(path.join(r.dir, 'logs', 'krypt-agent-2026-01-01.log'), '2026-01-01T10:00:00.000Z ERROR [main] old one\n    and more\n');
  fs.writeFileSync(path.join(r.dir, 'logs', 'krypt-agent-2026-01-02.log'), '2026-01-02T10:00:00.000Z INFO  [app] started\n2026-01-02T11:00:00.000Z WARN  [main] careful\n');
  const got = async (...a: string[]) => (JSON.parse((await r.run(['logs', '--json', ...a])).out) as Array<{ text: string }>).map((l) => l.text);
  assert.deepEqual(await got(), ['old one\nand more', 'started', 'careful']);
  assert.deepEqual(await got('--problems'), ['old one\nand more', 'careful']);
  assert.deepEqual(await got('--last', '1'), ['careful']);
  r.close();
});
