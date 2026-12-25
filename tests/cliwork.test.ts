// The words of the terminal chat's bigger jobs (resources/kip-x-work.mjs), without a terminal.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
// @ts-expect-error plain JavaScript, as it ships
import make, { autoAsk, due, findingsMessage, goalLine, goalOf } from '../resources/kip-x-work.mjs';

test('/goal takes its words, a check and a number of turns, in either order', () => {
  assert.deepEqual(goalOf('all tests pass'), { text: 'all tests pass' });
  assert.deepEqual(goalOf('all tests pass check: npm test -- --run'), { text: 'all tests pass', check: 'npm test -- --run' });
  assert.deepEqual(goalOf('it builds check: npm run build tries: 8'), { text: 'it builds', attempts: 8, check: 'npm run build' });
  assert.deepEqual(goalOf('it builds tries: 3 check: make'), { text: 'it builds', attempts: 3, check: 'make' });
  assert.deepEqual(goalOf('check: npm test'), { text: '', check: 'npm test' });
  assert.deepEqual(goalOf('the healthcheck: route answers'), { text: 'the healthcheck: route answers' });
});
test('a goal in one line', () => {
  const g = { text: 'x', attempts: 5, tries: 2 };
  assert.equal(goalLine({ ...g, status: 'on' }), 'Goal turn 2 of 5');
  assert.equal(goalLine({ ...g, status: 'paused' }), 'Goal paused, turn 2 of 5');
  assert.equal(goalLine({ ...g, tries: 1, status: 'gaveUp' }), 'Goal not met after 1 turn');
});
test('findings go back in file order, each with its line of code', () => {
  const m: string = findingsMessage([
    { path: 'b.ts', line: 4, severity: 'low', text: 'Second.', code: '' },
    { path: 'a.ts', line: 9, severity: 'high', text: 'First.', code: '  x = 1  ' },
  ]);
  assert.match(m, /^I have 2 comments on the changes\./);
  assert.ok(m.indexOf('`a.ts:9`') < m.indexOf('`b.ts:4`'));
  assert.match(m, /> {3}x = 1\n\[review, high\] First\./);
  assert.match(m, /> \(a blank line\)/);
});
test('/auto: a word for one that exists acts on it, anything else is a new one for Kip', () => {
  const list = [{ name: 'Night tidy' }, { name: 'News' }];
  assert.deepEqual(autoAsk('run night', list), { do: 'run', a: list[0] });
  assert.deepEqual(autoAsk('off News', list), { do: 'off', a: list[1] });
  assert.deepEqual(autoAsk('news', list), { a: list[1] });
  assert.deepEqual(autoAsk('run the tests every morning at 8', list), { make: 'run the tests every morning at 8' });
});
test('when something is due', () => {
  const now = new Date(2026, 11, 23, 10, 0).getTime();
  assert.equal(due(now + 10_000, now), 'now');
  assert.equal(due(now + 12 * 60_000, now), 'in 12 min');
  assert.match(due(now + 26 * 3600_000, now), /^\S+ .*12:00/);
});
test('every command it lists can run, and every other name leads to one', () => {
  const x = make({ C: {} });
  assert.deepEqual(x.commands.map((c: string[]) => c[0]).sort(), Object.keys(x.run).sort());
  for (const to of Object.values(x.alias)) assert.ok(x.run[to as string]);
});

test('new, send, wait and -p end at once on a thread that waits for a limit, with the time and exit code 1', async () => {
  const dir = path.join(process.env.KRYPT_TEST_TMP!, 'cli-waits');
  fs.mkdirSync(path.join(dir, 'bin'), { recursive: true });
  fs.copyFileSync(path.join(process.env.KRYPT_TEST_ROOT!, 'resources/kip-cli.mjs'), path.join(dir, 'bin', 'kip.mjs'));
  const says = 'Waiting for Codex, carries on Friday at 5:00 PM';
  const T = { id: 'abcdef1234', title: 'A job', project: 'demo', agent: 'Codex', status: 'working', line: says, queued: 1, queuePaused: false, pending: [], reply: '', wait: { until: Date.now() + 3 * 86_400_000, why: 'usage limit' } };
  const answers: Record<string, unknown> = {
    new: T,
    send: { id: T.id, at: 0 },
    status: T,
    follow: { ...T, items: [{ kind: 'user', text: 'x' }], at: 1, have: 0, sig: 's' },
    where: { project: { id: 'p', name: 'demo', path: '/' }, ai: 'Codex' },
    stop: { id: T.id, stopped: true, waited: true },
  };
  const server = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => res.end(JSON.stringify(answers[req.url!.split('/').pop()!] ?? {})));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  server.unref();
  fs.writeFileSync(path.join(dir, 'cli.json'), JSON.stringify({ port: (server.address() as { port: number }).port, token: 't' }));
  const run = (...args: string[]) =>
    new Promise<{ code: number | null; out: string; err: string }>((done) => {
      const c = spawn(process.execPath, [path.join(dir, 'bin', 'kip.mjs'), ...args], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'], timeout: 20_000 });
      let out = '';
      let err = '';
      c.stdout.on('data', (d) => (out += d));
      c.stderr.on('data', (d) => (err += d));
      c.on('close', (code) => done({ code, out, err }));
    });
  for (const args of [['new', 'demo', 'x', '--wait'], ['send', 'abcdef12', 'x', '--wait'], ['wait', 'abcdef12']]) {
    const r = await run(...args);
    assert.equal(r.code, 1, args[0]);
    assert.equal(r.out.trim(), `abcdef12 "A job" · Codex · ${says}`, args[0]);
  }
  const p = await run('-p', 'x');
  assert.equal(p.code, 1);
  assert.ok(p.err.includes(says), p.err);
  assert.equal(JSON.parse((await run('wait', 'abcdef12', '--json')).out).wait.why, 'usage limit');
  assert.equal((await run('stop', 'abcdef12')).out.trim(), 'Stopped waiting.');
  assert.match((await run('help', 'wait')).out, /hits a limit ends the wait at once, with exit code 1/);
  server.close();
});
