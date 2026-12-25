// How long a session waits for its MCP servers (electron/mcpwait.ts): whole sessions played on a made-up clock.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { beforeEach, test } from 'node:test';
import * as mcpwait from '../electron/mcpwait';

const FULL = 30_000;
/** ms until it connects; 'hang': never; 'refuse': fails at once; 'auth': wants a sign-in. */
type Server = number | 'hang' | 'refuse' | 'auth';
// A data folder of its own: other test files remove the shared one while these run.
const data = path.join(process.env.KRYPT_TEST_TMP ?? '.', 'mcpwait');
app.getPath = () => data;
const file = path.join(data, 'data', 'mcpwait.json');
const told: string[] = [];
const kept = (): { connectors: Record<string, mcpwait.Known>; own: Record<string, mcpwait.Known> } => JSON.parse(fs.readFileSync(file, 'utf8'));

/** Plays Claude Code: what is in the first message, when that goes, and what the app learns. `ends`: the session is closed then. */
async function session(connectors: Record<string, Server>, o: { own?: Record<string, Server>; files?: string[]; strict?: boolean; ends?: number; patient?: boolean } = {}): Promise<{ first: string[]; at: number; cap: number | null }> {
  const all = { ...(o.strict ? {} : o.own), ...connectors };
  const list = { pid: 'p', kind: 'm', connectors: Object.keys(connectors), own: o.strict ? null : () => o.files ?? Object.keys(o.own ?? {}) };
  const cap = o.patient ? null : mcpwait.capFor(list);
  const settles = (s: Server): number => (s === 'hang' ? FULL : typeof s === 'number' ? Math.min(s, FULL) : 100);
  const at = Math.min(Math.max(0, ...Object.values(all).map(settles)), cap ?? FULL);
  const state = (s: Server, t: number): string => (t < settles(s) ? 'pending' : s === 'auth' ? 'needs-auth' : typeof s === 'number' && s < FULL ? 'connected' : 'failed');
  const states = (when: number): mcpwait.State[] => [{ name: 'crew', status: 'connected', source: 'sdk' }, ...Object.entries(all).map(([name, s]) => ({ name, status: state(s, when), source: 'dynamic' }))];
  let t = 0;
  await mcpwait.follow(
    {
      ...list,
      capped: cap !== null,
      status: async () => states(t),
      begun: () => (t >= at ? states(at) : null),
      closed: () => t >= (o.ends ?? Infinity),
      hung: (names) => told.push(names.join()),
    },
    () => t,
    async (ms) => void (t += ms),
  );
  return { first: Object.entries(all).filter(([, s]) => state(s, at) === 'connected').map(([n]) => n), at, cap };
}

beforeEach(() => {
  told.length = 0;
  fs.rmSync(file, { force: true });
  mcpwait.reset();
});

test('healthy servers, slow ones too, are waited for as before', async () => {
  for (let i = 0; i < 3; i++) assert.deepEqual(await session({ quick: 300, npx: 12_000 }), { first: ['quick', 'npx'], at: 12_000, cap: null });
  assert.deepEqual(told, []);
});

/** Sessions until the app knows that these hang. */
const learn = async (s: Record<string, Server>, o?: Parameters<typeof session>[1]): Promise<void> => {
  await session(s, o);
  await session(s, o);
};

test('one that worked and hangs costs one long wait, one that never worked two, and it is said once', async () => {
  await session({ far: 1000 });
  assert.equal((await session({ far: 'hang' })).at, FULL);
  for (let i = 0; i < 3; i++) assert.equal((await session({ far: 'hang' })).at, 5000);
  assert.deepEqual(told.splice(0), ['far']);
  assert.equal((await session({ dead: 'hang' })).at, FULL);
  assert.equal((await session({ dead: 'hang' })).at, FULL);
  for (let i = 0; i < 3; i++) assert.equal((await session({ dead: 'hang' })).at, 3000);
  assert.deepEqual(told, ['dead']);
});

test('the first start of an npx package is a download that takes too long: the next message still has it', async () => {
  await session({ npx: 45_000 });
  assert.deepEqual((await session({ npx: 9000 })).first, ['npx']);
  assert.equal((await session({ npx: 9000 })).cap, null);
});

test('beside one that hangs, a slow healthy one stays in every first message', async () => {
  for (let i = 0; i < 4; i++) {
    const r = await session({ dead: 'hang', npx: 4000, quick: 200 });
    assert.deepEqual(r.first, ['npx', 'quick']);
    if (i > 1) assert.equal(r.at, 11_000);
  }
  // And when it takes twice as long as ever.
  assert.deepEqual((await session({ dead: 'hang', npx: 8000 })).first, ['npx']);
});

test('one so slow that nothing is won keeps the whole wait', async () => {
  await learn({ dead: 'hang', slow: 15_000 });
  assert.deepEqual(await session({ dead: 'hang', slow: 15_000 }), { first: ['slow'], at: FULL, cap: null });
});

test('a server never seen before gets the whole wait', async () => {
  await learn({ dead: 'hang' });
  assert.deepEqual((await session({ dead: 'hang', fresh: 4000 })).first, ['fresh']);
  assert.equal((await session({ dead: 'hang', fresh: 4000 })).cap, 11_000);
  // One of the person's own, found in the files.
  assert.deepEqual((await session({ dead: 'hang', fresh: 4000 }, { own: { mine: 12_000 } })).first, ['mine', 'fresh']);
});

test('any history: whoever connected the last time and is no more than twice as slow now is in the first message', async () => {
  let seed = 7;
  const rnd = (n: number): number => (seed = (seed * 48271) % 2147483647) % n;
  let cut = 0;
  for (let run = 0; run < 60; run++) {
    mcpwait.reset();
    fs.rmSync(file, { force: true });
    const names = ['a', 'b', 'c', 'd'].slice(0, 2 + rnd(3));
    const usual = Object.fromEntries(names.map((n) => [n, 200 + rnd(6000)]));
    const last: Record<string, boolean> = {};
    for (let i = 0; i < 12; i++) {
      const now = Object.fromEntries(names.map((n): [string, Server] => [n, rnd(3) === 0 ? (['hang', 'refuse', 'hang'] as const)[rnd(3)] : Math.round(usual[n] * (1 + rnd(100) / 100))]));
      const r = await session(now);
      if (r.cap) cut++;
      for (const n of names) if (typeof now[n] === 'number' && last[n]) assert.ok(r.first.includes(n), `${n} in run ${run}.${i}`);
      for (const n of names) last[n] = typeof now[n] === 'number';
    }
  }
  assert.ok(cut > 100, `the short wait was on in ${cut} of 720`);
});

test('back again: used at once when it is as quick as it was, and from the next session on in any case', async () => {
  await session({ a: 1000 });
  await session({ a: 'hang' });
  assert.deepEqual((await session({ a: 1000 })).first, ['a']);
  assert.equal(kept().connectors.a.hung, undefined);
  // Never seen working, and slow when it comes: missing from one first message, seen in the background.
  await learn({ b: 'hang' });
  assert.deepEqual((await session({ b: 9000 })).first, []);
  assert.deepEqual((await session({ b: 9000 })).first, ['b']);
});

test('no network for any of them, then back', async () => {
  const well = { a: 400, b: 5000, c: 900 };
  await session(well);
  assert.equal((await session({ a: 'hang', b: 'hang', c: 'hang' })).at, FULL);
  assert.ok((await session({ a: 'hang', b: 'hang', c: 'hang' })).at < 14_000);
  assert.deepEqual((await session(well)).first, ['a', 'b', 'c']);
  assert.equal((await session(well)).cap, null);
});

test('refused, or waiting for a sign-in, is not hanging', async () => {
  for (const s of ['refuse', 'auth'] as const) {
    await session({ x: s, npx: 12_000 });
    assert.equal((await session({ x: s, npx: 12_000 })).cap, null);
  }
  assert.deepEqual(told, []);
  // One that hung and is refused now no longer holds anybody up.
  await session({ x: 'hang' });
  await session({ x: 'refuse' });
  assert.equal((await session({ x: 'refuse' })).cap, null);
});

test("the person's own servers", async () => {
  // Without a connector Claude Code does not wait for them: no number, which would make it wait.
  await session({}, { own: { mine: 'hang' } });
  assert.equal(mcpwait.capFor({ pid: 'p', kind: 'm', connectors: [], own: () => ['mine'] }), null);
  // Beside one it does, and one that hangs is learned like a connector, in its own project.
  await learn({ ok: 200 }, { own: { mine: 'hang' }, files: ['mine', 'switched-off'] });
  assert.equal((await session({ ok: 200 }, { own: { mine: 'hang' }, files: ['mine', 'switched-off'] })).at, 4000);
  assert.equal(mcpwait.capFor({ pid: 'other', kind: 'm', connectors: ['ok'], own: () => ['mine'] }), null);
  // A session that loads none of them neither counts nor forgets them.
  assert.equal((await session({ ok: 200 }, { strict: true })).cap, null);
  assert.equal(kept().own['p/mine'].hung, 2);
  // Removed: gone from the list too.
  await session({ ok: 200 });
  assert.equal(kept().own['p/mine'], undefined);
});

test('a session closed while it waits teaches nothing', async () => {
  await session({ dead: 1000 });
  await session({ dead: 'hang' }, { ends: 12_000 });
  assert.equal((await session({ dead: 'hang' }, { ends: FULL + 100 })).cap, null);
  // Closed right after its answer, before the next look: that was a whole wait.
  assert.equal((await session({ dead: 'hang' })).cap, 5000);
});

test('work that keeps the whole wait still learns', async () => {
  await learn({ dead: 'hang' });
  assert.equal((await session({ dead: 7000 }, { patient: true })).at, 7000);
  assert.equal((await session({ dead: 7000 })).cap, null);
});

test('without tool search the whole wait stays: late tools would change the tool list', async () => {
  await learn({ dead: 'hang' });
  mcpwait.searches('m', false);
  assert.equal((await session({ dead: 'hang' })).cap, null);
  assert.equal(mcpwait.capFor({ pid: 'p', kind: 'other', connectors: ['dead'], own: null }), 3000);
  mcpwait.searches('m', true);
  assert.equal((await session({ dead: 'hang' })).cap, 3000);
});

test('a changed connector gets the whole wait again', async () => {
  await learn({ dead: 'hang', ok: 300 });
  assert.equal(mcpwait.capFor({ pid: 'p', kind: 'm', connectors: ['dead', 'ok'], own: null }), 4000);
  mcpwait.changed(['dead']);
  assert.equal((await session({ dead: 'hang', ok: 300 })).cap, null);
});

test('kept over a restart; a broken file means the whole wait', async () => {
  await learn({ dead: 'hang' });
  mcpwait.reset();
  assert.equal((await session({ dead: 'hang' })).cap, 3000);
  for (const bad of ['{', 'null', '[]', '{"connectors":{"dead":null}}', '{"connectors":{"dead":{"hung":1,"ms":"x"}},"own":7}']) {
    fs.writeFileSync(file, bad);
    mcpwait.reset();
    assert.doesNotThrow(() => mcpwait.capFor({ pid: 'p', kind: 'm', connectors: ['dead'], own: null }));
  }
});
